import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest"
import request from "supertest"
import express from "express"
import cookieParser from "cookie-parser"
import jwt from "jsonwebtoken"
import crypto from "crypto"
import http from "http"
import { setupTestDatabase, teardownTestDatabase, cleanDatabase, prisma } from "./setup"

let app: express.Express
let server: http.Server | null = null
let clearMemCache: () => void
let testPrisma: typeof prisma

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET as string

let seq = 0
function nextId(prefix: string): string {
  seq += 1
  return `${prefix}-${seq}-${crypto.randomBytes(3).toString("hex")}`
}

function memberCookie(userId: string): string {
  const token = jwt.sign(
    { userId, email: `${userId}@test.local`, role: "APPLICANT", authMethod: "user" },
    ACCESS_SECRET,
  )
  return `access_token=${token}`
}

function adminCookie(adminId: string): string {
  const token = jwt.sign(
    { userId: adminId, adminId, email: `${adminId}@test.local`, role: "SUPER_ADMIN", authMethod: "admin" },
    ACCESS_SECRET,
  )
  return `access_token=${token}`
}

async function createUser(overrides: Record<string, unknown> = {}) {
  const id = nextId("user")
  return testPrisma.user.create({
    data: {
      email: `${id}@test.local`,
      firstName: "Test",
      lastName: "Member",
      role: "APPLICANT",
      accountStatus: "ACTIVE",
      kycStatus: "VERIFIED",
      userTypes: ["AGENT"],
      primaryUserType: "AGENT",
      ...overrides,
    },
  })
}

const future = (ms: number) => new Date(Date.now() + ms)

async function createRequest(ownerId: string, overrides: Record<string, unknown> = {}) {
  return testPrisma.propertyRequest.create({
    data: {
      slug: nextId("req"),
      userId: ownerId,
      title: "Need 3 bedroom apartment in Kilimani",
      description: "Looking for a three bedroom apartment in Kilimani, Nairobi.",
      propertyType: "APARTMENT",
      listingPurpose: "FOR_RENT_LONG_TERM",
      pricePeriod: "PER_MONTH",
      minPrice: 30000,
      maxPrice: 60000,
      currency: "KES",
      city: "Nairobi",
      region: "Nairobi County",
      neighbourhood: "Kilimani",
      bedrooms: 3,
      bathrooms: 2,
      plotSize: null,
      features: [],
      status: "OPEN",
      expiresAt: future(30 * 24 * 60 * 60 * 1000),
      ...overrides,
    },
  })
}

async function createListing(agentId: string, overrides: Record<string, unknown> = {}) {
  return testPrisma.property.create({
    data: {
      slug: nextId("listing"),
      title: "3 Bedroom Apartment in Kilimani",
      description: "Spacious three bedroom apartment with parking in Kilimani.",
      price: 45000,
      currency: "KES",
      pricePeriod: "PER_MONTH",
      propertyType: "APARTMENT",
      listingPurpose: "FOR_RENT_LONG_TERM",
      status: "AVAILABLE",
      moderationStatus: "APPROVED",
      isPublished: true,
      publishedAt: new Date(),
      address: "Argwings Kodhek Road, Kilimani",
      city: "Nairobi",
      region: "Nairobi County",
      bedrooms: 3,
      bathrooms: 2,
      features: [],
      images: [],
      agentId,
      ...overrides,
    },
  })
}

async function createResponse(
  requestId: string,
  responderId: string,
  propertyId: string | null,
  overrides: Record<string, unknown> = {},
) {
  const listing = propertyId
    ? await testPrisma.property.findUnique({ where: { id: propertyId } })
    : null
  return testPrisma.propertyRequestResponse.create({
    data: {
      requestId,
      responderId,
      propertyId,
      listingTitle: listing?.title ?? "Removed listing",
      listingSlug: listing?.slug ?? "removed-listing",
      listingCity: listing?.city ?? "Nairobi",
      listingPriceText: "KES 45,000 / month",
      message: null,
      ...overrides,
    },
  })
}

const validCreateBody = () => ({
  title: "Looking for a 2 bedroom house",
  description: "Need a two bedroom house for my family in Nairobi.",
  propertyType: "HOUSE",
  listingPurpose: "FOR_RENT_LONG_TERM",
  pricePeriod: "PER_MONTH",
  minPrice: 20000,
  maxPrice: 40000,
  currency: "KES",
  city: "Nairobi",
  bedrooms: 2,
})

async function waitFor<T>(fn: () => Promise<T | null | undefined>, timeoutMs = 3000): Promise<T | null> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const value = await fn()
    if (value) return value
    await new Promise((r) => setTimeout(r, 50))
  }
  return null
}

describe("Property Request Routes - Integration", () => {
  beforeAll(async () => {
    const setup = await setupTestDatabase()
    testPrisma = setup.prisma

    const cacheHeadersMod = await import("@/middleware/cache-headers")
    const cacheMod = await import("@/middleware/cache")
    const publicRoutes = (await import("@/routes/property-requests-public")).default
    const memberRoutes = (await import("@/routes/property-requests")).default
    const adminRoutes = (await import("@/routes/admin/property-requests")).default

    clearMemCache = () => cacheMod.clearMemCache()

    const expressApp = express()
    expressApp.use(express.json())
    expressApp.use(cookieParser())
    expressApp.use(cacheHeadersMod.cacheHeaders)
    expressApp.use("/api/property-requests", publicRoutes)
    expressApp.use("/api/my/property-requests", memberRoutes)
    expressApp.use("/api/admin/property-requests", adminRoutes)

    // Start one real server so supertest can read its port synchronously.
    server = http.createServer(expressApp)
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve))
    app = server as unknown as express.Express
  }, 120000)

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = null
    }
    await teardownTestDatabase()
  }, 60000)

  beforeEach(async () => {
    await cleanDatabase()
    clearMemCache()
  })

  // -------------------------------------------------------------------------
  // Cache isolation
  // -------------------------------------------------------------------------
  describe("cache isolation", () => {
    it("caches public list and detail GETs, and invalidates after a member edit", async () => {
      const owner = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const req = await createRequest(owner.id, { title: "Public Open Request" })

      const list1 = await request(app).get("/api/property-requests")
      expect(list1.status).toBe(200)
      expect(list1.headers["cache-control"]).toBe("public, max-age=30, stale-while-revalidate=60")
      expect(list1.headers["x-cache"]).toBe("MISS")
      expect(list1.body.requests.map((r: any) => r.id)).toContain(req.id)

      const list2 = await request(app).get("/api/property-requests")
      expect(list2.headers["x-cache"]).toBe("HIT")
      expect(list2.body.requests.map((r: any) => r.id)).toContain(req.id)

      const detail1 = await request(app).get(`/api/property-requests/${req.slug}`)
      expect(detail1.status).toBe(200)
      expect(detail1.headers["cache-control"]).toBe("public, max-age=30, stale-while-revalidate=60")
      expect(detail1.headers["x-cache"]).toBe("MISS")
      const detail2 = await request(app).get(`/api/property-requests/${req.slug}`)
      expect(detail2.headers["x-cache"]).toBe("HIT")

      const patch = await request(app)
        .patch(`/api/my/property-requests/${req.id}`)
        .set("Cookie", [memberCookie(owner.id)])
        .send({ maxPrice: 70000 })
      expect(patch.status).toBe(200)

      const list3 = await request(app).get("/api/property-requests")
      expect(list3.headers["x-cache"]).toBe("MISS")
    })

    it("never caches member, admin, or non-public request paths", async () => {
      const owner = await createUser()
      const req = await createRequest(owner.id)

      const mine = await request(app)
        .get("/api/my/property-requests/mine")
        .set("Cookie", [memberCookie(owner.id)])
      expect(mine.status).toBe(200)
      expect(mine.headers["cache-control"]).toBe("private, no-store")
      expect(mine.headers["x-cache"]).toBeUndefined()

      const patch = await request(app)
        .patch(`/api/my/property-requests/${req.id}`)
        .set("Cookie", [memberCookie(owner.id)])
        .send({ maxPrice: 65000 })
      expect(patch.status).toBe(200)
      expect(patch.headers["cache-control"]).toBe("private, no-store")

      const responses = await request(app)
        .get(`/api/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(owner.id)])
      expect(responses.headers["cache-control"]).toBe("private, no-store")

      const reservedMine = await request(app).get("/api/property-requests/mine")
      expect(reservedMine.headers["cache-control"]).toBe("private, no-store")

      const admin = await request(app)
        .get("/api/admin/property-requests")
        .set("Cookie", [adminCookie("admin-1")])
      expect(admin.status).toBe(200)
      expect(admin.headers["cache-control"]).toBe("private, no-store")
      expect(admin.headers["x-cache"]).toBeUndefined()
    })

    it("hides closed, expired, and hidden requests from public reads and omits private fields", async () => {
      const owner = await createUser()
      const open = await createRequest(owner.id, { title: "Open Public Request" })
      const closed = await createRequest(owner.id, { title: "Closed Request", status: "CLOSED", closedAt: new Date() })
      const expired = await createRequest(owner.id, { title: "Expired Request", expiresAt: future(-60_000) })
      const hidden = await createRequest(owner.id, { title: "Hidden Request", hiddenAt: new Date(), hiddenReason: "Spam" })

      const list = await request(app).get("/api/property-requests")
      expect(list.status).toBe(200)
      const ids = list.body.requests.map((r: any) => r.id)
      expect(ids).toContain(open.id)
      expect(ids).not.toContain(closed.id)
      expect(ids).not.toContain(expired.id)
      expect(ids).not.toContain(hidden.id)

      const row = list.body.requests.find((r: any) => r.id === open.id)
      expect(row.userId).toBeUndefined()
      expect(row.user).toBeUndefined()
      expect(row.hiddenReason).toBeUndefined()

      const closedDetail = await request(app).get(`/api/property-requests/${closed.slug}`)
      expect(closedDetail.status).toBe(404)
      const expiredDetail = await request(app).get(`/api/property-requests/${expired.slug}`)
      expect(expiredDetail.status).toBe(404)
      const hiddenDetail = await request(app).get(`/api/property-requests/${hidden.slug}`)
      expect(hiddenDetail.status).toBe(404)
      const openDetail = await request(app).get(`/api/property-requests/${open.slug}`)
      expect(openDetail.status).toBe(200)
      expect(openDetail.body.request.userId).toBeUndefined()
    })

    it("admin hide writes an audit log and evicts the public cache", async () => {
      const owner = await createUser()
      const req = await createRequest(owner.id, { title: "Reported Public Request" })

      await request(app).get("/api/property-requests")

      const hide = await request(app)
        .post(`/api/admin/property-requests/requests/${req.id}/hide`)
        .set("Cookie", [adminCookie("admin-2")])
        .send({ reason: "Spam request" })
      expect(hide.status).toBe(200)

      const after = await request(app).get("/api/property-requests")
      expect(after.headers["x-cache"]).toBe("MISS")
      expect(after.body.requests.map((r: any) => r.id)).not.toContain(req.id)

      const detail = await request(app).get(`/api/property-requests/${req.slug}`)
      expect(detail.status).toBe(404)

      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PROPERTY_REQUEST_HIDE", entityId: req.id },
      })
      expect(audit).not.toBeNull()
    })
  })

  // -------------------------------------------------------------------------
  // Ownership
  // -------------------------------------------------------------------------
  describe("ownership", () => {
    it("allows only the owner to edit or close a request", async () => {
      const owner = await createUser()
      const other = await createUser()
      const req = await createRequest(owner.id)

      const otherEdit = await request(app)
        .patch(`/api/my/property-requests/${req.id}`)
        .set("Cookie", [memberCookie(other.id)])
        .send({ maxPrice: 65000 })
      expect(otherEdit.status).toBe(403)

      const otherClose = await request(app)
        .post(`/api/my/property-requests/${req.id}/close`)
        .set("Cookie", [memberCookie(other.id)])
        .send({})
      expect(otherClose.status).toBe(403)

      const ownEdit = await request(app)
        .patch(`/api/my/property-requests/${req.id}`)
        .set("Cookie", [memberCookie(owner.id)])
        .send({ maxPrice: 65000 })
      expect(ownEdit.status).toBe(200)
      expect(Number(ownEdit.body.request.maxPrice)).toBe(65000)

      const ownClose = await request(app)
        .post(`/api/my/property-requests/${req.id}/close`)
        .set("Cookie", [memberCookie(owner.id)])
        .send({})
      expect(ownClose.status).toBe(200)
      expect(ownClose.body.request.status).toBe("CLOSED")

      const secondClose = await request(app)
        .post(`/api/my/property-requests/${req.id}/close`)
        .set("Cookie", [memberCookie(owner.id)])
        .send({})
      expect(secondClose.status).toBe(409)
      expect(secondClose.body.code).toBe("REQUEST_NOT_OPEN")

      const closedEdit = await request(app)
        .patch(`/api/my/property-requests/${req.id}`)
        .set("Cookie", [memberCookie(owner.id)])
        .send({ maxPrice: 70000 })
      expect(closedEdit.status).toBe(409)
      expect(closedEdit.body.code).toBe("REQUEST_NOT_OPEN")
    })

    it("allows only the responder to withdraw a reply and cascades its messages", async () => {
      const requester = await createUser()
      const responder = await createUser()
      const third = await createUser()
      const req = await createRequest(requester.id)
      const listing = await createListing(responder.id)
      const response = await createResponse(req.id, responder.id, listing.id)
      await testPrisma.propertyRequestMessage.create({
        data: { responseId: response.id, senderId: requester.id, body: "Is it still available?" },
      })

      const byThird = await request(app)
        .delete(`/api/my/property-requests/${req.id}/responses/${response.id}`)
        .set("Cookie", [memberCookie(third.id)])
      expect(byThird.status).toBe(403)

      const byRequester = await request(app)
        .delete(`/api/my/property-requests/${req.id}/responses/${response.id}`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(byRequester.status).toBe(403)

      const byResponder = await request(app)
        .delete(`/api/my/property-requests/${req.id}/responses/${response.id}`)
        .set("Cookie", [memberCookie(responder.id)])
      expect(byResponder.status).toBe(200)

      expect(await testPrisma.propertyRequestResponse.findUnique({ where: { id: response.id } })).toBeNull()
      expect(await testPrisma.propertyRequestMessage.count({ where: { responseId: response.id } })).toBe(0)
    })

    it("limits who can list replies and requires login", async () => {
      const requester = await createUser()
      const responderA = await createUser()
      const responderB = await createUser()
      const unrelated = await createUser()
      const req = await createRequest(requester.id)
      const listingA = await createListing(responderA.id)
      const listingB = await createListing(responderB.id)
      await createResponse(req.id, responderA.id, listingA.id)
      await createResponse(req.id, responderB.id, listingB.id)

      const unauth = await request(app).get(`/api/my/property-requests/${req.id}/responses`)
      expect(unauth.status).toBe(401)

      const ownerList = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(ownerList.status).toBe(200)
      expect(ownerList.body.responses).toHaveLength(2)

      const respAList = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(responderA.id)])
      expect(respAList.status).toBe(200)
      expect(respAList.body.responses).toHaveLength(1)
      expect(respAList.body.responses[0].responderId).toBe(responderA.id)

      const unrelatedList = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(unrelated.id)])
      expect(unrelatedList.status).toBe(403)
    })

    it("blocks a create when the member already has 3 open requests", async () => {
      const owner = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      for (let i = 0; i < 3; i++) await createRequest(owner.id)

      const res = await request(app)
        .post("/api/my/property-requests")
        .set("Cookie", [memberCookie(owner.id)])
        .send(validCreateBody())

      expect(res.status).toBe(400)
      expect(res.body.code).toBe("OPEN_REQUEST_LIMIT")
    })
  })

  // -------------------------------------------------------------------------
  // Reply rules
  // -------------------------------------------------------------------------
  describe("reply rules", () => {
    async function replySetup() {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()
      const req = await createRequest(requester.id)
      const listing = await createListing(responder.id)
      return { requester, responder, req, listing }
    }

    const reply = (reqId: string, cookie: string, propertyId: string, message?: string) =>
      request(app)
        .post(`/api/my/property-requests/${reqId}/responses`)
        .set("Cookie", [cookie])
        .send(message === undefined ? { propertyId } : { propertyId, message })

    it("blocks replying to your own request", async () => {
      const { requester, req, listing } = await replySetup()
      // The requester also owns the listing.
      await testPrisma.property.update({ where: { id: listing.id }, data: { agentId: requester.id } })
      const res = await reply(req.id, memberCookie(requester.id), listing.id)
      expect(res.status).toBe(403)
      expect(res.body.code).toBe("OWN_REQUEST")
    })

    it("requires an owned, live, published listing", async () => {
      const { responder, req } = await replySetup()
      const otherAgent = await createUser()
      const otherListing = await createListing(otherAgent.id)

      const notOwned = await reply(req.id, memberCookie(responder.id), otherListing.id)
      expect(notOwned.status).toBe(403)
      expect(notOwned.body.code).toBe("LISTING_NOT_ELIGIBLE")

      const unpublished = await createListing(responder.id, { isPublished: false })
      const res = await reply(req.id, memberCookie(responder.id), unpublished.id)
      expect(res.status).toBe(403)
      expect(res.body.code).toBe("LISTING_NOT_ELIGIBLE")
    })

    it("requires an account type and verified KYC", async () => {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const req = await createRequest(requester.id)

      const noType = await createUser({ primaryUserType: null, userTypes: [], kycStatus: "VERIFIED" })
      const noTypeListing = await createListing(noType.id)
      const resNoType = await reply(req.id, memberCookie(noType.id), noTypeListing.id)
      expect(resNoType.status).toBe(403)
      expect(resNoType.body.code).toBe("TYPE_REQUIRED")

      const noKyc = await createUser({ kycStatus: "NONE" })
      const noKycListing = await createListing(noKyc.id)
      const resNoKyc = await reply(req.id, memberCookie(noKyc.id), noKycListing.id)
      expect(resNoKyc.status).toBe(403)
      expect(resNoKyc.body.code).toBe("KYC_REQUIRED")
    })

    it("rejects a listing that does not match the request and lists the failed fields", async () => {
      const { responder, req } = await replySetup()
      const pricey = await createListing(responder.id, { price: 90000 })
      const res = await reply(req.id, memberCookie(responder.id), pricey.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("LISTING_DOES_NOT_MATCH")
      expect(res.body.fields).toContain("price")
    })

    it("creates a reply with snapshot fields and notifies the requester", async () => {
      const { requester, responder, req, listing } = await replySetup()
      const res = await reply(req.id, memberCookie(responder.id), listing.id, "Available from next month.")
      expect(res.status).toBe(201)
      expect(res.body.response.listingTitle).toBe(listing.title)
      expect(res.body.response.listingSlug).toBe(listing.slug)
      expect(res.body.response.listingCity).toBe("Nairobi")
      expect(res.body.response.listingPriceText).toBe("KES 45,000 / month")
      expect(res.body.response.propertyId).toBe(listing.id)

      const notification = await waitFor(() =>
        testPrisma.notification.findFirst({
          where: { userId: requester.id, type: "REQUEST_RESPONSE" },
        }),
      )
      expect(notification).not.toBeNull()

      const duplicate = await reply(req.id, memberCookie(responder.id), listing.id)
      expect(duplicate.status).toBe(409)
      expect(duplicate.body.code).toBe("ALREADY_REPLIED")
    })

    it("enforces the responder limit of 3 replies per request", async () => {
      const { responder, req, listing } = await replySetup()
      for (let i = 0; i < 3; i++) {
        await createResponse(req.id, responder.id, null)
      }
      const res = await reply(req.id, memberCookie(responder.id), listing.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("RESPONSE_LIMIT_RESPONDER")
    })

    it("enforces the request limit of 20 replies", async () => {
      const { responder, req, listing } = await replySetup()
      const filler = await createUser()
      for (let i = 0; i < 20; i++) {
        await createResponse(req.id, filler.id, null)
      }
      const res = await reply(req.id, memberCookie(responder.id), listing.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("RESPONSE_LIMIT_REQUEST")
    })

    it("rejects replies to closed and expired requests", async () => {
      const { responder, req, listing } = await replySetup()

      await testPrisma.propertyRequest.update({ where: { id: req.id }, data: { status: "CLOSED", closedAt: new Date() } })
      const closed = await reply(req.id, memberCookie(responder.id), listing.id)
      expect(closed.status).toBe(409)
      expect(closed.body.code).toBe("REQUEST_NOT_OPEN")

      await testPrisma.propertyRequest.update({ where: { id: req.id }, data: { status: "OPEN", expiresAt: future(-60_000) } })
      const expired = await reply(req.id, memberCookie(responder.id), listing.id)
      expect(expired.status).toBe(409)
      expect(expired.body.code).toBe("REQUEST_EXPIRED")
    })

    it("rejects a reply when the requester account is not active", async () => {
      const { requester, responder, req, listing } = await replySetup()
      await testPrisma.user.update({ where: { id: requester.id }, data: { accountStatus: "SUSPENDED" } })
      const res = await reply(req.id, memberCookie(responder.id), listing.id)
      expect(res.status).toBe(403)
      expect(res.body.code).toBe("ACCOUNT_INACTIVE")
    })
  })

  // -------------------------------------------------------------------------
  // Thread access
  // -------------------------------------------------------------------------
  describe("thread access", () => {
    async function threadSetup() {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()
      const outsider = await createUser()
      const req = await createRequest(requester.id)
      const listing = await createListing(responder.id)
      const response = await createResponse(req.id, responder.id, listing.id)
      return { requester, responder, outsider, req, listing, response }
    }

    const getThread = (responseId: string, cookie?: string) => {
      const r = request(app).get(`/api/my/property-requests/responses/${responseId}/messages`)
      return cookie ? r.set("Cookie", [cookie]) : r
    }
    const postThread = (responseId: string, cookie: string, body: Record<string, unknown>) =>
      request(app)
        .post(`/api/my/property-requests/responses/${responseId}/messages`)
        .set("Cookie", [cookie])
        .send(body)

    it("requires login and blocks nonparticipants", async () => {
      const { requester, responder, outsider, response } = await threadSetup()

      const unauthGet = await getThread(response.id)
      expect(unauthGet.status).toBe(401)
      const unauthPost = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/messages`)
        .send({ body: "Hello" })
      expect(unauthPost.status).toBe(401)

      const missing = await getThread("does-not-exist", memberCookie(requester.id))
      expect(missing.status).toBe(404)

      const outsiderGet = await getThread(response.id, memberCookie(outsider.id))
      expect(outsiderGet.status).toBe(403)
      const outsiderPost = await postThread(response.id, memberCookie(outsider.id), { body: "Hello" })
      expect(outsiderPost.status).toBe(403)

      const responderGet = await getThread(response.id, memberCookie(responder.id))
      expect(responderGet.status).toBe(200)
      const requesterGet = await getThread(response.id, memberCookie(requester.id))
      expect(requesterGet.status).toBe(200)
    })

    it("uses the token sender and ignores senderId in the body", async () => {
      const { requester, responder, response } = await threadSetup()
      const res = await postThread(response.id, memberCookie(responder.id), {
        body: "Hello, the apartment is available.",
        senderId: requester.id,
      })
      expect(res.status).toBe(201)
      expect(res.body.message.senderId).toBe(responder.id)

      const row = await testPrisma.propertyRequestMessage.findUnique({ where: { id: res.body.message.id } })
      expect(row?.senderId).toBe(responder.id)
    })

    it("marks the other party's messages read and tracks unreadCount", async () => {
      const { requester, responder, req, response } = await threadSetup()

      const sent = await postThread(response.id, memberCookie(responder.id), { body: "Available from Friday." })
      expect(sent.status).toBe(201)

      const before = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(before.status).toBe(200)
      expect(before.body.responses[0].unreadCount).toBe(1)

      const threadGet = await getThread(response.id, memberCookie(requester.id))
      expect(threadGet.status).toBe(200)
      expect(threadGet.body.messages).toHaveLength(1)

      const row = await testPrisma.propertyRequestMessage.findUnique({ where: { id: sent.body.message.id } })
      expect(row?.readAt).not.toBeNull()

      const after = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(after.body.responses[0].unreadCount).toBe(0)
    })
  })

  // -------------------------------------------------------------------------
  // Read-only after close or listing purge
  // -------------------------------------------------------------------------
  describe("thread read-only", () => {
    async function setupThread() {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()
      const req = await createRequest(requester.id)
      const listing = await createListing(responder.id)
      const response = await createResponse(req.id, responder.id, listing.id)
      return { requester, responder, req, listing, response }
    }

    it("makes the thread read-only after the request closes", async () => {
      const { requester, responder, req, response } = await setupThread()
      await request(app)
        .post(`/api/my/property-requests/${req.id}/close`)
        .set("Cookie", [memberCookie(requester.id)])
        .send({})

      const thread = await request(app)
        .get(`/api/my/property-requests/responses/${response.id}/messages`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(thread.status).toBe(200)
      expect(thread.body.readOnly).toBe(true)

      const post = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/messages`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ body: "Can we still talk?" })
      expect(post.status).toBe(409)
      expect(post.body.code).toBe("REQUEST_NOT_OPEN")
    })

    it("keeps the thread readable but read-only after the listing is purged", async () => {
      const { requester, responder, req, listing, response } = await setupThread()
      const original = { title: listing.title, slug: listing.slug, city: listing.city }

      await testPrisma.property.delete({ where: { id: listing.id } })

      const thread = await request(app)
        .get(`/api/my/property-requests/responses/${response.id}/messages`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(thread.status).toBe(200)
      expect(thread.body.readOnly).toBe(true)
      expect(thread.body.listingRemoved).toBe(true)
      expect(thread.body.response.propertyId).toBeNull()
      expect(thread.body.response.listingTitle).toBe(original.title)
      expect(thread.body.response.listingSlug).toBe(original.slug)
      expect(thread.body.response.listingCity).toBe(original.city)
      expect(thread.body.response.listingPriceText).toBe("KES 45,000 / month")

      const post = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/messages`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ body: "Still here?" })
      expect(post.status).toBe(409)
      expect(post.body.code).toBe("THREAD_READ_ONLY")

      const list = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(list.status).toBe(200)
      expect(list.body.responses[0].listingRemoved).toBe(true)
      expect(list.body.responses[0].stillMatches).toBe(false)
      expect(list.body.responses[0].listingTitle).toBe(original.title)
    })
  })

  // -------------------------------------------------------------------------
  // Section F: purge, deletion, reply rules, alert dedupe
  // -------------------------------------------------------------------------
  describe("Section F: reply rule - each failing field", () => {
    async function replyRuleSetup(requestOverrides: Record<string, unknown> = {}) {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()
      const req = await createRequest(requester.id, requestOverrides)
      const listing = await createListing(responder.id)
      return { requester, responder, req, listing }
    }

    const reply = (reqId: string, cookie: string, propertyId: string, message?: string) =>
      request(app)
        .post(`/api/my/property-requests/${reqId}/responses`)
        .set("Cookie", [cookie])
        .send(message === undefined ? { propertyId } : { propertyId, message })

    it("price failure: 409 with fields [price], no reply row, no notice", async () => {
      const { responder, req, listing } = await replyRuleSetup()
      const pricey = await createListing(responder.id, { price: 90000 })
      const before = await testPrisma.propertyRequestResponse.count({ where: { requestId: req.id } })
      const res = await reply(req.id, memberCookie(responder.id), pricey.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("LISTING_DOES_NOT_MATCH")
      expect(res.body.fields).toContain("price")
      expect(await testPrisma.propertyRequestResponse.count({ where: { requestId: req.id } })).toBe(before)
      const notice = await testPrisma.notification.findFirst({
        where: { userId: req.userId, type: "REQUEST_RESPONSE" },
      })
      expect(notice).toBeNull()
    })

    it("city failure: 409 with fields [city]", async () => {
      const { responder, req, listing } = await replyRuleSetup()
      const elsewhere = await createListing(responder.id, { city: "Mombasa" })
      const res = await reply(req.id, memberCookie(responder.id), elsewhere.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("LISTING_DOES_NOT_MATCH")
      expect(res.body.fields).toContain("city")
      expect(await testPrisma.propertyRequestResponse.count({ where: { requestId: req.id } })).toBe(0)
    })

    it("type failure: 409 with fields [type]", async () => {
      const { responder, req } = await replyRuleSetup()
      const house = await createListing(responder.id, { propertyType: "HOUSE" })
      const res = await reply(req.id, memberCookie(responder.id), house.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("LISTING_DOES_NOT_MATCH")
      expect(res.body.fields).toContain("type")
    })

    it("bedrooms failure: 409 with fields [bedrooms]", async () => {
      const { responder, req } = await replyRuleSetup()
      const oneBed = await createListing(responder.id, { bedrooms: 1 })
      const res = await reply(req.id, memberCookie(responder.id), oneBed.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("LISTING_DOES_NOT_MATCH")
      expect(res.body.fields).toContain("bedrooms")
    })

    it("size failure: 409 with fields [size]", async () => {
      const { responder, req } = await replyRuleSetup({
        plotSize: 500,
        plotSizeUnit: "SQM",
      })
      const tiny = await createListing(responder.id, { plotSize: 10, plotSizeUnit: "SQFT" })
      const res = await reply(req.id, memberCookie(responder.id), tiny.id)
      expect(res.status).toBe(409)
      expect(res.body.code).toBe("LISTING_DOES_NOT_MATCH")
      expect(res.body.fields).toContain("size")
    })

    it("matching listing returns 201 and sends REQUEST_RESPONSE notice", async () => {
      const { requester, responder, req, listing } = await replyRuleSetup()
      const res = await reply(req.id, memberCookie(responder.id), listing.id, "Available now.")
      expect(res.status).toBe(201)
      const notice = await waitFor(() =>
        testPrisma.notification.findFirst({
          where: { userId: requester.id, type: "REQUEST_RESPONSE" },
        }),
      )
      expect(notice).not.toBeNull()
    })
  })

  describe("Section F: edit request after reply - stillMatches", () => {
    it("reply stays after request edit; stillMatches is false when facts no longer match", async () => {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()
      const req = await createRequest(requester.id, { maxPrice: 60000 })
      const listing = await createListing(responder.id, { price: 55000 })

      const res = await request(app)
        .post(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ propertyId: listing.id, message: "Available." })
      expect(res.status).toBe(201)
      const responseId = res.body.response.id

      // Edit the budget down so the reply no longer matches.
      const patch = await request(app)
        .patch(`/api/my/property-requests/${req.id}`)
        .set("Cookie", [memberCookie(requester.id)])
        .send({ maxPrice: 45000 })
      expect(patch.status).toBe(200)

      const list = await request(app)
        .get(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(requester.id)])
      expect(list.status).toBe(200)
      const replyRow = list.body.responses.find((r: any) => r.id === responseId)
      expect(replyRow).not.toBeUndefined()
      expect(replyRow.stillMatches).toBe(false)
      expect(replyRow.listingTitle).toBe(listing.title)
    })
  })

  describe("Section F: alert dedupe - one match alert per user per listing", () => {
    it("saved search + request match same listing: one alert row, one notification, one email", async () => {
      const user = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })

      // Saved search matching a Nairobi apartment.
      await testPrisma.savedSearch.create({
        data: {
          userId: user.id,
          name: "3-bed Nairobi",
          criteria: { city: "Nairobi", propertyType: "APARTMENT", minPrice: 30000, maxPrice: 60000, bedrooms: 3 },
          active: true,
          notifyEmail: true,
        },
      })

      // Open request matching the same listing.
      const req = await createRequest(user.id, {
        title: "Need 3-bed in Nairobi",
        maxPrice: 60000,
        bedrooms: 3,
      })

      const { runSavedSearchMatch } = await import("../../src/lib/saved-search-matcher")
      const listing = await createListing(user.id as string, {
        title: "3 Bedroom Apartment in Kilimani",
        city: "Nairobi",
        propertyType: "APARTMENT",
        price: 55000,
        bedrooms: 3,
      })

      await runSavedSearchMatch(listing.id, { source: "user" })

      const alerts = await testPrisma.listingMatchAlert.findMany({
        where: { propertyId: listing.id, userId: user.id },
      })
      expect(alerts).toHaveLength(1)

      const notifications = await testPrisma.notification.findMany({
        where: { userId: user.id },
      })
      expect(notifications).toHaveLength(1)

      const emails = await testPrisma.emailLog.findMany({
        where: { to: user.email as string },
      })
      expect(emails).toHaveLength(1)
    })

    it("reply to listing requester already got match alert for: REQUEST_RESPONSE sent, no new alert row", async () => {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()

      // Requester already got a match alert for this listing via saved search.
      await testPrisma.savedSearch.create({
        data: {
          userId: requester.id,
          name: "3-bed Nairobi",
          criteria: { city: "Nairobi", propertyType: "APARTMENT", minPrice: 30000, maxPrice: 60000, bedrooms: 3 },
          active: true,
          notifyEmail: true,
        },
      })

      const req = await createRequest(requester.id, { maxPrice: 60000, bedrooms: 3 })
      const { runSavedSearchMatch } = await import("../../src/lib/saved-search-matcher")
      const listing = await createListing(responder.id, {
        title: "3 Bedroom Apartment in Kilimani",
        city: "Nairobi",
        propertyType: "APARTMENT",
        price: 55000,
        bedrooms: 3,
      })

      await runSavedSearchMatch(listing.id, { source: "user" })

      const alertsBefore = await testPrisma.listingMatchAlert.count({
        where: { propertyId: listing.id, userId: requester.id },
      })
      expect(alertsBefore).toBe(1)

      // Responder replies to the request with the same listing.
      const res = await request(app)
        .post(`/api/my/property-requests/${req.id}/responses`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ propertyId: listing.id })
      expect(res.status).toBe(201)

      const notice = await waitFor(() =>
        testPrisma.notification.findFirst({
          where: { userId: requester.id, type: "REQUEST_RESPONSE" },
        }),
      )
      expect(notice).not.toBeNull()

      const alertsAfter = await testPrisma.listingMatchAlert.count({
        where: { propertyId: listing.id, userId: requester.id },
      })
      expect(alertsAfter).toBe(1)
    })
  })

  describe("Section F: property purge cascade removes ListingMatchAlert rows", () => {
    it("purging a property removes its ListingMatchAlert rows", async () => {
      const owner = await createUser()
      const other = await createUser()
      const listing = await createListing(owner.id, { title: "To Be Purged" })

      await testPrisma.listingMatchAlert.create({
        data: { propertyId: listing.id, userId: owner.id, source: "SAVED_SEARCH" },
      })
      await testPrisma.listingMatchAlert.create({
        data: { propertyId: listing.id, userId: other.id, source: "REQUEST" },
      })

      expect(await testPrisma.listingMatchAlert.count({ where: { propertyId: listing.id } })).toBe(2)

      await testPrisma.property.delete({ where: { id: listing.id } })

      expect(await testPrisma.listingMatchAlert.count({ where: { propertyId: listing.id } })).toBe(0)
    })
  })

  // -------------------------------------------------------------------------
  // Report rules
  // -------------------------------------------------------------------------
  describe("report rules", () => {
    async function reportSetup() {
      const requester = await createUser({ primaryUserType: "PROPERTY_OWNER", userTypes: ["PROPERTY_OWNER"] })
      const responder = await createUser()
      const outsider = await createUser()
      const req = await createRequest(requester.id)
      const listing = await createListing(responder.id)
      const response = await createResponse(req.id, responder.id, listing.id)
      return { requester, responder, outsider, req, listing, response }
    }

    it("enforces request report rules", async () => {
      const { requester, outsider, req } = await reportSetup()

      const own = await request(app)
        .post(`/api/my/property-requests/${req.id}/report`)
        .set("Cookie", [memberCookie(requester.id)])
        .send({ reason: "This is my own request" })
      expect(own.status).toBe(403)
      expect(own.body.code).toBe("OWN_REQUEST")

      const short = await request(app)
        .post(`/api/my/property-requests/${req.id}/report`)
        .set("Cookie", [memberCookie(outsider.id)])
        .send({ reason: "no" })
      expect(short.status).toBe(400)

      const ok = await request(app)
        .post(`/api/my/property-requests/${req.id}/report`)
        .set("Cookie", [memberCookie(outsider.id)])
        .send({ reason: "Looks like a duplicate post" })
      expect(ok.status).toBe(201)
      expect(ok.body.report.targetType).toBe("REQUEST")
      expect(ok.body.report.targetId).toBe(req.id)

      const duplicate = await request(app)
        .post(`/api/my/property-requests/${req.id}/report`)
        .set("Cookie", [memberCookie(outsider.id)])
        .send({ reason: "Looks like a duplicate post" })
      expect(duplicate.status).toBe(409)
      expect(duplicate.body.code).toBe("ALREADY_REPORTED")
    })

    it("enforces reply report rules", async () => {
      const { requester, responder, outsider, response } = await reportSetup()

      const self = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/report`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ reason: "Reporting my own reply" })
      expect(self.status).toBe(403)
      expect(self.body.code).toBe("OWN_REPLY")

      const nonRequester = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/report`)
        .set("Cookie", [memberCookie(outsider.id)])
        .send({ reason: "I saw this reply" })
      expect(nonRequester.status).toBe(403)

      const ok = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/report`)
        .set("Cookie", [memberCookie(requester.id)])
        .send({ reason: "Reply is misleading" })
      expect(ok.status).toBe(201)
      expect(ok.body.report.targetType).toBe("RESPONSE")
      expect(ok.body.report.targetId).toBe(response.id)

      const duplicate = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/report`)
        .set("Cookie", [memberCookie(requester.id)])
        .send({ reason: "Reply is misleading" })
      expect(duplicate.status).toBe(409)
      expect(duplicate.body.code).toBe("ALREADY_REPORTED")
    })

    it("enforces message report rules", async () => {
      const { requester, responder, outsider, response } = await reportSetup()
      const message = await testPrisma.propertyRequestMessage.create({
        data: { responseId: response.id, senderId: requester.id, body: "Please call me outside the app." },
      })

      const outsiderReport = await request(app)
        .post(`/api/my/property-requests/messages/${message.id}/report`)
        .set("Cookie", [memberCookie(outsider.id)])
        .send({ reason: "I saw this message" })
      expect(outsiderReport.status).toBe(403)

      const own = await request(app)
        .post(`/api/my/property-requests/messages/${message.id}/report`)
        .set("Cookie", [memberCookie(requester.id)])
        .send({ reason: "Reporting my own message" })
      expect(own.status).toBe(403)
      expect(own.body.code).toBe("OWN_MESSAGE")

      const ok = await request(app)
        .post(`/api/my/property-requests/messages/${message.id}/report`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ reason: "Asked me to go off platform" })
      expect(ok.status).toBe(201)
      expect(ok.body.report.targetType).toBe("MESSAGE")
      expect(ok.body.report.targetId).toBe(message.id)

      const duplicate = await request(app)
        .post(`/api/my/property-requests/messages/${message.id}/report`)
        .set("Cookie", [memberCookie(responder.id)])
        .send({ reason: "Asked me to go off platform" })
      expect(duplicate.status).toBe(409)
      expect(duplicate.body.code).toBe("ALREADY_REPORTED")
    })
  })
})
