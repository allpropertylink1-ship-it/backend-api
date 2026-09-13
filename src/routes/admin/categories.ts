import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"

const router = Router()

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

router.get("/", requireAdmin, requirePermission("services", "read"), async (_req: Request, res: Response) => {
  try {
    const categories = await prisma.serviceCategory.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        icon: true,
        type: true,
        parentId: true,
        createdAt: true,
        _count: { select: { serviceListings: true } },
      },
    })
    res.json({ categories, total: categories.length })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const { name, description, icon, type, parentId } = req.body
    if (!name || typeof name !== "string" || !name.trim()) {
      res.status(400).json({ error: "name is required" })
      return
    }
    const slug = req.body.slug && typeof req.body.slug === "string" && req.body.slug.trim()
      ? slugify(req.body.slug)
      : slugify(name)

    const existing = await prisma.serviceCategory.findUnique({ where: { slug } })
    if (existing) {
      res.status(409).json({ error: "A category with this slug already exists" })
      return
    }

    if (parentId) {
      const parent = await prisma.serviceCategory.findUnique({ where: { id: String(parentId) } })
      if (!parent) {
        res.status(400).json({ error: "Invalid parentId" })
        return
      }
    }

    const category = await prisma.serviceCategory.create({
      data: {
        name: name.trim(),
        slug,
        description: description ? String(description) : null,
        icon: icon ? String(icon) : null,
        type: type && ["FUNDI", "SERVICE_PROVIDER", "BOTH"].includes(type) ? type : "BOTH",
        parentId: parentId ? String(parentId) : null,
      },
    })
    await invalidateCache("services:*")
    res.status(201).json({ category })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const data: Record<string, unknown> = {}
    if (req.body.name !== undefined) {
      if (typeof req.body.name !== "string" || !req.body.name.trim()) {
        res.status(400).json({ error: "name must be a non-empty string" })
        return
      }
      data.name = req.body.name.trim()
    }
    if (req.body.description !== undefined) data.description = req.body.description ? String(req.body.description) : null
    if (req.body.icon !== undefined) data.icon = req.body.icon ? String(req.body.icon) : null
    if (req.body.type !== undefined) {
      if (!["FUNDI", "SERVICE_PROVIDER", "BOTH"].includes(req.body.type)) {
        res.status(400).json({ error: "type must be FUNDI, SERVICE_PROVIDER, or BOTH" })
        return
      }
      data.type = req.body.type
    }
    if (req.body.parentId !== undefined) {
      if (req.body.parentId === null || req.body.parentId === "") {
        data.parentId = null
      } else {
        if (String(req.body.parentId) === id) {
          res.status(400).json({ error: "A category cannot be its own parent" })
          return
        }
        const parent = await prisma.serviceCategory.findUnique({ where: { id: String(req.body.parentId) } })
        if (!parent) {
          res.status(400).json({ error: "Invalid parentId" })
          return
        }
        data.parentId = parent.id
      }
    }
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update" })
      return
    }
    const category = await prisma.serviceCategory.update({ where: { id }, data })
    await invalidateCache("services:*")
    res.json({ category })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const [listingCount, childCount] = await Promise.all([
      prisma.serviceListing.count({ where: { categoryId: id } }),
      prisma.serviceCategory.count({ where: { parentId: id } }),
    ])
    if (listingCount > 0) {
      res.status(400).json({ error: `Cannot delete: ${listingCount} service listing(s) use this category` })
      return
    }
    if (childCount > 0) {
      res.status(400).json({ error: `Cannot delete: ${childCount} sub-categor(ies) depend on this category` })
      return
    }
    await prisma.serviceCategory.delete({ where: { id } })
    await invalidateCache("services:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
