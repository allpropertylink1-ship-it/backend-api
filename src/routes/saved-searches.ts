import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { SavedSearchCriteria } from "../lib/saved-search-matcher"

/**
 * Saved-search CRUD (personal, authenticated, user-only). The matcher itself
 * (lib/saved-search-matcher.ts) is invoked from listing-create paths.
 */

const router = Router()

const ACTIVE_LIMIT = 10

const ALLOWED_KEYS = ["query", "city", "propertyType", "listingPurpose", "minPrice", "maxPrice", "bedrooms"] as const

function sanitizeCriteria(raw: unknown): SavedSearchCriteria | null {
  if (typeof raw !== "object" || raw === null) return null
  const o = raw as Record<string, unknown>
  const out: SavedSearchCriteria = {}
  if (typeof o.query === "string" && o.query.trim()) out.query = o.query.trim().slice(0, 120)
  if (typeof o.city === "string" && o.city.trim()) out.city = o.city.trim().slice(0, 80)
  if (typeof o.propertyType === "string" && o.propertyType.trim()) out.propertyType = o.propertyType.trim().toUpperCase().slice(0, 40)
  if (typeof o.listingPurpose === "string" && o.listingPurpose.trim()) out.listingPurpose = o.listingPurpose.trim().toUpperCase().slice(0, 40)
  for (const key of ["minPrice", "maxPrice", "bedrooms"] as const) {
    const v = o[key]
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[key] = v
    else if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0) out[key] = Number(v)
  }
  const hasAny = ALLOWED_KEYS.some((k) => out[k] !== undefined)
  return hasAny ? out : null
}

function requireUser(req: Request, res: Response): boolean {
  if (!req.user || req.user.authMethod !== "user") {
    res.status(403).json({ error: "Saved searches require a member account" })
    return false
  }
  return true
}

router.get("/", authenticate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const searches = await prisma.savedSearch.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: "desc" },
    })
    res.json({ searches, total: searches.length })
  } catch (error) {
    console.error("[SAVED-SEARCHES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

const mutate = rateLimitMiddleware({ max: 60, windowMs: 60 * 60 * 1000, name: "saved-searches-mutate" })

router.post("/", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const criteria = sanitizeCriteria(req.body?.criteria)
    if (!criteria) {
      res.status(400).json({ error: "criteria must include at least one filter" })
      return
    }
    const active = req.body?.active !== false
    if (active) {
      const activeCount = await prisma.savedSearch.count({ where: { userId: req.user!.userId, active: true } })
      if (activeCount >= ACTIVE_LIMIT) {
        res.status(400).json({ error: `You can have up to ${ACTIVE_LIMIT} active saved searches.` })
        return
      }
    }
    const name = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : null
    const search = await prisma.savedSearch.create({
      data: {
        userId: req.user!.userId,
        name,
        criteria: criteria as unknown as never,
        active,
        notifyEmail: req.body?.notifyEmail === true,
        notifySms: req.body?.notifySms === true,
        notifyWhatsApp: req.body?.notifyWhatsApp === true,
      },
    })
    res.status(201).json({ search })
  } catch (error) {
    console.error("[SAVED-SEARCHES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    const id = String(req.params.id)
    const existing = await prisma.savedSearch.findFirst({ where: { id, userId: req.user!.userId } })
    if (!existing) {
      res.status(404).json({ error: "Saved search not found" })
      return
    }
    const data: Record<string, unknown> = {}
    const rawCriteria = req.body?.criteria
    if (rawCriteria !== undefined && rawCriteria !== null) {
      const criteria = sanitizeCriteria(rawCriteria)
      if (!criteria) {
        res.status(400).json({ error: "criteria must include at least one filter" })
        return
      }
      data.criteria = criteria
    }
    if (typeof req.body?.name === "string") {
      const name = req.body.name.trim().slice(0, 80)
      data.name = name || null
    }
    if (typeof req.body?.active === "boolean") {
      const wantsActive = req.body.active
      if (wantsActive && !existing.active) {
        const activeCount = await prisma.savedSearch.count({ where: { userId: req.user!.userId, active: true } })
        if (activeCount >= ACTIVE_LIMIT) {
          res.status(400).json({ error: `You can have up to ${ACTIVE_LIMIT} active saved searches.` })
          return
        }
      }
      data.active = wantsActive
    }
    for (const key of ["notifyEmail", "notifySms", "notifyWhatsApp"] as const) {
      if (typeof req.body?.[key] === "boolean") data[key] = req.body[key]
    }
    const search = await prisma.savedSearch.update({ where: { id }, data })
    res.json({ search })
  } catch (error) {
    console.error("[SAVED-SEARCHES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, mutate, async (req: Request, res: Response) => {
  if (!requireUser(req, res)) return
  try {
    await prisma.savedSearch.deleteMany({ where: { id: String(req.params.id), userId: req.user!.userId } })
    res.json({ ok: true })
  } catch (error) {
    console.error("[SAVED-SEARCHES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router