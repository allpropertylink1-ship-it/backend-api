import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import * as fs from "fs"
import * as path from "path"
import * as crypto from "crypto"

const router = Router()
const OLD = "https://allpropertylink.com"
const FETCH_TIMEOUT = 20000

function absUrl(u: string): string {
  if (!u) return u
  if (u.startsWith("http")) return u
  if (u.startsWith("//")) return "https:" + u
  return OLD + (u.startsWith("/") ? u : "/" + u)
}
async function getWithTimeout(url: string): Promise<string> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), FETCH_TIMEOUT)
  try {
    const r = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" } })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.text()
  } finally { clearTimeout(t) }
}
function getUploadsDir(): string { return path.resolve(process.cwd(), "uploads") }
async function downloadToLocal(url: string, folder: string): Promise<string | null> {
  try {
    if (!url || url.startsWith("/uploads/")) return url
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 15000)
    const r = await fetch(url, { signal: controller.signal })
    clearTimeout(t)
    if (!r.ok) return null
    const buf = Buffer.from(await r.arrayBuffer())
    const ct = r.headers.get("content-type") || "image/jpeg"
    const ext = ct.includes("png") ? ".png" : ct.includes("webp") ? ".webp" : ".jpg"
    const dir = path.join(getUploadsDir(), folder)
    await fs.promises.mkdir(dir, { recursive: true })
    const name = `${crypto.randomUUID()}${ext}`
    await fs.promises.writeFile(path.join(dir, name), buf)
    return `/uploads/${folder}/${name}`
  } catch { return null }
}

// POST /api/admin/fix-historic-covers  { dryRun?: boolean, limit?: number }
router.post("/", requireAdmin, async (req: Request, res: Response) => {
  const dryRun = (req.body as any)?.dryRun === true
  const limit = Math.min(1000, Math.max(1, parseInt((req.body as any)?.limit) || 1000))
  const report: any = { scanned: 0, fixed: 0, skipped: 0, failed: 0, samples: [] as any[], errors: [] as string[] }
  try {
    const rows = await prisma.property.findMany({
      where: { slug: { startsWith: "migrated-" }, deletedAt: null },
      select: { id: true, slug: true, images: true, coverImage: true },
      take: limit,
      orderBy: { createdAt: "asc" },
    })
    report.scanned = rows.length
    for (const row of rows) {
      const m = row.slug.match(/^migrated-(?:prop|airbnb|land)-(\d+)-/)
      if (!m) { report.skipped++; continue }
      const oldId = parseInt(m[1], 10)
      const kind = row.slug.startsWith("migrated-prop-") ? "property" : row.slug.startsWith("migrated-airbnb-") ? "stay" : "land"
      let detailUrl = ""
      if (kind === "property") detailUrl = `${OLD}/property.php?id=${oldId}`
      else if (kind === "stay") detailUrl = `${OLD}/stay.php?id=${oldId}`
      else detailUrl = `${OLD}/land_single.php?id=${oldId}`
      try {
        const html = await getWithTimeout(detailUrl)
        let hero: string | null = null
        if (kind === "property") {
          const hm = html.match(/<div class="border rounded-xl overflow-hidden mb-6">\s*<img src="([^"]+)"/)
          if (hm) hero = absUrl(hm[1])
        } else if (kind === "stay") {
          const hm = html.match(/<img src="([^"]+)"[^>]*class="w-full max-h-\[420px\] object-cover"/)
          if (hm) hero = absUrl(hm[1])
        } else {
          const hm = html.match(/class="apl-hero[^"]*"[^>]*>\s*<img[^>]+src="([^"]+)"/)
          if (hm) hero = absUrl(hm[1])
        }
        if (!hero) { report.skipped++; continue }
        // download hero to local
        let localHero = hero
        if (!dryRun) {
          const dl = await downloadToLocal(hero, "properties")
          if (dl) localHero = dl
          else { report.failed++; report.errors.push(`${row.slug} download fail`); continue }
        }
        const imgs = Array.isArray(row.images) ? (row.images as string[]) : []
        // already correct? check if coverImage equals localHero or hero (original URL may be remote, local is /uploads)
        // For dryRun we compare hero remote vs current cover's remote? Simpler: if current cover already is hero remote (unlikely) skip.
        // We fix if current cover != hero and not already localHero
        const currentCover = row.coverImage || ""
        // If current cover already matches hero filename suffix, skip (avoid re-download churn)
        const heroBase = path.basename(hero)
        if (currentCover.includes(heroBase)) { report.skipped++; continue }
        if (report.samples.length < 5) report.samples.push({ slug: row.slug, oldCover: currentCover.slice(0, 60), newHero: localHero.slice(0, 60), detailUrl })
        if (dryRun) { report.fixed++; continue }
        // Build new images: [localHero, ...imgs.filter != localHero and != currentCover? Keep gallery but dedup hero]
        const newImages = [localHero, ...imgs.filter(u => u !== localHero)]
        // dedup
        const dedup = Array.from(new Set(newImages))
        await prisma.property.update({ where: { id: row.id }, data: { coverImage: localHero, images: dedup as any } })
        report.fixed++
      } catch (e) {
        report.failed++
        report.errors.push(`${row.slug}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    res.json({ ok: true, dryRun, report })
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e), report })
  }
})

export default router
