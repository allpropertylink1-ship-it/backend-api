import { Request, Response } from "express"
import crypto from "crypto"
import { OAuth2Client } from "google-auth-library"
import { prisma } from "../../lib/prisma"
import { signAccessToken, signRefreshToken } from "../../lib/jwt"
import { config } from "../../config"

export const OTP_LENGTH = 6
export const OTP_EXPIRY_MS = 10 * 60 * 1000
export const OTP_COOLDOWN_MS = 60 * 1000

export function generateOtp(): string {
  return String(crypto.randomInt(0, 999999)).padStart(6, "0")
}

export const FRONTEND_URL = config.frontendUrl

export function setTokenCookies(res: Response, accessToken: string, refreshToken: string, rememberMe = false): void {
  const isProduction = process.env.NODE_ENV === "production"
  const isLocalhost = !isProduction && (config.frontendUrl?.includes("localhost") || config.frontendUrl?.includes("127.0.0.1"))
  const cookieDomain = isProduction ? ".allpropertylink.co.ke" : undefined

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

export function clearTokenCookies(res: Response): void {
  const isProduction = process.env.NODE_ENV === "production"
  const isLocalhost = !isProduction && (config.frontendUrl?.includes("localhost") || config.frontendUrl?.includes("127.0.0.1"))
  const cookieDomain = isProduction ? ".allpropertylink.co.ke" : undefined

  const cookieOptions = {
    httpOnly: true,
    secure: !isLocalhost,
    sameSite: isLocalhost ? "lax" as const : "none" as const,
    path: "/",
    ...(cookieDomain && { domain: cookieDomain }),
  }

  res.clearCookie("access_token", cookieOptions)
  res.clearCookie("refresh_token", { ...cookieOptions, path: "/" })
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
<p style="margin:0">All Property Link &mdash; Kenya&rsquo;s Marketplace</p>
<p style="margin:8px 0 0">You received this email because you have an account with us.</p>
</td></tr></table>
</td></tr></table>
</body></html>`
}

let googleClient: OAuth2Client | null = null
export function getGoogleClient(): OAuth2Client | null {
  if (!config.google.clientId) return null
  if (!googleClient) googleClient = new OAuth2Client(config.google.clientId)
  return googleClient
}

export async function verifyMagicLink(token: string, res: Response, rememberMe = true): Promise<void> {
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

    setTokenCookies(res, accessToken, refreshToken, rm)
    res.json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, avatar: user.avatar },
    })
  } catch (error) {
    console.error("[AUTH]", "Verify magic link error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
}
