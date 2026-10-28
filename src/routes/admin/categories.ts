import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"
import {
  SECTORS,
  SPECIALTY_ALIASES,
  categorySlugForSpecialty,
} from "../../lib/service-taxonomy"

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
    await invalidateCache("services", "services:*")
    res.status(201).json({ category })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /merge — normalize migration-spam categories.
// Body: { merges: [{ sourceId, targetSlug }], dryRun?: boolean }
// Moves all listings from each source into the target, then deletes the
// emptied source. Refuses sources with children. Audited per merge.
router.post("/merge", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const { merges, dryRun } = req.body as { merges?: { sourceId?: unknown; targetSlug?: unknown }[]; dryRun?: unknown }
    if (!Array.isArray(merges) || merges.length === 0 || merges.length > 200) {
      res.status(400).json({ error: "merges must be a non-empty array (max 200)" })
      return
    }
    const plan: { sourceId: string; sourceName: string; sourceSlug: string; targetId: string; targetName: string; targetSlug: string; listings: number; children: number }[] = []
    for (const m of merges) {
      const sourceId = String(m?.sourceId || "")
      const targetSlug = String(m?.targetSlug || "")
      if (!sourceId || !targetSlug) {
        res.status(400).json({ error: "Each merge needs sourceId and targetSlug" })
        return
      }
      const [source, target] = await Promise.all([
        prisma.serviceCategory.findUnique({ where: { id: sourceId } }),
        prisma.serviceCategory.findUnique({ where: { slug: targetSlug } }),
      ])
      if (!source) { res.status(400).json({ error: `Source category not found: ${sourceId}` }); return }
      if (!target) { res.status(400).json({ error: `Target category not found: ${targetSlug}` }); return }
      if (source.id === target.id) { res.status(400).json({ error: `Source equals target: ${source.name}` }); return }
      const [listings, children] = await Promise.all([
        prisma.serviceListing.count({ where: { categoryId: source.id, deletedAt: null } }),
        prisma.serviceCategory.count({ where: { parentId: source.id } }),
      ])
      plan.push({ sourceId: source.id, sourceName: source.name, sourceSlug: source.slug, targetId: target.id, targetName: target.name, targetSlug: target.slug, listings, children })
    }
    if (dryRun === true) { res.json({ dryRun: true, plan }); return }
    let moved = 0
    const deleted: string[] = []
    for (const p of plan) {
      if (p.children > 0) {
        res.status(400).json({ error: `Cannot merge ${p.sourceName}: it has ${p.children} sub-categor(ies). Re-home them first.` })
        return
      }
      const r = await prisma.serviceListing.updateMany({ where: { categoryId: p.sourceId }, data: { categoryId: p.targetId } })
      moved += r.count
      await prisma.serviceCategory.delete({ where: { id: p.sourceId } })
      deleted.push(p.sourceSlug)
      await prisma.auditLog.create({
        data: {
          action: "MERGE_CATEGORY",
          entityType: "SERVICE_CATEGORY",
          newData: { sourceId: p.sourceId, sourceSlug: p.sourceSlug, targetId: p.targetId, targetSlug: p.targetSlug, moved: r.count, adminId: req.adminId, adminEmail: req.adminEmail },
        },
      })
    }
    await invalidateCache("services", "services:*")
    res.json({ success: true, moved, deleted, plan })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Merge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /seed-taxonomy — one-shot/idempotent sector rollout.
// ~200 sequential upserts on shared hosting outlast the 8s admin-panel
// proxy timeout, so the work runs in the background: this returns
// { started: true } immediately and the client polls GET / until the
// roots appear. Re-running while active returns { running: true }.
let taxonomySeeding = false;
router.post("/seed-taxonomy", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    if (taxonomySeeding) {
      res.json({ running: true });
      return;
    }
    taxonomySeeding = true;
    const adminId = req.adminId;
    const adminEmail = req.adminEmail;
    void (async () => {
      try {
        let roots = 0;
        let children = 0;
        for (const sector of SECTORS) {
          const rootSlug = sector.id === "OTHER" ? "other-services" : slugify(sector.name);
          const root = await prisma.serviceCategory.upsert({
            where: { slug: rootSlug },
            update: { name: sector.name, type: sector.persona },
            create: { name: sector.name, slug: rootSlug, description: `${sector.name} services`, type: sector.persona },
          });
          roots++;
          for (const sp of sector.specialties) {
            if (SPECIALTY_ALIASES[sp.code]) continue;
            const slug = sp.code === "OTHER_CUSTOM" ? "other" : categorySlugForSpecialty(sp.code);
            await prisma.serviceCategory.upsert({
              where: { slug },
              update: { name: sp.label, type: sector.persona, parentId: root.id },
              create: { name: sp.label, slug, description: `${sp.label} services`, type: sector.persona, parentId: root.id },
            });
            children++;
          }
        }
        await invalidateCache("services", "services:*");
        await prisma.auditLog.create({
          data: {
            action: "SEED_TAXONOMY",
            entityType: "SERVICE_CATEGORY",
            newData: { roots, children, adminId, adminEmail },
          },
        });
      } catch (error) {
        console.error("[ADMIN/CATEGORIES]", "Seed-taxonomy background error:", error instanceof Error ? error.message : error);
      } finally {
        taxonomySeeding = false;
      }
    })();
    res.json({ started: true });
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Seed-taxonomy error:", error instanceof Error ? error.message : error);
    res.status(500).json({ error: "Internal server error" });
  }
});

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
    await invalidateCache("services", "services:*")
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
      prisma.serviceListing.count({ where: { categoryId: id, deletedAt: null } }),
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
    await invalidateCache("services", "services:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/CATEGORIES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
