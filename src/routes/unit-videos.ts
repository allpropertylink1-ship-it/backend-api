import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { isPropertyManager } from "../lib/tenant-access"

/**
 * Unit video walkthroughs. An owner or agent adds a YouTube or Vimeo link to a
 * unit; the link waits as PENDING_REVIEW until an admin approves it. Only an
 * approved link is shown to a tenant or the public.
 */

const router = Router()

const VIDEO_SELECT = {
  id: true,
  propertyId: true,
  label: true,
  configuration: true,
  videoUrl: true,
  videoStatus: true,
  updatedAt: true,
  property: { select: { id: true, title: true, agentId: true } },
} as const

const ALLOWED_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "vimeo.com", "www.vimeo.com", "player.vimeo.com"]

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function isVideoLink(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== "https:" && url.protocol !== "http:") return false
    return ALLOWED_HOSTS.includes(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

// GET /api/unit-videos?propertyId= — the manager's own units and their status.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : ""
    const where: Record<string, unknown> = {}
    if (propertyId) where.propertyId = propertyId
    if (!isAdmin(req)) {
      where.property = {
        OR: [{ agentId: req.user.userId }, { agent: { aplAgentId: req.user.aplAgentId ?? "__none__" } }],
      }
    }
    const units = await prisma.propertyUnit.findMany({
      where: where as never,
      select: VIDEO_SELECT,
      orderBy: { createdAt: "desc" },
      take: 300,
    })
    res.json({ units })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/unit-videos/approved/:unitId — a link the admin has approved.
router.get("/approved/:unitId", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const unit = await prisma.propertyUnit.findUnique({
      where: { id: String(req.params.unitId) },
      select: { id: true, label: true, videoUrl: true, videoStatus: true },
    })
    if (!unit) {
      res.status(404).json({ error: "Unit not found" })
      return
    }
    const video = unit.videoStatus === "APPROVED" && unit.videoUrl ? unit.videoUrl : null
    res.json({ unitId: unit.id, videoUrl: video, videoStatus: unit.videoStatus })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// PUT /api/unit-videos/:unitId — the manager sets the walkthrough link.
router.put(
  "/:unitId",
  authenticate,
  rateLimitMiddleware({ max: 30, windowMs: 60_000, name: "unit-video-set" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      const unit = await prisma.propertyUnit.findUnique({
        where: { id: String(req.params.unitId) },
        select: { id: true, property: { select: { agentId: true, agent: { select: { aplAgentId: true } } } } },
      })
      if (!unit) {
        res.status(404).json({ error: "Unit not found" })
        return
      }
      if (!isPropertyManager({ agentId: unit.property.agentId, agent: unit.property.agent }, req.user)) {
        res.status(403).json({ error: "Not authorized to edit this unit" })
        return
      }
      const body = req.body as Record<string, unknown>
      const raw = typeof body.videoUrl === "string" ? body.videoUrl.trim() : ""
      if (raw && !isVideoLink(raw)) {
        res.status(400).json({ error: "Use a full YouTube or Vimeo link, for example https://youtu.be/xxxx" })
        return
      }
      const updated = await prisma.propertyUnit.update({
        where: { id: unit.id },
        data: {
          videoUrl: raw || null,
          // A new link must be checked before it is shown again.
          videoStatus: raw ? "PENDING_REVIEW" : "ARCHIVED",
        },
        select: VIDEO_SELECT,
      })
      res.json({ unit: updated })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// PATCH /api/unit-videos/:unitId/status — admin approves or rejects a link.
router.patch("/:unitId/status", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    if (!isAdmin(req)) {
      res.status(403).json({ error: "Only an admin can review a walkthrough link" })
      return
    }
    const status = String((req.body as Record<string, unknown>).status)
    if (!["APPROVED", "REJECTED"].includes(status)) {
      res.status(400).json({ error: "status must be APPROVED or REJECTED" })
      return
    }
    const unit = await prisma.propertyUnit.findUnique({
      where: { id: String(req.params.unitId) },
      select: { id: true },
    })
    if (!unit) {
      res.status(404).json({ error: "Unit not found" })
      return
    }
    const updated = await prisma.propertyUnit.update({
      where: { id: unit.id },
      data: { videoStatus: status as never },
      select: VIDEO_SELECT,
    })
    res.json({ unit: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
