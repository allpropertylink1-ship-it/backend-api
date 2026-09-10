/**
 * migrate-resync-images.ts — Migrate all property images from old-site URLs
 * to Cloudinary with SEO public_ids. Run locally (needs Cloudinary env).
 */
import "dotenv/config"
import { PrismaClient } from "@prisma/client"
import { v2 as cloudinary } from "cloudinary"
import { absOldUrl } from "./lib/seo"

const prisma = new PrismaClient()

if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
  console.error("Cloudinary env not configured")
  process.exit(1)
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
  api_key: process.env.CLOUDINARY_API_KEY!,
  api_secret: process.env.CLOUDINARY_API_SECRET!,
})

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

      const abs = absOldUrl(url)
      if (!abs) { newImgs.push(url); failed++; continue }

      try {
        console.log(`  [${migrated+1}/${props.length}] Fetching ${abs.slice(0,70)}...`)
        const resp = await fetch(abs, { signal: AbortSignal.timeout(30000) })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const buf = Buffer.from(await resp.arrayBuffer())
        const mime = resp.headers.get("content-type") || "image/jpeg"
        const publicId = `allpropertylink/property-listings/${slugifyPub(p.title)}-${i+1}-${p.slug.slice(0,12)}`
        const result = await cloudinary.uploader.upload(`data:${mime};base64,${buf.toString("base64")}`, {
          folder: "allpropertylink/property-listings",
          public_id: publicId,
          resource_type: "auto",
          overwrite: false,
        })
        newImgs.push(result.secure_url)
        migrated++
        console.log(`    ✓ ${result.secure_url}`)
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
  console.log(`Migrated: ${migrated} | Skipped (already Cloudinary/placeholder): ${skipped} | Failed: ${failed}`)
  await prisma.$disconnect()
}

migrateImages().catch((e) => { console.error("MIGRATION FAILED:", e); process.exit(1) })