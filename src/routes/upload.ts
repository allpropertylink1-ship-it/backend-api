import { Router, Request, Response } from "express"
import multer from "multer"
import { v2 as cloudinary } from "cloudinary"
import { config } from "../config"
import { authenticate } from "../middleware/auth"

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })
const router = Router()

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

function extractPublicId(cloudinaryUrl: string): string | null {
  try {
    const url = new URL(cloudinaryUrl)
    const segs = url.pathname.split("/")
    const uploadIdx = segs.indexOf("upload")
    if (uploadIdx === -1 || uploadIdx >= segs.length - 1) return null
    return segs.slice(uploadIdx + 2).join("/").replace(/\.\w+$/, "")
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

    // Try 3 strategies in order:
    // 1. URL as-is (works for raw/upload with .pdf extension)
    // 2. Strip .pdf from image/upload URLs (fixes broken-period uploads)
    // 3. Use Cloudinary SDK to generate proper URL (most reliable)
    let result = await tryFetchUrl(fileUrl)

    if (!result && fileUrl.includes("/image/upload/") && fileUrl.endsWith(".pdf")) {
      result = await tryFetchUrl(fileUrl.slice(0, -4))
    }

    if (!result && config.cloudinary.cloudName) {
      const publicId = extractPublicId(fileUrl)
      if (publicId) {
        const sdkUrl = cloudinary.url(publicId, {
          resource_type: "image",
          type: "upload",
          secure: true,
        })
        result = await tryFetchUrl(sdkUrl)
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

router.post("/", authenticate, upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file provided" })
      return
    }

    if (config.cloudinary.cloudName) {
      const b64 = Buffer.from(req.file.buffer).toString("base64")
      const dataUri = `data:${req.file.mimetype};base64,${b64}`
      const result = await cloudinary.uploader.upload(dataUri, {
        folder: "allpropertylink",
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
