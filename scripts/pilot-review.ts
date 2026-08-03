/**
 * PILOT v2 — 25-user staging review sheet with data-quality fixes baked in.
 * Fixes (from pilot review 2026-08-03):
 *   F1  city/region/address pollution ("Malindi · 0.11 acre") → split separators, drop area text
 *   F2  propertyType wrong for land/commercial → keyword inference from title, flagged
 *   F3  price corruption (KES 45/mo, nulls) → cross-check vs old-site sync; flag suspicious
 *   F4  service titles that are person names (234/334) → specialty/category-based titles
 *   F5  duplicate listings → group by user+normTitle+price+image-set, mark keeper
 *   F6  title typos (I→1, bd→bedroom) → normalization
 *   F7  SEO descriptions >160 chars → clamp at 155
 * Selection: no demo/seed accounts; stratified real users (agents, fundis, providers,
 *   owners, placeholder-name migrated agents, a few unmatched).
 * Output: scraped-data/pilot/pilot-review-v2.xlsx + pilot-review-v2.json (no DB writes).
 */
import * as fs from "fs"
import * as path from "path"
import ExcelJS from "exceljs"

const DIR = path.resolve(__dirname, "../../scraped-data")
const OUT = path.join(DIR, "pilot")

const readJson = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8").replace(/^\uFEFF/, ""))

interface BackupShape { tables: { users: any[]; properties: any[]; service_listings: any[]; kyc_documents: any[] } }
interface OldUser { displayName: string; businessName: string; role: string; status: string; phone: string; email: string; website: string; location: string; estate: string; specialty: string; referee: string; aplRepName: string; aplRepPhone: string; joinedAt: string; documents: { type: string; url: string }[] }
interface ManifestEntry { url: string; file: string; status: "ok" | "failed"; size: number; error?: string; attempts: number }

const canonPhone = (p: unknown): string => String(p || "").replace(/\D/g, "").slice(-9)
const normName = (n: unknown): string => String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "")

// ---------------- F6: title normalization ----------------
function stripHtml(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")          // tags → space
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#0?39;/g, "'").replace(/&quot;/gi, '"')
    .replace(/\s{2,}/g, " ").trim()
}

function normalizeTitle(raw: string): string {
  let t = stripHtml(raw)
  t = t.replace(/\bi(?=\s+(?:bd|bed|bedroom|bedsitter)\b)/gi, "1")   // I bd → 1 bd
  t = t.replace(/\bbd(?:room)?\b/gi, "Bedroom")                        // bd → Bedroom
  t = t.replace(/\bbr\b/gi, "Bedroom")                                 // br → Bedroom
  t = t.replace(/\s{2,}/g, " ").trim()
  return t
}

// ---------------- F2: propertyType inference ----------------
const LAND_PAT = /\b(?:land|plot|acre|acres|ha\b|hectares?|plots?)\b|(?:[0-9]{1,3}\s*[*x×]\s*[0-9]{1,3})/i
const COMMERCIAL_PAT = /\b(?:office|shop|retail|store|commercial|warehouse|restaurant)\b/i
const HOUSE_PAT = /\b(?:bedsitter|bedroom|maisonette|bungalow|villa|bungalow|house|mansion|townhouse|duplex)\b/i
const APARTMENT_PAT = /\b(?:apartment|flat|studio|single room|unit)\b/i

function inferPropertyType(title: string, current: string): { type: string; fixed: boolean } {
  const t = String(title || "")
  let inferred = current
  if (COMMERCIAL_PAT.test(t) && current !== "COMMERCIAL") inferred = "COMMERCIAL"
  else if (LAND_PAT.test(t) && current !== "LAND") inferred = "LAND"
  else if (HOUSE_PAT.test(t) && current !== "HOUSE" && current !== "COMMERCIAL" && current !== "LAND") inferred = "HOUSE"
  else if (APARTMENT_PAT.test(t) && current !== "APARTMENT" && current !== "COMMERCIAL" && current !== "LAND") inferred = "APARTMENT"
  return { type: inferred, fixed: inferred !== current }
}

// ---------------- F1: location cleanup ----------------
const AREA_PAT = /^\s*\d+(?:\.\d+)?\s*(?:acre|acres|sqm|sq\.?m|m2|sqft|ha|hectare|hectares)?\.?\s*$/i
function cleanLocation(raw: string): string {
  const parts = String(raw || "").split(/[•·|]/).map((s) => s.trim()).filter(Boolean)
  // drop pure-area segments ("0.11 acre") and duplicates of the same token
  const seen = new Set<string>()
  const kept: string[] = []
  for (const p of parts) {
    if (AREA_PAT.test(p)) continue
    const key = p.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(p)
  }
  return kept.join(", ")
}

// ---------------- F3: price sanity + sync cross-check ----------------
function isSuspiciousPrice(p: any): boolean {
  const n = Number(p?.price)
  if (p?.price === null || p?.price === undefined || Number.isNaN(n)) return true
  if (n <= 0) return true
  if (p.propertyType === "LAND" && n < 1000) return true   // land under KES 1,000 is wrong
  if (n < 100) return true                                  // anything under KES 100 is corrupt
  if (n < 1000 && p.listingPurpose === "FOR_SALE") return true
  return false
}

// ---------------- F4: service title from person name ----------------
const KNOWN_PERSON_SUFFIX = /\b(?:ltd|limited|enterprise|enterprises|company|co\.?|group|stores?|shop|services|agency)\b/i
function isPersonNameTitle(title: string, user: any): boolean {
  const t = String(title || "").trim().toLowerCase()
  const firstName = String(user?.firstName || "").toLowerCase()
  const lastName = String(user?.lastName || "").toLowerCase()
  const full = [firstName, lastName].filter(Boolean).join(" ")
  if (!t) return false
  if (KNOWN_PERSON_SUFFIX.test(t)) return false
  return (full.length >= 4 && (t === full || t === firstName)) || (t === firstName && lastName.length > 0)
}

function serviceTitleFromData(owner: any, oldRecord: OldUser | undefined, syncRecord: any, currentTitle: string, location: string, city: string): { title: string; fixed: boolean } {
  if (!isPersonNameTitle(currentTitle, owner)) return { title: currentTitle, fixed: false }
  const specialty = oldRecord?.specialty?.trim() || syncRecord?.detail?.category || ""
  const area = syncRecord?.detail?.area || oldRecord?.location || city || location || "Kenya"
  const who = [owner?.firstName, owner?.lastName].filter(Boolean).join(" ").trim()
  const company = stripHtml(owner?.companyName)
  if (specialty) return { title: `${specialty} by ${who}`, fixed: true }
  if (company && !/not provided|n\/a|^\.+$/i.test(company)) return { title: `${company} Services`, fixed: true }
  if (oldRecord?.businessName?.trim()) return { title: `${oldRecord.businessName.trim()} Services`, fixed: true }
  if (who) return { title: `${who} Services`, fixed: true }
  return { title: `Professional Services in ${area}`, fixed: true }
}

// ---------------- F7: SEO description clamp ----------------
function clampDesc(desc: string, max = 155): string {
  const d = String(desc || "").trim()
  if (d.length <= max) return d
  const cut = d.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(" ")
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…"
}

function slugify(s: string): string {
  return s.toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80) || "listing"
}

const TYPE_LABEL: Record<string, string> = {
  HOUSE: "House", APARTMENT: "Apartment", LAND: "Land", COMMERCIAL: "Commercial",
}
const PURPOSE_VERB: Record<string, string> = {
  FOR_SALE: "for Sale", FOR_RENT_LONG_TERM: "to Let", FOR_RENT_SHORT_TERM: "Short-Term Rental",
}
const PERIOD_LABEL: Record<string, string> = {
  TOTAL: "", PER_MONTH: "/month", PER_NIGHT: "/night", PER_DAY: "/day", PER_WEEK: "/week", PER_YEAR: "/year",
}
function formatPrice(p: any): string {
  const n = Number(p?.price)
  if (!n) return ""
  const s = n.toLocaleString("en-KE")
  return `${p.currency || "KES"} ${s}${PERIOD_LABEL[p.pricePeriod] || ""}`
}

function imgDownloadStatus(url: string, manifest: Record<string, ManifestEntry>): string {
  if (!url.includes("allpropertylink.com")) return "skip (non-old-site)"
  const e = manifest[url]
  if (!e) return "NOT in manifest"
  return e.status === "ok" ? `downloaded (${(e.size / 1024).toFixed(0)} KB)` : `FAILED: ${e.error || e.status}`
}

async function main() {
  const backup = readJson<BackupShape>("backup-2026-08-03T10-10-00.json")
  const oldUsers = readJson<OldUser[]>("all-users.json")
  const manifest = readJson<Record<string, ManifestEntry>>("images-manifest.json")
  const syncProps = readJson<any[]>("sync/properties.json")
  const syncStays = readJson<any[]>("sync/stays.json")
  const syncLand = readJson<any[]>("sync/land.json")
  const syncFundis = readJson<any[]>("sync/fundis.json")
  const syncProviders = readJson<any[]>("sync/providers.json")

  // ---- indexes ------------------------------------------------------------
  const oldByPhone = new Map<string, OldUser>()
  for (const u of oldUsers) {
    const k = canonPhone(u.phone)
    if (k && !oldByPhone.has(k)) oldByPhone.set(k, u)
  }
  const oldByName = new Map<string, OldUser>()
  for (const u of oldUsers) {
    const k = normName(u.displayName)
    if (k && !oldByName.has(k)) oldByName.set(k, u)
  }
  const userById = new Map<string, any>(backup.tables.users.map((u) => [u.id, u]))

  // sync listings keyed by agent phone (for price cross-check + service titles + email recovery)
  const syncByPhone = new Map<string, any[]>()
  const syncEmails = new Map<string, string>()
  const addSync = (phone: unknown, item: any) => {
    const k = canonPhone(phone)
    if (!k) return
    if (!syncByPhone.has(k)) syncByPhone.set(k, [])
    syncByPhone.get(k)!.push(item)
    const a = item.detail?.agent
    const e = String(a?.email || "").trim()
    if (a?.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !syncEmails.has(k)) syncEmails.set(k, e)
  }
  for (const s of syncProps) addSync(s.detail?.agent?.phone, s)
  for (const s of syncStays) addSync(s.detail?.agent?.phone, s)
  for (const s of syncLand) addSync(s.detail?.agent?.phone, s)
  for (const s of syncFundis) addSync(s.detail?.agent?.phone, s)
  for (const s of syncProviders) addSync(s.detail?.agent?.phone, s)

  // DB content counts per user
  const propCount = new Map<string, number>()
  const servCount = new Map<string, number>()
  for (const p of backup.tables.properties) if (p.agentId) propCount.set(p.agentId, (propCount.get(p.agentId) || 0) + 1)
  for (const s of backup.tables.service_listings) if (s.userId) servCount.set(s.userId, (servCount.get(s.userId) || 0) + 1)
  const kycByUser = new Map<string, any[]>()
  for (const k of backup.tables.kyc_documents) {
    if (!kycByUser.has(k.userId)) kycByUser.set(k.userId, [])
    kycByUser.get(k.userId)!.push(k)
  }

  const isDemo = (u: any): boolean => /@example\.com|@demo\.com|@tenantco\.com/i.test(u.email || "")
  const displayName = (u: any): string =>
    [u.firstName, u.lastName].filter(Boolean).join(" ") || u.companyName || "(no name)"

  // ---- email recovery: old-site emails for placeholder users --------------
  const usedEmails = new Set<string>()
  for (const u of backup.tables.users) {
    const e = String(u.email || "").trim().toLowerCase()
    if (e && !/^migrated_/i.test(e)) usedEmails.add(e)
  }
  const isRecoverableEmail = (e: string): boolean =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) &&
    !/^migrated_/i.test(e) &&
    !/@example\.com|@demo\.com|@tenantco\.com/i.test(e)

  const recoverEmail = (u: any, old: OldUser | undefined): { email: string; recovered: boolean; note: string } => {
    const current = String(u.email || "").trim()
    if (!/^migrated_/i.test(current)) return { email: current, recovered: false, note: "" }
    const fromOld = isRecoverableEmail(old?.email || "") ? String(old?.email).trim() : ""
    const fromSync = syncEmails.get(canonPhone(u.phone)) || ""
    const cand = fromOld || fromSync
    if (!cand) {
      return { email: current, recovered: false, note: "no email in any source (needs SMS reset flow)" }
    }
    const deduped = cand.toLowerCase()
    if (usedEmails.has(deduped)) {
      return { email: current, recovered: false, note: `email conflict (${cand} in use)` }
    }
    usedEmails.add(deduped)
    return { email: cand, recovered: true, note: `recovered from ${fromOld ? "all-users.json" : "sync listings"} (was ${current})` }
  }

  // ---- per-user rows ------------------------------------------------------
  const userRows = backup.tables.users
    .filter((u) => u.role !== "ADMIN")
    .map((u) => {
      const phoneKey = canonPhone(u.phone)
      const old = oldByPhone.get(phoneKey) || (normName(`${u.firstName} ${u.lastName}`) ? oldByName.get(normName(`${u.firstName} ${u.lastName}`)) : undefined)
      const match = oldByPhone.get(phoneKey) ? "PHONE" : old ? "NAME" : "NONE"
      const pc = propCount.get(u.id) || 0
      const sc = servCount.get(u.id) || 0
      const kycs = kycByUser.get(u.id) || []
      const emailFix = recoverEmail(u, old)
      return {
        user: u, old, match, pc, sc, kycs, emailFix,
        demo: isDemo(u),
        placeholderName: !u.firstName && !u.lastName,
        contentScore: pc + sc,
        userType: u.primaryUserType || (u.userTypes ? u.userTypes.join(",") : "") || u.role,
      }
    })
    .filter((r) => !r.demo)

  // ---- stratified selection (cleaner slice) --------------------------------
  // groups: agents with content, fundis, service providers, property owners,
  // placeholder-name migrated agents, unmatched-but-real, kyc-only
  const hasContent = (r: any) => r.contentScore > 0
  const matched = (r: any) => r.match !== "NONE"
  const agents = userRows.filter((r) => /AGENT/i.test(r.userType) && hasContent(r)).sort((a, b) => b.contentScore - a.contentScore)
  const fundis = userRows.filter((r) => /FUNDI/i.test(r.userType) && hasContent(r)).sort((a, b) => b.contentScore - a.contentScore)
  const providers = userRows.filter((r) => /SERVICE_PROVIDER/i.test(r.userType) && hasContent(r)).sort((a, b) => b.contentScore - a.contentScore)
  const owners = userRows.filter((r) => /PROPERTY_OWNER/i.test(r.userType) && hasContent(r)).sort((a, b) => b.contentScore - a.contentScore)
  const placeholder = userRows.filter((r) => r.placeholderName && hasContent(r)).sort((a, b) => b.contentScore - a.contentScore)
  const unmatchedReal = userRows.filter((r) => r.match === "NONE" && !r.placeholderName && hasContent(r)).sort((a, b) => b.contentScore - a.contentScore)
  const kycOnly = userRows.filter((r) => !hasContent(r) && r.kycs.length > 0).sort((a, b) => b.kycs.length - a.kycs.length)

  const take = (arr: any[], n: number) => arr.slice(0, n)
  const selected: any[] = []
  const seen = new Set<string>()
  const add = (r: any) => {
    if (r && !seen.has(r.user.id)) { seen.add(r.user.id); selected.push(r) }
  }
  take(matched(agents) ? agents.filter(matched) : [], 7).forEach(add)
  take(matched(fundis) ? fundis.filter(matched) : [], 4).forEach(add)
  take(matched(providers) ? providers.filter(matched) : [], 4).forEach(add)
  take(owners.filter(matched), 3).forEach(add)
  take(placeholder, 3).forEach(add)
  take(unmatchedReal, 2).forEach(add)
  take(kycOnly, 2).forEach(add)

  // top-up to 25 from remaining matched content users
  if (selected.length < 25) {
    const rest = userRows
      .filter((r) => !seen.has(r.user.id) && matched(r) && hasContent(r))
      .sort((a, b) => b.contentScore - a.contentScore)
    take(rest, 25 - selected.length).forEach(add)
  }

  const pilot = selected.slice(0, 25)
  console.log(`Selection pools — agents ${agents.length}, fundis ${fundis.length}, providers ${providers.length}, owners ${owners.length}, placeholder ${placeholder.length}, unmatchedReal ${unmatchedReal.length}, kycOnly ${kycOnly.length} → pilot ${pilot.length}`)

  // ---- build workbook ----------------------------------------------------
  const wb = new ExcelJS.Workbook()
  wb.creator = "All Property Link"
  const styleHeader = (ws: ExcelJS.Worksheet) => {
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286255" } }
    ws.getRow(1).alignment = { horizontal: "center", vertical: "middle" }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: ws.rowCount, column: ws.columnCount } }
  }

  // Sheet 1 — Users
  const wsUsers = wb.addWorksheet("Users")
  wsUsers.columns = [
    { header: "#", key: "n", width: 4 },
    { header: "Name (DB)", key: "name", width: 22 },
    { header: "Phone (DB)", key: "phone", width: 16 },
    { header: "Email (DB)", key: "email", width: 32 },
    { header: "Recovered email", key: "recoveredEmail", width: 32 },
    { header: "User type (DB)", key: "userType", width: 16 },
    { header: "DB role", key: "dbRole", width: 10 },
    { header: "KYC status (DB)", key: "kycStatus", width: 14 },
    { header: "Account status (DB)", key: "acctStatus", width: 14 },
    { header: "Match", key: "match", width: 8 },
    { header: "Old-site name", key: "oldName", width: 22 },
    { header: "Old-site business", key: "oldBiz", width: 26 },
    { header: "Old-site specialty", key: "oldSpec", width: 26 },
    { header: "Old-site location / estate", key: "oldLoc", width: 22 },
    { header: "Old-site status", key: "oldStatus", width: 12 },
    { header: "Website", key: "website", width: 24 },
    { header: "Referee", key: "referee", width: 18 },
    { header: "APL rep name", key: "repName", width: 20 },
    { header: "APL rep phone", key: "repPhone", width: 14 },
    { header: "Old-site docs", key: "oldDocs", width: 10 },
    { header: "KYC rows in DB", key: "kycCount", width: 8 },
    { header: "Properties (DB)", key: "props", width: 8 },
    { header: "Services (DB)", key: "servs", width: 8 },
    { header: "Flags", key: "flags", width: 26 },
  ]
  pilot.forEach((r, i) => {
    const u = r.user
    wsUsers.addRow({
      n: i + 1,
      name: displayName(u),
      phone: u.phone || "",
      email: u.email || "",
      recoveredEmail: r.emailFix.recovered ? r.emailFix.email : "",
      userType: r.userType,
      dbRole: u.role,
      kycStatus: u.kycStatus,
      acctStatus: u.accountStatus,
      match: r.match,
      oldName: r.old?.displayName || "",
      oldBiz: r.old?.businessName || "",
      oldSpec: r.old?.specialty || "",
      oldLoc: [r.old?.location, r.old?.estate].filter(Boolean).join(" / "),
      oldStatus: r.old?.status || "",
      website: r.old?.website || u.website || "",
      referee: r.old?.referee || "",
      repName: r.old?.aplRepName || "",
      repPhone: r.old?.aplRepPhone || "",
      oldDocs: r.old?.documents?.length ?? 0,
      kycCount: r.kycs.length,
      props: r.pc,
      servs: r.sc,
      flags: [r.match === "NONE" ? "no old-site match" : "", r.placeholderName ? "placeholder name (companyName only)" : "", r.emailFix.note].filter(Boolean).join(", "),
    })
  })
  styleHeader(wsUsers)

  // ---- properties with fixes --------------------------------------------
  const pilotIds = new Set(pilot.map((r) => r.user.id))
  const propRows: any[] = []
  const propKey = (p: any, user: any) => `${user?.id}|${String(p.title || "").toLowerCase()}|${p.price}|${JSON.stringify((p.images || []).map((i: string) => i.split("/").pop()))}`
  const propGroups = new Map<string, any[]>()
  for (const p of backup.tables.properties) {
    if (!p.agentId || !pilotIds.has(p.agentId)) continue
    const k = propKey(p, userById.get(p.agentId))
    if (!propGroups.has(k)) propGroups.set(k, [])
    propGroups.get(k)!.push(p)
  }

  const wsProps = wb.addWorksheet("Properties")
  wsProps.columns = [
    { header: "#", key: "n", width: 4 },
    { header: "User", key: "user", width: 20 },
    { header: "Title (cleaned)", key: "title", width: 40 },
    { header: "Old title (raw)", key: "oldTitle", width: 40 },
    { header: "Type (fixed?)", key: "type", width: 16 },
    { header: "Purpose", key: "purpose", width: 18 },
    { header: "Price (clean)", key: "price", width: 16 },
    { header: "Price check", key: "priceCheck", width: 18 },
    { header: "City (cleaned)", key: "city", width: 18 },
    { header: "Region", key: "region", width: 18 },
    { header: "Draft SEO title", key: "seoTitle", width: 46 },
    { header: "Draft SEO description", key: "seoDesc", width: 60 },
    { header: "Draft slug", key: "slug", width: 44 },
    { header: "Images", key: "imgCount", width: 6 },
    { header: "Image download status", key: "imgStatus", width: 56 },
    { header: "Fixes applied", key: "fixes", width: 24 },
  ]

  let pi = 0
  const seenKeys = new Set<string>()
  const normTitles = new Map<string, { title: string; count: number }>() // near-dupe tracker
  for (const [key, group] of propGroups) {
    if (!group.length) continue
    const p = group[0]
    const owner = userById.get(p.agentId)
    const ownerRow = pilot.find((r) => r.user.id === p.agentId)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    const dupNote = group.length > 1 ? `DUPLICATE: ${group.length} identical rows (keep 1)` : ""

    const fixes: string[] = []
    const rawTitle = String(p.title || "")
    const title = normalizeTitle(rawTitle)
    if (title !== rawTitle) fixes.push("title normalized")

    // near-dupe detection: same owner + same cleaned title → flag for manual review
    const ntKey = `${p.agentId}|${title.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()}`
    const nearDupes = propGroups
    if (!normTitles.has(ntKey)) {
      const count = [...propGroups.values()].filter((g) => {
        const g0 = g[0]
        if (g0.agentId !== p.agentId) return false
        const gt = normalizeTitle(String(g0.title || "")).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()
        return gt === title.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()
      }).length
      normTitles.set(ntKey, { title, count })
    }
    const nd = normTitles.get(ntKey)!
    if (nd.count > 1 && !dupNote) fixes.push(`NEAR-DUP: ${nd.count} listings share this title (different images)`)

    const typeFix = inferPropertyType(rawTitle, p.propertyType)
    if (typeFix.fixed) fixes.push(`type ${p.propertyType}→${typeFix.type} (title-based)`)

    const city = cleanLocation(p.city)
    const region = cleanLocation(p.region)
    const address = cleanLocation(p.address)
    if (city !== String(p.city || "") || region !== String(p.region || "")) fixes.push("location cleaned")

    const priceSus = isSuspiciousPrice(p)
    if (priceSus) fixes.push(p.price ? "price suspicious" : "price missing")

    const typeLabel = TYPE_LABEL[typeFix.type] || p.propertyType || "Property"
    const verb = PURPOSE_VERB[p.listingPurpose] || ""
    const areaNote = city || region || ""
    const price = formatPrice(p)
    const draftTitle = [typeLabel, verb, areaNote ? `in ${areaNote}` : "", price ? `— ${price}` : ""].filter(Boolean).join(" ")
    const rawDesc = p.description?.trim()
      || `${typeLabel} ${verb.toLowerCase()} ${areaNote ? `in ${areaNote}` : ""}. Contact the lister for details, price, and availability.`
    const draftDesc = clampDesc(rawDesc)
    if (rawDesc.length > 155) fixes.push("desc clamped to 155")

    const statusList = (p.images || []).map((u: string) => `• ${u}\n  ${imgDownloadStatus(u, manifest)}`).join("\n")
    pi++
    propRows.push({
      n: pi,
      user: owner ? displayName(owner) : p.agentId,
      title,
      oldTitle: rawTitle,
      type: `${typeLabel}${typeFix.fixed ? " (fixed)" : ""}`,
      purpose: p.listingPurpose || "",
      price,
      priceCheck: priceSus ? "REVIEW" : "ok",
      city,
      region,
      seoTitle: draftTitle,
      seoDesc: draftDesc,
      slug: slugify(draftTitle),
      imgCount: (p.images || []).length,
      imgStatus: statusList,
      fixes: [dupNote, ...fixes].filter(Boolean).join("; ") || "—",
    })
  }
  propRows.forEach((r) => wsProps.addRow(r))
  styleHeader(wsProps)

  // ---- services with fixes ----------------------------------------------
  const servKey = (s: any, user: any) => `${user?.id}|${String(s.title || "").toLowerCase()}|${s.price}|${JSON.stringify((s.images || []).map((i: string) => i.split("/").pop()))}`
  const servGroups = new Map<string, any[]>()
  for (const s of backup.tables.service_listings) {
    if (!s.userId || !pilotIds.has(s.userId)) continue
    const k = servKey(s, userById.get(s.userId))
    if (!servGroups.has(k)) servGroups.set(k, [])
    servGroups.get(k)!.push(s)
  }

  const wsServs = wb.addWorksheet("Services")
  wsServs.columns = [
    { header: "#", key: "n", width: 4 },
    { header: "User", key: "user", width: 20 },
    { header: "Title (fixed)", key: "title", width: 44 },
    { header: "Old title (raw)", key: "oldTitle", width: 30 },
    { header: "Specialty / category", key: "spec", width: 26 },
    { header: "Location", key: "loc", width: 16 },
    { header: "City", key: "city", width: 14 },
    { header: "Price", key: "price", width: 14 },
    { header: "Draft SEO title", key: "seoTitle", width: 46 },
    { header: "Draft SEO description", key: "seoDesc", width: 56 },
    { header: "Draft slug", key: "slug", width: 44 },
    { header: "Images", key: "imgCount", width: 6 },
    { header: "Image download status", key: "imgStatus", width: 52 },
    { header: "Fixes applied", key: "fixes", width: 26 },
  ]

  let si = 0
  const servSeen = new Set<string>()
  const servNormTitles = new Map<string, number>()
  for (const [key, group] of servGroups) {
    if (!group.length) continue
    const s = group[0]
    const owner = userById.get(s.userId)
    const ownerRow = pilot.find((r) => r.user.id === s.userId)
    if (servSeen.has(key)) continue
    servSeen.add(key)
    const dupNote = group.length > 1 ? `DUPLICATE: ${group.length} identical rows (keep 1)` : ""

    const fixes: string[] = []
    const rawTitle = String(s.title || "")
    const syncList = syncByPhone.get(canonPhone(owner?.phone)) || []
    const syncRecord = syncList.find((x) => {
      const dt = x.detail?.title || x.card?.name || x.card?.title || ""
      return normName(dt) && normName(dt) === normName(rawTitle)
    })

    const titleFix = serviceTitleFromData(owner, ownerRow?.old, syncRecord, rawTitle, s.location, s.city)
    if (titleFix.fixed) fixes.push("person-name title → specialty title")

    // near-dupe detection: same owner + same cleaned title
    const ntKey = `${s.userId}|${stripHtml(titleFix.title).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()}`
    if (!servNormTitles.has(ntKey)) {
      let count = 0
      for (const g of servGroups.values()) {
        const g0 = g[0]
        if (g0.userId !== s.userId) continue
        const gt = stripHtml(String(g0.title || "")).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()
        if (gt === stripHtml(titleFix.title).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()) count++
      }
      servNormTitles.set(ntKey, count)
    }
    if (servNormTitles.get(ntKey)! > 1 && !dupNote) fixes.push(`NEAR-DUP: ${servNormTitles.get(ntKey)} listings share this title (different images)`)

    const price = formatPrice(s)
    const spec = ownerRow?.old?.specialty || syncRecord?.detail?.category || ""
    const draftTitle = [titleFix.title, s.city ? `in ${s.city}` : "", price ? `— ${price}` : ""].filter(Boolean).join(" ")
    const rawDesc = s.description?.trim()
      || `${titleFix.title} ${s.city ? `in ${s.city}` : ""}. Contact the provider for details, price, and availability.`
    const draftDesc = clampDesc(rawDesc)
    if (rawDesc.length > 155) fixes.push("desc clamped to 155")

    const statusList = (s.images || []).map((u: string) => `• ${u}\n  ${imgDownloadStatus(u, manifest)}`).join("\n")
    si++
    wsServs.addRow({
      n: si,
      user: owner ? displayName(owner) : s.userId,
      title: titleFix.title,
      oldTitle: rawTitle,
      spec,
      loc: s.location || "",
      city: s.city || "",
      price,
      seoTitle: draftTitle,
      seoDesc: draftDesc,
      slug: slugify(draftTitle),
      imgCount: (s.images || []).length,
      imgStatus: statusList,
      fixes: [dupNote, ...fixes].filter(Boolean).join("; ") || "—",
    })
  }
  styleHeader(wsServs)

  // Sheet 4 — KYC
  const wsKyc = wb.addWorksheet("KYC")
  wsKyc.columns = [
    { header: "#", key: "n", width: 4 },
    { header: "User", key: "user", width: 22 },
    { header: "Doc type", key: "docType", width: 14 },
    { header: "Status (DB)", key: "status", width: 12 },
    { header: "Doc number", key: "docNum", width: 14 },
    { header: "Front image", key: "front", width: 60 },
    { header: "Back image", key: "back", width: 60 },
    { header: "Business permit", key: "permit", width: 60 },
    { header: "Old-site docs (source URLs)", key: "oldDocs", width: 60 },
  ]
  let ki = 0
  for (const u of pilot) {
    const name = displayName(u.user)
    for (const k of u.kycs) {
      ki++
      wsKyc.addRow({
        n: ki,
        user: name,
        docType: k.documentType || "",
        status: k.status || "",
        docNum: k.documentNumber || "",
        front: k.frontImage ? `${k.frontImage}\n${imgDownloadStatus(k.frontImage, manifest)}` : "",
        back: k.backImage ? `${k.backImage}\n${imgDownloadStatus(k.backImage, manifest)}` : "",
        permit: k.businessPermit ? `${k.businessPermit}\n${imgDownloadStatus(k.businessPermit, manifest)}` : "",
        oldDocs: (u.old?.documents || []).map((d: any) => `${d.type}: ${d.url}`).join("\n") || "",
      })
    }
  }
  styleHeader(wsKyc)

  // ---- write outputs -------------------------------------------------------
  fs.mkdirSync(OUT, { recursive: true })
  const xlsxPath = path.join(OUT, "pilot-review-v2.xlsx")
  await wb.xlsx.writeFile(xlsxPath)

  const jsonPath = path.join(OUT, "pilot-review-v2.json")
  fs.writeFileSync(jsonPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    selection: { pools: { agents: agents.length, fundis: fundis.length, providers: providers.length, owners: owners.length, placeholder: placeholder.length, unmatchedReal: unmatchedReal.length, kycOnly: kycOnly.length }, pilotUsers: pilot.length },
    users: pilot.map((r) => ({
      id: r.user.id,
      name: displayName(r.user),
      phone: r.user.phone,
      email: r.user.email,
      recoveredEmail: r.emailFix.recovered ? r.emailFix.email : null,
      emailFix: r.emailFix.recovered ? "recovered" : r.emailFix.note,
      match: r.match,
      userType: r.userType,
      kycStatus: r.user.kycStatus,
      props: r.pc,
      servs: r.sc,
      oldSite: r.old ? { name: r.old.displayName, business: r.old.businessName, specialty: r.old.specialty, status: r.old.status, docs: r.old.documents } : null,
    })),
  }, null, 2))

  console.log(`Wrote ${xlsxPath}`)
  console.log(`Wrote ${jsonPath}`)
}

main().catch((e) => { console.error(e); process.exit(1) })