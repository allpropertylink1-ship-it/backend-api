import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { createNotification } from "../../services/notification"
import { sendKycPendingNotification } from "../../services/email"
import { invalidateCache } from "../../lib/cache-invalidate"

const router = Router()

router.get("/", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || "all"
    const rawSearch = (req.query.search as string) || ""
    const search = rawSearch.trim()
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
    const where: Record<string, unknown> = {}
    if (status && status !== "all") where.status = status.toUpperCase()
    if (search) {
      (where as any).OR = [
        { documentNumber: { contains: search, mode: "insensitive" } },
        { user: { firstName: { contains: search, mode: "insensitive" } } },
        { user: { lastName: { contains: search, mode: "insensitive" } } },
        { user: { email: { contains: search, mode: "insensitive" } } },
      ]
    }

    const total = await prisma.kycDocument.count({ where: where as any })
    // For status=all or search, fetch all and sort globally PENDING first so page 1 is actionable
    let documents: any[]
    let allDocs: any[]
    if (status === "all" || search) {
      allDocs = await prisma.kycDocument.findMany({
        where: where as any,
        select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, businessPermit: true, bioData: true, rejectionReason: true, adminNotes: true, verifiedAt: true, createdAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, aplAgentId: true } } },
      })
      const priority: Record<string, number> = { PENDING: 0, VERIFIED: 1, REJECTED: 2 }
      allDocs.sort((a: any, b: any) => {
        const pa = priority[a.status] ?? 99
        const pb = priority[b.status] ?? 99
        if (pa !== pb) return pa - pb
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      })
      documents = allDocs.slice((page - 1) * limit, page * limit) as any
    } else {
      documents = await prisma.kycDocument.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, businessPermit: true, bioData: true, rejectionReason: true, adminNotes: true, verifiedAt: true, createdAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, aplAgentId: true } } },
      }) as any
    }
    res.json({ documents, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/user/:userId", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.userId)
    const documents = await prisma.kycDocument.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, kycStatus: true, aplAgentId: true } } },
    })
    res.json({ documents, total: documents.length })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC user docs error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const document = await prisma.kycDocument.findUnique({
      where: { id },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, kycStatus: true, aplAgentId: true } } },
    })
    if (!document) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }
    res.json({ document })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("kyc", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { status, rejectionReason, adminNotes } = req.body
    if (!status || !["VERIFIED", "REJECTED", "PENDING"].includes(status)) {
      res.status(400).json({ error: "Invalid status. Must be VERIFIED, REJECTED, or PENDING" })
      return
    }

    const existing = await prisma.kycDocument.findUnique({
      where: { id },
      include: { user: true },
    })
    if (!existing) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }

    if (status === "PENDING") {
      const document = await prisma.kycDocument.update({
        where: { id },
        data: {
          status: "PENDING",
          rejectionReason: null,
          adminNotes: adminNotes || null,
          verifiedAt: null,
          verifiedBy: null,
        },
      })

      const remainingDocs = await prisma.kycDocument.findMany({
        where: { userId: existing.userId },
      })
      const hasVerified = remainingDocs.some((d) => d.status === "VERIFIED")
      const hasPending = remainingDocs.some((d) => d.status === "PENDING")
      const hasRejected = remainingDocs.some((d) => d.status === "REJECTED")

      let newKycStatus: "NONE" | "PENDING" | "VERIFIED" | "REJECTED"
      if (hasVerified) newKycStatus = "VERIFIED"
      else if (hasPending) newKycStatus = "PENDING"
      else if (hasRejected) newKycStatus = "REJECTED"
      else newKycStatus = "NONE"

      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: newKycStatus },
      })

      await createNotification({
        userId: existing.userId,
        type: "SYSTEM",
        title: "KYC Review Status Changed",
        message: rejectionReason
          ? `Your KYC document status has been reset to pending: ${rejectionReason}`
          : "Your KYC document has been returned to pending review.",
        link: "/dashboard/kyc",
      })

      if (existing.user.email) {
        sendKycPendingNotification({
          userId: existing.userId,
          userName: `${existing.user.firstName} ${existing.user.lastName}`.trim(),
          userEmail: existing.user.email,
          documentType: document.documentType,
          documentNumber: document.documentNumber || "N/A",
          documentId: document.id,
        }).catch(() => {})
      }

      res.json({ document })
      return
    }

    if (existing.status !== "PENDING") {
      res.status(400).json({ error: `KYC document already ${existing.status.toLowerCase()}` })
      return
    }

    const document = await prisma.kycDocument.update({
      where: { id },
      data: {
        status,
        rejectionReason: status === "REJECTED" ? (rejectionReason || null) : null,
        adminNotes: adminNotes || null,
        verifiedAt: status === "VERIFIED" ? new Date() : null,
        verifiedBy: req.adminId,
      },
    })

    if (status === "VERIFIED") {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: "VERIFIED", accountStatus: "ACTIVE", approvedAt: new Date(), approvedBy: req.adminId },
      })
      await createNotification({
        userId: existing.userId,
        type: "KYC_VERIFIED",
        title: "KYC Verified",
        message: "Your identity documents have been verified. Please complete your business profile.",
        link: "/dashboard",
      })
    } else {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: "REJECTED" },
      })
      await createNotification({
        userId: existing.userId,
        type: "KYC_REJECTED",
        title: "KYC Rejected",
        message: rejectionReason
          ? `Your KYC submission was rejected: ${rejectionReason}`
          : "Your KYC submission was rejected. Please resubmit with valid documents.",
        link: "/dashboard/kyc",
      })
    }

    await invalidateCache("kyc:*")

    res.json({ document })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("kyc", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action, rejectionReason } = req.body as { ids?: string[]; action?: string; rejectionReason?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    const kycDocs = await prisma.kycDocument.findMany({ where: { id: { in: ids }, status: "PENDING" }, select: { id: true, userId: true } })
    const kycIds = kycDocs.map(d => d.id)
    const userIds = kycDocs.map(d => d.userId)

    switch (action) {
      case "approve":
        await prisma.kycDocument.updateMany({ where: { id: { in: kycIds } }, data: { status: "VERIFIED", verifiedAt: new Date(), verifiedBy: req.adminId } })
        await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { kycStatus: "VERIFIED", accountStatus: "ACTIVE" } })
        break
      case "reject":
        await prisma.kycDocument.updateMany({ where: { id: { in: kycIds } }, data: { status: "REJECTED", verifiedAt: new Date(), verifiedBy: req.adminId } })
        await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { kycStatus: "REJECTED" } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    await invalidateCache("kyc:*")

    res.json({ success: true, affected: kycIds.length })
  } catch (error) {
    console.error("[ADMIN/KYC]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
