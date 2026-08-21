import "dotenv/config"
import * as fs from "fs"
import * as path from "path"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DATA_FILE = path.resolve(__dirname, "../prisma/fresh-data/fresh-data.json")
const BACKUP_DIR = path.resolve(__dirname, "../../backup/images")
const MANIFEST_FILE = path.resolve(__dirname, "../../backup/manifest.json")

const slugifyPub = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "image"

function absOldUrl(url: string): string | null {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  if (url.startsWith("/")) return `https://allpropertylink.com${url}`
  return `https://allpropertylink.com/${url}`
}

async function downloadImage(url: string, destPath: string): Promise<{ success: boolean; size?: number; error?: string }> {
  try {
    const abs = absOldUrl(url)
    if (!abs) return { success: false, error: "Invalid URL" }
    
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30000)
    
    const resp = await fetch(abs, { signal: controller.signal })
    clearTimeout(timeout)
    
    if (!resp.ok) return { success: false, error: `HTTP ${resp.status}` }
    
    const arrayBuffer = await resp.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true })
    await fs.promises.writeFile(destPath, buffer)
    
    return { success: true, size: buffer.length }
  } catch (e: any) {
    return { success: false, error: e.message?.slice(0, 100) || "Unknown error" }
  }
}

async function main() {
  console.log("[BACKUP] Loading fresh-data.json...")
  if (!fs.existsSync(DATA_FILE)) {
    console.error(`[BACKUP] DATA_FILE not found: ${DATA_FILE}`)
    process.exit(1)
  }
  
  const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))
  console.log(`[BACKUP] Properties: ${data.properties?.length || 0}`)
  console.log(`[BACKUP] Services: ${data.services?.length || 0}`)
  console.log(`[BACKUP] KYC docs: ${data.kyc?.length || 0}`)
  
  const manifest: Record<string, { localPath: string; size: number; type: string }> = {}
  let total = 0, ok = 0, failed = 0
  
  // Properties
  console.log("\n[BACKUP] Downloading property images...")
  for (const prop of data.properties || []) {
    if (!prop.images) continue
    const urls = Array.isArray(prop.images) ? prop.images : String(prop.images).split(/\s+/).filter(Boolean)
    for (let i = 0; i < urls.length; i++) {
      total++
      const url = urls[i]
      const filename = `${slugifyPub(prop.title)}-${i + 1}.jpg`
      const destPath = path.join(BACKUP_DIR, "properties", filename)
      
      const result = await downloadImage(url, destPath)
      if (result.success) {
        ok++
        manifest[url] = { localPath: destPath, size: result.size!, type: "property" }
        if (ok % 50 === 0) console.log(`  ${ok}/${total} ok`)
      } else {
        failed++
        console.error(`  FAIL: ${url.slice(0, 80)} — ${result.error}`)
      }
    }
  }
  
  // Services
  console.log("\n[BACKUP] Downloading service images...")
  for (const svc of data.services || []) {
    if (!svc.images) continue
    const urls = Array.isArray(svc.images) ? svc.images as string[] : String(svc.images).split(/\s+/).filter(Boolean)
    for (let i = 0; i < urls.length; i++) {
      total++
      const url = urls[i]
      const filename = `${slugifyPub(svc.title)}-${i + 1}.jpg`
      const destPath = path.join(BACKUP_DIR, "services", filename)
      
      const result = await downloadImage(url, destPath)
      if (result.success) {
        ok++
        manifest[url] = { localPath: destPath, size: result.size!, type: "service" }
      } else {
        failed++
        console.error(`  FAIL: ${url.slice(0, 80)} — ${result.error}`)
      }
    }
  }
  
  // KYC
  console.log("\n[BACKUP] Downloading KYC images...")
  for (const kyc of data.kyc || []) {
    const images = [
      { key: "frontImage", suffix: "front" },
      { key: "backImage", suffix: "back" },
      { key: "businessPermit", suffix: "permit" }
    ] as const
    
    for (const img of images) {
      const url = kyc[img.key]
      if (!url) continue
      total++
      
      const filename = `${kyc.documentNumber}-${img.suffix}.jpg`
      const destPath = path.join(BACKUP_DIR, "kyc", filename)
      
      const result = await downloadImage(url, destPath)
      if (result.success) {
        ok++
        manifest[url] = { localPath: destPath, size: result.size!, type: "kyc" }
      } else {
        failed++
        console.error(`  FAIL: ${url.slice(0, 80)} — ${result.error}`)
      }
    }
  }
  
  // Save manifest
  await fs.promises.mkdir(path.dirname(MANIFEST_FILE), { recursive: true })
  await fs.promises.writeFile(MANIFEST_FILE, JSON.stringify(manifest, null, 2))
  
  const totalSize = Object.values(manifest).reduce((sum, m) => sum + m.size, 0)
  console.log("\n=== BACKUP COMPLETE ===")
  console.log(`Total URLs: ${total}`)
  console.log(`Successful: ${ok}`)
  console.log(`Failed: ${failed}`)
  console.log(`Total size: ${(totalSize / 1024 / 1024).toFixed(1)} MB`)
  console.log(`Manifest: ${MANIFEST_FILE}`)
}

main().catch(e => { console.error("[BACKUP] Fatal:", e); process.exit(1) })