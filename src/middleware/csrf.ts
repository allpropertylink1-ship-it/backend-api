import { Request, Response, NextFunction } from "express"
import crypto from "crypto"
import { prisma } from "../lib/prisma"
import { config } from "../config"

const CSRF_COOKIE = "csrf-token"
const CSRF_HEADER = "x-csrf-token"
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"]

export async function generateCsrfToken(userId?: string, adminId?: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("hex")
  await prisma.csrfToken.create({
    data: {
      token,
      userId: userId || null,
      adminId: adminId || null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  })
  // Best-effort prune expired tokens (avoid unbounded growth) — don't block issuance
  prisma.csrfToken.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {})
  return token
}

export async function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.includes(req.method)) return next()
  if (req.path.startsWith("/api/auth")) return next()
  if (req.path === "/api/contact") return next()
  if (req.path.startsWith("/api/upload/public")) return next()
  if (req.path.startsWith("/api/apl-agents")) return next()
  if (req.path.startsWith("/api/admin/cleanup")) return next()
  if (req.path.startsWith("/api/admin/data-migrate")) return next()
  if (req.path.startsWith("/api/admin/migrate-images")) return next()
  if (req.path.startsWith("/api/admin/sync-old-site")) return next()

  // Non-browser clients (server-to-server, curl) do not send an Origin header.
  const origin = req.headers.origin as string | undefined
  if (!origin) return next()

  // Allow the registered frontends (Vercel + custom domains) without a token.
  let allowedOrigins: string[]
  try {
    allowedOrigins = config.cors.origins.map((o) => new URL(o).origin)
  } catch {
    res.status(500).json({ error: "Server misconfiguration: invalid CORS_ORIGINS" })
    return
  }
  if (allowedOrigins.includes(origin)) return next()

  // Accept same-site variants (e.g. www vs apex) of an allowed origin.
  let originHostname: string
  try {
    originHostname = new URL(origin).hostname
  } catch {
    res.status(403).json({ error: "Invalid Origin header" })
    return
  }
  let sameSite = false
  try {
    sameSite = allowedOrigins.some((o) => {
      const h = new URL(o).hostname
      return originHostname === h || originHostname.endsWith("." + h)
    })
  } catch {
    sameSite = false
  }
  if (sameSite) return next()

  const cookieToken = req.cookies?.[CSRF_COOKIE]
  const headerToken = req.headers[CSRF_HEADER] as string

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    res.status(403).json({ error: "Invalid CSRF token" })
    return
  }

  const stored = await prisma.csrfToken.findUnique({ where: { token: cookieToken } })
  if (!stored || stored.expiresAt < new Date()) {
    res.status(403).json({ error: "CSRF token expired or invalid" })
    return
  }

  // Don't delete the token - make it reusable
  next()
}

export async function rotateCsrfCookie(userId?: string, adminId?: string): Promise<string> {
  const token = await generateCsrfToken(userId, adminId)
  return token
}