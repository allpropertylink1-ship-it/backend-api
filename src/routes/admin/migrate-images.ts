import { Router, Request, Response } from "express"
import fs from "fs"
import path from "path"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

const OLD_SITE = "allpropertylink.com"
const LOCAL_PLACEHOLDER = "/uploads/misc/no-photo.jpg"

function isRemoteUrl(url: string | null): url is string {
  if (!url) return false
  if (url.startsWith("/uploads/")) return false
  return url.includes(OLD_SITE) || url.includes("res.cloudinary.com") || /^https?:\/\//i.test(url)
}

function extFromContentType(ct: string, fallbackUrl: string): string {
  const c = (ct || "").toLowerCase()
  if (c.includes("png")) return ".png"
  if (c.includes("webp")) return ".webp"
  if (c.includes("gif")) return ".gif"
  if (c.includes("pdf")) return ".pdf"
  const m = fallbackUrl.match(/\.(jpe?g|png|webp|gif|pdf)(\?|$)/i)
  return m ? `.${m[1].toLowerCase()}` : ".jpg"
}

async function downloadToLocal(url: string, folder: string): Promise<string | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30000)
    const resp = await fetch(url, { signal: controller.signal })
    clearTimeout(timeout)
    if (!resp.ok) return LOCAL_PLACEHOLDER

    const buffer = Buffer.from(await resp.arrayBuffer())
    const contentType = resp.headers.get("content-type") || "image/jpeg"
    const ext = extFromContentType(contentType, url)

    const destDir = path.resolve(process.cwd(), "uploads", folder)
    await fs.promises.mkdir(destDir, { recursive: true })
    const filename = `${crypto.randomUUID()}${ext}`
    await fs.promises.writeFile(path.join(destDir, filename), buffer)
    return `/uploads/${folder}/${filename}`
  } catch (err) {
    console.error(`[MIGRATE-IMAGES] Failed: ${url?.slice(0, 80)}`, err instanceof Error ? err.message : err)
    return LOCAL_PLACEHOLDER
  }
}

router.post("/", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const stats = { kycFront: 0, kycBack: 0, kycPermit: 0, properties: 0, services: 0, users: 0, placeholders: 0, failed: 0, skipped: 0 }

    // 1. KYC Documents
    const allKyc = await prisma.kycDocument.findMany({ select: { id: true, frontImage: true, backImage: true, businessPermit: true } })
    for (const doc of allKyc) {
      const updates: Record<string, string | null> = {}
      if (isRemoteUrl(doc.frontImage)) {
        const newUrl = await downloadToLocal(doc.frontImage, "kyc")
        if (newUrl) { updates.frontImage = newUrl; if (newUrl.includes("document-unavailable")) stats.placeholders++; else stats.kycFront++ } else stats.failed++
      }
      if (isRemoteUrl(doc.backImage)) {
        const newUrl = await downloadToLocal(doc.backImage!, "kyc")
        if (newUrl) { updates.backImage = newUrl; if (newUrl.includes("document-unavailable")) stats.placeholders++; else stats.kycBack++ } else stats.failed++
      }
      if (isRemoteUrl(doc.businessPermit)) {
        const newUrl = await downloadToLocal(doc.businessPermit!, "kyc")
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
      if (!oldImages.some(isRemoteUrl)) { stats.skipped++; continue }
      const newImages: string[] = []
      let changed = false
      for (const img of oldImages) {
        if (isRemoteUrl(img)) {
          const newUrl = await downloadToLocal(img, "properties")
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
      if (!oldImages.some(isRemoteUrl)) { stats.skipped++; continue }
      const newImages: string[] = []
      let changed = false
      for (const img of oldImages) {
        if (isRemoteUrl(img)) {
          const newUrl = await downloadToLocal(img, "services")
          if (newUrl) { newImages.push(newUrl); stats.services++; changed = true }
          else { newImages.push(img); stats.failed++ }
        } else {
          newImages.push(img)
        }
      }
      if (changed) await prisma.serviceListing.update({ where: { id: svc.id }, data: { images: newImages } })
    }

    // 4. User profile images (avatar, passportPhoto, businessLogo, businessProfilePhoto)
    const allUsers = await prisma.user.findMany({ select: { id: true, avatar: true, passportPhoto: true, businessLogo: true, businessProfilePhoto: true } })
    for (const u of allUsers) {
      const updates: Record<string, string> = {}
      for (const field of ["avatar", "passportPhoto", "businessLogo", "businessProfilePhoto"] as const) {
        const val = u[field]
        if (isRemoteUrl(val)) {
          const newUrl = await downloadToLocal(val!, "avatars")
          if (newUrl) {
            updates[field] = newUrl
            stats.users++
          } else {
            stats.failed++
          }
        }
      }
      if (Object.keys(updates).length > 0) {
        await prisma.user.update({ where: { id: u.id }, data: updates })
      } else {
        stats.skipped++
      }
    }

    res.json({ success: true, stats })
  } catch (error: any) {
    console.error("[MIGRATE-IMAGES] Migration failed:", error)
    res.status(500).json({ error: error.message })
  }
})

export default router
