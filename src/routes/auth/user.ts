import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } from "../../lib/jwt"
import { authenticate } from "../../middleware/auth"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import { sendEmail } from "../../services/email"
import { sendSms, smsErrorResponse } from "../../services/sms"
import { config } from "../../config"
import { generateCsrfToken } from "../../middleware/csrf"
import { auditLogStore } from "../../lib/audit"
import {
  OTP_LENGTH, OTP_EXPIRY_MS, OTP_COOLDOWN_MS, OTP_EXPIRY_MINUTES,
  generateOtp, FRONTEND_URL, setTokenCookies, clearTokenCookies,
  baseEmailHtml, verifyMagicLink, rotateRefreshToken,
  resolveCookieDomain, unsolicitedSecretNoticeHtml, unsolicitedCodeSmsSuffix,
} from "./common"
import { normalizeKenyanPhone, phoneLookupVariants } from "../../lib/phone"
import { validateSignupEmail, normalizeEmail } from "../../lib/email-guard"

const router = Router()

// Agreed phone-auth policy (2026-09):
// - MAX_OTP_ATTEMPTS: a live code is burned after 5 wrong guesses.
// - MAX_OTP_PER_DAY: caps paid SMS per identifier (anti SMS-pumping).
const MAX_OTP_ATTEMPTS = 5
const MAX_OTP_PER_DAY = 10

async function otpSendsToday(identifiers: string[]): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  return prisma.otpToken.count({
    where: { identifier: { in: identifiers }, createdAt: { gt: since } },
  })
}

router.post("/send-otp", rateLimitMiddleware({ max: 5, windowMs: 60000, name: "send-otp" }), async (req: Request, res: Response) => {
  try {
    const { identifier: rawIdentifier, type } = req.body
    if (!rawIdentifier || !type) {
      res.status(400).json({ error: "Missing identifier or type" })
      return
    }
    if (type !== "EMAIL_VERIFICATION" && type !== "PHONE_VERIFICATION") {
      res.status(400).json({ error: "Invalid OTP type" })
      return
    }

    // All phone identifiers are stored/looked up normalized (+254XXXXXXXXX).
    let identifier: string = rawIdentifier
    let lookupIds: string[] = [identifier]
    if (type === "PHONE_VERIFICATION") {
      const normalized = normalizeKenyanPhone(rawIdentifier)
      if (!normalized) {
        res.status(400).json({ error: "Enter a valid Kenyan phone number" })
        return
      }
      identifier = normalized
      lookupIds = phoneLookupVariants(normalized)
      if ((await otpSendsToday(lookupIds)) >= MAX_OTP_PER_DAY) {
        res.status(429).json({ error: "Too many codes sent to this number. Try again tomorrow." })
        return
      }
    }

    // Option A (2026-10): refuse to mint/send codes for NEW disposable
    // addresses (saves Brevo cost). Live grandfathered accounts keep working.
    if (type === "EMAIL_VERIFICATION") {
      const emailCheck = validateSignupEmail(rawIdentifier)
      if (!emailCheck.ok && emailCheck.code === "INVALID_EMAIL") {
        res.status(400).json({ error: "That email address looks invalid. Check for typos and try again.", code: "INVALID_EMAIL", field: "email" })
        return
      }
      if (!emailCheck.ok) {
        const known = await prisma.user.findFirst({ where: { email: String(rawIdentifier).trim(), deletedAt: null }, select: { id: true } })
        if (!known) {
          res.status(400).json({ error: "Please use a permanent email address. Temporary inboxes are not allowed.", code: "DISPOSABLE_EMAIL", field: "email" })
          return
        }
        identifier = String(rawIdentifier).trim()
        lookupIds = [identifier]
      } else {
        identifier = emailCheck.normalized
        lookupIds = [identifier]
        const rawTrimmed = String(rawIdentifier).trim()
        if (rawTrimmed !== identifier) lookupIds.push(rawTrimmed)
      }
    }

    // Banned / suspended / rejected / deleted accounts cannot request codes.
    // Phone lookup accepts legacy raw/0-prefixed rows (pre-normalization).
    // Email lookup accepts the normalized form plus the raw trimmed form
    // (pre-normalization rows were stored raw).
    const statusRow = type === "EMAIL_VERIFICATION"
      ? await prisma.user.findFirst({ where: { email: { in: lookupIds }, deletedAt: null }, select: { accountStatus: true, deletedAt: true } })
      : await prisma.user.findFirst({ where: { phone: { in: lookupIds } }, select: { accountStatus: true, deletedAt: true } })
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
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in ${OTP_EXPIRY_MINUTES} minutes.</p>
        ${unsolicitedSecretNoticeHtml({ secret: "code", expiry: `${OTP_EXPIRY_MINUTES} minutes`, resetUrl: `${FRONTEND_URL}/auth/forgot-password` })}
      `))
    } else if (type === "PHONE_VERIFICATION") {
      const sms = await sendSms(identifier, `Your All Property Link verification code is: ${code}. It expires in ${OTP_EXPIRY_MINUTES} minutes. ${unsolicitedCodeSmsSuffix()}`)
      if (!sms.ok) {
        console.error("[AUTH] Send-OTP MobileSasa failure:", sms.code, sms.message)
        const err = smsErrorResponse(sms)
        res.status(err.status).json({ error: err.error })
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
    const { identifier: rawIdentifier, token, type, rememberMe } = req.body
    const rm = rememberMe ?? true
    if (!rawIdentifier || !token || !type) {
      res.status(400).json({ error: "Missing identifier, token, or type" })
      return
    }

    let identifier: string = rawIdentifier
    if (type === "PHONE_VERIFICATION") {
      const normalized = normalizeKenyanPhone(rawIdentifier)
      if (!normalized) {
        res.status(400).json({ error: "Enter a valid Kenyan phone number" })
        return
      }
      identifier = normalized
    }

    // Wrong-code attempts burn the live code after MAX_OTP_ATTEMPTS.
    const hashedInput = crypto.createHash("sha256").update(token).digest("hex")
    const latest = await prisma.otpToken.findFirst({
      where: { identifier, type, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    })
    if (!latest) {
      res.status(400).json({ error: "Invalid or expired verification code" })
      return
    }
    if (latest.token !== hashedInput) {
      const attempts = (latest.attempts ?? 0) + 1
      if (attempts >= MAX_OTP_ATTEMPTS) {
        await prisma.otpToken.update({
          where: { id: latest.id },
          data: { attempts, usedAt: new Date() },
        })
        res.status(400).json({ error: "Too many wrong attempts. Please request a new code." })
        return
      }
      await prisma.otpToken.update({
        where: { id: latest.id },
        data: { attempts },
      })
      res.status(400).json({ error: "Invalid or expired verification code" })
      return
    }
    const otpRecord = latest

    const metadata = otpRecord.metadata as Record<string, unknown> | null

    await prisma.otpToken.update({
      where: { id: otpRecord.id },
      data: { usedAt: new Date() },
    })

    let user = await prisma.user.findFirst({
      where: type === "EMAIL_VERIFICATION" ? { email: identifier, deletedAt: null } : { phone: { in: phoneLookupVariants(identifier) }, deletedAt: null },
    })

    if (!user && metadata) {
      const userType = metadata.userType as string | null
      const referredCode = metadata.referredByAgentCode as string | undefined
      let referredAgentId: string | null = null
      if (referredCode) {
        const normCode = String(referredCode).trim().toUpperCase()
        const referredAgent = await prisma.aplAgent.findUnique({ where: { agentCode: normCode } })
        // Never attribute new users to departed/inactive reps.
        if (referredAgent && referredAgent.status === "ACTIVE") referredAgentId = referredAgent.id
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
      // Phone-only accounts have email == null — fall back to phone so the
      // JWT email claim is always a usable identifier (matches login).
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

    // Option A (2026-10): unknown disposable addresses get the same silent
    // success as unknown users (no token minted, no email sent). No oracle
    // change. Live grandfathered accounts are unaffected.
    const linkCheck = validateSignupEmail(email)
    if (!linkCheck.ok) {
      const known = await prisma.user.findFirst({ where: { email: String(email).trim(), deletedAt: null }, select: { id: true } })
      if (!known) {
        res.json({ success: true })
        return
      }
    }
    const linkEmail = linkCheck.ok ? linkCheck.normalized : String(email).trim()

    const user = await prisma.user.findFirst({ where: { email: linkEmail, deletedAt: null } })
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
      data: { email: linkEmail, token: hashedToken, expiresAt },
    })

    await sendEmail(linkEmail, "Sign in to All Property Link", baseEmailHtml(`
      <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Sign in to All Property Link</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to sign in instantly. This link expires in 15 minutes.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
        <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
          <a href="${FRONTEND_URL}/auth/verify-magic-link?token=${token}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Sign in to All Property Link</a>
        </td></tr>
      </table>
      ${unsolicitedSecretNoticeHtml({ secret: "link", expiry: "15 minutes", resetUrl: `${FRONTEND_URL}/auth/forgot-password` })}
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

const CURRENT_TERMS_VERSION = config.termsVersion
const CONSENT_REQUIRED_ERROR = "You must agree to the Terms of Service and Privacy Policy and confirm you are 18+ years old."

function getClientIp(req: Request): string | undefined {
  const forwarded = req.headers["x-forwarded-for"]
  if (typeof forwarded === "string") return forwarded.split(",")[0].trim()
  return req.ip
}

router.post("/register", rateLimitMiddleware({ max: 3, windowMs: 60000, name: "register" }), async (req: Request, res: Response) => {
  try {
    const { email, password, firstName, lastName, phone, referralCode, userType, acceptedTerms, ageConfirmed, termsVersion, recoveryEmail } = req.body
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
    // Option A (2026-10): hard block disposable inboxes at signup.
    // signupEmail (normalized) is used for every check below (dup, OTP, send).
    let signupEmail: string | null = null
    if (email) {
      const emailCheck = validateSignupEmail(email)
      if (!emailCheck.ok) {
        if (emailCheck.code === "DISPOSABLE_EMAIL") {
          res.status(400).json({ error: "Please use a permanent email address. Temporary inboxes are not allowed.", code: "DISPOSABLE_EMAIL", field: "email" })
        } else {
          res.status(400).json({ error: "That email address looks invalid. Check for typos and try again.", code: "INVALID_EMAIL", field: "email" })
        }
        return
      }
      signupEmail = emailCheck.normalized
    }
    if (recoveryEmail && email) {
      res.status(400).json({ error: "Recovery email is only for phone signup" })
      return
    }

    // Backup recovery email (phone signup only): must be a valid address that
    // does not belong to any other live account.
    let recoveryEmailValue: string | null = null
    if (recoveryEmail) {
      const trimmed = String(recoveryEmail).trim().toLowerCase()
      const recoveryCheck = validateSignupEmail(trimmed)
      if (!recoveryCheck.ok) {
        if (recoveryCheck.code === "DISPOSABLE_EMAIL") {
          res.status(400).json({ error: "Recovery email must be a permanent address. Temporary inboxes are not allowed.", code: "DISPOSABLE_EMAIL", field: "recoveryEmail" })
        } else {
          res.status(400).json({ error: "Recovery email is not a valid email address" })
        }
        return
      }
      const taken = await prisma.user.findFirst({ where: { email: trimmed, deletedAt: null } })
      if (taken) {
        res.status(409).json({ error: "This recovery email is already in use by another account" })
        return
      }
      recoveryEmailValue = trimmed
    }

    // Normalize phone up front; dup + SMS-cap checks use all stored shapes.
    let phoneNorm: string | null = null
    let phoneIds: string[] = []
    if (phone) {
      phoneNorm = normalizeKenyanPhone(phone)
      if (!phoneNorm) {
        res.status(400).json({ error: "Enter a valid Kenyan phone number" })
        return
      }
      phoneIds = phoneLookupVariants(phoneNorm)
      if ((await otpSendsToday(phoneIds)) >= MAX_OTP_PER_DAY) {
        res.status(429).json({ error: "Too many codes sent to this number. Try again tomorrow." })
        return
      }
    }

    if (signupEmail) {
      const existing = await prisma.user.findFirst({ where: { email: signupEmail, deletedAt: null } })
      if (existing) {
        res.status(409).json({ error: "Email already registered" })
        return
      }
    }
    if (phone) {
      const existing = await prisma.user.findFirst({ where: { phone: { in: phoneIds }, deletedAt: null } })
      if (existing && existing.phoneVerified) {
        res.status(409).json({ error: "Phone number already registered" })
        return
      }
    }

    let referredByAgentCode: string | undefined
    if (referralCode) {
      // Rep codes are case-insensitive; pasted codes often carry whitespace.
      const normReferral = String(referralCode).trim().toUpperCase()
      const agent = await prisma.aplAgent.findUnique({ where: { agentCode: normReferral } })
      if (agent) {
        referredByAgentCode = agent.agentCode
      }
    }

    // Type-first signup: account type is required at registration. FUNDI is
    // accepted as a legacy alias and normalized to SERVICE_PROVIDER (never
    // written). choose-role/onboarding remain as fallback for legacy typeless rows.
    const VALID_USER_TYPES = ["PROPERTY_OWNER", "AGENT", "FUNDI", "SERVICE_PROVIDER", "CUSTOMER"]
    if (!userType || !VALID_USER_TYPES.includes(userType)) {
      res.status(400).json({ error: "Please select your account type" })
      return
    }
    const normalizedUserType = userType === "FUNDI" ? "SERVICE_PROVIDER" : userType

    const passwordHash = await bcrypt.hash(password, 12)
    const isEmail = !!signupEmail
    const identifier = signupEmail || phoneNorm!
    const otpType = isEmail ? "EMAIL_VERIFICATION" : "PHONE_VERIFICATION"

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")

    const metadata: Record<string, unknown> = {
      firstName, lastName, passwordHash, phone: phoneNorm || null, email: signupEmail || recoveryEmailValue || null, referredByAgentCode: referredByAgentCode || null, userType: normalizedUserType,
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
      const emailOk = await sendEmail(signupEmail!, "Verify your email - All Property Link", baseEmailHtml(`
        <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Verify your email</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Use the code below to verify your email address on All Property Link.</p>
        <div style="background:#F6F4EF;border-radius:8px;padding:20px;text-align:center;margin:0 0 20px">
          <span style="font-family:monospace;font-size:32px;font-weight:700;color:#286255;letter-spacing:8px">${code}</span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in ${OTP_EXPIRY_MINUTES} minutes.</p>
        ${unsolicitedSecretNoticeHtml({ secret: "code", expiry: `${OTP_EXPIRY_MINUTES} minutes`, resetUrl: `${FRONTEND_URL}/auth/forgot-password` })}
      `))
      if (!emailOk) {
        // OTP is still stored; surface deliverability so client doesn't hang on "Failed to fetch"
        console.error("[AUTH] Register Brevo failed for", email)
        res.status(502).json({ error: "We couldn't send the verification email — please try again or use phone instead." })
        return
      }
    } else {
      const sms = await sendSms(phoneNorm!, `Your All Property Link verification code is: ${code}. It expires in ${OTP_EXPIRY_MINUTES} minutes. ${unsolicitedCodeSmsSuffix()}`)
      if (!sms.ok) {
        console.error("[AUTH] Register MobileSasa failure:", sms.code, sms.message)
        const err = smsErrorResponse(sms)
        res.status(err.status).json({ error: err.error })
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
    // Option A (2026-10): block disposables on re-submission too.
    let newEmail: string | null = null
    if (email) {
      const emailCheck = validateSignupEmail(email)
      if (!emailCheck.ok) {
        if (emailCheck.code === "DISPOSABLE_EMAIL") {
          res.status(400).json({ error: "Please use a permanent email address. Temporary inboxes are not allowed.", code: "DISPOSABLE_EMAIL", field: "email" })
        } else {
          res.status(400).json({ error: "That email address looks invalid. Check for typos and try again.", code: "INVALID_EMAIL", field: "email" })
        }
        return
      }
      newEmail = emailCheck.normalized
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

    if (newEmail && newEmail !== oldIdentifier) {
      const existing = await prisma.user.findFirst({ where: { email: newEmail, deletedAt: null } })
      if (existing) {
        res.status(409).json({ error: "Email already registered" })
        return
      }
    }
    let newPhoneNorm: string | null = null
    if (phone) {
      newPhoneNorm = normalizeKenyanPhone(phone)
      if (!newPhoneNorm) {
        res.status(400).json({ error: "Enter a valid Kenyan phone number" })
        return
      }
      // Same number in a different shape (e.g. 0712... vs +254712...) is not
      // a change — skip the duplicate check in that case.
      if (newPhoneNorm !== normalizeKenyanPhone(oldIdentifier)) {
        const existing = await prisma.user.findFirst({ where: { phone: { in: phoneLookupVariants(newPhoneNorm) }, deletedAt: null } })
        if (existing && existing.phoneVerified) {
          res.status(409).json({ error: "Phone number already registered" })
          return
        }
      }
      if ((await otpSendsToday(phoneLookupVariants(newPhoneNorm))) >= MAX_OTP_PER_DAY) {
        res.status(429).json({ error: "Too many codes sent to this number. Try again tomorrow." })
        return
      }
    }

    const meta = existingOtp.metadata as Record<string, unknown>
    const updatedMeta: Record<string, unknown> = { ...meta }
    if (newEmail) updatedMeta.email = newEmail
    if (newPhoneNorm) updatedMeta.phone = newPhoneNorm
    if (firstName) updatedMeta.firstName = firstName
    if (lastName) updatedMeta.lastName = lastName

    const isEmail = !!newEmail
    const newIdentifier = newEmail || newPhoneNorm!
    const otpType: "EMAIL_VERIFICATION" | "PHONE_VERIFICATION" = isEmail ? "EMAIL_VERIFICATION" : "PHONE_VERIFICATION"

    const code = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS)
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex")

    await prisma.otpToken.create({
      data: { identifier: newIdentifier, token: hashedCode, type: otpType, expiresAt, metadata: updatedMeta as any },
    })

    if (isEmail) {
      await sendEmail(newEmail!, "Verify your email - All Property Link", baseEmailHtml(`
        <h2 style="margin:0 0 12px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600;color:#286255">Verify your email</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Use the code below to verify your email address on All Property Link.</p>
        <div style="background:#F6F4EF;border-radius:8px;padding:20px;text-align:center;margin:0 0 20px">
          <span style="font-family:monospace;font-size:32px;font-weight:700;color:#286255;letter-spacing:8px">${code}</span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;color:#75716B">This code expires in ${OTP_EXPIRY_MINUTES} minutes.</p>
        ${unsolicitedSecretNoticeHtml({ secret: "code", expiry: `${OTP_EXPIRY_MINUTES} minutes`, resetUrl: `${FRONTEND_URL}/auth/forgot-password` })}
      `))
    } else {
      const sms = await sendSms(newPhoneNorm!, `Your All Property Link verification code is: ${code}. It expires in ${OTP_EXPIRY_MINUTES} minutes. ${unsolicitedCodeSmsSuffix()}`)
      if (!sms.ok) {
        console.error("[AUTH] Update-registration MobileSasa failure:", sms.code, sms.message)
        const err = smsErrorResponse(sms)
        res.status(err.status).json({ error: err.error })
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
    const { email: rawEmail, phone, password, rememberMe } = req.body
    const rm = rememberMe ?? true
    const email = typeof rawEmail === "string" ? rawEmail.trim() : rawEmail
    // Precise credential errors: the sign-in form tells the user exactly
    // which field is wrong (missing identifier vs missing password vs
    // unknown email/phone vs wrong password). Each error carries a
    // machine-readable `code` plus the offending `field` so the client can
    // highlight the right input.
    if (!email && !phone) {
      res.status(400).json({ error: "Enter your email address or phone number", code: "IDENTIFIER_REQUIRED", field: "email" })
      return
    }
    if (!password) {
      res.status(400).json({ error: "Enter your password", code: "PASSWORD_REQUIRED", field: "password" })
      return
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: "That email address looks invalid. Check for typos and try again.", code: "INVALID_EMAIL", field: "email" })
      return
    }

    let phoneIds: string[] | null = null
    if (phone) {
      const phoneNorm = normalizeKenyanPhone(phone)
      if (!phoneNorm) {
        res.status(400).json({ error: "That phone number looks invalid. Enter a valid Kenyan mobile number.", code: "INVALID_PHONE", field: "phone" })
        return
      }
      phoneIds = phoneLookupVariants(phoneNorm)
    }

    // Login never blocks disposables (grandfathered accounts keep access).
    // Lookup tries the normalized form plus the raw trimmed form so
    // pre-normalization rows (stored raw case) are still found.
    const loginEmails = email ? [...new Set([normalizeEmail(email) ?? email, email])] : null
    const user = email
      ? await prisma.user.findFirst({ where: { email: { in: loginEmails! }, deletedAt: null } })
      : await prisma.user.findFirst({ where: { phone: { in: phoneIds! }, deletedAt: null } })
    if (!user) {
      if (email) {
        res.status(401).json({ error: "No account found with this email address. Check the spelling or create a new account.", code: "EMAIL_NOT_FOUND", field: "email" })
      } else {
        res.status(401).json({ error: "No account found with this phone number. Check the number or create a new account.", code: "PHONE_NOT_FOUND", field: "phone" })
      }
      return
    }
    if (!user.passwordHash) {
      res.status(401).json({ error: "No password is set for this account. Sign in with a phone code or reset your password.", code: "PASSWORD_NOT_SET", field: "password" })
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
      res.status(401).json({ error: "Incorrect password. Please try again or reset your password.", code: "INCORRECT_PASSWORD", field: "password" })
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
    const { phone: rawPhone } = req.body
    if (!rawPhone) {
      res.status(400).json({ error: "Enter your phone number", code: "PHONE_REQUIRED", field: "phone" })
      return
    }
    const phone = normalizeKenyanPhone(rawPhone)
    if (!phone) {
      res.status(400).json({ error: "That phone number looks invalid. Enter a valid Kenyan mobile number.", code: "INVALID_PHONE", field: "phone" })
      return
    }
    const phoneIds = phoneLookupVariants(phone)

    // Precise sign-in errors (per product requirement): unknown numbers and
    // ineligible accounts are told exactly what is wrong instead of getting
    // a silent success. No SMS is sent in either case.
    const user = await prisma.user.findFirst({ where: { phone: { in: phoneIds }, deletedAt: null } })
    if (!user) {
      res.status(404).json({ error: "No account found with this phone number. Check the number or create a new account.", code: "PHONE_NOT_FOUND", field: "phone" })
      return
    }
    if (user.deletedAt || ["BANNED", "SUSPENDED", "REJECTED"].includes(user.accountStatus)) {
      res.status(403).json({ error: "This account is not eligible for code sign-in. Please contact support.", code: "ACCOUNT_INELIGIBLE", field: "phone" })
      return
    }

    if ((await otpSendsToday(phoneIds)) >= MAX_OTP_PER_DAY) {
      res.status(429).json({ error: "Too many codes sent to this number. Try again tomorrow." })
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

    const sms = await sendSms(phone, `Your All Property Link login code is: ${code}. It expires in ${OTP_EXPIRY_MINUTES} minutes. ${unsolicitedCodeSmsSuffix()}`)
    if (!sms.ok) {
      console.error("[AUTH] Phone-login MobileSasa failure:", sms.code, sms.message)
      const err = smsErrorResponse(sms)
      res.status(err.status).json({ error: err.error })
      return
    }

    res.json({ success: true, expiresIn: OTP_EXPIRY_MS / 1000, retryAfter: OTP_COOLDOWN_MS / 1000 })
  } catch (error) {
    console.error("[AUTH]", "Phone login error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/logout", async (req: Request, res: Response) => {
  // Revoke via access token first, then fall back to the refresh token so
  // logout still kills the session when the 15-min access cookie already
  // expired (previously the refresh family survived logout untouched).
  const userIds = new Set<string>()
  try {
    const token = req.cookies?.access_token
    if (token) {
      const payload = verifyAccessToken(token)
      if (payload.userId) userIds.add(payload.userId)
      if (payload.adminId) userIds.add(payload.adminId)
    }
  } catch {
    // Expired/invalid access token: fall through to the refresh token.
  }
  if (userIds.size === 0) {
    try {
      const refresh = req.cookies?.refresh_token
      if (refresh) {
        const payload = verifyRefreshToken(refresh)
        if (payload.userId) userIds.add(payload.userId)
        if (payload.adminId) userIds.add(payload.adminId)
      }
    } catch {
      // Best-effort: logout succeeds even if both tokens are invalid
    }
  }
  try {
    if (userIds.size > 0) {
      // The set may hold user IDs and/or admin IDs (admin JWTs carry both
      // userId and adminId). Admin sessions are keyed by adminId, so revoke
      // both columns or admin logout silently leaves sessions alive.
      const ids = [...userIds]
      await prisma.refreshToken.updateMany({
        where: { OR: [{ userId: { in: ids } }, { adminId: { in: ids } }], revoked: false },
        data: { revoked: true },
      })
    }
  } catch {
    // Best-effort: logout succeeds even if revocation fails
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
    const { email: rawEmail } = req.body
    const email = typeof rawEmail === "string" ? rawEmail.trim() : rawEmail
    if (!email) {
      res.status(400).json({ error: "Enter your email address", code: "IDENTIFIER_REQUIRED", field: "email" })
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: "That email address looks invalid. Check for typos and try again.", code: "INVALID_EMAIL", field: "email" })
      return
    }

    const user = await prisma.user.findFirst({ where: { email, deletedAt: null } })
    // Precise sign-in recovery errors (per product requirement): an unknown
    // email is told exactly that, so the user can fix a typo or sign up.
    if (!user) {
      res.status(404).json({ error: "No account found with this email address. Check the spelling or create a new account.", code: "EMAIL_NOT_FOUND", field: "email" })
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
      ${unsolicitedSecretNoticeHtml({ secret: "link", expiry: "1 hour" })}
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

    // A flagged session implies OTP / magic-link proof (password login is
    // blocked while flagged), so no current password is needed.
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
    // Parity with auth cookies: only pin Domain=.allpropertylink.co.ke when
    // the request originates from that eTLD. A hardcoded domain on Vercel
    // previews is rejected by browsers, silently breaking later mutations.
    const cookieDomain = resolveCookieDomain(req)
    res.cookie("csrf-token", token, {
      httpOnly: false,
      secure: isProd,
      sameSite: isProd ? "none" as const : "lax" as const,
      maxAge: 24 * 60 * 60 * 1000,
      path: "/",
      ...(cookieDomain ? { domain: cookieDomain } : {}),
    })
    res.json({ token })
  } catch {
    res.status(500).json({ error: "Failed to generate CSRF token" })
  }
})

export default router
