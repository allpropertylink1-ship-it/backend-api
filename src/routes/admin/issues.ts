import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { userIssues, listingIssues } from "../../lib/issues"

const router = Router()

const normName = (firstName: unknown, lastName: unknown): string =>
  `${String(firstName || "").trim()} ${String(lastName || "").trim()}`
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")

// GET /api/admin/issues — global issues queue (admin Needs-attention view).
// Sections: users with account/listing flags (filterable by rep incl.
// "unassigned", issue code, search), ownerless properties (agentId null),
// duplicate-name candidate groups. Only rows WITH issues are returned.
router.get("/", requireAdmin, requirePermission("issues", "read"), async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 20))
    const repFilter = (req.query.rep as string) || "all"
    const codeFilter = (req.query.code as string) || ""
    const search = ((req.query.search as string) || "").trim()
    const kind = (req.query.kind as string) || "all"

    const userWhere: Record<string, unknown> = { deletedAt: null }
    if (repFilter === "unassigned") userWhere.aplAgentId = null
    else if (repFilter !== "all") userWhere.aplAgentId = repFilter
    if (search) {
      userWhere.OR = [
        { firstName: { contains: search, mode: "insensitive" } },
        { lastName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ]
    }

    // Flag scan is in TS (issue codes aren't SQL) — bounded scan cap.
    const SCAN_CAP = 2000
    const scanned = await prisma.user.findMany({
      where: userWhere as any,
      orderBy: { createdAt: "desc" },
      take: SCAN_CAP,
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        mustChangePassword: true, kycStatus: true, accountStatus: true,
        role: true, companyName: true, category: true,
        aplAgentId: true, createdAt: true,
        aplAgent: { select: { id: true, fullName: true, agentCode: true } },
        properties: {
          where: { deletedAt: null },
          select: {
            id: true, title: true, slug: true, images: true, coverImage: true,
            address: true, city: true, latitude: true, longitude: true,
          },
        },
        serviceListings: {
          select: { id: true, title: true, images: true, city: true, location: true },
        },
      },
    })

    const userRows = []
    for (const u of scanned) {
      const uIssues = userIssues(
        {
          id: u.id, email: u.email, phone: u.phone,
          mustChangePassword: (u as { mustChangePassword?: boolean }).mustChangePassword ?? null,
          kycStatus: u.kycStatus as string, accountStatus: u.accountStatus as string,
          role: (u as { role?: string }).role ?? null,
          companyName: (u as { companyName?: string | null }).companyName ?? null,
          category: (u as { category?: string | null }).category ?? null,
        },
        `/users/${u.id}`,
      )
      const listingRows = []
      for (const p of u.properties) {
        const lIssues = listingIssues(
          { id: p.id, address: p.address, city: p.city, images: p.images, coverImage: p.coverImage, latitude: p.latitude, longitude: p.longitude },
          `/properties/${p.slug}`,
        )
        if (lIssues.length) listingRows.push({ kind: "property", id: p.id, title: p.title, slug: p.slug, issues: lIssues })
      }
      for (const s of u.serviceListings) {
        const lIssues = listingIssues(
          { id: s.id, address: s.location, city: s.city, images: s.images, coverImage: null, latitude: null, longitude: null },
          `/services/${s.id}`,
        )
        if (lIssues.length) listingRows.push({ kind: "service", id: s.id, title: s.title, slug: null, issues: lIssues })
      }
      if (uIssues.length === 0 && listingRows.length === 0) continue
      if (codeFilter && ![...uIssues, ...listingRows.flatMap((l) => l.issues)].some((i) => i.code === codeFilter)) continue
      userRows.push({
        id: u.id, firstName: u.firstName, lastName: u.lastName,
        email: u.email, phone: u.phone, createdAt: u.createdAt,
        rep: u.aplAgent ? { id: u.aplAgent.id, fullName: u.aplAgent.fullName, agentCode: u.aplAgent.agentCode } : null,
        issues: uIssues, listings: listingRows,
      })
    }

    const totalUsers = userRows.length
    const pagedUsers = kind === "all" || kind === "users"
      ? userRows.slice((page - 1) * pageSize, page * pageSize)
      : []

    // Ownerless properties (agentId null) — the orphan pile.
    const orphans = kind === "all" || kind === "orphans"
      ? await prisma.property.findMany({
        where: { agentId: null, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true, title: true, slug: true, images: true, coverImage: true,
          address: true, city: true, latitude: true, longitude: true, createdAt: true,
        },
      })
      : []
    const orphanRows = orphans.map((p) => ({
      id: p.id, title: p.title, slug: p.slug,
      issues: listingIssues(
        { id: p.id, address: p.address, city: p.city, images: p.images, coverImage: p.coverImage, latitude: p.latitude, longitude: p.longitude },
        `/properties/${p.slug}`,
      ),
    }))

    // Duplicate-name candidate groups (same normalized full name, 2+ live rows).
    let duplicateGroups: { key: string; members: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null }[] }[] = []
    if (kind === "all" || kind === "duplicates") {
      const names = await prisma.user.findMany({
        where: { deletedAt: null },
        select: { id: true, firstName: true, lastName: true, email: true, phone: true },
        take: 5000,
      })
      const byName = new Map<string, typeof names>()
      for (const u of names) {
        const key = normName(u.firstName, u.lastName)
        if (!key) continue
        const arr = byName.get(key) || []
        arr.push(u)
        byName.set(key, arr)
      }
      duplicateGroups = [...byName.entries()]
        .filter(([, arr]) => arr.length > 1)
        .slice(0, 50)
        .map(([key, arr]) => ({
          key,
          members: arr.map((u) => ({ id: u.id, firstName: u.firstName, lastName: u.lastName, email: u.email, phone: u.phone })),
        }))
    }

    const [blankEmails, pendingResets, unassigned, kycOpen, orphanCount] = await Promise.all([
      prisma.user.count({ where: { email: null, deletedAt: null } }),
      prisma.user.count({ where: { mustChangePassword: true, deletedAt: null } }),
      prisma.user.count({ where: { aplAgentId: null, deletedAt: null } }),
      prisma.user.count({ where: { kycStatus: { in: ["NONE", "PENDING"] }, deletedAt: null } }),
      prisma.property.count({ where: { agentId: null, deletedAt: null } }),
    ])

    res.json({
      users: pagedUsers,
      totalUsers,
      page,
      totalPages: Math.max(1, Math.ceil(totalUsers / pageSize)),
      orphans: orphanRows,
      duplicates: duplicateGroups,
      summary: {
        blankEmails, pendingResets, unassigned, kycOpen,
        orphanListings: orphanCount, duplicateGroups: duplicateGroups.length,
      },
    })
  } catch (error) {
    console.error("[ADMIN/ISSUES]", "Issues queue error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/admin/issues/duplicates/merge — merge loser into winner:
// properties, services, and KYC move over; blank winner contacts are
// backfilled from the loser; the loser is soft-deleted. Audited.
router.post("/duplicates/merge", requireAdmin, requirePermission("issues", "write"), async (req: Request, res: Response) => {
  try {
    const winnerId = String(req.body.winnerId || "")
    const loserId = String(req.body.loserId || "")
    if (!winnerId || !loserId || winnerId === loserId) {
      res.status(400).json({ error: "winnerId and loserId (different) are required" })
      return
    }
    const [winner, loser] = await Promise.all([
      prisma.user.findFirst({ where: { id: winnerId, deletedAt: null } }),
      prisma.user.findFirst({ where: { id: loserId, deletedAt: null } }),
    ])
    if (!winner || !loser) {
      res.status(404).json({ error: "Both accounts must exist and be active" })
      return
    }

    // Free the loser's unique email first so the winner can inherit it.
    const inheritEmail = !winner.email && loser.email
      ? (await prisma.user.findFirst({ where: { email: loser.email, deletedAt: null, id: { not: winnerId } } }) ? null : loser.email)
      : null
    const inheritPhone = !winner.phone && loser.phone ? loser.phone : null

    await prisma.property.updateMany({ where: { agentId: loserId }, data: { agentId: winnerId } })
    await prisma.serviceListing.updateMany({ where: { userId: loserId }, data: { userId: winnerId } })
    await prisma.kycDocument.updateMany({ where: { userId: loserId }, data: { userId: winnerId } })

    await prisma.user.update({
      where: { id: loserId },
      data: { email: null, deletedAt: new Date() },
    })
    if (inheritEmail || inheritPhone) {
      await prisma.user.update({
        where: { id: winnerId },
        data: { ...(inheritEmail ? { email: inheritEmail } : {}), ...(inheritPhone ? { phone: inheritPhone } : {}) },
      })
    }

    await prisma.auditLog.create({
      data: {
        action: "ADMIN_MERGE_USERS",
        entityType: "User",
        entityId: winnerId,
        oldData: { loserId, loserEmail: loser.email, loserPhone: loser.phone } as any,
        newData: { inheritedEmail: inheritEmail, inheritedPhone: inheritPhone, by: req.adminId } as any,
        userId: null,
      },
    })

    res.json({ success: true, winnerId, loserId, inheritedEmail: inheritEmail, inheritedPhone: inheritPhone })
  } catch (error) {
    console.error("[ADMIN/ISSUES]", "Merge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
