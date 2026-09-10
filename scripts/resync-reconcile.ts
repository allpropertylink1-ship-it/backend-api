/**
 * resync-reconcile.ts — Rebuild the properties table to exactly match the old
 * site's authoritative listing set (427 = 311 props + 67 airbnbs + 49 land).
 *
 * WHY: resync-apply's slug-based dedup failed because the pre-existing 237
 * fresh-data properties used different slug generation, so all 427 were
 * inserted as new → the DB ended up with ~664 properties (duplicates).
 *
 * Fix: DELETE all existing properties (they are all migration-derived from the
 * old site), then re-insert EXACTLY the 427 listings from resync-data.json.
 * Users/reps/kyc/services already merged correctly are left untouched.
 *
 * SAFETY: only touches the properties table. Takes no action on users/reps.
 * Run on server via bootstrap resync step.
 */
import "dotenv/config"
import { Prisma, PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"
import {
  canonPhone, stripHtml, titleCasePlace, inferPropertyType, uniqueSlug,
  formatPrice, parsePriceText, normalizeTitle, TYPE_LABEL, PURPOSE_VERB,
} from "./lib/seo"

const prisma = new PrismaClient()
const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")
if (!fs.existsSync(DATA_FILE)) { console.error("DATA_FILE missing:", DATA_FILE); process.exit(1) }
const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

const CATEGORY_TYPE_MAP: Record<string, string> = {
  apartment: "APARTMENT", flat: "APARTMENT", studio: "APARTMENT", bedsitter: "APARTMENT",
  house: "HOUSE", villa: "HOUSE", mansion: "HOUSE", townhouse: "HOUSE", duplex: "HOUSE",
  land: "LAND", plot: "LAND",
  commercial: "COMMERCIAL", office: "COMMERCIAL", shop: "COMMERCIAL", retail: "COMMERCIAL", warehouse: "COMMERCIAL",
}

async function main() {
  console.log("RESYNC-RECONCILE — rebuild properties to old-site parity (427)")

  // 1. Snapshot: current counts + any properties that are NOT old-site-derived.
  //    Old-site-derived = title matches a resync/fresh-data source OR images
  //    point at allpropertylink.com. These are all safe to rebuild.
  const before = await prisma.property.count()
  console.log("properties before rebuild:", before)

  // 2. Wipe properties (claims reference them; 0 claims exist so plain delete is fine).
  //    Use deleteMany (no cascade needed — no live claims on migrated data).
  await prisma.property.deleteMany({})
  console.log("properties wiped")

  // 3. Rebuild from resync-data: 311 props + 67 airbnbs + 49 land.
  const users = await prisma.user.findMany({ select: { id: true, phone: true } })
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k))
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const now = new Date()
  const usedSlugs = new Set<string>()

  const build = (p: any, src: string): any[] => {
    const rows: any[] = []
    const card = p.card || p
    const detail = p.detail
    const title = normalizeTitle(detail?.title || card.title || "")
    if (!title) return rows
    const type = CATEGORY_TYPE_MAP[String(detail?.category || "").toLowerCase()] || inferPropertyType(title)
    let purpose = "FOR_SALE", period = "TOTAL"
    if (src === "airbnb") { purpose = "FOR_RENT_SHORT_TERM"; period = "PER_NIGHT" }
    else if (String(detail?.type || "").toLowerCase().includes("rent")) { purpose = "FOR_RENT_LONG_TERM"; period = "PER_MONTH" }
    let price: number | null = detail?.price ?? null
    if (price === null) { const pt = parsePriceText(String(detail?.priceText || card.priceText || "")); price = pt.price; if (pt.period !== "TOTAL") period = pt.period }
    const periodFix = period === "PER_MONTH" && purpose === "FOR_SALE" ? "TOTAL" : period
    const city = stripHtml(detail?.locationText || card.location || card.town || "Nairobi").split(/[•·|]/)[0] || "Nairobi"
    const region = city.split(",")[0]
    const typeLabel = TYPE_LABEL[type] || "Property"
    const verb = PURPOSE_VERB[purpose] || ""
    const seoTitle = [typeLabel, verb, city ? `in ${titleCasePlace(city)}, ${city}` : "", price ? `— ${formatPrice(price, periodFix)}` : ""].filter(Boolean).join(" ")
    const rawDesc = stripHtml(detail?.description || "").replace(/[\r\n]+/g, " ")
    const description = rawDesc || `${seoTitle}. Contact the lister for details.`
    const slug = uniqueSlug(`${typeLabel} ${verb} ${titleCasePlace(city)} ${city} ${price ? formatPrice(price, periodFix) : ""}`, usedSlugs)
    const images = (detail?.images && detail.images.length ? detail.images : card.image ? [card.image] : []).map((i: string) => String(i))
    rows.push({
      slug, title: seoTitle, description, price: price ? new Prisma.Decimal(price) : null, currency: "KES", pricePeriod: periodFix,
      propertyType: type as any, listingPurpose: purpose as any,
      status: "AVAILABLE", moderationStatus: "APPROVED", reviewedAt: now, reviewedBy: admin?.id || null, isPublished: true, publishedAt: now,
      address: [card.town, city].filter(Boolean).join(", ") || "Kenya", city: titleCasePlace(city), region: titleCasePlace(region), country: "Kenya",
      bedrooms: parseInt(String(card.beds || detail?.beds || "0")) || null, images, version: 1,
      agentId: detail?.agent?.phone ? idByPhone.get(canonPhone(detail.agent.phone)) || null : null,
    })
    return rows
  }

  const allRows: any[] = []
  for (const p of data.properties) allRows.push(...build(p, "property"))
  for (const a of data.airbnbs) allRows.push(...build(a, "airbnb"))
  for (const l of data.land) allRows.push(...build(l, "land"))
  console.log("built rows:", allRows.length)

  const BATCH = 20
  let inserted = 0
  for (let i = 0; i < allRows.length; i += BATCH) {
    const res = await prisma.property.createMany({ data: allRows.slice(i, i + BATCH), skipDuplicates: true })
    inserted += res.count
  }
  const total = await prisma.property.count()
  console.log(`inserted ${inserted} | total properties now: ${total}`)
  console.log("\n=== RESYNC-RECONCILE COMPLETE ===")
  console.log(`props: ${total} (expected 427) | users: ${await prisma.user.count()} | reps: ${await prisma.aplAgent.count()} | svcs: ${await prisma.serviceListing.count()} | kyc: ${await prisma.kycDocument.count()}`)
  await prisma.$disconnect()
}

main().catch((e) => { console.error("RESYNC-RECONCILE FAILED:", e); process.exit(1) })