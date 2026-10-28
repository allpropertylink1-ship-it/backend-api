import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../../lib/prisma"
import { Prisma } from "@prisma/client"
import { authenticate } from "../../middleware/auth"
import { resolveAplAgentId } from "../../middleware/agent"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import { uniqueSlug } from "../../lib/slug"
import { propertyCreateSchema, SUB_TYPES, type PropertyCreateInput } from "../../lib/validations"
import { invalidateCache } from "../../lib/cache-invalidate"
import { getUploadsDir } from "../../lib/uploads"
import { runSavedSearchMatch } from "../../lib/saved-search-matcher"
import { notifyPriceDropForFavorites, notifyRemovalForFavorites } from "../../lib/saved-alerts"
import { getNotificationPolicy, resolveChannelDecision, resolveUserCategory } from "../../lib/notification-policy"
import { createNotification } from "../../services/notification"
import { sendListingCreatedByRepEmail } from "../../services/email"
import { userIssues, listingIssues } from "../../lib/issues"
import { config } from "../../config"
import { allowedCategoryIdsForUser, countActiveServiceListings, isValidCoverRef, normalizeCategoryIds, resolveCategoryIds, sanitizeShelfPrices, SINGLE_LISTING_LIMIT_CODE, withCategories } from "../services"

const router = Router()

async function unlinkRepFileIfOrphan(fileUrl: string | null | undefined, excludeId: string): Promise<void> {
  if (!fileUrl || typeof fileUrl !== "string" || !fileUrl.startsWith("/uploads/properties/")) return
  try {
    const referencedCover = await prisma.property.findFirst({
      where: { id: { not: excludeId }, coverImage: fileUrl },
      select: { id: true },
    })
    if (referencedCover) return
    const candidates = await prisma.property.findMany({
      where: { id: { not: excludeId } },
      select: { images: true },
    })
    for (const row of candidates) {
      const imgs = (row.images as unknown as string[]) || []
      if (Array.isArray(imgs) && imgs.includes(fileUrl)) return
    }
    const uploadsDir = getUploadsDir()
    const relative = fileUrl.replace(/^\/uploads\//, "")
    const filePath = path.join(uploadsDir, relative)
    const resolved = path.resolve(filePath)
    const propertiesDir = path.resolve(path.join(uploadsDir, "properties"))
    if (!resolved.startsWith(propertiesDir)) return
    try { if (fs.existsSync(resolved)) fs.unlinkSync(resolved) } catch {}
    const ext = path.extname(resolved)
    const baseWithoutExt = resolved.slice(0, -ext.length)
    const thumb = `${baseWithoutExt}-thumb${ext}`
    try { if (fs.existsSync(thumb)) fs.unlinkSync(thumb) } catch {}
    const altExt = ext === ".webp" ? ".jpg" : ext === ".jpg" ? ".webp" : null
    if (altExt) {
      const altThumb = `${baseWithoutExt}-thumb${altExt}`
      try { if (fs.existsSync(altThumb)) fs.unlinkSync(altThumb) } catch {}
    }
  } catch {
    // best-effort never fail
  }
}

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
        unit: { select: { configuration: true, label: true } },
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
        where: { deletedAt: null },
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
  // Recycle bin view: ?deleted=1 lists soft-deleted only; default hides them.
  const deletedOnly = (req.query.deleted as string) === "1"
  const listingFilter = deletedOnly ? { not: null } : null

  const referral = await prisma.user.findFirst({
    where: { id: referralId, aplAgentId: agentId },
    select: {
      id: true, firstName: true, lastName: true, email: true, phone: true,
      category: true, kycStatus: true, accountStatus: true, createdAt: true,
      properties: {
        where: { deletedAt: listingFilter },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, title: true, slug: true, price: true, currency: true,
          propertyType: true, city: true, status: true, moderationStatus: true,
          images: true, createdAt: true, deletedAt: true,
          hasMultipleUnits: true,
          units: { select: { id: true, configuration: true, price: true, bedrooms: true } },
        },
      },
      serviceListings: {
        where: { deletedAt: listingFilter },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, title: true, price: true, currency: true, city: true,
          status: true, moderationStatus: true, images: true, createdAt: true,
          deletedAt: true, category: { select: { id: true, name: true } },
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
      hasMultipleUnits: true, unitMixDescription: true,
      units: { orderBy: { createdAt: "asc" } },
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
      "hasMultipleUnits", "unitMixDescription",
    ] as const
    const data: Record<string, unknown> = {}
    for (const key of EDITABLE) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (data.hasMultipleUnits !== undefined && typeof data.hasMultipleUnits !== "boolean") {
      const v = String(data.hasMultipleUnits).toLowerCase()
      data.hasMultipleUnits = v === "true" || v === "1"
    }
    // Per-configuration units replace (full replace when key present).
    const rawUnits = (req.body as Record<string, unknown>).units
    let unitsPatch: Record<string, unknown>[] | null = null
    if (rawUnits !== undefined) {
      if (!Array.isArray(rawUnits)) {
        return res.status(400).json({ error: "Units must be an array" })
      }
      unitsPatch = rawUnits as Record<string, unknown>[]
      if (unitsPatch.length > 20) {
        return res.status(400).json({ error: "Maximum 20 unit configurations allowed" })
      }
      const type = (data.propertyType as string) ?? existing.propertyType
      const allowed = (SUB_TYPES[type] || []).map((s) => s.value)
      for (const u of unitsPatch) {
        if (!u.configuration || !allowed.includes(String(u.configuration))) {
          return res.status(400).json({ error: "Invalid unit configuration" })
        }
      }
      if (data.hasMultipleUnits === true && unitsPatch.length === 0) {
        return res.status(400).json({ error: "Add at least one unit configuration when multiple units is enabled" })
      }
    }
    if (Object.keys(data).length === 0 && unitsPatch === null) {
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

    let property: unknown
    if (unitsPatch !== null) {
      const toCreate = unitsPatch.map((u) => ({
        configuration: String(u.configuration),
        label: typeof u.label === "string" && u.label.trim() ? u.label.trim() : undefined,
        bedrooms: u.bedrooms != null && u.bedrooms !== "" ? parseInt(String(u.bedrooms)) : undefined,
        bathrooms: u.bathrooms != null && u.bathrooms !== "" ? parseInt(String(u.bathrooms)) : undefined,
        area: u.area != null && u.area !== "" ? parseInt(String(u.area)) : undefined,
        price: u.price != null && u.price !== "" ? parseFloat(String(u.price)) : undefined,
        pricePeriod: typeof u.pricePeriod === "string" ? u.pricePeriod as never : undefined,
        listingPurpose: typeof u.listingPurpose === "string" ? u.listingPurpose as never : undefined,
        features: Array.isArray(u.features) ? u.features : [],
        images: Array.isArray(u.images) ? u.images : undefined,
        totalUnits: u.totalUnits != null && u.totalUnits !== "" ? parseInt(String(u.totalUnits)) : undefined,
        availableUnits: u.availableUnits != null && u.availableUnits !== "" ? parseInt(String(u.availableUnits)) : undefined,
        status: typeof u.status === "string" ? u.status as never : undefined,
      }))
      if (data.price === undefined) {
        const prices = toCreate
          .map((u) => (typeof u.price === "number" ? u.price : NaN))
          .filter((n: number) => Number.isFinite(n) && n > 0)
        if (prices.length > 0) data.price = Math.min(...prices)
      }
      property = await prisma.$transaction(async (tx) => {
        const upd = Object.keys(data).length > 0
          ? await tx.property.update({ where: { id: propertyId }, data })
          : await tx.property.findUnique({ where: { id: propertyId } })
        await tx.propertyUnit.deleteMany({ where: { propertyId } })
        if (toCreate.length > 0) {
          await tx.propertyUnit.createMany({ data: toCreate.map((u) => ({ ...u, propertyId })) })
        }
        return upd
      })
    } else {
      property = await prisma.property.update({ where: { id: propertyId }, data })
    }

    try { await invalidateCache("properties", "properties:*") } catch { /* best-effort */ }

    // Favorites alerts: snapshot price BEFORE (received above) and compare
    // against the final headline after the commit — rep edits recompute
    // headline = min(unit price) when units change, so a drop from a unit
    // change is caught here too.
    if (data.price !== undefined || unitsPatch !== null) {
      try {
        const after = await prisma.property.findUnique({ where: { id: propertyId }, select: { price: true } })
        await notifyPriceDropForFavorites({
          propertyId,
          oldPrice: (existing as { price?: Prisma.Decimal | null }).price ?? null,
          newPrice: after?.price ?? null,
        })
      } catch (e) {
        console.error("[AGENT/EDIT_PROPERTY]", "Price-drop notify error:", e)
      }
    }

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

    try { await invalidateCache("properties", "properties:*") } catch { /* best-effort */ }

    // Favorites alerts: anyone who shortlisted this listing learns it's gone.
    void notifyRemovalForFavorites({ propertyId, title: existing.title })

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

// POST /api/agent/referrals/:id/properties/:propertyId/restore - Undo a
// soft-delete while the row still exists (3-day recycle bin window).
router.post(
  "/referrals/:id/properties/:propertyId/restore",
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
      where: { id: propertyId, agentId: referral.id },
      select: { id: true, deletedAt: true },
    })
    if (!existing || !existing.deletedAt) {
      return res.status(404).json({ error: "Deleted property not found" })
    }

    await prisma.property.update({ where: { id: propertyId }, data: { deletedAt: null } })
    try { await invalidateCache("properties", "properties:*") } catch { /* best-effort */ }

    res.json({ success: true })
  }
)

// POST /api/agent/referrals/:id/properties/:propertyId/purge - Permanent,
// irreversible delete on behalf of a referred user. Requires a prior
// soft-delete (3-day recycle bin), exact-title confirmation, and explicit
// owner consent. Claims survive nulled + stamped; one minimal
// PROPERTY_PURGE tombstone is kept; purged slugs are reserved forever.
router.post(
  "/referrals/:id/properties/:propertyId/purge",
  authenticate,
  resolveAplAgentId,
  rateLimitMiddleware({ max: 5, windowMs: 60 * 60 * 1000, name: "rep-property-purge" }),
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const propertyId = String(req.params.propertyId)
    const body = (req.body || {}) as Record<string, unknown>

    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: agentId, deletedAt: null },
      select: { id: true },
    })
    if (!referral) {
      return res.status(404).json({ error: "Referred user not found" })
    }
    const existing = await prisma.property.findFirst({
      where: { id: propertyId, agentId: referral.id },
    })
    if (!existing) {
      return res.status(404).json({ error: "Property not found" })
    }
    if (!existing.deletedAt) {
      return res.status(400).json({ error: "Listing must be deleted first — it enters a 3-day recycle bin before permanent purge" })
    }
    if (body.ownerConsent !== true) {
      return res.status(400).json({ error: "Owner consent confirmation is required" })
    }
    if (typeof body.confirmTitle !== "string" || body.confirmTitle !== existing.title) {
      return res.status(400).json({ error: "confirmTitle must exactly match the listing title" })
    }

    const images = (Array.isArray(existing.images) ? (existing.images as unknown as string[]) : []) || []
    const coverImage = (existing as unknown as { coverImage: string | null }).coverImage ?? null
    const imageCount = images.length + (coverImage && !images.includes(coverImage) ? 1 : 0)

    await prisma.$transaction(async (tx) => {
      const linkedClaims = await tx.paymentClaim.findMany({
        where: { propertyId },
        select: { id: true, agentNotes: true },
      })
      for (const claim of linkedClaims) {
        const stamp = `[Purged listing "${existing.title}" (${existing.city})]`
        await tx.paymentClaim.update({
          where: { id: claim.id },
          data: { agentNotes: claim.agentNotes ? `${claim.agentNotes}\n${stamp}` : stamp },
        })
      }
      await tx.review.deleteMany({ where: { targetType: "PROPERTY", targetId: propertyId } })
      await tx.property.delete({ where: { id: propertyId } })
      try {
        await tx.purgedSlug.create({ data: { slug: existing.slug, listingType: "PROPERTY" } })
      } catch {
        // already reserved — idempotent
      }
      await tx.auditLog.create({
        data: {
          action: "PROPERTY_PURGE",
          entityType: "PROPERTY",
          entityId: propertyId,
          newData: {
            titleHash: crypto.createHash("sha256").update(existing.title).digest("hex"),
            imageCount,
            purgedBy: req.user!.userId,
            isRep: true,
          } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId: req.user!.userId,
        },
      })
    })

    try {
      const urls = Array.from(new Set([...images, coverImage].filter((u): u is string => typeof u === "string")))
      for (const url of urls) {
        try { await unlinkRepFileIfOrphan(url, propertyId) } catch {}
      }
    } catch {}
    try { await invalidateCache("properties", "properties:*") } catch { /* best-effort */ }

    try {
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "Listing permanently deleted",
        message: `Your All Property Link representative permanently deleted "${existing.title}". This cannot be undone. Backup copies expire with retention.`,
        link: "/dashboard/listings",
      })
    } catch (e) {
      console.error("[AGENT/PURGE_PROPERTY]", "Notification error:", e)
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
      select: { id: true, email: true, firstName: true, lastName: true, kycStatus: true, primaryUserType: true, userTypes: true },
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

    // Headline falls back to the cheapest unit when the rep leaves it blank.
    const repUnitPrices = (data.units ?? [])
      .map((u) => (typeof u.price === "number" ? u.price : NaN))
      .filter((n) => Number.isFinite(n) && n > 0)
    const repHeadlinePrice = data.price != null
      ? data.price
      : repUnitPrices.length > 0 ? Math.min(...repUnitPrices) : undefined

    // 4. Create property - goes LIVE immediately
    const property = await prisma.property.create({
      data: {
        slug: await uniqueSlug(data.title),
        title: data.title,
        description: data.description,
        price: repHeadlinePrice,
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
        coverImage: data.coverImage,
        latitude: data.latitude,
        longitude: data.longitude,
        hasMultipleUnits: data.hasMultipleUnits === true,
        unitMixDescription: data.unitMixDescription || undefined,
        units: data.units !== undefined && data.units.length > 0 ? {
          create: data.units.map((u) => ({
            configuration: u.configuration,
            label: u.label || undefined,
            floor: u.floor ?? undefined,
            bedrooms: u.bedrooms ?? undefined,
            bathrooms: u.bathrooms ?? undefined,
            area: u.area ?? undefined,
            areaUnit: u.areaUnit === "SQFT" ? "SQFT" : undefined,
            price: u.price ?? undefined,
            pricePeriod: u.pricePeriod || undefined,
            listingPurpose: u.listingPurpose || undefined,
            features: u.features || [],
            images: u.images || undefined,
            totalUnits: u.totalUnits ?? undefined,
            availableUnits: u.availableUnits ?? undefined,
            status: u.status || undefined,
          })),
        } : undefined,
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

      // Email notification (admin channel policy master gate: email blocked for
      // the referral's category = no listing-created email either).
      if (referral.email) {
        const channelPolicy = await getNotificationPolicy()
        const allowsEmail = resolveChannelDecision(channelPolicy, resolveUserCategory(referral.primaryUserType, referral.userTypes), "email")
        if (allowsEmail) {
          await sendListingCreatedByRepEmail({
            to: referral.email,
            userFirstName: referral.firstName,
            listingTitle: data.title,
            listingUrl: `${config.frontendUrl}/properties/${data.city.toLowerCase()}/${property.slug}`,
          })
        }
      }
    } catch (e) {
      console.error("[AGENT/CREATE_PROPERTY]", "Notification error:", e)
    }

    // Saved-search match alerts — fire-and-forget, rep-created listing.
    void runSavedSearchMatch(property.id, { source: "rep" })

    // Evict the cached public GETs so the new listing reaches the homepage
    // shelves on the next request instead of after the TTL ages out.
    try { await invalidateCache("properties", "properties:*") } catch { /* best-effort */ }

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

  if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    res.status(400).json({ error: "New password must contain uppercase, lowercase, and a number" })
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

  // Keep the linked User row in sync (admin reset already does this) so the
  // previous hash can never still open the user-login door.
  const linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agentId } })
  if (linkedUser) {
    await prisma.user.update({ where: { id: linkedUser.id }, data: { passwordHash } })
  }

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

  if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    res.status(400).json({ error: "Password must contain uppercase, lowercase, and a number" })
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

  // Keep the linked User row in sync (admin reset already does this) so the
  // previous hash can never still open the user-login door.
  const linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agentId } })
  if (linkedUser) {
    await prisma.user.update({ where: { id: linkedUser.id }, data: { passwordHash } })
  }

  res.json({ success: true })
})

// ─── Rep services for referrals ─────────────────────────────────────
// Mirrors the property flow: create goes LIVE immediately (KYC-verified
// referrals only), edits re-enter review with an audit trail, deletes are
// hard deletes with owner notification. Consent checkbox required on create.

// GET /api/agent/services/categories - category tree for rep service forms.
// ?referralId=<userId> filters the tree to the OWNER's specialties (the
// rep's own specialties never apply). Without it, returns the full tree.
// Private, no-store when filtered.
router.get("/services/categories", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  try {
    const categories = await prisma.serviceCategory.findMany({
      orderBy: { name: "asc" },
      include: { children: { orderBy: { name: "asc" } } },
    })
    const roots = categories.filter((c) => !c.parentId)
    const referralId = typeof req.query.referralId === "string" ? req.query.referralId : ""
    if (!referralId) {
      res.json({ categories: roots })
      return
    }
    const referral = await prisma.user.findFirst({
      where: { id: referralId, aplAgentId: req.user!.aplAgentId!, deletedAt: null },
      select: { id: true },
    })
    if (!referral) {
      res.status(404).json({ error: "Referred user not found" })
      return
    }
    const allowed = await allowedCategoryIdsForUser(referral.id)
    const filtered = roots.map((r) => ({
      ...r,
      children: (r as unknown as { children: { id: string }[] }).children.filter((ch) => allowed.has(ch.id)),
    })).filter((r) => allowed.has(r.id) || (r as unknown as { children: unknown[] }).children.length > 0)
    res.setHeader("Cache-Control", "private, no-store")
    res.json({ categories: filtered })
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
    // Single-listing plan: one ACTIVE listing per user (soft-deleted don't count).
    // Mirrors POST /api/services/create — reps cannot bypass it on behalf.
    if ((await countActiveServiceListings(referral.id)) >= 1) {
      return res.status(409).json({ error: "Owner already has an active service listing. Edit it instead of creating a new one.", code: SINGLE_LISTING_LIMIT_CODE })
    }

    const { title, description, price, pricePeriod, location, city, region, images } = req.body
    const shelfIds = normalizeCategoryIds(req.body as Record<string, unknown>)
    // Currency is always KES (no selector in UI).
    const shelfPrices = sanitizeShelfPrices((req.body as Record<string, unknown>).shelfPrices, shelfIds)
    const coverImage = isValidCoverRef((req.body as Record<string, unknown>).coverImage)
      ? ((req.body as Record<string, unknown>).coverImage as string)
      : undefined
    if (shelfIds.length === 0 || !title || !description) {
      return res.status(400).json({ error: "categoryId, title, and description are required" })
    }
    const found = await resolveCategoryIds(shelfIds)
    if (found.length !== shelfIds.length) {
      return res.status(400).json({ error: "Invalid categoryId" })
    }
    // Owner's specialties govern, not the rep's.
    const allowedOwner = await allowedCategoryIdsForUser(referral.id)
    if (allowedOwner.size > 0 && shelfIds.some((id) => !allowedOwner.has(id))) {
      return res.status(403).json({ error: "A selected category is outside the owner's selected specialties.", code: "CATEGORY_NOT_IN_SPECIALTY" })
    }

    const service = await prisma.serviceListing.create({
      data: {
        userId: referral.id,
        categoryId: shelfIds[0],
        title,
        description,
        price: price != null ? parseFloat(price as string) : undefined,
        currency: "KES",
        pricePeriod: pricePeriod || "TOTAL",
        shelfPrices: shelfPrices && shelfPrices.length > 0 ? shelfPrices : undefined,
        coverImage,
        location,
        city,
        region,
        images: Array.isArray(images) ? images : [],
        moderationStatus: "APPROVED",
        status: "ACTIVE",
        extraCategories: {
          create: shelfIds.slice(1).map((id) => ({ categoryId: id })),
        },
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

    try { await invalidateCache("services", "services:*") } catch { /* best-effort */ }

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
      include: {
        category: { select: { id: true, name: true, slug: true } },
        extraCategories: {
          select: { category: { select: { id: true, name: true, slug: true } } },
        },
      },
    })
    if (!service) {
      return res.status(404).json({ error: "Service listing not found" })
    }
    res.json({ service: withCategories(service as unknown as { category: unknown; extraCategories: { category: unknown }[] }) })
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
    if (!existing || existing.userId !== referral.id || (existing as unknown as { deletedAt: Date | null }).deletedAt) {
      return res.status(404).json({ error: "Service listing not found" })
    }

    const { title, description, price, pricePeriod, location, city, region, images } = req.body
    const data: Record<string, unknown> = {}
    const shelvesTouched =
      (req.body as Record<string, unknown>).categoryId !== undefined ||
      (req.body as Record<string, unknown>).categoryIds !== undefined
    let nextShelves: string[] | null = null
    let currentSet: string[] = []
    if (shelvesTouched) {
      nextShelves = normalizeCategoryIds(req.body as Record<string, unknown>)
      const current = await prisma.serviceListingCategory.findMany({
        where: { serviceListingId: serviceId },
        select: { categoryId: true },
      })
      currentSet = [existing.categoryId, ...current.map((c) => c.categoryId)].sort()
      // Grandfather unchanged shelves; guard only real changes against the OWNER's specialties.
      if (JSON.stringify([...nextShelves].sort()) !== JSON.stringify(currentSet)) {
        if (nextShelves.length === 0) {
          return res.status(400).json({ error: "At least one category is required" })
        }
        const found = await resolveCategoryIds(nextShelves)
        if (found.length !== nextShelves.length) {
          return res.status(400).json({ error: "Invalid categoryId" })
        }
        const allowedOwnerPatch = await allowedCategoryIdsForUser(referral.id)
        if (allowedOwnerPatch.size > 0 && nextShelves.some((id) => !allowedOwnerPatch.has(id))) {
          return res.status(403).json({ error: "A selected category is outside the owner's selected specialties.", code: "CATEGORY_NOT_IN_SPECIALTY" })
        }
        data.categoryId = nextShelves[0]
      } else {
        nextShelves = null
      }
    }
    if (title !== undefined) data.title = title
    if (description !== undefined) data.description = description
    if (price !== undefined) data.price = price ? parseFloat(price as string) : null
    data.currency = "KES"
    if (pricePeriod !== undefined) data.pricePeriod = pricePeriod
    if ((req.body as Record<string, unknown>).shelfPrices !== undefined) {
      let shelvesForPrices = nextShelves ?? currentSet
      if (shelvesForPrices.length === 0) {
        const current = await prisma.serviceListingCategory.findMany({
          where: { serviceListingId: serviceId },
          select: { categoryId: true },
        })
        shelvesForPrices = [existing.categoryId, ...current.map((c) => c.categoryId)]
      }
      data.shelfPrices = sanitizeShelfPrices((req.body as Record<string, unknown>).shelfPrices, shelvesForPrices) ?? []
    }
    if ((req.body as Record<string, unknown>).coverImage !== undefined) {
      data.coverImage = isValidCoverRef((req.body as Record<string, unknown>).coverImage)
        ? ((req.body as Record<string, unknown>).coverImage as string)
        : null
    }
    if (location !== undefined) data.location = location
    if (city !== undefined) data.city = city
    if (region !== undefined) data.region = region
    if (images !== undefined) data.images = images
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: "No fields to update" })
    }
    // Phase 5 (2026-09): no approval — rep edits stay live like all edits.

    const service = await prisma.$transaction(async (tx) => {
      await tx.serviceListing.update({ where: { id: serviceId }, data })
      if (nextShelves) {
        await tx.serviceListingCategory.deleteMany({ where: { serviceListingId: serviceId } })
        if (nextShelves.length > 1) {
          await tx.serviceListingCategory.createMany({
            data: nextShelves.slice(1).map((id) => ({ serviceListingId: serviceId, categoryId: id })),
            skipDuplicates: true,
          })
        }
      }
      return tx.serviceListing.findUnique({
        where: { id: serviceId },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          extraCategories: {
            select: { category: { select: { id: true, name: true, slug: true } } },
          },
        },
      })
    })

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

    res.json({ service: withCategories(service as unknown as { category: unknown; extraCategories: { category: unknown }[] }) })
  }
)

// DELETE /api/agent/referrals/:id/services/:serviceId - Soft-delete referral's service (day 0 of 3-day bin)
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
    if (!existing || existing.userId !== referral.id || (existing as unknown as { deletedAt: Date | null }).deletedAt) {
      return res.status(404).json({ error: "Service listing not found" })
    }

    await prisma.serviceListing.update({ where: { id: serviceId }, data: { deletedAt: new Date() } })
    try { await invalidateCache("services", "services:*") } catch { /* best-effort */ }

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

// POST /api/agent/referrals/:id/services/:serviceId/restore
router.post(
  "/referrals/:id/services/:serviceId/restore",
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
    if (!existing || existing.userId !== referral.id || !(existing as unknown as { deletedAt: Date | null }).deletedAt) {
      return res.status(404).json({ error: "Deleted service listing not found" })
    }
    // Single-listing plan: restoring must not create a 2nd active listing.
    if ((await countActiveServiceListings(referral.id)) >= 1) {
      return res.status(409).json({ error: "Owner already has an active service listing. Delete it before restoring another.", code: SINGLE_LISTING_LIMIT_CODE })
    }

    await prisma.serviceListing.update({ where: { id: serviceId }, data: { deletedAt: null } })
    try { await invalidateCache("services", "services:*") } catch { /* best-effort */ }

    res.json({ success: true })
  }
)

// POST /api/agent/referrals/:id/services/:serviceId/purge - Permanent delete
// on behalf. Requires prior soft-delete + exact title + owner consent.
router.post(
  "/referrals/:id/services/:serviceId/purge",
  authenticate,
  resolveAplAgentId,
  rateLimitMiddleware({ max: 5, windowMs: 60 * 60 * 1000, name: "rep-service-purge" }),
  async (req: Request, res: Response) => {
    const agentId = req.user!.aplAgentId!
    const referralId = String(req.params.id)
    const serviceId = String(req.params.serviceId)
    const body = (req.body || {}) as Record<string, unknown>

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
    if (!(existing as unknown as { deletedAt: Date | null }).deletedAt) {
      return res.status(400).json({ error: "Listing must be deleted first — it enters a 3-day recycle bin before permanent purge" })
    }
    if (body.ownerConsent !== true) {
      return res.status(400).json({ error: "Owner consent confirmation is required" })
    }
    if (typeof body.confirmTitle !== "string" || body.confirmTitle !== existing.title) {
      return res.status(400).json({ error: "confirmTitle must exactly match the listing title" })
    }

    const images = (Array.isArray(existing.images) ? (existing.images as unknown as string[]) : []) || []

    await prisma.$transaction(async (tx) => {
      await tx.review.deleteMany({ where: { targetType: "SERVICE_LISTING", targetId: serviceId } })
      await tx.serviceListing.delete({ where: { id: serviceId } })
      await tx.auditLog.create({
        data: {
          action: "SERVICE_PURGE",
          entityType: "SERVICE_LISTING",
          entityId: serviceId,
          newData: {
            titleHash: crypto.createHash("sha256").update(existing.title).digest("hex"),
            imageCount: images.length,
            purgedBy: req.user!.userId,
            isRep: true,
          } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId: req.user!.userId,
        },
      })
    })

    try {
      const urls = Array.from(new Set(images.filter((u): u is string => typeof u === "string" && u.startsWith("/uploads/services/"))))
      for (const url of urls) {
        const uploadsDir = getUploadsDir()
        const resolved = path.resolve(path.join(uploadsDir, url.replace(/^\/uploads\//, "")))
        const servicesDir = path.resolve(path.join(uploadsDir, "services"))
        if (!resolved.startsWith(servicesDir)) continue
        try { if (fs.existsSync(resolved)) fs.unlinkSync(resolved) } catch {}
      }
    } catch {}
    try { await invalidateCache("services", "services:*") } catch { /* best-effort */ }

    try {
      await createNotification({
        userId: referral.id,
        type: "SYSTEM",
        title: "Service permanently deleted",
        message: `Your All Property Link representative permanently deleted "${existing.title}". This cannot be undone. Backup copies expire with retention.`,
        link: "/dashboard/services",
      })
    } catch (e) {
      console.error("[AGENT/PURGE_SERVICE]", "Notification error:", e)
    }

    res.json({ success: true })
  }
)

export default router