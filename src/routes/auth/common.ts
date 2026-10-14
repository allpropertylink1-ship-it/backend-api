import { Request, Response } from "express"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../../lib/jwt"
import { config } from "../../config"

export const OTP_LENGTH = 6
export const OTP_EXPIRY_MS = 30 * 60 * 1000
export const OTP_COOLDOWN_MS = 60 * 1000
// Derived label so email/SMS copy can never drift from the real expiry again.
export const OTP_EXPIRY_MINUTES = OTP_EXPIRY_MS / 60000

export const SUPPORT_EMAIL = "support@allpropertylink.co.ke"

/**
 * Security footer for any email that delivers a secret (OTP code, magic
 * link, password-reset link). An unsolicited secret means someone typed the
 * recipient's address into our forms — frame it as a security event with a
 * follow-up path, never as litter to "ignore".
 */
export function unsolicitedSecretNoticeHtml(opts: {
  /** What the secret is: an OTP "code" or a clickable "link". */
  secret: "code" | "link"
  /** Human expiry, e.g. "30 minutes". */
  expiry: string
  /** Where the recipient can reset their password (omit when none fits). */
  resetUrl?: string
}): string {
  const dont = opts.secret === "code"
    ? "Do not enter it anywhere and never share it with anyone — not even someone claiming to be from All Property Link."
    : "Do not click it and do not forward this email to anyone."
  const resetLine = opts.resetUrl
    ? ` Protect yourself now: <a href="${opts.resetUrl}" style="color:#286255;font-weight:600">reset your password</a>.`
    : ""
  return `<div style="margin:20px 0 0;padding:12px 16px;background:#FDF6E9;border:1px solid #E8D9B8;border-radius:8px">`
    + `<p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#8A5A17">Didn't request this ${opts.secret}?</p>`
    + `<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#2D2A25">Someone typed your email address into All Property Link. Nothing on your account has changed: without this ${opts.secret} they cannot get in, and it stops working ${opts.expiry} after it was sent. ${dont}</p>`
    + `<p style="margin:0;font-size:13px;line-height:1.6;color:#2D2A25">If messages like this keep arriving, treat it as a security alert.${resetLine} Then write to <a href="mailto:${SUPPORT_EMAIL}" style="color:#286255;font-weight:600">${SUPPORT_EMAIL}</a> or use our <a href="${FRONTEND_URL}/contact" style="color:#286255;font-weight:600">contact form</a> and mention the time you received this message so we can investigate.</p>`
    + `</div>`
}

/**
 * Short "didn't ask for this" suffix for SMS codes. Kept to one line so the
 * message stays a single segment — the full follow-up path lives in email.
 */
export function unsolicitedCodeSmsSuffix(): string {
  return "Didn't request it? Don't share this code."
}

export function generateOtp(): string {
  return String(crypto.randomInt(0, 999999)).padStart(6, "0")
}

export const FRONTEND_URL = config.frontendUrl

export function resolveCookieDomain(req?: Request): string | undefined {
  const isProduction = process.env.NODE_ENV === "production"
  if (!isProduction) return undefined
  // In production, only set Domain=.allpropertylink.co.ke when the request
  // originates from that eTLD. A Vercel preview (vercel.app) response with
  // Domain=.allpropertylink.co.ke is rejected by browsers as third-party, so
  // no cookie is stored and the next PATCH /api/user/profile arrives without
  // access_token -> 401 "Authentication required". For non-matching origins we
  // return undefined (host-only) so the proxied Set-Cookie is accepted via the
  // frontend's own host (vercel.app or custom preview).
  if (!req) return ".allpropertylink.co.ke"
  const origin = (req.headers.origin as string | undefined) || (req.headers.referer as string | undefined) || ""
  const host = (req.headers.host as string | undefined) || ""
  const probe = `${origin} ${host}`.toLowerCase()
  if (probe.includes("allpropertylink.co.ke")) return ".allpropertylink.co.ke"
  // Vercel preview, localhost tunnel, or direct API caller -> host-only
  return undefined
}

export function setTokenCookies(res: Response, accessToken: string, refreshToken: string, rememberMe = false, req?: Request): void {
  const isProduction = process.env.NODE_ENV === "production"
  const isLocalhost = !isProduction && (config.frontendUrl?.includes("localhost") || config.frontendUrl?.includes("127.0.0.1"))
  const cookieDomain = resolveCookieDomain(req)

  const refreshMaxAge = rememberMe
    ? 30 * 24 * 60 * 60 * 1000
    : 7 * 24 * 60 * 60 * 1000

  const cookieOptions = {
    httpOnly: true,
    secure: !isLocalhost,
    sameSite: isLocalhost ? "lax" as const : "none" as const,
    path: "/",
    ...(cookieDomain && { domain: cookieDomain }),
  }

  res.cookie("access_token", accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000,
  })
  res.cookie("refresh_token", refreshToken, {
    ...cookieOptions,
    maxAge: refreshMaxAge,
    path: "/",
  })
}

export function clearTokenCookies(res: Response, req?: Request): void {
  const isProduction = process.env.NODE_ENV === "production"
  const isLocalhost = !isProduction && (config.frontendUrl?.includes("localhost") || config.frontendUrl?.includes("127.0.0.1"))
  const cookieDomain = resolveCookieDomain(req)

  const cookieOptions = {
    httpOnly: true,
    secure: !isLocalhost,
    sameSite: isLocalhost ? "lax" as const : "none" as const,
    path: "/",
    ...(cookieDomain && { domain: cookieDomain }),
  }

  res.clearCookie("access_token", cookieOptions)
  res.clearCookie("refresh_token", { ...cookieOptions, path: "/" })
  // Defense-in-depth: also clear the alternative domain variant so a stale
  // cookie from a previous deploy (with opposite Domain) does not linger.
  if (cookieDomain) {
    const hostOnly = { httpOnly: true, secure: !isLocalhost, sameSite: isLocalhost ? "lax" as const : "none" as const, path: "/" } as const
    res.clearCookie("access_token", hostOnly)
    res.clearCookie("refresh_token", { ...hostOnly, path: "/" } as any)
  } else {
    const domained = { httpOnly: true, secure: true, sameSite: "none" as const, path: "/", domain: ".allpropertylink.co.ke" } as const
    res.clearCookie("access_token", domained)
    res.clearCookie("refresh_token", { ...domained, path: "/" } as any)
  }
}

export interface RotatedSession {
  accessToken: string
  refreshToken: string
  rememberMe: boolean
}

/**
 * Validate a refresh token and rotate it (revoke the old row, issue a new
 * pair). Returns null when the token is missing, invalid, revoked, expired,
 * or the account is gone/inactive. Shared by POST /refresh and GET /me so an
 * expired (or browser-GC'd) access cookie never strands a valid session.
 */
export async function rotateRefreshToken(refreshTokenValue: string): Promise<RotatedSession | null> {
  let payload
  try {
    payload = verifyRefreshToken(refreshTokenValue)
  } catch {
    return null
  }

  const hashed = crypto.createHash("sha256").update(refreshTokenValue).digest("hex")

  // Admin sessions are stateful (stored in refresh_tokens with
  // adminId = admin.id, authMethod = "admin") so logout / password-reset
  // revocation actually kills them. Previously this branch issued new
  // tokens on signature alone — stolen admin JWTs survived every revoke.
  // NOTE: never store admin.id in userId — that column has an FK to
  // users.id and the insert fails with a foreign-key violation (500s login).
  if (payload.authMethod === "admin" && payload.adminId) {
    try {
      return await prisma.$transaction(async (tx) => {
        const stored = await tx.refreshToken.findUnique({ where: { token: hashed } })
        if (!stored || stored.expiresAt < new Date()) {
          return null
        }
        if (stored.adminId !== payload.adminId) {
          return null
        }
        // Reuse of a revoked admin token = possible theft: kill the whole family.
        if (stored.revoked) {
          await tx.refreshToken.updateMany({
            where: { adminId: payload.adminId!, revoked: false },
            data: { revoked: true },
          })
          return null
        }
        const admin = await tx.admin.findUnique({ where: { id: payload.adminId! } })
        if (!admin) return null
        await tx.refreshToken.update({
          where: { id: stored.id },
          data: { revoked: true },
        })
        const permissions = admin.permissions as Record<string, { read: boolean; write: boolean }> | undefined
        const rememberMe = stored.rememberMe ?? false
        const accessToken = signAccessToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions })
        const refreshToken = signRefreshToken({ userId: admin.id, adminId: admin.id, email: admin.email, role: admin.role, authMethod: "admin", permissions })
        const newExpiry = new Date(Date.now() + (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000)
        await tx.refreshToken.create({
          data: {
            token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
            adminId: admin.id,
            authMethod: "admin",
            expiresAt: newExpiry,
            rememberMe,
          },
        })
        return { accessToken, refreshToken, rememberMe }
      })
    } catch {
      return null
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const stored = await tx.refreshToken.findUnique({ where: { token: hashed } })

      if (!stored || stored.expiresAt < new Date()) {
        return null
      }
      // Reuse of a revoked token = possible theft (attacker replayed an old
      // token). Revoke the whole family so both sessions die, then fail.
      if (stored.revoked) {
        await tx.refreshToken.updateMany({
          where: { userId: stored.userId, revoked: false },
          data: { revoked: true },
        })
        return null
      }

      const rememberMe = stored.rememberMe ?? false
      const authMethod = payload.authMethod || stored.authMethod || "user"

      // Absolute expiry cap via session family (newer Prisma client); fall back
      // to a rolling window when the column is unavailable on the server.
      let absoluteExpiry = new Date(Date.now() + (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000)
      const sessionFamilyId = stored.sessionFamilyId
      if (rememberMe && sessionFamilyId) {
        try {
          const family = await tx.refreshToken.findFirst({
            where: { sessionFamilyId },
            orderBy: { createdAt: "asc" },
          })
          if (family) {
            absoluteExpiry = new Date(family.createdAt.getTime() + 30 * 24 * 60 * 60 * 1000)
          }
        } catch {
          // Older Prisma client without sessionFamilyId: keep rolling window
        }
      }

      const newExpiry = new Date(Math.min(Date.now() + (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000, absoluteExpiry.getTime()))

      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { revoked: true },
      })

      let user: { id: string; email: string; role: string } | null = null
      if (authMethod === "agent") {
        const agent = await tx.aplAgent.findUnique({ where: { id: payload.aplAgentId! } })
        if (!agent || agent.status !== "ACTIVE") return null
        const linkedUser = await tx.user.findFirst({ where: { aplAgentId: agent.id } })
        if (linkedUser && linkedUser.email) user = { id: linkedUser.id, email: linkedUser.email, role: "AGENT" }
      } else {
        const dbUser = await tx.user.findUnique({ where: { id: payload.userId } })
        if (!dbUser || dbUser.deletedAt) return null
        // Phone-only accounts have email == null — they must still refresh.
        // Fall back to the phone number as the JWT email claim (same as login).
        const jwtEmail = dbUser.email || dbUser.phone
        if (!jwtEmail) return null
        if (dbUser.accountStatus !== "ACTIVE" && dbUser.role !== "ADMIN") return null
        user = { id: dbUser.id, email: jwtEmail, role: dbUser.role }
      }
      if (!user) return null

      const accessToken = signAccessToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        authMethod: authMethod as "user" | "agent" | "admin",
        ...(payload.aplAgentId ? { aplAgentId: payload.aplAgentId } : {}),
      })
      const refreshToken = signRefreshToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        authMethod: authMethod as "user" | "agent" | "admin",
        ...(payload.aplAgentId ? { aplAgentId: payload.aplAgentId } : {}),
      })

      await tx.refreshToken.create({
        data: {
          token: crypto.createHash("sha256").update(refreshToken).digest("hex"),
          userId: user.id,
          expiresAt: newExpiry,
        },
      })

      return { accessToken, refreshToken, rememberMe }
    })
  } catch {
    return null
  }
}

export function baseEmailHtml(content: string) {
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
<p style="margin:0">All Property Link</p>
<p style="margin:8px 0 0">You received this email because you have an account with us.</p>
</td></tr></table>
</td></tr></table>
</body></html>`
}

export async function verifyMagicLink(token: string, res: Response, rememberMe = true, req?: Request): Promise<void> {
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
    // Suspended / banned / deleted accounts cannot sign in via magic link.
    // Respond success without sending anything to avoid account enumeration.
    if (user.deletedAt || user.accountStatus !== "ACTIVE") {
      res.json({ success: true })
      return
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLogin: new Date() },
    })

    const rm = rememberMe ?? true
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
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar },
    })
  } catch (error) {
    console.error("[AUTH]", "Verify magic link error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
}
