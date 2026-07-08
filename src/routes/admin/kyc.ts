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
        select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, bioData: true, rejectionReason: true, adminNotes: true, verifiedAt: true, createdAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } } },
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
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, kycStatus: true } } },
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
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, kycStatus: true } } },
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
    if (!status || !["VERIFIED", "REJECTED"].includes(status)) {
      res.status(400).json({ error: "Invalid status. Must be VERIFIED or REJECTED" })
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

    const coreDocTypes = ["NATIONAL_ID", "DRIVERS_LICENSE", "PASSPORT"]
    const isCoreDoc = coreDocTypes.includes(existing.documentType)

    if (isCoreDoc) {
      const newKycStatus = status === "VERIFIED" ? "VERIFIED" : "REJECTED"
      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: newKycStatus },
      })
    }

    if (status === "VERIFIED") {
      const msg = isCoreDoc
        ? "Your identity documents have been verified. You can now post listings."
        : `Your ${existing.documentType.replace(/_/g, " ").toLowerCase()} has been verified.`
      await createNotification({
        userId: existing.userId,
        type: "KYC_VERIFIED",
        title: isCoreDoc ? "KYC Verified" : `${existing.documentType.replace(/_/g, " ")} Verified`,
        message: msg,
        link: "/dashboard/kyc",
      })
    } else {
      if (isCoreDoc) {
        await createNotification({
          userId: existing.userId,
          type: "KYC_REJECTED",
          title: "KYC Rejected",
          message: rejectionReason
            ? `Your KYC submission was rejected: ${rejectionReason}`
            : "Your KYC submission was rejected. Please resubmit with valid documents.",
          link: "/dashboard/kyc",
        })
      } else {
        await createNotification({
          userId: existing.userId,
          type: "KYC_REJECTED",
          title: `${existing.documentType.replace(/_/g, " ")} Rejected`,
          message: rejectionReason
            ? `Your ${existing.documentType.replace(/_/g, " ").toLowerCase()} was rejected: ${rejectionReason}`
            : `Your ${existing.documentType.replace(/_/g, " ").toLowerCase()} was rejected. Please resubmit.`,
          link: "/dashboard/kyc",
        })
      }
    }

    res.json({ document })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
