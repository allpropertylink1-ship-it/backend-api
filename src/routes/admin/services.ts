import { Router, Request, Response } from "express"
import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../../lib/prisma"
import { Prisma } from "@prisma/client"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { createNotification } from "../../services/notification"
import { sendMemberVerdictEmail } from "../../services/email"
import { shouldDeliverPaid } from "../../lib/user-notification-prefs"
import { invalidateCache } from "../../lib/cache-invalidate"
import { getUploadsDir } from "../../lib/uploads"
import { config } from "../../config"

const router = Router()

async function purgeServiceById(serviceId: string, adminId: string, adminEmail: string | undefined, ip: string | undefined): Promise<{ title: string; userId: string }> {
  const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
  if (!existing) throw Object.assign(new Error("Service listing not found"), { status: 404 })

  const images = (Array.isArray(existing.images) ? (existing.images as unknown as string[]) : []) || []

  await prisma.$transaction(async (tx) => {
    await tx.review.deleteMany({ where: { targetType: "SERVICE_LISTING", targetId: serviceId } })
    await tx.serviceListing.delete({ where: { id: serviceId } })
    await tx.auditLog.create({
      data: {
        action: "SERVICE_PURGE",
        entityType: "SERVICE_LISTING",
        entityId: serviceId,
        newData: {
          titleHash: crypto.createHash("sha256").update(existing.title).digest("hex"),
          imageCount: images.length,
          purgedBy: adminId,
          purgedByEmail: adminEmail,
          isAdmin: true,
        } as unknown as Prisma.InputJsonValue,
        ipAddress: ip || null,
      },
    })
  })

  try {
    const urls = Array.from(new Set(images.filter((u): u is string => typeof u === "string" && u.startsWith("/uploads/services/"))))
    for (const url of urls) {
      const uploadsDir = getUploadsDir()
      const resolved = path.resolve(path.join(uploadsDir, url.replace(/^\/uploads\//, "")))
      const servicesDir = path.resolve(path.join(uploadsDir, "services"))
      if (!resolved.startsWith(servicesDir)) continue
      try { if (fs.existsSync(resolved)) fs.unlinkSync(resolved) } catch {}
    }
  } catch {}

  return { title: existing.title, userId: existing.userId }
}

router.get("/stats", requireAdmin, requirePermission("services", "read"), async (_req: Request, res: Response) => {
  try {
    const [draft, pendingReview, approved, rejected] = await Promise.all([
      prisma.serviceListing.count({ where: { moderationStatus: "DRAFT", deletedAt: null } }),
      prisma.serviceListing.count({ where: { moderationStatus: "PENDING_REVIEW", deletedAt: null } }),
      prisma.serviceListing.count({ where: { moderationStatus: "APPROVED", deletedAt: null } }),
      prisma.serviceListing.count({ where: { moderationStatus: "REJECTED", deletedAt: null } }),
    ])

    res.json({
      draft,
      pendingReview,
      approved,
      rejected,
      total: draft + pendingReview + approved + rejected,
    })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/", requireAdmin, requirePermission("services", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const moderationStatus = (req.query.moderationStatus as string) || ""
    const category = (req.query.category as string) || ""
    const city = (req.query.city as string) || ""
    const userType = (req.query.userType as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
    // Recycle bin view: ?deleted=1 lists soft-deleted only; default hides them.
    const deletedOnly = (req.query.deleted as string) === "1"

    const where: Record<string, unknown> = { deletedAt: deletedOnly ? { not: null } : null }
    const queryStatus = moderationStatus || status
    if (queryStatus) where.moderationStatus = queryStatus
    if (category) where.categoryId = category
    if (city) where.city = { equals: city, mode: "insensitive" }
    if (userType) where.user = { userTypes: { has: userType } }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ]
    }

    const [services, total] = await Promise.all([
      prisma.serviceListing.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          title: true,
          description: true,
          price: true,
          currency: true,
          pricePeriod: true,
          location: true,
          city: true,
          region: true,
          images: true,
          status: true,
          moderationStatus: true,
          viewCount: true,
          deletedAt: true,
          reviewedAt: true,
          reviewedBy: true,
          rejectionReason: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              companyName: true,
              userTypes: true,
            },
          },
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      }),
      prisma.serviceListing.count({ where: where as any }),
    ])

    res.json({
      services,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Admin services list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("services", "read"), async (req: Request, res: Response) => {
  try {
    const service = await prisma.serviceListing.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true, userTypes: true, location: true, city: true } },
        category: { select: { id: true, name: true, slug: true } },
      },
    })
    if (!service) { res.status(404).json({ error: "Service not found" }); return }
    res.json({ service })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Service detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id/moderate", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const service = await prisma.serviceListing.findUnique({
      where: { id: String(req.params.id) },
      include: { user: { select: { id: true, email: true, primaryUserType: true, userTypes: true } } },
    })
    if (!service) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }

    const { moderationStatus, rejectionReason } = req.body
    if (!moderationStatus || !["APPROVED", "REJECTED", "PENDING_REVIEW", "DRAFT"].includes(moderationStatus)) {
      res.status(400).json({ error: "Valid moderationStatus is required (APPROVED, REJECTED, PENDING_REVIEW, DRAFT)" })
      return
    }

    await prisma.serviceListing.update({
      where: { id: String(req.params.id) },
      data: {
        moderationStatus,
        reviewedAt: new Date(),
        reviewedBy: req.adminEmail,
        ...(moderationStatus === "REJECTED" && rejectionReason ? { rejectionReason } : {}),
        ...(moderationStatus === "APPROVED" ? { status: "ACTIVE" } : {}),
      },
    })
    await invalidateCache("services", "services:*")

    // Service approved/rejected: in-app + (gated) email to the owner.
    if (moderationStatus === "APPROVED" || moderationStatus === "REJECTED") {
      const approved = moderationStatus === "APPROVED"
      try {
        await createNotification({
          userId: service.userId,
          type: approved ? "SERVICE_APPROVED" : "SERVICE_REJECTED",
          title: approved ? "Service Approved" : "Service Rejected",
          message: approved
            ? `Your service "${service.title}" has been approved and published.`
            : `Your service "${service.title}" was rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ""}`,
          link: "/dashboard/services",
        })
        const owner = service.user as { id: string; email?: string | null; primaryUserType?: string | null; userTypes?: string[] | null } | null
        if (owner?.email) {
          if (await shouldDeliverPaid({ userId: owner.id, user: owner, group: "LISTING_LIFECYCLE", channel: "email" })) {
            await sendMemberVerdictEmail({
              to: owner.email,
              headline: approved ? "Your service was approved" : "Your service was not approved",
              body: approved
                ? `Your service "${service.title}" has been approved and published.`
                : `Your service "${service.title}" was rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ""}`,
              link: `${config.frontendUrl}/dashboard/services`,
              ctaLabel: "View my services",
            })
          }
        }
      } catch (e) {
        console.error("[ADMIN/SERVICES]", "Service-verdict notify error:", e instanceof Error ? e.message : e)
      }
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Moderate error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "approve":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "APPROVED", status: "ACTIVE", reviewedAt: new Date() } })
        break
      case "reject":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "REJECTED", reviewedAt: new Date() } })
        break
      case "pending":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "PENDING_REVIEW", reviewedAt: new Date() } })
        break
      case "delete":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { deletedAt: new Date() } })
        break
      case "restore":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids }, deletedAt: { not: null } }, data: { deletedAt: null } })
        break
      case "purge": {
        if ((req.body as { confirmAll?: boolean }).confirmAll !== true) {
          res.status(400).json({ error: "confirmAll: true is required for bulk purge" })
          return
        }
        let purged = 0
        for (const id of ids) {
          try {
            const snapshot = await purgeServiceById(id, req.adminId!, req.adminEmail, req.ip)
            try {
              await createNotification({ userId: snapshot.userId, title: "Service permanently deleted", message: `"${snapshot.title}" was permanently deleted by an administrator. This cannot be undone. Backup copies expire with retention.`, type: "SYSTEM", link: "/dashboard/services" })
            } catch {}
            purged += 1
          } catch (e) {
            if ((e as { status?: number }).status === 404) continue
            throw e
          }
        }
        await invalidateCache("services", "services:*")
        res.json({ success: true, affected: purged })
        return
      }
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    await invalidateCache("services", "services:*")

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/restore", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const service = await prisma.serviceListing.findUnique({ where: { id: String(req.params.id) } })
    if (!service || !(service as unknown as { deletedAt: Date | null }).deletedAt) { res.status(404).json({ error: "Deleted service not found" }); return }
    await prisma.serviceListing.update({ where: { id: service.id }, data: { deletedAt: null } })
    await invalidateCache("services", "services:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Restore error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/purge", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const serviceId = String(req.params.id)
    const confirmTitle = (req.body as Record<string, unknown>)?.confirmTitle
    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing) { res.status(404).json({ error: "Service listing not found" }); return }
    if (typeof confirmTitle !== "string" || confirmTitle !== existing.title) {
      res.status(400).json({ error: "confirmTitle must exactly match the listing title" })
      return
    }
    const snapshot = await purgeServiceById(serviceId, req.adminId!, req.adminEmail, req.ip)
    await invalidateCache("services", "services:*")
    try {
      await createNotification({ userId: snapshot.userId, title: "Service permanently deleted", message: `"${snapshot.title}" was permanently deleted by an administrator. This cannot be undone. Backup copies expire with retention.`, type: "SYSTEM", link: "/dashboard/services" })
    } catch {}
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Purge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
