import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../lib/prisma"
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../lib/jwt"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { sendEmail } from "../services/email"

const router = Router()

function setTokenCookies(res: Response, accessToken: string, refreshToken: string): void {
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "none" as const,
    path: "/",
  }
  res.cookie("access_token", accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000,
  })
  res.cookie("refresh_token", refreshToken, {
    ...cookieOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/api/auth",
  })
}

function clearTokenCookies(res: Response): void {
  res.clearCookie("access_token", { path: "/" })
  res.clearCookie("refresh_token", { path: "/api/auth" })
}

router.post("/register", rateLimitMiddleware({ max: 3, windowMs: 60000, name: "register" }), async (req: Request, res: Response) => {
  try {
    const { email, password, firstName, lastName, phone } = req.body
    if (!email || !password || !firstName || !lastName) {
      res.status(400).json({ error: "Missing required fields: email, password, firstName, lastName" })
      return
    }

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      res.status(409).json({ error: "Email already registered" })
      return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const user = await prisma.user.create({
      data: { email, passwordHash, firstName, lastName, phone, accountStatus: "PENDING_APPROVAL" },
    })

    const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role })
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role })

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    setTokenCookies(res, accessToken, refreshToken)
    res.status(201).json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role },
    })
  } catch (error) {
    console.error("Register error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/login", rateLimitMiddleware({ max: 20, windowMs: 60000, name: "login" }), async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body
    if (!email || !password) {
      res.status(400).json({ error: "Missing email or password" })
      return
    }

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: "Invalid email or password" })
      return
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      res.status(423).json({ error: "Account is locked. Try again later." })
      return
    }

    const valid = await bcrypt.compare(password, user.passwordHash)
    if (!valid) {
      const newAttempts = user.failedLoginAttempts + 1
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: newAttempts,
          lastFailedLogin: new Date(),
          lockedUntil: newAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : undefined,
        },
      })
      res.status(401).json({ error: "Invalid email or password" })
      return
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLogin: new Date() },
    })

    const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role })
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role })

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    setTokenCookies(res, accessToken, refreshToken)
    res.json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar },
    })
  } catch (error) {
    console.error("Login error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/logout", (_req: Request, res: Response) => {
  clearTokenCookies(res)
  res.json({ success: true })
})

router.post("/refresh", async (req: Request, res: Response) => {
  try {
    const token = req.cookies?.refresh_token
    if (!token) {
      res.status(401).json({ error: "No refresh token" })
      return
    }

    const payload = verifyRefreshToken(token)
    const hashed = crypto.createHash("sha256").update(token).digest("hex")
    const stored = await prisma.refreshToken.findUnique({ where: { token: hashed } })

    if (!stored || stored.revoked || stored.expiresAt < new Date()) {
      clearTokenCookies(res)
      res.status(401).json({ error: "Invalid refresh token" })
      return
    }

    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revoked: true } })

    const user = await prisma.user.findUnique({ where: { id: payload.userId } })
    if (!user) {
      clearTokenCookies(res)
      res.status(401).json({ error: "User not found" })
      return
    }

    const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role })
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role })

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    setTokenCookies(res, accessToken, refreshToken)
    res.json({ success: true })
  } catch (error) {
    console.error("Refresh error:", error)
    clearTokenCookies(res)
    res.status(401).json({ error: "Invalid refresh token" })
  }
})

router.get("/me", authenticate, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true, email: true, firstName: true, lastName: true, role: true, avatar: true,
        phone: true, kycStatus: true, accountStatus: true, isAgent: true, companyName: true,
        createdAt: true,
      },
    })
    if (!user) {
      res.status(404).json({ error: "User not found" })
      return
    }
    res.json({ user })
  } catch (error) {
    console.error("Me error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/forgot-password", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "forgot-password" }), async (req: Request, res: Response) => {
  try {
    const { email } = req.body
    if (!email) {
      res.status(400).json({ error: "Email required" })
      return
    }

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user) {
      res.json({ success: true })
      return
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000)

    await prisma.passwordResetToken.create({
      data: { email, token, expiresAt },
    })

    const resetUrl = `${process.env.FRONTEND_URL || "https://allpropertylink.com"}/auth/reset-password?token=${token}`

    await sendEmail(
      email,
      "Reset your password",
      `<p>Click <a href="${resetUrl}">here</a> to reset your password. This link expires in 1 hour.</p>`
    )

    res.json({ success: true })
  } catch (error) {
    console.error("Forgot password error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/reset-password", async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body
    if (!token || !password) {
      res.status(400).json({ error: "Token and password required" })
      return
    }

    const resetToken = await prisma.passwordResetToken.findUnique({ where: { token } })
    if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
      res.status(400).json({ error: "Invalid or expired reset token" })
      return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    await prisma.user.update({
      where: { email: resetToken.email },
      data: { passwordHash },
    })

    await prisma.passwordResetToken.update({
      where: { id: resetToken.id },
      data: { usedAt: new Date() },
    })

    res.json({ success: true })
  } catch (error) {
    console.error("Reset password error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
