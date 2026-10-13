import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { signAccessToken, signRefreshToken } from "../../lib/jwt"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import { sendEmail } from "../../services/email"
import { config } from "../../config"
import { normalizeKenyanPhone, phoneLookupVariants } from "../../lib/phone"
import { setTokenCookies, clearTokenCookies, baseEmailHtml, FRONTEND_URL } from "./common"

const router = Router()

router.post("/agent-login", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "agent-login" }), async (req: Request, res: Response) => {
  try {
    const { agentCode: rawCode, password, rememberMe } = req.body
    const rm = rememberMe ?? true
    const trimmedCode = typeof rawCode === "string" ? rawCode.trim() : rawCode
    // Rep codes are case-insensitive (lookup + directory already normalize).
    // Emails keep their form for the email branch below.
    const agentCode = typeof trimmedCode === "string" && !trimmedCode.includes("@")
      ? trimmedCode.toUpperCase()
      : trimmedCode
    // Precise credential errors: missing identifier vs unknown ID/email vs
    // wrong password each get their own message + code + field.
    if (!agentCode) {
      res.status(400).json({ error: "Enter your Agent ID or email address", code: "IDENTIFIER_REQUIRED", field: "agentCode" })
      return
    }
    if (!password) {
      res.status(400).json({ error: "Enter your password", code: "PASSWORD_REQUIRED", field: "password" })
      return
    }

    const isEmail = agentCode.includes("@")
    if (isEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(agentCode)) {
      res.status(400).json({ error: "That email address looks invalid. Check for typos and try again.", code: "INVALID_EMAIL", field: "agentCode" })
      return
    }

    const agent = isEmail
      ? await prisma.aplAgent.findUnique({ where: { email: agentCode } })
      : await prisma.aplAgent.findUnique({ where: { agentCode } })
    if (!agent) {
      if (isEmail) {
        res.status(401).json({ error: "No representative account found with this email address. Check the spelling and try again.", code: "EMAIL_NOT_FOUND", field: "agentCode" })
      } else {
        res.status(401).json({ error: "No representative account found with this ID. Check the code and try again.", code: "AGENT_CODE_NOT_FOUND", field: "agentCode" })
      }
      return
    }
    if (!agent.passwordHash) {
      res.status(401).json({ error: "Account not activated. Check your email for the activation link." })
      return
    }

    const requiresPasswordChange = agent.mustChangePassword

    // Phase 1 (2026-09): departed reps are INACTIVE and can never sign in.
    if (agent.status !== "ACTIVE") {
      const reason = agent.suspendedReason ? ` Reason: ${agent.suspendedReason}` : ""
      res.status(403).json({ error: `Account is not active.${reason} Contact support.` })
      return
    }

    const valid = await bcrypt.compare(password, agent.passwordHash)
    if (!valid) {
      res.status(401).json({ error: "Incorrect password. Please try again or reset your password.", code: "INCORRECT_PASSWORD", field: "password" })
      return
    }

    let linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agent.id }, select: { id: true } })
    if (!linkedUser) {
      // Check if a user with this email already exists (from migration).
      // Phase 1 (2026-09): also match by phone — a rep email correction
      // (e.g. Lucy) must link the existing row, never spawn a duplicate.
      let existingUser = await prisma.user.findFirst({ where: { email: agent.email, deletedAt: null } })
      if (!existingUser && agent.phone) {
        // Phone formats vary (+254... vs 07...); compare all stored shapes.
        const normPhone = normalizeKenyanPhone(agent.phone)
        existingUser = await prisma.user.findFirst({
          where: normPhone
            ? { phone: { in: phoneLookupVariants(normPhone) }, deletedAt: null }
            : { phone: agent.phone, deletedAt: null },
        })
      }
      if (existingUser) {
        linkedUser = await prisma.user.update({
          where: { id: existingUser.id },
          data: {
            aplAgentId: agent.id, isAgent: true, role: "AGENT", accountStatus: "ACTIVE",
            ...(existingUser.email !== agent.email ? { email: agent.email } : {}),
          },
          select: { id: true },
        })
      } else {
        const nameParts = agent.fullName.trim().split(/\s+/)
        linkedUser = await prisma.user.create({
          data: {
            email: agent.email,
            firstName: nameParts[0] || agent.fullName,
            lastName: nameParts.slice(1).join(" ") || ".",
            phone: agent.phone,
            role: "AGENT",
            isAgent: true,
            aplAgentId: agent.id,
            accountStatus: "ACTIVE",
          },
          select: { id: true },
        })
      }
    }

    const accessToken = signAccessToken({
      userId: linkedUser.id,
      aplAgentId: agent.id,
      email: agent.email,
      role: "AGENT",
      authMethod: "agent",
    })
    const refreshToken = signRefreshToken({
      userId: linkedUser.id,
      aplAgentId: agent.id,
      email: agent.email,
      role: "AGENT",
      authMethod: "agent",
    })

    const absoluteExpiry = new Date(Date.now() + (rm ? 30 : 7) * 24 * 60 * 60 * 1000)

    if (rm) {
      const existing = await prisma.refreshToken.findMany({
        where: { userId: linkedUser.id, revoked: false, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "asc" },
      })
      if (existing.length >= 3) {
        await prisma.refreshToken.update({ where: { id: existing[0].id }, data: { revoked: true } })
      }
    }

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: linkedUser.id,
        authMethod: "agent",
        expiresAt: absoluteExpiry,
        rememberMe: rm,
      },
    })

    setTokenCookies(res, accessToken, refreshToken, rm, req)
    res.json({
      user: {
        id: linkedUser.id,
        email: agent.email,
        firstName: agent.fullName.split(" ")[0] || agent.fullName,
        lastName: agent.fullName.split(" ").slice(1).join(" ") || "",
        role: "AGENT",
        isAgent: true,
        aplAgentId: agent.id,
        agentCode: agent.agentCode,
        fullName: agent.fullName,
        authMethod: "agent",
      },
      requiresPasswordChange,
    })
  } catch (error) {
    console.error("[AUTH]", "APL Representative login error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/agent-forgot-password", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "agent-forgot-password" }), async (req: Request, res: Response) => {
  try {
    const { agentCode, email } = req.body
    const identifier = agentCode || email
    if (!identifier) {
      res.status(400).json({ error: "APL Representative code or email required" })
      return
    }

    // Rep codes are case-insensitive; pasted codes often carry whitespace.
    const normCode = typeof agentCode === "string" ? agentCode.trim().toUpperCase() : agentCode
    const where = agentCode ? { agentCode: normCode } : { email }
    const agent = await prisma.aplAgent.findUnique({ where: where as any })
    if (!agent) {
      res.json({ success: true })
      return
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000)
    const hashedToken = crypto.createHash("sha256").update(token).digest("hex")
    await prisma.passwordResetToken.create({
      data: { email: agent.email, token: hashedToken, expiresAt },
    })

    const emailDelivered = await sendEmail(agent.email, "Reset your APL Representative password - All Property Link", `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
        <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Reset Your APL Representative Password</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to set a new password. This link expires in 1 hour.</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
          <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
            <a href="${FRONTEND_URL}/auth/agent-reset-password?token=${token}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Reset Password</a>
          </td></tr>
        </table>
        <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
      </div>
    `)

    if (!emailDelivered && !config.isProduction) {
      res.json({ success: true, debug: { resetLink: `${FRONTEND_URL}/auth/agent-reset-password?token=${token}` } })
      return
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "APL Representative forgot password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/agent-reset-password", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "agent-reset-password" }), async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body
    if (!token || !password) {
      res.status(400).json({ error: "Token and password required" })
      return
    }
    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" })
    }
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      return res.status(400).json({ error: "Password must contain uppercase, lowercase, and a number" })
    }

    const hashed = crypto.createHash("sha256").update(token).digest("hex")
    const resetToken = await prisma.passwordResetToken.findUnique({ where: { token: hashed } })
    if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
      res.status(400).json({ error: "Invalid or expired reset token" })
      return
    }

    const agent = await prisma.aplAgent.findUnique({ where: { email: resetToken.email } })
    if (!agent) {
      res.status(400).json({ error: "This account no longer exists. Please contact support." })
      return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    await prisma.aplAgent.update({
      where: { email: resetToken.email },
      data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
    })

    // Revoke all refresh tokens for this agent (security event)
    const linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agent.id } })
    if (linkedUser) {
      await prisma.refreshToken.updateMany({
        where: { userId: linkedUser.id },
        data: { revoked: true },
      })
    }

    await prisma.passwordResetToken.update({
      where: { id: resetToken.id },
      data: { usedAt: new Date() },
    })

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "APL Representative reset password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/agent-activate", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "agent-activate" }), async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body
    if (!token || !password) {
      res.status(400).json({ error: "Token and password required" })
      return
    }
    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" })
    }
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      return res.status(400).json({ error: "Password must contain uppercase, lowercase, and a number" })
    }

    const hashed = crypto.createHash("sha256").update(token).digest("hex")
    const resetToken = await prisma.passwordResetToken.findUnique({ where: { token: hashed } })
    if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
      res.status(400).json({ error: "Invalid or expired activation link. Contact your administrator." })
      return
    }

    const agent = await prisma.aplAgent.findUnique({ where: { email: resetToken.email } })
    if (!agent) {
      res.status(400).json({ error: "This account no longer exists. Please contact support." })
      return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    await prisma.aplAgent.update({
      where: { email: resetToken.email },
      data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
    })

    // Revoke all refresh tokens for this agent (security event)
    const linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agent.id } })
    if (linkedUser) {
      await prisma.refreshToken.updateMany({
        where: { userId: linkedUser.id },
        data: { revoked: true },
      })
    }

    await prisma.passwordResetToken.update({
      where: { id: resetToken.id },
      data: { usedAt: new Date() },
    })

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "APL Representative activate error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/agent-verify-email-change", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "agent-verify-email-change" }), async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body
    if (!token || !password) {
      res.status(400).json({ error: "Token and password required" }); return
    }
    if (password.length < 8) {
      res.status(400).json({ error: "Password must be at least 8 characters" }); return
    }

    const hashedToken = crypto.createHash("sha256").update(token).digest("hex")
    const agent = await prisma.aplAgent.findFirst({
      where: { emailChangeToken: hashedToken, pendingEmail: { not: null } },
    })
    if (!agent || !agent.emailChangeTokenExpiry || agent.emailChangeTokenExpiry < new Date()) {
      res.status(400).json({ error: "Invalid or expired verification link. Contact your administrator to resend it." }); return
    }

    const newEmail = agent.pendingEmail!
    const existing = await prisma.aplAgent.findUnique({ where: { email: newEmail } })
    if (existing) {
      res.status(409).json({ error: "This email is already in use by another representative. Contact your administrator." }); return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const oldEmail = agent.email

    await prisma.aplAgent.update({
      where: { id: agent.id },
      data: {
        email: newEmail,
        pendingEmail: null,
        emailChangeToken: null,
        emailChangeTokenExpiry: null,
        passwordHash,
        passwordChangedAt: new Date(),
        mustChangePassword: false,
      },
    })

    // Revoke all refresh tokens for this agent (security event)
    const linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agent.id } })
    if (linkedUser) {
      await prisma.refreshToken.updateMany({
        where: { userId: linkedUser.id },
        data: { revoked: true },
      })
    }

    const user = await prisma.user.findFirst({ where: { aplAgentId: agent.id } })
    if (user) {
      const userHash = await bcrypt.hash(password, 12)
      await prisma.user.update({ where: { id: user.id }, data: { email: newEmail, passwordHash: userHash } })
    }

    await sendEmail(
      oldEmail,
      "Your APL Representative email has been changed - All Property Link",
      `
        <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
          <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Email Changed Successfully</h2>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">The email on your APL Representative account has been changed from <strong>${oldEmail}</strong> to <strong>${newEmail}</strong>.</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">If you did not authorize this change, please contact support immediately.</p>
          <p style="margin:0;font-size:13px;color:#75716B">All Property Link</p>
        </div>
      `,
    )

    res.json({ success: true, message: "Email verified and password set successfully." })
  } catch (error) {
    console.error("[AUTH]", "Verify email change error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
