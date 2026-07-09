import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import { v2 as cloudinary } from "cloudinary"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { sendEmail } from "../services/email"
import { config } from "../config"

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

function extractPublicId(url: string): string | null {
  if (!url) return null
  try {
    const parts = new URL(url).pathname.split("/")
    const uploadIndex = parts.indexOf("upload")
    if (uploadIndex === -1) return null
    return parts.slice(uploadIndex + 2).join("/").replace(/\.[^.]+$/, "")
  } catch {
    return null
  }
}

const router = Router()

router.get("/profile", authenticate, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true, email: true, firstName: true, lastName: true, phone: true,
        avatar: true, role: true, isAgent: true, companyName: true, contactPerson: true,
        category: true, specialties: true, location: true, city: true, address: true,
        postalCode: true, website: true, estateSubLocation: true, dateOfBirth: true,
        gender: true, nationality: true, kycStatus: true, accountStatus: true,
        onboardingComplete: true, createdAt: true,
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
    const allowed = ["firstName", "lastName", "phone", "location", "city", "address", "postalCode", "website", "dateOfBirth", "gender", "nationality", "companyName", "contactPerson", "category", "specialties", "estateSubLocation"]
    const data: Record<string, unknown> = {}
    for (const key of allowed) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data,
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true, contactPerson: true, category: true, specialties: true, website: true, estateSubLocation: true, location: true, onboardingComplete: true },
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
    const { confirmText } = req.body
    if (!confirmText) {
      res.status(400).json({ error: "Type 'delete-account' to confirm" })
      return
    }
    if (confirmText !== "delete-account") {
      res.status(400).json({ error: "Please type 'delete-account' exactly to confirm" })
      return
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      include: {
        kycDocuments: { select: { frontImage: true, backImage: true, passportPhoto: true, businessPermit: true } },
        properties: { select: { id: true, images: true } },
      },
    })
    if (!user) {
      res.status(400).json({ error: "Account not found" })
      return
    }

    const userName = `${user.firstName} ${user.lastName}`
    const userEmail = user.email

    // Clean up Cloudinary images (best-effort)
    const cloudinaryDeletions: Promise<unknown>[] = []

    if (user.avatar) {
      const pid = extractPublicId(user.avatar)
      if (pid) cloudinaryDeletions.push(cloudinary.uploader.destroy(pid).catch(() => {}))
    }

    for (const doc of user.kycDocuments) {
      if (doc.frontImage) {
        const pid = extractPublicId(doc.frontImage)
        if (pid) cloudinaryDeletions.push(cloudinary.uploader.destroy(pid).catch(() => {}))
      }
      if (doc.backImage) {
        const pid = extractPublicId(doc.backImage)
        if (pid) cloudinaryDeletions.push(cloudinary.uploader.destroy(pid).catch(() => {}))
      }
      if (doc.passportPhoto) {
        const pid = extractPublicId(doc.passportPhoto)
        if (pid) cloudinaryDeletions.push(cloudinary.uploader.destroy(pid).catch(() => {}))
      }
      if (doc.businessPermit) {
        const pid = extractPublicId(doc.businessPermit)
        if (pid) cloudinaryDeletions.push(cloudinary.uploader.destroy(pid).catch(() => {}))
      }
    }

    for (const prop of user.properties) {
      const images: string[] = typeof prop.images === "string" ? JSON.parse(prop.images) : prop.images || []
      for (const img of images) {
        const pid = extractPublicId(img)
        if (pid) cloudinaryDeletions.push(cloudinary.uploader.destroy(pid).catch(() => {}))
      }
    }

    await Promise.allSettled(cloudinaryDeletions)

    // Hard delete properties (onDelete: SetNull on Property, so we delete explicitly)
    if (user.properties.length > 0) {
      await prisma.property.deleteMany({ where: { agentId: user.id } })
    }

    // Hard delete the user — cascades to accounts, sessions, savedSearches,
    // favorites, notifications, refreshTokens, kycDocuments
    await prisma.user.delete({ where: { id: user.id } })

    // Notify admins
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN" },
      select: { email: true },
    })
    const adminEmails = admins.map(a => a.email).filter(Boolean) as string[]
    if (adminEmails.length > 0) {
      sendEmail(
        adminEmails.join(","),
        "Account Deleted - All Property Link",
        `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
          <h2 style="color:#991b1b">Account Deleted</h2>
          <p>A user has permanently deleted their account:</p>
          <table style="width:100%;border-collapse:collapse;margin:16px 0">
            <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Name</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${userName}</td></tr>
            <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Email</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${userEmail}</td></tr>
            <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Role</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${user.role}</td></tr>
          </table>
        </div>`
      ).catch(() => {})
    }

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
    const { documentType, documentNumber, frontImage, backImage, passportPhoto, businessPermit, bioData } = req.body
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
    if (passportPhoto && (typeof passportPhoto !== "string" || !passportPhoto.startsWith("https://"))) {
      res.status(400).json({ error: "passportPhoto must be a valid URL" })
      return
    }
    if (businessPermit && typeof businessPermit !== "string") {
      res.status(400).json({ error: "businessPermit must be a string" })
      return
    }
    if (req.body.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
      if (!agent) { res.status(400).json({ error: "Invalid APL Representative code" }); return }
    }
    const document = await prisma.kycDocument.create({
      data: { userId: req.user!.userId, documentType, documentNumber, frontImage, backImage, passportPhoto, businessPermit, bioData: bioData || undefined },
    })
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { kycStatus: "PENDING", ...(req.body.aplAgentId ? { aplAgentId: String(req.body.aplAgentId) } : {}) },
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
    const { frontImage, documentNumber, bioData } = req.body
    if (!frontImage && documentNumber === undefined && bioData === undefined && !req.body.passportPhoto && !req.body.businessPermit) {
      res.status(400).json({ error: "Nothing to update — provide frontImage, documentNumber, bioData, passportPhoto, or businessPermit" })
      return
    }
    if (frontImage && (typeof frontImage !== "string" || !frontImage.startsWith("https://"))) {
      res.status(400).json({ error: "frontImage must be a valid URL" })
      return
    }
    if (req.body.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
      if (!agent) { res.status(400).json({ error: "Invalid APL Representative code" }); return }
    }
    const data: Record<string, unknown> = { status: "PENDING", rejectionReason: null, verifiedAt: null, verifiedBy: null }
    if (frontImage) data.frontImage = frontImage
    if (documentNumber !== undefined) data.documentNumber = documentNumber
    if (bioData !== undefined) data.bioData = bioData
    if (req.body.passportPhoto !== undefined) data.passportPhoto = req.body.passportPhoto
    if (req.body.businessPermit !== undefined) data.businessPermit = req.body.businessPermit
    const document = await prisma.kycDocument.update({
      where: { id: String(id) },
      data,
    })
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { kycStatus: "PENDING", ...(req.body.aplAgentId ? { aplAgentId: String(req.body.aplAgentId) } : {}) },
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
    const allowed = ["companyName", "contactPerson", "category", "specialties", "website", "estateSubLocation", "aplAgentId"]
    for (const key of allowed) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (req.body.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
      if (!agent) { res.status(400).json({ error: "Invalid APL Representative code" }); return }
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
