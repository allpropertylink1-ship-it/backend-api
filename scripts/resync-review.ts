/**
 * resync-review.ts — Human review gate for the incremental resync.
 * Reads backend/prisma/resync-data/resync-data.json (+ provider fallback
 * scraped-data/sync/providers.json) and writes resync-review.xlsx:
 *   Summary | Users | Properties | Services
 * No DB writes. Run: npx tsx scripts/resync-review.ts
 */
import * as fs from "fs"
import * as path from "path"
import ExcelJS from "exceljs"
import { canonPhone } from "./lib/seo"

const DATA_FILE = path.resolve(__dirname, "../prisma/resync-data/resync-data.json")
const FB_FILE = path.resolve(__dirname, "../../scraped-data/sync/providers.json")
const OUT = path.resolve(__dirname, "../prisma/resync-data/resync-review.xlsx")

if (!fs.existsSync(DATA_FILE)) { console.error("DATA_FILE missing:", DATA_FILE); process.exit(1) }
const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

const users: any[] = data.users || []
const props: any[] = data.properties || []
const airbnbs: any[] = data.airbnbs || []
const land: any[] = data.land || []
const fundis: any[] = data.fundis || []
const services: any[] = data.services || []
const reps: any[] = data.reps || []

// ---- collision stats (same keys the merge uses) ----
const blankEmails = users.filter((u) => !String(u.email || "").trim() || u.email === "—").length
const phoneCount = new Map<string, number>()
for (const u of users) {
  const d = String(u.phone || "").replace(/\D/g, "")
  if (d.length >= 9) {
    const k = d.slice(-9)
    phoneCount.set(k, (phoneCount.get(k) || 0) + 1)
  }
}
const dupGroups = [...phoneCount.values()].filter((n) => n > 1).length
const dupRows = [...phoneCount.values()].filter((n) => n > 1).reduce((a, b) => a + b, 0)
const repPhones = new Set(reps.map((r: any) => {
  const d = String(r.phone || "").replace(/\D/g, "")
  return d.length >= 9 ? d.slice(-9) : ""
}))
const repNames = new Set(reps.map((r: any) => String(r.fullName || "").trim().toLowerCase()))
let repOk = 0
for (const u of users) {
  const pd = String(u.aplRepPhone || "").replace(/\D/g, "")
  if (pd.length >= 9 && repPhones.has(pd.slice(-9))) { repOk++; continue }
  if (String(u.aplRepName || "").trim() && repNames.has(String(u.aplRepName).trim().toLowerCase())) repOk++
}
const withDocs = users.filter((u) => u.documents && u.documents.length > 0).length

let fbProviders = 0
try {
  if (fs.existsSync(FB_FILE)) {
    const fb = JSON.parse(fs.readFileSync(FB_FILE, "utf8").replace(/^\uFEFF/, ""))
    const freshIds = new Set(services.map((s: any) => s.id))
    fbProviders = fb.filter((p: any) => p?.detail && !freshIds.has(p.card?.id ?? p.id)).length
  }
} catch { /* ignore */ }

async function main() {
  const wb = new ExcelJS.Workbook()
  wb.creator = "All Property Link"
  const styleHeader = (ws: ExcelJS.Worksheet) => {
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286255" } }
    ws.getRow(1).alignment = { horizontal: "center", vertical: "middle" }
  }

  const ws = wb.addWorksheet("Summary")
  ws.columns = [{ header: "Metric", key: "k", width: 34 }, { header: "Value", key: "v", width: 22 }]
  const rows: [string, string | number][] = [
    ["Source", data.source || ""],
    ["Generated at", data.generatedAt || ""],
    ["Users (old live)", users.length],
    ["— blank emails (phone login)", blankEmails],
    ["— phone dup groups / rows", `${dupGroups} / ${dupRows}`],
    ["— rep link resolvable", `${repOk} (unassigned ${users.length - repOk})`],
    ["— users with KYC docs", withDocs],
    ["Properties (admin)", props.length],
    ["Airbnbs", airbnbs.length],
    ["Land", land.length],
    ["Fundis", fundis.length],
    ["Providers fresh detail", services.length],
    ["Providers fallback (old dump)", fbProviders],
    ["Reps", reps.length],
  ]
  for (const [k, v] of rows) ws.addRow({ k, v })
  styleHeader(ws)

  const wu = wb.addWorksheet("Users")
  wu.columns = [
    { header: "Old ID", key: "id", width: 8 },
    { header: "Name", key: "name", width: 24 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Email", key: "email", width: 32 },
    { header: "Role", key: "role", width: 12 },
    { header: "Status", key: "status", width: 12 },
    { header: "Location", key: "loc", width: 18 },
    { header: "Rep name", key: "rep", width: 22 },
    { header: "Rep phone", key: "repPhone", width: 16 },
    { header: "Docs", key: "docs", width: 6 },
    { header: "Phone key (last9)", key: "pk", width: 12 },
  ]
  for (const u of users) {
    const d = String(u.phone || "").replace(/\D/g, "")
    wu.addRow({
      id: u.id, name: u.displayName, phone: u.phone || "", email: u.email || "",
      role: u.role, status: u.status, loc: u.location || "",
      rep: u.aplRepName || "", repPhone: u.aplRepPhone || "",
      docs: u.documents ? u.documents.length : 0,
      pk: d.length >= 9 ? d.slice(-9) : "",
    })
  }
  styleHeader(wu)

  const wp = wb.addWorksheet("Properties")
  wp.columns = [
    { header: "Src", key: "src", width: 10 },
    { header: "Old ID", key: "id", width: 8 },
    { header: "Title", key: "title", width: 44 },
    { header: "Town/Location", key: "loc", width: 20 },
    { header: "Type", key: "type", width: 12 },
    { header: "Old status", key: "status", width: 12 },
    { header: "Owner phone", key: "owner", width: 16 },
    { header: "Images", key: "imgs", width: 7 },
  ]
  const pushProp = (src: string, p: any) => {
    const card = p.card || p
    const d = p.detail || {}
    const imgs: any[] = d.images && d.images.length ? d.images : card.image ? [card.image] : []
    wp.addRow({
      src, id: card.id ?? p.id, title: d.title || card.title || "",
      loc: d.locationText || card.location || card.town || "",
      type: d.category || d.type || card.type || card.badge || "",
      status: card.status || "",
      owner: d.agent?.phone || "",
      imgs: imgs.length,
    })
  }
  for (const p of props) pushProp("property", p)
  for (const a of airbnbs) pushProp("airbnb", a)
  for (const l of land) pushProp("land", l)
  styleHeader(wp)

  const wsv = wb.addWorksheet("Services")
  wsv.columns = [
    { header: "Src", key: "src", width: 10 },
    { header: "Old ID", key: "id", width: 8 },
    { header: "Name", key: "name", width: 26 },
    { header: "Category", key: "cat", width: 22 },
    { header: "Location", key: "loc", width: 20 },
    { header: "Owner phone", key: "owner", width: 16 },
    { header: "Images", key: "imgs", width: 7 },
  ]
  for (const f of fundis) {
    wsv.addRow({ src: "fundi", id: f.id, name: f.name || "", cat: f.specialty || "", loc: "", owner: f.phone || "", imgs: 0 })
  }
  for (const s of services) {
    const d = s.detail || {}
    wsv.addRow({
      src: "provider", id: s.id, name: d.title || s.card?.name || "",
      cat: d.category || s.card?.category || "", loc: d.locationText || d.area || s.card?.town || "",
      owner: d.agent?.phone || d.phone || "", imgs: (d.images || []).length,
    })
  }
  try {
    if (fs.existsSync(FB_FILE)) {
      const fb = JSON.parse(fs.readFileSync(FB_FILE, "utf8").replace(/^\uFEFF/, ""))
      const freshIds = new Set(services.map((s: any) => s.id))
      for (const p of fb) {
        if (!p?.detail || freshIds.has(p.card?.id ?? p.id)) continue
        const d = p.detail
        wsv.addRow({
          src: "provider-fb", id: p.card?.id ?? p.id, name: d.title || "",
          cat: d.category || "", loc: d.locationText || d.area || "",
          owner: d.agent?.phone || "", imgs: (d.images || []).length,
        })
      }
    }
  } catch { /* ignore */ }
  styleHeader(wsv)

  await wb.xlsx.writeFile(OUT)
  console.log("Wrote", OUT)
  console.log(`SUMMARY users=${users.length} blankEmails=${blankEmails} dupGroups=${dupGroups} repOk=${repOk}/${users.length} docs=${withDocs} | props=${props.length} airbnbs=${airbnbs.length} land=${land.length} fundis=${fundis.length} providersFresh=${services.length} providersFallback=${fbProviders}`)
}

main().catch((e) => { console.error("RESYNC-REVIEW FAILED:", e); process.exit(1) })
