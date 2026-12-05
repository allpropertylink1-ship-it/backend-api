import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { buildPropertyWhere } from "../lib/property-filters"
import { buildShelfClause } from "./services"

const router = Router()

/** Base visibility filter shared by every public service shelf. */
const serviceBase = {
  moderationStatus: "APPROVED",
  status: "ACTIVE",
  deletedAt: null,
} as const

/**
 * Public, site-wide listing totals for the homepage social-proof stats.
 *
 * These are catalogue-wide counts, deliberately independent of the homepage
 * rotation shelves (which only ever hold a small, rotating subset) and of any
 * pagination limits. "Properties" counts every live listing across all types
 * and purposes (LAND, short-term stays included); fundis/providers count every
 * live listing on each service shelf.
 */
router.get("/", async (_req: Request, res: Response) => {
  try {
    const [properties, fundis, providers] = await Promise.all([
      prisma.property.count({ where: buildPropertyWhere({}) as any }),
      // Same shelf clause as the public /api/services list, so the count
      // matches what a visitor can actually browse (BOTH-typed shelves
      // count on both rails).
      prisma.serviceListing.count({
        where: { ...serviceBase, ...(buildShelfClause("FUNDI") ?? {}) } as any,
      }),
      prisma.serviceListing.count({
        where: { ...serviceBase, ...(buildShelfClause("SERVICE_PROVIDER") ?? {}) } as any,
      }),
    ])
    res.json({ properties, fundis, providers })
  } catch (error) {
    console.error(
      "[STATS]",
      "Failed to load platform totals:",
      error instanceof Error ? error.message : error,
    )
    res.json({ properties: 0, fundis: 0, providers: 0 })
  }
})

export default router
