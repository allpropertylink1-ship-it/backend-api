import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { invalidateCache } from "../lib/cache-invalidate"

export const KENYA_REGIONS = [
  "Nairobi", "Central", "Coast", "Eastern",
  "North-Eastern", "Nyanza", "Rift Valley", "Western",
] as const

const router = Router()

router.get("/", async (req: Request, res: Response) => {
  try {
    // Guest favorites batch fetch: ?ids=a,b,c narrows to ACTIVE reps in the set.
    const ids = (req.query.ids as string | undefined || "").split(",").map((s) => s.trim()).filter(Boolean)
    const agents = await prisma.aplAgent.findMany({
      where: { status: "ACTIVE", ...(ids.length > 0 ? { id: { in: ids } } : {}) },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        agentCode: true,
        avatar: true,
        regions: true,
        specificArea: true,
        _count: { select: { users: true } },
      },
    })
    const agentIds = agents.map((a) => a.id)
    // Batched: 1 user query + 1 property groupBy (was 2N queries).
    const referred =
      agentIds.length > 0
        ? await prisma.user.findMany({
            where: { aplAgentId: { in: agentIds }, deletedAt: null },
            select: { id: true, aplAgentId: true },
          })
        : []
    const userIdsByAgent = new Map<string, string[]>()
    for (const u of referred) {
      if (!u.aplAgentId) continue
      const list = userIdsByAgent.get(u.aplAgentId) ?? []
      list.push(u.id)
      userIdsByAgent.set(u.aplAgentId, list)
    }
    const allReferredIds = referred.map((u) => u.id)
    const propGroups =
      allReferredIds.length > 0
        ? await prisma.property.groupBy({
            by: ["agentId"],
            where: { agentId: { in: allReferredIds }, deletedAt: null },
            _count: { agentId: true },
          })
        : []
    const propCountByUserId = new Map<string, number>()
    for (const g of propGroups) {
      if (g.agentId) propCountByUserId.set(g.agentId, g._count.agentId)
    }
    const agentsWithPropertyCounts = agents.map((a) => {
      const referredIds = userIdsByAgent.get(a.id) ?? []
      let propertyCount = 0
      for (const uid of referredIds) propertyCount += propCountByUserId.get(uid) ?? 0
      return { ...a, propertyCount }
    })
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
        avatar: true,
        regions: true,
        specificArea: true,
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
        bedrooms: true, bathrooms: true, area: true, images: true, coverImage: true,
        isFeatured: true, createdAt: true,
        hasMultipleUnits: true,
        units: { select: { id: true, configuration: true, price: true, bedrooms: true, bathrooms: true, area: true } },
      },
    })

    res.json({ agent, properties, total: properties.length })
  } catch (error) {
    console.error("[APL-AGENTS]", "Detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// ─── PATCH /api/apl-agents/profile — rep updates own avatar / regions / area ───
router.patch("/profile", authenticate, async (req: Request, res: Response) => {
  try {
    if (req.user!.authMethod !== "agent" || !req.user!.aplAgentId) {
      res.status(403).json({ error: "Only APL representatives can update this profile" })
      return
    }

    const agent = await prisma.aplAgent.findUnique({
      where: { id: req.user!.aplAgentId },
      select: { id: true, status: true },
    })
    if (!agent || agent.status !== "ACTIVE") {
      res.status(403).json({ error: "Account not active" })
      return
    }

    const data: Record<string, unknown> = {}

    // Avatar: string (path) or null (remove)
    if (req.body.avatar !== undefined) {
      if (req.body.avatar === null) {
        data.avatar = null
      } else if (typeof req.body.avatar === "string" && req.body.avatar.startsWith("/uploads/avatars/")) {
        data.avatar = req.body.avatar
      } else {
        res.status(400).json({ error: "avatar must be a /uploads/avatars/ path or null to remove" })
        return
      }
    }

    // Regions: array of valid Kenya region strings
    if (req.body.regions !== undefined) {
      if (!Array.isArray(req.body.regions)) {
        res.status(400).json({ error: "regions must be an array" }); return
      }
      const invalid = (req.body.regions as string[]).filter((r) => !KENYA_REGIONS.includes(r as any))
      if (invalid.length > 0) {
        res.status(400).json({ error: `Invalid regions: ${invalid.join(", ")}` })
        return
      }
      data.regions = [...new Set(req.body.regions as string[])] // dedupe
    }

    // Specific area: optional free-text
    if (req.body.specificArea !== undefined) {
      const trimmed = typeof req.body.specificArea === "string" ? req.body.specificArea.trim() : ""
      data.specificArea = trimmed || null
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update — provide avatar, regions, or specificArea" })
      return
    }

    const updated = await prisma.aplAgent.update({
      where: { id: agent.id },
      data,
      select: { id: true, fullName: true, avatar: true, regions: true, specificArea: true },
    })

    await invalidateCache("apl-agents:*")

    res.json({ agent: updated })
  } catch (error) {
    console.error("[APL-AGENTS]", "Profile update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
