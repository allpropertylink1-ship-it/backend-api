import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"

const router = Router()

// Allowed upload types — maps to subdirectories under /uploads
const ALLOWED_TYPES = new Set(["properties", "services", "kyc", "avatars", "business", "misc"])

function getUploadsDir(): string {
  // __dirname after build = dist/routes, so ../../uploads = project root /uploads
  // On cPanel: /home/uurpnicr/public_html/api.allpropertylink.co.ke/uploads
  return path.resolve(__dirname, "../../uploads")
}

function safeFilename(name: string): string | null {
  // Prevent directory traversal � only allow alphanumeric, dash, underscore, dot
  if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) return null
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) return null
  return name
}

router.get("/:type/:filename", async (req: Request, res: Response) => {
  try {
    const type = String(req.params.type)
    const rawFilename = String(req.params.filename)

    if (!ALLOWED_TYPES.has(type)) {
      res.status(404).json({ error: "Not found" })
      return
    }

    const filename = safeFilename(rawFilename)
    if (!filename) {
      res.status(400).json({ error: "Invalid filename" })
      return
    }

    const filePath = path.join(getUploadsDir(), type, filename)

    // Ensure resolved path stays inside uploads dir (extra traversal guard)
    const uploadsDir = getUploadsDir()
    const resolved = path.resolve(filePath)
    if (!resolved.startsWith(path.resolve(uploadsDir))) {
      res.status(400).json({ error: "Invalid path" })
      return
    }

    if (!fs.existsSync(resolved)) {
      res.status(404).json({ error: "File not found" })
      return
    }

    const stat = fs.statSync(resolved)
    if (!stat.isFile()) {
      res.status(404).json({ error: "Not found" })
      return
    }

    // Determine content type from extension
    const ext = path.extname(filename).toLowerCase()
    const mimeMap: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".pdf": "application/pdf",
      ".svg": "image/svg+xml",
    }
    const contentType = mimeMap[ext] || "application/octet-stream"

    res.setHeader("Content-Type", contentType)
    res.setHeader("Content-Length", stat.size)
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable")
    res.setHeader("X-Content-Type-Options", "nosniff")

    const stream = fs.createReadStream(resolved)
    stream.on("error", () => {
      if (!res.headersSent) res.status(500).json({ error: "Failed to read file" })
    })
    stream.pipe(res)
  } catch (error) {
    console.error("[UPLOADS]", "Serve error:", error instanceof Error ? error.message : error)
    if (!res.headersSent) res.status(500).json({ error: "Failed to serve file" })
  }
})

export default router
