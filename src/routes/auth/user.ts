import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { signAccessToken, signRefreshToken, verifyAccessToken } from "../../lib/jwt"
import { authenticate } from "../../middleware/auth"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import { sendEmail } from "../../services/email"
import { sendSms } from "../../services/sms"
import { config } from "../../config"
import { generateCsrfToken } from "../../middleware/csrf"
import { auditLogStore } from "../../lib/audit"
import {
  OTP_LENGTH, OTP_EXPIRY_MS, OTP_COOLDOWN_MS,
  generateOtp, FRONTEND_URL, setTokenCookies, clearTokenCookies,
  baseEmailHtml, getGoogleClient, verifyMagicLink, rotateRefreshToken,
} from "./common"

const router = Router()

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

    // Banned / suspended / rejected / deleted accounts cannot request codes.
    const statusRow = type === "EMAIL_VERIFICATION"
      ? await prisma.user.findUnique({ where: { email: identifier }, select: { accountStatus: true, deletedAt: true } })
      : await prisma.user.findFirst({ where: { phone: identifier }, select: { accountStatus: true, deletedAt: true } })
    if (statusRow && (statusRow.deletedAt || ["BANNED", "SUSPENDED", "REJECTED"].includes(statusRow.accountStatus))) {
      res.status(403).json({ error: "This account is not eligible for verification codes" })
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
    const { identifier, token, type, rememberMe } = req.body
    const rm = rememberMe ?? true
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
      where: type === "EMAIL_VERIFICATION" ? { email: identifier, deletedAt: null } : { phone: identifier, deletedAt: null },
    })

    if (!user && metadata) {
      const userType = metadata.userType as string | null
      const referredCode = metadata.referredByAgentCode as string | undefined
      let referredAgentId: string | null = null
      if (referredCode) {
        const referredAgent = await prisma.aplAgent.findUnique({ where: { agentCode: referredCode } })
        if (referredAgent) referredAgentId = referredAgent.id
      }
      const data: Record<string, unknown> = {
        ...(metadata.email ? { email: metadata.email as string } : {}),
        ...(metadata.phone ? { phone: metadata.phone as string } : {}),
        passwordHash: metadata.passwordHash as string,
        firstName: metadata.firstName as string,
        lastName: metadata.lastName as string,
        ...(userType ? { userTypes: [userType], primaryUserType: userType } : {}),
        // Customers skip seller onboarding entirely
        ...(userType === "CUSTOMER" ? { onboardingComplete: true } : {}),
        ...(referredAgentId ? { referredByAgentCode: referredCode as string, aplAgentId: referredAgentId } : {}),
        accountStatus: "ACTIVE",
        ...(type === "EMAIL_VERIFICATION" ? { emailVerified: new Date() } : { phoneVerified: true }),
        ...(metadata.acceptedTermsAt ? {
          acceptedTermsAt: new Date(metadata.acceptedTermsAt as string),
          ageConfirmed: true,
          termsVersion: (metadata.termsVersion as string) || CURRENT_TERMS_VERSION,
          consentIp: (metadata.consentIp as string) || getClientIp(req) || null,
          consentUserAgent: (metadata.consentUserAgent as string) || (req.headers["user-agent"] as string) || null,
        } : {}),
      }
      // Free the unique email/phone from legacy soft-deleted stubs (admin
      // single-delete kept them before it nulled identifiers on delete).
      if (metadata.email) {
        await prisma.user.updateMany({ where: { email: metadata.email as string, deletedAt: { not: null } }, data: { email: null } })
      }
      if (metadata.phone) {
        await prisma.user.updateMany({ where: { phone: metadata.phone as string, deletedAt: { not: null } }, data: { phone: null } })
      }
      user = await prisma.user.create({ data: data as any })
      if ((data as any).acceptedTermsAt) {
        auditLogStore.create({
          action: "USER_CONSENT",
          entityType: "User",
          entityId: user.id,
          newData: { acceptedTermsAt: data.acceptedTermsAt, termsVersion: (data as any).termsVersion, ageConfirmed: true, identifier },
          ipAddress: getClientIp(req),
        }).catch(() => {})
      }
    } else if (user) {
      // Never upgrade a banned / suspended / rejected account back to ACTIVE
      // via OTP verification; leave its status untouched.
      const reactivate = user.accountStatus === "ACTIVE" || user.accountStatus === "PENDING_APPROVAL"
      if (type === "EMAIL_VERIFICATION") {
        await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date(), ...(reactivate ? { accountStatus: "ACTIVE" as const } : {}) } })
      } else {
        await prisma.user.update({ where: { id: user.id }, data: { phoneVerified: true, ...(reactivate ? { accountStatus: "ACTIVE" as const } : {}) } })
      }
    }

    if (user) {
      const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
      const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })

      const absoluteExpiry = new Date(Date.now() + (rm ? 30 : 7) * 24 * 60 * 60 * 1000)

      if (rm) {
        const existing = await prisma.refreshToken.findMany({
          where: { userId: user.id, revoked: false, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "asc" },
        })
        if (existing.length >= 3) {
          await prisma.refreshToken.update({ where: { id: existing[0].id }, data: { revoked: true } })
        }
      }

      await prisma.refreshToken.create({
        data: {
          token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
          userId: user.id,
          expiresAt: absoluteExpiry,
        },
      })

      setTokenCookies(res, accessToken, refreshToken, rm, req)
      res.json({
        user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar, phone: user.phone, kycStatus: user.kycStatus, accountStatus: user.accountStatus, isAgent: user.isAgent, companyName: user.companyName, userTypes: user.userTypes, aplAgentId: user.aplAgentId, referredByAgentCode: user.referredByAgentCode, requiresPasswordChange: !!(user as { mustChangePassword?: boolean }).mustChangePassword },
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
    // Suspended / banned / rejected accounts cannot request magic links.
    // Respond success without sending anything to avoid account enumeration.
    if (user.accountStatus !== "ACTIVE") {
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
  const rememberMe = req.query.rememberMe === "true"
  if (!token) {
    res.status(400).json({ error: "Token required" })
    return
  }
  await verifyMagicLink(token, res, rememberMe, req)
})

router.post("/verify-magic-link", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "verify-magic-link" }), async (req: Request, res: Response) => {
  const { token, rememberMe } = req.body
  if (!token) {
    res.status(400).json({ error: "Token required" })
    return
  }
  await verifyMagicLink(token, res, rememberMe ?? true, req)
})

router.post("/oauth/google", rateLimitMiddleware({ max: 10, windowMs: 60000, name: "oauth-google" }), async (req: Request, res: Response) => {
  try {
    const { credential, rememberMe, acceptedTerms, ageConfirmed, termsVersion } = req.body
    const rm = rememberMe ?? true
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

    const hasConsent = acceptedTerms === true && ageConfirmed === true

    if (!user) {
      const existingUser = await prisma.user.findFirst({ where: { email, deletedAt: null } })
      if (existingUser) {
        const needsConsentStrict = !existingUser.acceptedTermsAt || existingUser.termsVersion !== CURRENT_TERMS_VERSION
        if (needsConsentStrict && hasConsent) {
          await prisma.user.update({
            where: { id: existingUser.id },
            data: {
              acceptedTermsAt: new Date(),
              ageConfirmed: true,
              termsVersion: (termsVersion as string) || CURRENT_TERMS_VERSION,
              consentIp: getClientIp(req) || null,
              consentUserAgent: (req.headers["user-agent"] as string) || null,
            },
          })
          existingUser.acceptedTermsAt = new Date()
          auditLogStore.create({
            action: "USER_CONSENT",
            entityType: "User",
            entityId: existingUser.id,
            newData: { acceptedTermsAt: new Date().toISOString(), termsVersion: CURRENT_TERMS_VERSION, via: "google-link-existing" },
            ipAddress: getClientIp(req),
          }).catch(() => {})
        }
        await prisma.account.create({
          data: {
            userId: existingUser.id,
            type: "oauth",
            provider: "google",
            providerAccountId: googleId,
          },
        })
        user = await prisma.user.findUnique({ where: { id: existingUser.id } }) as typeof existingUser
      } else {
        if (!hasConsent) {
          res.status(400).json({ error: CONSENT_REQUIRED_ERROR, code: "CONSENT_REQUIRED", termsVersion: CURRENT_TERMS_VERSION })
          return
        }
        user = await prisma.user.create({
          data: {
            email,
            emailVerified: new Date(),
            firstName,
            lastName,
            avatar,
            accountStatus: "ACTIVE",
            acceptedTermsAt: new Date(),
            ageConfirmed: true,
            termsVersion: (termsVersion as string) || CURRENT_TERMS_VERSION,
            consentIp: getClientIp(req) || null,
            consentUserAgent: (req.headers["user-agent"] as string) || null,
          },
        })
        auditLogStore.create({
          action: "USER_CONSENT",
          entityType: "User",
          entityId: user.id,
          newData: { acceptedTermsAt: new Date().toISOString(), termsVersion: CURRENT_TERMS_VERSION, via: "google-signup" },
          ipAddress: getClientIp(req),
        }).catch(() => {})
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

    // Existing Google-linked user with outdated/missing consent → allow login, dashboard will force /auth/consent before any action.
    // If consent was supplied with this Google request (e.g. signup with tick), record it now.
    if (user && hasConsent) {
      const needsConsentForExisting = !(user as unknown as { acceptedTermsAt?: Date | null }).acceptedTermsAt || (user as unknown as { termsVersion?: string | null }).termsVersion !== CURRENT_TERMS_VERSION
      if (needsConsentForExisting) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            acceptedTermsAt: new Date(),
            ageConfirmed: true,
            termsVersion: (termsVersion as string) || CURRENT_TERMS_VERSION,
            consentIp: getClientIp(req) || null,
            consentUserAgent: (req.headers["user-agent"] as string) || null,
          },
        })
        auditLogStore.create({
          action: "USER_CONSENT",
          entityType: "User",
          entityId: user.id,
          newData: { acceptedTermsAt: new Date().toISOString(), termsVersion: CURRENT_TERMS_VERSION, via: "google-existing-consent" },
          ipAddress: getClientIp(req),
        }).catch(() => {})
        user = await prisma.user.findUnique({ where: { id: user.id } }) as typeof user
      }
    }

    if (!user || (user.accountStatus !== "ACTIVE" && user.role !== "ADMIN")) {
      res.status(403).json({ error: "Account is not active. Please contact support." })
      return
    }

    await prisma.user.update({
      where: { id: user!.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLogin: new Date() },
    })

    const accessToken = signAccessToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })
    const refreshToken = signRefreshToken({ userId: user.id, email: user.email!, role: user.role, authMethod: "user" })

    const absoluteExpiry = new Date(Date.now() + (rm ? 30 : 7) * 24 * 60 * 60 * 1000)

    if (rm) {
      const existing = await prisma.refreshToken.findMany({
        where: { userId: user.id, revoked: false, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "asc" },
      })
      if (existing.length >= 3) {
        await prisma.refreshToken.update({ where: { id: existing[0].id }, data: { revoked: true } })
      }
    }

    await prisma.refreshToken.create({
        data: {
          token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
          userId: user.id,
          expiresAt: absoluteExpiry,
        },
      })

    setTokenCookies(res, accessToken, refreshToken, rm, req)
    res.json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar, aplAgentId: (user as { aplAgentId?: string | null }).aplAgentId ?? null, referredByAgentCode: (user as { referredByAgentCode?: string | null }).referredByAgentCode ?? null },
    })
  } catch (error) {
    console.error("[AUTH]", "Google OAuth error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Google authentication failed" })
  }
})

const CURRENT_TERMS_VERSION = config.termsVersion
const CONSENT_REQUIRED_ERROR = "You must agree to the Terms of Service and Privacy Policy and confirm you are 18+ years old."

function getClientIp(req: Request): string | undefined {
  const forwarded = req.headers["x-forwarded-for"]
  if (typeof forwarded === "string") return forwarded.split(",")[0].trim()
  return req.ip
}

router.post("/register", rateLimitMiddleware({ max: 3, windowMs: 60000, name: "register" }), async (req: Request, res: Response) => {
  try {
    const { email, password, firstName, lastName, phone, referralCode, userType, acceptedTerms, ageConfirmed, termsVersion } = req.body
    if (!acceptedTerms || !ageConfirmed) {
      res.status(400).json({ error: CONSENT_REQUIRED_ERROR, code: "CONSENT_REQUIRED" })
      return
    }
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
      const existing = await prisma.user.findFirst({ where: { email, deletedAt: null } })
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

    const VALID_USER_TYPES = ["PROPERTY_OWNER", "AGENT", "FUNDI", "SERVICE_PROVIDER", "CUSTOMER"]
    if (userType && !VALID_USER_TYPES.includes(userType)) {
      res.status(400).json({ error: "Invalid user type" })
      return
    }
    // Account type now selected AFTER KYC via onboarding; registration always typeless

    const passwordHash = await bcrypt.hash(password, 12)
    const isEmail = !!email
    const identifier = email || phone!
    const otpType = isEmail ? "EMAIL_VERIFICATION" : "PHONE_VERIFICATION"

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")

    const metadata: Record<string, unknown> = {
      firstName, lastName, passwordHash, phone: phone || null, email: email || null, referredByAgentCode: referredByAgentCode || null, userType: null,
      acceptedTermsAt: new Date().toISOString(),
      ageConfirmed: true,
      termsVersion: (termsVersion as string) || CURRENT_TERMS_VERSION,
      consentIp: getClientIp(req) || null,
      consentUserAgent: (req.headers["user-agent"] as string) || null,
    }

    await prisma.otpToken.create({
      data: { identifier, token: hashedCode, type: otpType, expiresAt, metadata: metadata as any },
    })

    if (isEmail) {
      const emailOk = await sendEmail(email, "Verify your email - All Property Link", baseEmailHtml(`
        <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Verify your email</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Use the code below to verify your email address on All Property Link.</p>
        <div style="background:#F6F4EF;border-radius:8px;padding:20px;text-align:center;margin:0 0 20px">
          <span style="font-family:monospace;font-size:32px;font-weight:700;color:#286255;letter-spacing:8px">${code}</span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in 10 minutes.</p>
        <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this, please ignore this email.</p>
      `))
      if (!emailOk) {
        // OTP is still stored; surface deliverability so client doesn't hang on "Failed to fetch"
        console.error("[AUTH] Register Brevo failed for", email)
        res.status(502).json({ error: "We couldn't send the verification email — please try again or use phone instead." })
        return
      }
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
      const existing = await prisma.user.findFirst({ where: { email, deletedAt: null } })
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
    const { email, phone, password, rememberMe } = req.body
    const rm = rememberMe ?? true
    if ((!email && !phone) || !password) {
      res.status(400).json({ error: "Missing email/phone or password" })
      return
    }

    const user = email
      ? await prisma.user.findFirst({ where: { email, deletedAt: null } })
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

    // Phase 1 (2026-09): migrated cohort must set a personal password.
    // Password-login is blocked until reset; recovery runs via phone OTP,
    // magic link, or email reset (all clear the flag on success).
    if ((user as { mustChangePassword?: boolean }).mustChangePassword) {
      res.status(403).json({ error: "Password reset required. Set a new password to continue.", code: "PASSWORD_RESET_REQUIRED" })
      return
    }

    const jwtEmail = user.email || user.phone || ""
    const accessToken = signAccessToken({ userId: user.id, email: jwtEmail, role: user.role, authMethod: "user" })
    const refreshToken = signRefreshToken({ userId: user.id, email: jwtEmail, role: user.role, authMethod: "user" })

    const absoluteExpiry = new Date(Date.now() + (rm ? 30 : 7) * 24 * 60 * 60 * 1000)

    if (rm) {
      const existing = await prisma.refreshToken.findMany({
        where: { userId: user.id, revoked: false, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "asc" },
      })
      if (existing.length >= 3) {
        await prisma.refreshToken.update({ where: { id: existing[0].id }, data: { revoked: true } })
      }
    }

    await prisma.refreshToken.create({
      data: {
        token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
        userId: user.id,
        expiresAt: absoluteExpiry,
      },
    })

    setTokenCookies(res, accessToken, refreshToken, rm, req)
    res.json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar, phone: user.phone, kycStatus: user.kycStatus, accountStatus: user.accountStatus, isAgent: user.isAgent, companyName: user.companyName, userTypes: user.userTypes, aplAgentId: user.aplAgentId, referredByAgentCode: user.referredByAgentCode },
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

router.post("/logout", async (req: Request, res: Response) => {
  try {
    const token = req.cookies?.access_token
    if (token) {
      const payload = verifyAccessToken(token)
      await prisma.refreshToken.updateMany({
        where: { userId: payload.userId, revoked: false },
        data: { revoked: true },
      })
    }
  } catch {
    // Best-effort: logout succeeds even if the token is already invalid
  }
  clearTokenCookies(res, req)
  res.json({ success: true })
})

router.post("/refresh", rateLimitMiddleware({ max: 10, windowMs: 60000, name: "refresh" }), async (req: Request, res: Response) => {
  try {
    const token = req.cookies?.refresh_token
    if (!token) {
      res.status(401).json({ error: "No refresh token" })
      return
    }

    const result = await rotateRefreshToken(token)

    if (!result) {
      clearTokenCookies(res, req)
      res.status(401).json({ error: "Invalid refresh token" })
      return
    }

    setTokenCookies(res, result.accessToken, result.refreshToken, result.rememberMe, req)
    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Refresh error:", error instanceof Error ? error.message : error)
    clearTokenCookies(res, req)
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
        // Expired/invalid access token: fall through to the refresh attempt.
      }
    }

    // No usable access token (missing, expired, or invalid): a valid refresh
    // token still rescues the session. Without this, the browser's 15-minute
    // access-cookie expiry signs users out on every refresh.
    if (!userId) {
      const refreshTokenValue = req.cookies?.refresh_token
      if (refreshTokenValue) {
        const rotated = await rotateRefreshToken(refreshTokenValue)
        if (rotated) {
          setTokenCookies(res, rotated.accessToken, rotated.refreshToken, rotated.rememberMe, req)
          try {
            const payload = verifyAccessToken(rotated.accessToken)
            userId = payload.userId || null
            adminId = payload.adminId || null
            authMethod = payload.authMethod
            tokenAplAgentId = payload.aplAgentId || null
          } catch {
            // Newly minted token should always verify; ignore defensively.
          }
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
        referredByAgentCode: true, mustChangePassword: true,
        companyName: true, category: true, createdAt: true, userTypes: true, primaryUserType: true,
        onboardingComplete: true,
      },
    })

    // Consent columns are newer than some deployments (incident 2026-09-17:
    // selecting them on a stale DB/client 500'd /me for EVERY user and
    // locked all logins). Best-effort so the login gate never hard-fails on
    // schema drift; missing values route to the re-consent flow instead.
    let consent: { acceptedTermsAt: Date | null; termsVersion: string | null; ageConfirmed: boolean } = {
      acceptedTermsAt: null,
      termsVersion: null,
      ageConfirmed: false,
    }
    try {
      const c = await prisma.user.findUnique({
        where: { id: userId },
        select: { acceptedTermsAt: true, termsVersion: true, ageConfirmed: true },
      })
      if (c) consent = { acceptedTermsAt: c.acceptedTermsAt, termsVersion: c.termsVersion, ageConfirmed: c.ageConfirmed }
    } catch {
      // Schema drift: leave nulls; dashboard redirects to /auth/consent.
    }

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

    res.json({ user: user ? { ...user, ...consent, ...agentInfo, isAgent: user.isAgent || user.aplAgentId != null, authMethod, aplAgentId: tokenAplAgentId || user.aplAgentId } : null })
  } catch (error) {
    console.error("[AUTH]", "Me error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/consent", authenticate, async (req: Request, res: Response) => {
  try {
    const { acceptedTerms, ageConfirmed, termsVersion } = req.body
    if (!acceptedTerms || !ageConfirmed) {
      res.status(400).json({ error: CONSENT_REQUIRED_ERROR, code: "CONSENT_REQUIRED" })
      return
    }
    const userId = req.user?.userId
    if (!userId) {
      res.status(401).json({ error: "Not authenticated" })
      return
    }
    const user = await prisma.user.findUnique({ where: { id: userId } })
    if (!user) {
      res.status(404).json({ error: "User not found" })
      return
    }
    // Already consented to current version -> idempotent (still returns
    // the full user so the client never needs a second GET /me round-trip
    // that can race with stale caches and bounce back to /auth/consent).
    const buildConsentUser = async () => {
      const full = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true, email: true, firstName: true, lastName: true, role: true, avatar: true,
          phone: true, kycStatus: true, accountStatus: true, isAgent: true, aplAgentId: true,
          referredByAgentCode: true, mustChangePassword: true,
          companyName: true, category: true, createdAt: true, userTypes: true, primaryUserType: true,
          onboardingComplete: true, acceptedTermsAt: true, termsVersion: true, ageConfirmed: true,
        },
      })
      let consentAgentInfo: Record<string, unknown> = {}
      if (full?.aplAgentId) {
        const agent = await prisma.aplAgent.findUnique({
          where: { id: full.aplAgentId },
          select: { agentCode: true, fullName: true, mustChangePassword: true },
        })
        if (agent) {
          consentAgentInfo = { agentCode: agent.agentCode, fullName: agent.fullName, mustChangePassword: agent.mustChangePassword }
        }
      }
      const method = req.user?.authMethod === "agent" ? "agent" : "user"
      return full
        ? { ...full, ...consentAgentInfo, isAgent: full.isAgent || full.aplAgentId != null, authMethod: method, aplAgentId: req.user?.aplAgentId || full.aplAgentId }
        : null
    }
    if (user.acceptedTermsAt && user.termsVersion === CURRENT_TERMS_VERSION && user.ageConfirmed) {
      const existing = await buildConsentUser()
      res.json({ success: true, acceptedTermsAt: user.acceptedTermsAt, termsVersion: user.termsVersion, user: existing })
      return
    }
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        acceptedTermsAt: new Date(),
        ageConfirmed: true,
        termsVersion: (termsVersion as string) || CURRENT_TERMS_VERSION,
        consentIp: getClientIp(req) || null,
        consentUserAgent: (req.headers["user-agent"] as string) || null,
      },
    })
    auditLogStore.create({
      action: "USER_CONSENT",
      entityType: "User",
      entityId: userId,
      newData: { acceptedTermsAt: updated.acceptedTermsAt, termsVersion: updated.termsVersion, via: "consent-endpoint" },
      ipAddress: getClientIp(req),
    }).catch(() => {})
    const fresh = await buildConsentUser()
    res.json({ success: true, acceptedTermsAt: updated.acceptedTermsAt, termsVersion: updated.termsVersion, user: fresh })
  } catch (error) {
    console.error("[AUTH]", "Consent error:", error instanceof Error ? error.message : error)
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
      data: { passwordHash, mustChangePassword: false },
    })

    // Revoke all refresh tokens for this user (security event)
    await prisma.refreshToken.updateMany({
      where: { userId: (await prisma.user.findUnique({ where: { email: resetToken.email } }))?.id },
      data: { revoked: true },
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

router.post("/change-password", authenticate, rateLimitMiddleware({ max: 5, windowMs: 60000, name: "change-password" }), async (req: Request, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body
    const userId = req.user?.userId
    if (!userId) {
      res.status(401).json({ error: "Not authenticated" })
      return
    }
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      res.status(400).json({ error: "Password must be at least 8 characters" })
      return
    }
    if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      res.status(400).json({ error: "Password must contain uppercase, lowercase, and a number" })
      return
    }

    const user = await prisma.user.findUnique({ where: { id: userId } })
    if (!user) {
      res.status(404).json({ error: "User not found" })
      return
    }

    // A flagged session implies OTP / magic-link / Google proof (password
    // login is blocked while flagged), so no current password is needed.
    // Unflagged users must prove the old password.
    const flagged = !!(user as { mustChangePassword?: boolean }).mustChangePassword
    if (!flagged) {
      if (!currentPassword || !user.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
        res.status(401).json({ error: "Current password is incorrect" })
        return
      }
    }

    const passwordHash = await bcrypt.hash(newPassword, 12)
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: false },
    })

    // Revoke all sessions (security event)
    await prisma.refreshToken.updateMany({
      where: { userId },
      data: { revoked: true },
    })

    auditLogStore.create({
      action: "USER_PASSWORD_CHANGE",
      entityType: "User",
      entityId: userId,
      ipAddress: getClientIp(req),
    }).catch(() => {})

    res.json({ success: true })
  } catch (error) {
    console.error("[AUTH]", "Change password error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/csrf-token", authenticate, async (req, res) => {
  try {
    const userId = req.user?.userId
    const adminId = req.user?.adminId
    const token = await generateCsrfToken(userId, adminId)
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

export default router
