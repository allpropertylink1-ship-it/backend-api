/**
 * migrate-images-server.ts — Server-side image migration for resync properties.
 * Downloads images from old-site URLs to local cPanel uploads directory.
 * Stores RELATIVE paths in DB (e.g., /uploads/properties/filename.jpg).
 * Runs on cPanel server during bootstrap (has DB + filesystem access).
 */
import "dotenv/config"
import { Prisma, PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"
import { absOldUrl } from "./lib/seo"

const prisma = new PrismaClient()

// Local uploads base directory on cPanel server
const UPLOADS_BASE = "/home/uurpnicr/public_html/api.allpropertylink.co.ke/uploads"
const PROPERTIES_UPLOAD_DIR = path.join(UPLOADS_BASE, "properties")

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

const slugifyPub = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image"

function getExtFromMime(mime: string): string {
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg"
  if (mime.includes("png")) return ".png"
  if (mime.includes("webp")) return ".webp"
  if (mime.includes("gif")) return ".gif"
  return ".jpg"
}

async function main() {
  console.log("=== LOCAL IMAGE MIGRATION (cPanel uploads) ===")
  ensureDir(PROPERTIES_UPLOAD_DIR)

  const props = await prisma.property.findMany({ select: { id: true, title: true, slug: true, images: true } })
  console.log(`Properties to check: ${props.length}`)

  let migrated = 0, skipped = 0, failed = 0

  for (const p of props) {
    const imgs: string[] = Array.isArray(p.images) ? p.images : (typeof p.images === "string" ? JSON.parse(p.images) : [])
    if (!imgs.length) { skipped++; continue }

    const newImgs: string[] = []
    for (let i = 0; i < imgs.length; i++) {
      const url = imgs[i]
      if (!url) { newImgs.push(""); continue }
      if (url.startsWith("/uploads/")) { newImgs.push(url); skipped++; continue }
      if (url.includes("via.placeholder.com") || url.includes("placeholder")) { newImgs.push(url); skipped++; continue }

      const abs = absOldUrl(url)
      if (!abs) { newImgs.push(url); failed++; continue }

      try {
        console.log(`  [${p.slug}] Fetching ${abs.slice(0,70)}...`)
        const resp = await fetch(abs, { signal: AbortSignal.timeout(30000) })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const buf = Buffer.from(await resp.arrayBuffer())
        const mime = resp.headers.get("content-type") || "image/jpeg"
        const ext = getExtFromMime(mime)
        const filename = `${slugifyPub(p.title)}-${i+1}-${p.slug.slice(0,12)}${ext}`
        const localPath = path.join(PROPERTIES_UPLOAD_DIR, filename)
        const relativePath = `/uploads/properties/${filename}`

        fs.writeFileSync(localPath, buf)
        newImgs.push(relativePath)
        migrated++
        console.log(`    ✓ ${relativePath}`)
      } catch (e: any) {
        console.error(`    ✗ ${abs.slice(0,60)} — ${e.message}`)
        newImgs.push(url)
        failed++
      }
    }

    if (JSON.stringify(newImgs) !== JSON.stringify(imgs)) {
      await prisma.property.update({ where: { id: p.id }, data: { images: newImgs } })
    }
  }

  console.log(`\n=== MIGRATION COMPLETE ===`)
  console.log(`Migrated: ${migrated} | Skipped: ${skipped} | Failed: ${failed}`)
  await prisma.$disconnect()
}

main().catch((e) => { console.error("MIGRATION FAILED:", e); process.exit(1) })