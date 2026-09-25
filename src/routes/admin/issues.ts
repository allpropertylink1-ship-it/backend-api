import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { Prisma } from "@prisma/client"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { userIssues, listingIssues, dismissalKey } from "../../lib/issues"

const router = Router()

const normName = (firstName: unknown, lastName: unknown): string =>
  `${String(firstName || "").trim()} ${String(lastName || "").trim()}`
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")

// The shared flag engine emits main-site paths. In the admin panel,
// listings are fixed from the list pages (detail lives in modals), so
// rewrite listing links to the admin list routes. User rows already
// point at /users/:id, which exists in both apps.
function adminLink(href: string): string {
  if (href.startsWith("/properties/")) return "/properties"
  if (href.startsWith("/services/")) return "/services"
  if (href.startsWith("/dashboard/agent/referrals/")) {
    const parts = href.split("/")
    return `/users/${parts[4] || ""}`
  }
  return href || "/users"
}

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
          select: { id: true, title: true, images: true, city: true, location: true, category: { select: { type: true, name: true } } },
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
        ).map((i) => ({ ...i, fixHref: adminLink(i.fixHref) }))
        if (lIssues.length) listingRows.push({ kind: "property", id: p.id, title: p.title, slug: p.slug, issues: lIssues })
      }
      for (const s of u.serviceListings) {
        const lIssues = listingIssues(
          { id: s.id, address: s.location, city: s.city, images: s.images, coverImage: null, latitude: null, longitude: null, companyName: u.companyName ?? null, categoryType: s.category?.type ?? null, categoryName: s.category?.name ?? null },
          `/services/${s.id}`,
        ).map((i) => ({ ...i, fixHref: adminLink(i.fixHref) }))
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
      ).map((i) => ({ ...i, fixHref: adminLink(i.fixHref) })),
    }))

    // Duplicate-name candidate groups (same normalized full name, 2+ live rows).
    // Pairs with a recorded NOT-duplicates verdict are hidden unless
    // ?showDismissed=1 (they return in `dismissed` for review/undo).
    // A group survives only while at least one pair is still undecided.
    let duplicateGroups: { key: string; members: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null }[] }[] = []
    let dismissedGroups: typeof duplicateGroups = []
    if (kind === "all" || kind === "duplicates") {
      const showDismissed = req.query.showDismissed === "1"
      const names = await prisma.user.findMany({
        where: { deletedAt: null },
        select: {
          id: true, firstName: true, lastName: true, email: true, phone: true,
          createdAt: true, _count: { select: { properties: true, serviceListings: true } },
        },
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
      const verdicts = await prisma.duplicateDismissal.findMany({ select: { userA: true, userB: true } })
      const dismissedPairs = new Set(verdicts.map((v) => `${v.userA}::${v.userB}`))
      const pairDismissed = (a: string, b: string): boolean => {
        const [x, y] = dismissalKey(a, b)
        return dismissedPairs.has(`${x}::${y}`)
      }
      for (const [key, arr] of [...byName.entries()].filter(([, a]) => a.length > 1).slice(0, 50)) {
        // A group stays open while ANY pair is still undecided; dismissed
        // pairs are listed on the row so reviewers see what was decided.
        let hasLivePair = false
        const dismissed: string[][] = []
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            if (pairDismissed(arr[i].id, arr[j].id)) dismissed.push([arr[i].id, arr[j].id])
            else hasLivePair = true
          }
        }
        const row = {
          key,
          members: arr.map((u) => ({
            id: u.id, firstName: u.firstName, lastName: u.lastName,
            email: u.email, phone: u.phone,
            createdAt: u.createdAt,
            listings: (u._count?.properties ?? 0) + (u._count?.serviceListings ?? 0),
          })),
          dismissedPairs: dismissed,
        }
        if (hasLivePair) duplicateGroups.push(row)
        else if (showDismissed) dismissedGroups.push(row)
      }
    }

    const [noContacts, pendingResets, unassigned, kycOpen, orphanCount] = await Promise.all([
      prisma.user.count({ where: { email: null, phone: null, deletedAt: null } }),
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
      dismissed: dismissedGroups,
      summary: {
        noContacts, pendingResets, unassigned, kycOpen,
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

// POST /api/admin/issues/duplicates/dismiss — record that two accounts are
// NOT duplicates. The pair leaves the queue (all its groups hide it once
// every pair is decided); the verdict is kept and audited. Reversible via
// DELETE below.
router.post("/duplicates/dismiss", requireAdmin, requirePermission("issues", "write"), async (req: Request, res: Response) => {
  try {
    const a = String(req.body.userId1 || req.body.a || "")
    const b = String(req.body.userId2 || req.body.b || "")
    if (!a || !b || a === b) {
      res.status(400).json({ error: "Two different account ids are required" })
      return
    }
    const [u1, u2] = await Promise.all([
      prisma.user.findFirst({ where: { id: a, deletedAt: null }, select: { id: true } }),
      prisma.user.findFirst({ where: { id: b, deletedAt: null }, select: { id: true } }),
    ])
    if (!u1 || !u2) {
      res.status(404).json({ error: "Both accounts must exist and be active" })
      return
    }
    const [userA, userB] = dismissalKey(a, b)
    await prisma.duplicateDismissal.upsert({
      where: { userA_userB: { userA, userB } },
      update: {},
      create: { userA, userB, dismissedBy: req.adminId || null },
    })
    await prisma.auditLog.create({
      data: {
        action: "ADMIN_DISMISS_DUPLICATE",
        entityType: "User",
        entityId: userA,
        oldData: Prisma.JsonNull,
        newData: { userA, userB, by: req.adminId } as any,
        userId: null,
      },
    })
    res.json({ success: true, userA, userB })
  } catch (error) {
    console.error("[ADMIN/ISSUES]", "Dismiss error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/admin/issues/duplicates/undismiss — undo a NOT-duplicates
// verdict so the pair returns to the queue. Audited. (POST, not DELETE,
// because the admin panel client sends no DELETE body.)
router.post("/duplicates/undismiss", requireAdmin, requirePermission("issues", "write"), async (req: Request, res: Response) => {
  try {
    const a = String(req.body.userId1 || req.body.a || "")
    const b = String(req.body.userId2 || req.body.b || "")
    if (!a || !b || a === b) {
      res.status(400).json({ error: "Two different account ids are required" })
      return
    }
    const [userA, userB] = dismissalKey(a, b)
    await prisma.duplicateDismissal.deleteMany({ where: { userA, userB } })
    await prisma.auditLog.create({
      data: {
        action: "ADMIN_UNDISMISS_DUPLICATE",
        entityType: "User",
        entityId: userA,
        oldData: Prisma.JsonNull,
        newData: { userA, userB, by: req.adminId } as any,
        userId: null,
      },
    })
    res.json({ success: true, userA, userB })
  } catch (error) {
    console.error("[ADMIN/ISSUES]", "Undismiss error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
