import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { OAuth2Client } from "google-auth-library"
import { prisma } from "../lib/prisma"
import { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } from "../lib/jwt"
import { authenticate } from "../middleware/auth"
import { requireAdmin } from "../middleware/admin"
import { generateCsrfToken } from "../middleware/csrf"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { sendEmail } from "../services/email"
import { sendSms } from "../services/sms"
import { config } from "../config"

const router = Router()

const OTP_LENGTH = 6
const OTP_EXPIRY_MS = 10 * 60 * 1000
const OTP_COOLDOWN_MS = 60 * 1000

function generateOtp(): string {
  return String(crypto.randomInt(0, 999999)).padStart(6, "0")
}

const FRONTEND_URL = config.frontendUrl

function setTokenCookies(res: Response, accessToken: string, refreshToken: string): void {
  const isProduction = process.env.NODE_ENV === "production"
  const cookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: isProduction ? "none" as const : "lax" as const,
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

function baseEmailHtml(content: string) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:0;background-color:#F6F4EF;font-family:DM Sans,Inter,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08)">
<tr><td style="padding:32px 32px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="text-align:center">
<h1 style="margin:0;font-family:Sora,Inter,sans-serif;font-size:22px;font-weight:700;color:#1C4A40">All Property Link</h1>
</td></tr></table>
<hr style="border:none;border-top:1px solid #E2DDD3;margin:24px 0"/>
${content}
</td></tr>
<tr><td style="padding:0 32px 32px;text-align:center;color:#75716B;font-size:12px">
<p style="margin:0">All Property Link &mdash; Kenya&rsquo;s Marketplace</p>
<p style="margin:8px 0 0">You received this email because you have an account with us.</p>
</td></tr></table>
</td></tr></table>
</body></html>`
}

router.post("/send-otp", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "send-otp" }), async (req: Request, res: Response) => {
  try {
    const { identifier, type } = req.body
    if (!identifier || !type) {
      res.status(400).json({ error: "Missing identifier or type" })
      return
    }
    if (type !== "EMAIL_VERIFICATION" && type !== "PHONE_VERIFICATION") {
      res.status(400).json({ error: "Invalid OTP type" })
      return
    }

    const lastOtp = await prisma.otpToken.findFirst({
      where: { identifier, type, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    })
    if (lastOtp) {
      const elapsed = Date.now() - lastOtp.createdAt.getTime()
      if (elapsed < OTP_COOLDOWN_MS) {
        const remaining = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000)
        res.status(429).json({ error: `Please wait ${remaining} seconds before requesting a new code`, retryAfter: remaining })
        return
      }
    }

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)

    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")
    await prisma.otpToken.create({
      data: { identifier, token: hashedCode, type, expiresAt },
    })

    if (type === "EMAIL_VERIFICATION") {
      await sendEmail(identifier, "Verify your email - All Property Link", baseEmailHtml(`
        <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Verify your email</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Your verification code for All Property Link.</p>
        <div style="background:#F6F4EF;border-radius:8px;padding:20px;text-align:center;margin:0 0 20px">
          <span style="font-family:monospace;font-size:32px;font-weight:700;color:#286255;letter-spacing:8px">${code}</span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in 10 minutes.</p>
        <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
      `))
    } else if (type === "PHONE_VERIFICATION") {
      const smsDelivered = await sendSms(identifier, `Your All Property Link verification code is: ${code}. It expires in 10 minutes.`)
      if (!smsDelivered) {
        res.status(500).json({ error: "Failed to send SMS. Please try again later." })
        return
      }
    }

    res.json({ success: true, expiresIn: OTP_EXPIRY_MS / 1000, retryAfter: OTP_COOLDOWN_MS / 1000 })
  } catch (error) {
    console.error("[AUTH]", "Send OTP error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/verify-otp", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "verify-otp" }), async (req: Request, res: Response) => {
  try {
    const { identifier, token, type } = req.body
    if (!identifier || !token || !type) {
      res.status(400).json({ error: "Missing identifier, token, or type" })
      return
    }

    const hashedInput = crypto.createHash("sha256").update(token).digest("hex")
    const otpRecord = await prisma.otpToken.findFirst({
      where: { identifier, token: hashedInput, type, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    })
    if (!otpRecord) {
      res.status(400).json({ error: "Invalid or expired verification code" })
      return
    }

    const metadata = otpRecord.metadata as Record<string, unknown> | null

    await prisma.otpToken.update({
      where: { id: otpRecord.id },
      data: { usedAt: new Date() },
    })

    let user = await prisma.user.findFirst({
      where: type === "EMAIL_VERIFICATION" ? { email: identifier } : { phone: identifier },
    })

    if (!user && metadata) {
      const userType = metadata.userType as string | null
      const data: Record<string, unknown> = {
        ...(metadata.email ? { email: metadata.email as string } : {}),
        ...(metadata.phone ? { phone: metadata.phone as string } : {}),
        passwordHash: metadata.passwordHash as string,
        firstName: metadata.firstName as string,
        lastName: metadata.lastName as string,
        ...(userType ? { userTypes: [userType], primaryUserType: userType } : {}),
        ...(metadata.referredByAgentCode ? { referredByAgentCode: metadata.referredByAgentCode as string } : {}),
        accountStatus: "ACTIVE",
        ...(type === "EMAIL_VERIFICATION" ? { emailVerified: new Date() } : { phoneVerified: true }),
      }
      user = await prisma.user.create({ data: data as any })
    } else if (user) {
      if (type === "EMAIL_VERIFICATION") {
        await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date(), accountStatus: "ACTIVE" } })
      } else {
        await prisma.user.update({ where: { id: user.id }, data: { phoneVerified: true, accountStatus: "ACTIVE" } })
      }
    }

    if (user) {
      const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
      const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
      await prisma.refreshToken.create({
        data: {
          token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
          userId: user.id,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      })
      setTokenCookies(res, accessToken, refreshToken)
      res.json({
        user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar, phone: user.phone, kycStatus: user.kycStatus, accountStatus: user.accountStatus, isAgent: user.isAgent, companyName: user.companyName, userTypes: user.userTypes },
      })
      return
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Verify OTP error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/magic-link", rateLimitMiddleware({ max: 3, windowMs: 60000, name: "magic-link" }), async (req: Request, res: Response) => {
  try {
    const { email } = req.body
    if (!email) {
      res.status(400).json({ error: "Email required" })
      return
    }

    const user = await prisma.user.findFirst({ where: { email, deletedAt: null } })
    if (!user) {
      res.json({ success: true })
      return
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000)

    const hashedToken = crypto.createHash("sha256").update(token).digest("hex")
    await prisma.magicLinkToken.create({
      data: { email, token: hashedToken, expiresAt },
    })

    await sendEmail(email, "Sign in to All Property Link", baseEmailHtml(`
      <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Sign in to All Property Link</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to sign in instantly. This link expires in 15 minutes.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
        <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
          <a href="${FRONTEND_URL}/auth/verify-magic-link?token=${token}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Sign in to All Property Link</a>
        </td></tr>
      </table>
      <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
    `))

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Magic link error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/verify-magic-link", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "verify-magic-link" }), async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate")
  res.set("Pragma", "no-cache")
  const token = req.query.token as string
  if (!token) {
    res.status(400).json({ error: "Token required" })
    return
  }
  await verifyMagicLink(token, res)
})

router.post("/verify-magic-link", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "verify-magic-link" }), async (req: Request, res: Response) => {
  const { token } = req.body
  if (!token) {
    res.status(400).json({ error: "Token required" })
    return
  }
  await verifyMagicLink(token, res)
})

async function verifyMagicLink(token: string, res: Response): Promise<void> {
  try {

    const hashed = crypto.createHash("sha256").update(token).digest("hex")
    const record = await prisma.magicLinkToken.findUnique({ where: { token: hashed } })
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      res.status(400).json({ error: "Invalid or expired magic link" })
      return
    }

    await prisma.magicLinkToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    })

    const user = await prisma.user.findUnique({ where: { email: record.email } })
    if (!user) {
      res.status(401).json({ error: "User not found" })
      return
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLogin: new Date() },
    })

    const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })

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
    console.error("[AUTH]", "Verify magic link error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
}

let googleClient: OAuth2Client | null = null
function getGoogleClient(): OAuth2Client | null {
  if (!config.google.clientId) return null
  if (!googleClient) googleClient = new OAuth2Client(config.google.clientId)
  return googleClient
}

router.post("/oauth/google", rateLimitMiddleware({ max: 10, windowMs: 60000, name: "oauth-google" }), async (req: Request, res: Response) => {
  try {
    const { credential } = req.body
    if (!credential) {
      res.status(400).json({ error: "Missing credential" })
      return
    }

    const client = getGoogleClient()
    if (!client) {
      res.status(503).json({ error: "Google OAuth not configured" })
      return
    }

    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: config.google.clientId,
    })
    const payload = ticket.getPayload()
    if (!payload || !payload.email) {
      res.status(400).json({ error: "Invalid Google credential" })
      return
    }

    const googleId = payload.sub
    const email = payload.email
    const firstName = payload.given_name || email.split("@")[0]
    const lastName = payload.family_name || ""
    const avatar = payload.picture || null

    let user = await prisma.user.findFirst({
      where: { accounts: { some: { provider: "google", providerAccountId: googleId } } },
    })

    if (!user) {
      const existingUser = await prisma.user.findFirst({ where: { email, deletedAt: null } })
      if (existingUser) {
        await prisma.account.create({
          data: {
            userId: existingUser.id,
            type: "oauth",
            provider: "google",
            providerAccountId: googleId,
          },
        })
        user = existingUser
      } else {
        user = await prisma.user.create({
          data: {
            email,
            emailVerified: new Date(),
            firstName,
            lastName,
            avatar,
            accountStatus: "ACTIVE",
          },
        })
        await prisma.account.create({
          data: {
            userId: user.id,
            type: "oauth",
            provider: "google",
            providerAccountId: googleId,
          },
        })
        await sendEmail(email, "Welcome to All Property Link!", baseEmailHtml(`
          <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Welcome to All Property Link, ${firstName}!</h2>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">You signed up with Google. Browse properties across Kenya and contact agents directly.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
            <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
              <a href="${FRONTEND_URL}/properties" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Browse Properties</a>
            </td></tr>
          </table>
        `))
      }
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLogin: new Date() },
    })

    const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })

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
    console.error("[AUTH]", "Google OAuth error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Google authentication failed" })
  }
})

router.post("/register", rateLimitMiddleware({ max: 3, windowMs: 60000, name: "register" }), async (req: Request, res: Response) => {
  try {
    const { email, password, firstName, lastName, phone, referralCode, userType } = req.body
    if ((!email && !phone) || !password || !firstName || !lastName) {
      res.status(400).json({ error: "Missing required fields: email or phone, password, firstName, lastName" })
      return
    }
    if (password.length < 8) { res.status(400).json({ error: "Password must be at least 8 characters" }); return }
    if (email && phone) {
      res.status(400).json({ error: "Provide email or phone, not both" })
      return
    }

    if (email) {
      const existing = await prisma.user.findUnique({ where: { email } })
      if (existing) {
        res.status(409).json({ error: "Email already registered" })
        return
      }
    }
    if (phone) {
      const existing = await prisma.user.findFirst({ where: { phone, deletedAt: null } })
      if (existing && existing.phoneVerified) {
        res.status(409).json({ error: "Phone number already registered" })
        return
      }
    }

    let referredByAgentCode: string | undefined
    if (referralCode) {
      const agent = await prisma.aplAgent.findUnique({ where: { agentCode: referralCode } })
      if (agent) {
        referredByAgentCode = agent.agentCode
      }
    }

    const VALID_USER_TYPES = ["PROPERTY_OWNER", "AGENT", "FUNDI", "SERVICE_PROVIDER"]
    if (userType && !VALID_USER_TYPES.includes(userType)) {
      res.status(400).json({ error: "Invalid user type" })
      return
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const isEmail = !!email
    const identifier = email || phone!
    const otpType = isEmail ? "EMAIL_VERIFICATION" : "PHONE_VERIFICATION"

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")

    const metadata: Record<string, unknown> = { firstName, lastName, passwordHash, phone: phone || null, email: email || null, referredByAgentCode: referredByAgentCode || null, userType: userType || null }

    await prisma.otpToken.create({
      data: { identifier, token: hashedCode, type: otpType, expiresAt, metadata: metadata as any },
    })

    if (isEmail) {
      await sendEmail(email, "Verify your email - All Property Link", baseEmailHtml(`
        <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Verify your email</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Use the code below to verify your email address on All Property Link.</p>
        <div style="background:#F6F4EF;border-radius:8px;padding:20px;text-align:center;margin:0 0 20px">
          <span style="font-family:monospace;font-size:32px;font-weight:700;color:#286255;letter-spacing:8px">${code}</span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in 10 minutes.</p>
        <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
      `))
    } else {
      const smsDelivered = await sendSms(phone!, `Your All Property Link verification code is: ${code}. It expires in 10 minutes.`)
      if (!smsDelivered) {
        res.status(500).json({ error: "Failed to send SMS verification code. Please try again or use email instead." })
        return
      }
    }

    res.status(201).json({
      otpSent: true,
      otpDestination: identifier,
      identifier,
      type: otpType,
      expiresIn: OTP_EXPIRY_MS / 1000,
      retryAfter: OTP_COOLDOWN_MS / 1000,
    })
  } catch (error) {
    console.error("[AUTH]", "Register error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/update-registration", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "update-registration" }), async (req: Request, res: Response) => {
  try {
    const { oldIdentifier, email, phone, firstName, lastName } = req.body
    if (!oldIdentifier) {
      res.status(400).json({ error: "oldIdentifier is required" })
      return
    }
    if (!email && !phone) {
      res.status(400).json({ error: "email or phone is required" })
      return
    }
    if (email && phone) {
      res.status(400).json({ error: "Provide email or phone, not both" })
      return
    }

    const existingOtp = await prisma.otpToken.findFirst({
      where: { identifier: oldIdentifier, type: { in: ["EMAIL_VERIFICATION", "PHONE_VERIFICATION"] }, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    })
    if (!existingOtp) {
      res.status(404).json({ error: "Registration not found. Please start over." })
      return
    }
    if (!existingOtp.metadata) {
      res.status(404).json({ error: "Registration not found. Please start over." })
      return
    }

    if (email && email !== oldIdentifier) {
      const existing = await prisma.user.findUnique({ where: { email } })
      if (existing) {
        res.status(409).json({ error: "Email already registered" })
        return
      }
    }
    if (phone && phone !== oldIdentifier) {
      const existing = await prisma.user.findFirst({ where: { phone, deletedAt: null } })
      if (existing && existing.phoneVerified) {
        res.status(409).json({ error: "Phone number already registered" })
        return
      }
    }

    const meta = existingOtp.metadata as Record<string, unknown>
    const updatedMeta: Record<string, unknown> = { ...meta }
    if (email) updatedMeta.email = email
    if (phone) updatedMeta.phone = phone
    if (firstName) updatedMeta.firstName = firstName
    if (lastName) updatedMeta.lastName = lastName

    const isEmail = !!email
    const newIdentifier = email || phone!
    const otpType: "EMAIL_VERIFICATION" | "PHONE_VERIFICATION" = isEmail ? "EMAIL_VERIFICATION" : "PHONE_VERIFICATION"

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")

    await prisma.otpToken.create({
      data: { identifier: newIdentifier, token: hashedCode, type: otpType, expiresAt, metadata: updatedMeta as any },
    })

    if (isEmail) {
      await sendEmail(email, "Verify your email - All Property Link", baseEmailHtml(`
        <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Verify your email</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Use the code below to verify your email address on All Property Link.</p>
        <div style="background:#F6F4EF;border-radius:8px;padding:20px;text-align:center;margin:0 0 20px">
          <span style="font-family:monospace;font-size:32px;font-weight:700;color:#286255;letter-spacing:8px">${code}</span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in 10 minutes.</p>
        <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
      `))
    } else {
      const smsDelivered = await sendSms(phone!, `Your All Property Link verification code is: ${code}. It expires in 10 minutes.`)
      if (!smsDelivered) {
        res.status(500).json({ error: "Failed to send SMS verification code. Please try again." })
        return
      }
    }

    res.json({
      otpSent: true,
      otpDestination: newIdentifier,
      identifier: newIdentifier,
      type: otpType,
      expiresIn: OTP_EXPIRY_MS / 1000,
      retryAfter: OTP_COOLDOWN_MS / 1000,
    })
  } catch (error) {
    console.error("[AUTH]", "Update registration error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/login", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "login" }), async (req: Request, res: Response) => {
  try {
    const { email, phone, password } = req.body
    if ((!email && !phone) || !password) {
      res.status(400).json({ error: "Missing email/phone or password" })
      return
    }

    const user = email
      ? await prisma.user.findUnique({ where: { email } })
      : await prisma.user.findFirst({ where: { phone, deletedAt: null } })
    if (!user || !user.passwordHash) {
      res.status(401).json({ error: "Invalid email/phone or password" })
      return
    }
    if (user.accountStatus !== "ACTIVE" && user.role !== "ADMIN") {
      res.status(403).json({ error: "Account is not active. Please contact support." })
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
      res.status(401).json({ error: "Invalid email/phone or password" })
      return
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLogin: new Date() },
    })

    const jwtEmail = user.email || user.phone || ""
    const accessToken = signAccessToken({ userId: user.id, email: jwtEmail, role: user.role, authMethod: "user" })
    const refreshToken = signRefreshToken({ userId: user.id, email: jwtEmail, role: user.role, authMethod: "user" })

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    setTokenCookies(res, accessToken, refreshToken)
    res.json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar, phone: user.phone, kycStatus: user.kycStatus, accountStatus: user.accountStatus, isAgent: user.isAgent, companyName: user.companyName, userTypes: user.userTypes },
    })
  } catch (error) {
    console.error("[AUTH]", "Login error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/phone-login", rateLimitMiddleware({ max: 3, windowMs: 60000, name: "phone-login" }), async (req: Request, res: Response) => {
  try {
    const { phone } = req.body
    if (!phone) {
      res.status(400).json({ error: "Phone number required" })
      return
    }

    const user = await prisma.user.findFirst({ where: { phone, deletedAt: null } })
    if (!user) {
      res.status(404).json({ error: "No account found with this phone number" })
      return
    }

    const lastOtp = await prisma.otpToken.findFirst({
      where: { identifier: phone, type: "PHONE_VERIFICATION", usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    })
    if (lastOtp) {
      const elapsed = Date.now() - lastOtp.createdAt.getTime()
      if (elapsed < OTP_COOLDOWN_MS) {
        const remaining = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000)
        res.status(429).json({ error: `Please wait ${remaining} seconds before requesting a new code`, retryAfter: remaining })
        return
      }
    }

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")
    await prisma.otpToken.create({
      data: { identifier: phone, token: hashedCode, type: "PHONE_VERIFICATION", expiresAt },
    })

    const smsDelivered = await sendSms(phone, `Your All Property Link login code is: ${code}. It expires in 10 minutes.`)
    if (!smsDelivered) {
      res.status(500).json({ error: "Failed to send SMS. Please try again or use email/password login." })
      return
    }

    res.json({ success: true, expiresIn: OTP_EXPIRY_MS / 1000, retryAfter: OTP_COOLDOWN_MS / 1000 })
  } catch (error) {
    console.error("[AUTH]", "Phone login error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/logout", (_req: Request, res: Response) => {
  clearTokenCookies(res)
  res.json({ success: true })
})

router.post("/refresh", rateLimitMiddleware({ max: 10, windowMs: 60000, name: "refresh" }), async (req: Request, res: Response) => {
  try {
    const token = req.cookies?.refresh_token
    if (!token) {
      res.status(401).json({ error: "No refresh token" })
      return
    }

    const payload = verifyRefreshToken(token)

    if (payload.authMethod === "admin" && payload.adminId) {
      const admin = await prisma.admin.findUnique({ where: { id: payload.adminId } })
      if (!admin) {
        clearTokenCookies(res)
        res.status(401).json({ error: "Admin account no longer exists" })
        return
      }
      const permissions = admin.permissions as Record<string, { read: boolean; write: boolean }> | undefined
      const accessToken = signAccessToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions })
      const refreshToken = signRefreshToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions })
      setTokenCookies(res, accessToken, refreshToken)
      res.json({ success: true })
      return
    }

    const hashed = crypto.createHash("sha256").update(token).digest("hex")

    const result = await prisma.$transaction(async (tx) => {
      const stored = await tx.refreshToken.findUnique({ where: { token: hashed } })

      if (!stored || stored.revoked || stored.expiresAt < new Date()) {
        return null
      }

      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { revoked: true },
      })

      const user = await tx.user.findUnique({ where: { id: payload.userId } })
      if (!user) return null

      const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
      const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })

      await tx.refreshToken.create({
        data: {
          token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
          userId: user.id,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      })

      return { accessToken, refreshToken }
    })

    if (!result) {
      clearTokenCookies(res)
      res.status(401).json({ error: "Invalid refresh token" })
      return
    }

    setTokenCookies(res, result.accessToken, result.refreshToken)
    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Refresh error:", error instanceof Error ? error.message : error)
    clearTokenCookies(res)
    res.status(401).json({ error: "Invalid refresh token" })
  }
})

router.get("/me", async (req: Request, res: Response) => {
  try {
    let userId: string | null = null
    let adminId: string | null = null
    let authMethod: "user" | "agent" | "admin" = "user"
    let tokenAplAgentId: string | null = null

    const accessToken = req.cookies?.access_token
    if (accessToken) {
      try {
        const payload = verifyAccessToken(accessToken)
        userId = payload.userId || null
        adminId = payload.adminId || null
        authMethod = payload.authMethod
        tokenAplAgentId = payload.aplAgentId || null
      } catch {
        const refreshTokenValue = req.cookies?.refresh_token
        if (refreshTokenValue) {
          try {
            const payload = verifyRefreshToken(refreshTokenValue)
            userId = payload.userId || null
            adminId = payload.adminId || null
            authMethod = payload.authMethod
            tokenAplAgentId = payload.aplAgentId || null

            let newAccess: string
            let newRefresh: string
            if (authMethod === "admin" && adminId) {
              const admin = await prisma.admin.findUnique({ where: { id: adminId } })
              if (admin) {
                const perms = admin.permissions as Record<string, { read: boolean; write: boolean }> | undefined
                newAccess = signAccessToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions: perms })
                newRefresh = signRefreshToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions: perms })
                setTokenCookies(res, newAccess, newRefresh)
              }
            } else if (userId) {
              const hashed = crypto.createHash("sha256").update(refreshTokenValue).digest("hex")
              const stored = await prisma.refreshToken.findUnique({ where: { token: hashed } })
              if (stored && stored.expiresAt > new Date()) {
                newAccess = signAccessToken({ userId: payload.userId!, email: payload.email, role: payload.role, authMethod: payload.authMethod })
                newRefresh = signRefreshToken({ userId: payload.userId!, email: payload.email, role: payload.role, authMethod: payload.authMethod })
                await prisma.refreshToken.delete({ where: { id: stored.id } })
                await prisma.refreshToken.create({
                  data: {
                    token: crypto.createHash("sha256").update(newRefresh).digest("hex"),
                    userId: payload.userId!,
                    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                  },
                })
                setTokenCookies(res, newAccess, newRefresh)
              }
            }
          } catch {}
        }
      }
    }

    if (authMethod === "admin" && adminId) {
      const admin = await prisma.admin.findUnique({
        where: { id: adminId },
        select: { id: true, email: true, fullName: true, role: true, lastLogin: true, permissions: true },
      })
      res.json({ user: admin ? { ...admin, authMethod, permissions: admin.permissions } : null })
      return
    }

    if (!userId) {
      res.json({ user: null })
      return
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, email: true, firstName: true, lastName: true, role: true, avatar: true,
        phone: true, kycStatus: true, accountStatus: true, isAgent: true, aplAgentId: true,
        companyName: true, category: true, createdAt: true, userTypes: true, primaryUserType: true,
      },
    })

    let agentInfo: Record<string, unknown> = {}
    if (user?.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({
        where: { id: user.aplAgentId },
        select: { agentCode: true, fullName: true, mustChangePassword: true },
      })
      if (agent) {
        agentInfo = { agentCode: agent.agentCode, fullName: agent.fullName, mustChangePassword: agent.mustChangePassword }
      }
    }

    res.json({ user: user ? { ...user, ...agentInfo, authMethod, aplAgentId: tokenAplAgentId || user.aplAgentId } : null })
  } catch (error) {
    console.error("[AUTH]", "Me error:", error instanceof Error ? error.message : error)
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

    const user = await prisma.user.findFirst({ where: { email, deletedAt: null } })
    if (!user) {
      res.json({ success: true })
      return
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000)

    const hashedToken = crypto.createHash("sha256").update(token).digest("hex")
    await prisma.passwordResetToken.create({
      data: { email, token: hashedToken, expiresAt },
    })

    await sendEmail(email, "Reset your password - All Property Link", baseEmailHtml(`
      <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Reset Your Password</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to set a new password. This link expires in 1 hour.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
        <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
          <a href="${FRONTEND_URL}/auth/reset-password?token=${token}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Reset Password</a>
        </td></tr>
      </table>
      <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
    `))

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Forgot password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/reset-password", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "reset-password" }), async (req: Request, res: Response) => {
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
    console.error("[AUTH]", "Reset password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/agent-login", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "agent-login" }), async (req: Request, res: Response) => {
  try {
    const { agentCode, password } = req.body
    if (!agentCode || !password) {
      res.status(400).json({ error: "APL Representative code and password required" })
      return
    }

    const agent = await prisma.aplAgent.findUnique({ where: { agentCode } })
    if (!agent) {
      res.status(401).json({ error: "Invalid APL Representative code or password" })
      return
    }
    if (!agent.passwordHash) {
      res.status(401).json({ error: "Account not activated. Check your email for the activation link." })
      return
    }

    const requiresPasswordChange = agent.mustChangePassword

    if (agent.status === "SUSPENDED") {
      const reason = agent.suspendedReason ? ` Reason: ${agent.suspendedReason}` : ""
      res.status(403).json({ error: `Account is suspended.${reason} Contact support.` })
      return
    }

    const valid = await bcrypt.compare(password, agent.passwordHash)
    if (!valid) {
      res.status(401).json({ error: "Invalid APL Representative code or password" })
      return
    }

    let linkedUser = await prisma.user.findFirst({ where: { aplAgentId: agent.id }, select: { id: true } })
    if (!linkedUser) {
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

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: linkedUser.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    setTokenCookies(res, accessToken, refreshToken)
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

    const where = agentCode ? { agentCode } : { email }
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

router.get("/csrf-token", authenticate, async (req, res) => {
  try {
    const userId = req.user?.userId
    const adminId = req.user?.adminId
    const token = await generateCsrfToken(userId, adminId)
    res.cookie("csrf-token", token, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 24 * 60 * 60 * 1000,
    })
    res.json({ token })
  } catch {
    res.status(500).json({ error: "Failed to generate CSRF token" })
  }
})

router.get("/admin/csrf-token", requireAdmin, async (req, res) => {
  try {
    const adminId = req.adminId
    const token = await generateCsrfToken(undefined, adminId)
    res.cookie("csrf-token", token, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 24 * 60 * 60 * 1000,
    })
    res.json({ token })
  } catch {
    res.status(500).json({ error: "Failed to generate CSRF token" })
  }
})

router.post("/admin-login", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "admin-login" }), async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body
    if (!email || !password) {
      res.status(400).json({ error: "Missing email or password" })
      return
    }

    const admin = await prisma.admin.findUnique({ where: { email } })
    if (!admin) {
      res.status(401).json({ error: "Invalid credentials" })
      return
    }

    // Check lockout
    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      const remaining = Math.ceil((admin.lockedUntil.getTime() - Date.now()) / 1000 / 60)
      res.status(429).json({ error: `Account locked. Try again in ${remaining} minute(s).` })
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

    setTokenCookies(res, accessToken, refreshToken)
    res.json({
      user: { id: admin.id, email: admin.email, fullName: admin.fullName, role: admin.role, authMethod: "admin", permissions },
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
