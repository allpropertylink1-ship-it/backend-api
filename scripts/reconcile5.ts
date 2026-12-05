/**
 * reconcile5.ts — READ-ONLY definitive listing check: match every old row to
 * prod by (stripped base title + city + price), immune to suffix presence.
 */
import * as fs from "fs"
import * as path from "path"
import { stripHtml, normalizeTitle, titleCasePlace, inferPropertyType, parsePriceText } from "./lib/seo"

const API = process.env.API_BASE || "https://api.allpropertylink.co.ke"
const EMAIL = process.env.ADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) { console.error("ADMIN_EMAIL and ADMIN_PASSWORD env required"); process.exit(1) }
const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")
const stripBom = (s: string) => s.replace(/^\uFEFF/, "")
const data = JSON.parse(stripBom(fs.readFileSync(DATA_FILE, "utf8")))

const CATEGORY_TYPE_MAP: Record<string, string> = {
  apartment: "APARTMENT", flat: "APARTMENT", studio: "APARTMENT", bedsitter: "APARTMENT",
  house: "HOUSE", villa: "HOUSE", mansion: "HOUSE", townhouse: "HOUSE", duplex: "HOUSE",
  land: "LAND", plot: "LAND",
  commercial: "COMMERCIAL", office: "COMMERCIAL", shop: "COMMERCIAL", retail: "COMMERCIAL", warehouse: "COMMERCIAL",
}
const TYPE_LABEL: Record<string, string> = { HOUSE: "House", APARTMENT: "Apartment", LAND: "Land", COMMERCIAL: "Commercial" }
const PURPOSE_VERB: Record<string, string> = { FOR_SALE: "for Sale", FOR_RENT_LONG_TERM: "to Let", FOR_RENT_SHORT_TERM: "Short-Term Rental" }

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
const headers = () => ({ "Content-Type": "application/json", ...(jar.length ? { Cookie: jar.join("; ") } : {}) })
async function req(method: string, p: string, body?: any, attempt = 1): Promise<any> {
  try {
    const res = await fetch(API + p, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined })
    storeCookies(res)
    return res.json()
  } catch (e) {
    if (attempt >= 4) throw e
    await sleep(1500 * attempt)
    return req(method, p, body, attempt + 1)
  }
}

function keyOf(p: any, src: string) {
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
  const base = [TYPE_LABEL[type] || "Property", PURPOSE_VERB[purpose] || "", `in ${titleCasePlace(city)}, ${city}`].filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
  return { base, city: titleCasePlace(city).replace(/\s+/g, " ").trim(), price, period: periodFix, oldId: card.id ?? null, src }
}

async function main() {
  const login = await req("POST", "/api/auth/admin-login", { email: EMAIL, password: PASSWORD })
  if (!login?.user) { console.error("LOGIN FAILED"); process.exit(1) }
  const adminProps: any[] = []
  let pg = 1
  for (;;) {
    const j = await req("GET", `/api/admin/properties?page=${pg}&limit=100`)
    adminProps.push(...(j.properties || []))
    if (pg >= (j.pagination?.totalPages || 1)) break
    pg++
    await sleep(300)
  }
  console.log(`adminProps=${adminProps.length}`)

  // pool of prod rows by (base|city)
  const stripBase = (t: string) => String(t || "").replace(/\s*—\s*KES.*$/i, "").replace(/\s+/g, " ").trim()
  const pool = new Map<string, any[]>()
  for (const p of adminProps) {
    const k = `${stripBase(p.title)}|${String(p.city || "").replace(/\s+/g, " ").trim()}|${p.price === null || p.price === undefined ? "null" : Number(p.price)}`
    if (!pool.has(k)) pool.set(k, [])
    pool.get(k)!.push(p)
  }
  let matched = 0
  const missing: any[] = []
  let total = 0
  for (const [arr, src] of [[data.properties, "property"], [data.airbnbs, "airbnb"], [data.land, "land"]] as any) {
    for (const r of arr) {
      const k = keyOf(r, src)
      if (!k) continue
      total++
      const key = `${k.base}|${k.city}|${k.price === null ? "null" : k.price}`
      const cands = pool.get(key) || []
      if (cands.length) { matched++; cands.pop() }
      else if (missing.length < 25) missing.push({ ...k, cardTitle: String((r.card || r).title || (r.detail || {}).title || "").slice(0, 60) })
    }
  }
  const missingCount = total - matched
  console.log(`\nold rows=${total} matched=${matched} missing=${missingCount}`)
  console.log(JSON.stringify(missing, null, 1))
}

main().catch((e) => { console.error("RECONCILE5 FAILED:", e); process.exit(1) })
