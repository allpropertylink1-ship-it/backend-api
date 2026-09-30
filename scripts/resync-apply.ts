/**
 * resync-apply.ts — Incremental merge of live-old-site data into cPanel DB.
 * Reads backend/prisma/resync-data/resync-data.json (from resync-live.ts).
 * NO WIPE: only inserts missing records and updates existing ones.
 *   Users  : match by canonPhone (primary) then email; insert missing, update
 *            existing (name/phone/status/rep/email), un-soft-delete.
 *            New users get mustChangePassword=true (Migrate@123 cohort).
 *   Reps   : upsert all 11 by email.
 *   Props  : dedupe by slug; insert only new; attach owner via phone→user.
 *            Old status preserved (land SOLD/RENTED kept; Pending/Booked →
 *            PENDING_REVIEW unpublished). Props/airbnbs come from publicly
 *            visible pages (= approval evidence) → APPROVED + published.
 *            coverImage = images[0].
 *   Airbnbs/Land : converted to properties, dedupe by slug.
 *   Fundis : converted to service listings on FUNDI shelves
 *            (general → general-fundi). Providers stay on service shelves.
 *   Services: provider details (from resync-live serviceDetails) converted
 *            to service listings; entries without detail are skipped+counted.
 *   KYC    : one row per user with documents, dedupe by userId+docNumber.
 * Idempotent — safe to run multiple times.
 */
import "dotenv/config"
import { Prisma, PrismaClient } from "@prisma/client"
import bcrypt from "bcryptjs"
import * as fs from "fs"
import * as path from "path"
import {
  canonPhone, stripHtml, titleCasePlace, inferPropertyType, clampDesc, uniqueSlug,
  formatPrice, parsePriceText, normalizeTitle, absOldUrl, TYPE_LABEL, PURPOSE_VERB,
} from "./lib/seo"

const prisma = new PrismaClient()
const HASH = bcrypt.hashSync("Migrate@123", 12)
const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")

if (!fs.existsSync(DATA_FILE)) { console.error("DATA_FILE missing:", DATA_FILE); process.exit(1) }
const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

// ---------------------------------------------------------------------------
const CATEGORY_TYPE_MAP: Record<string, string> = {
  apartment: "APARTMENT", flat: "APARTMENT", studio: "APARTMENT", bedsitter: "APARTMENT",
  house: "HOUSE", villa: "HOUSE", mansion: "HOUSE", townhouse: "HOUSE", duplex: "HOUSE",
  land: "LAND", plot: "LAND",
  commercial: "COMMERCIAL", office: "COMMERCIAL", shop: "COMMERCIAL", retail: "COMMERCIAL", warehouse: "COMMERCIAL",
}
const USER_TYPE_MAP: Record<string, { role: string; userTypes: string[] }> = {
  agent: { role: "AGENT", userTypes: ["AGENT"] },
  // Unified provider type: old-site fundis land here (FUNDI is never written).
  fundi: { role: "APPLICANT", userTypes: ["SERVICE_PROVIDER"] },
  provider: { role: "APPLICANT", userTypes: ["SERVICE_PROVIDER"] },
  propertyowner: { role: "APPLICANT", userTypes: ["PROPERTY_OWNER"] },
  admin: { role: "APPLICANT", userTypes: ["AGENT"] },
}
const CATEGORY_SLUG: Record<string, string> = {
  plumbing: "plumbing", electrical: "electrical", carpentry: "carpentry", painting: "painting", masonry: "masonry",
  cleaning: "cleaning", security: "security", "property-management": "property-management", landscaping: "landscaping",
}
const catFromText = (t: string): string => {
  const s = String(t || "").toLowerCase()
  if (s.includes("plumb")) return "plumbing"
  if (s.includes("electr")) return "electrical"
  if (s.includes("carpent") || s.includes("furniture") || s.includes("wood") || s.includes("cabinet")) return "carpentry"
  if (s.includes("paint") || s.includes("decorat") || s.includes("wallpaper")) return "painting"
  if (s.includes("mason") || s.includes("tile") || s.includes("brick")) return "masonry"
  if (s.includes("clean") || s.includes("laundry") || s.includes("wash")) return "cleaning"
  if (s.includes("secur") || s.includes("guard")) return "security"
  if (s.includes("property") || s.includes("manage") || s.includes("landlord")) return "property-management"
  if (s.includes("landscap") || s.includes("garden") || s.includes("lawn")) return "landscaping"
  return "general"
}

async function ensureCats() {
  const cats: [string, string, string, string][] = [
    ["Plumbing", "plumbing", "Professional plumbing services", "FUNDI"],
    ["Electrical", "electrical", "Electrical wiring and repairs", "FUNDI"],
    ["Carpentry", "carpentry", "Custom furniture and woodwork", "FUNDI"],
    ["Painting & Decorating", "painting", "Interior and exterior painting", "FUNDI"],
    ["Masonry & Tiling", "masonry", "Bricklaying, stonework, tiling", "FUNDI"],
    ["Cleaning Services", "cleaning", "Residential and commercial cleaning", "SERVICE_PROVIDER"],
    ["Security Services", "security", "24/7 security guard services", "SERVICE_PROVIDER"],
    ["Property Management", "property-management", "Full property management", "SERVICE_PROVIDER"],
    ["Landscaping & Gardening", "landscaping", "Garden design and maintenance", "SERVICE_PROVIDER"],
    ["General Service", "general", "Other services", "SERVICE_PROVIDER"],
    ["General Fundi", "general-fundi", "Other fundi services", "FUNDI"],
  ]
  for (const c of cats) {
    await prisma.serviceCategory.upsert({ where: { slug: c[1] }, update: {}, create: { name: c[0], slug: c[1], description: c[2], type: c[3] } })
  }
}

async function mergeReps() {
  console.log("\n[1] Upserting reps…")
  for (const r of data.reps) {
    await prisma.aplAgent.upsert({
      where: { email: r.email }, update: { fullName: r.fullName, phone: r.phone, agentCode: r.agentCode },
      create: { fullName: r.fullName, email: r.email, phone: r.phone, agentCode: r.agentCode, passwordHash: HASH, mustChangePassword: true, status: "ACTIVE" },
    })
  }
  const n = await prisma.aplAgent.count()
  console.log("  reps ready:", n)
}

async function mergeUsers() {
  console.log("\n[2] Merging users…")
  const reps = await prisma.aplAgent.findMany()
  const repByPhone = new Map(reps.map((a) => [canonPhone(a.phone), a]))
  const repByName = new Map<string, any>()
  for (const a of reps) repByName.set(a.fullName.toLowerCase(), a)
  // (Phase 1: no default rep — unmatched users stay Unassigned/null.)

  // existing users by phone and email
  const existing = await prisma.user.findMany({ select: { id: true, email: true, phone: true, deletedAt: true, firstName: true, lastName: true, aplAgentId: true, referredByAgentCode: true, accountStatus: true } })
  const idByPhone = new Map<string, string>()
  const idByEmail = new Map<string, string>()
  const recById = new Map<string, any>()
  for (const u of existing) {
    if (u.phone) idByPhone.set(canonPhone(u.phone), u.id)
    if (u.email) idByEmail.set(u.email.toLowerCase(), u.id)
    recById.set(u.id, u)
  }

  const usedEmails = new Set<string>(existing.map((u) => u.email ? u.email.toLowerCase() : "").filter(Boolean))
  const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

  let created = 0, updated = 0, skipped = 0, unDeleted = 0
  for (const u of data.users) {
    const phoneKey = canonPhone(u.phone)
    let recId = phoneKey ? idByPhone.get(phoneKey) : undefined
    const directEmail = validEmail(String(u.email || "").trim()) ? String(u.email).trim().toLowerCase() : ""
    if (!recId && directEmail) recId = idByEmail.get(directEmail)

    // resolve rep — Phase 1 (2026-09): no silent Gitonga fallback.
    // Unmatched users stay Unassigned (null) for the rep issues queue.
    let rep: any = null
    if (u.aplRepPhone && repByPhone.has(canonPhone(u.aplRepPhone))) rep = repByPhone.get(canonPhone(u.aplRepPhone))
    else if (u.aplRepName) rep = repByName.get(String(u.aplRepName).toLowerCase().trim()) || null
    const repId = rep?.id || null
    const repCode = rep?.agentCode || null

    const parts = String(u.displayName || "").trim().split(/\s+/)
    const firstName = parts[0] || "Unknown"
    const lastName = parts.slice(1).join(" ") || "User"
    const oldRole = String(u.role || "agent").toLowerCase()
    const map = USER_TYPE_MAP[oldRole] || { role: "APPLICANT", userTypes: ["AGENT"] }
    const status = String(u.status || "pending").toLowerCase()
    const accountStatus = status === "approved" ? "ACTIVE" : status === "rejected" ? "REJECTED" : "PENDING_APPROVAL"
    const kycStatus = status === "approved" ? "VERIFIED" : "NONE"
    const joinedAt = u.joinedAt ? new Date(String(u.joinedAt).replace(" ", "T") + "Z") : new Date()

    // email resolution: prefer real; else NULL (Phase 1: no fake emails).
    // Phone/OTP login keeps working; the rep issues queue chases the real one.
    let email: string | null
    if (directEmail) email = directEmail
    else email = null
    if (email) usedEmails.add(email)

    if (recId) {
      const rec = recById.get(recId)
      const upd: any = {}
      if (rec?.deletedAt) { upd.deletedAt = null; unDeleted++ }
      if (u.phone && !rec.phone) upd.phone = u.phone
      if (rec?.firstName === "Listing" || rec?.firstName === "Unknown") { upd.firstName = firstName; upd.lastName = lastName }
      if (!rec?.aplAgentId) { upd.aplAgentId = repId; upd.referredByAgentCode = repCode }
      if (rec?.accountStatus !== "ACTIVE" && accountStatus === "ACTIVE") { upd.accountStatus = accountStatus; upd.kycStatus = kycStatus; upd.approvedAt = rec.approvedAt || joinedAt }
      if (rec?.email && rec.email.startsWith("migrated_") && directEmail) upd.email = directEmail
      if (rec?.email && rec.email.startsWith("owner_") && directEmail) upd.email = directEmail
      if (Object.keys(upd).length) { await prisma.user.update({ where: { id: recId }, data: upd }); updated++ }
      else skipped++
    } else {
      const rec = email ? await prisma.user.findUnique({ where: { email } }) : null
      if (rec) {
        if (rec.deletedAt) { await prisma.user.update({ where: { id: rec.id }, data: { deletedAt: null } }); unDeleted++ }
        updated++
        continue
      }
      try {
        await prisma.user.create({
          data: {
            email,
            passwordHash: HASH,
            mustChangePassword: true,
            firstName, lastName,
            role: map.role as any, phone: u.phone || null,
            phoneVerified: !!u.phone, userTypes: map.userTypes as any,
            location: u.location && u.location !== "—" ? u.location : null,
            estateSubLocation: u.estate && u.estate !== "—" ? u.estate : null,
            specialties: u.specialty ? String(u.specialty).split(",").map((s: string) => s.trim()).filter(Boolean) : [],
            website: u.website && u.website !== "—" ? u.website : null,
            companyName: u.businessName || null,
            accountStatus: accountStatus as any, kycStatus: kycStatus as any,
            approvedAt: accountStatus === "ACTIVE" ? joinedAt : null,
            onboardingComplete: true,
            createdAt: joinedAt,
            aplAgentId: repId, referredByAgentCode: repCode,
          },
        })
        created++
      } catch (e: any) {
        console.log("  create fail", email, (e.message || "").slice(0, 60))
      }
    }
  }
  console.log(`  created ${created} | updated ${updated} | un-deleted ${unDeleted} | unchanged ${skipped}`)
  const total = await prisma.user.count()
  console.log("  total users now:", total)
}

async function mergeProperties() {
  console.log("\n[3] Merging properties (props + airbnbs + land)…")
  const users = await prisma.user.findMany({ select: { id: true, phone: true } })
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k))
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const existingSlugs = new Set((await prisma.property.findMany({ select: { slug: true } })).map((p) => p.slug))
  const now = new Date()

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
    const slug = uniqueSlug(`${typeLabel} ${verb} ${titleCasePlace(city)} ${city} ${price ? formatPrice(price, periodFix) : ""}`, existingSlugs)
    const images = (detail?.images && detail.images.length ? detail.images : card.image ? [card.image] : []).map((i: string) => String(i))
    // Old status preserved: land rows carry the admin status column.
    // Sold/Rented stay visible with their status; Pending/Booked go to the
    // review queue unpublished. Props/airbnbs scraped from public pages are
    // approval-evident → APPROVED + published.
    const rawStatus = String(card.status || "").toLowerCase()
    let status: "AVAILABLE" | "SOLD" | "RENTED" = "AVAILABLE"
    let moderation: "APPROVED" | "PENDING_REVIEW" = "APPROVED"
    let published = true
    if (/sold/.test(rawStatus)) status = "SOLD"
    else if (/rented/.test(rawStatus)) status = "RENTED"
    else if (/pending|booked/.test(rawStatus)) { moderation = "PENDING_REVIEW"; published = false }
    rows.push({
      slug, title: seoTitle, description, price: price ? new Prisma.Decimal(price) : null, currency: "KES", pricePeriod: periodFix,
      propertyType: type as any, listingPurpose: purpose as any,
      status, moderationStatus: moderation, reviewedAt: now, reviewedBy: admin?.id || null, isPublished: published, publishedAt: published ? now : null,
      coverImage: images[0] || null,
      address: [card.town, city].filter(Boolean).join(", ") || "Kenya", city: titleCasePlace(city), region: titleCasePlace(region), country: "Kenya",
      bedrooms: parseInt(String(card.beds || detail?.beds || "0")) || null, images, version: 1,
      agentId: detail?.agent?.phone ? idByPhone.get(canonPhone(detail.agent.phone)) || null : null,
    })
    return rows
  }

  let inserted = 0
  const allRows: any[] = []
  for (const p of data.properties) allRows.push(...build(p, "property"))
  for (const a of data.airbnbs) allRows.push(...build(a, "airbnb"))
  for (const l of data.land) allRows.push(...build(l, "land"))
  const BATCH = 20
  for (let i = 0; i < allRows.length; i += BATCH) {
    const res = await prisma.property.createMany({ data: allRows.slice(i, i + BATCH), skipDuplicates: true })
    inserted += res.count
  }
  const total = await prisma.property.count()
  console.log(`  built ${allRows.length} rows | inserted ${inserted} | total props now: ${total}`)
}

async function mergeFundisAndServices() {
  console.log("\n[4] Merging fundis + providers as service listings (kept distinct)…")
  const users = await prisma.user.findMany({ select: { id: true, phone: true, email: true } })
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k))
  const cats = await prisma.serviceCategory.findMany()
  const catBySlug = new Map(cats.map((c) => [c.slug, c.id]))
  const existing = await prisma.serviceListing.findMany({ select: { userId: true, title: true } })
  const existKey = new Set(existing.map((s) => `${s.userId}::${s.title}`))
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const now = new Date()
  let insertedFundis = 0, insertedProviders = 0, skippedNoOwner = 0, skippedNoDetail = 0

  // Fundis and providers are distinct shelves: a trade default for a fundi
  // resolves to general-fundi, for a provider it stays general (service).
  const catSlugFor = (category: string, src: "fundi" | "provider"): string => {
    const slug = CATEGORY_SLUG[catFromText(category)] || "general"
    if (src === "fundi" && slug === "general") return "general-fundi"
    return slug
  }

  const add = (src: "fundi" | "provider", ownerPhone: string | null, name: string, category: string, location: string, images: string[] = []) => {
    const uid = ownerPhone ? idByPhone.get(canonPhone(ownerPhone)) : null
    if (!uid) { skippedNoOwner++; return null }
    const catSlug = catSlugFor(category, src)
    const catId = catBySlug.get(catSlug) || catBySlug.get(src === "fundi" ? "general-fundi" : "general")!
    const city = titleCasePlace(String(location || "Kenya").split(" • ")[0].split(",")[0])
    const title = `${name} — ${category} in ${city || "Kenya"}`
    if (existKey.has(`${uid}::${title}`)) return null
    const description = `${name} offers ${category.toLowerCase()} services in ${city || "Kenya"}. Contact ${ownerPhone || "via platform"} for details.`
    existKey.add(`${uid}::${title}`)
    return prisma.serviceListing.create({
      data: { userId: uid, categoryId: catId, title, description, price: null, currency: "KES", pricePeriod: "TOTAL", location: city, city, region: city, images, coverImage: images[0] || null, status: "ACTIVE", moderationStatus: "APPROVED", reviewedAt: now, reviewedBy: admin?.id || null },
    })
  }

  for (const f of data.fundis) {
    try { if (await add("fundi", f.phone, f.name, f.specialty || "General Fundi", "Kenya")) insertedFundis++ } catch (e: any) { /* dup */ }
  }
  // Fallback: the earlier full provider dump (scraped-data/sync/providers.json,
  // 148 detailed profiles) covers provider pages whose live detail fetch fails
  // or that are no longer listed. Fresh detail wins on id collision.
  let fallbackCount = 0
  try {
    const fbPath = path.resolve(__dirname, "../../scraped-data/sync/providers.json")
    if (fs.existsSync(fbPath)) {
      const fb = JSON.parse(fs.readFileSync(fbPath, "utf8").replace(/^\uFEFF/, ""))
      const freshIds = new Set((data.services || []).map((s: any) => s.id))
      for (const p of fb) {
        if (p?.detail && !freshIds.has(p.card?.id ?? p.id)) {
          data.services.push({ id: p.card?.id ?? p.id, card: p.card || null, detail: p.detail, fallback: true })
          fallbackCount++
        }
      }
    }
  } catch (e: any) { console.log("  provider fallback skipped:", (e.message || "").slice(0, 80)) }
  console.log(`  provider fallback entries: ${fallbackCount}`)
  for (const s of data.services) {
    const d = s.detail
    if (!d) { skippedNoDetail++; continue }
    const loc = d.locationText || d.area || s.card?.town || "Kenya"
    try { if (await add("provider", d.agent?.phone || d.phone, d.title, d.category || s.card?.category || "General Service", loc, d.images || [])) insertedProviders++ } catch (e: any) { /* dup */ }
  }
  const total = await prisma.serviceListing.count()
  console.log(`  fundis +${insertedFundis} | providers +${insertedProviders} | no-owner ${skippedNoOwner} | no-detail ${skippedNoDetail} | total services now: ${total}`)
}

async function mergeKyc() {
  console.log("\n[5] Merging KYC documents…")
  const users = await prisma.user.findMany({ select: { id: true, phone: true, email: true } })
  const idByPhone = new Map(users.map((u) => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k))
  const idByEmail = new Map(users.map((u) => [u.email ? u.email.toLowerCase() : "", u.id]).filter(([k]) => k))
  const existing = new Set((await prisma.kycDocument.findMany({ select: { userId: true, documentNumber: true } })).map((k) => `${k.userId}::${k.documentNumber}`))
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  let inserted = 0
  for (const u of data.users) {
    if (!u.documents || !u.documents.length) continue
    let uid = u.phone ? idByPhone.get(canonPhone(u.phone)) : undefined
    if (!uid && u.email) uid = idByEmail.get(String(u.email).toLowerCase())
    if (!uid) continue
    const front = u.documents.find((d: any) => /front/i.test(d.type))
    const back = u.documents.find((d: any) => /back/i.test(d.type))
    const passport = u.documents.find((d: any) => /passport/i.test(d.type))
    if (!front && !back && !passport) continue
    const docNum = `OLD-${u.id}`
    const key = `${uid}::${docNum}`
    if (existing.has(key)) continue
    const verified = String(u.status || "").toLowerCase() === "approved"
    try {
      await prisma.kycDocument.create({
        data: {
          userId: uid, documentType: "NATIONAL_ID", documentNumber: docNum,
          frontImage: absOldUrl((front || passport || back).url),
          backImage: back ? absOldUrl(back.url) : null,
          businessPermit: passport && passport !== front ? absOldUrl(passport.url) : null,
          status: verified ? "VERIFIED" : "PENDING",
          verifiedAt: verified ? new Date() : null,
          verifiedBy: verified ? admin?.id || null : null,
          bioData: { migratedId: u.id },
        },
      })
      inserted++
    } catch (e: any) {}
  }
  const total = await prisma.kycDocument.count()
  console.log(`  inserted ${inserted} KYC | total KYC now: ${total}`)
}

async function main() {
  console.log("RESYNC-APPLY — incremental merge (no wipe)")
  console.log("source:", data.source)
  await ensureCats()
  await mergeReps()
  await mergeUsers()
  await mergeProperties()
  await mergeFundisAndServices()
  await mergeKyc()
  console.log("\n=== RESYNC-APPLY COMPLETE ===")
  console.log(`users: ${await prisma.user.count()} | reps: ${await prisma.aplAgent.count()} | props: ${await prisma.property.count()} | svcs: ${await prisma.serviceListing.count()} | kyc: ${await prisma.kycDocument.count()}`)
  await prisma.$disconnect()
}

main().catch((e) => { console.error("RESYNC-APPLY FAILED:", e); process.exit(1) })