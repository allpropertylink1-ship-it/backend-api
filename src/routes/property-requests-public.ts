import { Router, Request, Response } from "express"
import { Prisma } from "@prisma/client"
import { prisma } from "../lib/prisma"
import { cacheGetResponse } from "../middleware/cache"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import {
  REQUEST_PROPERTY_TYPES,
  REQUEST_LISTING_PURPOSES,
} from "../lib/property-request-fields"

/**
 * Public property request reads (no login, no cookies read).
 * Only the two exact GET handlers are cached. Do not mount cache middleware on
 * the prefix: member/admin routes live under different prefixes and must never
 * be cached.
 */

const router = Router()

const PUBLIC_REQUEST_SELECT = {
  id: true,
  slug: true,
  title: true,
  description: true,
  propertyType: true,
  listingPurpose: true,
  subType: true,
  pricePeriod: true,
  minPrice: true,
  maxPrice: true,
  currency: true,
  city: true,
  region: true,
  neighbourhood: true,
  country: true,
  bedrooms: true,
  bathrooms: true,
  plotSize: true,
  plotSizeUnit: true,
  features: true,
  status: true,
  expiresAt: true,
  viewCount: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { responses: { where: { hiddenAt: null } } } },
} satisfies Prisma.PropertyRequestSelect

type PublicRequestRow = Prisma.PropertyRequestGetPayload<{ select: typeof PUBLIC_REQUEST_SELECT }>

function shapePublic(row: PublicRequestRow) {
  const { _count, ...rest } = row
  return { ...rest, responseCount: _count.responses }
}

function queryText(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === "string" ? raw.trim() : ""
}

function parseNumber(value: string): { ok: true; value: number | null } | { ok: false } {
  if (value === "") return { ok: true, value: null }
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return { ok: false }
  return { ok: true, value: n }
}

const publicLimiter = rateLimitMiddleware({ max: 120, windowMs: 60_000, name: "property-requests-public" })

router.get(
  "/",
  publicLimiter,
  cacheGetResponse({ ttl: 30 }),
  async (req: Request, res: Response) => {
    try {
      const type = queryText(req.query.type).toUpperCase()
      const purpose = queryText(req.query.purpose).toUpperCase()
      const city = queryText(req.query.city)
      const search = queryText(req.query.search)
      const minPriceParsed = parseNumber(queryText(req.query.minPrice))
      const maxPriceParsed = parseNumber(queryText(req.query.maxPrice))
      const bedroomsParsed = parseNumber(queryText(req.query.bedrooms))
      const rawPage = queryText(req.query.page)
      const rawLimit = queryText(req.query.limit)

      if (type && !(REQUEST_PROPERTY_TYPES as readonly string[]).includes(type)) {
        res.status(400).json({ error: `Invalid filter "type". Use one of: ${REQUEST_PROPERTY_TYPES.join(", ")}.` })
        return
      }
      if (purpose && !(REQUEST_LISTING_PURPOSES as readonly string[]).includes(purpose)) {
        res.status(400).json({ error: `Invalid filter "purpose". Use one of: ${REQUEST_LISTING_PURPOSES.join(", ")}.` })
        return
      }
      if (!minPriceParsed.ok || !maxPriceParsed.ok) {
        res.status(400).json({ error: 'Invalid price filter. "minPrice" and "maxPrice" must be numbers of 0 or more.' })
        return
      }
      if (!bedroomsParsed.ok || (bedroomsParsed.value !== null && !Number.isInteger(bedroomsParsed.value))) {
        res.status(400).json({ error: 'Invalid filter "bedrooms": must be a whole number of 0 or more.' })
        return
      }
      const pageNum = rawPage ? Number(rawPage) : 1
      if (!Number.isFinite(pageNum) || !Number.isInteger(pageNum) || pageNum < 1) {
        res.status(400).json({ error: 'Invalid filter "page": must be a positive whole number.' })
        return
      }
      const limitNum = rawLimit ? Number(rawLimit) : 12
      if (!Number.isFinite(limitNum) || !Number.isInteger(limitNum) || limitNum < 1) {
        res.status(400).json({ error: 'Invalid filter "limit": must be a positive whole number.' })
        return
      }
      const page = pageNum
      const limit = Math.min(50, limitNum)

      const where: Prisma.PropertyRequestWhereInput = {
        status: "OPEN",
        hiddenAt: null,
        expiresAt: { gt: new Date() },
      }
      if (type) where.propertyType = type as Prisma.PropertyRequestWhereInput["propertyType"]
      if (purpose) where.listingPurpose = purpose as Prisma.PropertyRequestWhereInput["listingPurpose"]
      if (city) where.city = { equals: city, mode: "insensitive" }
      if (minPriceParsed.value !== null || maxPriceParsed.value !== null) {
        where.maxPrice = {
          ...(minPriceParsed.value !== null ? { gte: minPriceParsed.value } : {}),
          ...(maxPriceParsed.value !== null ? { lte: maxPriceParsed.value } : {}),
        }
      }
      if (bedroomsParsed.value !== null) where.bedrooms = { gte: bedroomsParsed.value }
      if (search) {
        where.OR = [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
          { city: { contains: search, mode: "insensitive" } },
          { neighbourhood: { contains: search, mode: "insensitive" } },
        ]
      }

      const [rows, total] = await Promise.all([
        prisma.propertyRequest.findMany({
          where,
          select: PUBLIC_REQUEST_SELECT,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.propertyRequest.count({ where }),
      ])

      res.json({
        requests: rows.map(shapePublic),
        pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
      })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS/PUBLIC]", "List error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.get(
  "/:slug",
  publicLimiter,
  cacheGetResponse({ ttl: 30 }),
  async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || "").trim()
      if (!slug) {
        res.status(404).json({ error: "Request not found" })
        return
      }
      const row = await prisma.propertyRequest.findFirst({
        where: { slug, status: "OPEN", hiddenAt: null, expiresAt: { gt: new Date() } },
        select: PUBLIC_REQUEST_SELECT,
      })
      if (!row) {
        res.status(404).json({ error: "Request not found" })
        return
      }
      // Fire-and-forget view count; no cache eviction needed (not a sort key).
      void prisma.propertyRequest.update({ where: { id: row.id }, data: { viewCount: { increment: 1 } } }).catch(() => {})
      res.json({ request: shapePublic(row) })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS/PUBLIC]", "Detail error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

export default router
