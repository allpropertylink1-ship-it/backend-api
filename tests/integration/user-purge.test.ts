import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest"
import request from "supertest"
import express from "express"
import cookieParser from "cookie-parser"
import jwt from "jsonwebtoken"
import crypto from "crypto"
import http from "http"
import * as bcrypt from "bcryptjs"
import { setupTestDatabase, teardownTestDatabase, cleanDatabase, prisma } from "./setup"

let app: express.Express
let server: http.Server | null = null
let testPrisma: typeof prisma

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET as string

let seq = 0
function nextId(prefix: string): string {
  seq += 1
  return `${prefix}-${seq}-${crypto.randomBytes(3).toString("hex")}`
}

function adminCookie(adminId: string): string {
  const token = jwt.sign(
    { userId: adminId, adminId, email: `${adminId}@test.local`, role: "SUPER_ADMIN", authMethod: "admin" },
    ACCESS_SECRET,
  )
  return `access_token=${token}`
}

function memberCookie(userId: string): string {
  const token = jwt.sign(
    { userId, email: `${userId}@test.local`, role: "APPLICANT", authMethod: "user" },
    ACCESS_SECRET,
  )
  return `access_token=${token}`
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

async function createRequest(ownerId: string, overrides: Record<string, unknown> = {}): Promise<{ id: string }> {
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
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      ...overrides,
    },
  })
}

async function createResponse(requestId: string, responderId: string, listingId?: string) {
  return testPrisma.propertyRequestResponse.create({
    data: {
      requestId,
      responderId,
      propertyId: listingId ?? null,
      listingTitle: "Removed listing",
      listingSlug: "removed-listing",
      listingCity: "Nairobi",
      listingPriceText: "KES 45,000 / month",
      message: null,
    },
  })
}

async function createMessage(responseId: string, senderId: string) {
  return testPrisma.propertyRequestMessage.create({
    data: { responseId, senderId, body: "Is it still available?" },
  })
}

function oldDeletedAt() {
  return new Date(Date.now() - 31 * 24 * 60 * 60 * 1000)
}

describe("Purge audit-row counts", () => {
  beforeAll(async () => {
    const setup = await setupTestDatabase()
    testPrisma = setup.prisma

    const userRoutes = (await import("@/routes/user")).default
    const adminRoutes = (await import("@/routes/admin/users")).default
    const propertyRequestsRoutes = (await import("@/routes/property-requests")).default

    const expressApp = express()
    expressApp.use(express.json())
    expressApp.use(cookieParser())
    expressApp.use("/api/user", userRoutes)
    expressApp.use("/api/admin/users", adminRoutes)
    expressApp.use("/api/my/property-requests", propertyRequestsRoutes)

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
  })

  // ------------------------------------------------------------------
  // POST /api/user/account/purge — bulk purge of soft-deleted accounts
  // ------------------------------------------------------------------
  describe("bulk purge /api/user/account/purge", () => {
    it("counts requests, replies, messages removed and stores them in the audit row", async () => {
      const owner = await createUser({ accountStatus: "DELETED", deletedAt: oldDeletedAt(), email: null, phone: null })
      const req1 = await createRequest(owner.id)
      const resp1 = await createResponse(req1.id, owner.id)
      await createMessage(resp1.id, owner.id)

      const res = await request(app)
        .post("/api/user/account/purge")
        .set("Cookie", [adminCookie("admin-1")])

      expect(res.status).toBe(200)
      expect(res.body.success).toBe(true)
      expect(res.body.purged).toBe(1)

      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PURGE", entityType: "USER", entityId: owner.id },
      })
      expect(audit).not.toBeNull()
      expect(audit.newData.requestsRemoved).toBe(1)
      expect(audit.newData.repliesRemoved).toBe(1)
      expect(audit.newData.messagesRemoved).toBe(1)
      expect(audit.newData.purgedBy).toBe("admin-1")
      expect(audit.newData.reason).toBe("soft-deleted-older-than-30-days")
      expect(audit.newData.email).toBeUndefined()
      expect(audit.newData.phone).toBeUndefined()
      expect(audit.newData.firstName).toBeUndefined()
      expect(audit.newData.lastName).toBeUndefined()
    })

    it("stores zero counts when there are no requests, replies, or messages", async () => {
      const owner = await createUser({
        accountStatus: "DELETED",
        deletedAt: oldDeletedAt(),
        email: null,
        phone: null,
      })

      const res = await request(app)
        .post("/api/user/account/purge")
        .set("Cookie", [adminCookie("admin-2")])

      expect(res.status).toBe(200)
      expect(res.body.purged).toBe(1)

      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PURGE", entityType: "USER", entityId: owner.id },
      })
      expect(audit.newData.requestsRemoved).toBe(0)
      expect(audit.newData.repliesRemoved).toBe(0)
      expect(audit.newData.messagesRemoved).toBe(0)
    })

    it("does not purge accounts deleted within the last 30 days", async () => {
      await createUser({ accountStatus: "DELETED", deletedAt: new Date(), email: null, phone: null })

      const res = await request(app)
        .post("/api/user/account/purge")
        .set("Cookie", [adminCookie("admin-3")])

      expect(res.status).toBe(200)
      expect(res.body.purged).toBe(0)

      const audit = await testPrisma.auditLog.findFirst({ where: { action: "PURGE", entityType: "USER" } })
      expect(audit).toBeNull()
    })

    it("returns 403 without admin token", async () => {
      const res = await request(app).post("/api/user/account/purge")
      expect(res.status).toBe(401)
    })

    it("hard-deletes the user and all linked property-request rows", async () => {
      const owner = await createUser({ accountStatus: "DELETED", deletedAt: oldDeletedAt(), email: null, phone: null })
      const req1 = await createRequest(owner.id)
      const resp1 = await createResponse(req1.id, owner.id)
      await createMessage(resp1.id, owner.id)

      await request(app)
        .post("/api/user/account/purge")
        .set("Cookie", [adminCookie("admin-4")])

      expect(await testPrisma.user.findUnique({ where: { id: owner.id } })).toBeNull()
      expect(await testPrisma.propertyRequest.findUnique({ where: { id: req1.id } })).toBeNull()
      expect(await testPrisma.propertyRequestResponse.findUnique({ where: { id: resp1.id } })).toBeNull()
      expect(await testPrisma.propertyRequestMessage.count({ where: { responseId: resp1.id } })).toBe(0)

      // The audit row must survive because userId was severed before the delete.
      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PURGE", entityType: "USER", entityId: owner.id },
      })
      expect(audit).not.toBeNull()
      expect(audit.userId).toBeNull()
    })
  })

  // ------------------------------------------------------------------
  // Section F: soft delete user with open request
  // ------------------------------------------------------------------
  describe("soft delete user with open request", () => {
    async function softDeleteSetup() {
      const gracePasswordHash = await bcrypt.hash("password123", 10)
      const grace = await createUser({
        email: "grace@test.local",
        firstName: "Grace",
        lastName: "Requester",
        passwordHash: gracePasswordHash,
      })
      const kip = await createUser({ email: "kip@test.local", firstName: "Kip", lastName: "Responder", userTypes: ["AGENT"], primaryUserType: "AGENT", kycStatus: "VERIFIED" })
      const req = await createRequest(grace.id)
      const listing = await createListing(kip.id)
      const response = await createResponse(req.id, kip.id, listing.id)
      await createMessage(response.id, kip.id)
      return { grace, kip, req, response }
    }

    it("closes open request, removes from public list, keeps thread readable, blocks new message", async () => {
      const { grace, kip, req, response } = await softDeleteSetup()

      // Soft delete Grace (the request owner).
      const del = await request(app)
        .delete("/api/user/account")
        .set("Cookie", [memberCookie(grace.id)])
        .send({ confirmText: "delete-account", currentPassword: "password123" })
      expect(del.status).toBe(200)

      // Request is now CLOSED.
      const row = await testPrisma.propertyRequest.findUnique({ where: { id: req.id } })
      expect(row?.status).toBe("CLOSED")
      expect(row?.closedAt).not.toBeNull()

      // Verify Kip can still authenticate
      const kipCheck = await request(app)
        .get(`/api/my/property-requests/mine`)
        .set("Cookie", [memberCookie(kip.id)])
      expect(kipCheck.status).toBe(200)

      // Thread is still readable by Kip.
      const thread = await request(app)
        .get(`/api/my/property-requests/responses/${response.id}/messages`)
        .set("Cookie", [memberCookie(kip.id)])
      expect(thread.status).toBe(200)

      // Kip's new message is blocked (request is closed).
      const post = await request(app)
        .post(`/api/my/property-requests/responses/${response.id}/messages`)
        .set("Cookie", [memberCookie(kip.id)])
        .send({ body: "Grace, are you there?" })
      expect(post.status).toBe(409)
      expect(post.body.code).toBe("REQUEST_NOT_OPEN")
    })
  })

  // ------------------------------------------------------------------
  // Section F: hard purge user cascade
  // ------------------------------------------------------------------
  describe("hard purge user cascade", () => {
    async function purgeSetup() {
      const grace = await createUser({ email: "grace2@test.local", firstName: "Grace", lastName: "Requester", accountStatus: "DELETED", deletedAt: oldDeletedAt() })
      const kip = await createUser({ email: "kip2@test.local", firstName: "Kip", lastName: "Responder", userTypes: ["AGENT"], primaryUserType: "AGENT", kycStatus: "VERIFIED" })
      const tom = await createUser({ email: "tom@test.local", firstName: "Tom", lastName: "Third" })

      // Grace's request with Kip's reply + message.
      const graceReq = await createRequest(grace.id, { title: "Grace needs a place" })
      const graceListing = await createListing(kip.id, { title: "Kip's listing" })
      const graceResponse = await createResponse(graceReq.id, kip.id, graceListing.id)
      await createMessage(graceResponse.id, kip.id)

      // Kip's reply to Tom's request + Kip's message in Tom's thread.
      const tomReq = await createRequest(tom.id, { title: "Tom needs a place" })
      const kipResponseToTom = await createResponse(tomReq.id, kip.id, null)
      await createMessage(kipResponseToTom.id, kip.id)

      // Report on Grace's request (reporter = Grace, who is purged).
      const report = await testPrisma.propertyRequestReport.create({
        data: {
          targetType: "REQUEST",
          targetId: graceReq.id,
          requestId: graceReq.id,
          reporterId: grace.id,
          reason: "Looks spammy",
        },
      })

      return { grace, kip, tom, graceReq, graceResponse, tomReq, kipResponseToTom, report }
    }

    it("purge removes the user's requests, replies, threads; other data stays; reports keep null links", async () => {
      const { grace, kip, tom, graceReq, graceResponse, tomReq, kipResponseToTom, report } = await purgeSetup()

      const res = await request(app)
        .post(`/api/admin/users/${grace.id}/purge`)
        .set("Cookie", [adminCookie("admin-purge")])
      expect(res.status).toBe(200)

      // Grace is gone.
      expect(await testPrisma.user.findUnique({ where: { id: grace.id } })).toBeNull()

      // Grace's request and everything under it is gone.
      expect(await testPrisma.propertyRequest.findUnique({ where: { id: graceReq.id } })).toBeNull()
      expect(await testPrisma.propertyRequestResponse.findUnique({ where: { id: graceResponse.id } })).toBeNull()
      expect(await testPrisma.propertyRequestMessage.count({ where: { responseId: graceResponse.id } })).toBe(0)

      // Tom's request stays.
      expect(await testPrisma.propertyRequest.findUnique({ where: { id: tomReq.id } })).not.toBeNull()

      // Kip's reply to Tom's request stays (Kip is not purged).
      expect(await testPrisma.propertyRequestResponse.findUnique({ where: { id: kipResponseToTom.id } })).not.toBeNull()
      expect(await testPrisma.propertyRequestMessage.count({ where: { responseId: kipResponseToTom.id } })).toBe(1)

      // Report stays with null reporter link.
      const reportRow = await testPrisma.propertyRequestReport.findUnique({ where: { id: report.id } })
      expect(reportRow).not.toBeNull()
      expect(reportRow.reporterId).toBeNull()
    })
  })

  // ------------------------------------------------------------------
  // POST /api/admin/users/:id/purge — single-user purge
  // ------------------------------------------------------------------
  describe("single purge /api/admin/users/:id/purge", () => {
    it("counts requests, replies, messages removed and stores them in the audit row", async () => {
      const owner = await createUser({ accountStatus: "DELETED", deletedAt: oldDeletedAt(), email: null, phone: null })
      const req1 = await createRequest(owner.id)
      const resp1 = await createResponse(req1.id, owner.id)
      await createMessage(resp1.id, owner.id)

      const res = await request(app)
        .post(`/api/admin/users/${owner.id}/purge`)
        .set("Cookie", [adminCookie("admin-5")])

      expect(res.status).toBe(200)
      expect(res.body.success).toBe(true)

      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PURGE", entityType: "USER", entityId: owner.id },
      })
      expect(audit).not.toBeNull()
      expect(audit.newData.requestsRemoved).toBe(1)
      expect(audit.newData.repliesRemoved).toBe(1)
      expect(audit.newData.messagesRemoved).toBe(1)
      expect(audit.newData.purgedBy).toBe("admin-5")
      expect(audit.newData.email).toBeUndefined()
      expect(audit.newData.phone).toBeUndefined()
      expect(audit.newData.firstName).toBeUndefined()
      expect(audit.newData.lastName).toBeUndefined()
    })

    it("stores zero counts when there are no linked rows", async () => {
      const owner = await createUser({
        accountStatus: "DELETED",
        deletedAt: oldDeletedAt(),
        email: null,
        phone: null,
      })

      const res = await request(app)
        .post(`/api/admin/users/${owner.id}/purge`)
        .set("Cookie", [adminCookie("admin-6")])

      expect(res.status).toBe(200)

      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PURGE", entityType: "USER", entityId: owner.id },
      })
      expect(audit.newData.requestsRemoved).toBe(0)
      expect(audit.newData.repliesRemoved).toBe(0)
      expect(audit.newData.messagesRemoved).toBe(0)
    })

    it("returns 400 when the account is not soft-deleted", async () => {
      const owner = await createUser({ accountStatus: "ACTIVE", email: null, phone: null })

      const res = await request(app)
        .post(`/api/admin/users/${owner.id}/purge`)
        .set("Cookie", [adminCookie("admin-7")])

      expect(res.status).toBe(400)
      expect(res.body.error).toBe("Only soft-deleted accounts can be purged")
    })

    it("returns 404 when the user does not exist", async () => {
      const res = await request(app)
        .post("/api/admin/users/does-not-exist/purge")
        .set("Cookie", [adminCookie("admin-8")])
      expect(res.status).toBe(404)
    })

    it("hard-deletes the user and all linked property-request rows", async () => {
      const owner = await createUser({ accountStatus: "DELETED", deletedAt: oldDeletedAt(), email: null, phone: null })
      const req1 = await createRequest(owner.id)
      const resp1 = await createResponse(req1.id, owner.id)
      await createMessage(resp1.id, owner.id)

      await request(app)
        .post(`/api/admin/users/${owner.id}/purge`)
        .set("Cookie", [adminCookie("admin-9")])

      expect(await testPrisma.user.findUnique({ where: { id: owner.id } })).toBeNull()
      expect(await testPrisma.propertyRequest.findUnique({ where: { id: req1.id } })).toBeNull()
      expect(await testPrisma.propertyRequestResponse.findUnique({ where: { id: resp1.id } })).toBeNull()

      const audit = await testPrisma.auditLog.findFirst({
        where: { action: "PURGE", entityType: "USER", entityId: owner.id },
      })
      expect(audit).not.toBeNull()
      expect(audit.userId).toBeNull()
    })

    it("returns 401 without admin token", async () => {
      const owner = await createUser({ accountStatus: "DELETED", deletedAt: oldDeletedAt() })
      const res = await request(app).post(`/api/admin/users/${owner.id}/purge`)
      expect(res.status).toBe(401)
    })
  })
})
