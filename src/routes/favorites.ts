import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"

/**
 * Favorites (polymorphic shortlists: properties / services / AGENTS).
 * Personal, authenticated, user-only (agent/admin JWTs are rejected — their
 * payloads skip the user-account check in authenticate). NOT mounted behind
 * the public GET cache.
 */

const router = Router()

const FAVORITES_LIMIT = 200

const PROPERTY_CARD_SELECT = {
  id: true, slug: true, title: true, price: true, currency: true,
  propertyType: true, listingPurpose: true, status: true, city: true, region: true,
  bedrooms: true, bathrooms: true, area: true, plotSize: true, plotSizeUnit: true,
  images: true, coverImage: true, isFeatured: true, createdAt: true,
  hasMultipleUnits: true, unitMixDescription: true,
  units: {
    select: {
      id: true, configuration: true, label: true, bedrooms: true, bathrooms: true,
      area: true, price: true, pricePeriod: true, listingPurpose: true,
      availableUnits: true, status: true,
    },
  },
  agent: {
    select: { id: true, firstName: true, lastName: true, avatar: true, phone: true, companyName: true, userTypes: true },
  },
} as const

const SERVICE_CARD_SELECT = {
  id: true, title: true, description: true, price: true, currency: true,
  pricePeriod: true, shelfPrices: true, coverImage: true, city: true, region: true,
  images: true, status: true, moderationStatus: true, createdAt: true,
  user: {
    select: { firstName: true, lastName: true, companyName: true, businessLogo: true, phone: true, userTypes: true },
  },
  category: { select: { id: true, name: true, slug: true, icon: true } },
} as const

const AGENT_CARD_SELECT = {
  id: true, fullName: true, phone: true, email: true, agentCode: true, avatar: true,
  regions: true, specificArea: true, status: true,
  _count: { select: { users: true } },
} as const

function requireUser(req: Request, res: Response): boolean {
  if (!req.user || req.user.authMethod !== "user") {
    res.status(403).json({ error: "Favorites require a member account" })
    return false
  }
  return true
}

function parseTypeFilter(raw: string | null): "PROPERTY" | "SERVICE" | "AGENT" | null {
  const t = (raw || "").toUpperCase()
  return t === "PROPERTY" || t === "SERVICE" || t === "AGENT" ? t : null
}

async function agentCardsWithCounts(agents: Awaited<ReturnType<typeof prisma.aplAgent.findMany>>) {
  const base = agents.map((a) => ({ ...a, propertyCount: 0 }))
  if (base.length === 0) return base
  const referred = await prisma.user.findMany({
    where: { aplAgentId: { in: base.map((a) => a.id) }, deletedAt: null },
    select: { id: true, aplAgentId: true },
  })
  const userIdsByAgent = new Map<string, string[]>()
  for (const u of referred) {
    if (!u.aplAgentId) continue
    const list = userIdsByAgent.get(u.aplAgentId) ?? []
    list.push(u.id)
    userIdsByAgent.set(u.aplAgentId, list)
  }
  const allReferredIds = referred.map((u) => u.id)
  const groups =
    allReferredIds.length > 0
      ? await prisma.property.groupBy({
          by: ["agentId"],
          where: { agentId: { in: allReferredIds }, deletedAt: null },
          _count: { agentId: true },
        })
      : []
  const propCountByUser = new Map<string, number>()
  for (const g of groups) if (g.agentId) propCountByUser.set(g.agentId, g._count.agentId)
  for (const a of base) {
    const ids = userIdsByAgent.get(a.id) ?? []
    a.propertyCount = ids.reduce((s, uid) => s + (propCountByUser.get(uid) ?? 0), 0)
  }
  return base
}

export type FavoritesPayload = {
  targetType: "PROPERTY" | "SERVICE" | "AGENT"
  id: string
  available: boolean
  property?: Record<string, unknown>
  service?: Record<string, unknown>
  agent?: Record<string, unknown>
}[]

async function getFavoritesFor(userId: string, type?: "PROPERTY" | "SERVICE" | "AGENT"): Promise<FavoritesPayload> {
  const rows = await prisma.favorite.findMany({
    where: { userId, ...(type ? { targetType: type } : {}) },
    orderBy: { createdAt: "desc" },
  })
  if (rows.length === 0) return []

  const payload: FavoritesPayload = []
  const propIds = rows.filter((r) => r.targetType === "PROPERTY").map((r) => r.propertyId as string)
  const svcIds = rows.filter((r) => r.targetType === "SERVICE").map((r) => r.serviceId as string)
  const agtIds = rows.filter((r) => r.targetType === "AGENT").map((r) => r.agentId as string)

  const [props, services, agents] = await Promise.all([
    propIds.length > 0
      ? prisma.property.findMany({
          where: {
            id: { in: propIds },
            deletedAt: null,
            status: "AVAILABLE",
            isPublished: true,
            moderationStatus: "APPROVED",
          },
          select: PROPERTY_CARD_SELECT,
        })
      : Promise.resolve([]),
    svcIds.length > 0
      ? prisma.serviceListing.findMany({
          where: { id: { in: svcIds }, deletedAt: null, status: "ACTIVE", moderationStatus: "APPROVED" },
          select: SERVICE_CARD_SELECT,
        })
      : Promise.resolve([]),
    agtIds.length > 0
      ? prisma.aplAgent.findMany({ where: { id: { in: agtIds }, status: "ACTIVE" }, select: AGENT_CARD_SELECT })
      : Promise.resolve([]),
  ])

  const propMap = new Map(props.map((p) => [p.id, p as Record<string, unknown>]))

  // Reviews are polymorphic (targetType/targetId, no FK relation) — aggregate
  // rating stats for the saved services in ONE groupBy call.
  let svcMap = new Map<string, Record<string, unknown>>()
  if (svcIds.length > 0) {
    const reviewAggs = await prisma.review.groupBy({
      by: ["targetId"],
      where: { targetType: "SERVICE", targetId: { in: svcIds }, deletedAt: null },
      _avg: { rating: true },
      _count: { _all: true },
    })
    const aggByService = new Map(reviewAggs.map((g) => [g.targetId, g]))
    svcMap = new Map(
      services.map((s) => [
        s.id,
        {
          ...(s as unknown as Record<string, unknown>),
          avgRating: aggByService.get(s.id)?._avg.rating ?? null,
          reviewCount: aggByService.get(s.id)?._count._all ?? 0,
        },
      ]),
    )
  }
  const agentBase = await agentCardsWithCounts(agents as Awaited<ReturnType<typeof prisma.aplAgent.findMany>>)
  const agtMap = new Map(agentBase.map((a) => [a.id, a as unknown as Record<string, unknown>]))

  for (const r of rows) {
    if (r.targetType === "PROPERTY") {
      const id = r.propertyId as string
      const found = propMap.get(id)
      payload.push({ targetType: "PROPERTY", id, available: !!found, property: found })
    } else if (r.targetType === "SERVICE") {
      const id = r.serviceId as string
      const found = svcMap.get(id)
      payload.push({ targetType: "SERVICE", id, available: !!found, service: found })
    } else {
      const id = r.agentId as string
      const found = agtMap.get(id)
      payload.push({ targetType: "AGENT", id, available: !!found, agent: found })
    }
  }
  return payload
}

router.get("/", authenticate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const type = parseTypeFilter(req.query.type as string | null)
    const favorites = await getFavoritesFor(req.user!.userId, type ?? undefined)
    res.json({ favorites, total: favorites.length })
  } catch (error) {
    console.error("[FAVORITES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// ---- Mutations ----

const mutate = rateLimitMiddleware({ max: 120, windowMs: 60 * 60 * 1000, name: "favorites-mutate" })

async function assertUnderCap(userId: string, res: Response): Promise<boolean> {
  const count = await prisma.favorite.count({ where: { userId } })
  if (count >= FAVORITES_LIMIT) {
    res.status(400).json({ error: `You can save up to ${FAVORITES_LIMIT} items. Remove some to add more.` })
    return false
  }
  return true
}

router.put("/properties/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    // Property hearts travel with the card's SLUG (PropertyCard has no id);
    // resolve slug-or-id to the canonical property row.
    const param = String(req.params.id)
    let prop = await prisma.property.findUnique({ where: { id: param }, select: { id: true, deletedAt: true, moderationStatus: true } })
    if (!prop) prop = await prisma.property.findUnique({ where: { slug: param }, select: { id: true, deletedAt: true, moderationStatus: true } })
    if (!prop || prop.deletedAt || prop.moderationStatus !== "APPROVED") {
      res.status(404).json({ error: "Property not found" })
      return
    }
    if (!(await assertUnderCap(req.user!.userId, res))) return
    await prisma.favorite.createMany({ data: [{ userId: req.user!.userId, targetType: "PROPERTY", propertyId: prop.id }], skipDuplicates: true })
    res.json({ ok: true })
  } catch (error) {
    console.error("[FAVORITES]", "Add property error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.put("/services/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const id = String(req.params.id)
    const svc = await prisma.serviceListing.findUnique({ where: { id }, select: { id: true, deletedAt: true, status: true, moderationStatus: true } })
    if (!svc || svc.deletedAt || svc.status !== "ACTIVE" || svc.moderationStatus !== "APPROVED") {
      res.status(404).json({ error: "Service not found" })
      return
    }
    if (!(await assertUnderCap(req.user!.userId, res))) return
    await prisma.favorite.createMany({ data: [{ userId: req.user!.userId, targetType: "SERVICE", serviceId: id }], skipDuplicates: true })
    res.json({ ok: true })
  } catch (error) {
    console.error("[FAVORITES]", "Add service error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.put("/agents/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const id = String(req.params.id)
    const agent = await prisma.aplAgent.findUnique({ where: { id }, select: { id: true, status: true } })
    if (!agent || agent.status !== "ACTIVE") {
      res.status(404).json({ error: "Representative not found" })
      return
    }
    if (!(await assertUnderCap(req.user!.userId, res))) return
    await prisma.favorite.createMany({ data: [{ userId: req.user!.userId, targetType: "AGENT", agentId: id }], skipDuplicates: true })
    res.json({ ok: true })
  } catch (error) {
    console.error("[FAVORITES]", "Add agent error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/properties/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    // slug-or-id resolution (mirrors PUT).
    const param = String(req.params.id)
    let prop = await prisma.property.findUnique({ where: { id: param }, select: { id: true } })
    if (!prop) prop = await prisma.property.findUnique({ where: { slug: param }, select: { id: true } })
    const id = prop?.id ?? param
    await prisma.favorite.deleteMany({ where: { userId: req.user!.userId, propertyId: id } })
    res.json({ ok: true })
  } catch (error) {
    console.error("[FAVORITES]", "Remove property error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/services/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    await prisma.favorite.deleteMany({ where: { userId: req.user!.userId, serviceId: String(req.params.id) } })
    res.json({ ok: true })
  } catch (error) {
    console.error("[FAVORITES]", "Remove service error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/agents/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    await prisma.favorite.deleteMany({ where: { userId: req.user!.userId, agentId: String(req.params.id) } })
    res.json({ ok: true })
  } catch (error) {
    console.error("[FAVORITES]", "Remove agent error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// ---- Guest → account merge ----
// Accepts { items: [{ targetType, id }] } and, for legacy property slugs,
// { items: [{ targetType: "PROPERTY", slug }] }. Idempotent, truncated to cap.
router.post("/merge", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const items = Array.isArray(req.body?.items) ? (req.body.items as unknown[]) : []
    type Row = { targetType?: string; id?: unknown; slug?: unknown }
    const parsed: Row[] = items.slice(0, FAVORITES_LIMIT).map((r) => (typeof r === "object" && r !== null ? (r as Row) : {}))

    const createData: { userId: string; targetType: "PROPERTY" | "SERVICE" | "AGENT"; propertyId?: string; serviceId?: string; agentId?: string }[] = []

    for (const item of parsed) {
      const type = parseTypeFilter(item.targetType ?? null)
      if (!type) continue
      if (type === "PROPERTY") {
        let id = typeof item.id === "string" ? item.id : ""
        if (!id && typeof item.slug === "string") {
          const prop = await prisma.property.findUnique({ where: { slug: item.slug }, select: { id: true } })
          id = prop?.id ?? ""
        }
        if (id) {
          const prop = await prisma.property.findUnique({
            where: { id },
            select: { id: true, status: true, deletedAt: true, isPublished: true, moderationStatus: true },
          })
          if (
            !prop ||
            prop.deletedAt ||
            prop.status !== "AVAILABLE" ||
            !prop.isPublished ||
            prop.moderationStatus !== "APPROVED"
          ) {
            continue
          }
          createData.push({ userId: req.user!.userId, targetType: "PROPERTY", propertyId: id })
        }
      } else {
        const id = typeof item.id === "string" ? item.id : ""
        if (id) {
          if (type === "SERVICE") createData.push({ userId: req.user!.userId, targetType: "SERVICE", serviceId: id })
          else createData.push({ userId: req.user!.userId, targetType: "AGENT", agentId: id })
        }
      }
    }

    if (createData.length > 0) await prisma.favorite.createMany({ data: createData as never, skipDuplicates: true })

    const favorites = await getFavoritesFor(req.user!.userId)
    res.json({ favorites, total: favorites.length })
  } catch (error) {
    console.error("[FAVORITES]", "Merge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router