import { Router, Request, Response } from "express"
import multer from "multer"
import crypto from "crypto"
let sharp: any = null
try { sharp = require("sharp") } catch {}
import * as fs from "fs"
import * as path from "path"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { prisma } from "../lib/prisma"

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })
const router = Router()

// ---------------------------------------------------------------------------
// Local filesystem helpers
// ---------------------------------------------------------------------------
function getUploadsDir(): string {
  return path.resolve(__dirname, "../../uploads")
}

function sanitizeFilename(original: string): string {
  const base = path.basename(original).replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-")
  return base.slice(0, 80) || "file"
}

function resolveUploadType(folderParam?: string): string {
  const f = (folderParam || "").toLowerCase()
  if (f.includes("property")) return "properties"
  if (f.includes("service")) return "services"
  if (f.includes("kyc")) return "kyc"
  if (f.includes("avatar")) return "avatars"
  if (["properties", "services", "kyc", "avatars", "misc"].includes(f)) return f
  return "misc"
}

async function saveLocalFile(buffer: Buffer, originalName: string, folderHint?: string): Promise<string> {
  const type = resolveUploadType(folderHint)
  const dir = path.join(getUploadsDir(), type)
  await fs.promises.mkdir(dir, { recursive: true })

  // Compress with sharp (resize to max 1200w, quality 80)
  let outputBuffer = buffer
  let ext = path.extname(originalName).toLowerCase()
  try {
    if (!sharp) throw new Error("sharp not available")
    if (!sharp) throw new Error("sharp not available")
    const metadata = await sharp(buffer).metadata()
    if ((metadata.width && metadata.width > 1200) || buffer.length > 100 * 1024) {
      const pipeline = sharp(buffer).resize({ width: 1200, withoutEnlargement: true })
      if (ext === ".png" && metadata.hasAlpha) {
        outputBuffer = await pipeline.webp({ quality: 80 }).toBuffer()
        ext = ".webp"
      } else if (ext === ".png") {
        outputBuffer = await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer()
        ext = ".jpg"
      } else if (ext === ".webp") {
        outputBuffer = await pipeline.webp({ quality: 80 }).toBuffer()
      } else {
        outputBuffer = await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer()
        ext = ".jpg"
      }
    }
  } catch {
    outputBuffer = buffer
  }

  const baseName = sanitizeFilename(originalName).replace(/\.\w+$/, "")
  const filename = `${crypto.randomUUID()}-${baseName}${ext}`
  const dest = path.join(dir, filename)
  await fs.promises.writeFile(dest, outputBuffer)

  // Thumb for card grids (400w) — best-effort, don't fail the upload.
  if (sharp && (type === "properties" || type === "services")) {
    try {
      const thumbExt = ext === ".webp" ? ".webp" : ".jpg"
      const thumbName = filename.replace(new RegExp(`${ext.replace(".", "\\.")}$`), `-thumb${thumbExt}`)
      const thumbDest = path.join(dir, thumbName)
      // Don't clobber if already exists (shouldn't happen with UUID, but be safe).
      const thumbPipeline = sharp(outputBuffer).resize({ width: 400, withoutEnlargement: true })
      const thumbBuffer = thumbExt === ".webp"
        ? await thumbPipeline.webp({ quality: 75 }).toBuffer()
        : await thumbPipeline.jpeg({ quality: 75, mozjpeg: true }).toBuffer()
      await fs.promises.writeFile(thumbDest, thumbBuffer)
    } catch { /* best-effort */ }
  }

  return `/uploads/${type}/${filename}`
}

// ---------------------------------------------------------------------------
// Helpers for legacy Cloudinary proxy (kept for backwards compat)
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// GET /api/upload/proxy?url=...  (legacy  proxies remote images)
// ---------------------------------------------------------------------------
router.get("/proxy", authenticate, async (req: Request, res: Response) => {
  try {
    const fileUrl = req.query.url as string
    if (!fileUrl) {
      res.status(400).json({ error: "url query parameter required" })
      return
    }
    // Allow both Cloudinary and local upload URLs
    const isCloudinary = fileUrl.startsWith("https://res.cloudinary.com/")
    const isLocal = fileUrl.startsWith("/uploads/") || fileUrl.includes("/uploads/")
    if (!isCloudinary && !isLocal) {
      res.status(403).json({ error: "Only Cloudinary or local upload URLs are allowed" })
      return
    }

    // For local files, serve directly from filesystem
    if (isLocal) {
      try {
        const urlPath = new URL(fileUrl, "http://localhost").pathname
        const parts = urlPath.split("/").filter(Boolean)
        // parts = ["uploads", "properties", "file.jpg"]
        if (parts.length >= 3 && parts[0] === "uploads") {
          const type = parts[1]
          const filename = parts.slice(2).join("/")
          const filePath = path.join(getUploadsDir(), type, filename)
          const resolved = path.resolve(filePath)
          const uploadsDir = path.resolve(getUploadsDir())
          if (!resolved.startsWith(uploadsDir) || !fs.existsSync(resolved)) {
            res.status(404).json({ error: "File not found" })
            return
          }
          const data = await fs.promises.readFile(resolved)
          const ext = path.extname(filename).toLowerCase()
          const mimeMap: Record<string, string> = {
            ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
            ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf",
          }
          res.setHeader("Content-Type", mimeMap[ext] || "application/octet-stream")
          res.setHeader("Content-Length", data.length)
          res.setHeader("Cache-Control", "private, max-age=86400")
          res.end(data)
          return
        }
      } catch { /* fall through to fetch */ }
    }

    let result = await tryFetchUrl(fileUrl)
    if (!result && fileUrl.includes("/image/upload/") && fileUrl.endsWith(".pdf")) {
      result = await tryFetchUrl(fileUrl.slice(0, -4))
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

// PDF routes  stored in DB, unchanged
router.post("/pdf", authenticate, rateLimitMiddleware({ max: 10, windowMs: 60000, name: "pdf-upload" }), upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) { res.status(400).json({ error: "No file provided" }); return }
    if (req.file.mimetype !== "application/pdf") { res.status(400).json({ error: "Only PDF files are accepted" }); return }
    const userId = req.user!.userId
    const data = Buffer.from(req.file.buffer)
    const pdfFile = await prisma.pdfFile.create({ data: { userId, filename: req.file.originalname, data, mimeType: req.file.mimetype } })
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
    const pdfFile = await prisma.pdfFile.findUnique({ where: { id }, select: { id: true, userId: true, filename: true, data: true, mimeType: true, createdAt: true } })
    if (!pdfFile) { res.status(404).json({ error: "PDF not found" }); return }
    const userId = req.user!.userId
    const role = req.user!.role
    if (pdfFile.userId !== userId && role !== "ADMIN") { res.status(403).json({ error: "Access denied" }); return }
    const etag = crypto.createHash("md5").update(pdfFile.data).digest("hex")
    if (req.headers["if-none-match"] === etag) { res.status(304).end(); return }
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

// ---------------------------------------------------------------------------
// Upload config  no longer Cloudinary, return local upload info
// ---------------------------------------------------------------------------
router.get("/config", async (_req: Request, res: Response) => {
  try {
    res.json({ cloudName: "", presetName: "local", localUpload: true })
  } catch (error) {
    console.error("[UPLOAD]", "Config error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Config failed" })
  }
})

// ---------------------------------------------------------------------------
// POST /api/upload/public   unauthenticated image upload (local FS)
// ---------------------------------------------------------------------------
router.post("/public", upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) { res.status(400).json({ error: "No file provided" }); return }
    if (!["image/jpeg", "image/png", "image/webp"].includes(req.file.mimetype)) {
      res.status(400).json({ error: "Only JPEG, PNG, WebP allowed" }); return
    }
    const folder = req.body?.folder as string | undefined
    const url = await saveLocalFile(req.file.buffer, req.file.originalname, folder)
    console.log(`[UPLOAD] Public upload -> ${url} (${req.file.mimetype}, ${req.file.buffer.length} bytes)`)
    res.json({ url })
  } catch (error) {
    console.error("[UPLOAD]", "Public upload error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Upload failed" })
  }
})

// ---------------------------------------------------------------------------
// POST /api/upload   authenticated file upload (local FS)
// ---------------------------------------------------------------------------
router.post("/", authenticate, rateLimitMiddleware({ max: 20, windowMs: 60000, name: "file-upload" }), upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) { res.status(400).json({ error: "No file provided" }); return }
    const folder = req.body?.folder as string | undefined
    const url = await saveLocalFile(req.file.buffer, req.file.originalname, folder)
    console.log(`[UPLOAD] Upload -> ${url} (${req.file.mimetype}, ${req.file.buffer.length} bytes) user=${req.user!.userId}`)
    res.json({ url })
  } catch (error) {
    console.error("[UPLOAD]", "Upload error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Upload failed" })
  }
})

export default router
