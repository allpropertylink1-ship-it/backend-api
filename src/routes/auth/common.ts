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

export const SUPPORT_EMAIL = "support@allpropertylink.com"

/**
 * Editorial email theme - single source of truth for all transactional mail.
 *
 * Direction: refined, calm, premium marketplace. Centered crest masthead,
 * hairline gold rules, generous whitespace, ticket-style code panel.
 *
 * Hard email-client constraints (Gmail / Outlook / Apple Mail):
 * table-based layout, fully inline styles, system type stacks only
 * (no webfont can be relied on), no background images, no gradients.
 * border-radius is progressive enhancement
 * (Outlook renders square corners - still looks intentional).
 *
 * Palette + type are the main site's tokens (app/globals.css):
 * primary #1E3A40, accent #E27A23, surface #FFFFFF, line #E5E7EB,
 * text #111827, muted #64748B; headings + body both Noto Sans, degrading
 * to the platform sans stack where Noto Sans is not installed.
 */
export const EMAIL_THEME = {
  pageBg: "#E8F0F1",
  cardBg: "#FFFFFF",
  cardBorder: "#E5E7EB",
  brand: "#1E3A40",
  brandDeep: "#162C31",
  brandMid: "#1E3A40",
  gold: "#E27A23",
  goldDeep: "#B85E12",
  goldPale: "#FCEBD3",
  ink: "#111827",
  body: "#111827",
  muted: "#475569",
  faint: "#64748B",
  panelBg: "#E8F0F1",
  panelBorder: "#D6E2E4",
} as const

const EMAIL_FONT = `'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif`
// Deliberate exception to the single-family rule: the OTP is transcribed by
// humans, so it needs fixed advance widths to keep 6 characters scannable and
// to stop I/l/1 and O/0 ambiguity. This is the only non-sans stack in email.
const EMAIL_MONO = `Consolas,Menlo,'Courier New',monospace`

/** Small-caps section label above the title. */
export function emailEyebrow(text: string): string {
  return `<p style="margin:0 0 10px;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2.5px;color:${EMAIL_THEME.goldDeep}">${text}</p>`
}

/** Email content title. Use once per email (the shell carries the brand). */
export function emailTitle(text: string): string {
  return `<h2 style="margin:0 0 12px;font-family:${EMAIL_FONT};font-size:24px;font-weight:700;line-height:1.3;letter-spacing:-0.4px;color:${EMAIL_THEME.ink}">${text}</h2>`
}

/** Lead paragraph under the title. */
export function emailLead(text: string): string {
  return `<p style="margin:0 0 22px;font-family:${EMAIL_FONT};font-size:14.5px;line-height:1.65;color:${EMAIL_THEME.body}">${text}</p>`
}

/** Small muted caption, e.g. code expiry. */
export function emailCaption(text: string): string {
  return `<p style="margin:12px 0 0;font-family:${EMAIL_FONT};font-size:13px;color:${EMAIL_THEME.muted}">${text}</p>`
}

/**
 * Ticket-style OTP panel (table-based for Outlook): small-caps label,
 * oversized tabular digits, dashed hairline divider, expiry line.
 * Digits are sized/tracked to fit a 320px phone without overflow.
 */
export function emailCodePanel(code: string, expiryLabel: string): string {
  const t = EMAIL_THEME
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 4px">`
    + `<tr><td align="center" style="background:${t.panelBg};border:1px solid ${t.panelBorder};border-top:3px solid ${t.brand};border-radius:0 0 10px 10px;padding:22px 20px 20px">`
    + `<p style="margin:0 0 12px;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2.5px;color:${t.muted}">VERIFICATION CODE</p>`
    + `<p style="margin:0;font-family:${EMAIL_MONO};font-size:32px;font-weight:700;letter-spacing:8px;text-indent:8px;color:${t.brand}">${code}</p>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 12px"><tr><td style="border-top:1px dashed ${t.cardBorder};font-size:0;line-height:1px">&nbsp;</td></tr></table>`
    + `<p style="margin:0;font-family:${EMAIL_FONT};font-size:12.5px;color:${t.muted}">${expiryLabel}</p>`
    + `</td></tr></table>`
}

/**
 * Primary CTA (bulletproof table button): solid primary teal, white label,
 * 10px radius - matches the site's primary Button exactly.
 */
export function emailButton(url: string, label: string): string {
  const t = EMAIL_THEME
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 10px">`
    + `<tr><td align="center" style="background:${t.brand};border-radius:10px;padding:14px 32px">`
    + `<a href="${url}" style="font-family:${EMAIL_FONT};color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;letter-spacing:0.2px;display:inline-block">${label}</a>`
    + `</td></tr></table>`
}

/**
 * Gold-accent notice panel (table-based for Outlook) for non-secret
 * callouts, e.g. "email changed - didn't authorize this?".
 */
export function emailAlertPanel(heading: string, bodyHtml: string): string {
  const t = EMAIL_THEME
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0">`
    + `<tr><td style="background:${t.panelBg};border:1px solid ${t.panelBorder};border-left:3px solid ${t.gold};border-radius:0 10px 10px 0;padding:16px 18px">`
    + `<p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2px;color:${t.goldDeep}">${heading}</p>`
    + `<p style="margin:0;font-family:${EMAIL_FONT};font-size:13px;line-height:1.65;color:${t.body}">${bodyHtml}</p>`
    + `</td></tr></table>`
}

/**
 * Security footer for any email that delivers a secret (OTP code, magic
 * link, password-reset link). Minimal: reassure, state the one rule,
 * and point to support - no storytelling.
 */
export function unsolicitedSecretNoticeHtml(opts: {
  /** What the secret is: an OTP "code" or a clickable "link". */
  secret: "code" | "link"
  /** Where the recipient can reset their password (omit when none fits). */
  resetUrl?: string
}): string {
  const t = EMAIL_THEME
  const rule = opts.secret === "code"
    ? "Please do not share this code with anyone."
    : "Please do not click or forward it."
  const resetLine = opts.resetUrl
    ? ` You can also <a href="${opts.resetUrl}" style="color:${t.brandMid};font-weight:600">reset your password</a> at any time.`
    : ""
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0">`
    + `<tr><td style="background:${t.panelBg};border:1px solid ${t.panelBorder};border-left:3px solid ${t.brand};border-radius:0 10px 10px 0;padding:16px 18px">`
    + `<p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2px;color:${t.brand}">DIDN'T REQUEST THIS ${opts.secret === "code" ? "CODE" : "LINK"}?</p>`
    + `<p style="margin:0 0 6px;font-family:${EMAIL_FONT};font-size:13px;line-height:1.65;color:${t.body}">No action is needed. Your account remains secure. ${rule}</p>`
    + `<p style="margin:0;font-family:${EMAIL_FONT};font-size:13px;line-height:1.65;color:${t.body}">Need help? Email <a href="mailto:${SUPPORT_EMAIL}" style="color:${t.brandMid};font-weight:600">${SUPPORT_EMAIL}</a> or use our <a href="${FRONTEND_URL}/contact" style="color:${t.brandMid};font-weight:600">contact form</a>.${resetLine}</p>`
    + `</td></tr></table>`
}

/**
 * Short "didn't ask for this" suffix for SMS codes. Kept to one line so the
 * message stays a single segment — the full follow-up path lives in email.
 */
export function unsolicitedCodeSmsSuffix(): string {
  return "Didn't request it? Don't share this code."
}

/**
 * Website origin host where the OTP form lives (canonical host - apex
 * 308s to www). MUST equal the page origin or WebOTP domain binding
 * will not fire. Only change alongside the canonical host.
 */
export const SMS_OTP_HOST = "www.allpropertylink.com"

/**
 * Cross-platform OTP SMS: contiguous digits for iOS Messages / Gboard
 * heuristics + origin-bound `@host #code` last line for the WebOTP API
 * (Chrome/Edge/Opera one-tap autofill) and Safari domain-bound codes.
 * Deliberately no `<#>` prefix - without a native app hash it buys
 * nothing and the 140-char WebOTP budget needs the room.
 * Single GSM-7 segment - do not lengthen without rechecking (see tests).
 */
export function otpSmsMessage(code: string, kind: "verification" | "login" = "verification"): string {
  const label = kind === "login" ? "login code" : "verification code"
  return `All Property Link ${label}: ${code}. Expires in ${OTP_EXPIRY_MINUTES} min. ${unsolicitedCodeSmsSuffix()}` + "\n@" + SMS_OTP_HOST + " #" + code
}

export function generateOtp(): string {
  return String(crypto.randomInt(0, 999999)).padStart(6, "0")
}

export const FRONTEND_URL = config.frontendUrl

export function resolveCookieDomain(req?: Request): string | undefined {
  const isProduction = process.env.NODE_ENV === "production"
  if (!isProduction) return undefined
  // In production, only set Domain=.allpropertylink.com when the request
  // originates from that eTLD. A Vercel preview (vercel.app) response with
  // Domain=.allpropertylink.com is rejected by browsers as third-party, so
  // no cookie is stored and the next PATCH /api/user/profile arrives without
  // access_token -> 401 "Authentication required". For non-matching origins we
  // return undefined (host-only) so the proxied Set-Cookie is accepted via the
  // frontend's own host (vercel.app or custom preview).
  if (!req) return ".allpropertylink.com"
  // Only origin/referer tell us the frontend's eTLD. The `host` header is
  // unreliable when the request is proxied (it becomes the backend's host,
  // e.g. api.allpropertylink.co.ke), which always matched and caused
  // Domain=.allpropertylink.com cookies to be set on vercel.app frontends
  // where browsers reject them as third-party — sessions died on arrival.
  const origin = (req.headers.origin as string | undefined) || (req.headers.referer as string | undefined) || ""
  if (!origin) return undefined // Can't determine frontend domain → host-only
  const probe = origin.toLowerCase()
  if (probe.includes("allpropertylink.com")) return ".allpropertylink.com"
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
    const domained = { httpOnly: true, secure: true, sameSite: "none" as const, path: "/", domain: ".allpropertylink.com" } as const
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
        const linkedUser = await tx.user.findFirst({ where: { aplAgentId: agent.id, isAgent: true, referredByAgentCode: null } })
        if (linkedUser && linkedUser.email) user = { id: linkedUser.id, email: linkedUser.email, role: "AGENT" }
      } else {
        const dbUser = await tx.user.findUnique({ where: { id: payload.userId } })
        if (!dbUser || dbUser.deletedAt) return null
        // Phone-only accounts have email == null — they must still refresh.
        // Fall back to the phone number as the JWT email claim (same as login).
        // Soft-deleted accounts keep a refresh window so they can reactivate.
        const jwtEmail = dbUser.email || dbUser.phone
        if (!jwtEmail) return null
        if (dbUser.accountStatus !== "ACTIVE" && dbUser.accountStatus !== "DELETED" && dbUser.role !== "ADMIN") return null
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

export function baseEmailHtml(content: string, preheader = "") {
  const t = EMAIL_THEME
  const year = new Date().getFullYear()
  const preheaderRow = preheader
    ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden">${preheader}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>`
    : ""
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"/><title>All Property Link</title></head>
<body style="margin:0;padding:0;background-color:${t.pageBg};font-family:${EMAIL_FONT}">
${preheaderRow}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:${t.gold};font-size:0;line-height:4px;height:4px;padding:0">&nbsp;</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:36px 16px 44px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
<tr><td align="center" style="background:${t.cardBg};border:1px solid ${t.cardBorder};border-bottom:none;border-radius:10px 10px 0 0;padding:36px 40px 0">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto"><tr><td align="center" style="padding:0"><img src="https://www.allpropertylink.com/logos/logo-lockup-email.png" width="351" height="40" alt="All Property Link" style="display:block;border:0;outline:none;width:351px;max-width:100%;height:auto;font-family:${EMAIL_FONT};font-size:15px;font-weight:700;letter-spacing:2px;color:${t.brand}" /></td></tr></table>
<p style="margin:14px 0 0;font-family:${EMAIL_FONT};font-size:10.5px;font-weight:600;letter-spacing:2px;color:${t.faint}">PROPERTIES &middot; LAND &middot; STAYS &middot; FUNDIS</p>
</td></tr>
<tr><td style="background:${t.cardBg};border-left:1px solid ${t.cardBorder};border-right:1px solid ${t.cardBorder};padding:22px 40px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="border-top:1px solid ${t.panelBorder};font-size:0;line-height:1px">&nbsp;</td>
<td width="28" align="center" style="font-size:9px;color:${t.gold}">&diams;</td>
<td style="border-top:1px solid ${t.panelBorder};font-size:0;line-height:1px">&nbsp;</td>
</tr></table>
</td></tr>
<tr><td style="background:${t.cardBg};border:1px solid ${t.cardBorder};border-top:none;border-radius:0 0 10px 10px;padding:26px 40px 40px">
${content}
</td></tr>
<tr><td align="center" style="padding:26px 24px 0">
<p style="margin:0;font-family:${EMAIL_FONT};font-size:11px;font-weight:700;letter-spacing:2px;color:${t.muted}">ALL PROPERTY LINK</p>
<p style="margin:10px 0 0;font-family:${EMAIL_FONT};font-size:12.5px;color:${t.muted}"><a href="${FRONTEND_URL}/contact" style="color:${t.brandMid};font-weight:600;text-decoration:none">Contact us</a><span style="color:${t.faint}"> &nbsp;&middot;&nbsp; </span><a href="${FRONTEND_URL}/auth/login" style="color:${t.brandMid};font-weight:600;text-decoration:none">Sign in</a><span style="color:${t.faint}"> &nbsp;&middot;&nbsp; </span><a href="mailto:${SUPPORT_EMAIL}" style="color:${t.brandMid};font-weight:600;text-decoration:none">${SUPPORT_EMAIL}</a></p>
<p style="margin:10px 0 0;font-family:${EMAIL_FONT};font-size:12px;line-height:1.6;color:${t.faint}">This is an automated message. Please do not reply.</p>
<p style="margin:6px 0 0;font-family:${EMAIL_FONT};font-size:12px;color:${t.faint}">&copy; ${year} All Property Link. All rights reserved.</p>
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
