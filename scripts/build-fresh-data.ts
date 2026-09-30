/**
 * build-fresh-data.ts — Staging build for the FRESH transfer.
 * Reads old-site scrapes + sync dumps, applies canonical APL-rep mapping,
 * normalizes users/listings/KYC with SEO titles, and writes:
 *   backend/prisma/fresh-data/*.json      (what fresh-transfer.ts will import)
 *   scraped-data/fresh/review.xlsx        (human review sheet)
 * No DB writes. Run: npx tsx scripts/build-fresh-data.ts
 */
import * as fs from "fs"
import * as path from "path"
import ExcelJS from "exceljs"
import {
  canonPhone, normName, stripHtml, normalizeTitle, cleanLocation, clampDesc, uniqueSlug,
  inferPropertyType, formatPrice, parsePriceText, extractAgent, titleCasePlace, TYPE_LABEL, PURPOSE_VERB,
} from "./lib/seo"

const DATA = path.resolve(__dirname, "../../scraped-data")
const OUT = path.join(__dirname, "../prisma/fresh-data")
const REVIEW = path.join(DATA, "fresh")

const readJson = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8").replace(/^\uFEFF/, ""))

// ---------------------------------------------------------------------------
// Canonical APL representatives (user-confirmed 2026-08-03)
// ---------------------------------------------------------------------------
const REPS = [
  { fullName: "Sophia Kawira",     phone: "+254720611032", email: "muriukisophia@gmail.com",   agentCode: "APL-SOP-008-08/26" },
  { fullName: "Loise Kimaru",      phone: "+254743522155", email: "loisekimaru57@gmail.com",    agentCode: "APL-LOI-005-08/26" },
  { fullName: "Florentina Nyakara",phone: "+254715469172", email: "florentinanyakara@gmail.com",agentCode: "APL-FLO-003-08/26" },
  { fullName: "Winfred Nzomo",     phone: "+254719374164", email: "winnynzomo20@gmail.com",     agentCode: "APL-WIN-010-08/26" },
  { fullName: "Gitonga Wathanga",  phone: "+254736682428", email: "wamuchau@gmail.com",         agentCode: "APL-GIT-001-08/26" },
  { fullName: "Lucy Wamaitha",     phone: "+254712713887", email: "mubealucy@gmail.com",        agentCode: "APL-LUC-006-08/26" },
  { fullName: "Margaret Njoki",    phone: "+254798813982", email: "margaret.njoki@apl.co.ke",   agentCode: "APL-MAR-007-08/26", emailPlaceholder: true },
  { fullName: "Tabitha Mwalukumbi",phone: "+254722214388", email: "tabitha.mwalukumbi@apl.co.ke",agentCode: "APL-TAB-009-08/26", emailPlaceholder: true },
  { fullName: "Faith Ng'endo",     phone: "+254114266003", email: "faithngendo00@gmail.com",    agentCode: "APL-FAI-002-08/26" },
  { fullName: "Leah Wangui",       phone: "+254703315660", email: "leahwangui60@gmail.com",     agentCode: "APL-LEA-004-08/26" },
] as const

const REP_BY_PHONE = new Map(REPS.map((r) => [canonPhone(r.phone), r.fullName]))
// name-only fallbacks (old site sometimes stored no phone for the rep)
const REP_BY_NAME: Record<string, string> = {
  "sophiakawira": "Sophia Kawira", "sophiakawera": "Sophia Kawira", "sophiamuriuki": "Sophia Kawira", "sophie": "Sophia Kawira", "sophia": "Sophia Kawira", "kawiramuriuki": "Sophia Kawira", "sophiamurioki": "Sophia Kawira",
  "loisekimaru": "Loise Kimaru", "loise": "Loise Kimaru",
  "florentinanyakara": "Florentina Nyakara", "florentina": "Florentina Nyakara",
  "winfrednzomo": "Winfred Nzomo", "winfred": "Winfred Nzomo", "winny": "Winfred Nzomo",
  "gitonga": "Gitonga Wathanga", "gitongawathanga": "Gitonga Wathanga",
  "lucywamaitha": "Lucy Wamaitha", "lucy": "Lucy Wamaitha",
  "margaretnjoki": "Margaret Njoki", "margaret": "Margaret Njoki",
  "tabithamwalukumbi": "Tabitha Mwalukumbi", "tabitha": "Tabitha Mwalukumbi",
}
const UNASSIGNED_REP = "UNASSIGNED" // Phase 1 (2026-09): no silent Gitonga fallback

const repByEmail = new Map(REPS.map((r) => [r.email.toLowerCase(), r.fullName]))

// ---------------------------------------------------------------------------
// Load sources
// ---------------------------------------------------------------------------
const rawUsers = readJson<any[]>("all-users-scraped-2026-07-26.json")   // 256 incl. late-scrape ids 489–509
const mergedUsers = readJson<any[]>("all-users.json")                    // 236 richer (businessName)
const syncProps = readJson<any[]>("sync/properties.json")                // 159
const syncStays = readJson<any[]>("sync/stays.json")                     // 41
const syncLand = readJson<any[]>("sync/land.json")                       // 37
const syncProviders = readJson<any[]>("sync/providers.json")             // 148
const syncFundis = readJson<any[]>("sync/fundis.json")                   // 16
const fundis = readJson<any[]>("fundis.json")
const services = readJson<any[]>("services.json")

// merge raw + merged (merged wins for shared keys, raw supplies late-scraped ids)
const mergedById = new Map(mergedUsers.map((u) => [String(u.id), u]))
const users = rawUsers.map((u) => ({ ...(mergedById.get(String(u.id)) || {}), ...u, id: u.id }))
console.log(`users total: ${users.length} (merged lookup: ${mergedById.size})`)

const mergedIds = new Set(mergedUsers.map((u) => String(u.id)))
const lateUsers = users.filter((u) => !mergedIds.has(String(u.id)))
console.log(`late-scrape users (not in all-users.json): ${lateUsers.length}`)

// ---------------------------------------------------------------------------
// 1. Rep assignment
// ---------------------------------------------------------------------------
const repAssignment = (u: any): { repName: string; via: string } => {
  const phone = canonPhone(u.aplRepPhone)
  if (phone && REP_BY_PHONE.has(phone)) return { repName: REP_BY_PHONE.get(phone)!, via: `phone ${phone}` }
  const name = normName(u.aplRepName)
  if (name && REP_BY_NAME[name]) return { repName: REP_BY_NAME[name], via: `name "${u.aplRepName}"` }
  return { repName: UNASSIGNED_REP, via: "unassigned (no rep)" }
}

const repStats = new Map<string, { via: string[]; count: number }>()
for (const r of REPS) repStats.set(r.fullName, { via: [], count: 0 })
repStats.set(UNASSIGNED_REP, { via: [], count: 0 })

for (const u of users) {
  const a = repAssignment(u)
  const s = repStats.get(a.repName)!
  s.count++
  if (s.via.length < 3 && !s.via.includes(a.via)) s.via.push(a.via)
}
console.log("\nRep assignment:")
for (const [name, s] of repStats) console.log(`  ${name.padEnd(22)} ${String(s.count).padStart(4)} users  (${s.via.join(", ")})`)

// ---------------------------------------------------------------------------
// 2. Email recovery (old-site email → sync listing emails)
// ---------------------------------------------------------------------------
const syncEmailByPhone = new Map<string, string>()
const addSyncEmail = (phone: unknown, email: unknown) => {
  const k = canonPhone(phone)
  const e = String(email || "").trim()
  if (k && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !syncEmailByPhone.has(k)) syncEmailByPhone.set(k, e)
}
for (const s of [...syncProps, ...syncStays, ...syncLand, ...syncFundis, ...syncProviders]) {
  const a = extractAgent(s.detail?.agent)
  addSyncEmail(a.phone, a.email)
}
const fundiEmailByPhone = new Map<string, string>()
for (const f of fundis) {
  const k = canonPhone(f.phone)
  const e = String(f.email || "").trim()
  if (k && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fundiEmailByPhone.set(k, e)
}

const usedEmails = new Set<string>()
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/�|—/.test(e)
const resolveEmail = (u: any): { email: string | null; recovered: boolean; note: string } => {
  const direct = String(u.email || "").trim()
  if (validEmail(direct)) return { email: direct, recovered: false, note: "" }
  const fromFundi = fundiEmailByPhone.get(canonPhone(u.phone))
  const fromSync = syncEmailByPhone.get(canonPhone(u.phone))
  const cand = fromFundi || fromSync || ""
  if (cand) {
    const dedup = cand.toLowerCase()
    if (!usedEmails.has(dedup)) {
      usedEmails.add(dedup)
      return { email: cand, recovered: true, note: `recovered from ${fromFundi ? "fundis.json" : "sync listings"} (was "${u.email}")` }
    }
  }
  // Phase 1 (2026-09): no invented emails — blank stays blank (NULL).
  return { email: null, recovered: false, note: "no email in any source (blank until owner/rep supplies it)" }
}

// ---------------------------------------------------------------------------
// 3. Normalize users
// ---------------------------------------------------------------------------
const USER_TYPES: Record<string, { role: string; userTypes: string[] }> = {
  agent: { role: "AGENT", userTypes: ["AGENT"] },
  // Unified provider type: old fundis land here (FUNDI is never written).
  fundi: { role: "APPLICANT", userTypes: ["SERVICE_PROVIDER"] },
  provider: { role: "APPLICANT", userTypes: ["SERVICE_PROVIDER"] },
  propertyowner: { role: "APPLICANT", userTypes: ["PROPERTY_OWNER"] },
}

const userPhoneIndex = new Map<string, any>()
const usersOut: any[] = []
for (const u of users) {
  const oldRole = String(u.role || "agent").toLowerCase()
  const map = USER_TYPES[oldRole] || { role: "APPLICANT", userTypes: ["AGENT"] }
  const oldStatus = String(u.status || "pending").toLowerCase()
  const accountStatus = oldStatus === "approved" ? "ACTIVE" : oldStatus === "rejected" ? "REJECTED" : "PENDING_APPROVAL"
  const kycStatus = oldStatus === "approved" ? "VERIFIED" : "NONE"

  const parts = String(u.displayName || "").trim().split(/\s+/)
  const firstName = parts[0] || "Unknown"
  const lastName = parts.slice(1).join(" ") || "User"
  const city = cleanLocation(String(u.location || ""))
  const estate = String(u.estate || "").trim() === "—" ? "" : String(u.estate || "").trim()
  const specialties = String(u.specialty || "").replace(/^—$/, "").split(",").map((s: string) => s.trim()).filter(Boolean)
  const emailFix = resolveEmail(u)
  const rep = repAssignment(u)
  const repRec = REPS.find((r) => r.fullName === rep.repName)

  const out = {
    oldId: u.id,
    firstName, lastName, displayName: String(u.displayName || ""),
    email: emailFix.email ? emailFix.email.toLowerCase() : null,
    emailRecovered: emailFix.recovered,
    emailNote: emailFix.note,
    phone: String(u.phone || "").trim() || null,
    role: map.role, userTypes: map.userTypes,
    accountStatus, kycStatus,
    location: city || null, estateSubLocation: estate || null,
    specialties, website: String(u.website || "").trim() || null,
    companyName: String(u.businessName || u.companyName || "").trim() || null,
    category: String(u.category || "").trim() || null,
    joinedAt: u.joinedAt,
    documents: Array.isArray(u.documents) ? u.documents.map((d: any) => ({ type: String(d.type || ""), url: String(d.url || "") })).filter((d: any) => d.url) : [],
    repName: rep.repName,
    repVia: rep.via,
    repEmail: repRec?.email || null,
    repAgentCode: repRec?.agentCode || null,
  }
  usersOut.push(out)
  if (out.phone) userPhoneIndex.set(canonPhone(out.phone), out)
  if (out.email && !usedEmails.has(out.email)) usedEmails.add(out.email)
}
console.log(`\nusers normalized: ${usersOut.length} | recovered emails: ${usersOut.filter((u) => u.emailRecovered).length} | blank emails: ${usersOut.filter((u) => !u.email).length}`)

// ---------------------------------------------------------------------------
// 4. Property listings (sync properties + stays + land)
// ---------------------------------------------------------------------------
const usedSlugs = new Set<string>()
const propertiesOut: any[] = []

const CATEGORY_TYPE_MAP: Record<string, string> = {
  apartment: "APARTMENT", flat: "APARTMENT", studio: "APARTMENT", bedsitter: "APARTMENT", "bedsitter & studio": "APARTMENT",
  house: "HOUSE", villa: "HOUSE", mansion: "HOUSE", townhouse: "HOUSE", duplex: "HOUSE",
  land: "LAND", plot: "LAND",
  commercial: "COMMERCIAL", office: "COMMERCIAL", shop: "COMMERCIAL", retail: "COMMERCIAL", warehouse: "COMMERCIAL",
}

const propertyRecord = (src: string, item: any) => {
  const card = item.card || {}
  const detail = item.detail || {}
  const agent = extractAgent(detail.agent || card.agent)
  const owner = userPhoneIndex.get(canonPhone(agent.phone)) || null
  const title = normalizeTitle(detail.title || card.title || card.name || "")
  const type = CATEGORY_TYPE_MAP[String(detail.category || "").toLowerCase()] || inferPropertyType(title)

  let purpose = "FOR_SALE"
  let period = "TOTAL"
  if (src === "stays") { purpose = "FOR_RENT_SHORT_TERM"; period = "PER_NIGHT" }
  else if (String(detail.type || card.badge || "").toLowerCase().includes("rent")) { purpose = "FOR_RENT_LONG_TERM"; period = "PER_MONTH" }
  else if (String(detail.type || card.badge || "").toLowerCase().includes("shortlet")) { purpose = "FOR_RENT_SHORT_TERM"; period = "PER_NIGHT" }

  let price: number | null = null
  if (typeof detail.price === "number") price = detail.price
  else if (detail.price) price = parsePriceText(String(detail.price)).price
  if (price === null) {
    const pt = parsePriceText(String(detail.priceText || card.priceText || ""))
    price = pt.price
    if (pt.period !== "TOTAL") period = pt.period
  }
  const periodFix = period === "PER_MONTH" && purpose === "FOR_SALE" ? "TOTAL" : period

  const city = cleanLocation(detail.locationText ? String(detail.locationText).split(/[•·|]/)[0] : card.town)
  const area = detail.area ? titleCasePlace(stripHtml(String(detail.area)).replace(/[•·|]$/, "").trim()) : (card.area ? titleCasePlace(String(card.area)) : "")
  const region = city.split(",")[0]

  const typeLabel = TYPE_LABEL[type] || "Property"
  const verb = PURPOSE_VERB[purpose] || ""
  const seoTitle = [typeLabel, verb, area ? `in ${area}, ${city}` : city ? `in ${city}` : "", price ? `— ${formatPrice(price, periodFix)}` : ""].filter(Boolean).join(" ")
  const rawDesc = stripHtml(String(detail.description || "")).replace(/[\r\n]+/g, " ").trim()
  const description = rawDesc || `${seoTitle}. Contact the lister for details, price, and availability.`
  const seoDescription = clampDesc(description)
  const slug = uniqueSlug(`${typeLabel} ${verb} ${area} ${city} ${price ? formatPrice(price, periodFix).replace(/[^a-z0-9]/gi, " ") : ""}`, usedSlugs)

  const images = (Array.isArray(detail.images) ? detail.images : []).map((i: string) => String(i))
  if (!images.length && card.image) images.push(String(card.image))

  const out = {
    oldId: card.id ?? detail.id,
    slug,
    title: seoTitle,
    originalTitle: title,
    description,
    seoDescription,
    price, currency: "KES", pricePeriod: periodFix,
    propertyType: type, listingPurpose: purpose,
    address: [area, city].filter(Boolean).join(", ") || "Kenya",
    city: city || "Nairobi", region: region || city || "Nairobi",
    bedrooms: parseInt(String(card.beds || detail.beds || "0")) || null,
    area: null,
    images: images.map((u: string) => (u.startsWith("/") ? `https://allpropertylink.com${u}` : u)),
    ownerPhone: agent.phone || null,
    ownerEmail: agent.email || null,
    ownerName: agent.contactPerson || agent.company || null,
    src,
    fixes: [] as string[],
  }
  propertiesOut.push(out)
}

for (const p of syncProps) propertyRecord("properties", p)
for (const s of syncStays) propertyRecord("stays", s)
for (const l of syncLand) propertyRecord("land", l)
console.log(`\nproperties built: ${propertiesOut.length} (props ${syncProps.length} + stays ${syncStays.length} + land ${syncLand.length})`)

// ---------------------------------------------------------------------------
// 5. Service listings (providers + fundis)
// ---------------------------------------------------------------------------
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

const servicesOut: any[] = []
for (const p of syncProviders) {
  const card = p.card || {}
  const detail = p.detail || {}
  const agent = extractAgent(detail.agent || card.agent)
  const owner = userPhoneIndex.get(canonPhone(agent.phone)) || null
  const company = stripHtml(detail.agent?.company) || card.name || agent.contactPerson || agent.company || "Provider"
  const category = String(detail.category || card.category || "General Service")
  const catSlug = CATEGORY_SLUG[catFromText(category)] || "general"
  const location = titleCasePlace(String(detail.locationText || detail.area || card.area || "Kenya").split(" • ")[0])
  const city = location.split(",")[0]
  const title = `${category} Services in ${location}`
  const seoTitle = `${company} — ${category} in ${city || "Kenya"}`
  const description = `${company} offers ${category.toLowerCase()} services in ${location || "Kenya"}. Contact ${agent.contactPerson || company} at ${agent.phone || "N/A"} for details.`
  const slug = uniqueSlug(`${company} ${category} ${location}`, usedSlugs)
  const images = (Array.isArray(detail.images) ? detail.images : []).map((i: string) => String(i)).filter((i: string) => !i.includes("default_avatar"))
  servicesOut.push({
    oldId: card.id, slug,
    title: seoTitle, description, seoDescription: clampDesc(description),
    category: catSlug, categoryLabel: category,
    price: null, currency: "KES", pricePeriod: "TOTAL",
    location, city, region: city,
    images: images.map((u: string) => (u.startsWith("/") ? `https://allpropertylink.com${u}` : u)),
    ownerPhone: agent.phone || null, ownerEmail: agent.email || null, ownerName: company,
    src: "providers",
  })
}

for (const f of syncFundis) {
  const card = f.card || {}
  const detail = f.detail || {}
  const agent = extractAgent(detail.agent || card.agent)
  const owner = userPhoneIndex.get(canonPhone(agent.phone)) || null
  const name = detail.title || card.name || agent.contactPerson || "Fundi"
  const category = String(detail.category || card.category || "General Fundi")
  const catSlug = CATEGORY_SLUG[catFromText(category)] || "general-fundi"
  const location = titleCasePlace(String(detail.locationText || detail.area || card.location || "Kenya").split(" • ")[0])
  const title = `${category} Services in ${location}`
  const seoTitle = `${name} — ${category} in ${location || "Kenya"}`
  const description = `${name} offers ${category.toLowerCase()} services in ${location || "Kenya"}. Contact ${agent.phone || "N/A"} for details.`
  const slug = uniqueSlug(`${name} ${category} ${location}`, usedSlugs)
  const images = (Array.isArray(detail.images) ? detail.images : []).map((i: string) => String(i))
  servicesOut.push({
    oldId: card.id, slug,
    title: seoTitle, description, seoDescription: clampDesc(description),
    category: catSlug, categoryLabel: category,
    price: null, currency: "KES", pricePeriod: "TOTAL",
    location, city: location, region: location,
    images: images.map((u: string) => (u.startsWith("/") ? `https://allpropertylink.com${u}` : u)),
    ownerPhone: agent.phone || null, ownerEmail: agent.email || null, ownerName: name,
    src: "fundis",
  })
}
console.log(`services built: ${servicesOut.length} (providers ${syncProviders.length} + fundis ${syncFundis.length})`)

// unmatched owners → will be created as users during import
const propOwnerPhones = new Set(propertiesOut.map((p) => p.ownerPhone && canonPhone(p.ownerPhone)).filter(Boolean))
const svcOwnerPhones = new Set(servicesOut.map((s) => s.ownerPhone && canonPhone(s.ownerPhone)).filter(Boolean))
const unmatchedPropOwners = [...propOwnerPhones].filter((p) => !userPhoneIndex.has(p))
const unmatchedSvcOwners = [...svcOwnerPhones].filter((p) => !userPhoneIndex.has(p))
console.log(`\nlisting owners WITHOUT user account: props ${unmatchedPropOwners.length}, services ${unmatchedSvcOwners.length}`)

// ---------------------------------------------------------------------------
// 6. KYC docs from old-site documents (one row per user: front/back/passport)
// ---------------------------------------------------------------------------
const kycOut: any[] = []
for (const u of usersOut) {
  const front = u.documents.find((d: any) => /id_front|id front|front/i.test(d.type))
  const back = u.documents.find((d: any) => /id_back|id back|back/i.test(d.type))
  const passport = u.documents.find((d: any) => /passport/i.test(d.type))
  if (!front && !back && !passport) continue
  kycOut.push({
    oldUserId: u.oldId,
    documentType: "NATIONAL_ID",
    documentNumber: `OLD-${u.oldId}`,
    frontImage: absUrl((front || passport || back).url),
    backImage: back ? absUrl(back.url) : (front ? null : null),
    businessPermit: passport && passport !== front ? absUrl(passport.url) : null,
    status: u.accountStatus === "ACTIVE" ? "VERIFIED" : "PENDING",
  })
}
console.log(`kyc docs: ${kycOut.length}`)

function absUrl(url: string): string {
  if (!url) return ""
  if (/^https?:\/\//.test(url)) return url
  return `https://allpropertylink.com${url.startsWith("/") ? "" : "/"}${url}`
}

// ---------------------------------------------------------------------------
// 7. Write outputs
// ---------------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(REVIEW, { recursive: true })
const bundle = {
  generatedAt: new Date().toISOString(),
  reps: REPS,
  users: usersOut,
  properties: propertiesOut,
  services: servicesOut,
  kyc: kycOut,
}
fs.writeFileSync(path.join(OUT, "fresh-data.json"), JSON.stringify(bundle, null, 2))
fs.writeFileSync(path.join(REVIEW, "fresh-data.json"), JSON.stringify(bundle, null, 2))
console.log(`\nWrote ${path.join(OUT, "fresh-data.json")} (${(fs.statSync(path.join(OUT, "fresh-data.json")).size / 1024 / 1024).toFixed(2)} MB)`)

// ---------------------------------------------------------------------------
// 8. Review workbook
// ---------------------------------------------------------------------------
const wb = new ExcelJS.Workbook()
wb.creator = "All Property Link"
const styleHeader = (ws: ExcelJS.Worksheet) => {
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286255" } }
  ws.getRow(1).alignment = { horizontal: "center", vertical: "middle" }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: ws.rowCount, column: ws.columnCount } }
}

const wsReps = wb.addWorksheet("APL Reps")
wsReps.columns = [
  { header: "Agent code", key: "code", width: 12 },
  { header: "Full name", key: "name", width: 22 },
  { header: "Phone", key: "phone", width: 16 },
  { header: "Email", key: "email", width: 30 },
  { header: "Users referred", key: "users", width: 10 },
  { header: "Note", key: "note", width: 40 },
]
for (const r of REPS) {
  const s = repStats.get(r.fullName)!
  wsReps.addRow({ code: r.agentCode, name: r.fullName, phone: r.phone, email: r.email, users: s.count, note: (r as any).emailPlaceholder ? "EMAIL PLACEHOLDER — replace" : s.via.join("; ") })
}
styleHeader(wsReps)

const wsUsers = wb.addWorksheet("Users")
wsUsers.columns = [
  { header: "#", key: "n", width: 4 },
  { header: "Name", key: "name", width: 22 },
  { header: "Phone", key: "phone", width: 15 },
  { header: "Email", key: "email", width: 32 },
  { header: "Email note", key: "emailNote", width: 30 },
  { header: "Role", key: "role", width: 12 },
  { header: "Status", key: "status", width: 16 },
  { header: "Location", key: "loc", width: 16 },
  { header: "Specialty", key: "spec", width: 22 },
  { header: "Rep", key: "rep", width: 20 },
  { header: "Rep via", key: "repVia", width: 20 },
  { header: "Docs", key: "docs", width: 6 },
]
usersOut.forEach((u, i) => wsUsers.addRow({
  n: i + 1, name: u.displayName, phone: u.phone || "", email: u.email,
  emailNote: u.emailNote || "", role: u.userTypes.join(","), status: u.accountStatus,
  loc: [u.location, u.estateSubLocation].filter(Boolean).join(" / "),
  spec: u.specialties.join(", "), rep: u.repName, repVia: u.repVia, docs: u.documents.length,
}))
styleHeader(wsUsers)

const wsProps = wb.addWorksheet("Properties")
wsProps.columns = [
  { header: "#", key: "n", width: 4 },
  { header: "Title (SEO)", key: "title", width: 48 },
  { header: "Original", key: "orig", width: 34 },
  { header: "Type", key: "type", width: 12 },
  { header: "Purpose", key: "purpose", width: 20 },
  { header: "Price", key: "price", width: 16 },
  { header: "City", key: "city", width: 16 },
  { header: "Owner", key: "owner", width: 20 },
  { header: "Owner matched", key: "ownerMatch", width: 10 },
  { header: "Images", key: "imgs", width: 6 },
  { header: "Slug", key: "slug", width: 42 },
]
propertiesOut.forEach((p, i) => wsProps.addRow({
  n: i + 1, title: p.title, orig: p.originalTitle, type: p.propertyType, purpose: p.listingPurpose,
  price: p.price ? formatPrice(p.price, p.pricePeriod) : "—", city: p.city,
  owner: p.ownerName || "", ownerMatch: p.ownerPhone && userPhoneIndex.has(canonPhone(p.ownerPhone)) ? "yes" : "NO",
  imgs: p.images.length, slug: p.slug,
}))
styleHeader(wsProps)

const wsSvcs = wb.addWorksheet("Services")
wsSvcs.columns = [
  { header: "#", key: "n", width: 4 },
  { header: "Title (SEO)", key: "title", width: 48 },
  { header: "Category", key: "cat", width: 26 },
  { header: "Location", key: "loc", width: 18 },
  { header: "Owner", key: "owner", width: 24 },
  { header: "Owner matched", key: "ownerMatch", width: 10 },
  { header: "Images", key: "imgs", width: 6 },
  { header: "Slug", key: "slug", width: 42 },
]
servicesOut.forEach((s, i) => wsSvcs.addRow({
  n: i + 1, title: s.title, cat: s.categoryLabel, loc: s.location,
  owner: s.ownerName || "", ownerMatch: s.ownerPhone && userPhoneIndex.has(canonPhone(s.ownerPhone)) ? "yes" : "NO",
  imgs: s.images.length, slug: s.slug,
}))
styleHeader(wsSvcs)

async function writeOutputs() {
  const xlsxPath = path.join(REVIEW, "fresh-review.xlsx")
  await wb.xlsx.writeFile(xlsxPath)
  console.log(`Wrote ${xlsxPath}`)
  console.log(`\n=== STAGING SUMMARY ===`)
  console.log(`Reps: ${REPS.length} | Users: ${usersOut.length} | Properties: ${propertiesOut.length} | Services: ${servicesOut.length} | KYC: ${kycOut.length}`)
  console.log(`Unmatched listing owners (will be auto-created as users): ${unmatchedPropOwners.length + unmatchedSvcOwners.length}`)
}
writeOutputs().catch((e) => { console.error(e); process.exit(1) })
