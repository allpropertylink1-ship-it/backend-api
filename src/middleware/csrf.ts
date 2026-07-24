import { Request, Response, NextFunction } from "express"
import crypto from "crypto"
import { PrismaClient } from "@prisma/client"

const prisma = new PrismaClient()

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
  return token
}

export async function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.includes(req.method)) return next()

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

  await prisma.csrfToken.delete({ where: { id: stored.id } })

  next()
}

export async function rotateCsrfCookie(userId?: string, adminId?: string): Promise<string> {
  const token = await generateCsrfToken(userId, adminId)
  return token
}