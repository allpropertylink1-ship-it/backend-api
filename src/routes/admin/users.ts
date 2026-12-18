import { Router, Request, Response } from "express"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../../lib/prisma"
import { normalizeProviderTypes } from "../../lib/provider-types"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { getUploadsDir } from "../../lib/uploads"
import { invalidateCache } from "../../lib/cache-invalidate"

const router = Router()

function deleteLocalFile(url: string | null | undefined): void {
  if (!url) return
  try {
    // Only handle local /uploads/ paths — all uploads are cPanel local storage
    const marker = "/uploads/"
    const idx = url.indexOf(marker)
    if (idx === -1) return
    const rel = url.slice(idx + marker.length)
    if (!rel || rel.includes("..")) return
    const full = path.resolve(path.join(getUploadsDir(), rel))
    if (!full.startsWith(path.resolve(getUploadsDir()))) return
    if (fs.existsSync(full)) fs.unlinkSync(full)
  } catch { /* best-effort */ }
}

router.get("/", requireAdmin, requirePermission("users", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const role = (req.query.role as string) || ""
    const status = (req.query.status as string) || ""
    const userType = (req.query.userType as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 20))

    const where: Record<string, unknown> = {}
    if (status !== "DELETED") where.deletedAt = null
    where.role = { not: "ADMIN" }
    // NOTE: do NOT filter on aplAgentId — that column is referral attribution
    // to apl_agents. Filtering it hides every user referred by an APL rep.
    if (search) where.OR = [{ firstName: { contains: search, mode: "insensitive" } }, { lastName: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { companyName: { contains: search, mode: "insensitive" } }]
    if (status) where.accountStatus = status
    if (userType) where.userTypes = { has: userType }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, accountStatus: true, kycStatus: true, isAgent: true, aplAgentId: true, referredByAgentCode: true, companyName: true, category: true, specialties: true, website: true, estateSubLocation: true, onboardingComplete: true, userTypes: true, primaryUserType: true, location: true, city: true, avatar: true, createdAt: true, approvedAt: true, lastLogin: true, deletedAt: true, aplAgent: { select: { id: true, fullName: true, agentCode: true } }, kycDocuments: { select: { id: true, documentType: true, status: true } }, _count: { select: { properties: true, serviceListings: true } } },
      }),
      prisma.user.count({ where: where as any }),
    ])

    res.json({ users, total, page, pageSize, totalPages: Math.ceil(total / pageSize) })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Admin users list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/pending", requireAdmin, requirePermission("users", "read"), async (req: Request, res: Response) => {
  try {
    const page = Number.parseInt(req.query.page as string) || 1
    const limit = Number.parseInt(req.query.limit as string) || 50
    const skip = (page - 1) * limit

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: { accountStatus: "PENDING_APPROVAL", deletedAt: null },
        orderBy: { createdAt: "desc" },
        skip, take: limit,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, userTypes: true, accountStatus: true, kycStatus: true, aplAgentId: true, referredByAgentCode: true, companyName: true, contactPerson: true, category: true, specialties: true, location: true, estateSubLocation: true, website: true, businessLogo: true, businessProfilePhoto: true, avatar: true, createdAt: true, aplAgent: { select: { id: true, fullName: true, agentCode: true } }, kycDocuments: { orderBy: { createdAt: "desc" }, select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, rejectionReason: true, createdAt: true } } },
      }),
      prisma.user.count({ where: { accountStatus: "PENDING_APPROVAL", deletedAt: null } }),
    ])
    res.json({ users, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Pending users error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /backfill-provider-types — normalize legacy FUNDI markers to the
// unified SERVICE_PROVIDER type (userTypes + primaryUserType + category).
// Body: { dryRun?: boolean }. Idempotent: re-running finds nothing to do.
// Run AFTER the census; run BEFORE collapsing admin/storefront tabs and
// BEFORE removing FUNDI from the Prisma enum. Audited.
router.post("/backfill-provider-types", requireAdmin, requirePermission("users", "write"), async (req: Request, res: Response) => {
  try {
    const dryRun = (req.body as { dryRun?: unknown } | undefined)?.dryRun === true
    const candidates = await prisma.user.findMany({
      where: {
        deletedAt: null,
        OR: [
          { userTypes: { has: "FUNDI" } },
          { primaryUserType: "FUNDI" },
          { category: "FUNDI" },
          { category: "Fundi" },
        ],
      },
      select: { id: true, firstName: true, lastName: true, companyName: true, userTypes: true, primaryUserType: true, category: true },
    })
    const plan: { userId: string; name: string; before: unknown; after: unknown }[] = []
    for (const u of candidates) {
      const normalized = normalizeProviderTypes({
        userTypes: (u.userTypes ?? []) as string[],
        primaryUserType: u.primaryUserType as string | null,
        category: u.category,
      })
      if (!normalized.changed) continue
      plan.push({
        userId: u.id,
        name: u.companyName || `${u.firstName} ${u.lastName}`.trim(),
        before: { userTypes: u.userTypes, primaryUserType: u.primaryUserType, category: u.category },
        after: { userTypes: normalized.userTypes, primaryUserType: normalized.primaryUserType, category: normalized.category },
      })
    }
    if (dryRun) { res.json({ dryRun: true, affected: plan.length, plan: plan.slice(0, 200) }); return }
    let updated = 0
    for (const p of plan) {
      const after = p.after as { userTypes: string[]; primaryUserType: string | null; category: string | null }
      await prisma.user.update({
        where: { id: p.userId },
        data: {
          userTypes: { set: after.userTypes as ("SERVICE_PROVIDER" | "PROPERTY_OWNER" | "AGENT" | "CUSTOMER")[] },
          primaryUserType: after.primaryUserType as ("SERVICE_PROVIDER" | "PROPERTY_OWNER" | "AGENT" | "CUSTOMER" | null),
          category: after.category,
        },
      })
      updated++
    }
    await prisma.auditLog.create({
      data: {
        action: "BACKFILL_PROVIDER_TYPES",
        entityType: "USER",
        newData: { updated, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    res.json({ success: true, updated })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Backfill provider types error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("users", "read"), async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, email: true, emailVerified: true, firstName: true, lastName: true, role: true, phone: true, phoneVerified: true, avatar: true, failedLoginAttempts: true, lockedUntil: true, lastLogin: true, lastActivity: true, twoFactorEnabled: true, location: true, isAgent: true, agentLicense: true, agencyName: true, notificationPrefs: true, onboardingComplete: true, kycStatus: true, accountStatus: true, approvedAt: true, approvedBy: true, companyName: true, contactPerson: true, category: true, specialties: true, userTypes: true, primaryUserType: true, website: true, businessLogo: true, businessProfilePhoto: true, estateSubLocation: true, address: true, city: true, postalCode: true, createdAt: true, updatedAt: true, deletedAt: true, aplAgentId: true, aplAgent: { select: { id: true, fullName: true, agentCode: true, phone: true } }, kycDocuments: { orderBy: { createdAt: "desc" }, select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, rejectionReason: true, verifiedAt: true, createdAt: true } }, properties: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, slug: true, title: true, price: true, propertyType: true, listingPurpose: true, moderationStatus: true, city: true, createdAt: true, images: true, hasMultipleUnits: true, units: { select: { id: true, configuration: true, price: true } } } }, serviceListings: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, title: true, price: true, moderationStatus: true, city: true, createdAt: true, images: true } }, _count: { select: { properties: true, serviceListings: true } } },
    })
    if (!user) { res.status(404).json({ error: "User not found" }); return }
    res.json({ user })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("users", "write"), async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {}
    if (req.body.role) data.role = req.body.role
    if (req.body.accountStatus) {
      data.accountStatus = req.body.accountStatus
      if (req.body.accountStatus === "ACTIVE") { data.approvedAt = new Date() }
      if (req.body.accountStatus === "SUSPENDED") { data.lockedUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) }
    }
    if (req.body.kycStatus && ["NONE", "PENDING", "VERIFIED", "REJECTED"].includes(req.body.kycStatus)) {
      data.kycStatus = req.body.kycStatus
    }
    if (req.body.aplAgentId !== undefined) {
      if (req.body.aplAgentId === null || req.body.aplAgentId === "") {
        data.aplAgentId = null
      } else {
        const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
        if (!agent) {
          res.status(400).json({ error: "Unknown APL representative" })
          return
        }
        const target = await prisma.user.findUnique({ where: { id: String(req.params.id) }, select: { userTypes: true } })
        if (target?.userTypes?.includes("CUSTOMER")) {
          res.status(400).json({ error: "APL representatives can only be linked to owners, agents, fundis and service providers" })
          return
        }
        data.aplAgentId = agent.id
        data.referredByAgentCode = agent.agentCode
      }
    }
    // Phase 5b: clear or correct sync-stamped free text (company/category).
    // Null/"" clears; any other string sets verbatim (audited below).
    // Raw markup is rejected outright — it is never a real name.
    const hasHtml = (s: unknown): boolean => typeof s === "string" && s.includes("<") && s.includes(">")
    if (req.body.companyName !== undefined) {
      if (req.body.companyName === null || req.body.companyName === "") data.companyName = null
      else if (hasHtml(req.body.companyName)) {
        res.status(400).json({ error: "Company name must not contain web code" })
        return
      } else data.companyName = String(req.body.companyName)
    }
    if (req.body.category !== undefined) {
      data.category = req.body.category === null || req.body.category === "" ? null : String(req.body.category)
    }
    // Contact repair for unreachable accounts (no email AND no phone).
    // Null/"" clears; setting validates format + live uniqueness.
    if (req.body.email !== undefined) {
      if (req.body.email === null || req.body.email === "") {
        data.email = null
      } else {
        const email = String(req.body.email).trim().toLowerCase()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          res.status(400).json({ error: "Invalid email address" })
          return
        }
        const clash = await prisma.user.findFirst({ where: { email, deletedAt: null, id: { not: String(req.params.id) } }, select: { id: true } })
        if (clash) {
          res.status(409).json({ error: "Email already in use by another account" })
          return
        }
        data.email = email
      }
    }
    if (req.body.phone !== undefined) {
      if (req.body.phone === null || req.body.phone === "") {
        data.phone = null
      } else {
        data.phone = String(req.body.phone).trim()
      }
    }
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update" })
      return
    }
    await prisma.user.update({ where: { id: String(req.params.id) }, data })
    await prisma.auditLog.create({
      data: {
        action: "ADMIN_UPDATE_USER",
        entityType: "User",
        entityId: String(req.params.id),
        newData: { fields: Object.keys(data), by: req.adminId } as any,
        userId: null,
      },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, requirePermission("users", "write"), async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.id)

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        kycDocuments: { select: { frontImage: true, backImage: true, businessPermit: true } },
        properties: { select: { id: true, images: true } },
      },
    })
    if (!user) { res.status(404).json({ error: "User not found" }); return }

    // Delete corresponding cPanel local files (all uploads are local storage)
    deleteLocalFile(user.avatar)
    deleteLocalFile((user as any).passportPhoto)
    deleteLocalFile((user as any).businessLogo)
    deleteLocalFile((user as any).businessProfilePhoto)

    for (const doc of user.kycDocuments) {
      deleteLocalFile(doc.frontImage)
      deleteLocalFile(doc.backImage)
      deleteLocalFile(doc.businessPermit)
    }

    for (const prop of user.properties) {
      const images: string[] = typeof prop.images === "string" ? JSON.parse(prop.images) : (prop.images as unknown as string[]) || []
      for (const img of images) deleteLocalFile(img)
    }

    await prisma.$transaction(async (tx) => {
      await tx.property.deleteMany({ where: { agentId: userId } })
      await tx.serviceListing.deleteMany({ where: { userId } })
      await tx.kycDocument.deleteMany({ where: { userId } })
      await tx.review.deleteMany({ where: { userId } })
      await tx.notification.deleteMany({ where: { userId } })
      await tx.refreshToken.deleteMany({ where: { userId } })
      await tx.pdfFile.deleteMany({ where: { userId } })
      await tx.account.deleteMany({ where: { userId } })
      await tx.session.deleteMany({ where: { userId } })

      await tx.auditLog.updateMany({ where: { userId }, data: { userId: null } })

      // Close the user's open property requests on soft delete. Hard purge
      // removes the rows through the foreign-key cascades.
      await tx.propertyRequest.updateMany({
        where: { userId, status: "OPEN" },
        data: { status: "CLOSED", closedAt: new Date() },
      })

      await tx.user.update({
        where: { id: userId },
        data: {
          email: null,
          phone: null,
          passwordHash: null,
          avatar: null,
          businessLogo: null,
          businessProfilePhoto: null,
          companyName: null,
          contactPerson: null,
          category: null,
          specialties: [],
          location: null,
          city: null,
          address: null,
          postalCode: null,
          website: null,
          estateSubLocation: null,
          kycStatus: "NONE",
          accountStatus: "DELETED",
          deletedAt: new Date(),
          isAgent: false,
          agentLicense: null,
          agencyName: null,
          onboardingComplete: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      })
    })

    await prisma.auditLog.create({ data: { action: "DELETE", entityType: "USER", entityId: userId, newData: { deletedBy: req.adminId, deletedByEmail: req.adminEmail } } })
    try { await invalidateCache("propertyRequests") } catch {}
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/admin/users/:id/purge — permanently erase a soft-deleted account.
// Only accounts already in DELETED state (with deletedAt set) can be purged.
router.post("/:id/purge", requireAdmin, requirePermission("users", "write"), async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.id)

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        kycDocuments: { select: { frontImage: true, backImage: true, businessPermit: true } },
        properties: { select: { id: true, images: true } },
      },
    })
    if (!user) { res.status(404).json({ error: "User not found" }); return }
    if (user.accountStatus !== "DELETED" || !user.deletedAt) {
      res.status(400).json({ error: "Only soft-deleted accounts can be purged" })
      return
    }

    // Delete corresponding cPanel local files (best-effort, never fail the purge)
    deleteLocalFile(user.avatar)
    for (const doc of user.kycDocuments) {
      deleteLocalFile(doc.frontImage)
      deleteLocalFile(doc.backImage)
      deleteLocalFile(doc.businessPermit)
    }
    for (const prop of user.properties) {
      const images: string[] = typeof prop.images === "string" ? JSON.parse(prop.images) : (prop.images as unknown as string[]) || []
      for (const img of images) deleteLocalFile(img)
    }

    await prisma.$transaction(async (tx) => {
      await tx.property.deleteMany({ where: { agentId: userId } })
      await tx.serviceListing.deleteMany({ where: { userId } })
      await tx.kycDocument.deleteMany({ where: { userId } })
      await tx.review.deleteMany({ where: { userId } })
      await tx.notification.deleteMany({ where: { userId } })
      await tx.refreshToken.deleteMany({ where: { userId } })
      await tx.pdfFile.deleteMany({ where: { userId } })
      await tx.account.deleteMany({ where: { userId } })
      await tx.session.deleteMany({ where: { userId } })
      await tx.auditLog.updateMany({ where: { userId }, data: { userId: null } })
      await tx.user.delete({ where: { id: userId } })
    })

    await prisma.auditLog.create({ data: { action: "PURGE", entityType: "USER", entityId: userId, newData: { purgedBy: req.adminId, purgedByEmail: req.adminEmail } } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User purge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/approve", requireAdmin, requirePermission("users", "write"), async (req: Request, res: Response) => {
  try {
    const reject = req.body?.reject === true
    const reason = req.body?.reason || ""
    const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } })
    if (!user) { res.status(404).json({ error: "User not found" }); return }

    await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { accountStatus: reject ? "REJECTED" : "ACTIVE", approvedAt: new Date(), approvedBy: req.adminId },
    })

    await prisma.notification.create({
      data: { userId: String(req.params.id), title: reject ? "Account Rejected" : "Account Approved", message: reject ? `Your account registration has been rejected.${reason ? ` Reason: ${reason}` : ""}` : "Your account has been approved.", type: reject ? "LISTING_REJECTED" : "LISTING_APPROVED" },
    })

    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Approve user error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("users", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "delete":
        await prisma.user.updateMany({
          where: { id: { in: ids }, deletedAt: null },
          data: { deletedAt: new Date(), email: null, phone: null, passwordHash: null },
        })
        await prisma.propertyRequest.updateMany({
          where: { userId: { in: ids }, status: "OPEN" },
          data: { status: "CLOSED", closedAt: new Date() },
        })
        break
      case "suspend":
        await prisma.user.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { accountStatus: "SUSPENDED", lockedUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) } })
        break
      case "activate":
        await prisma.user.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { accountStatus: "ACTIVE", approvedAt: new Date() } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    try { await invalidateCache("propertyRequests") } catch {}
    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
