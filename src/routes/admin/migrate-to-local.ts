import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

const DATA_FILE = path.resolve(process.cwd(), "prisma/fresh-data/fresh-data.json")
const UPLOADS_DIR = path.resolve(process.cwd(), "uploads")

const slugifyPub = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image"

function absOldUrl(url: string): string | null {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  if (url.startsWith("/")) return `https://allpropertylink.com${url}`
  return `https://allpropertylink.com/${url}`
}

async function downloadAndSave(oldUrl: string, type: string, filename: string): Promise<string | null> {
  const abs = absOldUrl(oldUrl)
  if (!abs) return null
  if (oldUrl.startsWith("/uploads/")) return oldUrl
  const destDir = path.join(UPLOADS_DIR, type)
  const destPath = path.join(destDir, filename)
  // If file already exists on disk, reuse it (resumable)
  if (fs.existsSync(destPath)) return `/uploads/${type}/${filename}`
  try {
    const resp = await fetch(abs, { signal: AbortSignal.timeout(30000) })
    if (!resp.ok) {
      console.error(`  dl fail ${abs.slice(0, 70)} — HTTP ${resp.status}`)
      return null
    }
    const buf = Buffer.from(await resp.arrayBuffer())
    await fs.promises.mkdir(destDir, { recursive: true })
    await fs.promises.writeFile(destPath, buf)
    return `/uploads/${type}/${filename}`
  } catch (e: any) {
    console.error(`  dl fail ${abs.slice(0, 70)} — ${e.message?.slice(0, 60)}`)
    return null
  }
}

// Background job state
let jobStatus: { running: boolean; startedAt?: string; finishedAt?: string; stats?: any; error?: string; log: string[] } = { running: false, log: [] }
function log(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}`
  console.log(line)
  jobStatus.log.push(line)
  if (jobStatus.log.length > 500) jobStatus.log.shift()
}

async function runMigration(limit?: number) {
  jobStatus = { running: true, startedAt: new Date().toISOString(), log: [] }
  try {
    if (!fs.existsSync(DATA_FILE)) throw new Error(`DATA_FILE missing: ${DATA_FILE}`)
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

    const propMap = new Map<string, string[]>()
    for (const p of data.properties || []) {
      if (!p.slug || !p.images) continue
      const urls = Array.isArray(p.images) ? p.images : String(p.images).split(/\s+/).filter(Boolean)
      if (urls.length) propMap.set(p.slug, urls)
    }
    const svcMap = new Map<string, string[]>()
    for (const s of data.services || []) {
      if (!s.images) continue
      const urls = Array.isArray(s.images) ? (s.images as string[]) : String(s.images).split(/\s+/).filter(Boolean)
      if (urls.length) {
        const slug = slugifyPub(s.title || "")
        svcMap.set(slug, urls)
        if (s.title) svcMap.set(s.title, urls)
      }
    }
    const kycMap = new Map<string, { front: string; back: string | null; permit: string | null }>()
    for (const k of data.kyc || []) {
      if (!k.documentNumber) continue
      kycMap.set(k.documentNumber, { front: k.frontImage, back: k.backImage || null, permit: k.businessPermit || null })
    }

    log(`Maps: props ${propMap.size}, services ${svcMap.size}, kyc ${kycMap.size}`)
    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true })

    const stats = { propsUpdated: 0, propsSkipped: 0, propsFailed: 0, svcsUpdated: 0, svcsSkipped: 0, svcsFailed: 0, kycUpdated: 0, kycSkipped: 0, kycFailed: 0 }

    // Properties
    log("Migrating properties...")
    const props = await prisma.property.findMany({ select: { id: true, slug: true, title: true, images: true } })
    const propsToProcess = limit ? props.slice(0, limit) : props
    for (const prop of propsToProcess) {
      // Skip already-migrated (already has local URL)
      const currentImgsCheck = prop.images as string[]
      if (currentImgsCheck.some(u => u.startsWith("/uploads/"))) { stats.propsSkipped++; continue }
      const oldUrls = propMap.get(prop.slug)
      if (!oldUrls || oldUrls.length === 0) { stats.propsSkipped++; continue }
      const newUrls: string[] = []
      let idx = 1
      for (const oldUrl of oldUrls) {
        const filename = `${slugifyPub(prop.title)}-${idx++}.jpg`
        const localUrl = await downloadAndSave(oldUrl, "properties", filename)
        if (localUrl) newUrls.push(localUrl)
        else { stats.propsFailed++; newUrls.push(oldUrl) }
      }
      const currentImgs = prop.images as string[]
      if (JSON.stringify(newUrls) !== JSON.stringify(currentImgs)) {
        await prisma.property.update({ where: { id: prop.id }, data: { images: newUrls } })
        stats.propsUpdated++
        if (stats.propsUpdated % 20 === 0) log(`  props ${stats.propsUpdated} updated...`)
      }
    }
    log(`Props done: ${stats.propsUpdated} updated, ${stats.propsSkipped} skipped, ${stats.propsFailed} failed`)

    // Services
    log("Migrating services...")
    const svcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, images: true } })
    const svcsToProcess = limit ? svcs.slice(0, limit) : svcs
    for (const svc of svcsToProcess) {
      const currentImgsCheck = (svc.images as string[] | null) || []
      if (currentImgsCheck.some(u => u.startsWith("/uploads/"))) { stats.svcsSkipped++; continue }
      const slug = slugifyPub(svc.title)
      const oldUrls = svcMap.get(slug) || svcMap.get(svc.title)
      if (!oldUrls || oldUrls.length === 0) { stats.svcsSkipped++; continue }
      const newUrls: string[] = []
      let idx = 1
      for (const oldUrl of oldUrls) {
        const filename = `${slugifyPub(svc.title)}-${idx++}.jpg`
        const localUrl = await downloadAndSave(oldUrl, "services", filename)
        if (localUrl) newUrls.push(localUrl)
        else { stats.svcsFailed++; newUrls.push(oldUrl) }
      }
      const currentImgs = (svc.images as string[] | null) || []
      if (JSON.stringify(newUrls) !== JSON.stringify(currentImgs)) {
        await prisma.serviceListing.update({ where: { id: svc.id }, data: { images: newUrls } })
        stats.svcsUpdated++
      }
    }
    log(`Services done: ${stats.svcsUpdated} updated, ${stats.svcsSkipped} skipped, ${stats.svcsFailed} failed`)

    // KYC
    log("Migrating KYC...")
    const kycs = await prisma.kycDocument.findMany({ select: { id: true, documentNumber: true, frontImage: true, backImage: true, businessPermit: true } })
    const kycsToProcess = limit ? kycs.slice(0, limit) : kycs
    for (const kyc of kycsToProcess) {
      // Skip if already migrated
      if (kyc.frontImage?.startsWith("/uploads/") && (kyc.backImage?.startsWith("/uploads/") || !kyc.backImage) && (kyc.businessPermit?.startsWith("/uploads/") || !kyc.businessPermit)) { stats.kycSkipped++; continue }
      const src = kycMap.get(kyc.documentNumber)
      if (!src) { stats.kycSkipped++; continue }
      const updates: Record<string, string> = {}
      let changed = false
      const tasks: Array<{ key: string; oldUrl: string | null; suffix: string }> = [
        { key: "frontImage", oldUrl: src.front, suffix: "front" },
        { key: "backImage", oldUrl: src.back, suffix: "back" },
        { key: "businessPermit", oldUrl: src.permit, suffix: "permit" },
      ]
      for (const t of tasks) {
        if (!t.oldUrl) continue
        const filename = `${kyc.documentNumber}-${t.suffix}.jpg`
        const localUrl = await downloadAndSave(t.oldUrl, "kyc", filename)
        if (localUrl) {
          // @ts-ignore
          if (kyc[t.key] !== localUrl) { updates[t.key] = localUrl; changed = true }
        } else stats.kycFailed++
      }
      if (changed) {
        await prisma.kycDocument.update({ where: { id: kyc.id }, data: updates })
        stats.kycUpdated++
        if (stats.kycUpdated % 30 === 0) log(`  kyc ${stats.kycUpdated} updated...`)
      }
    }
    log(`KYC done: ${stats.kycUpdated} updated, ${stats.kycSkipped} skipped, ${stats.kycFailed} failed`)

    jobStatus.stats = stats
    jobStatus.finishedAt = new Date().toISOString()
    log(`=== MIGRATION COMPLETE === ${JSON.stringify(stats)}`)
  } catch (e: any) {
    jobStatus.error = e.message || String(e)
    log(`FAILED: ${jobStatus.error}`)
  } finally {
    jobStatus.running = false
  }
}

router.post("/", requireAdmin, async (req: Request, res: Response) => {
  const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : undefined
  if (jobStatus.running) {
    res.status(409).json({ error: "Migration already running", status: jobStatus })
    return
  }
  // Start in background
  setImmediate(() => runMigration(limit))
  res.json({ started: true, message: "Migration started in background", limit: limit || "all" })
})

router.get("/status", requireAdmin, async (_req: Request, res: Response) => {
  res.json(jobStatus)
})

export default router
