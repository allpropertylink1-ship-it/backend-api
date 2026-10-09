/**
 * resync-live.ts — Live re-sync scraper (local, read-only).
 * Logs into the OLD PHP admin panel and scrapes the COMPLETE current dataset:
 *   users (all pages), properties, airbnbs, land, services, fundis.
 * Unlike the original Jul-26 snapshot, this reads the LIVE admin (all records,
 * including not-yet-approved listings that the public site hides), so we can
 * reconcile the ~200 missing users and ~190 missing listings.
 *
 * Emits backend/prisma/resync-data/resync-data.json in the SAME shape as
 * fresh-data.json (reps/users/properties/services/kyc) so resync-apply.ts
 * can merge it incrementally (no wipe).
 *
 * Run (local, needs internet + admin creds): npx tsx scripts/resync-live.ts
 */
import * as fs from "fs"
import * as path from "path"
import {
  stripHtml, titleCasePlace, inferPropertyType, clampDesc, uniqueSlug,
  formatPrice, parsePriceText, normalizeTitle, absOldUrl, TYPE_LABEL, PURPOSE_VERB,
} from "./lib/seo"

const BASE = "https://allpropertylink.com"
const ADMIN_IDENTIFIER = process.env.OLD_ADMIN_IDENTIFIER || "admin@example.com"
// Phase 1 (2026-09): no credential fallback — the old-site password must
// come from the environment (it previously sat in source; rotated).
const ADMIN_PASSWORD = process.env.OLD_ADMIN_PASSWORD
if (!ADMIN_PASSWORD) throw new Error("OLD_ADMIN_PASSWORD env required")
const OUT = path.resolve(__dirname, "../prisma/resync-data")

let SID = ""

async function login(): Promise<string> {
  const r = await fetch(BASE + "/auth/login_handler.php", {
    method: "POST", redirect: "manual",
    headers: { "User-Agent": "Mozilla/5.0", "Content-Type": "application/x-www-form-urlencoded" },
    body: `identifier=${encodeURIComponent(ADMIN_IDENTIFIER)}&password=${encodeURIComponent(ADMIN_PASSWORD)}&ret=`,
  })
  const sc = r.headers.get("set-cookie") || ""
  const m = sc.match(/APLSESSID=([^;]+)/)
  if (!m) throw new Error("login failed — no APLSESSID")
  if (r.status !== 302) throw new Error("login failed — status " + r.status)
  return m[1]
}

async function get(path: string, retries = 4, backoff = 900): Promise<string> {
  let last: any
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(BASE + path, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36", Cookie: "APLSESSID=" + SID },
        signal: AbortSignal.timeout(45000),
      })
      if (!r.ok) throw new Error("HTTP " + r.status)
      return await r.text()
    } catch (e) {
      last = e
      if (i < retries - 1) await new Promise((s) => setTimeout(s, backoff * (i + 1)))
    }
  }
  throw last
}

async function getPublic(path: string, retries = 3, backoff = 700): Promise<string> {
  let last: any
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(BASE + path, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36" },
        signal: AbortSignal.timeout(30000),
      })
      if (!r.ok) throw new Error("HTTP " + r.status)
      return await r.text()
    } catch (e) { last = e; if (i < retries - 1) await new Promise((s) => setTimeout(s, backoff * (i + 1))) }
  }
  throw last
}

async function mapLimit<T, R>(items: T[], conc: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0
  const worker = async () => { while (i < items.length) { const idx = i++; try { out[idx] = await fn(items[idx]) } catch (e) { out[idx] = undefined as any } } }
  await Promise.all(Array.from({ length: Math.min(conc, items.length || 1) }, () => worker()))
  return out
}

// ---------------------------------------------------------------------------
// Canonical reps (11 — incl. Faith Mwangi, added 2026-09-04)
// ---------------------------------------------------------------------------
const REPS = [
  { fullName: "Sophia Kawira", phone: "+254720611032", email: "muriukisophia@gmail.com", agentCode: "APL-SOP-008-08/26" },
  { fullName: "Loise Kimaru", phone: "+254743522155", email: "loisekimaru57@gmail.com", agentCode: "APL-LOI-005-08/26" },
  { fullName: "Florentina Nyakara", phone: "+254715469172", email: "florentinanyakara@gmail.com", agentCode: "APL-FLO-003-08/26" },
  { fullName: "Winfred Nzomo", phone: "+254719374164", email: "winnynzomo20@gmail.com", agentCode: "APL-WIN-010-08/26" },
  { fullName: "Gitonga Wathanga", phone: "+254736682428", email: "wamuchau@gmail.com", agentCode: "APL-GIT-001-08/26" },
  { fullName: "Lucy Wamaitha", phone: "+254712713887", email: "mubealucy1735@gmail.com", agentCode: "APL-LUC-006-08/26" },
  { fullName: "Margaret Njoki", phone: "+254798813982", email: "margaret.njoki@apl.co.ke", agentCode: "APL-MAR-007-08/26" },
  { fullName: "Tabitha Mwalukumbi", phone: "+254722214388", email: "tabitha.mwalukumbi@apl.co.ke", agentCode: "APL-TAB-009-08/26" },
  { fullName: "Faith Ng'endo", phone: "+254114266003", email: "faithngendo00@gmail.com", agentCode: "APL-FAI-002-08/26" },
  { fullName: "Leah Wangui", phone: "+254703315660", email: "leahwangui60@gmail.com", agentCode: "APL-LEA-004-08/26" },
  { fullName: "Faith Mwangi", phone: "+254769688033", email: "wangechifaithofficial@gmail.com", agentCode: "APL-FAI-012-09/26" },
]
// Phase 5 (2026-09): the old phone-then-fuzzy-name matcher + Gitonga default
// lived here. Deleted — unmatched users stay Unassigned (null) by rule.

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
interface RawUser { id: number; displayName: string; businessName: string; role: string; status: string; phone: string; email: string; website: string; location: string; estate: string; specialty: string; referee: string; aplRepName: string; aplRepPhone: string; joinedAt: string; documents: { type: string; url: string }[] }

function parseUserCard(block: string): RawUser | null {
  const idM = block.match(/<div class="name">([\s\S]*?)<span class="sub">#(\d+)<\/span>/)
  if (!idM) return null
  const id = parseInt(idM[2])
  const displayName = stripHtml(idM[1]).replace(/\s{2,}/g, " ").trim()
  const biz = block.match(/<div class="sub clip">([\s\S]*?)<\/div>/)
  const badges = [...block.matchAll(/<span class="tag[^"]*">([^<]+)<\/span>/g)].map((m) => m[1].trim().toLowerCase())
  const role = badges[0] || ""
  const status = badges[1] || ""
  const rows: Record<string, string> = {}
  for (const rm of block.matchAll(/<div class="row">\s*<div class="label">([\s\S]*?)<\/div>\s*<div class="val[^"]*">([\s\S]*?)<\/div>/gi)) {
    const label = stripHtml(rm[1]).trim()
    const val = stripHtml(rm[2]).replace(/&amp;/g, "&").trim()
    if (label) rows[label.toLowerCase()] = val
  }
  const docs = [...block.matchAll(/<a class="doc-tile"[^>]*href="([^"]+)"[^>]*title="([^"]*)"/g)].map((m) => ({ type: m[2].toLowerCase().replace(/ /g, "_"), url: m[1] }))
  return {
    id, displayName,
    businessName: biz ? stripHtml(biz[1]).trim() : "",
    role, status,
    phone: rows["phone"] || "",
    email: rows["email"] && rows["email"] !== "—" ? rows["email"] : "",
    website: rows["website"] && rows["website"] !== "—" ? rows["website"] : "",
    location: rows["location"] || "",
    estate: rows["estate"] || "",
    specialty: rows["specialty"] || "",
    referee: rows["referee"] || "",
    aplRepName: rows["apl rep. name"] || rows["apl rep name"] || "",
    aplRepPhone: rows["apl rep. phone no."] || rows["apl rep phone no."] || "",
    joinedAt: rows["joined"] || "",
    documents: docs,
  }
}

async function scrapeUsers(): Promise<RawUser[]> {
  const all: RawUser[] = []
  const seen = new Set<number>()
  for (let page = 1; page <= 100; page++) {
    const html = await get(`/dashboard/admin/users.php?page=${page}&q=&role=`)
    // parse each card block
    let count = 0
    let idx = 0
    while (true) {
      const start = html.indexOf('class="card"', idx)
      if (start === -1) break
      const cardStart = html.lastIndexOf('<div class="card"', start)
      if (cardStart === -1) break
      const cardEnd = html.indexOf("<!-- END CARD -->", cardStart)
      if (cardEnd === -1) break
      const block = html.slice(cardStart, cardEnd)
      const u = parseUserCard(block)
      if (u) { if (!seen.has(u.id)) { seen.add(u.id); all.push(u); count++ } }
      idx = cardEnd + 20
    }
    console.log(`  users page ${page}: +${count} (total ${all.length})`)
    if (count === 0) break
  }
  return all
}

// ---------------------------------------------------------------------------
// Properties (admin table: id,title,town,type,image) + public detail enrichment
// ---------------------------------------------------------------------------
interface PropRow { id: number; title: string; town: string; type: string; image: string }

async function propTableIds(page = 1): Promise<PropRow[]> {
  const html = await get(`/dashboard/admin/properties.php?page=${page}`)
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || ""
  const rows: PropRow[] = []
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1])
    if (tds.length < 5) continue
    const id = parseInt(stripHtml(tds[0])) || 0
    if (!id) continue
    const imgM = tds[4].match(/src="([^"]+)"/)
    rows.push({ id, title: stripHtml(tds[1]), town: stripHtml(tds[2]), type: stripHtml(tds[3]).toLowerCase(), image: imgM ? absOldUrl(imgM[1]) : "" })
  }
  return rows
}

async function propTableAll(): Promise<PropRow[]> {
  const all: PropRow[] = []
  const seen = new Set<number>()
  // Paginated admin table — walk pages until one yields nothing new (cap 8).
  for (let page = 1; page <= 8; page++) {
    const rows = await propTableIds(page)
    let fresh = 0
    for (const r of rows) if (!seen.has(r.id)) { seen.add(r.id); all.push(r); fresh++ }
    console.log(`  admin properties page ${page}: ${rows.length} rows (+${fresh} new)`)
    if (rows.length === 0 || fresh === 0) break
  }
  return all
}

interface PropDetail { id: number; title: string; price: number | null; period: string; type: string; category: string; locationText: string; description: string; images: string[]; agent: { company: string; phone: string; email: string; contactPerson: string } }

async function propDetail(id: number): Promise<PropDetail | null> {
  const html = await getPublic(`/property.php?id=${id}`)
  const title = stripHtml(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "")
  if (!title) return null
  const priceText = stripHtml(html.match(/>Price<\/div>\s*<div class="font-semibold">([\s\S]*?)<\/div>/i)?.[1] || "")
  const { price, period } = parsePriceText(priceText)
  const type = stripHtml(html.match(/>Type<\/div>\s*<div class="font-semibold">([\s\S]*?)<\/div>/i)?.[1] || "")
  const category = stripHtml(html.match(/>Category<\/div>\s*<div class="font-semibold">([\s\S]*?)<\/div>/i)?.[1] || "")
  const locationText = stripHtml(html.match(/>Location<\/div>\s*<div class="font-medium">([\s\S]*?)<\/div>/i)?.[1] || "")
  const descM = html.match(/<h3[^>]*>Description<\/h3>\s*<div[^>]*>([\s\S]*?)<\/div>/i)
  const description = descM ? stripHtml(descM[1]) : ""
  let images = [...html.matchAll(/apl-thumb[^>]*data-img="([^"]+)/g)].map((m) => absOldUrl(m[1]))
  if (!images.length) { const cover = html.match(/<img src="([^"]+)"[^>]*class="w-full/); if (cover) images = [absOldUrl(cover[1])] }
  const agent = {
    company: stripHtml(html.match(/Listing Agent<\/div>\s*<div class="font-semibold">\s*([\s\S]*?)\s*<\/div>/i)?.[1] || ""),
    phone: (html.match(/Phone number[^>]*>\s*<span[^>]*>\s*([^<]+)/i) || [])[1]?.trim() || "",
    email: (html.match(/Email Address[^>]*>\s*<span[^>]*>\s*([^<]+)/i) || [])[1]?.trim() || "",
    contactPerson: (html.match(/Contact Person[^>]*>\s*<span[^>]*>\s*([^<]+)/i) || [])[1]?.trim() || "",
  }
  return { id, title, price, period, type, category, locationText, description, images, agent }
}

async function airbnbRows(): Promise<any[]> {
  const html = await get("/dashboard/admin/airbnbs.php?per_page=100")
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || ""
  const rows: any[] = []
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]).replace(/\s+/g, " ").trim())
    const id = parseInt(stripHtml(tr[1].match(/name="ids\[\]" value="(\d+)"/)?.[1] || "")) || parseInt(tds[1])
    if (!id) continue
    const imgM = tr[1].match(/<img[^>]+src="([^"]+)"/)
    rows.push({ id, image: imgM ? absOldUrl(imgM[1]) : "", title: tds[3] || "", location: tds[4] || "", beds: tds[5] || "", price: tds[6] || "", agent: tds[7] || "", createdAt: tds[8] || "" })
  }
  return rows
}

async function landRows(): Promise<any[]> {
  const html = await get("/dashboard/admin/land.php?per_page=100")
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || ""
  const rows: any[] = []
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]).replace(/\s+/g, " ").trim())
    const id = parseInt(stripHtml(tr[1].match(/name="ids\[\]" value="(\d+)"/)?.[1] || "")) || parseInt(tds[1])
    if (!id) continue
    const imgM = tr[1].match(/<img[^>]+src="([^"]+)"/)
    rows.push({ id, image: imgM ? absOldUrl(imgM[1]) : "", title: tds[3] || "", location: tds[4] || "", unit: tds[5] || "", price: tds[6] || "", agent: tds[7] || "", status: tds[8] || "", createdAt: tds[9] || "" })
  }
  return rows
}

async function fundiRows(): Promise<any[]> {
  const html = await get("/dashboard/admin/fundis.php?per_page=100")
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || ""
  const rows: any[] = []
  for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]).replace(/\s+/g, " ").trim())
    const id = parseInt(tds[0]) || 0
    if (!id) continue
    rows.push({ id, name: tds[4] || "", specialty: tds[5] || "", phone: tds[6] || "", email: tds[7] || "", createdAt: tds[8] || "" })
  }
  return rows
}

async function serviceRows(): Promise<any[]> {
  const html = await get("/dashboard/admin/services.php?per_page=100")
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || ""
  const ids = [...tbody.matchAll(/<td>(\d+)<\/td>/g)].map((m) => parseInt(m[1]))
  const out = [...new Set(ids)].map((id) => ({ id }))
  return out
}

// ---------------------------------------------------------------------------
// Providers (service providers are distinct from fundis — own detail pages)
// Ported from scraped-data/sync/dump.mjs providerCards/providerDetail.
// ---------------------------------------------------------------------------
interface ProviderCard { id: number; name: string; town: string; estate: string; category: string; area: string; phone: string; photo: string }

async function providerCards(): Promise<ProviderCard[]> {
  const html = await get("/services.php")
  const cards: ProviderCard[] = []
  const blocks = html.match(/<article class="border rounded-xl overflow-hidden bg-white shadow-sm hover:shadow-md transition">([\s\S]*?)<\/article>/g) || []
  for (const b of blocks) {
    const idM = b.match(/provider_detail\.php\?user_id=(\d+)/)
    if (!idM) continue
    const clean = (s: string | undefined) => stripHtml(s || "").replace(/\s+/g, " ").trim()
    const name = b.match(/<h3 class="font-semibold text-base line-clamp-1">\s*(.*?)\s*<\/h3>/s)?.[1]
    const locP = b.match(/<p class="text-sm text-slate-600">\s*(.*?)\s*<\/p>/s)?.[1]
    const estateP = b.match(/<p class="text-xs text-slate-500">\s*(.*?)\s*<\/p>/s)?.[1]
    const catP = b.match(/bg-amber-100 text-amber-700">\s*(.*?)\s*<\/span>/s)?.[1]
    const contactP = b.match(/<p class="text-xs text-slate-400 mt-2">\s*(.*?)\s*<\/p>/s)?.[1]
    const tel = b.match(/tel:([^"]+)/)?.[1]
    const photoM = b.match(/background-image:url\('([^']+)'\)/)
    cards.push({
      id: parseInt(idM[1]),
      name: clean(name), town: clean(locP), estate: clean(estateP),
      category: clean(catP), area: clean((contactP || "").replace(/•.*$/, "")),
      phone: tel ? clean(tel) : "", photo: photoM ? absOldUrl(photoM[1]) : "",
    })
  }
  return cards
}

interface ProviderDetail {
  title: string; company: string; phone: string; email: string; contactPerson: string;
  locationText: string; area: string; category: string; images: string[];
  agent: { company: string; phone: string; email: string; contactPerson: string }
}

async function providerDetail(userId: number): Promise<ProviderDetail | null> {
  let html = ""
  for (let i = 0; i < 4; i++) {
    try {
      html = await getPublic(`/provider_detail.php?user_id=${userId}`)
      if (!html.includes(">Name:</span>") || !html.includes("Provider Contact")) return null
      if (html.includes("Specialty:</span>") || html.includes("Registered Location:</span>")) break
      if (i < 3) await new Promise((r) => setTimeout(r, 1200 * (i + 1)))
    } catch { if (i < 3) await new Promise((r) => setTimeout(r, 1200 * (i + 1))) }
  }
  const clean = (s: string | undefined) => stripHtml(s || "").replace(/\s+/g, " ").trim()
  const title = clean(html.match(/<span class="text-slate-500">Name:<\/span>\s*([^<]+)<\/div>/s)?.[1])
  if (!title) return null
  const company = clean(html.match(/<span class="text-slate-500">Company:<\/span>\s*([^<]+)<\/div>/s)?.[1])
  const phone = clean(html.match(/<span class="text-slate-500">Phone:<\/span>\s*([^<]+)<\/div>/s)?.[1])
  const locM = html.match(/Registered Location:<\/span>\s*<a class="font-medium"[^>]*>\s*([^<]+?)\s*<\/a>/s)
  const estateM = html.match(/Estate:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  const specM = html.match(/Specialty:<\/span>\s*<span class="font-medium">\s*([^<]+?)\s*<\/span>/s)
  const category = clean(specM?.[1])
  const area = clean(estateM?.[1])
  if (!category && !area) return null
  const photo = html.match(/alt="Provider photo"[^>]*src="([^"]+)"/)?.[1] || html.match(/src="([^"]+)"[^>]*alt="Provider photo"/)?.[1]
  const images = photo ? [absOldUrl(photo)] : []
  return {
    title, company, phone, email: "", contactPerson: title,
    locationText: clean(locM?.[1]), area, category, images,
    agent: { company, phone, email: "", contactPerson: title },
  }
}

async function serviceDetails(adminIds: number[]): Promise<any[]> {
  const cards = await providerCards().catch(() => [] as ProviderCard[])
  const cardById = new Map(cards.map((c) => [c.id, c]))
  const ids = [...new Set([...adminIds, ...cards.map((c) => c.id)])]
  const out = await mapLimit(ids, 5, async (id) => {
    const detail = await providerDetail(id).catch(() => null)
    return { id, card: cardById.get(id) || null, detail }
  })
  return out.filter((s) => s.detail)
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log("Logging into old admin…")
  SID = await login()
  console.log("  SID", SID.slice(0, 8) + "…")

  console.log("\nScraping users…")
  const users = await scrapeUsers()
  console.log("  users total:", users.length)

  // Incremental mode: keep everything already captured, only enrich what's new.
  let prev: any = null
  const prevPath = path.join(OUT, "resync-data.json")
  try {
    if (fs.existsSync(prevPath)) prev = JSON.parse(fs.readFileSync(prevPath, "utf8"))
  } catch { prev = null }
  const knownProp = new Set((prev?.properties || []).map((p: any) => p.id))
  const knownAirbnb = new Set((prev?.airbnbs || []).map((a: any) => a.id))
  const knownLand = new Set((prev?.land || []).map((l: any) => l.id))
  const knownFundi = new Set((prev?.fundis || []).map((f: any) => f.id))
  const knownSvc = new Set((prev?.services || []).map((s: any) => s.id))
  if (prev) console.log(`\nIncremental mode: known props ${knownProp.size}, airbnbs ${knownAirbnb.size}, land ${knownLand.size}, fundis ${knownFundi.size}, services ${knownSvc.size}`)

  console.log("\nScraping property IDs from admin (all pages)…")
  const propRows = await propTableAll()
  console.log("  properties in admin:", propRows.length)

  const newProps = propRows.filter((p) => !knownProp.has(p.id))
  console.log(`Enriching ${newProps.length} NEW property details (public pages)…`)
  const details = await mapLimit(newProps, 8, async (p) => ({ id: p.id, d: await propDetail(p.id) }))
  const detailById = new Map(details.filter((x) => x.d).map((x) => [x.id, x.d]))
  const mergedProps = [
    ...(prev?.properties || []),
    ...newProps.map((p) => ({ ...p, detail: detailById.get(p.id) || null })),
  ]

  console.log("\nScraping airbnbs…")
  const freshAirbnbs = await airbnbRows()
  const airbnbs = [...(prev?.airbnbs || []), ...freshAirbnbs.filter((a) => !knownAirbnb.has(a.id))]
  console.log(`  airbnbs: ${freshAirbnbs.length} live, ${airbnbs.length} total`)

  console.log("\nScraping land…")
  const freshLand = await landRows()
  const land = [...(prev?.land || []), ...freshLand.filter((l) => !knownLand.has(l.id))]
  console.log(`  land: ${freshLand.length} live, ${land.length} total`)

  console.log("\nScraping fundis…")
  const freshFundis = await fundiRows()
  const fundis = [...(prev?.fundis || []), ...freshFundis.filter((f) => !knownFundi.has(f.id))]
  console.log(`  fundis: ${freshFundis.length} live, ${fundis.length} total`)

  console.log("\nScraping services (admin ids + public provider cards)…")
  const adminServiceIds = (await serviceRows()).map((s) => s.id)
  console.log("  admin service ids:", adminServiceIds.length)
  console.log("Enriching provider details for NEW ids only (public pages, fundis stay separate)…")
  const prevSvcById = new Map((prev?.services || []).map((s: any) => [s.id, s]))
  const cards = await providerCards().catch(() => [])
  const cardById = new Map(cards.map((c) => [c.id, c]))
  const allSvcIds = [...new Set([...adminServiceIds, ...cards.map((c) => c.id)])]
  const newSvcIds = allSvcIds.filter((id) => !prevSvcById.has(id))
  console.log(`  service ids: ${allSvcIds.length} total, ${newSvcIds.length} new`)
  const newSvcDetails = await mapLimit(newSvcIds, 5, async (id) => {
    const detail = await providerDetail(id).catch(() => null)
    return { id, card: cardById.get(id) || null, detail }
  })
  const services = [
    ...(prev?.services || []),
    ...newSvcDetails.filter((s) => s.detail),
  ]
  console.log(`  services with detail: ${services.length} total`)

  // users: full re-scrape (paged, cheap), union by id
  const prevUsersById = new Map((prev?.users || []).map((u: any) => [u.id, u]))
  for (const u of users) if (!prevUsersById.has(u.id)) prevUsersById.set(u.id, u)
  const mergedUsers = [...prevUsersById.values()]

  const bundle = {
    generatedAt: new Date().toISOString(),
    source: "live-admin-" + new Date().toISOString().slice(0, 10),
    reps: REPS,
    users: mergedUsers,
    properties: mergedProps,
    airbnbs, land, fundis, services,
  }

  fs.mkdirSync(OUT, { recursive: true })
  const outPath = path.join(OUT, "resync-data.json")
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2))
  console.log("\nWrote", outPath, "(" + (fs.statSync(outPath).size / 1024 / 1024).toFixed(2) + " MB)")
  console.log("SUMMARY: users", users.length, "| props", propRows.length, "| airbnbs", airbnbs.length, "| land", land.length, "| fundis", fundis.length, "| services", services.length)
}

main().catch((e) => { console.error("RESYNC-LIVE FAILED:", e); process.exit(1) })