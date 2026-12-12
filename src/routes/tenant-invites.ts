import { Router, Request, Response } from "express"
import crypto from "crypto"
import bcrypt from "bcryptjs"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { isPropertyManager } from "../lib/tenant-access"
import { signAccessToken, signRefreshToken } from "../lib/jwt"
import { normalizeKenyanPhone } from "../lib/phone"
import { sendEmail } from "../services/email"
import {
  setTokenCookies,
  baseEmailHtml,
  emailEyebrow,
  emailTitle,
  emailLead,
  emailButton,
  SUPPORT_EMAIL,
  EMAIL_THEME,
} from "./auth/common"
import { config } from "../config"

/**
 * Tenant invites. The owner names the person and the unit; we email a link.
 * The tenant opens the link, sets a password, and gets a normal account with
 * one Tenant record on that unit. Owners can cancel a pending invite.
 */

const router = Router()

const INVITE_DAYS = 14

const INVITE_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  ipAddress: true,
  propertyId: true,
  unitId: true,
  expiresAt: true,
  acceptedAt: true,
  createdAt: true,
  property: { select: { id: true, title: true, internalName: true, city: true, region: true } },
  unit: { select: { id: true, label: true, configuration: true, price: true, pricePeriod: true } },
} as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function cleanName(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, 80) : ""
}

function inviteUrl(token: string): string {
  return `${config.frontendUrl.replace(/\/+$/, "")}/invite/${token}`
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function clientIp(req: Request): string | null {
  const forwarded = req.headers["x-forwarded-for"]
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim() || null
  }
  const realIp = req.headers["x-real-ip"]
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim()
  }
  if (typeof req.ip === "string" && req.ip.trim()) {
    return req.ip
  }
  return null
}

function inviteEmailHtml(params: {
  firstName: string
  inviterName: string
  propertyName: string
  unitLabel: string
  link: string
  existingAccount: boolean
}): string {
  const t = EMAIL_THEME
  return baseEmailHtml(
    emailEyebrow("RENTAL INVITATION")
    + emailTitle(params.existingAccount ? "You were added to a unit" : "You have been invited to your unit")
    + emailLead(`Hi ${esc(params.firstName)}, ${esc(params.inviterName)} invited you to ${esc(params.propertyName)} — ${esc(params.unitLabel)}.`)
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px">`
    + `<tr><td style="background:${t.panelBg};border:1px solid ${t.panelBorder};border-left:3px solid ${t.gold};border-radius:0 10px 10px 0;padding:18px 20px">`
    + `<p style="margin:0 0 6px;font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:10.5px;font-weight:700;letter-spacing:2px;color:${t.goldDeep}">YOUR UNIT</p>`
    + `<p style="margin:0;font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:18px;font-weight:700;line-height:1.35;color:${t.brand}">${esc(params.unitLabel)}</p>`
    + `<p style="margin:6px 0 0;font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:12.5px;letter-spacing:0.6px;text-transform:uppercase;color:${t.muted}">${esc(params.propertyName)}</p>`
    + `</td></tr></table>`
    + (params.existingAccount
      ? emailLead("An account already uses this email, so we added the unit to it. Sign in to see your rent, payments and messages.")
      : emailLead("Open the link and choose a password. That is all you need. Then sign in to see your rent, payments and messages."))
    + emailButton(esc(params.link), params.existingAccount ? "Sign in to see your unit" : "Set my password")
    + `<p style="margin:16px 0 0;font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:${t.faint}">The link works for 14 days. If you did not expect this email, contact <a href="mailto:${SUPPORT_EMAIL}" style="color:${t.brandMid};font-weight:600;text-decoration:none">${SUPPORT_EMAIL}</a>.</p>`,
    esc(`${params.propertyName} — ${params.unitLabel}`)
  )
}

// POST /api/tenant-invites — owner/agent invites a tenant to one unit.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 30, windowMs: 60_000, name: "tenant-invite" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      const body = req.body as {
        firstName?: string
        lastName?: string
        email?: string
        phone?: string
        propertyUnitId?: string
      }
      const firstName = cleanName(body.firstName)
      const lastName = cleanName(body.lastName)
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
      const propertyUnitId = typeof body.propertyUnitId === "string" ? body.propertyUnitId.trim() : ""

      if (!firstName || !lastName || !email || !propertyUnitId) {
        res.status(400).json({ error: "First name, last name, email and unit are required" })
        return
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: "Enter a valid email address", field: "email" })
        return
      }
      let phone: string | null = null
      if (typeof body.phone === "string" && body.phone.trim()) {
        phone = normalizeKenyanPhone(body.phone.trim())
        if (!phone) {
          res.status(400).json({ error: "Enter a valid Kenyan phone number", field: "phone" })
          return
        }
      }

      const unit = await prisma.propertyUnit.findUnique({
        where: { id: propertyUnitId },
        select: {
          id: true,
          propertyId: true,
          label: true,
          configuration: true,
          property: {
            select: {
              id: true,
              title: true,
              internalName: true,
              agentId: true,
              agent: { select: { firstName: true, lastName: true, aplAgentId: true } },
            },
          },
        },
      })
      if (!unit) {
        res.status(404).json({ error: "Unit not found" })
        return
      }
      if (!isPropertyManager({ agentId: unit.property.agentId, agent: unit.property.agent }, req.user)) {
        res.status(403).json({ error: "Not authorized to invite tenants to this unit" })
        return
      }

      const occupied = await prisma.tenant.findFirst({
        where: { propertyUnitId, isActive: true },
        select: { id: true },
      })
      if (occupied) {
        res.status(409).json({ error: "This unit already has an active tenant" })
        return
      }

      const inviter = await prisma.user.findUnique({
        where: { id: req.user.userId },
        select: { firstName: true, lastName: true },
      })
      const inviterName = [inviter?.firstName, inviter?.lastName].filter(Boolean).join(" ") || "The owner"
      const propertyName = unit.property.internalName || unit.property.title
      const unitLabel = unit.label || unit.configuration

      // An account may already exist for this email. Then the invite becomes an
      // "added to a unit" notice: record the tenant now and email a sign-in link.
      const existingUser = await prisma.user.findFirst({
        where: { email, deletedAt: null },
        select: { id: true, firstName: true },
      })
      if (existingUser) {
        const alreadyTenant = await prisma.tenant.findUnique({
          where: { userId: existingUser.id },
          select: { id: true, isActive: true },
        })
        if (alreadyTenant && alreadyTenant.isActive) {
          res.status(409).json({ error: "This account is already a tenant of a unit" })
          return
        }
        if (alreadyTenant) {
          await prisma.tenant.update({
            where: { id: alreadyTenant.id },
            data: { propertyUnitId, isActive: true, moveInDate: new Date() },
          })
        } else {
          await prisma.tenant.create({
            data: { userId: existingUser.id, propertyUnitId, moveInDate: new Date() },
          })
        }
        const link = `${config.frontendUrl.replace(/\/+$/, "")}/auth/login`
        const sent = await sendEmail(
          email,
          `You were added to ${propertyName} — ${unitLabel}`,
          inviteEmailHtml({
            firstName: existingUser.firstName || firstName,
            inviterName,
            propertyName,
            unitLabel,
            link,
            existingAccount: true,
          })
        )
        res.status(201).json({
          mode: "linked",
          emailSent: sent,
          tenant: { propertyUnitId, userId: existingUser.id },
        })
        return
      }

      // Replace any older pending invite for the same email + unit.
      await prisma.tenantInvite.deleteMany({
        where: { email, unitId: propertyUnitId, acceptedAt: null },
      })

      const token = crypto.randomBytes(24).toString("hex")
      const invite = await prisma.tenantInvite.create({
        data: {
          token,
          email,
          firstName,
          lastName,
          phone,
          propertyId: unit.propertyId,
          unitId: propertyUnitId,
          invitedById: isAdmin(req) ? null : req.user.userId,
          expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
        },
        select: INVITE_SELECT,
      })

      const link = inviteUrl(token)
      const sent = await sendEmail(
        email,
        `${inviterName} invited you to ${propertyName} — ${unitLabel}`,
        inviteEmailHtml({
          firstName,
          inviterName,
          propertyName,
          unitLabel,
          link,
          existingAccount: false,
        })
      )

      res.status(201).json({
        mode: "invited",
        invite,
        inviteUrl: link,
        emailSent: sent,
      })
    } catch (error) {
      console.error("[TENANT-INVITES]", "create error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// GET /api/tenant-invites — pending invites on the caller's properties.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const where: Record<string, unknown> = { acceptedAt: null, expiresAt: { gt: new Date() } }
    if (!isAdmin(req)) {
      if (req.user.aplAgentId) {
        where.property = { OR: [{ agentId: req.user.userId }, { agent: { aplAgentId: req.user.aplAgentId } }] }
      } else {
        where.property = { agentId: req.user.userId }
      }
    }
    const invites = await prisma.tenantInvite.findMany({
      where: where as never,
      select: INVITE_SELECT,
      orderBy: { createdAt: "desc" },
    })
    res.json({ invites })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/tenant-invites/:token — public details for the invite page.
router.get(
  "/:token",
  rateLimitMiddleware({ max: 60, windowMs: 60_000, name: "tenant-invite-read" }),
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token)
      const invite = await prisma.tenantInvite.findUnique({
        where: { token },
        select: {
          ...INVITE_SELECT,
          invitedById: true,
        },
      })
      if (!invite) {
        res.status(404).json({ error: "This invitation link is not valid" })
        return
      }
      if (invite.acceptedAt) {
        res.status(410).json({ error: "This invitation was already used. Sign in to see your unit.", code: "ALREADY_USED" })
        return
      }
      if (invite.expiresAt < new Date()) {
        res.status(410).json({ error: "This invitation has expired. Ask the owner to send a new one.", code: "EXPIRED" })
        return
      }
      // Record the IP that first opened this invite link (IP binding).
      const ip = clientIp(req)
      if (ip && !invite.ipAddress) {
        await prisma.tenantInvite.update({
          where: { token },
          data: { ipAddress: ip },
        })
      }

      let inviterName = ""
      if (invite.invitedById) {
        const inviter = await prisma.user.findUnique({
          where: { id: invite.invitedById },
          select: { firstName: true, lastName: true },
        })
        inviterName = [inviter?.firstName, inviter?.lastName].filter(Boolean).join(" ")
      }
      res.json({
        invite: {
          firstName: invite.firstName,
          lastName: invite.lastName,
          email: invite.email,
          phone: invite.phone,
          ipAddress: invite.ipAddress || ip,
          expiresAt: invite.expiresAt,
          property: {
            title: invite.property.title,
            internalName: invite.property.internalName,
            city: invite.property.city,
            region: invite.property.region,
          },
          unit: invite.unit,
          inviterName,
        },
      })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// POST /api/tenant-invites/:token/accept — tenant sets a password, gets a session.
router.post(
  "/:token/accept",
  rateLimitMiddleware({ max: 10, windowMs: 60_000, name: "tenant-invite-accept" }),
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token)
      const body = req.body as { password?: string; phone?: string }
      const password = typeof body.password === "string" ? body.password : ""

      if (password.length < 8) {
        res.status(400).json({ error: "Use at least 8 characters for your password", field: "password" })
        return
      }

      const invite = await prisma.tenantInvite.findUnique({
        where: { token },
        select: {
          id: true, email: true, firstName: true, lastName: true, phone: true,
          ipAddress: true,
          unitId: true, propertyId: true, expiresAt: true, acceptedAt: true,
        },
      })
      if (!invite) {
        res.status(404).json({ error: "This invitation link is not valid" })
        return
      }
      if (invite.acceptedAt) {
        res.status(410).json({ error: "This invitation was already used. Sign in to see your unit.", code: "ALREADY_USED" })
        return
      }
      if (invite.expiresAt < new Date()) {
        res.status(410).json({ error: "This invitation has expired. Ask the owner to send a new one.", code: "EXPIRED" })
        return
      }

      const taken = await prisma.user.findFirst({
        where: { email: invite.email, deletedAt: null },
        select: { id: true },
      })
      if (taken) {
        res.status(409).json({
          error: "An account already uses this email. Sign in with it to see your unit.",
          code: "ACCOUNT_EXISTS",
        })
        return
      }

      // IP binding: if the invite link was opened before, the accept must come
      // from the same IP address. This stops someone who intercepted the email
      // from using the invite on a different network.
      const ip = clientIp(req)
      if (invite.ipAddress && ip && invite.ipAddress !== ip) {
        res.status(403).json({
          error: "This invitation can only be accepted from the same device that opened the link.",
          code: "IP_MISMATCH",
        })
        return
      }

      const occupied = await prisma.tenant.findFirst({
        where: { propertyUnitId: invite.unitId, isActive: true },
        select: { id: true },
      })
      if (occupied) {
        res.status(409).json({ error: "This unit is no longer free. Ask the owner for another unit." })
        return
      }

      let phone = invite.phone
      if (typeof body.phone === "string" && body.phone.trim()) {
        phone = normalizeKenyanPhone(body.phone.trim())
        if (!phone) {
          res.status(400).json({ error: "Enter a valid Kenyan phone number", field: "phone" })
          return
        }
      }

      const passwordHash = await bcrypt.hash(password, 12)
      const now = new Date()

      const result = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: invite.email,
            emailVerified: now,
            passwordHash,
            firstName: invite.firstName,
            lastName: invite.lastName,
            phone,
            role: "APPLICANT",
            userTypes: ["CUSTOMER"],
            primaryUserType: "CUSTOMER",
            onboardingComplete: true,
            accountStatus: "ACTIVE",
            acceptedTermsAt: now,
            ageConfirmed: true,
            termsVersion: "2026-09-17",
          },
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, role: true },
        })
        await tx.tenant.create({
          data: { userId: user.id, propertyUnitId: invite.unitId, moveInDate: now },
        })
        await tx.tenantInvite.update({
          where: { id: invite.id },
          data: { acceptedAt: now },
        })
        return user
      })

      const jwtEmail = result.email || result.phone || ""
      const accessToken = signAccessToken({ userId: result.id, email: jwtEmail, role: result.role, authMethod: "user" })
      const refreshToken = signRefreshToken({ userId: result.id, email: jwtEmail, role: result.role, authMethod: "user" })
      await prisma.refreshToken.create({
        data: {
          token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
          userId: result.id,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      })
      setTokenCookies(res, accessToken, refreshToken, true, req)

      res.status(201).json({
        success: true,
        user: {
          id: result.id,
          email: result.email,
          firstName: result.firstName,
          lastName: result.lastName,
          phone: result.phone,
          role: result.role,
        },
      })
    } catch (error) {
      console.error("[TENANT-INVITES]", "accept error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// DELETE /api/tenant-invites/:id — cancel a pending invite.
router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const id = String(req.params.id)
    const invite = await prisma.tenantInvite.findUnique({
      where: { id },
      select: {
        id: true,
        property: {
          select: { agentId: true, agent: { select: { aplAgentId: true } } },
        },
      },
    })
    if (!invite) {
      res.status(404).json({ error: "Invite not found" })
      return
    }
    if (!isPropertyManager({ agentId: invite.property.agentId, agent: invite.property.agent }, req.user)) {
      res.status(403).json({ error: "Not authorized to cancel this invite" })
      return
    }
    await prisma.tenantInvite.delete({ where: { id } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
