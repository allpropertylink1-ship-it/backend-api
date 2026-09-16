import { PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"
import * as crypto from "crypto"
import * as dotenv from "dotenv"
dotenv.config()

const prisma = new PrismaClient()

const OLD_SITE = "https://allpropertylink.com"
const UPLOADS_ROOT = path.resolve(__dirname, "../../uploads")

const CONCURRENCY = 5
let processed = 0; let ok = 0; let fail = 0; let skipped = 0

function absUrl(url: string): string {
  if (!url || url.startsWith("/uploads/") || url.includes("placeholder")) return ""
  if (url.startsWith("https://") || url.startsWith("http://")) return url
  if (url.startsWith("//")) return `https:${url}`
  if (url.startsWith("/")) return `${OLD_SITE}${url}`
  return `${OLD_SITE}/${url}`
}

function extFromContentType(ct: string, fallbackUrl: string): string {
  const c = (ct || "").toLowerCase()
  if (c.includes("png")) return ".png"
  if (c.includes("webp")) return ".webp"
  if (c.includes("gif")) return ".gif"
  const m = fallbackUrl.match(/\.(jpe?g|png|webp|gif)(\?|$)/i)
  return m ? `.${m[1].toLowerCase()}` : ".jpg"
}

async function downloadUpload(url: string, folder: string, retries = 2): Promise<string | null> {
  const abs = absUrl(url)
  if (!abs) return null
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(abs, { signal: AbortSignal.timeout(30000) })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const buf = Buffer.from(await resp.arrayBuffer())
      const mime = resp.headers.get("content-type") || "image/jpeg"
      const ext = extFromContentType(mime, abs)
      const destDir = path.join(UPLOADS_ROOT, folder === "property-listings" ? "properties" : folder === "service-listings" ? "services" : folder)
      await fs.promises.mkdir(destDir, { recursive: true })
      const filename = `${crypto.randomUUID()}${ext}`
      await fs.promises.writeFile(path.join(destDir, filename), buf)
      const localFolder = folder === "property-listings" ? "properties" : folder === "service-listings" ? "services" : folder
      return `/uploads/${localFolder}/${filename}`
    } catch (e: any) {
      if (attempt < retries) {
        console.log(`  RETRY ${attempt+1}: ${abs.substring(0, 60)}...`)
        await new Promise(r => setTimeout(r, 2000 * (attempt + 1)))
      } else {
        console.error(`  FAILED: ${abs.substring(0, 60)}... — ${e.message}`)
      }
    }
  }
  return null
}

async function processQueue<T>(items: T[], fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    await Promise.all(items.slice(i, i + CONCURRENCY).map(fn))
  }
}

async function main() {
  console.log("=== All Property Link — Image Migration ===\n")

  // 1. KYC documents
  console.log("[1] KYC documents...")
  const kycs = await prisma.kycDocument.findMany({
    where: { frontImage: { not: { startsWith: "/uploads/" } } },
  })
  console.log(`  Found ${kycs.length} KYC records with old images\n`)
  await processQueue(kycs, async (kyc) => {
    const newFront = await downloadUpload(kyc.frontImage, "kyc")
    if (newFront) {
      await prisma.kycDocument.update({ where: { id: kyc.id }, data: { frontImage: newFront } })
      ok++
    } else if (absUrl(kyc.frontImage)) { fail++ } else { skipped++ }
    processed++

    if (kyc.backImage) {
      const newBack = await downloadUpload(kyc.backImage, "kyc")
      if (newBack) {
        await prisma.kycDocument.update({ where: { id: kyc.id }, data: { backImage: newBack } })
        ok++
      } else if (absUrl(kyc.backImage)) { fail++ } else { skipped++ }
      processed++
    }
    if (processed % 20 === 0) console.log(`  Progress: ${processed} processed, ${ok} ok, ${fail} failed, ${skipped} skipped`)
  })
  console.log(`  KYC done: ${ok} uploaded, ${fail} failed, ${skipped} skipped\n`)

  // 2. Property images
  console.log("[2] Property images...")
  const props = await prisma.property.findMany()
  let propProcessed = 0
  await processQueue(props, async (prop) => {
    const imgs: string[] = typeof prop.images === "string" ? JSON.parse(prop.images) : prop.images as any
    let changed = false
    const newImgs = await Promise.all(imgs.map(async (img) => {
      if (img.startsWith("/uploads/")) return img
      const newUrl = await downloadUpload(img, "property-listings")
      if (newUrl) { ok++; changed = true; return newUrl }
      if (absUrl(img)) { fail++; changed = true } else { skipped++ }
      return img
    }))
    if (changed) await prisma.property.update({ where: { id: prop.id }, data: { images: newImgs } })
    propProcessed++; processed++
    if (processed % 20 === 0) console.log(`  Progress: ${processed} processed, ${ok} ok, ${fail} failed, ${skipped} skipped`)
  })
  console.log(`  Properties done: ${propProcessed} processed\n`)

  // 3. Service images
  console.log("[3] Service images...")
  const svcs = await prisma.serviceListing.findMany()
  let svcProcessed = 0
  await processQueue(svcs, async (svc) => {
    if (!svc.images) return
    const imgs: string[] = typeof svc.images === "string" ? JSON.parse(svc.images) : svc.images as any
    let changed = false
    const newImgs = await Promise.all(imgs.map(async (img) => {
      if (img.startsWith("/uploads/") || img.includes("placeholder")) return img
      const newUrl = await downloadUpload(img, "service-listings")
      if (newUrl) { ok++; changed = true; return newUrl }
      if (absUrl(img)) { fail++; changed = true } else { skipped++ }
      return img
    }))
    if (changed) await prisma.serviceListing.update({ where: { id: svc.id }, data: { images: newImgs } })
    svcProcessed++; processed++
    if (processed % 20 === 0) console.log(`  Progress: ${processed} processed, ${ok} ok, ${fail} failed, ${skipped} skipped`)
  })
  console.log(`  Services done: ${svcProcessed} processed\n`)

  console.log("=== Image Migration Complete ===")
  console.log(`  Total operations: ${processed}`)
  console.log(`  Uploaded: ${ok}`)
  console.log(`  Failed:   ${fail}`)
  console.log(`  Skipped:  ${skipped}`)
}

main()
  .catch((e) => { console.error("Migration failed:", e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
