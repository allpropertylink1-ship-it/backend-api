import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

router.get("/profile", authenticate, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true, email: true, firstName: true, lastName: true, phone: true,
        avatar: true, role: true, isAgent: true, companyName: true, category: true,
        specialties: true, location: true, city: true, address: true, postalCode: true,
        website: true, dateOfBirth: true, gender: true, nationality: true,
        kycStatus: true, accountStatus: true, createdAt: true,
      },
    })
    if (!user) { res.status(404).json({ error: "User not found" }); return }
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Profile error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/profile", authenticate, async (req: Request, res: Response) => {
  try {
    const allowed = ["firstName", "lastName", "phone", "location", "city", "address", "postalCode", "website", "dateOfBirth", "gender", "nationality"]
    const data: Record<string, unknown> = {}
    for (const key of allowed) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data,
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true },
    })
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Profile update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/password", authenticate, async (req: Request, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: "currentPassword and newPassword required" })
      return
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } })
    if (!user || !user.passwordHash) {
      res.status(400).json({ error: "Cannot change password" })
      return
    }
    const valid = await bcrypt.compare(currentPassword, user.passwordHash)
    if (!valid) {
      res.status(400).json({ error: "Current password is incorrect" })
      return
    }
    const passwordHash = await bcrypt.hash(newPassword, 12)
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[USER]", "Password change error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/account", authenticate, async (req: Request, res: Response) => {
  try {
    const { password } = req.body
    if (!password) {
      res.status(400).json({ error: "Password required" })
      return
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } })
    if (!user || !user.passwordHash) {
      res.status(400).json({ error: "Cannot delete account" })
      return
    }
    const valid = await bcrypt.compare(password, user.passwordHash)
    if (!valid) {
      res.status(400).json({ error: "Password is incorrect" })
      return
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: new Date(), email: `deleted-${user.id}@${user.email?.split("@")[1] || "deleted.com"}` },
    })
    res.clearCookie("access_token")
    res.clearCookie("refresh_token")
    res.json({ success: true })
  } catch (error) {
    console.error("[USER]", "Account delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/kyc", authenticate, async (req: Request, res: Response) => {
  try {
    const [documents, user] = await Promise.all([
      prisma.kycDocument.findMany({
        where: { userId: req.user!.userId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.user.findUnique({
        where: { id: req.user!.userId },
        select: { kycStatus: true },
      }),
    ])
    res.json({ documents, kycStatus: user?.kycStatus || "NONE" })
  } catch (error) {
    console.error("[USER]", "KYC list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/kyc", authenticate, async (req: Request, res: Response) => {
  try {
    const { documentType, documentNumber, frontImage, backImage } = req.body
    if (!documentType || !frontImage) {
      res.status(400).json({ error: "documentType and frontImage required" })
      return
    }
    if (typeof frontImage !== "string" || !frontImage.startsWith("https://")) {
      res.status(400).json({ error: "frontImage must be a valid URL" })
      return
    }
    if (backImage && (typeof backImage !== "string" || !backImage.startsWith("https://"))) {
      res.status(400).json({ error: "backImage must be a valid URL" })
      return
    }
    const document = await prisma.kycDocument.create({
      data: { userId: req.user!.userId, documentType, documentNumber, frontImage, backImage },
    })
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { kycStatus: "PENDING" },
    })
    res.status(201).json({ document })
  } catch (error) {
    console.error("[USER]", "KYC create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/kyc/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const existing = await prisma.kycDocument.findFirst({
      where: { id: String(id), userId: req.user!.userId },
    })
    if (!existing) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }
    const { frontImage, documentNumber } = req.body
    if (!frontImage && documentNumber === undefined) {
      res.status(400).json({ error: "Nothing to update — provide frontImage or documentNumber" })
      return
    }
    if (frontImage && (typeof frontImage !== "string" || !frontImage.startsWith("https://"))) {
      res.status(400).json({ error: "frontImage must be a valid URL" })
      return
    }
    const data: Record<string, unknown> = { status: "PENDING", rejectionReason: null, verifiedAt: null, verifiedBy: null }
    if (frontImage) data.frontImage = frontImage
    if (documentNumber !== undefined) data.documentNumber = documentNumber
    const document = await prisma.kycDocument.update({
      where: { id: String(id) },
      data,
    })
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { kycStatus: "PENDING" },
    })
    res.json({ document })
  } catch (error) {
    console.error("[USER]", "KYC update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/kyc/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const existing = await prisma.kycDocument.findFirst({
      where: { id: String(id), userId: req.user!.userId },
    })
    if (!existing) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }
    if (existing.status !== "REJECTED") {
      res.status(400).json({ error: "Only rejected documents can be deleted" })
      return
    }
    await prisma.kycDocument.delete({ where: { id: String(id) } })
    const remainingRejected = await prisma.kycDocument.count({
      where: { userId: req.user!.userId, status: "REJECTED" },
    })
    if (remainingRejected === 0) {
      const hasPending = await prisma.kycDocument.count({
        where: { userId: req.user!.userId, status: "PENDING" },
      })
      if (!hasPending) {
        await prisma.user.update({
          where: { id: req.user!.userId },
          data: { kycStatus: "NONE" },
        })
      }
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[USER]", "KYC delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/onboarding", authenticate, async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {}
    const allowed = ["companyName", "contactPerson", "category", "specialties", "website", "estateSubLocation", "aplRepName", "aplRepPhone", "refereeName", "refereePhone", "refereeLocation"]
    for (const key of allowed) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    data.onboardingComplete = true

    if (data.category || req.body.isAgent) {
      data.isAgent = true
    }

    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data,
      select: { id: true, onboardingComplete: true, isAgent: true },
    })
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Onboarding error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
