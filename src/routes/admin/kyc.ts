import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { createNotification } from "../../services/notification"
import { sendEmail, sendMemberVerdictEmail } from "../../services/email"
import { invalidateCache } from "../../lib/cache-invalidate"
import { auditLogStore } from "../../lib/audit"
import { shouldDeliverPaid } from "../../lib/user-notification-prefs"
import { config } from "../../config"

const router = Router()

/** Best-effort verdict email to the member (gated: admin matrix ∧ user prefs). */
async function emailVerdict(
  owner: { id: string; email?: string | null; primaryUserType?: string | null; userTypes?: string[] | null } | null | undefined,
  verified: boolean,
  reason: string | null,
): Promise<void> {
  if (!owner?.email) return
  try {
    if (!(await shouldDeliverPaid({ userId: owner.id, user: owner, group: "KYC_VERDICT", channel: "email" }))) return
    await sendMemberVerdictEmail({
      to: owner.email,
      headline: verified ? "Your ID verification was approved" : "Your ID verification was not approved",
      body: verified
        ? "Your identity documents have been verified. Please complete your business profile."
        : reason
          ? `Your KYC submission was rejected: ${reason}`
          : "Your KYC submission was rejected. Please resubmit with valid documents.",
      link: `${config.frontendUrl}${verified ? "/dashboard" : "/dashboard/kyc"}`,
      ctaLabel: verified ? "Open dashboard" : "Review and resubmit",
    })
  } catch (e) {
    console.error("[ADMIN/KYC]", "Verdict email error:", e instanceof Error ? e.message : e)
  }
}

type RepSnapshot = { repId: string | null; repName: string | null; repCode: string | null; repEmail: string | null }

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function emptyRep(): RepSnapshot {
  return { repId: null, repName: null, repCode: null, repEmail: null }
}

// Resolve the referring rep from the document owner's current aplAgent
// relation + referredByAgentCode. Never throws; returns empty snapshot on failure.
async function resolveRepSnapshot(userId: string): Promise<RepSnapshot> {
  try {
    const owner = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        aplAgentId: true,
        referredByAgentCode: true,
        aplAgent: { select: { id: true, fullName: true, agentCode: true, email: true } },
      },
    })
    if (!owner) return emptyRep()
    if (owner.aplAgent) {
      return {
        repId: owner.aplAgent.id,
        repName: owner.aplAgent.fullName,
        repCode: owner.referredByAgentCode || owner.aplAgent.agentCode,
        repEmail: owner.aplAgent.email,
      }
    }
    if (owner.referredByAgentCode) {
      const byCode = await prisma.aplAgent.findUnique({
        where: { agentCode: owner.referredByAgentCode },
        select: { id: true, fullName: true, agentCode: true, email: true },
      })
      if (byCode) {
        return { repId: byCode.id, repName: byCode.fullName, repCode: byCode.agentCode, repEmail: byCode.email }
      }
      return { ...emptyRep(), repCode: owner.referredByAgentCode }
    }
    return emptyRep()
  } catch {
    return emptyRep()
  }
}

// Best-effort rep notification for a KYC decision: in-app notification to the
// rep's linked User row (via aplAgentId) + direct email. Never throws.
async function notifyRepOfKycDecision(params: {
  rep: RepSnapshot
  userDisplayName: string
  userEmail: string
  decision: "VERIFIED" | "REJECTED"
  rejectionReason?: string | null
}): Promise<void> {
  try {
    const { rep, userDisplayName, userEmail, decision, rejectionReason } = params
    if (!rep.repId && !rep.repEmail) return
    const verified = decision === "VERIFIED"
    if (rep.repEmail) {
      const subject = verified ? "Your referral's KYC was verified" : "Your referral's KYC was rejected"
      const detail = verified
        ? `${escHtml(userDisplayName)} (${escHtml(userEmail)}) has been verified.`
        : rejectionReason
          ? `${escHtml(userDisplayName)} (${escHtml(userEmail)}) was rejected: ${escHtml(rejectionReason)}`
          : `${escHtml(userDisplayName)} (${escHtml(userEmail)}) was rejected and needs to resubmit.`
      await sendEmail(
        rep.repEmail,
        subject,
        `<div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">` +
          `<h2>${verified ? "Referral KYC verified" : "Referral KYC rejected"}</h2>` +
          `<p>${detail}</p>` +
          `<p style="font-size:13px;color:#666">No action needed — this is informational.</p>` +
          `</div>`,
      )
    }
    if (rep.repId) {
      const linked = await prisma.user.findFirst({ where: { aplAgentId: rep.repId }, select: { id: true } })
      if (!linked) return
      await createNotification({
        userId: linked.id,
        type: "SYSTEM",
        title: verified ? `Referral KYC verified: ${userDisplayName}` : `Referral KYC rejected: ${userDisplayName}`,
        message: verified
          ? `Your referral ${userDisplayName} (${userEmail}) has been verified.`
          : rejectionReason
            ? `Your referral ${userDisplayName} (${userEmail}) was rejected: ${rejectionReason}`
            : `Your referral ${userDisplayName} (${userEmail}) was rejected and needs to resubmit.`,
      })
    }
  } catch (err) {
    console.error("[ADMIN/KYC]", "Rep notify failed (decision persisted):", err instanceof Error ? err.message : err)
  }
}

router.get("/", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || "all"
    const search = ((req.query.search as string) || "").trim()
    const rep = ((req.query.rep as string) || "").trim()
    const userType = ((req.query.userType as string) || "").trim().toUpperCase()
    const VALID_USER_TYPES = ["PROPERTY_OWNER", "AGENT", "FUNDI", "SERVICE_PROVIDER", "CUSTOMER"]
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
    const and: Record<string, unknown>[] = []
    if (status && status !== "all") and.push({ status: status.toUpperCase() })
    if (userType && VALID_USER_TYPES.includes(userType)) and.push({ user: { userTypes: { has: userType } } })
    if (search) {
      and.push({
        OR: [
          { user: { firstName: { contains: search, mode: "insensitive" } } },
          { user: { lastName: { contains: search, mode: "insensitive" } } },
          { user: { email: { contains: search, mode: "insensitive" } } },
          { user: { referredByAgentCode: { contains: search, mode: "insensitive" } } },
          { user: { aplAgent: { fullName: { contains: search, mode: "insensitive" } } } },
          { user: { aplAgent: { agentCode: { contains: search, mode: "insensitive" } } } },
        ],
      })
    }
    if (rep) {
      const byCode = await prisma.aplAgent.findUnique({ where: { agentCode: rep }, select: { id: true } })
      if (byCode) {
        and.push({ OR: [{ user: { aplAgentId: byCode.id } }, { user: { referredByAgentCode: rep } }] })
      } else {
        and.push({ OR: [{ user: { aplAgentId: rep } }, { user: { referredByAgentCode: rep } }, { user: { aplAgent: { id: rep } } }] })
      }
    }
    const where: Record<string, unknown> = and.length ? { AND: and } : {}

    const [documents, total] = await Promise.all([
      prisma.kycDocument.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, documentType: true, documentNumber: true, status: true, frontImage: true, backImage: true, businessPermit: true, bioData: true, rejectionReason: true, adminNotes: true, verifiedAt: true, createdAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true, emailVerified: true, phoneVerified: true, avatar: true, role: true, userTypes: true, primaryUserType: true, phone: true, companyName: true, category: true, accountStatus: true, createdAt: true, aplAgentId: true, referredByAgentCode: true, aplAgent: { select: { id: true, fullName: true, agentCode: true, email: true, phone: true } } } } },
      }),
      prisma.kycDocument.count({ where: where as any }),
    ])
    res.json({ documents, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/user/:userId", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.userId)
    const documents = await prisma.kycDocument.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, emailVerified: true, phoneVerified: true, avatar: true, kycStatus: true, role: true, userTypes: true, primaryUserType: true, phone: true, companyName: true, category: true, accountStatus: true, createdAt: true, aplAgentId: true, referredByAgentCode: true, aplAgent: { select: { id: true, fullName: true, agentCode: true, email: true, phone: true } } } } },
    })
    res.json({ documents, total: documents.length })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC user docs error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("kyc", "read"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const document = await prisma.kycDocument.findUnique({
      where: { id },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, emailVerified: true, phoneVerified: true, avatar: true, kycStatus: true, role: true, userTypes: true, primaryUserType: true, phone: true, companyName: true, category: true, accountStatus: true, createdAt: true, aplAgentId: true, referredByAgentCode: true, aplAgent: { select: { id: true, fullName: true, agentCode: true, email: true, phone: true } } } } },
    })
    if (!document) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }
    res.json({ document })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("kyc", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { status, rejectionReason, adminNotes } = req.body
    if (!status || !["VERIFIED", "REJECTED", "PENDING"].includes(status)) {
      res.status(400).json({ error: "Invalid status. Must be VERIFIED, REJECTED, or PENDING" })
      return
    }

    const existing = await prisma.kycDocument.findUnique({
      where: { id },
      include: { user: true },
    })
    if (!existing) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }

    if (status === "PENDING") {
      const document = await prisma.kycDocument.update({
        where: { id },
        data: {
          status: "PENDING",
          rejectionReason: null,
          adminNotes: adminNotes || null,
          verifiedAt: null,
          verifiedBy: null,
        },
      })

      const remainingDocs = await prisma.kycDocument.findMany({
        where: { userId: existing.userId },
      })
      const hasVerified = remainingDocs.some((d) => d.status === "VERIFIED")
      const hasPending = remainingDocs.some((d) => d.status === "PENDING")
      const hasRejected = remainingDocs.some((d) => d.status === "REJECTED")

      let newKycStatus: "NONE" | "PENDING" | "VERIFIED" | "REJECTED"
      if (hasVerified) newKycStatus = "VERIFIED"
      else if (hasPending) newKycStatus = "PENDING"
      else if (hasRejected) newKycStatus = "REJECTED"
      else newKycStatus = "NONE"

      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: newKycStatus },
      })

      await createNotification({
        userId: existing.userId,
        type: "SYSTEM",
        title: "KYC Review Status Changed",
        message: rejectionReason
          ? `Your KYC document status has been reset to pending: ${rejectionReason}`
          : "Your KYC document has been returned to pending review.",
        link: "/dashboard/kyc",
      })

      try {
        await auditLogStore.create({
          action: "RESET_KYC",
          entityType: "KYC_DOCUMENT",
          entityId: id,
          oldData: { status: existing.status },
          newData: { status: "PENDING", adminNotes: adminNotes || null, adminEmail: req.adminEmail },
          adminId: req.adminId,
          ipAddress: req.ip,
        })
      } catch {
        // audit must never fail the request
      }

      res.json({ document })
      return
    }

    if (existing.status !== "PENDING") {
      res.status(400).json({ error: `KYC document already ${existing.status.toLowerCase()}` })
      return
    }

    const document = await prisma.kycDocument.update({
      where: { id },
      data: {
        status,
        rejectionReason: status === "REJECTED" ? (rejectionReason || null) : null,
        adminNotes: adminNotes || null,
        verifiedAt: status === "VERIFIED" ? new Date() : null,
        verifiedBy: req.adminId,
      },
    })

    if (status === "VERIFIED") {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: "VERIFIED", accountStatus: "ACTIVE", approvedAt: new Date(), approvedBy: req.adminId },
      })
      await createNotification({
        userId: existing.userId,
        type: "KYC_VERIFIED",
        title: "KYC Verified",
        message: "Your identity documents have been verified. Please complete your business profile.",
        link: "/dashboard",
      })
      await emailVerdict(existing.user, true, null)
    } else {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { kycStatus: "REJECTED" },
      })
      await createNotification({
        userId: existing.userId,
        type: "KYC_REJECTED",
        title: "KYC Rejected",
        message: rejectionReason
          ? `Your KYC submission was rejected: ${rejectionReason}`
          : "Your KYC submission was rejected. Please resubmit with valid documents.",
        link: "/dashboard/kyc",
      })
      await emailVerdict(existing.user, false, rejectionReason ?? null)
    }

    await invalidateCache("kyc:*")

    // Referring-rep notification (best-effort; never fails the request).
    const ownerProfile = await prisma.user.findUnique({
      where: { id: existing.userId },
      select: { firstName: true, lastName: true, email: true },
    })
    const ownerName =
      `${ownerProfile?.firstName ?? ""} ${ownerProfile?.lastName ?? ""}`.trim() ||
      ownerProfile?.email ||
      "A user"
    const ownerEmail = ownerProfile?.email ?? "(no email)"
    const rep = await resolveRepSnapshot(existing.userId)
    await notifyRepOfKycDecision({
      rep,
      userDisplayName: ownerName,
      userEmail: ownerEmail,
      decision: status as "VERIFIED" | "REJECTED",
      rejectionReason: rejectionReason || null,
    })

    try {
      await auditLogStore.create({
        action: "REVIEW_KYC",
        entityType: "KYC_DOCUMENT",
        entityId: id,
        oldData: { status: existing.status },
        newData: { status, rejectionReason: rejectionReason || null, adminNotes: adminNotes || null, adminEmail: req.adminEmail, repId: rep.repId, repName: rep.repName, repCode: rep.repCode },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({ document })
  } catch (error) {
    console.error("[ADMIN/KYC]", "KYC update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("kyc", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action, rejectionReason } = req.body as { ids?: string[]; action?: string; rejectionReason?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    const kycDocs = await prisma.kycDocument.findMany({ where: { id: { in: ids }, status: "PENDING" }, select: { id: true, userId: true } })
    const kycIds = kycDocs.map(d => d.id)
    const userIds = kycDocs.map(d => d.userId)

    switch (action) {
      case "approve":
        await prisma.kycDocument.updateMany({ where: { id: { in: kycIds } }, data: { status: "VERIFIED", verifiedAt: new Date(), verifiedBy: req.adminId } })
        await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { kycStatus: "VERIFIED", accountStatus: "ACTIVE" } })
        break
      case "reject":
        await prisma.kycDocument.updateMany({ where: { id: { in: kycIds } }, data: { status: "REJECTED", verifiedAt: new Date(), verifiedBy: req.adminId } })
        await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { kycStatus: "REJECTED" } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    await invalidateCache("kyc:*")

    // Per-user notifications mirroring the single path, plus referring-rep
    // notifications. Best-effort and bounded: one settled job per affected
    // user, so a single failure can never fail the request.
    const owners = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true, firstName: true, lastName: true, email: true,
        primaryUserType: true, userTypes: true,
        aplAgentId: true, referredByAgentCode: true,
        aplAgent: { select: { id: true, fullName: true, agentCode: true, email: true } },
      },
    })
    const ownerById = new Map(owners.map((o) => [o.id, o]))
    const orphanCodes = [...new Set(
      owners
        .filter((o) => !o.aplAgent && o.referredByAgentCode)
        .map((o) => o.referredByAgentCode as string),
    )]
    const repsByCode = new Map<string, { id: string; fullName: string; agentCode: string; email: string }>()
    if (orphanCodes.length > 0) {
      const byCode = await prisma.aplAgent.findMany({
        where: { agentCode: { in: orphanCodes } },
        select: { id: true, fullName: true, agentCode: true, email: true },
      })
      for (const r of byCode) repsByCode.set(r.agentCode, r)
    }
    const snapshots = new Map<string, RepSnapshot>()
    for (const o of owners) {
      if (o.aplAgent) {
        snapshots.set(o.id, {
          repId: o.aplAgent.id,
          repName: o.aplAgent.fullName,
          repCode: o.referredByAgentCode || o.aplAgent.agentCode,
          repEmail: o.aplAgent.email,
        })
      } else if (o.referredByAgentCode) {
        const byCode = repsByCode.get(o.referredByAgentCode)
        snapshots.set(o.id, byCode
          ? { repId: byCode.id, repName: byCode.fullName, repCode: byCode.agentCode, repEmail: byCode.email }
          : { ...emptyRep(), repCode: o.referredByAgentCode })
      } else {
        snapshots.set(o.id, emptyRep())
      }
    }
    // Batch the rep linked-user lookups into one query.
    const repIds = [...new Set([...snapshots.values()].map((s) => s.repId).filter((v): v is string => !!v))]
    const linkedByRepId = new Map<string, string>()
    if (repIds.length > 0) {
      const linked = await prisma.user.findMany({
        where: { aplAgentId: { in: repIds } },
        select: { id: true, aplAgentId: true },
      })
      for (const l of linked) {
        if (l.aplAgentId && !linkedByRepId.has(l.aplAgentId)) linkedByRepId.set(l.aplAgentId, l.id)
      }
    }
    const uniqueUserIds = [...new Set(userIds)]
    const verified = action === "approve"
    await Promise.allSettled(uniqueUserIds.map(async (uid) => {
      const owner = ownerById.get(uid)
      const displayName = owner
        ? (`${owner.firstName ?? ""} ${owner.lastName ?? ""}`.trim() || owner.email || "A user")
        : "A user"
      const email = owner?.email ?? "(no email)"
      await createNotification({
        userId: uid,
        type: verified ? "KYC_VERIFIED" : "KYC_REJECTED",
        title: verified ? "KYC Verified" : "KYC Rejected",
        message: verified
          ? "Your identity documents have been verified. Please complete your business profile."
          : rejectionReason
            ? `Your KYC submission was rejected: ${rejectionReason}`
            : "Your KYC submission was rejected. Please resubmit with valid documents.",
        link: verified ? "/dashboard" : "/dashboard/kyc",
      })
      await emailVerdict(owner, verified, rejectionReason ?? null)
      const snap = snapshots.get(uid) ?? emptyRep()
      if (snap.repEmail) {
        const subject = verified ? "Your referral's KYC was verified" : "Your referral's KYC was rejected"
        const detail = verified
          ? `${escHtml(displayName)} (${escHtml(email)}) has been verified.`
          : rejectionReason
            ? `${escHtml(displayName)} (${escHtml(email)}) was rejected: ${escHtml(rejectionReason)}`
            : `${escHtml(displayName)} (${escHtml(email)}) was rejected and needs to resubmit.`
        await sendEmail(
          snap.repEmail,
          subject,
          `<div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">` +
            `<h2>${verified ? "Referral KYC verified" : "Referral KYC rejected"}</h2>` +
            `<p>${detail}</p>` +
            `<p style="font-size:13px;color:#666">No action needed — this is informational.</p>` +
            `</div>`,
        )
      }
      if (snap.repId) {
        const linkedId = linkedByRepId.get(snap.repId)
        if (!linkedId) return
        await createNotification({
          userId: linkedId,
          type: "SYSTEM",
          title: verified ? `Referral KYC verified: ${displayName}` : `Referral KYC rejected: ${displayName}`,
          message: verified
            ? `Your referral ${displayName} (${email}) has been verified.`
            : rejectionReason
              ? `Your referral ${displayName} (${email}) was rejected: ${rejectionReason}`
              : `Your referral ${displayName} (${email}) was rejected and needs to resubmit.`,
        })
      }
    }))

    try {
      await auditLogStore.create({
        action: "BULK_KYC_ACTION",
        entityType: "KYC_DOCUMENT",
        entityId: kycIds.join(","),
        newData: {
          action, count: kycIds.length, rejectionReason: rejectionReason || null, adminEmail: req.adminEmail,
          referrals: uniqueUserIds.map((uid) => {
            const snap = snapshots.get(uid) ?? emptyRep()
            return { userId: uid, repId: snap.repId, repName: snap.repName, repCode: snap.repCode }
          }),
        },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({ success: true, affected: kycIds.length })
  } catch (error) {
    console.error("[ADMIN/KYC]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
