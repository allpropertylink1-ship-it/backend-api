import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"

const router = Router()

router.get("/", async (_req: Request, res: Response) => {
  try {
    const agents = await prisma.aplAgent.findMany({
      where: { status: "ACTIVE" },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        agentCode: true,
        _count: { select: { users: true } },
      },
    })
    const agentsWithPropertyCounts = await Promise.all(
      agents.map(async (a) => {
        const referredUserIds = (await prisma.user.findMany({
          where: { aplAgentId: a.id, deletedAt: null },
          select: { id: true },
        })).map((u) => u.id)
        const propertyCount = await prisma.property.count({
          where: { agentId: { in: referredUserIds }, deletedAt: null },
        })
        return { ...a, propertyCount }
      })
    )
    res.json({ agents: agentsWithPropertyCounts })
  } catch (error) {
    console.error("[APL-AGENTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/lookup", async (req: Request, res: Response) => {
  try {
    const { agentCode } = req.body
    if (!agentCode || typeof agentCode !== "string") {
      res.status(400).json({ error: "agentCode is required" }); return
    }
    const agent = await prisma.aplAgent.findUnique({
      where: { agentCode: agentCode.trim().toUpperCase() },
      select: { id: true, fullName: true, phone: true, status: true },
    })
    if (!agent) {
      res.status(404).json({ error: "Invalid APL Representative code. Please check and try again." }); return
    }
    if (agent.status !== "ACTIVE") {
      res.status(403).json({ error: "This representative is currently inactive" }); return
    }
    res.json({ agent })
  } catch (error) {
    console.error("[APL-AGENTS]", "Lookup error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({
      where: { id: String(req.params.id) },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        agentCode: true,
        status: true,
        createdAt: true,
        _count: { select: { users: true } },
      },
    })
    if (!agent || agent.status !== "ACTIVE") {
      res.status(404).json({ error: "Representative not found" }); return
    }

    const referredUserIds = (await prisma.user.findMany({
      where: { aplAgentId: agent.id, deletedAt: null },
      select: { id: true },
    })).map((u) => u.id)

    const properties = await prisma.property.findMany({
      where: { agentId: { in: referredUserIds }, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, slug: true, title: true, price: true, currency: true,
        propertyType: true, listingPurpose: true, status: true, city: true, region: true,
        bedrooms: true, bathrooms: true, area: true, images: true,
        isFeatured: true, createdAt: true,
      },
    })

    res.json({ agent, properties, total: properties.length })
  } catch (error) {
    console.error("[APL-AGENTS]", "Detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
