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

router.get("/proxy", authenticate, async (req: Request, res: Response) => {
  try {
    let fileUrl = req.query.url as string
    if (!fileUrl) {
      res.status(400).json({ error: "url query parameter required" })
      return
    }
    // Only allow Cloudinary URLs
    if (!fileUrl.startsWith("https://res.cloudinary.com/")) {
      res.status(403).json({ error: "Only Cloudinary URLs are allowed" })
      return
    }
    // Cloudinary image/upload returns 401 for .pdf extension — strip it server-side
    if (fileUrl.includes("/image/upload/") && fileUrl.endsWith(".pdf")) {
      fileUrl = fileUrl.slice(0, -4)
    }
    const response = await fetch(fileUrl)
    if (!response.ok) {
      res.status(502).json({ error: "Failed to fetch remote file" })
      return
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    const contentType = response.headers.get("content-type") || "application/octet-stream"
    res.setHeader("Content-Type", contentType)
    res.setHeader("Content-Disposition", "inline")
    res.setHeader("Content-Length", buffer.length)
    res.setHeader("Cache-Control", "private, max-age=86400")
    res.end(buffer)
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
        resource_type: "image",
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
