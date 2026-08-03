import "dotenv/config"
import { PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"
import * as crypto from "crypto"

const prisma = new PrismaClient()

const OLD_SITE_ORIGIN = "https://allpropertylink.com"
const CONCURRENCY = 8
const TIMEOUT_MS = 40000
const MAX_ATTEMPTS = 3

interface ManifestEntry {
  url: string
  file: string
  status: "ok" | "failed"
  size: number
  error?: string
  attempts: number
}

function normalizeUrl(raw: string): string | null {
  let url = raw.trim()
  if (url.startsWith("/")) url = `${OLD_SITE_ORIGIN}${url}`
  if (!url.startsWith("http")) return null
  const parsed = new URL(url)
  if (!parsed.hostname.endsWith("allpropertylink.com")) return null
  return parsed.href
}

function collectFromObject(value: unknown, out: Set<string>): void {
  if (typeof value === "string") {
    if (value.startsWith("http") || value.startsWith("/uploads/")) {
      const norm = normalizeUrl(value)
      if (norm) out.add(norm)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectFromObject(item, out)
    return
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value as any)) {
      if (key === "url" || key === "frontImage" || key === "backImage" || key === "businessPermit" || key === "passportPhoto" || key === "businessLogo" || key === "images" || key === "photo" || key === "image" || key === "logo") {
        collectFromObject((value as any)[key], out)
      }
    }
  }
}

async function download(url: string, destPath: string, attempts: number): Promise<{ ok: boolean; size: number; error?: string }> {
  let lastError = ""
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!res.ok) { lastError = `HTTP ${res.status}`; continue }
      const buf = Buffer.from(await res.arrayBuffer())
      fs.writeFileSync(destPath, buf)
      return { ok: true, size: buf.length }
    } catch (e: any) {
      lastError = e?.name === "TimeoutError" ? "timeout" : String(e?.message || e)
    }
  }
  return { ok: false, size: 0, error: lastError }
}

async function main() {
  const imagesDir = path.resolve(__dirname, "../../scraped-data/images")
  const manifestPath = path.resolve(__dirname, "../../scraped-data/images-manifest.json")
  fs.mkdirSync(imagesDir, { recursive: true })

  const urls = new Set<string>()
  const sourceCounts: Record<string, number> = {}

  const kycDocs = await (prisma as any).kycDocument.findMany()
  for (const d of kycDocs) collectFromObject({ frontImage: d.frontImage, backImage: d.backImage, businessPermit: d.businessPermit }, urls)
  sourceCounts["kycDocuments"] = urls.size

  const users = await (prisma as any).user.findMany({ select: { passportPhoto: true, businessLogo: true } })
  for (const u of users) collectFromObject({ passportPhoto: u.passportPhoto, businessLogo: u.businessLogo }, urls)
  sourceCounts["users"] = urls.size

  const props = await (prisma as any).property.findMany({ select: { images: true } })
  for (const p of props) collectFromObject({ images: p.images }, urls)
  sourceCounts["properties"] = urls.size

  const services = await (prisma as any).serviceListing.findMany({ select: { images: true } })
  for (const s of services) collectFromObject({ images: s.images }, urls)
  sourceCounts["serviceListings"] = urls.size

  const scrapedDir = path.resolve(__dirname, "../../scraped-data")
  for (const root of [scrapedDir]) {
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "images") continue
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (entry.name.endsWith(".json")) {
          try {
            collectFromObject(JSON.parse(fs.readFileSync(full, "utf8")), urls)
          } catch { /* skip unparseable */ }
        }
      }
    }
    walk(root)
  }

  let manifest: Record<string, ManifestEntry> = {}
  if (fs.existsSync(manifestPath)) {
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) } catch { manifest = {} }
  }

  const todo = [...urls].sort().filter((url) => {
    const entry = manifest[url]
    return !entry || entry.status !== "ok" || !fs.existsSync(path.join(imagesDir, entry.file))
  })
  console.log(`URL source breakdown: ${JSON.stringify(sourceCounts)}`)
  console.log(`Total unique old-site URLs: ${urls.size}; to download now: ${todo.length}`)

  let index = 0
  let ok = 0
  let failed = 0
  const failures: string[] = []

  async function worker(): Promise<void> {
    while (true) {
      const i = index++
      if (i >= todo.length) return
      const url = todo[i]
      const parsed = new URL(url)
      const ext = path.extname(parsed.pathname).toLowerCase() || ".jpg"
      const name = `${crypto.createHash("sha1").update(url).digest("hex")}${ext}`
      const dest = path.join(imagesDir, name)
      const prior = manifest[url]
      const attempts = Math.max(MAX_ATTEMPTS, (prior?.attempts || 0) + 1)
      const result = await download(url, dest, 2)
      manifest[url] = { url, file: name, status: result.ok ? "ok" : "failed", size: result.size, error: result.error, attempts }
      if (result.ok) ok++
      else { failed++; failures.push(url); console.error(`FAILED (${result.error}): ${url}`) }
      if ((ok + failed) % 50 === 0) console.log(`progress: ${ok + failed}/${todo.length} (ok=${ok} failed=${failed})`)
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

  console.log(`\nDone. ok=${ok} failed=${failed} total=${todo.length}`)
  if (failures.length) {
    console.log(`\nFailure list (${failures.length}):`)
    for (const f of failures) console.log(`  ${f}`)
  }
}

main()
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
