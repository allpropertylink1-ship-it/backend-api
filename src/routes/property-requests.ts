import { Router, Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rejectRep } from "../middleware/persona"
import { rateLimitMiddleware, rateLimitUser } from "../middleware/rate-limit"
import { rateLimit as rateLimitFn } from "../lib/rate-limiter"
import { requireAccountState, checkParticipantActive } from "../lib/account-guard"
import {
  sanitizeRequestFields,
  formatListingPriceText,
  type RequestFieldsBase,
} from "../lib/property-request-fields"
import {
  requestMatchFailures,
  validateRequestText,
  type RequestLike,
  type PropertyLike,
} from "../lib/request-matcher"
import { slugify } from "../lib/slug"
import { invalidateCache } from "../lib/cache-invalidate"
import { createNotification } from "../services/notification"
import { sendPush } from "../services/push"
import { sendRequestResponseEmail, sendRequestMessageEmail } from "../services/email"
import { shouldDeliverPaid } from "../lib/user-notification-prefs"
import { config } from "../config"

/**
 * Member property request routes. Mounted at /api/my/property-requests.
 * Never cached (see middleware/cache-headers.ts).
 */

const router = Router()

const OPEN_REQUEST_LIMIT = 3
const REQUEST_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000
const MAX_RESPONSES_PER_RESPONDER = 3
const MAX_RESPONSES_PER_REQUEST = 20
const MAX_THREAD_MESSAGES = 200

function memberOnly(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.authMethod !== "user") {
    res.status(403).json({ error: "Property requests require a member account" })
    return
  }
  next()
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002"
}

async function uniqueRequestSlug(title: string): Promise<string> {
  const base = slugify(title) || "request"
  let candidate = base
  let n = 2
  while (await prisma.propertyRequest.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    candidate = `${base}-${n}`
    n += 1
  }
  return candidate
}

function effectiveStatus(request: { status: string; expiresAt: Date }): "OPEN" | "CLOSED" | "EXPIRED" {
  if (request.status === "OPEN" && request.expiresAt.getTime() <= Date.now()) return "EXPIRED"
  return request.status as "OPEN" | "CLOSED" | "EXPIRED"
}

function fullName(user: { firstName?: string | null; lastName?: string | null } | null | undefined): string {
  return [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "A member"
}

const createIpLimit = rateLimitMiddleware({ max: 20, windowMs: 60 * 60 * 1000, name: "property-request-create-ip" })
const createHourLimit = rateLimitUser({ max: 5, windowMs: 60 * 60 * 1000, name: "property-request-create-hour" })
const createDayLimit = rateLimitUser({ max: 15, windowMs: 24 * 60 * 60 * 1000, name: "property-request-create-day" })
const editLimit = rateLimitUser({ max: 20, windowMs: 60 * 60 * 1000, name: "property-request-edit" })
const closeLimit = rateLimitUser({ max: 30, windowMs: 60 * 60 * 1000, name: "property-request-close" })
const respondLimit = rateLimitUser({ max: 20, windowMs: 60 * 60 * 1000, name: "property-request-respond" })
const withdrawLimit = rateLimitUser({ max: 20, windowMs: 60 * 60 * 1000, name: "property-request-withdraw" })
const messageLimit = rateLimitUser({ max: 60, windowMs: 60 * 60 * 1000, name: "property-request-message" })
const reportLimit = rateLimitUser({ max: 10, windowMs: 60 * 60 * 1000, name: "property-request-report" })

// ---------------------------------------------------------------------------
// Create / list mine / edit / close
// ---------------------------------------------------------------------------

router.post(
  "/",
  authenticate,
  memberOnly,
  rejectRep,
  createIpLimit,
  createHourLimit,
  createDayLimit,
  requireAccountState({ requireType: true }),
  async (req: Request, res: Response) => {
    try {
      const parsed = sanitizeRequestFields(req.body)
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: parsed.code, fields: parsed.fields })
        return
      }
      const userId = req.user!.userId
      const openCount = await prisma.propertyRequest.count({
        where: { userId, status: "OPEN", expiresAt: { gt: new Date() } },
      })
      if (openCount >= OPEN_REQUEST_LIMIT) {
        res.status(400).json({
          error: `You can have up to ${OPEN_REQUEST_LIMIT} open requests at a time.`,
          code: "OPEN_REQUEST_LIMIT",
        })
        return
      }
      const slug = await uniqueRequestSlug(parsed.data.title)
      const request = await prisma.propertyRequest.create({
        data: {
          ...parsed.data,
          slug,
          userId,
          expiresAt: new Date(Date.now() + REQUEST_EXPIRY_MS),
        },
      })
      try { await invalidateCache("propertyRequests") } catch {}
      res.status(201).json({ request })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Create error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.get("/mine", authenticate, memberOnly, rejectRep, async (req: Request, res: Response) => {
  try {
    const rows = await prisma.propertyRequest.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { responses: { where: { hiddenAt: null } } } },
      },
    })
    const requests = rows.map((row) => {
      const { _count, ...rest } = row
      return { ...rest, status: effectiveStatus(row), responseCount: _count.responses }
    })
    res.json({ requests, total: requests.length })
  } catch (error) {
    console.error("[PROPERTY-REQUESTS]", "Mine error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch(
  "/:id",
  authenticate,
  memberOnly,
  rejectRep,
  editLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id)
      const existing = await prisma.propertyRequest.findUnique({ where: { id } })
      if (!existing || existing.hiddenAt) {
        res.status(404).json({ error: "Request not found" })
        return
      }
      if (existing.userId !== req.user!.userId) {
        res.status(403).json({ error: "You can only edit your own request." })
        return
      }
      if (existing.status !== "OPEN") {
        res.status(409).json({ error: "Only open requests can be edited.", code: "REQUEST_NOT_OPEN" })
        return
      }
      if (existing.expiresAt.getTime() <= Date.now()) {
        res.status(409).json({ error: "This request has expired.", code: "REQUEST_EXPIRED" })
        return
      }
      const parsed = sanitizeRequestFields(req.body, existing as unknown as RequestFieldsBase)
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: parsed.code, fields: parsed.fields })
        return
      }
      const request = await prisma.propertyRequest.update({ where: { id }, data: parsed.data })
      try { await invalidateCache("propertyRequests") } catch {}
      res.json({ request })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Edit error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.post(
  "/:id/close",
  authenticate,
  memberOnly,
  rejectRep,
  closeLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id)
      const existing = await prisma.propertyRequest.findUnique({ where: { id } })
      if (!existing || existing.hiddenAt) {
        res.status(404).json({ error: "Request not found" })
        return
      }
      if (existing.userId !== req.user!.userId) {
        res.status(403).json({ error: "You can only close your own request." })
        return
      }
      if (existing.status !== "OPEN") {
        res.status(409).json({ error: "This request is not open.", code: "REQUEST_NOT_OPEN" })
        return
      }
      const request = await prisma.propertyRequest.update({
        where: { id },
        data: { status: "CLOSED", closedAt: new Date() },
      })
      try { await invalidateCache("propertyRequests") } catch {}
      res.json({ request })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Close error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// ---------------------------------------------------------------------------
// Replies (responses)
// ---------------------------------------------------------------------------

router.post(
  "/:id/responses",
  authenticate,
  memberOnly,
  rejectRep,
  respondLimit,
  requireAccountState({ types: ["PROPERTY_OWNER", "AGENT"], requireKyc: true }),
  async (req: Request, res: Response) => {
    try {
      const requestId = String(req.params.id)
      const userId = req.user!.userId
      const request = await prisma.propertyRequest.findUnique({ where: { id: requestId } })
      if (!request || request.hiddenAt) {
        res.status(404).json({ error: "Request not found" })
        return
      }
      if (request.status !== "OPEN") {
        res.status(409).json({ error: "This request is closed.", code: "REQUEST_NOT_OPEN" })
        return
      }
      if (request.expiresAt.getTime() <= Date.now()) {
        res.status(409).json({ error: "This request has expired.", code: "REQUEST_EXPIRED" })
        return
      }
      if (request.userId === userId) {
        res.status(403).json({ error: "You cannot reply to your own request.", code: "OWN_REQUEST" })
        return
      }
      const requesterActive = await checkParticipantActive(request.userId)
      if (!requesterActive.ok) {
        res.status(403).json({ error: requesterActive.error, code: requesterActive.code })
        return
      }

      const propertyId = typeof req.body?.propertyId === "string" ? req.body.propertyId.trim() : ""
      if (!propertyId) {
        res.status(400).json({ error: "propertyId is required." })
        return
      }
      const listing = await prisma.property.findUnique({
        where: { id: propertyId },
        include: { units: true },
      })
      if (
        !listing ||
        listing.agentId !== userId ||
        listing.deletedAt ||
        !listing.isPublished ||
        listing.moderationStatus !== "APPROVED" ||
        listing.status !== "AVAILABLE"
      ) {
        res.status(403).json({
          error: "You can only reply with your own live listing.",
          code: "LISTING_NOT_ELIGIBLE",
        })
        return
      }

      const failures = requestMatchFailures(
        request as unknown as RequestLike,
        listing as unknown as PropertyLike,
      )
      if (failures.length > 0) {
        res.status(409).json({
          error: "Listing does not match this request",
          code: "LISTING_DOES_NOT_MATCH",
          fields: failures,
        })
        return
      }

      let note: string | null = null
      if (req.body?.message !== undefined && req.body?.message !== null) {
        if (typeof req.body.message !== "string") {
          res.status(400).json({ error: "message must be text." })
          return
        }
        const trimmed = req.body.message.trim()
        if (trimmed) {
          const check = validateRequestText(trimmed, { allowContact: true, maxLength: 500 })
          if (!check.ok) {
            res.status(400).json({ error: check.error, code: check.code })
            return
          }
          note = trimmed
        }
      }

      const duplicate = await prisma.propertyRequestResponse.findUnique({
        where: { requestId_propertyId: { requestId, propertyId } },
        select: { id: true },
      })
      if (duplicate) {
        res.status(409).json({ error: "You already replied with this listing.", code: "ALREADY_REPLIED" })
        return
      }

      const [byResponder, onRequest] = await Promise.all([
        prisma.propertyRequestResponse.count({
          where: { requestId, responderId: userId, hiddenAt: null },
        }),
        prisma.propertyRequestResponse.count({
          where: { requestId, hiddenAt: null },
        }),
      ])
      if (byResponder >= MAX_RESPONSES_PER_RESPONDER) {
        res.status(409).json({
          error: `You can reply up to ${MAX_RESPONSES_PER_RESPONDER} times to one request.`,
          code: "RESPONSE_LIMIT_RESPONDER",
        })
        return
      }
      if (onRequest >= MAX_RESPONSES_PER_REQUEST) {
        res.status(409).json({
          error: "This request has reached the maximum number of replies.",
          code: "RESPONSE_LIMIT_REQUEST",
        })
        return
      }

      const response = await prisma.propertyRequestResponse.create({
        data: {
          requestId,
          responderId: userId,
          propertyId: listing.id,
          listingTitle: listing.title,
          listingSlug: listing.slug,
          listingCity: listing.city,
          listingPriceText: formatListingPriceText(listing.price, listing.pricePeriod, listing.currency),
          message: note,
        },
      })
      try { await invalidateCache("propertyRequests") } catch {}

      // Reply notice: always sent to the requester by their normal channels for
      // reply notices. It is NOT a match alert and does not use ListingMatchAlert.
      void (async () => {
        try {
          const [requester, responder] = await Promise.all([
            prisma.user.findUnique({
              where: { id: request.userId },
              select: { id: true, firstName: true, email: true, primaryUserType: true, userTypes: true },
            }),
            prisma.user.findUnique({
              where: { id: userId },
              select: { firstName: true, lastName: true },
            }),
          ])
          if (!requester) return
          const responderName = fullName(responder)
          const link = `/dashboard/requests/${request.id}`
          await createNotification({
            userId: requester.id,
            type: "REQUEST_RESPONSE",
            title: "New reply to your request",
            message: `${responderName} replied with "${listing.title}".`,
            link,
          })
          void sendPush(requester.id, "New reply to your request", `${responderName} replied with "${listing.title}".`, {
            type: "REQUEST_RESPONSE",
            requestId: request.id,
            responseId: response.id,
          }).catch(() => {})
          if (
            requester.email &&
            await shouldDeliverPaid({ userId: requester.id, user: requester, group: "PROPERTY_REQUESTS", channel: "email" })
          ) {
            void sendRequestResponseEmail({
              to: requester.email,
              firstName: requester.firstName,
              requestTitle: request.title,
              responderName,
              propertyTitle: listing.title,
              note,
              link: `${config.frontendUrl}${link}`,
            }).catch(() => {})
          }
        } catch (e) {
          console.error("[PROPERTY-REQUESTS]", "Reply notify error:", e instanceof Error ? e.message : e)
        }
      })()

      res.status(201).json({ response })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Respond error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.get("/:id/responses", authenticate, memberOnly, rejectRep, async (req: Request, res: Response) => {
  try {
    const requestId = String(req.params.id)
    const userId = req.user!.userId
    const request = await prisma.propertyRequest.findUnique({ where: { id: requestId } })
    if (!request || request.hiddenAt) {
      res.status(404).json({ error: "Request not found" })
      return
    }
    const isOwner = request.userId === userId
    const where = isOwner
      ? { requestId, hiddenAt: null }
      : { requestId, responderId: userId, hiddenAt: null }
    const rows = await prisma.propertyRequestResponse.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        property: { include: { units: true } },
        _count: { select: { messages: { where: { senderId: { not: userId }, readAt: null, hiddenAt: null } } } },
      },
    })
    if (!isOwner && rows.length === 0) {
      res.status(403).json({ error: "You can only view your own replies." })
      return
    }
    const responses = rows.map((row) => {
      const { property, _count, ...rest } = row
      const failures = property
        ? requestMatchFailures(request as unknown as RequestLike, property as unknown as PropertyLike)
        : null
      return {
        id: rest.id,
        requestId: rest.requestId,
        responderId: rest.responderId,
        propertyId: rest.propertyId,
        listingTitle: rest.listingTitle,
        listingSlug: rest.listingSlug,
        listingCity: rest.listingCity,
        listingPriceText: rest.listingPriceText,
        propertyType: property?.propertyType ?? null,
        coverImage: property?.coverImage ?? null,
        message: rest.message,
        createdAt: rest.createdAt,
        unreadCount: _count.messages,
        stillMatches: failures ? failures.length === 0 : false,
        listingRemoved: rest.propertyId === null,
      }
    })
    res.json({
      responses,
      request: {
        id: request.id,
        title: request.title,
        status: effectiveStatus(request),
        expiresAt: request.expiresAt,
      },
    })
  } catch (error) {
    console.error("[PROPERTY-REQUESTS]", "List replies error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete(
  "/:id/responses/:responseId",
  authenticate,
  memberOnly,
  rejectRep,
  withdrawLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const requestId = String(req.params.id)
      const responseId = String(req.params.responseId)
      const userId = req.user!.userId
      const response = await prisma.propertyRequestResponse.findUnique({ where: { id: responseId } })
      if (!response || response.requestId !== requestId || response.hiddenAt) {
        res.status(404).json({ error: "Reply not found" })
        return
      }
      if (response.responderId !== userId) {
        res.status(403).json({ error: "You can only withdraw your own reply." })
        return
      }
      await prisma.propertyRequestResponse.delete({ where: { id: responseId } })
      try { await invalidateCache("propertyRequests") } catch {}
      res.json({ success: true })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Withdraw error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

async function loadThread(responseId: string, userId: string) {
  const response = await prisma.propertyRequestResponse.findUnique({
    where: { id: responseId },
    include: {
      request: { select: { id: true, title: true, userId: true, status: true, expiresAt: true, hiddenAt: true } },
    },
  })
  if (!response || response.hiddenAt || response.request.hiddenAt) {
    return { error: "not_found" as const }
  }
  const isOwner = response.request.userId === userId
  const isResponder = response.responderId === userId
  if (!isOwner && !isResponder) return { error: "forbidden" as const }
  const expired = response.request.status === "OPEN" && response.request.expiresAt.getTime() <= Date.now()
  const requestOpen = response.request.status === "OPEN" && !expired
  const readOnly = response.propertyId === null || !requestOpen
  return {
    response,
    request: response.request,
    isOwner,
    requestOpen,
    readOnly,
    otherId: isOwner ? response.responderId : response.request.userId,
  }
}

router.get("/responses/:responseId/messages", authenticate, memberOnly, rejectRep, async (req: Request, res: Response) => {
  try {
    const responseId = String(req.params.responseId)
    const userId = req.user!.userId
    const thread = await loadThread(responseId, userId)
    if ("error" in thread) {
      res.status(thread.error === "not_found" ? 404 : 403).json({
        error: thread.error === "not_found" ? "Thread not found" : "You cannot view this thread.",
      })
      return
    }
    const messages = await prisma.propertyRequestMessage.findMany({
      where: { responseId, hiddenAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, responseId: true, senderId: true, body: true, readAt: true, createdAt: true },
    })
    await prisma.propertyRequestMessage.updateMany({
      where: { responseId, senderId: { not: userId }, readAt: null, hiddenAt: null },
      data: { readAt: new Date() },
    })
    res.json({
      messages,
      readOnly: thread.readOnly,
      listingRemoved: thread.response.propertyId === null,
      response: {
        id: thread.response.id,
        requestId: thread.response.requestId,
        responderId: thread.response.responderId,
        propertyId: thread.response.propertyId,
        listingTitle: thread.response.listingTitle,
        listingSlug: thread.response.listingSlug,
        listingCity: thread.response.listingCity,
        listingPriceText: thread.response.listingPriceText,
        message: thread.response.message,
        createdAt: thread.response.createdAt,
      },
      request: {
        id: thread.request.id,
        title: thread.request.title,
        status: effectiveStatus(thread.request as { status: string; expiresAt: Date }),
      },
    })
  } catch (error) {
    console.error("[PROPERTY-REQUESTS]", "Thread read error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post(
  "/responses/:responseId/messages",
  authenticate,
  memberOnly,
  rejectRep,
  messageLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const responseId = String(req.params.responseId)
      const userId = req.user!.userId
      const thread = await loadThread(responseId, userId)
      if ("error" in thread) {
        res.status(thread.error === "not_found" ? 404 : 403).json({
          error: thread.error === "not_found" ? "Thread not found" : "You cannot post in this thread.",
        })
        return
      }
      if (thread.response.propertyId === null) {
        res.status(409).json({
          error: "The listing was removed. This thread is read-only.",
          code: "THREAD_READ_ONLY",
        })
        return
      }
      if (!thread.requestOpen) {
        res.status(409).json({
          error: "This request is closed. The thread is read-only.",
          code: "REQUEST_NOT_OPEN",
        })
        return
      }
      const otherActive = await checkParticipantActive(thread.otherId)
      if (!otherActive.ok) {
        res.status(403).json({ error: otherActive.error, code: otherActive.code })
        return
      }

      // Per-response burst limit: 10 messages per minute.
      const burst = await rateLimitFn(`response:${responseId}`, {
        max: 10,
        windowMs: 60_000,
        key: "property-request-message-response",
      })
      if (!burst.allowed) {
        res.setHeader("X-RateLimit-Remaining", burst.remaining)
        res.status(429).json({ error: "Too many requests. Please try again later." })
        return
      }

      const count = await prisma.propertyRequestMessage.count({ where: { responseId } })
      if (count >= MAX_THREAD_MESSAGES) {
        res.status(409).json({
          error: "This thread is full. Start a new reply to continue.",
          code: "THREAD_FULL",
        })
        return
      }

      if (typeof req.body?.body !== "string") {
        res.status(400).json({ error: "Message text is required." })
        return
      }
      const text = req.body.body.trim()
      const check = validateRequestText(text, { allowContact: true, maxLength: 2000, minLength: 1 })
      if (!check.ok) {
        res.status(400).json({ error: check.error, code: check.code })
        return
      }

      // senderId comes from the token only. Ignore any senderId in the body.
      const message = await prisma.propertyRequestMessage.create({
        data: { responseId, senderId: userId, body: text },
        select: { id: true, responseId: true, senderId: true, body: true, readAt: true, createdAt: true },
      })

      void (async () => {
        try {
          const [other, sender] = await Promise.all([
            prisma.user.findUnique({
              where: { id: thread.otherId },
              select: { id: true, firstName: true, email: true, primaryUserType: true, userTypes: true },
            }),
            prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }),
          ])
          if (!other) return
          const senderName = fullName(sender)
          const link = `/dashboard/requests/${thread.request.id}?response=${responseId}`
          const preview = text.length > 160 ? text.slice(0, 160) + "..." : text
          await createNotification({
            userId: other.id,
            type: "REQUEST_MESSAGE",
            title: "New message on your request",
            message: `${senderName}: ${preview}`,
            link,
          })
          void sendPush(other.id, "New message on your request", `${senderName}: ${preview}`, {
            type: "REQUEST_MESSAGE",
            requestId: thread.request.id,
            responseId,
          }).catch(() => {})
          if (
            other.email &&
            await shouldDeliverPaid({ userId: other.id, user: other, group: "PROPERTY_REQUESTS", channel: "email" })
          ) {
            void sendRequestMessageEmail({
              to: other.email,
              firstName: other.firstName,
              senderName,
              requestTitle: thread.request.title,
              message: text,
              link: `${config.frontendUrl}${link}`,
            }).catch(() => {})
          }
        } catch (e) {
          console.error("[PROPERTY-REQUESTS]", "Message notify error:", e instanceof Error ? e.message : e)
        }
      })()

      res.status(201).json({ message })
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Thread write error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

function parseReason(req: Request, res: Response): string | null {
  const raw = typeof req.body?.reason === "string" ? req.body.reason.trim() : ""
  const check = validateRequestText(raw, { allowContact: true, minLength: 3, maxLength: 500 })
  if (!check.ok) {
    res.status(400).json({ error: check.error, code: check.code })
    return null
  }
  return raw
}

router.post(
  "/:id/report",
  authenticate,
  memberOnly,
  rejectRep,
  reportLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const request = await prisma.propertyRequest.findUnique({
        where: { id: String(req.params.id) },
        select: { id: true, userId: true, hiddenAt: true },
      })
      if (!request || request.hiddenAt) {
        res.status(404).json({ error: "Request not found" })
        return
      }
      if (request.userId === req.user!.userId) {
        res.status(403).json({ error: "You cannot report your own request.", code: "OWN_REQUEST" })
        return
      }
      const reason = parseReason(req, res)
      if (!reason) return
      try {
        const report = await prisma.propertyRequestReport.create({
          data: {
            targetType: "REQUEST",
            targetId: request.id,
            requestId: request.id,
            reporterId: req.user!.userId,
            reason,
          },
        })
        res.status(201).json({ report })
      } catch (error) {
        if (isUniqueViolation(error)) {
          res.status(409).json({ error: "You already reported this.", code: "ALREADY_REPORTED" })
          return
        }
        throw error
      }
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Report request error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.post(
  "/responses/:responseId/report",
  authenticate,
  memberOnly,
  rejectRep,
  reportLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const response = await prisma.propertyRequestResponse.findUnique({
        where: { id: String(req.params.responseId) },
        include: { request: { select: { id: true, userId: true, hiddenAt: true } } },
      })
      if (!response || response.hiddenAt || response.request.hiddenAt) {
        res.status(404).json({ error: "Reply not found" })
        return
      }
      if (response.responderId === req.user!.userId) {
        res.status(403).json({ error: "You cannot report your own reply.", code: "OWN_REPLY" })
        return
      }
      if (response.request.userId !== req.user!.userId) {
        res.status(403).json({ error: "Only the requester can report a reply." })
        return
      }
      const reason = parseReason(req, res)
      if (!reason) return
      try {
        const report = await prisma.propertyRequestReport.create({
          data: {
            targetType: "RESPONSE",
            targetId: response.id,
            requestId: response.requestId,
            responseId: response.id,
            reporterId: req.user!.userId,
            reason,
          },
        })
        res.status(201).json({ report })
      } catch (error) {
        if (isUniqueViolation(error)) {
          res.status(409).json({ error: "You already reported this.", code: "ALREADY_REPORTED" })
          return
        }
        throw error
      }
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Report reply error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.post(
  "/messages/:messageId/report",
  authenticate,
  memberOnly,
  rejectRep,
  reportLimit,
  requireAccountState(),
  async (req: Request, res: Response) => {
    try {
      const message = await prisma.propertyRequestMessage.findUnique({
        where: { id: String(req.params.messageId) },
        include: {
          response: {
            select: {
              id: true,
              requestId: true,
              responderId: true,
              hiddenAt: true,
              request: { select: { id: true, userId: true, hiddenAt: true } },
            },
          },
        },
      })
      if (!message || message.hiddenAt || message.response.hiddenAt || message.response.request.hiddenAt) {
        res.status(404).json({ error: "Message not found" })
        return
      }
      const userId = req.user!.userId
      const isParticipant =
        message.response.request.userId === userId || message.response.responderId === userId
      if (!isParticipant) {
        res.status(403).json({ error: "Only thread participants can report a message." })
        return
      }
      if (message.senderId === userId) {
        res.status(403).json({ error: "You cannot report your own message.", code: "OWN_MESSAGE" })
        return
      }
      const reason = parseReason(req, res)
      if (!reason) return
      try {
        const report = await prisma.propertyRequestReport.create({
          data: {
            targetType: "MESSAGE",
            targetId: message.id,
            requestId: message.response.requestId,
            responseId: message.responseId,
            messageId: message.id,
            reporterId: userId,
            reason,
          },
        })
        res.status(201).json({ report })
      } catch (error) {
        if (isUniqueViolation(error)) {
          res.status(409).json({ error: "You already reported this.", code: "ALREADY_REPORTED" })
          return
        }
        throw error
      }
    } catch (error) {
      console.error("[PROPERTY-REQUESTS]", "Report message error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

export default router
