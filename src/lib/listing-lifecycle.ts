import { prisma } from "./prisma"
import { Prisma } from "@prisma/client"
import { slugifyCity } from "./slug"
import { invalidateCache } from "./cache-invalidate"
import { notifySoldForFavorites } from "./saved-alerts"
import { invalidateSavedSearchMatchesForProperty } from "./saved-search-matcher"
import { sendPush } from "../services/push"
import { shouldDeliverPaid } from "./user-notification-prefs"
import { featureFlagStore } from "./feature-flags"
import { config } from "../config"

export type ListingLevel = "BUILDING" | "UNIT"

export interface MarkNoLongerAvailableOptions {
  propertyId: string
  level: ListingLevel
  status: "SOLD" | "RENTED"
  unitId?: string
  actor: { userId: string | null; isAdmin?: boolean; isRep?: boolean }
}

export interface DeactivateOptions {
  propertyId: string
  actor: { userId: string | null; isAdmin?: boolean; isRep?: boolean }
  reason?: string
}

export interface ReactivateOptions {
  propertyId: string
  actor: { userId: string | null; isAdmin?: boolean; isRep?: boolean }
}

export interface ReactivateFromSoldOptions {
  propertyId: string
  actor: { userId: string | null; isAdmin?: boolean; isRep?: boolean }
}

/**
 * Check if the lifecycle filter feature flag is enabled.
 */
async function isLifecycleFilterEnabled(): Promise<boolean> {
  const flag = await featureFlagStore.findByKey("listing_lifecycle_filter")
  return flag?.enabled === true
}

/**
 * Mark a listing (or unit) as no longer available.
 * - BUILDING level: marks the whole property SOLD/RENTED; cascades to all units.
 * - UNIT level: marks a single unit; if it was the last available unit, auto-transitions the building.
 */
export async function markNoLongerAvailable(opts: MarkNoLongerAvailableOptions): Promise<void> {
  const { propertyId, level, status, unitId, actor } = opts
  const filterEnabled = await isLifecycleFilterEnabled()

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    include: {
      units: { select: { id: true, status: true, availableUnits: true } },
      agent: { select: { id: true, email: true, primaryUserType: true, userTypes: true } },
    },
  })
  if (!property || property.deletedAt) {
    throw new Error("Property not found")
  }

  const isAdmin = actor.isAdmin === true
  const isOwner = property.agentId === actor.userId
  const isRep = !isOwner && !isAdmin && actor.isRep === true
  if (!isOwner && !isAdmin && !isRep) {
    throw new Error("Not authorized")
  }

  const now = new Date()
  const isRent = status === "RENTED"

  if (level === "BUILDING") {
    // Building-level mark: whole property + all units
    await prisma.$transaction(async (tx) => {
      await tx.property.update({
        where: { id: propertyId },
        data: {
          status,
          soldAt: now,
          isPublished: true,
        },
      })

      // Cascade to all units
      if (property.units.length > 0) {
        await tx.propertyUnit.updateMany({
          where: { propertyId },
          data: { status, soldAt: now, availableUnits: 0 },
        })
      }
    })
  } else if (level === "UNIT" && unitId) {
    // Unit-level mark
    const unit = property.units.find((u) => u.id === unitId)
    if (!unit) throw new Error("Unit not found")

    await prisma.$transaction(async (tx) => {
      await tx.propertyUnit.update({
        where: { id: unitId },
        data: { status, soldAt: new Date(), availableUnits: 0 },
      })

      // If this was the last available unit, auto-transition the building
      const remainingAvailable = property.units.filter(
        (u) => u.id !== unitId && u.status === "AVAILABLE"
      ).length
      if (remainingAvailable === 0) {
        await tx.property.update({
          where: { id: propertyId },
          data: {
            status,
            soldAt: new Date(),
            isPublished: true,
          },
        })
      }
    })
  }

  // Invalidate saved-search matches so unavailable listings stop matching
  await invalidateSavedSearchMatchesForProperty(propertyId)

  // Invalidate caches
  if (filterEnabled) {
    try { await invalidateCache("properties", "properties:*") } catch {}
  }

  // Notify savers (building-level only; unit marks while building stays available don't spam)
  if (level === "BUILDING" || (level === "UNIT" && property.units.filter((u) => u.status === "AVAILABLE").length === 1)) {
    await notifySoldForFavorites({
      propertyId,
      title: property.title,
      status,
    })
  }

  // Audit log
  try {
    await prisma.auditLog.create({
      data: {
        action: "PROPERTY_STATUS_CHANGE",
        entityType: "PROPERTY",
        entityId: propertyId,
        newData: { level, status, unitId: unitId ?? null } as unknown as Prisma.InputJsonValue,
        ipAddress: null,
        userId: actor.userId,
      },
    })
  } catch {}

  // Commission tie-in: stamp any linked pending PaymentClaim(s) so the admin
  // review flow (accept/modify/reject in routes/admin/claims.ts) can process
  // the commission for this sale. Best-effort — never blocks the status change.
  try {
    const linkedClaims = await prisma.paymentClaim.findMany({
      where: { propertyId, status: "PENDING" },
      select: { id: true, amount: true, aplAgentId: true, agentNotes: true },
    })
    for (const claim of linkedClaims) {
      await prisma.paymentClaim.update({
        where: { id: claim.id },
        data: {
          agentNotes: claim.agentNotes
            ? `${claim.agentNotes}\n[External sale: ${status} at ${now.toISOString()}]`
            : `[External sale: ${status} at ${now.toISOString()}]`,
        },
      })
    }
    if (linkedClaims.length > 0) {
      await prisma.auditLog.create({
        data: {
          action: "PROPERTY_SOLD_COMMISSION_NOTE",
          entityType: "PROPERTY",
          entityId: propertyId,
          newData: {
            status,
            claimCount: linkedClaims.length,
            claimIds: linkedClaims.map((c) => c.id),
            stampedAt: now.toISOString(),
          } as unknown as Prisma.InputJsonValue,
          ipAddress: null,
          userId: actor.userId,
        },
      })
    }
  } catch {}

  // Owner-sold push notification (best-effort).
  try {
    if (property.agentId) {
      await sendPush(property.agentId, `Listing ${status.toLowerCase()}`, `"${property.title}" is now ${status.toLowerCase()}.`, {
        propertyId,
        status,
        type: status === "SOLD" ? "LISTING_SOLD" : "LISTING_RENTED",
      })
    }
  } catch {}

  // Owner in-app notification + email (best-effort — never breaks the status change).
  try {
    const owner = property.agent
    if (!owner) return
    const statusLabel = status === "SOLD" ? "LISTING_SOLD" : "LISTING_RENTED"
    const verb = status === "SOLD" ? "sold" : "rented out"

    await prisma.notification.create({
      data: {
        userId: owner.id,
        type: statusLabel as "LISTING_SOLD" | "LISTING_RENTED",
        title: status === "SOLD" ? "Your listing has been sold" : "Your listing has been rented",
        message: `"${property.title}" has been marked as ${status}.`,
        link: "/dashboard/listings",
      },
    })

    if (owner.email) {
      const allowsEmail = await shouldDeliverPaid({
        userId: owner.id,
        user: owner,
        group: "LISTING_LIFECYCLE",
        channel: "email",
      })
      if (allowsEmail) {
        const { sendMemberVerdictEmail } = await import("../services/email")
        await sendMemberVerdictEmail({
          to: owner.email,
          headline: `Your listing was ${verb}`,
          body: `"${property.title}" has been marked as ${statusLabel} and is no longer available on All Property Link.`,
          link: `${config.frontendUrl}/dashboard/listings`,
          ctaLabel: "View dashboard",
        })
      }
    }
  } catch {}
}

/**
 * Deactivate a listing (owner hides it from the site).
 */
export async function deactivateListing(opts: DeactivateOptions): Promise<void> {
  const { propertyId, actor } = opts

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    include: { agent: { select: { id: true } } },
  })
  if (!property || property.deletedAt) throw new Error("Property not found")

  const isAdmin = actor.isAdmin === true
  const isOwner = property.agentId === actor.userId
  const isRep = !isOwner && !isAdmin && actor.isRep === true
  if (!isOwner && !isAdmin && !isRep) throw new Error("Not authorized")

  await prisma.property.update({
    where: { id: propertyId },
    data: { isPublished: false, inactiveAt: new Date(), deactivationReason: opts.reason ?? null },
  })

  // Invalidate saved-search matches so unavailable listings stop matching
  await invalidateSavedSearchMatchesForProperty(propertyId)

  try { await invalidateCache("properties", "properties:*") } catch {}

  // Audit
  try {
    await prisma.auditLog.create({
      data: {
        action: "PROPERTY_DEACTIVATE",
        entityType: "PROPERTY",
        entityId: propertyId,
        ipAddress: null,
        userId: actor.userId,
      },
    })
  } catch {}
}

/**
 * Reactivate a deactivated listing.
 */
export async function reactivateListing(opts: ReactivateOptions): Promise<void> {
  const { propertyId, actor } = opts

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    include: { agent: { select: { id: true } } },
  })
  if (!property || property.deletedAt) throw new Error("Property not found")

  const isAdmin = actor.isAdmin === true
  const isOwner = property.agentId === actor.userId
  const isRep = !isOwner && !isAdmin && actor.isRep === true
  if (!isOwner && !isAdmin && !isRep) throw new Error("Not authorized")

  await prisma.property.update({
    where: { id: propertyId },
    data: { isPublished: true, inactiveAt: null },
  })

  try { await invalidateCache("properties", "properties:*") } catch {}

  // Audit
  try {
    await prisma.auditLog.create({
      data: {
        action: "PROPERTY_REACTIVATE",
        entityType: "PROPERTY",
        entityId: propertyId,
        ipAddress: null,
        userId: actor.userId,
      },
    })
  } catch {}
}

/**
 * Un-sell / relist: move a SOLD/RENTED listing back to AVAILABLE when a sale
 * falls through. Keeps isPublished: true, clears soldAt, resets the
 * availability ladder via resetAvailabilityLadder.
 */
export async function reactivateFromSold(opts: ReactivateFromSoldOptions): Promise<void> {
  const { propertyId, actor } = opts

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    include: { agent: { select: { id: true } } },
  })
  if (!property || property.deletedAt) throw new Error("Property not found")

  const isAdmin = actor.isAdmin === true
  const isOwner = property.agentId === actor.userId
  const isRep = !isOwner && !isAdmin && actor.isRep === true
  if (!isOwner && !isAdmin && !isRep) throw new Error("Not authorized")

  await prisma.property.update({
    where: { id: propertyId },
    data: {
      status: "AVAILABLE",
      soldAt: null,
      isPublished: true,
    },
  })

  await resetAvailabilityLadder(propertyId)

  try { await invalidateCache("properties", "properties:*") } catch {}

  // Audit
  try {
    await prisma.auditLog.create({
      data: {
        action: "PROPERTY_STATUS_CHANGE",
        entityType: "PROPERTY",
        entityId: propertyId,
        newData: { from: property.status, to: "AVAILABLE", reason: "sale_fell_through" } as unknown as Prisma.InputJsonValue,
        ipAddress: null,
        userId: actor.userId,
      },
    })
  } catch {}
}

/**
 * Reset the availability check ladder when owner/rep edits the listing.
 */
export async function resetAvailabilityLadder(propertyId: string): Promise<void> {
  await prisma.property.update({
    where: { id: propertyId },
    data: {
      availabilityCheckCount: 0,
      availabilityLastConfirmedAt: new Date(),
      availabilityUnconfirmed: false,
    },
  })
}

/**
 * Build the archive URL for a property (used in emails/WhatsApp).
 */
export function propertyArchiveUrl(property: { city: string; slug: string; propertyType: string }): string {
  const base = (property.propertyType || "").toUpperCase() === "LAND" ? "/land" : "/properties"
  return `${base}/${slugifyCity(property.city)}/${property.slug}`
}

/**
 * Build the public archive URL for a property (used in emails/WhatsApp for sold listings).
 */
export function propertyPublicUrl(property: { city: string; slug: string; propertyType: string }, baseUrl: string): string {
  const base = (property.propertyType || "").toUpperCase() === "LAND" ? "/land" : "/properties"
  return `${baseUrl}${base}/${slugifyCity(property.city)}/${property.slug}`
}

/**
 * Check if a property is considered "available" for public listings.
 */
export function isPropertyPubliclyAvailable(property: { status: string; deletedAt: Date | null; moderationStatus: string; isPublished: boolean }): boolean {
  return (
    property.deletedAt === null &&
    property.moderationStatus === "APPROVED" &&
    property.isPublished === true &&
    property.status === "AVAILABLE"
  )
}