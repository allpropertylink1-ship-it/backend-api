import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

router.post("/", requireAdmin, (req, res, next) => { if (req.adminRole !== "SUPER_ADMIN") { res.status(403).json({ error: "Only super admins can manage fixture data" }); return }; next() }, async (req: Request, res: Response) => {
  const action = req.body.action as string
  if (action === "rep-pass") {
    const email = req.body.email as string
    const password = req.body.password as string
    const hash = await bcrypt.hash(password, 12)
    const ag = await prisma.aplAgent.updateMany({
      where: { email },
      data: { passwordHash: hash, mustChangePassword: false },
    })
    const user = await prisma.user.findFirst({ where: { aplAgent: { email } } })
    if (user) await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hash } })
    res.json({ repPassUpdated: ag.count, linkedUserUpdated: !!user })
    return
  }
  if (action === "otp") {
    const identifier = req.body.identifier as string
    const code = req.body.code as string
    const agentCode = req.body.agentCode as string | undefined
    let referredByAgentCode: string | null = null
    if (agentCode) {
      const agent = await prisma.aplAgent.findUnique({ where: { agentCode } })
      if (!agent) {
        res.status(400).json({ error: "Unknown agentCode" })
        return
      }
      referredByAgentCode = agent.agentCode
    }
    const hashed = crypto.createHash("sha256").update(code).digest("hex")
    await prisma.otpToken.create({
      data: {
        identifier,
        token: hashed,
        type: "EMAIL_VERIFICATION",
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        metadata: {
          email: identifier,
          passwordHash: await bcrypt.hash((req.body.password as string) || "UserTest@321", 12),
          firstName: (req.body.firstName as string) || "Review",
          lastName: (req.body.lastName as string) || "Test",
          ...(referredByAgentCode ? { referredByAgentCode } : {}),
          userType: (req.body.userType as string) || "PROPERTY_OWNER",
        } as never,
      },
    })
    res.json({ otpCreated: true })
    return
  }
  if (action === "peek") {
    const email = req.body.email as string
    const user = await prisma.user.findFirst({ where: { email } })
    const otp = await prisma.otpToken.findFirst({ where: { identifier: email }, orderBy: { createdAt: "desc" } })
    if (user) {
      res.json({
        userId: user.id,
        aplAgentId: user.aplAgentId,
        referredByAgentCode: user.referredByAgentCode,
        emailVerified: user.emailVerified ? "set" : "null",
        otpMetadata: otp ? otp.metadata : null,
      })
      return
    }
    res.json({ user: null, otpMetadata: otp ? otp.metadata : null })
    return
  }
  if (action === "list-test-users") {
    const users = await prisma.user.findMany({
      where: testUsersWhere(),
      select: { id: true, email: true, createdAt: true, aplAgentId: true, referredByAgentCode: true },
      orderBy: { createdAt: "asc" },
    })
    res.json({ count: users.length, users })
    return
  }
  if (action === "delete-test-users") {
    const confirmed = req.body.confirm
    if (confirmed !== "DELETE-TEST-USERS") {
      res.json({ ok: false, error: "confirm=DELETE-TEST-USERS required" })
      return
    }
    const users = await prisma.user.findMany({ where: testUsersWhere(), select: { id: true, email: true } })
    const ids = users.map((u) => u.id)
    const emails = users.map((u) => u.email).filter((e): e is string => !!e)
    const result = await prisma.$transaction([
      prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } }),
      prisma.session.deleteMany({ where: { userId: { in: ids } } }),
      prisma.otpToken.deleteMany({ where: { identifier: { in: emails } } }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ])
    res.json({ ok: true, usersDeleted: result[3].count, refreshTokensDeleted: result[0].count, sessionsDeleted: result[1].count, otpsDeleted: result[2].count, emails })
    return
  }
  if (action === "kyc-audit") {
    const docs = await prisma.kycDocument.findMany({
      select: { id: true, userId: true, frontImage: true, backImage: true, businessPermit: true },
    })
    const affected = docs.filter((d) => [d.frontImage, d.backImage, d.businessPermit].some((v) => v && v.includes("allpropertylink.com")))
    const urls = Array.from(new Set(affected.flatMap((d) => [d.frontImage, d.backImage, d.businessPermit]).filter((v): v is string => !!v && v.includes("allpropertylink.com"))))
    const probes: Record<string, string> = {}
    for (const u of urls.slice(0, 25)) {
      try {
        const controller = new AbortController()
        const t = setTimeout(() => controller.abort(), 6000)
        const r = await fetch(u, { method: "HEAD", signal: controller.signal })
        clearTimeout(t)
        probes[u] = r.status === 200 ? "alive" : `dead(${r.status})`
      } catch (e) {
        probes[u] = "dead(timeout/error)"
      }
    }
    res.json({ affectedDocs: affected.length, totalUrls: urls.length, probes, samples: affected.slice(0, 20).map((d) => ({ id: d.id, front: d.frontImage, back: d.backImage, permit: d.businessPermit })) })
    return
  }
  // One-shot: replace every dead remote image reference with the local no-photo placeholder.
  // Legacy name "sweep-cloudinary" kept as alias for existing admin tooling.
  if (action === "sweep-legacy-images" || action === "sweep-cloudinary") {
    const PLACEHOLDER = "/uploads/misc/no-photo.jpg"
    const isDead = (v: string | null) => !!v && (v.includes("res.cloudinary.com") || v.includes("via.placeholder.com"))
    const counts = { kyc: 0, userAvatar: 0, properties: 0, services: 0 }

    const docs = await prisma.kycDocument.findMany({ select: { id: true, frontImage: true, backImage: true, businessPermit: true } })
    for (const d of docs) {
      const updates: Record<string, string> = {}
      for (const [field, val] of [["frontImage", d.frontImage], ["backImage", d.backImage], ["businessPermit", d.businessPermit]] as const) {
        if (isDead(val)) updates[field] = PLACEHOLDER
      }
      if (Object.keys(updates).length > 0) {
        await prisma.kycDocument.update({ where: { id: d.id }, data: updates })
        counts.kyc++
      }
    }

    const users = await prisma.user.findMany({ select: { id: true, avatar: true } })
    for (const u of users) {
      if (isDead(u.avatar)) {
        await prisma.user.update({ where: { id: u.id }, data: { avatar: PLACEHOLDER } })
        counts.userAvatar++
      }
    }

    const props = await prisma.property.findMany({ select: { id: true, images: true } })
    for (const prop of props) {
      const imgs = Array.isArray(prop.images) ? (prop.images as string[]) : []
      if (imgs.some(isDead)) {
        await prisma.property.update({
          where: { id: prop.id },
          data: { images: imgs.map((u) => (isDead(u) ? PLACEHOLDER : u)) },
        })
        counts.properties++
      }
    }

    const svcs = await prisma.serviceListing.findMany({ select: { id: true, images: true } })
    for (const s of svcs) {
      const imgs = Array.isArray(s.images) ? (s.images as string[]) : []
      if (imgs.some(isDead)) {
        await prisma.serviceListing.update({
          where: { id: s.id },
          data: { images: imgs.map((u) => (isDead(u) ? PLACEHOLDER : u)) },
        })
        counts.services++
      }
    }

    res.json({ ok: true, placeholder: PLACEHOLDER, counts })
    return
  }
  res.status(400).json({ error: "Unknown action" })
})

function testUsersWhere(): Prisma.UserWhereInput {
  return {
    OR: [
      { email: { startsWith: "reviewtest" } },
      { email: { startsWith: "verifytestuser" } },
      { email: { startsWith: "fixverify" } },
      { email: { startsWith: "batchuser" } },
      { email: { startsWith: "regtest" } },
      { email: { endsWith: "@example.com" }, firstName: "Review", lastName: "Test" },
    ],
  }
}

export default router