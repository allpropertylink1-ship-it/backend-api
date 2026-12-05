/**
 * reconcile.ts — READ-ONLY full reconciliation: old live bundle vs production.
 * Admin login (env ADMIN_EMAIL/ADMIN_PASSWORD), paginated reads only, plus
 * POST .../backfill-provider-types {dryRun:true} (no writes).
 * Run: npx tsx scripts/reconcile.ts
 */
import * as fs from "fs"
import * as path from "path"
import {
  canonPhone, stripHtml, normalizeTitle, titleCasePlace, inferPropertyType,
  formatPrice, parsePriceText,
} from "./lib/seo"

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

// --- auth + paged fetch ---
let jar: string[] = []
function storeCookies(res: Response) {
  const raw: string[] = (res.headers as any).getSetCookie ? (res.headers as any).getSetCookie() : []
  for (const c of raw) {
    const pair = c.split(";")[0]
    const name = pair.split("=")[0]
    jar = jar.filter((k) => !k.startsWith(name + "="))
    jar.push(pair)
  }
}
const headers = (extra: Record<string, string> = {}) => ({
  "Content-Type": "application/json",
  ...(jar.length ? { Cookie: jar.join("; ") } : {}),
  ...extra,
})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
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
    const totalPages = j.totalPages || 1
    if (page >= totalPages) break
    page++
    await sleep(350)
  }
  return out
}

// --- expected builders (mirror sync-resync.ts) ---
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
  const images = (detail?.images && detail.images.length ? detail.images : card.image ? [card.image] : []).map((i: string) => String(i))
  return { title: seoTitle, city: titleCasePlace(city), price, imgCount: images.length, status: String(card.status || "").toLowerCase() }
}

function expectedSvcFundi(f: any) {
  const city = titleCasePlace("Kenya".split(" • ")[0].split(",")[0])
  const category = f.specialty || "General Fundi"
  return { title: `${f.name} — ${category} in ${city}`, owner: String(f.name || ""), cat: (CATEGORY_SLUG[catFromText(category)] || "general") === "general" ? "general-fundi" : CATEGORY_SLUG[catFromText(category)] }
}
function expectedSvcProvider(s: any) {
  const d = s.detail
  if (!d) return null
  const loc = d.locationText || d.area || s.card?.town || "Kenya"
  const city = titleCasePlace(String(loc).split(" • ")[0].split(",")[0])
  const category = d.category || s.card?.category || "General Service"
  return { title: `${d.title} — ${category} in ${city || "Kenya"}`, owner: String(d.title || ""), cat: CATEGORY_SLUG[catFromText(category)] || "general" }
}

async function main() {
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD })
  if (!login?.user) { console.error("LOGIN FAILED"); process.exit(1) }
  const csrfJ = await req("GET", "/api/auth/admin/csrf-token")
  const csrf = csrfJ?.token || ""
  console.log("auth ok as", login.user.email)

  console.log("fetching prod users/kyc/properties/services/agents ...")
  const users = await pages((pg) => `/api/admin/users?page=${pg}&pageSize=100`, "users")
  console.log(`users=${users.length}`)
  const kyc = await pages((pg) => `/api/admin/kyc?status=all&page=${pg}&limit=100`, "documents")
  console.log(`kyc=${kyc.length}`)
  const props = await pages((pg) => `/api/properties?page=${pg}&limit=50`, "properties")
  console.log(`props=${props.length}`)
  const svcs = await pages((pg) => `/api/services?page=${pg}&limit=50`, "services")
  console.log(`svcs=${svcs.length}`)
  const agentsJ = await req("GET", "/api/apl-agents")
  const agents: any[] = agentsJ?.agents || []
  console.log(`prod: users=${users.length} kyc=${kyc.length} props=${props.length} svcs=${svcs.length} agents=${agents.length}`)

  const R: any = { missing: {}, samples: {} }
  const cap = (arr: any[]) => arr.slice(0, 12)

  // A. users
  const byPhone = new Map<string, any>(), byEmail = new Map<string, any>()
  for (const u of users) {
    if (u.phone) { const k = canonPhone(u.phone); if (k && !byPhone.has(k)) byPhone.set(k, u) }
    if (u.email) { const k = String(u.email).toLowerCase(); if (!byEmail.has(k)) byEmail.set(k, u) }
  }
  const missU: any[] = []
  const repByPhone = new Map((data.reps || []).map((r: any) => [canonPhone(r.phone), r]))
  const repByName = new Map((data.reps || []).map((r: any) => [String(r.fullName).toLowerCase(), r]))
  let repMismatch = 0
  const unassignedRefs: Record<string, number> = {}
  for (const u of data.users) {
    const pk = canonPhone(u.phone)
    const rec = (pk && byPhone.get(pk)) || (u.email && byEmail.get(String(u.email).toLowerCase()))
    if (!rec) { missU.push({ id: u.id, name: u.displayName, phone: u.phone, email: u.email }); continue }
    let rep: any = null
    if (u.aplRepPhone && repByPhone.has(canonPhone(u.aplRepPhone))) rep = repByPhone.get(canonPhone(u.aplRepPhone))
    else if (u.aplRepName) rep = repByName.get(String(u.aplRepName).toLowerCase().trim()) || null
    if (rep && rec.referredByAgentCode !== rep.agentCode) repMismatch++
    if (!rep) {
      const k = `${u.aplRepName || "?"} / ${u.aplRepPhone || "?"}`;
      unassignedRefs[k] = (unassignedRefs[k] || 0) + 1
    }
  }
  R.missing.users = missU.length; R.samples.users = cap(missU)
  R.repMismatch = repMismatch; R.unassignedRefs = unassignedRefs

  // B. listings (multiset by title)
  const expCount = new Map<string, number>()
  const expMeta = new Map<string, any>()
  for (const [arr, src] of [[data.properties, "property"], [data.airbnbs, "airbnb"], [data.land, "land"]] as any) {
    for (const p of arr) {
      const e = expectedProp(p, src)
      if (!e) continue
      expCount.set(e.title, (expCount.get(e.title) || 0) + 1)
      if (!expMeta.has(e.title)) expMeta.set(e.title, { ...e, src })
    }
  }
  const prodCount = new Map<string, number>()
  const prodByTitle = new Map<string, any[]>()
  for (const p of props) {
    prodCount.set(p.title, (prodCount.get(p.title) || 0) + 1)
    if (!prodByTitle.has(p.title)) prodByTitle.set(p.title, [])
    prodByTitle.get(p.title)!.push(p)
  }
  const missP: any[] = []
  let imgShort = 0, priceLost = 0, statusLost = 0
  const imgSamples: any[] = [], priceSamples: any[] = [], statusSamples: any[] = []
  for (const [t, n] of expCount) {
    const have = prodCount.get(t) || 0
    if (have < n) { missP.push({ title: t, expected: n, found: have }); continue }
    const meta = expMeta.get(t)!
    const rows = prodByTitle.get(t)!
    const maxImgs = Math.max(...rows.map((r: any) => (r.images || []).length))
    if (maxImgs < meta.imgCount) { imgShort++; if (imgSamples.length < 12) imgSamples.push({ title: t, expectedImgs: meta.imgCount, foundMax: maxImgs }) }
    if (meta.price !== null && !rows.some((r: any) => r.price !== null)) { priceLost++; if (priceSamples.length < 12) priceSamples.push({ title: t, expectedPrice: meta.price }) }
    if (/sold/.test(meta.status) && !rows.some((r: any) => r.status === "SOLD")) { statusLost++; if (statusSamples.length < 12) statusSamples.push({ title: t, want: "SOLD" }) }
    if (/rented/.test(meta.status) && !rows.some((r: any) => r.status === "RENTED")) { statusLost++; if (statusSamples.length < 12) statusSamples.push({ title: t, want: "RENTED" }) }
  }
  R.missing.listings = missP.length; R.samples.listings = cap(missP)
  R.imgShort = imgShort; R.samples.imgShort = imgSamples
  R.priceLost = priceLost; R.samples.priceLost = priceSamples
  R.statusLost = statusLost; R.samples.statusLost = statusSamples
  R.expectedTitles = expCount.size

  // C. services (multiset by title)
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
  const missS: any[] = []
  let ownerWrong = 0, catWrong = 0
  const ownerSamples: any[] = [], catSamples: any[] = []
  for (const [t, e] of expS) {
    const got = prodS.get(t)
    if (!got) { missS.push({ title: t, src: e.src }); continue }
    const who = `${got.user?.firstName || ""} ${got.user?.lastName || ""}`.trim().toLowerCase()
    const co = String(got.user?.companyName || "").toLowerCase()
    const want = e.owner.toLowerCase()
    if (who !== want && co !== want && !co.includes(want) && !want.includes(co)) { ownerWrong++; if (ownerSamples.length < 12) ownerSamples.push({ title: t, want: e.owner, got: `${got.user?.firstName} ${got.user?.lastName} / ${got.user?.companyName}` }) }
    if (got.category?.slug !== e.cat) { catWrong++; if (catSamples.length < 12) catSamples.push({ title: t, want: e.cat, got: got.category?.slug }) }
  }
  R.missing.services = missS.length; R.samples.services = cap(missS)
  R.serviceOwnerWrong = ownerWrong; R.samples.serviceOwnerWrong = ownerSamples
  R.serviceCatWrong = catWrong; R.samples.serviceCatWrong = catSamples
  R.expectedServices = expS.size

  // D. KYC
  const kycByNum = new Map(kyc.map((k: any) => [k.documentNumber, k]))
  const userById = new Map(users.map((u: any) => [u.id, u]))
  const missK: any[] = []
  let kycUserWrong = 0, kycRemote = 0
  const kycSamples: any[] = []
  for (const u of data.users) {
    if (!u.documents || !u.documents.length) continue
    const num = `OLD-${u.id}`
    const k = kycByNum.get(num)
    if (!k) { missK.push({ oldId: u.id, name: u.displayName }); continue }
    const pk = canonPhone(u.phone)
    const owner = userById.get(k.user?.id)
    const ownerPhone = owner ? canonPhone((owner as any).phone) : ""
    if (pk && ownerPhone !== pk) { kycUserWrong++; if (kycSamples.length < 12) kycSamples.push({ doc: num, wantPhone: pk, gotUser: (owner as any)?.id }) }
    for (const f of [k.frontImage, k.backImage, k.businessPermit]) {
      if (f && !String(f).startsWith("/uploads/")) { kycRemote++; break }
    }
  }
  R.missing.kyc = missK.length; R.samples.kyc = cap(missK)
  R.kycUserWrong = kycUserWrong; R.kycRemoteImgs = kycRemote

  // E. reps
  const agentEmails = new Set(agents.map((a: any) => String(a.email).toLowerCase()))
  const missR = (data.reps || []).filter((r: any) => !agentEmails.has(String(r.email).toLowerCase()))
  R.missing.reps = missR.length; R.samples.reps = missR
  R.extraAgents = agents.filter((a: any) => !(data.reps || []).some((r: any) => String(r.email).toLowerCase() === String(a.email).toLowerCase())).map((a: any) => ({ name: a.fullName, email: a.email, code: a.agentCode, users: a._count?.users }))

  // F. provider-type visibility backfill need
  let backfill = null
  try {
    backfill = await req("POST", "/api/admin/users/backfill-provider-types", { dryRun: true }, csrf)
  } catch (e: any) { backfill = { error: String(e?.message || e).slice(0, 120) } }
  R.backfillDryRun = backfill?.dryRun === true ? { affected: backfill.affected } : backfill

  console.log("\n===== RECONCILIATION =====")
  console.log(JSON.stringify(R, null, 1))
}

main().catch((e) => { console.error("RECONCILE FAILED:", e); process.exit(1) })
