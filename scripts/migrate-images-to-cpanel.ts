/**
 * migrate-images-to-cpanel.ts — Migrate all images from old site to local cPanel storage.
 * - No DB wipe — only updates image URL fields.
 * - Matches by slug (properties/services) and documentNumber (KYC).
 * - Downloads from old site (allpropertylink.com) ? saves to /uploads/{type}/
 * - Updates Property.images, ServiceListing.images, KycDocument front/back/permit.
 *
 * Usage:
 *   npx tsx scripts/migrate-images-to-cpanel.ts              # live run
 *   npx tsx scripts/migrate-images-to-cpanel.ts --dry-run    # no DB writes, no file writes
 *   npx tsx scripts/migrate-images-to-cpanel.ts --limit=5    # only first 5 of each type
 */
import "dotenv/config"
import * as fs from "fs"
import * as path from "path"
import { PrismaClient } from "@prisma/client"

const prisma = new PrismaClient()

const DATA_FILE = path.resolve(__dirname, "../prisma/fresh-data/fresh-data.json")
const UPLOADS_DIR = path.resolve(__dirname, "../../uploads")

const DRY_RUN = process.argv.includes("--dry-run")
const LIMIT_ARG = process.argv.find(a => a.startsWith("--limit="))
const LIMIT = LIMIT_ARG ? parseInt(LIMIT_ARG.split("=")[1], 10) : 0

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
  // If already a local /uploads URL, skip
  if (oldUrl.startsWith("/uploads/")) return oldUrl
  if (oldUrl.includes("res.cloudinary.com")) {
    // For Cloudinary URLs we need to find the original old-site URL via fresh-data mapping
    // This function is only called with old-site URLs, so this is a fallback
    return null
  }

  const destDir = path.join(UPLOADS_DIR, type)
  const destPath = path.join(destDir, filename)

  if (DRY_RUN) {
    // In dry-run, just check if old URL is reachable
    try {
      const resp = await fetch(abs, { signal: AbortSignal.timeout(10000), method: "HEAD" })
      if (!resp.ok) {
        console.error(`  HEAD fail ${abs.slice(0, 70)} — HTTP ${resp.status}`)
        return null
      }
      return `/uploads/${type}/${filename}`
    } catch (e: any) {
      console.error(`  HEAD fail ${abs.slice(0, 70)} — ${e.message?.slice(0, 50)}`)
      return null
    }
  }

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

async function migrateProperties(propMap: Map<string, string[]>) {
  console.log("\n[PROPS] Migrating properties...")
  const props = await prisma.property.findMany({ select: { id: true, slug: true, title: true, images: true } })
  console.log(`  Found ${props.length} properties in DB`)
  let updated = 0, skipped = 0, failed = 0
  const toProcess = LIMIT ? props.slice(0, LIMIT) : props

  for (const prop of toProcess) {
    const oldUrls = propMap.get(prop.slug)
    if (!oldUrls || oldUrls.length === 0) {
      skipped++
      continue
    }
    const newUrls: string[] = []
    let idx = 1
    for (const oldUrl of oldUrls) {
      const filename = `${slugifyPub(prop.title)}-${idx++}.jpg`
      const localUrl = await downloadAndSave(oldUrl, "properties", filename)
      if (localUrl) newUrls.push(localUrl)
      else {
        failed++
        // Keep old URL if download failed (will remain broken until retry)
        newUrls.push(oldUrl)
      }
    }
    // Only update if URLs changed
    const currentImgs = prop.images as string[]
    if (JSON.stringify(newUrls) !== JSON.stringify(currentImgs)) {
      if (!DRY_RUN) {
        await prisma.property.update({ where: { id: prop.id }, data: { images: newUrls } })
      }
      updated++
      if (updated % 20 === 0) console.log(`  ${updated} updated...`)
    }
  }
  console.log(`  Props: ${updated} updated, ${skipped} skipped (no mapping), ${failed} dl failed`)
}

async function migrateServices(svcMap: Map<string, string[]>) {
  console.log("\n[SERVICES] Migrating services...")
  const svcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, images: true } })
  // Need slug — fetch via raw since ServiceListing has no slug field, match by title
  // In fresh-data, services are matched by title slug
  const allSvcs = await prisma.serviceListing.findMany({ select: { id: true, title: true, images: true } })
  console.log(`  Found ${allSvcs.length} services in DB`)
  let updated = 0, skipped = 0, failed = 0
  const toProcess = LIMIT ? allSvcs.slice(0, LIMIT) : allSvcs
  for (const svc of toProcess) {
    const slug = slugifyPub(svc.title)
    const oldUrls = svcMap.get(slug)
    // Also try exact title match
    if (!oldUrls || oldUrls.length === 0) {
      skipped++
      continue
    }
    const newUrls: string[] = []
    let idx = 1
    for (const oldUrl of oldUrls) {
      const filename = `${slugifyPub(svc.title)}-${idx++}.jpg`
      const localUrl = await downloadAndSave(oldUrl, "services", filename)
      if (localUrl) newUrls.push(localUrl)
      else { failed++; newUrls.push(oldUrl) }
    }
    const currentImgs = (svc.images as string[] | null) || []
    if (JSON.stringify(newUrls) !== JSON.stringify(currentImgs)) {
      if (!DRY_RUN) {
        await prisma.serviceListing.update({ where: { id: svc.id }, data: { images: newUrls } })
      }
      updated++
    }
  }
  console.log(`  Services: ${updated} updated, ${skipped} skipped, ${failed} dl failed`)
}

async function migrateKyc(kycMap: Map<string, { front: string; back: string | null; permit: string | null }>) {
  console.log("\n[KYC] Migrating KYC documents...")
  const kycs = await prisma.kycDocument.findMany({ select: { id: true, documentNumber: true, frontImage: true, backImage: true, businessPermit: true } })
  console.log(`  Found ${kycs.length} KYC docs in DB`)
  let updated = 0, skipped = 0, failed = 0
  const toProcess = LIMIT ? kycs.slice(0, LIMIT) : kycs
  for (const kyc of toProcess) {
    const src = kycMap.get(kyc.documentNumber)
    if (!src) { skipped++; continue }
    const updates: Record<string, string> = {}
    const tasks: Array<{ key: string; oldUrl: string | null; suffix: string }> = [
      { key: "frontImage", oldUrl: src.front, suffix: "front" },
      { key: "backImage", oldUrl: src.back, suffix: "back" },
      { key: "businessPermit", oldUrl: src.permit, suffix: "permit" },
    ]
    let changed = false
    for (const t of tasks) {
      if (!t.oldUrl) continue
      const filename = `${kyc.documentNumber}-${t.suffix}.jpg`
      const localUrl = await downloadAndSave(t.oldUrl, "kyc", filename)
      if (localUrl) {
        // @ts-ignore
        if (kyc[t.key] !== localUrl) {
          updates[t.key] = localUrl
          changed = true
        }
      } else {
        failed++
      }
    }
    if (changed) {
      if (!DRY_RUN) {
        await prisma.kycDocument.update({ where: { id: kyc.id }, data: updates })
      }
      updated++
      if (updated % 30 === 0) console.log(`  ${updated} KYC updated...`)
    }
  }
  console.log(`  KYC: ${updated} updated, ${skipped} skipped, ${failed} dl failed`)
}

async function main() {
  console.log(`=== MIGRATE IMAGES TO CPANEL === ${DRY_RUN ? "(DRY RUN)" : ""} ${LIMIT ? `(LIMIT ${LIMIT})` : ""}`)
  if (!fs.existsSync(DATA_FILE)) { console.error(`DATA_FILE missing: ${DATA_FILE}`); process.exit(1) }
  const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

  // Build lookup maps
  const propMap = new Map<string, string[]>()
  for (const p of data.properties || []) {
    if (!p.slug || !p.images) continue
    const urls = Array.isArray(p.images) ? p.images : String(p.images).split(/\s+/).filter(Boolean)
    if (urls.length) propMap.set(p.slug, urls)
  }
  console.log(`  Prop map: ${propMap.size} entries, ${[...propMap.values()].reduce((s, a) => s + a.length, 0)} URLs`)

  const svcMap = new Map<string, string[]>()
  for (const s of data.services || []) {
    if (!s.images) continue
    const urls = Array.isArray(s.images) ? s.images as string[] : String(s.images).split(/\s+/).filter(Boolean)
    if (urls.length) {
      // Service has no slug in fresh-data, use slugified title
      const slug = slugifyPub(s.title || "")
      svcMap.set(slug, urls)
      // Also store by raw title for fallback
      if (s.title) svcMap.set(s.title, urls)
    }
  }
  console.log(`  Service map: ${svcMap.size} entries`)

  const kycMap = new Map<string, { front: string; back: string | null; permit: string | null }>()
  for (const k of data.kyc || []) {
    if (!k.documentNumber) continue
    kycMap.set(k.documentNumber, { front: k.frontImage, back: k.backImage || null, permit: k.businessPermit || null })
  }
  console.log(`  KYC map: ${kycMap.size} entries`)

  console.log(`  Uploads dir: ${UPLOADS_DIR}`)
  if (!DRY_RUN) await fs.promises.mkdir(UPLOADS_DIR, { recursive: true })

  await migrateProperties(propMap)
  await migrateServices(svcMap)
  await migrateKyc(kycMap)

  // Also report data counts
  const propCount = await prisma.property.count()
  const svcCount = await prisma.serviceListing.count()
  const kycCount = await prisma.kycDocument.count()
  console.log(`\n=== DONE === ${DRY_RUN ? "(DRY RUN — no changes)" : ""}`)
  console.log(`DB counts: props ${propCount} | svcs ${svcCount} | kyc ${kycCount}`)
  await prisma.$disconnect()
}

main().catch(e => { console.error("MIGRATION FAILED:", e); process.exit(1) })
