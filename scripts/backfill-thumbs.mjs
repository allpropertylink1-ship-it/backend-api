#!/usr/bin/env node
// backfill-thumbs.mjs — generates -thumb variants for existing /uploads images.
// Usage: node scripts/backfill-thumbs.mjs [--dry-run]
// Requires sharp installed and/uploads on disk (run on cPanel via node, or locally if you have the files).

import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const uploadsDir = path.resolve(__dirname, "../uploads")
let sharp = null
try { sharp = (await import("sharp")).default } catch { console.error("sharp not available — npm install sharp"); process.exit(1) }

const DRY = process.argv.includes("--dry-run")
const types = ["properties", "services"]
let created = 0, skipped = 0, failed = 0

for (const type of types) {
  const dir = path.join(uploadsDir, type)
  if (!fs.existsSync(dir)) { console.log(`Skip ${type}: no dir`); continue }
  const files = fs.readdirSync(dir).filter(f => !f.includes("-thumb.") && /\.(jpg|jpeg|png|webp)$/i.test(f))
  console.log(`${type}: ${files.length} candidates`)
  for (const file of files) {
    const src = path.join(dir, file)
    const dot = file.lastIndexOf(".")
    const base = dot > 0 ? file.slice(0, dot) : file
    const ext = dot > 0 ? file.slice(dot).toLowerCase() : ".jpg"
    const isWebp = ext === ".webp"
    const thumbExt = isWebp ? ".webp" : ".jpg"
    const thumbName = `${base}-thumb${thumbExt}`
    const dest = path.join(dir, thumbName)
    if (fs.existsSync(dest)) { skipped++; continue }
    if (DRY) { console.log(`  would create ${thumbName}`); created++; continue }
    try {
      const buf = fs.readFileSync(src)
      const pipeline = sharp(buf).resize({ width: 400, withoutEnlargement: true })
      const out = isWebp ? await pipeline.webp({ quality: 75 }).toBuffer() : await pipeline.jpeg({ quality: 75, mozjpeg: true }).toBuffer()
      fs.writeFileSync(dest, out)
      created++
    } catch (e) {
      console.error(`  failed ${file}: ${e.message}`)
      failed++
    }
  }
}

console.log(`Done: created ${created}, skipped ${skipped}, failed ${failed}${DRY ? " (dry-run)" : ""}`)
