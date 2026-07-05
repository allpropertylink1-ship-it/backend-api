import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"

const router = Router()

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || "all"
    const where: Record<string, unknown> = {}
    if (status && status !== "all") where.status = status.toUpperCase()

    const documents = await prisma.kycDocument.findMany({
      where: where as any, orderBy: { createdAt: "desc" },
      select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, rejectionReason: true, verifiedAt: true, createdAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } } },
    })
    res.json({ documents })
  } catch (error) {
    console.error("KYC list error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
