import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"
import { createNotification } from "../../services/notification"

const router = Router()

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || "all"
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
    const where: Record<string, unknown> = {}
    if (status && status !== "all") where.status = status.toUpperCase()

    const [documents, total] = await Promise.all([
      prisma.kycDocument.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, bioData: true, rejectionReason: true, adminNotes: true, verifiedAt: true, createdAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, aplAgentId: true } } },
      }),
      prisma.kycDocument.count({ where: where as any }),
    ])
    res.json({ documents, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/user/:userId", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

router.get("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

router.patch("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

      let newKycStatus: string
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
        verifiedBy: req.user!.userId,
      },
    })

    if (status === "VERIFIED") {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: "VERIFIED", accountStatus: "ACTIVE", approvedAt: new Date(), approvedBy: req.user!.userId },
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

    res.json({ document })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
