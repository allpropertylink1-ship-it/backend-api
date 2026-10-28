/**
 * reconcile3.ts — READ-ONLY closing checks:
 *  (a) the 83 listing shortfall groups vs ADMIN properties (sees all statuses)
 *  (b) the 7 service wiring cases: prod owner phone via admin users search
 *  (c) rep mismatches split into preserved-pre-existing vs suspicious
 * Run: npx tsx scripts/reconcile3.ts
 */
import * as fs from "fs"
import * as path from "path"
import { canonPhone, stripHtml, normalizeTitle, titleCasePlace, inferPropertyType, formatPrice, parsePriceText } from "./lib/seo"

const API = process.env.API_BASE || "https://api.allpropertylink.co.ke"
const EMAIL = process.env.ADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) { console.error("ADMIN_EMAIL and ADMIN_PASSWORD env required"); process.exit(1) }

const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")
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
  return { title: seoTitle, stripped: seoTitle.replace(/\s*—\s*KES.*$/i, "").trim() }
}

const TONIGHT = new Date("2026-09-28T06:35:00Z").getTime()

async function main() {
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD })
  if (!login?.user) { console.error("LOGIN FAILED"); process.exit(1) }
  console.log("auth ok")

  // admin properties (all statuses)
  const adminProps: any[] = []
  let pg = 1
  for (;;) {
    const j = await req("GET", `/api/admin/properties?page=${pg}&limit=100`)
    adminProps.push(...(j.properties || []))
    const tp = j.pagination?.totalPages || 1
    if (pg >= tp) break
    pg++
    await sleep(300)
  }
  console.log(`adminProps=${adminProps.length}`)

  // (a) rebuild shortfall groups, match against admin rows
  const expCount = new Map<string, number>()
  for (const [arr, src] of [[data.properties, "property"], [data.airbnbs, "airbnb"], [data.land, "land"]] as any) {
    for (const p of arr) {
      const e = expectedProp(p, src)
      if (e) expCount.set(e.title, (expCount.get(e.title) || 0) + 1)
    }
  }
  const byTitle = new Map<string, any[]>()
  for (const p of adminProps) {
    if (!byTitle.has(p.title)) byTitle.set(p.title, [])
    byTitle.get(p.title)!.push(p)
  }
  let shortGroups = 0, shortRows = 0
  const hidden: Record<string, number> = {}
  const trulyMissing: any[] = []
  for (const [t, n] of expCount) {
    const rows = byTitle.get(t) || []
    if (rows.length >= n) continue
    // try stripped variant for the remainder
    const stripped = t.replace(/\s*—\s*KES.*$/i, "").trim()
    const extra = stripped !== t ? (byTitle.get(stripped) || []) : []
    const total = rows.length + extra.length
    if (total >= n) continue
    shortGroups++
    shortRows += n - total
    for (const r of [...rows, ...extra]) {
      const k = `${r.status}/${r.moderationStatus}${r.isPublished ? "" : "/unpub"}`
      hidden[k] = (hidden[k] || 0) + 1
    }
    if (trulyMissing.length < 15) trulyMissing.push({ title: t, expected: n, foundExact: rows.length, foundStripped: extra.length })
  }
  console.log(`\n(a) groups short in admin view: ${shortGroups}, rows short: ${shortRows}`)
  console.log("status/moderation of found twins: " + JSON.stringify(hidden))
  console.log(JSON.stringify(trulyMissing, null, 1))

  // (b) 7 wiring cases via admin users search on owner name/company
  const svcTitles = [
    "Alex Fedha — Electrical Installation in Nairobi",
    "Wahome Mwangi — Goods Transport Services in Nairobi",
    "David mugwe kamata — Goods Transport Services in Gilgil",
    "Evans Njuguna — Electrical Installation in Nairobi",
    "Jane Wanjiru — Perfumes & Scents in Nairobi",
    "Cyrus Wachira — Car Accessories in Nairobi",
    "Sarah Wanjiku — Clothing & Footwear in Nairobi",
  ]
  const adminSvcs: any[] = []
  pg = 1
  for (;;) {
    const j = await req("GET", `/api/admin/services?page=${pg}&limit=100`)
    const arr = (j as any).services || (j as any).data || []
    adminSvcs.push(...arr)
    const tp = (j as any).pagination?.totalPages || (j as any).totalPages || 1
    if (pg >= tp) break
    pg++
    await sleep(300)
  }
  console.log(`\nadminSvcs=${adminSvcs.length} keys=${JSON.stringify(Object.keys(adminSvcs[0] || {}))}`)
  const users: any[] = []
  pg = 1
  for (;;) {
    const j = await req("GET", `/api/admin/users?page=${pg}&pageSize=100`)
    users.push(...(j.users || []))
    if (pg >= (j.totalPages || 1)) break
    pg++
    await sleep(300)
  }
  const byPhone = new Map<string, any>()
  for (const u of users) { const k = canonPhone(u.phone); if (k && !byPhone.has(k)) byPhone.set(k, u) }
  // old agent phones for the 7 (from bundle)
  const oldAgentPhoneByTitle = new Map<string, string>()
  const pushOld = (arr: any[]) => {
    for (const s of arr) {
      const d = s.detail
      if (!d) continue
      const loc = d.locationText || d.area || s.card?.town || "Kenya"
      const city = titleCasePlace(String(loc).split(" • ")[0].split(",")[0])
      const category = d.category || s.card?.category || "General Service"
      oldAgentPhoneByTitle.set(`${d.title} — ${category} in ${city || "Kenya"}`, canonPhone(d.agent?.phone || d.phone))
    }
  }
  const pushOldFundi = (arr: any[]) => {
    for (const f of arr) oldAgentPhoneByTitle.set(`${f.name} — ${f.specialty || "General Fundi"} in Kenya`, canonPhone(f.phone))
  }
  pushOldFundi(data.fundis)
  pushOld(data.services)
  try {
    const fb = JSON.parse(stripBom(fs.readFileSync(path.resolve(__dirname, "../../scraped-data/sync/providers.json"), "utf8")))
    const freshIds = new Set((data.services || []).map((s: any) => s.id))
    pushOld(fb.filter((p: any) => p?.detail && !freshIds.has(p.card?.id ?? p.id)).map((p: any) => ({ id: p.card?.id ?? p.id, card: p.card || null, detail: p.detail })))
  } catch { /* ignore */ }
  console.log("\n(b) wiring verdicts:")
  for (const t of svcTitles) {
    const row = adminSvcs.find((s: any) => s.title === t)
    const oldPh = oldAgentPhoneByTitle.get(t) || ""
    const owner = row && row.user ? { name: `${row.user.firstName} ${row.user.lastName}`, co: row.user.companyName, email: row.user.email } : null
    let ownerPhone = ""
    if (owner) {
      const m = users.find((u: any) => (u.email && owner.email && u.email.toLowerCase() === String(owner.email).toLowerCase()) || (`${u.firstName} ${u.lastName}`.trim() === owner.name && (u.companyName || "") === (owner.co || "")))
      if (m) ownerPhone = canonPhone(m.phone)
    }
    console.log(JSON.stringify({ title: t, oldAgentPhone: oldPh || null, prodOwner: owner, prodOwnerPhone: ownerPhone || null, verdict: oldPh && ownerPhone ? (oldPh === ownerPhone ? "CORRECT-link" : "MISMATCH") : "unverifiable-no-phone" }))
  }

  // (c) rep mismatches: pre-existing (preserve-correct) vs suspicious
  const repByPhone = new Map((data.reps || []).map((r: any) => [canonPhone(r.phone), r]))
  const repByName = new Map((data.reps || []).map((r: any) => [String(r.fullName).toLowerCase(), r]))
  const oldByPhone = new Map<string, any>()
  for (const u of data.users) { const k = canonPhone(u.phone); if (k && !oldByPhone.has(k)) oldByPhone.set(k, u) }
  let preserved = 0, suspicious: any[] = []
  for (const rec of users) {
    const old = rec.phone ? oldByPhone.get(canonPhone(rec.phone)) : null
    if (!old) continue
    let rep: any = null
    if (old.aplRepPhone && repByPhone.has(canonPhone(old.aplRepPhone))) rep = repByPhone.get(canonPhone(old.aplRepPhone))
    else if (old.aplRepName) rep = repByName.get(String(old.aplRepName).toLowerCase().trim()) || null
    const want = rep ? rep.agentCode : null
    if ((rec.referredByAgentCode || null) === want) continue
    if (new Date(rec.createdAt).getTime() < TONIGHT && rec.aplAgentId) preserved++
    else if (suspicious.length < 15) suspicious.push({ name: `${rec.firstName} ${rec.lastName}`, phone: canonPhone(rec.phone), want, got: rec.referredByAgentCode || null, createdAt: rec.createdAt })
  }
  console.log(`\n(c) preserved-pre-existing=${preserved} suspicious=${suspicious.length}`)
  console.log(JSON.stringify(suspicious, null, 1))
}

main().catch((e) => { console.error("RECONCILE3 FAILED:", e); process.exit(1) })
