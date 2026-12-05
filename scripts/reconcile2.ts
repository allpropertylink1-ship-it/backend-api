/**
 * reconcile2.ts — READ-ONLY targeted follow-ups to reconcile.ts findings:
 *  (a) listing shortfalls re-checked with price-suffix-stripped titles
 *  (b) the 15 service owner-wiring cases: old agent phone vs prod owner phone
 *  (c) rep mismatches restricted to batch-created users (createdAt window)
 *  (d) Margaret/Tabitha status via admin agents API
 *  (e) the 7 KYC user-link cases: old phone vs linked user phone/email
 * Run: npx tsx scripts/reconcile2.ts
 */
import * as fs from "fs"
import * as path from "path"
import { canonPhone, stripHtml, normalizeTitle, titleCasePlace, inferPropertyType, formatPrice, parsePriceText } from "./lib/seo"

const API = process.env.API_BASE || "https://api.allpropertylink.co.ke"
const EMAIL = process.env.ADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) { console.error("ADMIN_EMAIL and ADMIN_PASSWORD env required"); process.exit(1) }

const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")
const FB_FILE = path.resolve(__dirname, "../../scraped-data/sync/providers.json")
const stripBom = (s: string) => s.replace(/^\uFEFF/, "")
const data = JSON.parse(stripBom(fs.readFileSync(DATA_FILE, "utf8")))

const TYPE_LABEL: Record<string, string> = { HOUSE: "House", APARTMENT: "Apartment", LAND: "Land", COMMERCIAL: "Commercial" }
const PURPOSE_VERB: Record<string, string> = { FOR_SALE: "for Sale", FOR_RENT_LONG_TERM: "to Let", FOR_RENT_SHORT_TERM: "Short-Term Rental" }
const CATEGORY_TYPE_MAP: Record<string, string> = {
  apartment: "APARTMENT", flat: "APARTMENT", studio: "APARTMENT", bedsitter: "APARTMENT",
  house: "HOUSE", villa: "HOUSE", mansion: "HOUSE", townhouse: "HOUSE", duplex: "HOUSE",
  land: "LAND", plot: "LAND",
  commercial: "COMMERCIAL", office: "COMMERCIAL", shop: "COMMERCIAL", retail: "COMMERCIAL", warehouse: "COMMERCIAL",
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

let jar: string[] = []
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
function storeCookies(res: Response) {
  const raw: string[] = (res.headers as any).getSetCookie ? (res.headers as any).getSetCookie() : []
  for (const c of raw) {
    const pair = c.split(";")[0]
    const name = pair.split("=")[0]
    jar = jar.filter((k) => !k.startsWith(name + "="))
    jar.push(pair)
  }
}
const headers = (extra: Record<string, string> = {}) => ({ "Content-Type": "application/json", ...(jar.length ? { Cookie: jar.join("; ") } : {}), ...extra })
async function req(method: string, p: string, body?: any, csrf?: string, attempt = 1): Promise<any> {
  try {
    const res = await fetch(API + p, { method, headers: headers({ ...(csrf ? { "x-csrf-token": csrf } : {}) }), body: body ? JSON.stringify(body) : undefined })
    storeCookies(res)
    return res.json()
  } catch (e) {
    if (attempt >= 4) throw e
    await sleep(1500 * attempt)
    return req(method, p, body, csrf, attempt + 1)
  }
}
async function pages(url: (page: number) => string, key: string): Promise<any[]> {
  const out: any[] = []
  let page = 1
  for (;;) {
    const j = await req("GET", url(page))
    out.push(...(j[key] || []))
    if (page >= (j.totalPages || 1)) break
    page++
    await sleep(350)
  }
  return out
}

function expectedProp(p: any, src: string) {
  const card = p.card || p
  const detail = p.detail
  const title = normalizeTitle(detail?.title || card.title || "")
  if (!title) return null
  const type = CATEGORY_TYPE_MAP[String(detail?.category || "").toLowerCase()] || inferPropertyType(title)
  let purpose = "FOR_SALE", period = "TOTAL"
  if (src === "airbnb") { purpose = "FOR_RENT_SHORT_TERM"; period = "PER_NIGHT" }
  else if (String(detail?.type || "").toLowerCase().includes("rent")) { purpose = "FOR_RENT_LONG_TERM"; period = "PER_MONTH" }
  let price: number | null = detail?.price ?? null
  if (price === null) { const pt = parsePriceText(String(detail?.priceText || card.priceText || card.price || "")); price = pt.price; if (pt.period !== "TOTAL") period = pt.period }
  const periodFix = period === "PER_MONTH" && purpose === "FOR_SALE" ? "TOTAL" : period
  const city = stripHtml(detail?.locationText || card.location || card.town || "Nairobi").split(/[•·|]/)[0] || "Nairobi"
  const typeLabel = TYPE_LABEL[type] || "Property"
  const verb = PURPOSE_VERB[purpose] || ""
  const seoTitle = [typeLabel, verb, city ? `in ${titleCasePlace(city)}, ${city}` : "", price ? `— ${formatPrice(price, periodFix)}` : ""].filter(Boolean).join(" ")
  return { title: seoTitle, stripped: seoTitle.replace(/\s*—\s*KES.*$/i, "").trim(), city: titleCasePlace(city) }
}
function expectedSvcProvider(s: any) {
  const d = s.detail
  if (!d) return null
  const loc = d.locationText || d.area || s.card?.town || "Kenya"
  const city = titleCasePlace(String(loc).split(" • ")[0].split(",")[0])
  const category = d.category || s.card?.category || "General Service"
  return { title: `${d.title} — ${category} in ${city || "Kenya"}`, agentPhone: canonPhone(d.agent?.phone || d.phone), agentName: d.title }
}
function expectedSvcFundi(f: any) {
  const category = f.specialty || "General Fundi"
  return { title: `${f.name} — ${category} in Kenya`, agentPhone: canonPhone(f.phone), agentName: f.name }
}

const BATCH_START = new Date("2026-09-28T06:35:00Z").getTime()
const BATCH_END = new Date("2026-09-28T07:30:00Z").getTime()

async function main() {
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD })
  if (!login?.user) { console.error("LOGIN FAILED"); process.exit(1) }
  console.log("auth ok")

  const props = await pages((pg) => `/api/properties?page=${pg}&limit=50`, "properties")
  console.log(`props=${props.length}`)
  const svcs = await pages((pg) => `/api/services?page=${pg}&limit=50`, "services")
  console.log(`svcs=${svcs.length}`)
  const users = await pages((pg) => `/api/admin/users?page=${pg}&pageSize=100`, "users")
  console.log(`users=${users.length}`)
  const kyc = await pages((pg) => `/api/admin/kyc?status=all&page=${pg}&limit=100`, "documents")
  console.log(`kyc=${kyc.length}`)
  const adminAgents = await req("GET", "/api/admin/agents?page=1&pageSize=50").catch((e: any) => ({ error: String(e).slice(0, 100) }))

  // (a) listings with stripped-variant fallback; allocate greedily exact-first
  const expCount = new Map<string, number>()
  for (const [arr, src] of [[data.properties, "property"], [data.airbnbs, "airbnb"], [data.land, "land"]] as any) {
    for (const p of arr) {
      const e = expectedProp(p, src)
      if (e) expCount.set(e.title, (expCount.get(e.title) || 0) + 1)
    }
  }
  const pool = new Map<string, number>()
  for (const p of props) pool.set(p.title, (pool.get(p.title) || 0) + 1)
  let exactHits = 0
  const short: { title: string; need: number; exact: number }[] = []
  for (const [t, n] of expCount) {
    const have = pool.get(t) || 0
    const take = Math.min(have, n)
    exactHits += take
    pool.set(t, have - take)
    if (take < n) short.push({ title: t, need: n - take, exact: take })
  }
  let variantHits = 0
  const stillMissing: typeof short = []
  for (const s of short) {
    const stripped = s.title.replace(/\s*—\s*KES.*$/i, "").trim()
    if (stripped === s.title) { stillMissing.push(s); continue }
    const have = pool.get(stripped) || 0
    const take = Math.min(have, s.need)
    variantHits += take
    pool.set(stripped, have - take)
    if (take < s.need) stillMissing.push({ ...s, need: s.need - take })
  }
  const expTotal = [...expCount.values()].reduce((a, b) => a + b, 0)
  console.log(`\n(a) listings: expected=${expTotal} exactHits=${exactHits} variantHits=${variantHits} stillMissingGroups=${stillMissing.length} stillMissingRows=${stillMissing.reduce((a, s) => a + s.need, 0)}`)
  console.log(JSON.stringify(stillMissing.slice(0, 20), null, 1))

  // (b) service wiring: old agent phone vs prod owner phone
  let fbExtra: any[] = []
  try {
    if (fs.existsSync(FB_FILE)) {
      const fb = JSON.parse(stripBom(fs.readFileSync(FB_FILE, "utf8")))
      const freshIds = new Set((data.services || []).map((s: any) => s.id))
      fbExtra = fb.filter((p: any) => p?.detail && !freshIds.has(p.card?.id ?? p.id)).map((p: any) => ({ id: p.card?.id ?? p.id, card: p.card || null, detail: p.detail }))
    }
  } catch { /* ignore */ }
  const expS = new Map<string, any>()
  for (const f of data.fundis) { const e = expectedSvcFundi(f); expS.set(e.title, { ...e, src: "fundi" }) }
  for (const s of [...(data.services || []), ...fbExtra]) { const e = expectedSvcProvider(s); if (e) expS.set(e.title, { ...e, src: "provider" }) }
  const prodS = new Map<string, any>()
  for (const s of svcs) prodS.set(s.title, s)
  const userById = new Map(users.map((u: any) => [u.id, u]))
  // need owner phones: public services user lacks phone; resolve via admin user id
  const wiring: any[] = []
  for (const [t, e] of expS) {
    const got = prodS.get(t)
    if (!got) continue
    const owner = userById.get(got.userId || got.user?.id)
    const ownerPhone = owner ? canonPhone((owner as any).phone) : ""
    const who = `${got.user?.firstName || ""} ${got.user?.lastName || ""}`.trim()
    const wantName = e.agentName.toLowerCase()
    const gotName = `${who} / ${got.user?.companyName || ""}`.toLowerCase()
    const nameOk = gotName.includes(wantName) || wantName.includes(who.toLowerCase()) || (got.user?.companyName || "").toLowerCase() === wantName
    if (!nameOk) wiring.push({ title: t, oldAgentPhone: e.agentPhone || null, prodOwnerPhone: ownerPhone || null, phoneMatch: !!e.agentPhone && e.agentPhone === ownerPhone, prodOwner: `${who} / ${got.user?.companyName}` })
  }
  console.log(`\n(b) service name-mismatches rechecked: ${wiring.length}`)
  console.log(JSON.stringify(wiring, null, 1))

  // (c) rep mismatch among batch-created users only
  const repByPhone = new Map((data.reps || []).map((r: any) => [canonPhone(r.phone), r]))
  const repByName = new Map((data.reps || []).map((r: any) => [String(r.fullName).toLowerCase(), r]))
  const batchUsers = users.filter((u: any) => {
    const t = new Date(u.createdAt).getTime()
    return t >= BATCH_START && t <= BATCH_END
  })
  const oldByPhone = new Map<string, any>()
  for (const u of data.users) { const k = canonPhone(u.phone); if (k && !oldByPhone.has(k)) oldByPhone.set(k, u) }
  let batchMismatch: any[] = []
  for (const rec of batchUsers) {
    const old = rec.phone ? oldByPhone.get(canonPhone(rec.phone)) : null
    if (!old) continue
    let rep: any = null
    if (old.aplRepPhone && repByPhone.has(canonPhone(old.aplRepPhone))) rep = repByPhone.get(canonPhone(old.aplRepPhone))
    else if (old.aplRepName) rep = repByName.get(String(old.aplRepName).toLowerCase().trim()) || null
    const want = rep ? rep.agentCode : null
    if ((rec.referredByAgentCode || null) !== want) batchMismatch.push({ name: `${rec.firstName} ${rec.lastName}`, want, got: rec.referredByAgentCode || null })
  }
  console.log(`\n(c) batch-created users=${batchUsers.length} rep mismatches=${batchMismatch.length}`)
  console.log(JSON.stringify(batchMismatch.slice(0, 20), null, 1))

  // (d) Margaret/Tabitha status
  console.log("\n(d) admin agents response keys: " + JSON.stringify(Object.keys(adminAgents || {})))
  const aa: any[] = (adminAgents as any)?.agents || (adminAgents as any)?.admins || []
  console.log(JSON.stringify(aa.filter((a: any) => /margaret|tabitha/i.test(a.fullName || a.email || "")).map((a: any) => ({ name: a.fullName, email: a.email, status: a.status, code: a.agentCode })), null, 1))

  // (e) KYC 7: old phone vs linked user
  const kycByNum = new Map(kyc.map((k: any) => [k.documentNumber, k]))
  const kycCases: any[] = []
  for (const u of data.users) {
    if (!u.documents || !u.documents.length) continue
    const k = kycByNum.get(`OLD-${u.id}`)
    if (!k) continue
    const owner = userById.get((k as any).user?.id)
    const op = owner ? canonPhone((owner as any).phone) : ""
    if (canonPhone(u.phone) && op !== canonPhone(u.phone)) {
      kycCases.push({ doc: `OLD-${u.id}`, oldName: u.displayName, oldPhone: canonPhone(u.phone), oldEmail: u.email || null, linkedUser: `${(owner as any)?.firstName} ${(owner as any)?.lastName}`, linkedPhone: op, linkedEmail: (owner as any)?.email || null })
    }
  }
  console.log(`\n(e) KYC phone-divergent links: ${kycCases.length}`)
  console.log(JSON.stringify(kycCases, null, 1))
}

main().catch((e) => { console.error("RECONCILE2 FAILED:", e); process.exit(1) })
