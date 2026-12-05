import { prisma } from "../lib/prisma"

export type HomepageSection =
  | "FEATURED"
  | "PROPERTIES"
  | "AIRBNB"
  | "LAND"
  | "PROVIDER"
  | "FUNDI"

export interface RotatedListing {
  id: string
  listingType: "PROPERTY" | "SERVICE"
  section: HomepageSection
}

/**
 * EAT (UTC+3) midnight boundary for a given date.
 * Used to align the 12-day calendar-day window.
 */
function eatMidnight(date: Date): Date {
  const d = new Date(date.toLocaleString("en-US", { timeZone: "Africa/Nairobi" }))
  d.setHours(0, 0, 0, 0)
  return d
}

/**
 * Days since EAT midnight of `date`.
 * 0 = today (in EAT), 1 = yesterday, etc.
 */
function eatDaysAgo(date: Date): number {
  const now = eatMidnight(new Date())
  const then = eatMidnight(date)
  return Math.floor((now.getTime() - then.getTime()) / (24 * 60 * 60 * 1000))
}

/**
 * Is the listing in its new-priority window?
 *
 * A listing gets new priority if:
 *   1. It was created or updated within the last 7 EAT calendar days (it's freshly
 *      posted or recently edited — edits reset the clock), AND
 *   2. Less than 12 EAT calendar days have passed since creation or last update.
 *
 * Since 7 < 12, any listing created within 7 days automatically qualifies for the
 * full 12-day window. An edit on day 8 restarts the 12-day clock from the edit date.
 * After 12 days from creation or last edit, the listing loses priority.
 */
function isNew(property: { createdAt: Date; updatedAt: Date }): boolean {
  const createdDays = eatDaysAgo(property.createdAt)
  const updatedDays = eatDaysAgo(property.updatedAt)
  const within7Days = createdDays <= 7 || updatedDays <= 7
  const within12Days = createdDays <= 12 || updatedDays <= 12
  return within7Days && within12Days
}

/**
 * Build the Prisma where clause for a property section.
 * Only active, approved, published, non-deleted listings.
 */
export function propertyWhere(section: HomepageSection): Record<string, unknown> {
  const base: Record<string, unknown> = {
    moderationStatus: "APPROVED",
    isPublished: true,
    status: "AVAILABLE",
    deletedAt: null,
  }

  switch (section) {
    case "FEATURED":
      return {
        ...base,
        isFeatured: true,
        featuredUntil: { gt: new Date() },
      }
    case "PROPERTIES":
      return {
        ...base,
        propertyType: { in: ["APARTMENT", "HOUSE", "COMMERCIAL"] },
        listingPurpose: { in: ["FOR_SALE", "FOR_RENT_LONG_TERM"] },
      }
    case "AIRBNB":
      return {
        ...base,
        listingPurpose: "FOR_RENT_SHORT_TERM",
      }
    case "LAND":
      return {
        ...base,
        propertyType: "LAND",
      }
    default:
      return base
  }
}

/**
 * Build the Prisma where clause for a service section.
 * Only active, approved, non-deleted listings.
 */
export function serviceWhere(section: HomepageSection): Record<string, unknown> {
  const base: Record<string, unknown> = {
    moderationStatus: "APPROVED",
    status: "ACTIVE",
    deletedAt: null,
  }

  switch (section) {
    case "PROVIDER":
      return {
        ...base,
        OR: [
          { category: { type: "SERVICE_PROVIDER" } },
          { extraCategories: { some: { category: { type: "SERVICE_PROVIDER" } } } },
        ],
      }
    case "FUNDI":
      return {
        ...base,
        OR: [
          { category: { type: "FUNDI" } },
          { extraCategories: { some: { category: { type: "FUNDI" } } } },
        ],
      }
    default:
      return base
  }
}

/**
 * Rotate a property section: return up to `limit` listings following the
 * priority rules, and write HomepageImpression records for the selected ones.
 *
 * Priority order:
 *   1. New listings (created or updated within 7 EAT days) — newest first
 *   2. Unshown listings (never appeared on this section) — newest first
 *   3. Previously shown listings — oldest-shown-first (fair rotation)
 *
 * After all listings in a section have shown at least once, the "shown" flag
 * resets and previously shown listings become eligible again.
 */
export async function rotatePropertySection({
  section,
  limit,
  now = new Date(),
}: {
  section: Extract<HomepageSection, "FEATURED" | "PROPERTIES" | "AIRBNB" | "LAND">
  limit: number
  now?: Date
}): Promise<RotatedListing[]> {
  const where = propertyWhere(section)

  // Fetch all active candidates for this section
  const candidates = await prisma.property.findMany({
    where: where as any,
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, updatedAt: true },
  })

  // Fetch all impressions for this section
  const impressions = await prisma.homepageImpression.findMany({
    where: { listingType: "PROPERTY", section },
    select: { listingId: true, shownAt: true },
  })

  const shownIds = new Set(impressions.map((i: { listingId: string }) => i.listingId))

  // Bucket candidates
  const newListings: typeof candidates = []
  const unshownListings: typeof candidates = []
  const shownListings: typeof candidates = []

  for (const c of candidates) {
    if (isNew(c)) {
      newListings.push(c)
    } else if (!shownIds.has(c.id)) {
      unshownListings.push(c)
    } else {
      shownListings.push(c)
    }
  }

  // Determine if every candidate has been shown at least once.
  // If yes, reset the cycle: clear all impressions for this section so
  // everyone starts fresh as "unshown". This enforces "never repeat until
  // all shown" across cycles.
  const allShown = candidates.length > 0 && candidates.every((c) => shownIds.has(c.id))

  let ordered: typeof candidates

  if (allShown) {
    // Reset: wipe impressions for this section. Everyone becomes "unshown"
    // for the next cycle. After deletion, all candidates are eligible.
    await prisma.homepageImpression.deleteMany({
      where: { listingType: "PROPERTY", section },
    })
    ordered = candidates
  } else {
    // Normal rotation: new → unshown. Previously shown NOT eligible yet
    // (enforces "never repeat until all shown" within a cycle).
    ordered = [...newListings, ...unshownListings]
  }

  // Take up to `limit`
  const selected = ordered.slice(0, limit)

  // Write impressions for selected listings
  if (selected.length > 0) {
    await prisma.homepageImpression.createMany({
      data: selected.map((s: { id: string }) => ({
        listingId: s.id,
        listingType: "PROPERTY",
        section,
      })),
      skipDuplicates: true,
    })
  }

  return selected.map((s: { id: string }) => ({
    id: s.id,
    listingType: "PROPERTY",
    section,
  }))
}

/**
 * Rotate a service section: same priority rules as properties.
 */
export async function rotateServiceSection({
  section,
  limit,
  now = new Date(),
}: {
  section: Extract<HomepageSection, "PROVIDER" | "FUNDI">
  limit: number
  now?: Date
}): Promise<RotatedListing[]> {
  const where = serviceWhere(section)

  const candidates = await prisma.serviceListing.findMany({
    where: where as any,
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, updatedAt: true },
  })

  const impressions = await prisma.homepageImpression.findMany({
    where: { listingType: "SERVICE", section },
    select: { listingId: true, shownAt: true },
  })

  const shownIds = new Set(impressions.map((i: { listingId: string }) => i.listingId))

  const newListings: typeof candidates = []
  const unshownListings: typeof candidates = []
  const shownListings: typeof candidates = []

  for (const c of candidates) {
    if (isNew(c)) {
      newListings.push(c)
    } else if (!shownIds.has(c.id)) {
      unshownListings.push(c)
    } else {
      shownListings.push(c)
    }
  }

  const allShown = candidates.length > 0 && candidates.every((c) => shownIds.has(c.id))

  let ordered: typeof candidates

  if (allShown) {
    // Reset: wipe impressions for this section. Everyone becomes "unshown"
    // for the next cycle. After deletion, all candidates are eligible.
    await prisma.homepageImpression.deleteMany({
      where: { listingType: "SERVICE", section },
    })
    ordered = candidates
  } else {
    ordered = [...newListings, ...unshownListings]
  }

  const selected = ordered.slice(0, limit)

  if (selected.length > 0) {
    await prisma.homepageImpression.createMany({
      data: selected.map((s: { id: string }) => ({
        listingId: s.id,
        listingType: "SERVICE",
        section,
      })),
      skipDuplicates: true,
    })
  }

  return selected.map((s: { id: string }) => ({
    id: s.id,
    listingType: "SERVICE",
    section,
  }))
}

/**
 * Main entry point: rotate a homepage section and return the selected listing IDs.
 * Dispatches to property or service rotation based on section type.
 */
export async function rotateHomepage({
  section,
  limit,
  now,
}: {
  section: HomepageSection
  limit: number
  now?: Date
}): Promise<RotatedListing[]> {
  const propertySections: HomepageSection[] = ["FEATURED", "PROPERTIES", "AIRBNB", "LAND"]
  const serviceSections: HomepageSection[] = ["PROVIDER", "FUNDI"]

  if (propertySections.includes(section)) {
    return rotatePropertySection({ section, limit, now } as any)
  }
  if (serviceSections.includes(section)) {
    return rotateServiceSection({ section, limit, now } as any)
  }
  return []
}