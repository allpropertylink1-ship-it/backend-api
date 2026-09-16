/**
 * migrate-resync-images.ts — Migrate all property images from remote URLs
 * to cPanel local storage (/uploads/properties/). Historic one-shot script.
 */
import "dotenv/config"
import { PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"
import * as crypto from "crypto"
import { absOldUrl } from "./lib/seo"

const prisma = new PrismaClient()

const UPLOADS_DIR = path.resolve(__dirname, "../../uploads/properties")

const slugifyPub = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image"

async function migrateImages() {
  console.log("Fetching properties...")
  const props = await prisma.property.findMany({ select: { id: true, title: true, slug: true, images: true } })
  console.log(`Total properties: ${props.length}`)

  let migrated = 0, skipped = 0, failed = 0

  for (const p of props) {
    const imgs: string[] = Array.isArray(p.images) ? p.images : (typeof p.images === "string" ? JSON.parse(p.images) : [])
    if (!imgs.length) { skipped++; continue }

    const newImgs: string[] = []
    for (let i = 0; i < imgs.length; i++) {
      const url = imgs[i]
      if (!url) { newImgs.push(""); continue }
      if (/res\.cloudinary\.com/.test(url)) { newImgs.push(url); skipped++; continue }
      if (url.includes("via.placeholder.com") || url.includes("placeholder")) { newImgs.push(url); skipped++; continue }

      if (url.startsWith("/uploads/")) { newImgs.push(url); skipped++; continue }
      const abs = absOldUrl(url) || url
      if (!abs) { newImgs.push(url); failed++; continue }

      try {
        console.log(`  [${migrated+1}/${props.length}] Fetching ${abs.slice(0,70)}...`)
        const resp = await fetch(abs, { signal: AbortSignal.timeout(30000) })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const buf = Buffer.from(await resp.arrayBuffer())
        await fs.promises.mkdir(UPLOADS_DIR, { recursive: true })
        const filename = `${slugifyPub(p.title)}-${i + 1}-${crypto.randomUUID().slice(0, 8)}.jpg`
        await fs.promises.writeFile(path.join(UPLOADS_DIR, filename), buf)
        const localUrl = `/uploads/properties/${filename}`
        newImgs.push(localUrl)
        migrated++
        console.log(`    ✓ ${localUrl}`)
      } catch (e: any) {
        console.error(`    ✗ Failed: ${e.message}`)
        newImgs.push(url)
        failed++
      }
    }

    if (JSON.stringify(newImgs) !== JSON.stringify(imgs)) {
      await prisma.property.update({ where: { id: p.id }, data: { images: newImgs } })
    }
  }

  console.log(`\n=== MIGRATION COMPLETE ===`)
  console.log(`Migrated: ${migrated} | Skipped (already local/placeholder): ${skipped} | Failed: ${failed}`)
  await prisma.$disconnect()
}

migrateImages().catch((e) => { console.error("MIGRATION FAILED:", e); process.exit(1) })