/**
 * reconcile4.ts — READ-ONLY: for listing shortfall groups, show every prod
 * title sharing the same stripped base + the raw old rows behind one group.
 */
import * as fs from "fs"
import * as path from "path"

const API = process.env.API_BASE || "https://api.allpropertylink.co.ke"
const EMAIL = process.env.ADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) { console.error("ADMIN_EMAIL and ADMIN_PASSWORD env required"); process.exit(1) }
const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")
const stripBom = (s: string) => s.replace(/^\uFEFF/, "")
const data = JSON.parse(stripBom(fs.readFileSync(DATA_FILE, "utf8")))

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

  // raw old rows behind two representative groups
  const showOld = (pred: (t: string) => boolean, label: string) => {
    console.log(`\n--- old rows for ${label} ---`)
    let n = 0
    for (const [arr, src] of [[data.properties, "p"], [data.airbnbs, "a"], [data.land, "l"]] as any) {
      for (const r of arr) {
        const card = r.card || r
        const d = r.detail || {}
        const t = `${src}#${card.id} title=${JSON.stringify(d.title || card.title)} loc=${JSON.stringify(d.locationText || card.location || card.town)} price=${JSON.stringify(d.price ?? d.priceText ?? card.priceText ?? card.price)} beds=${card.beds || d.beds || ""} agent=${JSON.stringify(d.agent?.phone || (card as any).agent || "")} status=${card.status || ""} imgs=${(d.images || []).length}/${card.image ? 1 : 0}`
        if (pred((d.title || card.title || "") + " " + (d.locationText || card.location || card.town || ""))) { console.log(t); if (++n >= 12) return }
      }
    }
  }
  showOld((t) => /ruiru/i.test(t) && /3,000/i.test(t), "Ruiru 3,000/night stays");
  showOld((t) => /kiambu/i.test(t) && /16,000,000/i.test(t), "Kiambu 16,000,000");

  // every prod title containing 'Ruiru' or Short-Term + Nairobi 250k/520M oddities
  console.log("\n--- prod titles matching /ruiru/i ---")
  for (const p of adminProps) if (/ruiru/i.test(p.title)) console.log(`${p.title} | ${p.status}/${p.moderationStatus} | price=${p.price} | agent=${p.agent ? p.agent.firstName + " " + p.agent.lastName : "NULL"} | ${p.createdAt}`)
  console.log("\n--- prod titles matching 520,000,000 or 250,000/month ---")
  for (const p of adminProps) if (/520,000,000|250,000\/month/.test(p.title)) console.log(`${p.title} | ${p.status}/${p.moderationStatus} | price=${p.price} | agent=${p.agent ? p.agent.firstName : "NULL"} | ${p.createdAt}`)
  console.log("\n--- prod Short-Term Rental titles: count + distinct sample ---")
  const stays = adminProps.filter((p) => /short-term rental/i.test(p.title))
  console.log(`count=${stays.length}`)
  const byCity = new Map<string, number>()
  for (const p of stays) byCity.set(p.city, (byCity.get(p.city) || 0) + 1)
  console.log(JSON.stringify([...byCity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)))
}

main().catch((e) => { console.error("RECONCILE4 FAILED:", e); process.exit(1) })
