import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"
import { getUploadsDir } from "../lib/uploads"
import { verifyAccessToken } from "../lib/jwt"
import { prisma } from "../lib/prisma"

const router = Router()

// Allowed upload types — maps to subdirectories under /uploads
const ALLOWED_TYPES = new Set(["properties", "services", "kyc", "avatars", "business", "misc", "blogs"])

// KYC documents are identity papers: never public. Only an admin may read any
// of them; a signed-in user may read only the documents attached to their own
// account. Everything else in /uploads stays public and cacheable.
const PRIVATE_TYPES = new Set(["kyc"])

function safeFilename(name: string): string | null {
  // Prevent directory traversal — only allow alphanumeric, dash, underscore, dot
  if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) return null
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) return null
  return name
}

const MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
}

async function serveFile(type: string, rawFilename: string, req: Request, res: Response): Promise<void> {
  try {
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

    if (PRIVATE_TYPES.has(type)) {
      const token = req.cookies?.access_token
      if (!token) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      let payload
      try {
        payload = verifyAccessToken(token)
      } catch {
        res.status(401).json({ error: "Invalid or expired token" })
        return
      }
      if (payload.authMethod !== "admin") {
        // Owner check: the file must belong to a document on this account.
        const doc = await prisma.kycDocument.findFirst({
          where: {
            OR: [
              { frontImage: { contains: filename } },
              { backImage: { contains: filename } },
              { businessPermit: { contains: filename } },
            ],
          },
          select: { userId: true },
        })
        if (!doc || doc.userId !== payload.userId) {
          res.status(403).json({ error: "Access denied" })
          return
        }
      }
      // Never let an identity document sit in a shared cache.
      res.setHeader("Cache-Control", "private, no-store")
      res.setHeader("Vary", "Cookie")
    } else {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable")
    }

    const ext = path.extname(filename).toLowerCase()
    res.setHeader("Content-Type", MIME_MAP[ext] || "application/octet-stream")
    res.setHeader("Content-Length", stat.size)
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
}

router.get("/:type/:filename", (req: Request, res: Response) => {
  void serveFile(String(req.params.type), String(req.params.filename), req, res)
})

// Apache serves existing files under /uploads directly from disk, which would
// bypass the checks above. .htaccess rewrites /uploads/kyc/<file> here so KYC
// bytes are always produced by this authenticated handler while the public URL
// shape stays the same for the admin panel and the site.
export const privateKycRouter = Router()
privateKycRouter.get("/:filename", (req: Request, res: Response) => {
  void serveFile("kyc", String(req.params.filename), req, res)
})

export default router
