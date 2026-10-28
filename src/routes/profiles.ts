import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"

const router = Router()

// Public-safe fields only — never expose email/phone here.
const PROFILE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  avatar: true,
  businessLogo: true,
  companyName: true,
  category: true,
  specialties: true,
  city: true,
  primaryUserType: true,
  createdAt: true,
} as const

router.get("/", async (_req: Request, res: Response) => {
  try {
    // Index for sitemap: sellers with at least one visible listing
    const sellers = await prisma.user.findMany({
      where: {
        deletedAt: null,
        accountStatus: "ACTIVE",
        properties: {
          some: { deletedAt: null, moderationStatus: "APPROVED", isPublished: true },
        },
      },
      select: { id: true, firstName: true, lastName: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 1000,
    })
    res.json({ profiles: sellers })
  } catch (error) {
    console.error("[PROFILES]", "Index error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)

    const [user, listingCount, serviceCount] = await Promise.all([
      prisma.user.findFirst({
        where: { id, deletedAt: null, accountStatus: "ACTIVE" },
        select: PROFILE_SELECT,
      }),
      prisma.property.count({ where: { agentId: id, deletedAt: null, moderationStatus: "APPROVED", isPublished: true } }),
      prisma.serviceListing.count({ where: { userId: id, status: "ACTIVE", moderationStatus: "APPROVED", deletedAt: null } }),
    ])

    if (!user) {
      res.status(404).json({ error: "Profile not found" })
      return
    }

    res.json({ profile: { ...user, listingCount, serviceCount } })
  } catch (error) {
    console.error("[PROFILES]", "Detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
