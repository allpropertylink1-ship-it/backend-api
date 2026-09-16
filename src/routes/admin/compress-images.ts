import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"
let sharp: any = null
try { sharp = require("sharp") } catch {}
import { requireAdmin } from "../../middleware/admin"

const router = Router()

function getUploadsDir(): string {
  // __dirname after build = dist/routes/admin, so ../../../uploads = project root /uploads (same as upload.ts)
  return path.resolve(__dirname, "../../uploads")
}
const UPLOADS_DIR = getUploadsDir()

let job: { running: boolean; startedAt?: string; finishedAt?: string; stats?: any; error?: string; log: string[]; sharpAvailable?: boolean } = { running: false, log: [] }
function log(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}`
  console.log(line)
  job.log.push(line)
  if (job.log.length > 500) job.log.shift()
}

async function compressFile(filePath: string): Promise<{ original: number; compressed: number; saved: number } | null> {
  try {
    const stat = fs.statSync(filePath)
    if (stat.size < 80 * 1024) return null // Skip small files (<80KB)

    const buffer = await fs.promises.readFile(filePath)
    if (!sharp) throw new Error("sharp not available")
    const metadata = await sharp(buffer).metadata()
    if (!metadata.width || !metadata.height) return null

    // Only compress if large or wide
    if ((metadata.width <= 1200 && stat.size < 150 * 1024)) return null

    let pipeline = sharp(buffer).resize({ width: 1200, withoutEnlargement: true })
    let output: Buffer
    const ext = path.extname(filePath).toLowerCase()

    if (ext === ".png" && metadata.hasAlpha) {
      output = await pipeline.webp({ quality: 80 }).toBuffer()
    } else if (ext === ".png") {
      output = await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer()
    } else if (ext === ".webp") {
      output = await pipeline.webp({ quality: 80 }).toBuffer()
    } else {
      output = await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer()
    }

    // Only overwrite if actually smaller (at least 10% saving)
    if (output.length >= stat.size * 0.9) return null

    await fs.promises.writeFile(filePath, output)
    return { original: stat.size, compressed: output.length, saved: stat.size - output.length }
  } catch (e: any) {
    log(`  fail ${path.basename(filePath)}: ${e.message?.slice(0, 60)}`)
    return null
  }
}

async function runCompress() {
  job = { running: true, startedAt: new Date().toISOString(), log: [], sharpAvailable: !!sharp }
  if (!sharp) {
    job.error = "sharp not available on server — install sharp linux binary"
    log("SKIP: sharp not available, cannot compress")
    job.finishedAt = new Date().toISOString()
    job.running = false
    return
  }
  try {
    const stats = { scanned: 0, compressed: 0, skipped: 0, savedBytes: 0, originalBytes: 0 }

    for (const type of ["properties", "services", "kyc", "avatars", "business", "misc"] as const) {
      const dir = path.join(UPLOADS_DIR, type)
      if (!fs.existsSync(dir)) { log(`Skip ${type}: no dir`); continue }
      const files = fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f))
      log(`Scanning ${type}: ${files.length} files`)

      for (const file of files) {
        stats.scanned++
        const filePath = path.join(dir, file)
        const result = await compressFile(filePath)
        if (result) {
          stats.compressed++
          stats.savedBytes += result.saved
          stats.originalBytes += result.original
          if (stats.compressed % 50 === 0) log(`  ${type}: ${stats.compressed} compressed, saved ${(stats.savedBytes/1024/1024).toFixed(1)} MB`)
        } else {
          stats.skipped++
        }
        // Yield to event loop every 10 files
        if (stats.scanned % 10 === 0) await new Promise(r => setImmediate(r))
      }
    }

    job.stats = stats
    job.finishedAt = new Date().toISOString()
    log(`=== COMPLETE: ${stats.compressed} compressed, ${stats.skipped} skipped, saved ${(stats.savedBytes/1024/1024).toFixed(1)} MB (from ${(stats.originalBytes/1024/1024).toFixed(1)} MB)`)
  } catch (e: any) {
    job.error = e.message || String(e)
    log(`FAILED: ${job.error}`)
  } finally {
    job.running = false
  }
}

router.post("/", requireAdmin, async (_req: Request, res: Response) => {
  if (job.running) {
    res.status(409).json({ error: "Already running", status: job })
    return
  }
  setImmediate(() => runCompress())
  res.json({ started: true, message: "Compression started in background" })
})

router.get("/status", requireAdmin, async (_req: Request, res: Response) => {
  res.json({ ...job, sharpAvailable: !!sharp })
})

export default router
