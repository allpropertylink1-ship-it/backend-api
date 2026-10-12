import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { signAccessToken, signRefreshToken } from "../../lib/jwt"
import { requireAdmin } from "../../middleware/admin"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import { sendEmail } from "../../services/email"
import { config } from "../../config"
import { generateCsrfToken } from "../../middleware/csrf"
import { setTokenCookies, baseEmailHtml } from "./common"

const router = Router()

router.get("/admin/csrf-token", requireAdmin, async (req, res) => {
  try {
    const adminId = req.adminId
    const token = await generateCsrfToken(undefined, adminId)
    const isProd = process.env.NODE_ENV === "production"
    res.cookie("csrf-token", token, {
      httpOnly: false,
      secure: isProd,
      sameSite: isProd ? "none" as const : "lax" as const,
      maxAge: 24 * 60 * 60 * 1000,
      path: "/",
      ...(isProd ? { domain: ".allpropertylink.co.ke" } : {}),
    })
    res.json({ token })
  } catch {
    res.status(500).json({ error: "Failed to generate CSRF token" })
  }
})

router.post("/admin-login", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "admin-login" }), async (req: Request, res: Response) => {
  try {
    const { email, password, rememberMe } = req.body
    const rm = rememberMe ?? true
    if (!email || !password) {
      res.status(400).json({ error: "Missing email or password" })
      return
    }

    const admin = await prisma.admin.findUnique({ where: { email } })
    if (!admin) {
      res.status(401).json({ error: "Invalid credentials" })
      return
    }

    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      const remaining = Math.ceil((admin.lockedUntil.getTime() - Date.now()) / 1000 / 60)
      res.status(429).json({ error: `Account locked. Try again in ${remaining} minute(s).` })
      return
    }

    if (!admin.passwordHash) {
      res.status(401).json({ error: "Invalid credentials" })
      return
    }

    const valid = await bcrypt.compare(password, admin.passwordHash)
    if (!valid) {
      const newAttempts = admin.failedLoginAttempts + 1
      const lockUntil = newAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : undefined
      await prisma.admin.update({
        where: { id: admin.id },
        data: {
          failedLoginAttempts: newAttempts,
          ...(lockUntil ? { lockedUntil: lockUntil } : {}),
        },
      })
      res.status(401).json({ error: "Invalid credentials" })
      return
    }

    await prisma.admin.update({
      where: { id: admin.id },
      data: { lastLogin: new Date(), failedLoginAttempts: 0, lockedUntil: null },
    })

    const permissions = admin.permissions as Record<string, { read: boolean; write: boolean }> | undefined

    const accessToken = signAccessToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions })
    const refreshToken = signRefreshToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions })

    // Stateful admin sessions (3-session cap, like users) so logout and
    // password-reset revocation actually work. rotateRefreshToken validates
    // the stored row — signature alone is no longer enough.
    // Admin sessions are keyed by adminId: RefreshToken.userId has an FK to
    // users.id, so storing admin.id there violates the FK and 500s login.
    const absoluteExpiry = new Date(Date.now() + (rm ? 30 : 7) * 24 * 60 * 60 * 1000)
    if (rm) {
      const existing = await prisma.refreshToken.findMany({
        where: { adminId: admin.id, revoked: false, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "asc" },
      })
      if (existing.length >= 3) {
        await prisma.refreshToken.update({ where: { id: existing[0].id }, data: { revoked: true } })
      }
    }
    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        adminId: admin.id,
        authMethod: "admin",
        expiresAt: absoluteExpiry,
        rememberMe: rm,
      },
    })

    setTokenCookies(res, accessToken, refreshToken, rm, req)
    // Flag default-password sessions so the admin panel can force a change.
    // The seed no longer overwrites passwordHash, so changing it now sticks.
    const usingDefaultPassword = password === "Admin@123"
    res.json({
      user: { id: admin.id, email: admin.email, fullName: admin.fullName, role: admin.role, authMethod: "admin", permissions },
      requiresPasswordChange: usingDefaultPassword,
    })
  } catch (error) {
    console.error("[AUTH]", "Admin login error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/admin-forgot-password", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "admin-forgot-password" }), async (req: Request, res: Response) => {
  try {
    const { email } = req.body
    if (!email) {
      res.status(400).json({ error: "Email required" })
      return
    }

    const admin = await prisma.admin.findUnique({ where: { email } })
    if (!admin) {
      res.json({ success: true })
      return
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000)
    const hashedToken = crypto.createHash("sha256").update(token).digest("hex")

    await prisma.passwordResetToken.create({
      data: { email, token: hashedToken, expiresAt },
    })

    await sendEmail(email, "Reset your admin password - All Property Link", baseEmailHtml(`
      <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Admin Password Reset</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to set a new password for your admin account. This link expires in 1 hour.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
        <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
          <a href="${config.adminUrl}/login/reset-password?token=${token}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Reset Password</a>
        </td></tr>
      </table>
      <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
    `))

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Admin forgot password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/admin-reset-password", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "admin-reset-password" }), async (req: Request, res: Response) => {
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

    const admin = await prisma.admin.findUnique({ where: { email: resetToken.email } })
    if (!admin) {
      res.status(400).json({ error: "Admin account no longer exists" })
      return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    await prisma.admin.update({
      where: { email: resetToken.email },
      data: { passwordHash },
    })

    // Revoke all refresh tokens for this admin (security event)
    await prisma.refreshToken.updateMany({
      where: { adminId: admin.id },
      data: { revoked: true },
    })

    await prisma.passwordResetToken.update({
      where: { id: resetToken.id },
      data: { usedAt: new Date() },
    })

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Admin reset password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
