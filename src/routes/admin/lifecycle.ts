import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { getUploadsDir } from "../../lib/uploads"

const router = Router()

interface DiskUsageOk {
  ok: true
  files: number
  bytes: number
  truncated: boolean
}

interface DiskUsageFail {
  ok: false
}

type DiskUsage = DiskUsageOk | DiskUsageFail

async function getUploadsDiskUsage(): Promise<DiskUsage> {
  try {
    const root = getUploadsDir()
    const stat = await fs.promises.stat(root)
    if (!stat.isDirectory()) return { ok: false }
    let files = 0
    let bytes = 0
    let truncated = false
    const queue: string[] = [root]
    while (queue.length > 0) {
      const dir = queue.shift() as string
      let entries: fs.Dirent[]
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (files >= 2000) {
          truncated = true
          return { ok: true, files, bytes, truncated }
        }
        const full = path.join(dir, entry.name)
        try {
          if (entry.isDirectory()) {
            queue.push(full)
          } else if (entry.isFile()) {
            const s = await fs.promises.stat(full)
            files += 1
            bytes += s.size
          }
        } catch {
          continue
        }
      }
    }
    return { ok: true, files, bytes, truncated }
  } catch {
    return { ok: false }
  }
}

router.get("/overview", requireAdmin, requirePermission("properties", "read"), async (_req: Request, res: Response) => {
  try {
    const now = new Date()
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)

    const [expiringSoon, featuredExpiring, seoPendingCount, seoPendingSample, claimedCount, claimedSample, purgedSlugCount, pdfRows, uploadsDiskUsage] =
      await Promise.all([
        prisma.property.findMany({
          where: { deletedAt: null, expiresAt: { gte: now, lte: in14Days } },
          orderBy: { expiresAt: "asc" },
          take: 10,
          select: { id: true, title: true, city: true, expiresAt: true },
        }),
        prisma.property.findMany({
          where: { deletedAt: null, isFeatured: true, featuredUntil: { gte: now, lte: in14Days } },
          orderBy: { featuredUntil: "asc" },
          take: 10,
          select: { id: true, title: true, city: true, featuredUntil: true },
        }),
        prisma.property.count({
          where: { deletedAt: null, seoAccepted: false, seoTitle: { not: null } },
        }),
        prisma.property.findMany({
          where: { deletedAt: null, seoAccepted: false, seoTitle: { not: null } },
          orderBy: { updatedAt: "desc" },
          take: 5,
          select: { id: true, title: true, city: true, seoTitle: true },
        }),
        prisma.property.count({
          where: { deletedAt: null, isClaimed: true },
        }),
        prisma.property.findMany({
          where: { deletedAt: null, isClaimed: true },
          orderBy: { claimedAt: "desc" },
          take: 5,
          select: { id: true, title: true, city: true, claimedAt: true },
        }),
        prisma.purgedSlug.count(),
        prisma.pdfFile.findMany({
          take: 500,
          select: { data: true },
        }),
        getUploadsDiskUsage(),
      ])

    let pdfTotalBytes = 0
    for (const row of pdfRows) {
      const buf = row.data as unknown as Uint8Array | null
      if (buf) pdfTotalBytes += buf.byteLength ?? 0
    }

    res.json({
      expiringSoon,
      featuredExpiring,
      seoPending: { count: seoPendingCount, sample: seoPendingSample },
      claimedProperties: { count: claimedCount, sample: claimedSample },
      purgedSlugCount,
      pdfFiles: { count: pdfRows.length, totalBytes: pdfTotalBytes, truncated: pdfRows.length >= 500 },
      uploadsDiskUsage,
    })
  } catch (error) {
    console.error("[ADMIN/LIFECYCLE]", "Lifecycle overview error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
