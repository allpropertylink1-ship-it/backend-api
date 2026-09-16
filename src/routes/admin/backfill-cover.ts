import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

// POST /api/admin/backfill-cover — one-shot: set coverImage = images[0] where null
router.post("/", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const rows = await prisma.property.findMany({
      where: { coverImage: null, NOT: { images: { equals: null } } as any },
      select: { id: true, images: true },
    })
    let updated = 0
    let skipped = 0
    for (const r of rows) {
      const imgs = Array.isArray(r.images) ? (r.images as unknown[]) : []
      const first = imgs.find((v): v is string => typeof v === "string" && v.trim().length > 0)
      if (!first) { skipped++; continue }
      await prisma.property.update({ where: { id: r.id }, data: { coverImage: first } })
      updated++
    }
    res.json({ ok: true, scanned: rows.length, updated, skipped })
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
})

export default router
