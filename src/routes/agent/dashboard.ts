import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import { prisma } from "../../lib/prisma"
import { Prisma } from "@prisma/client"
import { authenticate } from "../../middleware/auth"
import { resolveAplAgentId } from "../../middleware/agent"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import { uniqueSlug } from "../../lib/slug"
import { propertyCreateSchema, SUB_TYPES, type PropertyCreateInput } from "../../lib/validations"
import { invalidateCache } from "../../lib/cache-invalidate"
import { createNotification } from "../../services/notification"
import { sendListingCreatedByRepEmail } from "../../services/email"
import { userIssues, listingIssues } from "../../lib/issues"
import { config } from "../../config"

const router = Router()

router.get("/dashboard", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const [agent, totalReferrals, totalProperties, recentReferrals, recentClaims, claimsStats] = await Promise.all([
    prisma.aplAgent.findUnique({
      where: { id: agentId },
      select: { id: true, fullName: true, email: true, phone: true, agentCode: true, createdAt: true },
    }),
    prisma.user.count({ where: { aplAgentId: agentId, deletedAt: null } }),
    prisma.property.count({ where: { agent: { aplAgentId: agentId }, deletedAt: null } }),
    prisma.user.findMany({
      where: { aplAgentId: agentId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true, firstName: true, lastName: true, email: true, createdAt: true,
        properties: { select: { id: true, title: true, status: true }, take: 3 },
      },
    }),
    prisma.paymentClaim.findMany({
      where: { aplAgentId: agentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        property: { select: { title: true } },
      },
    }),
    prisma.paymentClaim.groupBy({
      by: ["status"],
      where: { aplAgentId: agentId },
      _count: true,
      _sum: { amount: true },
    }),
  ])

  if (!agent) {
    res.status(404).json({ error: "Agent not found" })
    return
  }

  const pendingClaims = claimsStats.find(c => c.status === "PENDING")?._count || 0
  const paidClaims = claimsStats.find(c => c.status === "PAID")?._count || 0
  const totalPaid = claimsStats.find(c => c.status === "PAID")?._sum.amount || 0

  res.json({
    agent: {
      id: agent.id,
      fullName: agent.fullName,
      email: agent.email,
      phone: agent.phone,
      agentCode: agent.agentCode,
      createdAt: agent.createdAt,
    },
    stats: {
      totalReferrals,
      totalProperties,
      pendingClaims,
      paidClaims,
      totalPaid: Number(totalPaid) || 0,
    },
    recentReferrals: recentReferrals.map((r) => ({
      id: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      email: r.email,
      createdAt: r.createdAt,
       properties: r.properties.map((p) => ({ id: p.id, title: p.title, status: p.status })),
     })),
     recentClaims: recentClaims.map((c) => ({
      id: c.id,
      amount: Number(c.amount),
      status: c.status,
      paidAt: c.paidAt,
      property: c.property,
      adminModifiedAmount: c.adminModifiedAmount ? Number(c.adminModifiedAmount) : null,
    })),
  })
})

router.get("/referrals", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const search = (req.query.search as string) || ""
  const status = (req.query.status as string) || "ACTIVE"
  const where: Record<string, unknown> = { aplAgentId: agentId }
  if (status === "DELETED") {
    where.deletedAt = { not: null }
  } else {
    where.deletedAt = null
  }
  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: "insensitive" } },
      { lastName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ]
  }

  const [referrals, total] = await Promise.all([
    prisma.user.findMany({
      where: where as any,
      orderBy: status === "DELETED" ? { deletedAt: "desc" } : { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        category: true, accountStatus: true, createdAt: true, deletedAt: true,
        _count: { select: { properties: true } },
      },
    }),
    prisma.user.count({ where: where as any }),
  ])

  res.json({ referrals, total, page, totalPages: Math.ceil(total / limit) })
})

// GET /api/referral-partner/issues — Phase 2 (2026-09): the rep issues
// queue. Referred users with account problems (blank contacts, pending
// password reset, incomplete KYC) plus their listings with content problems
// (missing location/photos/pin, legacy old-site photos). Only rows WITH
// issues are returned; clean rows stay out of the queue.
router.get("/referrals/issues", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit as string) || 100))

  const users = await prisma.user.findMany({
    where: { aplAgentId: agentId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: limit,
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        mustChangePassword: true, kycStatus: true, accountStatus: true,
        role: true, companyName: true, category: true, createdAt: true,
      properties: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, title: true, slug: true, images: true, coverImage: true,
          address: true, city: true, latitude: true, longitude: true,
        },
      },
      serviceListings: {
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, images: true, city: true, location: true, category: { select: { type: true, name: true } } },
      },
    },
  })

  const queue = []
  for (const u of users) {
    const profileHref = `/dashboard/agent/referrals/${u.id}`
    const uIssues = userIssues(
      { id: u.id, email: u.email, phone: u.phone, mustChangePassword: (u as { mustChangePassword?: boolean }).mustChangePassword ?? null, kycStatus: u.kycStatus as string, accountStatus: u.accountStatus as string, role: (u as { role?: string }).role ?? null, companyName: (u as { companyName?: string | null }).companyName ?? null, category: (u as { category?: string | null }).category ?? null },
      profileHref,
    )
    const listings = [
      ...u.properties.map((p) => ({ kind: "property" as const, ...p })),
      ...u.serviceListings.map((s) => ({ kind: "service" as const, ...s, address: s.location ?? null, coverImage: null, latitude: null, longitude: null })),
    ]
    const listingRows = []
    for (const l of listings) {
      const editHref = l.kind === "property"
        ? `/dashboard/agent/referrals/${u.id}/properties/${l.id}`
        : `/dashboard/agent/referrals/${u.id}`
      const lIssues = listingIssues(
        { id: l.id, address: (l as { address?: string | null }).address ?? null, city: l.city ?? null, images: l.images, coverImage: (l as { coverImage?: string | null }).coverImage ?? null, latitude: (l as { latitude?: unknown }).latitude, longitude: (l as { longitude?: unknown }).longitude, companyName: (u as { companyName?: string | null }).companyName ?? null, categoryType: (l as { category?: { type?: string | null } | null }).category?.type ?? null, categoryName: (l as { category?: { name?: string | null } | null }).category?.name ?? null },
        editHref,
      )
      if (lIssues.length) listingRows.push({ kind: l.kind, id: l.id, title: (l as { title?: string }).title ?? "", issues: lIssues })
    }
    if (uIssues.length || listingRows.length) {
      queue.push({
        id: u.id, firstName: u.firstName, lastName: u.lastName,
        email: u.email, phone: u.phone, createdAt: u.createdAt,
        issues: uIssues, listings: listingRows,
      })
    }
  }

  res.json({ issues: queue, total: queue.length })
})

router.get("/referrals/:id", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const referralId = String(req.params.id)

  const referral = await prisma.user.findFirst({
    where: { id: referralId, aplAgentId: agentId },
    select: {
      id: true, firstName: true, lastName: true, email: true, phone: true,
      category: true, kycStatus: true, accountStatus: true, createdAt: true,
      properties: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, title: true, slug: true, price: true, currency: true,
          propertyType: true, city: true, status: true, moderationStatus: true,
          images: true, createdAt: true,
        },
      },
    },
  })

  if (!referral) {
    res.status(404).json({ error: "Referral not found" })
    return
  }

  res.json({ referral })
})

router.get("/referrals/:id/properties/:propertyId", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const referralId = String(req.params.id)
  const propertyId = String(req.params.propertyId)

  const referral = await prisma.user.findFirst({
    where: { id: referralId, aplAgentId: agentId },
    select: { id: true },
  })
  if (!referral) {
    res.status(404).json({ error: "Referral not found" })
    return
  }

  const property = await prisma.property.findFirst({
    where: { id: propertyId, agentId: referral.id, deletedAt: null },
    select: {
      id: true, title: true, slug: true, description: true, price: true, currency: true,
      propertyType: true, listingPurpose: true, subType: true, address: true, city: true,
      region: true, bedrooms: true, bathrooms: true, area: true, features: true, images: true,
      latitude: true, longitude: true, moderationStatus: true,
    },
  })
  if (!property) {
    res.status(404).json({ error: "Property not found" })
    return
  }

  res.json({ property })
})

// PATCH /api/agent/referrals/:id/properties/:propertyId - Edit a referred user's listing
// Mirrors PATCH /api/properties/:id rep flow: slug never changes (SEO), edits
// re-enter review, audit trail + owner notification.
router.patch(
  "/referrals/:id/properties/:propertyId",
  authenticate,
  resolveAplAgentId,
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const propertyId = String(req.params.propertyId)

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    const existing = await prisma.property.findFirst({
      where: { id: propertyId, agentId: referral.id, deletedAt: null },
    })
    if (!existing) {
      return res.status(404).json({ error: "Property not found" })
    }

    const EDITABLE = [
      "title", "description", "price", "currency", "propertyType", "listingPurpose",
      "subType", "address", "city", "region", "bedrooms", "bathrooms", "area",
      "features", "images", "coverImage", "latitude", "longitude",
    ] as const
    const data: Record<string, unknown> = {}
    for (const key of EDITABLE) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: "No fields to update" })
    }
    if (data.price !== undefined && data.price !== null) data.price = parseFloat(data.price as string)
    if (data.bedrooms !== undefined && data.bedrooms !== null) data.bedrooms = parseInt(data.bedrooms as string)
    if (data.bathrooms !== undefined && data.bathrooms !== null) data.bathrooms = parseInt(data.bathrooms as string)
    if (data.area !== undefined && data.area !== null) data.area = parseInt(data.area as string)
    if (data.latitude !== undefined && data.latitude !== null) data.latitude = parseFloat(data.latitude as string)
    if (data.longitude !== undefined && data.longitude !== null) data.longitude = parseFloat(data.longitude as string)
    if (data.subType !== undefined && data.subType) {
      const type = (data.propertyType as string) ?? existing.propertyType
      const allowed = (SUB_TYPES[type] || []).map((s) => s.value)
      if (!allowed.includes(data.subType as string)) {
        return res.status(400).json({ error: `Invalid subType for ${type}` })
      }
    }
    if (data.images !== undefined) {
      if (!Array.isArray(data.images) || !(data.images as unknown[]).every((x) => typeof x === "string")) {
        return res.status(400).json({ error: "Images must be an array of strings" })
      }
      if ((data.images as string[]).length > 10) {
        return res.status(400).json({ error: "Maximum 10 images allowed" })
      }
    }
    if (data.images !== undefined || data.coverImage !== undefined) {
      const effectiveImages: string[] = (
        data.images !== undefined ? (data.images as string[]) : ((existing.images as unknown as string[]) || [])
      )
      const effectiveCover: string | null =
        (data.coverImage as string | undefined) ?? ((existing as unknown as { coverImage: string | null }).coverImage ?? null)
      if (effectiveCover != null && effectiveCover !== "" && !effectiveImages.includes(effectiveCover)) {
        return res.status(400).json({ error: "Cover photo must be one of the uploaded images" })
      }
    }
    // Representative edits never change the slug (old URLs must keep resolving).
    // Phase 5 (2026-09): no approval — rep edits stay live like all edits.

    const property = await prisma.property.update({ where: { id: propertyId }, data })

    try { await invalidateCache("properties:*") } catch { /* best-effort */ }

    try {
      await prisma.auditLog.create({
        data: {
          action: "PROPERTY_REP_EDIT",
          entityType: "PROPERTY",
          entityId: propertyId,
          ipAddress: req.ip || null,
          userId: req.user!.userId,
        },
      })
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "Listing updated by your representative",
        message: `Your All Property Link representative updated "${existing.title}".`,
        link: `/properties/${(existing.city || "unknown").toLowerCase()}/${existing.slug}`,
      })
    } catch (e) {
      console.error("[AGENT/EDIT_PROPERTY]", "Audit/notification error:", e)
    }

    res.json({ property })
  }
)

// DELETE /api/agent/referrals/:id/properties/:propertyId - Soft-delete a referred user's listing
router.delete(
  "/referrals/:id/properties/:propertyId",
  authenticate,
  resolveAplAgentId,
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const propertyId = String(req.params.propertyId)

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    const existing = await prisma.property.findFirst({
      where: { id: propertyId, agentId: referral.id, deletedAt: null },
      select: { id: true, title: true },
    })
    if (!existing) {
      return res.status(404).json({ error: "Property not found" })
    }

    await prisma.property.update({
      where: { id: propertyId },
      data: { deletedAt: new Date() },
    })

    try { await invalidateCache("properties:*") } catch { /* best-effort */ }

    try {
      await prisma.auditLog.create({
        data: {
          action: "PROPERTY_REP_DELETE",
          entityType: "PROPERTY",
          entityId: propertyId,
          oldData: { title: existing.title } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId: req.user!.userId,
        },
      })
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "Listing deleted by your representative",
        message: `Your All Property Link representative deleted "${existing.title}".`,
        link: "/dashboard/listings",
      })
    } catch (e) {
      console.error("[AGENT/DELETE_PROPERTY]", "Audit/notification error:", e)
    }

    res.json({ success: true })
  }
)

// POST /api/agent/referrals/:id/properties - Create listing for a referred user
router.post(
  "/referrals/:id/properties",
  authenticate,
  resolveAplAgentId,
  rateLimitMiddleware({ max: 10, windowMs: 60 * 60 * 1000, name: "agent-create-property" }),
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)

    // 1. Verify referral belongs to this agent
    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true, email: true, firstName: true, lastName: true, kycStatus: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }

    // 2. KYC CHECK: Referred user must have KYC verified
    if (referral.kycStatus !== "VERIFIED") {
      return res.status(403).json({ error: "Referred user must have KYC verified to create listings" })
    }

    // 2b. OWNER CONSENT: rep must confirm the owner agreed to this listing
    if (req.body.ownerConsent !== true) {
      return res.status(400).json({ error: "Owner consent confirmation is required" })
    }

    // 3. Validate request body
    const validation = propertyCreateSchema.safeParse(req.body)
    if (!validation.success) {
      return res.status(400).json({ error: validation.error.flatten().fieldErrors })
    }
    const data = validation.data as PropertyCreateInput

    // 4. Create property - goes LIVE immediately
    const property = await prisma.property.create({
      data: {
        slug: await uniqueSlug(data.title),
        title: data.title,
        description: data.description,
        price: data.price != null ? data.price : undefined,
        currency: data.currency || "KES",
          propertyType: data.propertyType,
          listingPurpose: data.listingPurpose,
          subType: data.subType || undefined,
          address: data.address,
        city: data.city,
        region: data.region,
        bedrooms: data.bedrooms,
        bathrooms: data.bathrooms,
        area: data.area,
        plotSize: data.plotSize ?? undefined,
        plotSizeUnit: (data as { plotSizeUnit?: string }).plotSizeUnit || undefined,
        features: data.features || [],
        images: data.images || [],
        latitude: data.latitude,
        longitude: data.longitude,
        agentId: referral.id,
        moderationStatus: "APPROVED",
        isPublished: true,
        publishedAt: new Date(),
      },
    })

    // 5. NOTIFICATION: In-app + Email to referred user
    try {
      // In-app notification
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "New Listing Created by Your Representative",
        message: `Your All Property Link representative created a new listing "${data.title}" on your behalf.`,
        link: `/properties/${data.city.toLowerCase()}/${property.slug}`,
      })

      // Email notification
      if (referral.email) {
        await sendListingCreatedByRepEmail({
          to: referral.email,
          userFirstName: referral.firstName,
          listingTitle: data.title,
          listingUrl: `${config.frontendUrl}/properties/${data.city.toLowerCase()}/${property.slug}`,
        })
      }
    } catch (e) {
      console.error("[AGENT/CREATE_PROPERTY]", "Notification error:", e)
    }

    res.status(201).json({ property })
  }
)

router.post("/disputes", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { claimId, title, description, amount } = req.body

  if (!title || !description) {
    res.status(400).json({ error: "title and description are required" })
    return
  }

  const dispute = await prisma.dispute.create({
    data: {
      aplAgentId: agentId,
      claimId: claimId || null,
      title,
      description,
      amount: amount !== undefined ? amount : 0,
      currency: "KES",
      status: "PENDING",
    },
  })

  res.status(201).json({ dispute })
})

router.get("/disputes", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""
  const where: Record<string, unknown> = { aplAgentId: agentId }
  if (status) where.status = status

  const [disputes, total] = await Promise.all([
    prisma.dispute.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.dispute.count({ where: where as any }),
  ])

  res.json({ disputes, total, page, totalPages: Math.ceil(total / limit) })
})

router.get("/disputes/:id", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const dispute = await prisma.dispute.findFirst({
    where: { id: String(req.params.id), aplAgentId: agentId },
  })

  if (!dispute) {
    res.status(404).json({ error: "Dispute not found" })
    return
  }

  res.json({ dispute })
})

router.patch("/profile", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { fullName, phone } = req.body
  const data: Record<string, unknown> = {}
  if (fullName) data.fullName = fullName
  if (phone !== undefined) data.phone = phone

  if (Object.keys(data).length === 0) {
    res.status(400).json({ error: "No fields to update" })
    return
  }

  const agent = await prisma.aplAgent.update({
    where: { id: agentId },
    data,
    select: { id: true, fullName: true, email: true, phone: true, agentCode: true },
  })

  res.json({ agent })
})

router.post("/change-password", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { currentPassword, newPassword } = req.body

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "currentPassword and newPassword are required" })
    return
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "New password must be at least 8 characters" })
    return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
  if (!agent || !agent.passwordHash) {
    res.status(400).json({ error: "Password change not available" })
    return
  }

  const valid = await bcrypt.compare(currentPassword, agent.passwordHash)
  if (!valid) {
    res.status(401).json({ error: "Current password is incorrect" })
    return
  }

  const passwordHash = await bcrypt.hash(newPassword, 12)
  await prisma.aplAgent.update({
    where: { id: agentId },
    data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
  })

  res.json({ success: true })
})

router.post("/first-password-change", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { newPassword } = req.body

  if (!newPassword) {
    res.status(400).json({ error: "newPassword is required" })
    return
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" })
    return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
  if (!agent) {
    res.status(404).json({ error: "Agent not found" })
    return
  }

  const passwordHash = await bcrypt.hash(newPassword, 12)
  await prisma.aplAgent.update({
    where: { id: agentId },
    data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
  })

  res.json({ success: true })
})

// ─── Rep services for referrals ─────────────────────────────────────
// Mirrors the property flow: create goes LIVE immediately (KYC-verified
// referrals only), edits re-enter review with an audit trail, deletes are
// hard deletes with owner notification. Consent checkbox required on create.

// GET /api/agent/services/categories - category tree for rep service forms
router.get("/services/categories", authenticate, resolveAplAgentId, async (_req: Request, res: Response) => {
  try {
    const categories = await prisma.serviceCategory.findMany({
      orderBy: { name: "asc" },
      include: { children: { orderBy: { name: "asc" } } },
    })
    res.json({ categories: categories.filter((c) => !c.parentId) })
  } catch (error) {
    console.error("[AGENT/SERVICES]", "Categories error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/agent/referrals/:id/services - Create service for a referred user
router.post(
  "/referrals/:id/services",
  authenticate,
  resolveAplAgentId,
  rateLimitMiddleware({ max: 10, windowMs: 60 * 60 * 1000, name: "agent-create-service" }),
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true, email: true, firstName: true, lastName: true, kycStatus: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    if (referral.kycStatus !== "VERIFIED") {
      return res.status(403).json({ error: "Referred user must have KYC verified to create listings" })
    }
    if (req.body.ownerConsent !== true) {
      return res.status(400).json({ error: "Owner consent confirmation is required" })
    }

    const { categoryId, title, description, price, currency, pricePeriod, location, city, region, images } = req.body
    if (!categoryId || !title || !description) {
      return res.status(400).json({ error: "categoryId, title, and description are required" })
    }
    const category = await prisma.serviceCategory.findUnique({ where: { id: String(categoryId) }, select: { id: true } })
    if (!category) {
      return res.status(400).json({ error: "Invalid categoryId" })
    }

    const service = await prisma.serviceListing.create({
      data: {
        userId: referral.id,
        categoryId: category.id,
        title,
        description,
        price: price != null ? parseFloat(price) : undefined,
        currency: currency || "KES",
        pricePeriod: pricePeriod || "TOTAL",
        location,
        city,
        region,
        images: Array.isArray(images) ? images : [],
        moderationStatus: "APPROVED",
        status: "ACTIVE",
      },
    })

    try {
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "New Service Created by Your Representative",
        message: `Your All Property Link representative created a new service "${title}" on your behalf.`,
        link: "/dashboard/services",
      })
      if (referral.email) {
        await sendListingCreatedByRepEmail({
          to: referral.email,
          userFirstName: referral.firstName,
          listingTitle: title,
          listingUrl: `${config.frontendUrl}/dashboard/services`,
        })
      }
    } catch (e) {
      console.error("[AGENT/CREATE_SERVICE]", "Notification error:", e)
    }

    res.status(201).json({ service })
  }
)

// GET /api/agent/referrals/:id/services/:serviceId - Single referral service
router.get(
  "/referrals/:id/services/:serviceId",
  authenticate,
  resolveAplAgentId,
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const serviceId = String(req.params.serviceId)

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    const service = await prisma.serviceListing.findFirst({
      where: { id: serviceId, userId: referral.id },
      include: { category: { select: { id: true, name: true, slug: true } } },
    })
    if (!service) {
      return res.status(404).json({ error: "Service listing not found" })
    }
    res.json({ service })
  }
)

// PATCH /api/agent/referrals/:id/services/:serviceId - Edit referral's service
router.patch(
  "/referrals/:id/services/:serviceId",
  authenticate,
  resolveAplAgentId,
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const serviceId = String(req.params.serviceId)

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true, email: true, firstName: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing || existing.userId !== referral.id) {
      return res.status(404).json({ error: "Service listing not found" })
    }

    const { categoryId, title, description, price, currency, pricePeriod, location, city, region, images } = req.body
    const data: Record<string, unknown> = {}
    if (categoryId !== undefined) {
      const category = await prisma.serviceCategory.findUnique({ where: { id: String(categoryId) }, select: { id: true } })
      if (!category) {
        return res.status(400).json({ error: "Invalid categoryId" })
      }
      data.categoryId = category.id
    }
    if (title !== undefined) data.title = title
    if (description !== undefined) data.description = description
    if (price !== undefined) data.price = parseFloat(price)
    if (currency !== undefined) data.currency = currency
    if (pricePeriod !== undefined) data.pricePeriod = pricePeriod
    if (location !== undefined) data.location = location
    if (city !== undefined) data.city = city
    if (region !== undefined) data.region = region
    if (images !== undefined) data.images = images
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: "No fields to update" })
    }
    // Phase 5 (2026-09): no approval — rep edits stay live like all edits.

    const service = await prisma.serviceListing.update({ where: { id: serviceId }, data })

    try {
      await prisma.auditLog.create({
        data: {
          action: "SERVICE_REP_EDIT",
          entityType: "SERVICE_LISTING",
          entityId: serviceId,
          ipAddress: req.ip || null,
          userId: req.user!.userId,
        },
      })
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "Service updated by your representative",
        message: `Your All Property Link representative updated "${existing.title}".`,
        link: "/dashboard/services",
      })
    } catch (e) {
      console.error("[AGENT/EDIT_SERVICE]", "Audit/notification error:", e)
    }

    res.json({ service })
  }
)

// DELETE /api/agent/referrals/:id/services/:serviceId - Delete referral's service
router.delete(
  "/referrals/:id/services/:serviceId",
  authenticate,
  resolveAplAgentId,
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const serviceId = String(req.params.serviceId)

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing || existing.userId !== referral.id) {
      return res.status(404).json({ error: "Service listing not found" })
    }

    await prisma.serviceListing.delete({ where: { id: serviceId } })

    try {
      await prisma.auditLog.create({
        data: {
          action: "SERVICE_REP_DELETE",
          entityType: "SERVICE_LISTING",
          entityId: serviceId,
          oldData: { title: existing.title } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId: req.user!.userId,
        },
      })
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "Service deleted by your representative",
        message: `Your All Property Link representative deleted "${existing.title}".`,
        link: "/dashboard/services",
      })
    } catch (e) {
      console.error("[AGENT/DELETE_SERVICE]", "Audit/notification error:", e)
    }

    res.json({ success: true })
  }
)

export default router