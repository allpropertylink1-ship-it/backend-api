import { Router, Request, Response } from "express"
import fs from "fs"
import path from "path"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { v2 as cloudinary } from "cloudinary"
import { config } from "../../config"

const router = Router()

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

const OLD_SITE = "allpropertylink.com"

function isOldSiteUrl(url: string | null): url is string {
  return !!url && url.includes(OLD_SITE) && !url.startsWith("https://res.cloudinary.com")
}

let placeholderUrlCache: string | null | undefined
async function getPlaceholder(): Promise<string | null> {
  if (placeholderUrlCache !== undefined) return placeholderUrlCache
  try {
    const pngPath = path.join(process.cwd(), "assets", "kyc-placeholder.png")
    const buffer = fs.readFileSync(pngPath)
    const result = await cloudinary.uploader.upload(`data:image/png;base64,${buffer.toString("base64")}`, {
      folder: "allpropertylink/kyc",
      public_id: "document-unavailable",
      overwrite: true,
    })
    placeholderUrlCache = result.secure_url
  } catch (err) {
    console.error("[MIGRATE-IMAGES] placeholder upload failed:", err instanceof Error ? err.message : err)
    placeholderUrlCache = null
  }
  return placeholderUrlCache
}

async function uploadToCloudinary(url: string, folder: string): Promise<string | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12000)
    const resp = await fetch(url, { signal: controller.signal })
    clearTimeout(timeout)
    if (!resp.ok) return getPlaceholder()

    const buffer = Buffer.from(await resp.arrayBuffer())
    const contentType = resp.headers.get("content-type") || "image/jpeg"
    const b64 = buffer.toString("base64")
    const dataUri = `data:${contentType};base64,${b64}`

    const result = await cloudinary.uploader.upload(dataUri, {
      folder: `allpropertylink/${folder}`,
      resource_type: "auto",
    })
    return result.secure_url
  } catch (err) {
    console.error(`[MIGRATE-IMAGES] Failed: ${url?.slice(0, 80)}`, err instanceof Error ? err.message : err)
    return getPlaceholder()
  }
}

router.post("/", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const stats = { kycFront: 0, kycBack: 0, kycPermit: 0, properties: 0, services: 0, placeholders: 0, failed: 0, skipped: 0 }

    // 1. KYC Documents
    const allKyc = await prisma.kycDocument.findMany({ select: { id: true, frontImage: true, backImage: true, businessPermit: true } })
    for (const doc of allKyc) {
      const updates: Record<string, string | null> = {}
      if (isOldSiteUrl(doc.frontImage)) {
        const newUrl = await uploadToCloudinary(doc.frontImage, "kyc")
        if (newUrl) { updates.frontImage = newUrl; if (newUrl.includes("document-unavailable")) stats.placeholders++; else stats.kycFront++ } else stats.failed++
      }
      if (isOldSiteUrl(doc.backImage)) {
        const newUrl = await uploadToCloudinary(doc.backImage!, "kyc")
        if (newUrl) { updates.backImage = newUrl; if (newUrl.includes("document-unavailable")) stats.placeholders++; else stats.kycBack++ } else stats.failed++
      }
      if (isOldSiteUrl(doc.businessPermit)) {
        const newUrl = await uploadToCloudinary(doc.businessPermit!, "kyc")
        if (newUrl) { updates.businessPermit = newUrl; if (newUrl.includes("document-unavailable")) stats.placeholders++; else stats.kycPermit++ } else stats.failed++
      }
      if (Object.keys(updates).length > 0) {
        await prisma.kycDocument.update({ where: { id: doc.id }, data: updates })
      }
    }

    // 2. Properties
    const allProps = await prisma.property.findMany({ select: { id: true, images: true } })
    for (const prop of allProps) {
      const oldImages: string[] = (prop.images || []) as string[]
      if (!oldImages.some(isOldSiteUrl)) { stats.skipped++; continue }
      const newImages: string[] = []
      let changed = false
      for (const img of oldImages) {
        if (isOldSiteUrl(img)) {
          const newUrl = await uploadToCloudinary(img, "properties")
          if (newUrl) { newImages.push(newUrl); stats.properties++; changed = true }
          else { newImages.push(img); stats.failed++ }
        } else {
          newImages.push(img)
        }
      }
      if (changed) await prisma.property.update({ where: { id: prop.id }, data: { images: newImages } })
    }

    // 3. Service Listings
    const allSvcs = await prisma.serviceListing.findMany({ select: { id: true, images: true } })
    for (const svc of allSvcs) {
      const oldImages: string[] = (svc.images || []) as string[]
      if (!oldImages.some(isOldSiteUrl)) { stats.skipped++; continue }
      const newImages: string[] = []
      let changed = false
      for (const img of oldImages) {
        if (isOldSiteUrl(img)) {
          const newUrl = await uploadToCloudinary(img, "services")
          if (newUrl) { newImages.push(newUrl); stats.services++; changed = true }
          else { newImages.push(img); stats.failed++ }
        } else {
          newImages.push(img)
        }
      }
      if (changed) await prisma.serviceListing.update({ where: { id: svc.id }, data: { images: newImages } })
    }

    res.json({ success: true, stats })
  } catch (error: any) {
    console.error("[MIGRATE-IMAGES] Migration failed:", error)
    res.status(500).json({ error: error.message })
  }
})

export default router
