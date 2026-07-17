import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { Role } from "@prisma/client"

const router = Router()

router.get("/", requireAdmin, async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const role = (req.query.role as string) || ""
    const status = (req.query.status as string) || ""
    const userType = (req.query.userType as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 20))

    const where: Record<string, unknown> = { deletedAt: null }
    if (search) where.OR = [{ firstName: { contains: search, mode: "insensitive" } }, { lastName: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { companyName: { contains: search, mode: "insensitive" } }]
    if (role) where.role = role
    if (status) where.accountStatus = status
    if (userType) where.userTypes = { has: userType }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, accountStatus: true, kycStatus: true, isAgent: true, aplAgentId: true, companyName: true, category: true, userTypes: true, primaryUserType: true, location: true, city: true, avatar: true, createdAt: true, approvedAt: true, lastLogin: true, kycDocuments: { select: { id: true, documentType: true, status: true } }, _count: { select: { properties: true, serviceListings: true } } },
      }),
      prisma.user.count({ where: where as any }),
    ])

    res.json({ users, total, page, pageSize, totalPages: Math.ceil(total / pageSize) })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Admin users list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/pending", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: { accountStatus: "PENDING_APPROVAL", deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, userTypes: true, accountStatus: true, kycStatus: true, aplAgentId: true, companyName: true, contactPerson: true, category: true, specialties: true, location: true, estateSubLocation: true, website: true, businessLogo: true, businessProfilePhoto: true, avatar: true, createdAt: true, kycDocuments: { orderBy: { createdAt: "desc" }, select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, rejectionReason: true, createdAt: true } } },
    })
    res.json({ users })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Pending users error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, email: true, emailVerified: true, firstName: true, lastName: true, role: true, phone: true, phoneVerified: true, avatar: true, failedLoginAttempts: true, lockedUntil: true, lastLogin: true, lastActivity: true, twoFactorEnabled: true, location: true, propertyInterest: true, isAgent: true, agentLicense: true, agencyName: true, notificationPrefs: true, onboardingComplete: true, kycStatus: true, accountStatus: true, approvedAt: true, approvedBy: true, companyName: true, contactPerson: true, category: true, specialties: true, userTypes: true, primaryUserType: true, website: true, businessLogo: true, businessProfilePhoto: true, estateSubLocation: true, address: true, city: true, postalCode: true, createdAt: true, updatedAt: true, deletedAt: true, aplAgentId: true, aplAgent: { select: { id: true, fullName: true, agentCode: true, phone: true } }, kycDocuments: { orderBy: { createdAt: "desc" }, select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, rejectionReason: true, verifiedAt: true, createdAt: true } }, properties: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, slug: true, title: true, price: true, propertyType: true, listingPurpose: true, moderationStatus: true, city: true, createdAt: true, images: true } }, serviceListings: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, title: true, price: true, moderationStatus: true, city: true, createdAt: true, images: true } }, _count: { select: { properties: true, serviceListings: true } } },
    })
    if (!user) { res.status(404).json({ error: "User not found" }); return }
    res.json({ user })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, async (req: Request, res: Response) => {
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
    await prisma.user.update({ where: { id: String(req.params.id) }, data })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.id)
    const user = await prisma.user.findUnique({ where: { id: userId } })
    if (!user) { res.status(404).json({ error: "User not found" }); return }

    await prisma.$transaction(async (tx) => {
      await tx.property.deleteMany({ where: { agentId: userId } })
      if (user.aplAgentId) {
        await tx.aplAgent.delete({ where: { id: user.aplAgentId } })
      }
      await tx.user.delete({ where: { id: userId } })
    })

    await prisma.auditLog.create({ data: { action: "DELETE", entityType: "USER", entityId: userId, newData: { deletedBy: req.adminId, deletedByEmail: req.adminEmail } } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/USERS]", "User delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/approve", requireAdmin, async (req: Request, res: Response) => {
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

router.post("/bulk", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { ids, action, role } = req.body as { ids?: string[]; action?: string; role?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "delete":
        await prisma.$transaction(async (tx) => {
          const users = await tx.user.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, aplAgentId: true } })
          const userIds = users.map(u => u.id)
          const agentIds = users.map(u => u.aplAgentId).filter(Boolean) as string[]
          await tx.property.deleteMany({ where: { agentId: { in: userIds } } })
          if (agentIds.length > 0) {
            await tx.aplAgent.deleteMany({ where: { id: { in: agentIds } } })
          }
          await tx.user.deleteMany({ where: { id: { in: userIds } } })
        })
        break
      case "suspend":
        await prisma.user.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { accountStatus: "SUSPENDED", lockedUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) } })
        break
      case "activate":
        await prisma.user.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { accountStatus: "ACTIVE", approvedAt: new Date() } })
        break
      case "changeRole":
        if (!role) { res.status(400).json({ error: "role is required" }); return }
        await prisma.user.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { role: role as Role } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/USERS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
