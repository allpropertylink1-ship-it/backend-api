import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest"
import request from "supertest"
import express from "express"
import cookieParser from "cookie-parser"
import jwt from "jsonwebtoken"
import { setupTestDatabase, teardownTestDatabase, cleanDatabase, prisma } from "./setup"
import agentDashboardRoutes from "@/routes/agent/dashboard"
import { authenticate } from "@/middleware/auth"
import { resolveAplAgentId } from "@/middleware/agent"
import { rateLimitMiddleware } from "@/middleware/rate-limit"

const ACCESS_SECRET = "test-access-secret"

function adminToken(payload = {}) {
  return jwt.sign(
    { userId: "admin-1", adminId: "admin-1", email: "admin@test.com", role: "SUPER_ADMIN", authMethod: "admin", ...payload },
    ACCESS_SECRET
  )
}

function agentToken(aplAgentId: string, payload = {}) {
  return jwt.sign(
    { userId: `user-${aplAgentId}`, aplAgentId, email: `agent${aplAgentId}@test.com`, role: "AGENT", authMethod: "agent", ...payload },
    ACCESS_SECRET
  )
}

function userToken(userId: string, aplAgentId: string | null = null, payload = {}) {
  return jwt.sign(
    { userId, aplAgentId, email: `user${userId}@test.com`, role: "APPLICANT", authMethod: "user", ...payload },
    ACCESS_SECRET
  )
}

describe("Agent Dashboard Routes - Integration", () => {
  let app: express.Express
  let testPrisma: typeof prisma

  beforeAll(async () => {
    const setup = await setupTestDatabase()
    testPrisma = setup.prisma

    app = express()
    app.use(express.json())
    app.use(cookieParser())
    app.use("/api/agent", agentDashboardRoutes)
  })

  afterAll(async () => {
    await teardownTestDatabase()
  })

  beforeEach(async () => {
    await cleanDatabase()
  })

  afterEach(async () => {
    // Additional cleanup if needed
  })

  describe("POST /api/agent/referrals/:id/properties", () => {
    let agent: any
    let referral: any
    let agentCookie: string

    beforeEach(async () => {
      // Create APL Agent
      agent = await testPrisma.aplAgent.create({
        data: {
          fullName: "Test Agent",
          email: "agent@test.com",
          phone: "+254700000000",
          agentCode: "AGT001",
          passwordHash: "hashed",
          status: "ACTIVE",
        },
      })

      // Create referred user with KYC VERIFIED
      referral = await testPrisma.user.create({
        data: {
          email: "referral@test.com",
          firstName: "John",
          lastName: "Doe",
          role: "APPLICANT",
          aplAgentId: agent.id,
          kycStatus: "VERIFIED",
          accountStatus: "ACTIVE",
        },
      })

      agentCookie = `access_token=${agentToken(agent.id)}`
    })

    const validPropertyData = {
      title: "Beautiful 3BR Apartment",
      description: "Spacious apartment in prime location with modern amenities",
      price: 5000000,
      currency: "KES",
      propertyType: "APARTMENT",
      listingPurpose: "FOR_SALE",
      address: "123 Riverside Drive",
      city: "Nairobi",
      region: "Nairobi County",
      bedrooms: 3,
      bathrooms: 2,
      area: 1500,
      features: ["parking", "pool", "garden"],
      images: ["https://example.com/image1.jpg"],
      latitude: -1.2921,
      longitude: 36.8219,
    }

    it("creates property for KYC-verified referral - returns 201", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(validPropertyData)

      expect(res.status).toBe(201)
      expect(res.body.property).toBeDefined()
      expect(res.body.property.title).toBe(validPropertyData.title)
      expect(res.body.property.agentId).toBe(referral.id)
      expect(res.body.property.moderationStatus).toBe("APPROVED")
      expect(res.body.property.isPublished).toBe(true)
      expect(res.body.property.publishedAt).toBeDefined()
    })

    it("creates property with correct slug", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(validPropertyData)

      expect(res.body.property.slug).toMatch(/^beautiful-3br-apartment/)
    })

    it("returns 403 when referral KYC is not VERIFIED", async () => {
      const unverifiedReferral = await testPrisma.user.create({
        data: {
          email: "unverified@test.com",
          firstName: "Jane",
          lastName: "Smith",
          role: "APPLICANT",
          aplAgentId: agent.id,
          kycStatus: "PENDING",
          accountStatus: "ACTIVE",
        },
      })

      const res = await request(app)
        .post(`/api/agent/referrals/${unverifiedReferral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(validPropertyData)

      expect(res.status).toBe(403)
      expect(res.body.error).toContain("KYC verified")
    })

    it("returns 404 when referral not found", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/non-existent-id/properties`)
        .set("Cookie", [agentCookie])
        .send(validPropertyData)

      expect(res.status).toBe(404)
      expect(res.body.error).toContain("Referred user not found")
    })

    it("returns 404 when referral belongs to different agent", async () => {
      const otherAgent = await testPrisma.aplAgent.create({
        data: {
          fullName: "Other Agent",
          email: "other@test.com",
          phone: "+254700000001",
          agentCode: "AGT002",
          passwordHash: "hashed",
          status: "ACTIVE",
        },
      })

      const otherReferral = await testPrisma.user.create({
        data: {
          email: "other-referral@test.com",
          firstName: "Other",
          lastName: "User",
          role: "APPLICANT",
          aplAgentId: otherAgent.id,
          kycStatus: "VERIFIED",
          accountStatus: "ACTIVE",
        },
      })

      const res = await request(app)
        .post(`/api/agent/referrals/${otherReferral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(validPropertyData)

      expect(res.status).toBe(404)
      expect(res.body.error).toContain("Referred user not found")
    })

    it("returns 400 for missing required fields", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send({
          title: "Incomplete",
          // missing description, address, city, region, propertyType
        })

      expect(res.status).toBe(400)
      expect(res.body.error).toBeDefined()
    })

    it("returns 400 for invalid property type", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send({ ...validPropertyData, propertyType: "INVALID" })

      expect(res.status).toBe(400)
    })

    it("returns 400 for negative price", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send({ ...validPropertyData, price: -100 })

      expect(res.status).toBe(400)
    })

    it("returns 401 without authentication", async () => {
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .send(validPropertyData)

      expect(res.status).toBe(401)
    })

    it("returns 401 with user token (not agent)", async () => {
      const userCookie = `access_token=${userToken("user-1", agent.id)}`
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [userCookie])
        .send(validPropertyData)

      expect(res.status).toBe(401)
    })

    it("creates in-app notification for referral", async () => {
      await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(validPropertyData)

      const notifications = await testPrisma.notification.findMany({
        where: { userId: referral.id },
      })

      expect(notifications).toHaveLength(1)
      expect(notifications[0].type).toBe("SYSTEM")
      expect(notifications[0].title).toContain("New Listing Created")
      expect(notifications[0].message).toContain(validPropertyData.title)
      expect(notifications[0].link).toContain(validPropertyData.city.toLowerCase())
    })

    it("rate limits after 10 requests per hour", async () => {
      for (let i = 0; i < 10; i++) {
        const res = await request(app)
          .post(`/api/agent/referrals/${referral.id}/properties`)
          .set("Cookie", [agentCookie])
          .send({ ...validPropertyData, title: `Property ${i}` })
        expect([201, 400, 403, 404, 429]).toContain(res.status)
      }

      // 11th request should be rate limited
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send({ ...validPropertyData, title: "Property 11" })

      expect(res.status).toBe(429)
      expect(res.body.error).toContain("Too many requests")
    })

    it("creates property with all optional fields", async () => {
      const dataWithOptionals = {
        ...validPropertyData,
        listingPurpose: "FOR_RENT_LONG_TERM",
        subType: "penthouse",
        features: ["parking", "pool", "gym", "security"],
        images: ["https://example.com/1.jpg", "https://example.com/2.jpg"],
      }

      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(dataWithOptionals)

      expect(res.status).toBe(201)
      expect(res.body.property.listingPurpose).toBe("FOR_RENT_LONG_TERM")
      expect(res.body.property.features).toEqual(dataWithOptionals.features)
      expect(res.body.property.images).toEqual(dataWithOptionals.images)
    })

    it("defaults currency to KES when not provided", async () => {
      const { currency, ...dataWithoutCurrency } = validPropertyData
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(dataWithoutCurrency)

      expect(res.status).toBe(201)
      expect(res.body.property.currency).toBe("KES")
    })

    it("defaults empty arrays for features and images", async () => {
      const { features, images, ...dataWithoutArrays } = validPropertyData
      const res = await request(app)
        .post(`/api/agent/referrals/${referral.id}/properties`)
        .set("Cookie", [agentCookie])
        .send(dataWithoutArrays)

      expect(res.status).toBe(201)
      expect(res.body.property.features).toEqual([])
      expect(res.body.property.images).toEqual([])
    })
  })
})