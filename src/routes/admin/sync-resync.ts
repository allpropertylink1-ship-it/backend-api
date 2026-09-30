import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import { Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { invalidateCache } from "../../lib/cache-invalidate"
import { auditLogStore } from "../../lib/audit"

/**
 * sync-resync.ts — Server-side incremental merge for the old-site resync.
 * One-shot migration endpoint. Accepts the SAME shapes produced by
 * scripts/resync-live.ts (plus the sync/providers.json fallback merged by the
 * caller), section by section, so no single request does image downloads or
 * exceeds hosting timeouts:
 *
 *   POST /api/admin/sync-resync  { section: "reps",       reps }
 *   POST /api/admin/sync-resync  { section: "users",      users }
 *   POST /api/admin/sync-resync  { section: "properties", properties, airbnbs, land }
 *   POST /api/admin/sync-resync  { section: "services",   fundis, services }
 *   POST /api/admin/sync-resync  { section: "kyc",        users }
 *   POST /api/admin/sync-resync  { section: "finalize" }
 *
 * Merge rules mirror scripts/resync-apply.ts exactly:
 * - Users: canonPhone primary, email secondary; blank emails stay NULL;
 *   new users get mustChangePassword=true; rep link by rep phone then name,
 *   unmatched stay Unassigned (null); soft-deleted restored.
 * - Properties: dedupe by slug (insert-only); land SOLD/RENTED preserved,
 *   Pending/Booked → PENDING_REVIEW unpublished; coverImage = images[0].
 *   Images stay remote URLs here — POST /api/admin/migrate-images pulls them
 *   into /uploads/ afterwards (idempotent, resumable).
 * - Services: fundis → FUNDI shelves (general → general-fundi), providers →
 *   service shelves; dedupe by userId::title; coverImage set.
 * - KYC: one row per documented user, dedupe by userId::OLD-{id}.
 * Idempotent — every section is safe to re-run.
 */

const router = Router()

// --- helpers mirrored from scripts/lib/seo.ts (kept local so dist/ ships standalone) ---
const canonPhone = (p: unknown): string => String(p || "").replace(/\D/g, "").slice(-9)

function stripHtml(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#0?39;/g, "'").replace(/&quot;/gi, '"')
    .replace(/&rsquo;|&lsquo;/gi, "'").replace(/&ndash;|&mdash;/gi, "-")
    .replace(/\s{2,}/g, " ").trim()
}

function normalizeTitle(raw: string): string {
  let t = stripHtml(raw)
  t = t.replace(/\bi(?=\s+(?:bd|bed|bedroom|bedsitter)\b)/gi, "1")
  t = t.replace(/\bbd(?:room)?\b/gi, "Bedroom")
  t = t.replace(/\bbr\b/gi, "Bedroom")
  t = t.replace(/\bair bnb\b/gi, "Airbnb")
  t = t.replace(/\s{2,}/g, " ").trim()
  return t
}

function titleCasePlace(s: string): string {
  return String(s || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const isAcronym = w.length <= 4 && w === w.toUpperCase() && /^[A-Za-z]+$/.test(w)
      const hasMixed = w !== w.toUpperCase() && w !== w.toLowerCase()
      if (isAcronym || hasMixed) return w
      const lower = w.toLowerCase()
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(" ")
}

function inferPropertyType(title: string, current?: string): string {
  const t = String(title || "")
  if (/\b(?:office|shop|retail|store|commercial|warehouse|restaurant)\b/i.test(t)) return "COMMERCIAL"
  if (/\b(?:land|plot|acre|acres|ha\b|hectares?|plots?)\b|(?:[0-9]{1,3}\s*[*x×]\s*[0-9]{1,3})/i.test(t)) return "LAND"
  if (/\b(?:bedsitter|bedroom|maisonette|bungalow|villa|house|mansion|townhouse|duplex)\b/i.test(t)) return "HOUSE"
  if (/\b(?:apartment|flat|studio|single room|unit)\b/i.test(t)) return "APARTMENT"
  return current || "HOUSE"
}

function slugify(s: string): string {
  return s.toLowerCase()
    .replace(/&/g, " and ")
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80) || "listing"
}

function uniqueSlug(base: string, used: Set<string>): string {
  let slug = slugify(base)
  let n = 2
  while (used.has(slug)) slug = `${slugify(base)}-${n++}`
  used.add(slug)
  return slug
}

function formatPrice(price: number | null | undefined, period?: string, currency = "KES"): string {
  const n = Number(price)
  if (!n || Number.isNaN(n)) return ""
  const label = period === "PER_MONTH" ? "/month" : period === "PER_NIGHT" ? "/night" : period === "PER_WEEK" ? "/week" : ""
  return `${currency} ${n.toLocaleString("en-KE")}${label}`
}

function parsePriceText(raw: string): { price: number | null; period: string } {
  const m = String(raw || "").match(/(?:KES|KSh|Kshs?|KSH)\s*([\d,]+(?:\.\d+)?)\s*(\/?(?:month|mo|night|day|week|year|per month|per night|per day))?/i)
  if (!m) return { price: null, period: "TOTAL" }
  const price = parseFloat(m[1].replace(/,/g, ""))
  const p = (m[2] || "").toLowerCase().replace(/\//, "")
  const period = p.includes("night") ? "PER_NIGHT" : p.includes("week") ? "PER_WEEK" : p.includes("month") || p.includes("mo") ? "PER_MONTH" : "TOTAL"
  return { price, period }
}

function absOldUrl(url: string): string {
  if (!url) return ""
  if (/^https?:\/\//.test(url)) return url
  if (url.startsWith("//")) return `https:${url}`
  return `https://allpropertylink.com${url.startsWith("/") ? "" : "/"}${url}`
}

const TYPE_LABEL: Record<string, string> = { HOUSE: "House", APARTMENT: "Apartment", LAND: "Land", COMMERCIAL: "Commercial" }
const PURPOSE_VERB: Record<string, string> = { FOR_SALE: "for Sale", FOR_RENT_LONG_TERM: "to Let", FOR_RENT_SHORT_TERM: "Short-Term Rental" }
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

const HASH = bcrypt.hashSync("Migrate@123", 12)
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

// --- section handlers (mirror scripts/resync-apply.ts) ---

async function sectionReps(reps: any[]) {
  for (const r of reps) {
    await prisma.aplAgent.upsert({
      where: { email: r.email },
      update: { fullName: r.fullName, phone: r.phone, agentCode: r.agentCode },
      create: { fullName: r.fullName, email: r.email, phone: r.phone, agentCode: r.agentCode, passwordHash: HASH, mustChangePassword: true, status: "ACTIVE" },
    })
  }
  return { reps: await prisma.aplAgent.count() }
}

async function sectionUsers(users: any[]) {
  const reps = await prisma.aplAgent.findMany()
  const repByPhone = new Map(reps.map((a) => [canonPhone(a.phone), a]))
  const repByName = new Map<string, any>()
  for (const a of reps) repByName.set(a.fullName.toLowerCase(), a)

  const existing = await prisma.user.findMany({ select: { id: true, email: true, phone: true, deletedAt: true, firstName: true, lastName: true, aplAgentId: true, referredByAgentCode: true, accountStatus: true, approvedAt: true } })
  const idByPhone = new Map<string, string>()
  const idByEmail = new Map<string, string>()
  const recById = new Map<string, any>()
  for (const u of existing) {
    if (u.phone) idByPhone.set(canonPhone(u.phone), u.id)
    if (u.email) idByEmail.set(u.email.toLowerCase(), u.id)
    recById.set(u.id, u)
  }

  let created = 0, updated = 0, skipped = 0, unDeleted = 0
  for (const u of users) {
    const phoneKey = canonPhone(u.phone)
    let recId = phoneKey ? idByPhone.get(phoneKey) : undefined
    const directEmail = validEmail(String(u.email || "").trim()) ? String(u.email).trim().toLowerCase() : ""
    if (!recId && directEmail) recId = idByEmail.get(directEmail)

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
    const email: string | null = directEmail || null

    if (recId) {
      const rec = recById.get(recId)
      const upd: any = {}
      if (rec?.deletedAt) { upd.deletedAt = null; unDeleted++ }
      if (u.phone && !rec.phone) upd.phone = u.phone
      if (rec?.firstName === "Listing" || rec?.firstName === "Unknown") { upd.firstName = firstName; upd.lastName = lastName }
      if (!rec?.aplAgentId) { upd.aplAgentId = repId; upd.referredByAgentCode = repCode }
      if (rec?.accountStatus !== "ACTIVE" && accountStatus === "ACTIVE") { upd.accountStatus = accountStatus; upd.kycStatus = kycStatus; upd.approvedAt = rec.approvedAt || joinedAt }
      if (rec?.email && (rec.email.startsWith("migrated_") || rec.email.startsWith("owner_")) && directEmail) upd.email = directEmail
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
            email, passwordHash: HASH, mustChangePassword: true,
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
            onboardingComplete: true, createdAt: joinedAt,
            aplAgentId: repId, referredByAgentCode: repCode,
          },
        })
        created++
      } catch (e: any) {
        // unique race — counted as skipped, visible in report via total
        skipped++
      }
    }
  }
  return { created, updated, unDeleted, unchanged: skipped, totalUsers: await prisma.user.count() }
}

interface OwnerCtx {
  idByPhone: Map<string, string>
  nameIndex: Map<string, string[]>
}

const NAME_BLOCKLIST = new Set(["", "not provided", "n/a", "na", "—", "-", "admin", "unknown", "unknown user"])

function buildOwnerCtx(users: { id: string; phone: string | null; firstName: string; lastName: string; companyName: string | null }[]): OwnerCtx {
  const idByPhone = new Map<string, string>()
  const nameIndex = new Map<string, string[]>()
  for (const u of users) {
    if (u.phone) { const k = canonPhone(u.phone); if (k) idByPhone.set(k, u.id) }
    const dn = `${u.firstName || ""} ${u.lastName || ""}`.trim().toLowerCase()
    if (dn && !NAME_BLOCKLIST.has(dn)) {
      if (!nameIndex.has(dn)) nameIndex.set(dn, [])
      nameIndex.get(dn)!.push(u.id)
    }
    const co = String(u.companyName || "").trim().toLowerCase()
    if (co && !NAME_BLOCKLIST.has(co)) {
      if (!nameIndex.has(co)) nameIndex.set(co, [])
      nameIndex.get(co)!.push(u.id)
    }
  }
  return { idByPhone, nameIndex }
}

function ownerIdFor(card: any, detail: any, ctx: OwnerCtx): string | null {
  const ph = detail?.agent?.phone ? canonPhone(detail.agent.phone) : ""
  if (ph && ctx.idByPhone.has(ph)) return ctx.idByPhone.get(ph)!
  // Exact single-candidate name match (old admin tables carry the agent's
  // display name but no phone). Blocklisted/generic names never match.
  const nm = String(card.agent || detail?.agent?.contactPerson || detail?.agent?.company || "").trim().toLowerCase()
  if (nm && !NAME_BLOCKLIST.has(nm)) {
    const hits = ctx.nameIndex.get(nm)
    if (hits && hits.length === 1) return hits[0]
  }
  return null
}

function buildPropertyRow(p: any, src: string, ctx: OwnerCtx, existingSlugs: Set<string>, adminId: string | null, now: Date): any[] {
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
    // Flat admin-table rows (airbnbs/land) carry price in card.price, not card.priceText.
    if (price === null) { const pt = parsePriceText(String(detail?.priceText || card.priceText || card.price || "")); price = pt.price; if (pt.period !== "TOTAL") period = pt.period }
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
    // Old status preserved (land rows carry the admin status column).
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
      status, moderationStatus: moderation, reviewedAt: now, reviewedBy: adminId, isPublished: published, publishedAt: published ? now : null,
      coverImage: images[0] || null,
      address: [card.town, city].filter(Boolean).join(", ") || "Kenya", city: titleCasePlace(city), region: titleCasePlace(region), country: "Kenya",
      bedrooms: parseInt(String(card.beds || detail?.beds || "0")) || null, images, version: 1,
      agentId: ownerIdFor(card, detail, ctx),
    })
    return rows
}

async function buildRowsFor(properties: any[], airbnbs: any[], land: any[]) {
  const users = await prisma.user.findMany({ select: { id: true, phone: true, firstName: true, lastName: true, companyName: true } })
  const ctx = buildOwnerCtx(users)
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const existingSlugs = new Set((await prisma.property.findMany({ select: { slug: true } })).map((p) => p.slug))
  const now = new Date()
  const allRows: any[] = []
  for (const p of properties) allRows.push(...buildPropertyRow(p, "property", ctx, existingSlugs, admin?.id || null, now))
  for (const a of airbnbs) allRows.push(...buildPropertyRow(a, "airbnb", ctx, existingSlugs, admin?.id || null, now))
  for (const l of land) allRows.push(...buildPropertyRow(l, "land", ctx, existingSlugs, admin?.id || null, now))
  return allRows
}

async function sectionProperties(properties: any[], airbnbs: any[], land: any[]) {
  const allRows = await buildRowsFor(properties, airbnbs, land)
  // Idempotency guard: skip rows whose slug already exists with the SAME title
  // (re-push of an already-imported bundle). Genuine same-title collisions keep
  // their suffixed slug and still insert.
  const existing = await prisma.property.findMany({ select: { slug: true, title: true } })
  const titleBySlug = new Map(existing.map((p) => [p.slug, p.title]))
  const fresh: any[] = []
  let skippedDupPush = 0
  for (const row of allRows) {
    const prior = titleBySlug.get(row.slug)
    if (prior !== undefined && prior === row.title) { skippedDupPush++; continue }
    fresh.push(row)
  }
  let inserted = 0
  const BATCH = 20
  for (let i = 0; i < fresh.length; i += BATCH) {
    const res = await prisma.property.createMany({ data: fresh.slice(i, i + BATCH), skipDuplicates: true })
    inserted += res.count
  }
  return { built: allRows.length, skippedDupPush, inserted, totalProperties: await prisma.property.count() }
}

// Rollback helper for a bad window push (e.g. a full-bundle re-push that
// duplicated rows): counts (confirm:false) or HARD-deletes (confirm:true)
// non-deleted properties created inside [windowStart, windowEnd].
// Refuses unless the count matches expectedCount when provided.
async function sectionRollback(windowStart: string, windowEnd: string, confirm: boolean, expectedCount?: number) {
  const gte = new Date(windowStart)
  const lte = new Date(windowEnd)
  const rows = await prisma.property.findMany({
    where: { createdAt: { gte, lte }, deletedAt: null },
    select: { id: true, title: true, slug: true, createdAt: true, viewCount: true },
  })
  const touched = rows.filter((r) => (r.viewCount || 0) > 0).length
  if (!confirm) {
    return { count: rows.length, withViews: touched, sample: rows.slice(0, 10).map((r) => r.title) }
  }
  if (expectedCount !== undefined && rows.length !== expectedCount) {
    throw new Error(`refusing rollback: found ${rows.length}, expected ${expectedCount}`)
  }
  if (touched > 0) throw new Error(`refusing rollback: ${touched} rows already have views`)
  const res = await prisma.property.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } })
  return { deleted: res.count }
}

// Backfill pass for rows inserted before the card.price fallback + name-match
// owner fixes: matches by cover-image fingerprint (content-stable, unique per
// listing except generic placeholders) within the original insert window, and
// only fills currently-null price/agentId. Single-candidate only; the rest is
// reported for manual triage. Idempotent.
async function sectionRelink(properties: any[], airbnbs: any[], land: any[], windowStart: string, windowEnd: string) {
  const allRows = await buildRowsFor(properties, airbnbs, land)
  const gte = new Date(windowStart)
  const lte = new Date(windowEnd)
  let scanned = 0, relinkedOwner = 0, relinkedPrice = 0, ambiguous = 0, noMatch = 0, skippedPlaceholder = 0
  for (const row of allRows) {
    const cover = row.coverImage
    if (!cover || /placeholder/i.test(String(cover))) { skippedPlaceholder++; continue }
    scanned++
    const cands = await prisma.property.findMany({
      where: { coverImage: cover, createdAt: { gte, lte } },
      select: { id: true, price: true, agentId: true },
    })
    if (cands.length !== 1) { if (cands.length === 0) noMatch++; else ambiguous++; continue }
    const c = cands[0]
    const patch: any = {}
    if (!c.agentId && row.agentId) { patch.agentId = row.agentId; relinkedOwner++ }
    if ((c.price === null || c.price === undefined) && row.price !== null && row.price !== undefined) { patch.price = row.price; patch.pricePeriod = row.pricePeriod; relinkedPrice++ }
    if (Object.keys(patch).length) await prisma.property.update({ where: { id: c.id }, data: patch })
  }
  return { scanned, relinkedOwner, relinkedPrice, ambiguous, noMatch, skippedPlaceholder, totalProperties: await prisma.property.count() }
}

async function sectionServices(fundis: any[], services: any[]) {
  const users = await prisma.user.findMany({ select: { id: true, phone: true, email: true } })
  const idByPhone = new Map(users.map((u): [string, string] => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k))
  const cats = await prisma.serviceCategory.findMany()
  const catBySlug = new Map(cats.map((c) => [c.slug, c.id]))
  const existing = await prisma.serviceListing.findMany({ select: { userId: true, title: true } })
  const existKey = new Set(existing.map((s) => `${s.userId}::${s.title}`))
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  const now = new Date()
  let insertedFundis = 0, insertedProviders = 0, skippedNoOwner = 0, skippedNoDetail = 0

  const catSlugFor = (category: string, src: "fundi" | "provider"): string => {
    const slug = CATEGORY_SLUG[catFromText(category)] || "general"
    if (src === "fundi" && slug === "general") return "general-fundi"
    return slug
  }

  const add = async (src: "fundi" | "provider", ownerPhone: string | null, name: string, category: string, location: string, images: string[] = []) => {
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

  for (const f of fundis) {
    try { if (await add("fundi", f.phone, f.name, f.specialty || "General Fundi", "Kenya")) insertedFundis++ } catch { /* dup */ }
  }
  for (const s of services) {
    const d = s.detail
    if (!d) { skippedNoDetail++; continue }
    const loc = d.locationText || d.area || s.card?.town || "Kenya"
    try { if (await add("provider", d.agent?.phone || d.phone, d.title, d.category || s.card?.category || "General Service", loc, d.images || [])) insertedProviders++ } catch { /* dup */ }
  }
  return { insertedFundis, insertedProviders, skippedNoOwner, skippedNoDetail, totalServices: await prisma.serviceListing.count() }
}

async function sectionKyc(users: any[]) {
  const allUsers = await prisma.user.findMany({ select: { id: true, phone: true, email: true } })
  const idByPhone = new Map(allUsers.map((u): [string, string] => [u.phone ? canonPhone(u.phone) : "", u.id]).filter(([k]) => k))
  const idByEmail = new Map(allUsers.map((u): [string, string] => [u.email ? u.email.toLowerCase() : "", u.id]).filter(([k]) => k))
  const existing = new Set((await prisma.kycDocument.findMany({ select: { userId: true, documentNumber: true } })).map((k) => `${k.userId}::${k.documentNumber}`))
  const admin = await prisma.admin.findFirst({ orderBy: { createdAt: "asc" } })
  let inserted = 0
  for (const u of users) {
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
      existing.add(key)
      inserted++
    } catch { /* dup */ }
  }
  return { inserted, totalKyc: await prisma.kycDocument.count() }
}

// After /api/admin/migrate-images pulls gallery files into /uploads/, point
// each row's coverImage at its (now local) first gallery image. Only touches
// rows whose cover is still remote while images[0] is already local.
// Idempotent — safe to run after every migrate-images pass.
async function sectionSyncCovers() {
  const isRemote = (u: string | null) => !!u && !u.startsWith("/uploads/")
  let propsFixed = 0, svcsFixed = 0, propsScanned = 0, svcsScanned = 0
  const props = await prisma.property.findMany({ select: { id: true, images: true, coverImage: true } })
  for (const p of props) {
    const imgs = (p.images || []) as string[]
    if (isRemote(p.coverImage) && imgs.length && !isRemote(imgs[0])) {
      await prisma.property.update({ where: { id: p.id }, data: { coverImage: imgs[0] } })
      propsFixed++
    }
    propsScanned++
  }
  const svcs = await prisma.serviceListing.findMany({ select: { id: true, images: true, coverImage: true } })
  for (const s of svcs) {
    const imgs = (s.images || []) as string[]
    if (isRemote(s.coverImage) && imgs.length && !isRemote(imgs[0])) {
      await prisma.serviceListing.update({ where: { id: s.id }, data: { coverImage: imgs[0] } })
      svcsFixed++
    }
    svcsScanned++
  }
  return { propsScanned, propsFixed, svcsScanned, svcsFixed }
}

router.post("/", requireAdmin, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  const body = (req.body || {}) as {
    section?: string; source?: string; windowStart?: string; windowEnd?: string;
    confirm?: boolean; expectedCount?: number;
    reps?: any[]; users?: any[];
    properties?: any[]; airbnbs?: any[]; land?: any[];
    fundis?: any[]; services?: any[];
  }
  const section = String(body.section || "")
  try {
    let report: Record<string, unknown> = {}
    if (section === "reps") report = await sectionReps(body.reps || [])
    else if (section === "users") report = await sectionUsers(body.users || [])
    else if (section === "properties") report = await sectionProperties(body.properties || [], body.airbnbs || [], body.land || [])
    else if (section === "services") report = await sectionServices(body.fundis || [], body.services || [])
    else if (section === "kyc") report = await sectionKyc(body.users || [])
    else if (section === "relink") report = await sectionRelink(body.properties || [], body.airbnbs || [], body.land || [], String(body.windowStart || ""), String(body.windowEnd || ""))
    else if (section === "sync-covers") report = await sectionSyncCovers()
    else if (section === "rollback") report = await sectionRollback(String(body.windowStart || ""), String(body.windowEnd || ""), body.confirm === true, body.expectedCount)
    else if (section === "finalize") {
      await invalidateCache("properties", "services")
      report = {
        users: await prisma.user.count(),
        reps: await prisma.aplAgent.count(),
        properties: await prisma.property.count(),
        services: await prisma.serviceListing.count(),
        kyc: await prisma.kycDocument.count(),
      }
    } else {
      res.status(400).json({ success: false, error: "unknown section (reps|users|properties|services|kyc|relink|sync-covers|rollback|finalize)" })
      return
    }
    await auditLogStore.create({
      action: "RESYNC_MERGE",
      entityType: `sync-resync:${section}`,
      newData: { source: body.source || null, report },
      ipAddress: req.ip,
    })
    res.json({ success: true, section, elapsedSeconds: Math.round((Date.now() - startedAt) / 1000), report })
  } catch (e) {
    res.status(500).json({ success: false, section, error: String((e as Error)?.message || e).slice(0, 300) })
  }
})

export default router
