import { Router, Request, Response } from "express"
import multer from "multer"
import crypto from "crypto"
import { v2 as cloudinary } from "cloudinary"
import { config } from "../config"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { prisma } from "../lib/prisma"

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })
const router = Router()

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

function parseCloudinaryUrl(url: string): { publicId: string; version: string } | null {
  try {
    const u = new URL(url)
    const segs = u.pathname.split("/")
    const uploadIdx = segs.indexOf("upload")
    if (uploadIdx === -1 || uploadIdx >= segs.length - 2) return null
    const version = segs[uploadIdx + 1].replace(/^v/, "")
    const publicId = segs.slice(uploadIdx + 2).join("/").replace(/\.\w+$/, "")
    return { publicId, version }
  } catch { return null }
}

async function tryFetchUrl(url: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    const resp = await fetch(url, { signal: controller.signal })
    clearTimeout(timeout)
    if (!resp.ok) return null
    const buffer = Buffer.from(await resp.arrayBuffer())
    const contentType = resp.headers.get("content-type") || "application/octet-stream"
    return { buffer, contentType }
  } catch { return null }
}

router.get("/proxy", authenticate, async (req: Request, res: Response) => {
  try {
    const fileUrl = req.query.url as string
    if (!fileUrl) {
      res.status(400).json({ error: "url query parameter required" })
      return
    }
    if (!fileUrl.startsWith("https://res.cloudinary.com/")) {
      res.status(403).json({ error: "Only Cloudinary URLs are allowed" })
      return
    }

    // Try strategies in order:
    // 1. URL as-is (works for raw/upload with .pdf extension)
    let result = await tryFetchUrl(fileUrl)

    // 2. Strip .pdf from image/upload URLs (fixes broken-period uploads)
    if (!result && fileUrl.includes("/image/upload/") && fileUrl.endsWith(".pdf")) {
      result = await tryFetchUrl(fileUrl.slice(0, -4))
    }

    // 3. Use Cloudinary SDK with correct version + both resource types
    if (!result && config.cloudinary.cloudName) {
      const parsed = parseCloudinaryUrl(fileUrl)
      if (parsed) {
        for (const resourceType of ["image", "raw"] as const) {
          const sdkUrl = cloudinary.url(parsed.publicId, {
            resource_type: resourceType,
            type: "upload",
            version: parsed.version,
            secure: true,
          })
          result = await tryFetchUrl(sdkUrl)
          if (result) break
        }
      }
    }

    if (!result) {
      res.status(502).json({ error: "Failed to fetch remote file" })
      return
    }

    res.setHeader("Content-Type", result.contentType)
    res.setHeader("Content-Disposition", "inline")
    res.setHeader("Content-Length", result.buffer.length)
    res.setHeader("Cache-Control", "private, max-age=86400")
    res.end(result.buffer)
  } catch (error) {
    console.error("[UPLOAD]", "Proxy error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Proxy fetch failed" })
  }
})

router.post("/pdf", authenticate, rateLimitMiddleware({ max: 10, windowMs: 60000, name: "pdf-upload" }), upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file provided" })
      return
    }
    if (req.file.mimetype !== "application/pdf") {
      res.status(400).json({ error: "Only PDF files are accepted" })
      return
    }

    const userId = req.user!.userId
    const data = Buffer.from(req.file.buffer)

    const pdfFile = await prisma.pdfFile.create({
      data: {
        userId,
        filename: req.file.originalname,
        data,
        mimeType: req.file.mimetype,
      },
    })

    console.log(`[UPLOAD] PDF uploaded: id=${pdfFile.id} user=${userId} size=${data.length}`)

    res.json({ id: pdfFile.id, url: `/api/upload/pdf/${pdfFile.id}` })
  } catch (error) {
    console.error("[UPLOAD] PDF upload error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "PDF upload failed" })
  }
})

router.get("/pdf/:id", authenticate, rateLimitMiddleware({ max: 60, windowMs: 60000, name: "pdf-download" }), async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id
    if (!id) { res.status(400).json({ error: "Missing PDF ID" }); return }

    const pdfFile = await prisma.pdfFile.findUnique({
      where: { id },
      select: { id: true, userId: true, filename: true, data: true, mimeType: true, createdAt: true },
    })
    if (!pdfFile) {
      res.status(404).json({ error: "PDF not found" })
      return
    }

    const userId = req.user!.userId
    const role = req.user!.role
    if (pdfFile.userId !== userId && role !== "ADMIN") {
      res.status(403).json({ error: "Access denied" })
      return
    }

    const etag = crypto.createHash("md5").update(pdfFile.data).digest("hex")
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end()
      return
    }

    res.setHeader("Content-Type", pdfFile.mimeType)
    res.setHeader("Content-Disposition", `inline; filename="${pdfFile.filename}"`)
    res.setHeader("Content-Length", pdfFile.data.length)
    res.setHeader("ETag", etag)
    res.setHeader("Cache-Control", "private, no-cache, max-age=0, must-revalidate")
    res.setHeader("Vary", "Cookie")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("X-Frame-Options", "SAMEORIGIN")
    res.end(pdfFile.data)
  } catch (error) {
    console.error("[UPLOAD] PDF serve error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Failed to serve PDF" })
  }
})

const UPLOAD_PRESET = "allpropertylink_unsigned"

async function ensureUploadPreset(): Promise<string> {
  if (!config.cloudinary.cloudName) return UPLOAD_PRESET
  try {
    const presets = await cloudinary.api.upload_presets()
    const exists = presets.presets?.some((p: { name: string }) => p.name === UPLOAD_PRESET)
    if (!exists) {
      await cloudinary.api.create_upload_preset({
        name: UPLOAD_PRESET,
        unsigned: true,
        folder: "allpropertylink/property-listings",
        allowed_formats: "jpg,jpeg,png,webp",
        max_file_size: 10485760,
      })
    }
  } catch { /* preset already exists or can't be created — return name anyway */ }
  return UPLOAD_PRESET
}

router.get("/config", async (_req: Request, res: Response) => {
  try {
    const presetName = await ensureUploadPreset()
    res.json({ cloudName: config.cloudinary.cloudName || "", presetName })
  } catch (error) {
    console.error("[UPLOAD]", "Config error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Config failed" })
  }
})

router.post("/public", upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file provided" })
      return
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(req.file.mimetype)) {
      res.status(400).json({ error: "Only JPEG, PNG, WebP allowed" })
      return
    }
    const b64 = Buffer.from(req.file.buffer).toString("base64")
    const dataUri = `data:${req.file.mimetype};base64,${b64}`
    const folder = req.body?.folder || "allpropertylink/property-listings"
    if (config.cloudinary.cloudName) {
      const result = await cloudinary.uploader.upload(dataUri, { folder, resource_type: "auto" })
      res.json({ url: result.secure_url })
    } else {
      res.json({ url: dataUri })
    }
  } catch (error) {
    console.error("[UPLOAD]", "Public upload error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Upload failed" })
  }
})

router.post("/", authenticate, rateLimitMiddleware({ max: 20, windowMs: 60000, name: "file-upload" }), upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file provided" })
      return
    }

    if (config.cloudinary.cloudName) {
      const b64 = Buffer.from(req.file.buffer).toString("base64")
      const dataUri = `data:${req.file.mimetype};base64,${b64}`
      const folder = req.body?.folder || "allpropertylink"
      const result = await cloudinary.uploader.upload(dataUri, {
        folder,
        resource_type: "auto",
      })
      res.json({ url: result.secure_url, publicId: result.public_id })
    } else {
      res.json({ url: `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}` })
    }
  } catch (error) {
    console.error("[UPLOAD]", "Upload error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Upload failed" })
  }
})

export default router
