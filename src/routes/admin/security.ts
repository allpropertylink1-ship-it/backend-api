import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

// Read-only security/compliance aggregates. No schema changes — all reads
// against existing tables only (User, OtpToken, Session, Admin).
router.get("/overview", requireAdmin, requirePermission("audit", "read"), async (_req: Request, res: Response) => {
  try {
    const now = new Date()
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000)

    const [
      lockedAccounts,
      failedLoginSurge,
      recentOtpTokens,
      mustChangePasswordCount,
      mustChangePasswordSample,
      sessionsActive,
      recentSessions,
      adminsWithout2FA,
      adminsWithout2FASample,
    ] = await Promise.all([
      prisma.user.findMany({
        where: { lockedUntil: { gt: now } },
        orderBy: { lockedUntil: "desc" },
        take: 20,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          lockedUntil: true,
          failedLoginAttempts: true,
          lastFailedLogin: true,
        },
      }),
      prisma.user.findMany({
        where: { failedLoginAttempts: { gte: 3 } },
        orderBy: { failedLoginAttempts: "desc" },
        take: 20,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          failedLoginAttempts: true,
          lastFailedLogin: true,
        },
      }),
      prisma.otpToken.findMany({
        where: { createdAt: { gte: last24h } },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { identifier: true, attempts: true, createdAt: true },
      }),
      prisma.user.count({ where: { mustChangePassword: true, deletedAt: null } }),
      prisma.user.findMany({
        where: { mustChangePassword: true, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, firstName: true, lastName: true, email: true },
      }),
      prisma.session.count({ where: { expires: { gt: now } } }),
      prisma.session.findMany({
        where: { expires: { gt: now } },
        orderBy: { lastUsed: "desc" },
        take: 5,
        include: { user: { select: { firstName: true, lastName: true, email: true } } },
      }),
      // Admin model has no 2FA columns, so every admin counts as without 2FA.
      prisma.admin.count(),
      prisma.admin.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, email: true, fullName: true, role: true },
      }),
    ])

    // Aggregate recent OTP tokens by identifier in code; surface only
    // identifiers with meaningful abuse signal (attempts >= 3).
    const byIdentifier = new Map<
      string,
      { identifier: string; tokenCount: number; totalAttempts: number; maxAttempts: number; lastSeen: Date }
    >()
    for (const token of recentOtpTokens) {
      const entry = byIdentifier.get(token.identifier) ?? {
        identifier: token.identifier,
        tokenCount: 0,
        totalAttempts: 0,
        maxAttempts: 0,
        lastSeen: token.createdAt,
      }
      entry.tokenCount += 1
      entry.totalAttempts += token.attempts
      entry.maxAttempts = Math.max(entry.maxAttempts, token.attempts)
      if (token.createdAt > entry.lastSeen) entry.lastSeen = token.createdAt
      byIdentifier.set(token.identifier, entry)
    }
    const otpAbuse = [...byIdentifier.values()]
      .filter((entry) => entry.totalAttempts >= 3 || entry.maxAttempts >= 3 || entry.tokenCount >= 3)
      .sort((a, b) => b.totalAttempts - a.totalAttempts)
      .map((entry) => ({
        identifier: entry.identifier,
        tokenCount: entry.tokenCount,
        totalAttempts: entry.totalAttempts,
        maxAttempts: entry.maxAttempts,
        lastSeen: entry.lastSeen.toISOString(),
      }))

    res.json({
      lockedAccounts,
      failedLoginSurge,
      otpAbuse,
      mustChangePassword: { count: mustChangePasswordCount, sample: mustChangePasswordSample },
      sessions: { activeCount: sessionsActive, recent: recentSessions },
      adminsWithout2FA: { count: adminsWithout2FA, sample: adminsWithout2FASample },
    })
  } catch (error) {
    console.error("[ADMIN/SECURITY]", "Security overview error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
