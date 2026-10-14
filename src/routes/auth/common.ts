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
 * Corporate email theme — single source of truth for all transactional mail.
 * Table-based with fully inline styles so it renders identically in Gmail,
 * Outlook, and Apple Mail. Light mode only, system type stack, tabular
 * numerals for codes. No gradients, no webfonts (clients strip them).
 */
const EMAIL_THEME = {
  pageBg: "#EDEAE2",
  cardBg: "#FFFFFF",
  cardBorder: "#DCD6C8",
  brand: "#1C4A40",
  brandMid: "#286255",
  brandPale: "#E4EDE9",
  gold: "#D49A44",
  goldDark: "#7A5410",
  ink: "#1F1C18",
  body: "#2D2A25",
  muted: "#5F5A52",
  panelBg: "#F6F4EF",
  panelBorder: "#E2DDD3",
} as const

const EMAIL_FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,Helvetica,sans-serif`

/** Small-caps section label above the title — the corporate memo eyebrow. */
export function emailEyebrow(text: string): string {
  return `<p style="margin:0 0 10px;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2px;color:${EMAIL_THEME.goldDark}">${text}</p>`
}

/** Email content title. Use once per email (the shell carries the brand). */
export function emailTitle(text: string): string {
  return `<h2 style="margin:0 0 12px;font-family:${EMAIL_FONT};font-size:22px;font-weight:700;line-height:1.3;color:${EMAIL_THEME.brand}">${text}</h2>`
}

/** Lead paragraph under the title. */
export function emailLead(text: string): string {
  return `<p style="margin:0 0 20px;font-family:${EMAIL_FONT};font-size:14px;line-height:1.6;color:${EMAIL_THEME.body}">${text}</p>`
}

/** Small muted caption, e.g. code expiry. */
export function emailCaption(text: string): string {
  return `<p style="margin:12px 0 0;font-family:${EMAIL_FONT};font-size:13px;color:${EMAIL_THEME.muted}">${text}</p>`
}

/** Bordered OTP code panel — large tabular digits in brand teal. */
export function emailCodePanel(code: string): string {
  return `<div style="background:${EMAIL_THEME.panelBg};border:1px solid ${EMAIL_THEME.panelBorder};border-top:3px solid ${EMAIL_THEME.brand};border-radius:0 0 8px 8px;padding:24px 20px;text-align:center;margin:0 0 4px">`
    + `<span style="font-family:Consolas,Menlo,monospace;font-size:36px;font-weight:700;letter-spacing:10px;text-indent:10px;color:${EMAIL_THEME.brand}">${code}</span>`
    + `</div>`
}

/** Primary CTA button (table-based — the only bulletproof pattern in email). */
export function emailButton(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 8px">`
    + `<tr><td style="background:${EMAIL_THEME.brand};border-radius:6px;padding:13px 28px">`
    + `<a href="${url}" style="font-family:${EMAIL_FONT};color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;display:inline-block">${label}</a>`
    + `</td></tr></table>`
}

/**
 * Security footer for any email that delivers a secret (OTP code, magic
 * link, password-reset link). Corporate and minimal: reassure, state the one
 * rule, and point to support — no storytelling.
 */
export function unsolicitedSecretNoticeHtml(opts: {
  /** What the secret is: an OTP "code" or a clickable "link". */
  secret: "code" | "link"
  /** Where the recipient can reset their password (omit when none fits). */
  resetUrl?: string
}): string {
  const rule = opts.secret === "code"
    ? "Please do not share this code with anyone."
    : "Please do not click or forward it."
  const resetLine = opts.resetUrl
    ? ` You can also <a href="${opts.resetUrl}" style="color:${EMAIL_THEME.brandMid};font-weight:600">reset your password</a> at any time.`
    : ""
  return `<div style="margin:20px 0 0;padding:14px 16px 14px 14px;background:${EMAIL_THEME.panelBg};border-left:3px solid ${EMAIL_THEME.brand};border-radius:0 8px 8px 0">`
    + `<p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2px;color:${EMAIL_THEME.brand}">DIDN'T REQUEST THIS ${opts.secret === "code" ? "CODE" : "LINK"}?</p>`
    + `<p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:13px;line-height:1.6;color:${EMAIL_THEME.body}">No action is needed. Your account remains secure. ${rule}</p>`
    + `<p style="margin:0;font-family:${EMAIL_FONT};font-size:13px;line-height:1.6;color:${EMAIL_THEME.body}">Need help? Email <a href="mailto:${SUPPORT_EMAIL}" style="color:${EMAIL_THEME.brandMid};font-weight:600">${SUPPORT_EMAIL}</a> or use our <a href="${FRONTEND_URL}/contact" style="color:${EMAIL_THEME.brandMid};font-weight:600">contact form</a>.${resetLine}</p>`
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
  const t = EMAIL_THEME
  const year = new Date().getFullYear()
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"/><title>All Property Link</title></head>
<body style="margin:0;padding:0;background-color:${t.pageBg};font-family:${EMAIL_FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
<tr><td style="background:${t.brand};border-radius:10px 10px 0 0;padding:26px 36px">
<p style="margin:0;font-family:${EMAIL_FONT};font-size:19px;font-weight:700;letter-spacing:3px;color:#ffffff">ALL PROPERTY LINK</p>
<p style="margin:6px 0 0;font-family:${EMAIL_FONT};font-size:11px;letter-spacing:1.5px;color:#C9D4CE">KENYA'S PROPERTY MARKETPLACE</p>
</td></tr>
<tr><td height="4" style="background:${t.gold};font-size:0;line-height:4px;height:4px;padding:0">&nbsp;</td></tr>
<tr><td style="background:${t.cardBg};border:1px solid ${t.cardBorder};border-top:none;border-radius:0 0 10px 10px;padding:36px 40px">
${content}
</td></tr>
<tr><td align="center" style="padding:24px 16px 0">
<p style="margin:0;font-family:${EMAIL_FONT};font-size:12px;font-weight:700;letter-spacing:1px;color:${t.muted}">ALL PROPERTY LINK</p>
<p style="margin:8px 0 0;font-family:${EMAIL_FONT};font-size:12px;line-height:1.6;color:${t.muted}">This is an automated message. Please do not reply.<br/>Need help? Email <a href="mailto:${SUPPORT_EMAIL}" style="color:${t.brandMid};font-weight:600">${SUPPORT_EMAIL}</a> or visit our <a href="${FRONTEND_URL}/contact" style="color:${t.brandMid};font-weight:600">contact page</a>.</p>
<p style="margin:8px 0 0;font-family:${EMAIL_FONT};font-size:12px;color:${t.muted}">&copy; ${year} All Property Link. All rights reserved.</p>
</td></tr>
</table>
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
