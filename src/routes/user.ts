import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../lib/prisma"
import { config } from "../config"
import { invalidateCache } from "../lib/cache-invalidate"
import { authenticate } from "../middleware/auth"
import { rejectRep } from "../middleware/persona"
import { requireAdmin } from "../middleware/admin"
import { requirePermission } from "../middleware/permission"
import { userIssues, listingIssues } from "../lib/issues"
import { sendEmail, sendKycSubmittedAdminEmail, sendMemberVerdictEmail } from "../services/email"
import { createNotification } from "../services/notification"
import { withCategories, syncSingleListingToSpecialties } from "./services"
import {
  validateSpecialties,
} from "../lib/service-taxonomy"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { getUserNotificationPrefs, EVENT_GROUPS, OUTBOUND_CHANNELS, type NotificationPrefs } from "../lib/user-notification-prefs"

// Custom services typed during onboarding (Fundi / Service Provider) arrive as
// UPPER_SNAKE codes from the client. Canonicalize via the shared taxonomy:
// trim/uppercase/collapse, resolve aliases (PLUMBING_SERVICES -> PLUMBING),
// dedupe, cap 20 total / 8 per sector. Sector-Other buckets never count.
function sanitizeSpecialties(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return validateSpecialties(input.filter((r): r is string => typeof r === "string")).valid
}

function deleteLocalFile(url: string | null | undefined): void {
  if (!url || !url.startsWith("/uploads/")) return
  try {
    const uploadsDir = path.resolve(process.cwd(), "uploads")
    const filePath = path.join(uploadsDir, url.replace("/uploads/", ""))
    const resolved = path.resolve(filePath)
    if (!resolved.startsWith(path.resolve(uploadsDir))) return
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved)
  } catch {}
}

// Images may be Cloudinary/https URLs or local-storage relative paths
// returned by uploadImage() (e.g. "/uploads/kyc/<uuid>-id.jpg").
function isValidImageRef(v: unknown): v is string {
  if (typeof v !== "string" || v.length === 0) return false
  return (
    v.startsWith("https://") ||
    v.startsWith("http://localhost") ||
    v.startsWith("http://127.0.0.1") ||
    v.startsWith("/uploads/")
  )
}

// Fire-and-forget: KYC writes always succeed even if Brevo is down.
// Never awaited by callers; all failures are logged, never thrown.
function notifyAdminsOfKycSubmission(opts: { userId: string; documentType: string; isResubmit: boolean }): void {
  void (async () => {
    try {
      const [submitter, admins] = await Promise.all([
        prisma.user.findUnique({
          where: { id: opts.userId },
          select: { firstName: true, lastName: true, email: true, referredByAgentCode: true, aplAgent: { select: { id: true, fullName: true, agentCode: true, email: true } } },
        }),
        prisma.admin.findMany({ select: { email: true } }),
      ])
      const adminEmails = admins.map((a) => a.email).filter(Boolean)
      if (!submitter || adminEmails.length === 0) return
      const name = `${submitter.firstName ?? ""} ${submitter.lastName ?? ""}`.trim() || submitter.email || "A user"
      await sendKycSubmittedAdminEmail({
        adminEmails,
        submitterName: name,
        submitterEmail: submitter.email ?? "(no email)",
        documentType: opts.documentType,
        isResubmit: opts.isResubmit,
        reviewUrl: `${config.adminUrl}/kyc`,
        repName: submitter.aplAgent?.fullName ?? null,
        repCode: submitter.referredByAgentCode || submitter.aplAgent?.agentCode || null,
        repEmail: submitter.aplAgent?.email ?? null,
      })
      // Notify the referring rep as well (best-effort; never fails the submission).
      try {
        let repId: string | null = submitter.aplAgent?.id ?? null
        let repName: string | null = submitter.aplAgent?.fullName ?? null
        let repCode: string | null = submitter.referredByAgentCode || submitter.aplAgent?.agentCode || null
        let repEmail: string | null = submitter.aplAgent?.email ?? null
        if (!repId && submitter.referredByAgentCode) {
          const byCode = await prisma.aplAgent.findUnique({
            where: { agentCode: submitter.referredByAgentCode },
            select: { id: true, fullName: true, agentCode: true, email: true },
          })
          if (byCode) {
            repId = byCode.id
            repName = byCode.fullName
            repCode = byCode.agentCode
            repEmail = byCode.email
          }
        }
        if (!repId && !repEmail) return
        const esc = (s: string) =>
          s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
        const submitterEmail = submitter.email ?? "(no email)"
        if (repEmail) {
          await sendEmail(
            repEmail,
            "Your referral submitted KYC — verification pending",
            `<div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">` +
              `<h2>Your referral submitted KYC</h2>` +
              `<p>Hi ${esc(repName || "APL Representative")},</p>` +
              `<p>Your referral <strong>${esc(name)}</strong> (${esc(submitterEmail)}) submitted KYC documents for verification.</p>` +
              `<p style="font-size:13px;color:#666">No action needed — this is informational. You will be notified once reviewed.</p>` +
              `</div>`,
          )
        }
        if (repId) {
          const linked = await prisma.user.findFirst({ where: { aplAgentId: repId, isAgent: true, referredByAgentCode: null }, select: { id: true } })
          if (!linked) return
          await createNotification({
            userId: linked.id,
            type: "SYSTEM",
            title: "Referral submitted KYC",
            message: `Your referral ${name} (${submitterEmail}) submitted KYC documents. Verification is pending.`,
          })
        }
      } catch (repErr) {
        console.error("[KYC]", "Rep notify failed (submission persisted):", repErr instanceof Error ? repErr.message : repErr)
      }
    } catch (err) {
      console.error("[KYC]", "Admin notify failed (submission persisted):", err instanceof Error ? err.message : err)
    }
  })()
}



const router = Router()

// The /api/user/* surface is for regular user accounts only. APL
// Representatives operate through /api/agent/* and /api/claims/*.
router.use(authenticate, rejectRep)

router.get("/profile", authenticate, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true, email: true, firstName: true, lastName: true, phone: true,
        avatar: true, passportPhoto: true, role: true, isAgent: true, companyName: true,
        contactPerson: true, category: true, specialties: true, location: true, city: true,
        address: true, postalCode: true, website: true, businessLogo: true, businessProfilePhoto: true, estateSubLocation: true,
        kycStatus: true,
        accountStatus: true, onboardingComplete: true, createdAt: true,
      },
    })
    if (!user) { res.status(404).json({ error: "User not found" }); return }
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Profile error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/profile", authenticate, async (req: Request, res: Response) => {
  try {
    if (req.body.category !== undefined || req.body.userTypes !== undefined || req.body.primaryUserType !== undefined) {
      const existing = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { category: true, userTypes: true, primaryUserType: true, onboardingComplete: true } })
      const categoryChanged = req.body.category !== undefined && req.body.category !== existing?.category
      const primaryChanged = req.body.primaryUserType !== undefined && req.body.primaryUserType !== existing?.primaryUserType
      let userTypesChanged = false
      if (req.body.userTypes !== undefined) {
        const incoming = Array.isArray(req.body.userTypes) ? [...req.body.userTypes].sort() : []
        const current = Array.isArray(existing?.userTypes) ? [...(existing!.userTypes as unknown as string[])].sort() : []
        userTypesChanged = JSON.stringify(incoming) !== JSON.stringify(current)
      }
      if (existing?.onboardingComplete && existing?.category && (categoryChanged || primaryChanged || userTypesChanged)) {
        res.status(403).json({ error: "Account type cannot be changed after onboarding. Contact support." })
        return
      }
      if (req.body.category !== undefined && !VALID_CATEGORIES.includes(req.body.category)) {
        res.status(400).json({ error: "Invalid category" })
        return
      }
      if (req.body.specialties !== undefined) {
        const cat = req.body.category ?? existing?.category
        if ((cat === "AGENT" || cat === "PROPERTY_OWNER" || cat === "CUSTOMER") && Array.isArray(req.body.specialties) && req.body.specialties.length > 0) {
          res.status(400).json({ error: cat + " does not require specialties" })
          return
        }
      }
    }
    const allowed = ["firstName", "lastName", "phone", "location", "city", "address", "postalCode", "website", "companyName", "contactPerson", "category", "specialties", "estateSubLocation", "passportPhoto", "avatar", "businessLogo", "businessProfilePhoto"]
    const data: Record<string, unknown> = {}
    for (const key of allowed) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (data.specialties !== undefined) {
      data.specialties = sanitizeSpecialties(data.specialties)
      // Validate specialties even when category is unchanged (custom services
      // typed on the business-profile page arrive here without a category).
      if (req.body.category === undefined) {
        const owner = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { category: true } })
        const cat = owner?.category
        if ((cat === "AGENT" || cat === "PROPERTY_OWNER" || cat === "CUSTOMER") && (data.specialties as string[]).length > 0) {
          res.status(400).json({ error: cat + " does not require specialties" })
          return
        }
      }
    }
    if (data.category && typeof data.category === "string" && VALID_CATEGORIES.includes(data.category as any)) {
      data.userTypes = [data.category]
      data.primaryUserType = data.category
      if (data.category === "AGENT" || data.category === "PROPERTY_OWNER" || data.category === "CUSTOMER") {
        data.specialties = []
      }
    }
    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data,
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true, contactPerson: true, category: true, specialties: true, website: true, businessLogo: true, businessProfilePhoto: true, estateSubLocation: true, location: true, onboardingComplete: true, userTypes: true, primaryUserType: true },
    })
    // Single-listing plan: specialties save immediately re-syncs the user's
    // one ACTIVE listing (best-effort; never fails the profile update).
    if (data.specialties !== undefined) {
      try { await syncSingleListingToSpecialties(user.id, user.specialties) } catch {}
    }
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Profile update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/password", authenticate, async (req: Request, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body
    if (!newPassword) {
      res.status(400).json({ error: "newPassword required" })
      return
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } })
    if (!user || !user.passwordHash) {
      res.status(400).json({ error: "Cannot change password" })
      return
    }
    // Phase 2 (2026-09): flagged sessions imply OTP/magic-link proof
    // (password login is blocked while flagged), so current is waived then.
    const flagged = !!(user as { mustChangePassword?: boolean }).mustChangePassword
    if (!flagged) {
      if (!currentPassword) {
        res.status(400).json({ error: "currentPassword and newPassword required" })
        return
      }
      const valid = await bcrypt.compare(currentPassword, user.passwordHash)
      if (!valid) {
        res.status(400).json({ error: "Current password is incorrect" })
        return
      }
    }
    const passwordHash = await bcrypt.hash(newPassword, 12)
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[USER]", "Password change error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/account", authenticate, rateLimitMiddleware({ max: 3, windowMs: 60 * 60 * 1000, name: "account-delete" }), async (req: Request, res: Response) => {
  try {
    const { confirmText, currentPassword } = req.body
    if (!confirmText) {
      res.status(400).json({ error: "Type 'delete-account' to confirm" })
      return
    }
    if (confirmText !== "delete-account") {
      res.status(400).json({ error: "Please type 'delete-account' exactly to confirm" })
      return
    }

    // Step-up authentication: require current password for irreversible deletion.
    const userId = req.user!.userId

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        kycDocuments: { select: { frontImage: true, backImage: true, businessPermit: true } },
        properties: { select: { id: true, images: true } },
        serviceListings: { select: { id: true, images: true } },
        aplAgent: {
          select: {
            id: true,
            disputes: { select: { id: true } },
            paymentClaims: { select: { id: true } },
          },
        },
      },
    })
    if (!user) {
      res.status(400).json({ error: "Account not found" })
      return
    }

    if (currentPassword) {
      if (!user.passwordHash) {
        res.status(400).json({ error: "Account has no password set" })
        return
      }
      const passwordMatch = await bcrypt.compare(currentPassword, user.passwordHash)
      if (!passwordMatch) {
        res.status(400).json({ error: "Current password is incorrect" })
        return
      }
    } else {
      res.status(400).json({ error: "Current password is required to delete your account" })
      return
    }

    const userName = `${user.firstName} ${user.lastName}`
    const userEmail = user.email
    const userPhone = user.phone

    function parseImages(raw: unknown): string[] {
      try {
        if (!raw) return []
        const arr = typeof raw === "string" ? JSON.parse(raw) : raw
        return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : []
      } catch {
        return []
      }
    }

    // Clean up local files (best-effort)
    try { deleteLocalFile(user.avatar) } catch {}
    try { deleteLocalFile(user.passportPhoto) } catch {}
    try { deleteLocalFile(user.businessLogo) } catch {}
    try { deleteLocalFile(user.businessProfilePhoto) } catch {}
    for (const doc of user.kycDocuments) {
      try { deleteLocalFile(doc.frontImage) } catch {}
      try { deleteLocalFile(doc.backImage) } catch {}
      try { deleteLocalFile(doc.businessPermit) } catch {}
    }
    for (const prop of user.properties) {
      for (const img of parseImages(prop.images)) { try { deleteLocalFile(img) } catch {} }
    }
    for (const svc of user.serviceListings) {
      for (const img of parseImages(svc.images)) { try { deleteLocalFile(img) } catch {} }
    }

    const propertyIds = user.properties.map((p) => p.id)
    const serviceIds = user.serviceListings.map((s) => s.id)
    const listingIds = [...propertyIds, ...serviceIds]
    const now = new Date()

    // Soft-delete with grace period for models that support deletedAt;
    // hard-delete for models without deletedAt (no migration path on cPanel).
    await prisma.$transaction(async (tx) => {
      // Models WITH deletedAt — soft-delete
      if (listingIds.length > 0) {
        await tx.review.updateMany({
          where: { OR: [{ userId }, { targetId: { in: listingIds } }] },
          data: { deletedAt: now },
        })
      } else {
        await tx.review.updateMany({ where: { userId }, data: { deletedAt: now } })
      }
      await tx.property.updateMany({ where: { agentId: userId }, data: { deletedAt: now } })
      await tx.serviceListing.updateMany({ where: { userId }, data: { deletedAt: now } })

      // Property requests: close open requests on soft delete. Data stays for
      // reactivation; hard purge removes it through the foreign-key cascades.
      await tx.propertyRequest.updateMany({
        where: { userId, status: "OPEN" },
        data: { status: "CLOSED", closedAt: now },
      })

      // Models WITHOUT deletedAt — hard-delete
      await tx.reviewResponse.deleteMany({ where: { responderId: userId } })
      await tx.kycDocument.deleteMany({ where: { userId } })
      await tx.notification.deleteMany({ where: { userId } })
      await tx.savedSearch.deleteMany({ where: { userId } })
      await tx.favorite.deleteMany({ where: { userId } })

      // Security tokens — always hard-delete
      await tx.refreshToken.deleteMany({ where: { userId } })
      await tx.pdfFile.deleteMany({ where: { userId } })
      await tx.account.deleteMany({ where: { userId } })
      await tx.session.deleteMany({ where: { userId } })
      await tx.csrfToken.deleteMany({ where: { userId } })
      await tx.whatsAppOptOut.deleteMany({ where: { userId } })

      // If the user is an APL Representative, hard-delete their agent profile
      // and linked disputes/payment claims (no deletedAt on those models).
      if (user.aplAgent) {
        await tx.dispute.deleteMany({ where: { aplAgentId: user.aplAgent.id } })
        await tx.paymentClaim.deleteMany({ where: { aplAgentId: user.aplAgent.id } })
        await tx.aplAgent.delete({ where: { id: user.aplAgent.id } })
      }

      await tx.auditLog.updateMany({ where: { userId }, data: { userId: null } })

      // Email/phone-keyed tokens are not FK-linked to the user row — kill them
      // explicitly so no reset/OTP/magic-link survives the deletion.
      if (userEmail) {
        await tx.passwordResetToken.deleteMany({ where: { email: userEmail } })
        await tx.magicLinkToken.deleteMany({ where: { email: userEmail } })
      }
      const identifiers = [userEmail, userPhone].filter((v): v is string => !!v)
      if (identifiers.length > 0) {
        await tx.otpToken.deleteMany({ where: { identifier: { in: identifiers } } })
      }

      // Soft-delete the user account: mark DELETED, clear email/phone for reuse.
      await tx.user.update({
        where: { id: userId },
        data: {
          accountStatus: "DELETED",
          deletedAt: now,
          email: null,
          phone: null,
          passwordHash: null,
        },
      })

      await tx.auditLog.create({
        data: { action: "DELETE", entityType: "USER", entityId: userId, newData: { selfDeleted: true } },
      })
    })

    try { await invalidateCache("propertyRequests") } catch {}

    // Notify admins
    const admins = await prisma.admin.findMany({ select: { email: true } })
    const adminEmails = admins.map(a => a.email).filter(Boolean) as string[]
    if (adminEmails.length > 0) {
      sendEmail(
        adminEmails.join(","),
        "Account Deleted - All Property Link",
        `<div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">
          <h2 style="color:#991b1b">Account Deleted</h2>
          <p>A user has permanently deleted their account:</p>
          <table style="width:100%;border-collapse:collapse;margin:16px 0">
            <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Name</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${userName}</td></tr>
            <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Email</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${userEmail}</td></tr>
            <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Role</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${user.role}</td></tr>
          </table>
        </div>`
      ).catch(() => {})
    }

    // Send receipt to the deleted user
    if (userEmail) {
      sendMemberVerdictEmail({
        to: userEmail,
        headline: "Your All Property Link account has been deactivated",
        body: `Hi ${userName}, your account has been deactivated and linked data (listings, services, KYC documents, reviews) is hidden from public view. You have 30 days to reactivate by contacting support. After 30 days, all data will be permanently deleted and cannot be recovered. Your email address is now free to register again in the future.`,
        link: config.frontendUrl + "/auth/login",
        ctaLabel: "Sign in",
      }).catch(() => {})
    }

    res.clearCookie("access_token")
    res.clearCookie("refresh_token")
    res.json({ success: true })
  } catch (error) {
    console.error("[USER]", "Account delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/user/reactivate — restore a soft-deleted account within 30 days.
// Requires an authenticated DELETED account whose deletedAt is within the
// grace window. Re-activates the account and restores soft-deleted reviews,
// properties, and service listings. Email/password are left nulled so the
// user can go through re-verification on next sign-in.
router.post(
  "/reactivate",
  authenticate,
  rateLimitMiddleware({ max: 5, windowMs: 60 * 60 * 1000, name: "account-reactivate" }),
  async (req: Request, res: Response) => {
    try {
      const userId = req.user!.userId
      const user = await prisma.user.findUnique({ where: { id: userId } })
      if (!user) {
        res.status(404).json({ error: "Account not found" })
        return
      }
      if (user.accountStatus !== "DELETED") {
        res.status(400).json({ error: "Account is not deleted" })
        return
      }
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      if (!user.deletedAt || user.deletedAt < thirtyDaysAgo) {
        res.status(410).json({ error: "Reactivation window has passed. Contact support." })
        return
      }
      await prisma.$transaction(async (tx) => {
        await tx.review.updateMany({ where: { userId }, data: { deletedAt: null } })
        await tx.property.updateMany({ where: { agentId: userId }, data: { deletedAt: null } })
        await tx.serviceListing.updateMany({ where: { userId }, data: { deletedAt: null } })
        await tx.user.update({
          where: { id: userId },
          data: { accountStatus: "ACTIVE", deletedAt: null },
        })
        await tx.auditLog.create({
          data: { action: "REACTIVATE", entityType: "USER", entityId: userId, userId, newData: { selfReactivated: true } },
        })
      })
      res.json({ success: true })
    } catch (error) {
      console.error("[USER]", "Account reactivate error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// POST /api/user/account/purge — admin-only purge of soft-deleted accounts
// older than 30 days. Hard-deletes the user and all linked data, then returns
// the number of accounts purged.
router.post(
  "/account/purge",
  rateLimitMiddleware({ max: 10, windowMs: 60 * 60 * 1000, name: "account-purge" }),
  requireAdmin,
  requirePermission("users", "write"),
  async (req: Request, res: Response) => {
    try {
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

      const users = await prisma.user.findMany({
        where: {
          accountStatus: "DELETED",
          deletedAt: { lt: cutoff },
        },
        select: { id: true, email: true, phone: true, aplAgentId: true },
      })

      let purged = 0

      for (const user of users) {
        const userId = user.id
        const identifiers = [user.email, user.phone].filter((v): v is string => !!v)

        await prisma.$transaction(async (tx) => {
          // Reviews written by this user, plus responses they authored.
          await tx.review.deleteMany({ where: { userId } })
          await tx.reviewResponse.deleteMany({ where: { responderId: userId } })

          // Listings owned by this user.
          await tx.property.deleteMany({ where: { agentId: userId } })
          await tx.serviceListing.deleteMany({ where: { userId } })

          // Linked documents, preferences, and security tokens.
          await tx.kycDocument.deleteMany({ where: { userId } })
          await tx.notification.deleteMany({ where: { userId } })
          await tx.savedSearch.deleteMany({ where: { userId } })
          await tx.favorite.deleteMany({ where: { userId } })
          await tx.refreshToken.deleteMany({ where: { userId } })
          await tx.pdfFile.deleteMany({ where: { userId } })
          await tx.account.deleteMany({ where: { userId } })
          await tx.session.deleteMany({ where: { userId } })
          await tx.csrfToken.deleteMany({ where: { userId } })
          await tx.whatsAppOptOut.deleteMany({ where: { userId } })

          // Email/phone-keyed tokens (email/phone already nulled at soft-delete;
          // these are defense-in-depth and match nothing if already cleared).
          if (user.email) {
            await tx.passwordResetToken.deleteMany({ where: { email: user.email } })
            await tx.magicLinkToken.deleteMany({ where: { email: user.email } })
          }
          if (identifiers.length > 0) {
            await tx.otpToken.deleteMany({ where: { identifier: { in: identifiers } } })
          }

          // APL Representative profile + linked claims/disputes.
          if (user.aplAgentId) {
            await tx.dispute.deleteMany({ where: { aplAgentId: user.aplAgentId } })
            await tx.paymentClaim.deleteMany({ where: { aplAgentId: user.aplAgentId } })
            await tx.aplAgent.delete({ where: { id: user.aplAgentId } })
          }

          // Sever the user link on historical audit logs, then remove the row.
          await tx.auditLog.updateMany({ where: { userId }, data: { userId: null } })
          await tx.user.delete({ where: { id: userId } })

          await tx.auditLog.create({
            data: {
              action: "PURGE",
              entityType: "USER",
              entityId: userId,
              newData: {
                purgedBy: req.adminId,
                purgedByEmail: req.adminEmail,
                reason: "soft-deleted-older-than-30-days",
              },
              userId: null,
              ipAddress: req.ip,
            },
          })
        })

        purged++
      }

      res.json({ success: true, purged })
    } catch (error) {
      console.error("[USER]", "Account purge error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// GET /api/user/data-export — GDPR data export: returns all personal data
// associated with the authenticated user as JSON for download.
router.get("/data-export", authenticate, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        avatar: true,
        passportPhoto: true,
        location: true,
        address: true,
        city: true,
        kycStatus: true,
        accountStatus: true,
        aplAgentId: true,
        createdAt: true,
        updatedAt: true,
        deletedAt: true,
      },
    })
    if (!user) {
      res.status(404).json({ error: "Account not found" })
      return
    }

    const [kycDocuments, properties, serviceListings, reviews, reviewResponses, favorites, savedSearches, notifications] =
      await Promise.all([
        prisma.kycDocument.findMany({ where: { userId } }),
        prisma.property.findMany({ where: { agentId: userId } }),
        prisma.serviceListing.findMany({ where: { userId } }),
        prisma.review.findMany({ where: { userId } }),
        prisma.reviewResponse.findMany({ where: { responderId: userId } }),
        prisma.favorite.findMany({ where: { userId } }),
        prisma.savedSearch.findMany({ where: { userId } }),
        prisma.notification.findMany({ where: { userId } }),
      ])

    const aplAgent = user.aplAgentId ? await prisma.aplAgent.findUnique({ where: { id: user.aplAgentId } }) : null
    let paymentClaims = null
    let disputes = null
    if (aplAgent) {
      paymentClaims = await prisma.paymentClaim.findMany({ where: { aplAgentId: aplAgent.id } })
      disputes = await prisma.dispute.findMany({ where: { aplAgentId: aplAgent.id } })
    }

    const exportData = {
      exportedAt: new Date().toISOString(),
      user,
      kycDocuments,
      properties,
      serviceListings,
      reviews,
      reviewResponses,
      favorites,
      savedSearches,
      notifications,
      ...(aplAgent ? { aplAgent, paymentClaims, disputes } : {}),
    }

    res.setHeader("Content-Type", "application/json")
    res.setHeader("Content-Disposition", `attachment; filename="apl-data-export-${userId}.json"`)
    res.json(exportData)
  } catch (error) {
    console.error("[USER]", "Data export error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/kyc", authenticate, async (req: Request, res: Response) => {
  try {
    const [documents, user] = await Promise.all([
      prisma.kycDocument.findMany({
        where: { userId: req.user!.userId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.user.findUnique({
        where: { id: req.user!.userId },
        select: { kycStatus: true },
      }),
    ])
    res.json({ documents, kycStatus: user?.kycStatus || "NONE" })
  } catch (error) {
    console.error("[USER]", "KYC list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/kyc", authenticate, async (req: Request, res: Response) => {
  try {
    const { documentType, documentNumber, frontImage, backImage, businessPermit, bioData } = req.body
    if (!documentType || !frontImage) {
      res.status(400).json({ error: "documentType and frontImage required" })
      return
    }
    const submitter = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { primaryUserType: true },
    })
    if (submitter?.primaryUserType === "CUSTOMER") {
      res.status(403).json({ error: "Customer accounts do not require KYC verification" })
      return
    }
    if (!isValidImageRef(frontImage)) {
      res.status(400).json({ error: "frontImage must be a valid URL or /uploads/ path" })
      return
    }
    if (backImage && !isValidImageRef(backImage)) {
      res.status(400).json({ error: "backImage must be a valid URL or /uploads/ path" })
      return
    }
    if (businessPermit && typeof businessPermit !== "string") {
      res.status(400).json({ error: "businessPermit must be a string" })
      return
    }
    if (req.body.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
      if (!agent) { res.status(400).json({ error: "Invalid APL Representative code" }); return }
    }
    const document = await prisma.kycDocument.create({
      data: { userId: req.user!.userId, documentType, documentNumber, frontImage, backImage, businessPermit, bioData: bioData || undefined },
    })
    // Keep referral attribution in sync: an edited/confirmed rep updates both the link and the display code.
    // Customers cannot be linked to an APL representative.
    const me = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { userTypes: true } })
    const isCustomer = me?.userTypes?.includes("CUSTOMER") ?? false
    const kycAgent = req.body.aplAgentId && !isCustomer
      ? await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) }, select: { id: true, agentCode: true } })
      : null
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { kycStatus: "PENDING", ...(kycAgent ? { aplAgentId: kycAgent.id, referredByAgentCode: kycAgent.agentCode } : {}) },
    })
    notifyAdminsOfKycSubmission({ userId: req.user!.userId, documentType, isResubmit: false })
    res.status(201).json({ document })
  } catch (error) {
    console.error("[USER]", "KYC create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/kyc/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const existing = await prisma.kycDocument.findFirst({
      where: { id: String(id), userId: req.user!.userId },
    })
    if (!existing) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }
    if (existing.status !== "PENDING" && existing.status !== "REJECTED") {
      res.status(400).json({ error: "Only pending or rejected documents can be edited" })
      return
    }
    const { frontImage, documentNumber, bioData } = req.body
    if (!frontImage && documentNumber === undefined && bioData === undefined && !req.body.businessPermit) {
      res.status(400).json({ error: "Nothing to update — provide frontImage, documentNumber, bioData, or businessPermit" })
      return
    }
    if (frontImage && !isValidImageRef(frontImage)) {
      res.status(400).json({ error: "frontImage must be a valid URL or /uploads/ path" })
      return
    }
    if (req.body.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
      if (!agent) { res.status(400).json({ error: "Invalid APL Representative code" }); return }
    }
    const data: Record<string, unknown> = { status: "PENDING", rejectionReason: null, verifiedAt: null, verifiedBy: null }
    if (frontImage) data.frontImage = frontImage
    if (documentNumber !== undefined) data.documentNumber = documentNumber
    if (bioData !== undefined) data.bioData = bioData
    if (req.body.businessPermit !== undefined) data.businessPermit = req.body.businessPermit
    const document = await prisma.kycDocument.update({
      where: { id: String(id) },
      data,
    })
    const mePatch = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { userTypes: true } })
    const isCustomerPatch = mePatch?.userTypes?.includes("CUSTOMER") ?? false
    const kycPatchAgent = req.body.aplAgentId && !isCustomerPatch
      ? await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) }, select: { id: true, agentCode: true } })
      : null
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { kycStatus: "PENDING", ...(kycPatchAgent ? { aplAgentId: kycPatchAgent.id, referredByAgentCode: kycPatchAgent.agentCode } : {}) },
    })
    notifyAdminsOfKycSubmission({ userId: req.user!.userId, documentType: document.documentType, isResubmit: true })
    res.json({ document })
  } catch (error) {
    console.error("[USER]", "KYC update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/kyc/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const existing = await prisma.kycDocument.findFirst({
      where: { id: String(id), userId: req.user!.userId },
    })
    if (!existing) {
      res.status(404).json({ error: "KYC document not found" })
      return
    }
    if (existing.status !== "REJECTED") {
      res.status(400).json({ error: "Only rejected documents can be deleted" })
      return
    }
    await prisma.kycDocument.delete({ where: { id: String(id) } })
    const remainingRejected = await prisma.kycDocument.count({
      where: { userId: req.user!.userId, status: "REJECTED" },
    })
    if (remainingRejected === 0) {
      const hasPending = await prisma.kycDocument.count({
        where: { userId: req.user!.userId, status: "PENDING" },
      })
      if (!hasPending) {
        await prisma.user.update({
          where: { id: req.user!.userId },
          data: { kycStatus: "NONE" },
        })
      }
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[USER]", "KYC delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

const VALID_CATEGORIES = ["PROPERTY_OWNER", "AGENT", "FUNDI", "SERVICE_PROVIDER", "CUSTOMER"] as const

// Post-signup role choice (choose-role screen). Typeless users pick CUSTOMER
// (permanently locked, onboarding completes immediately, KYC never required)
// or one advertiser type (intent recorded, onboarding stays incomplete until
// the business profile form is submitted after KYC).
router.post("/choose-role", authenticate, async (req: Request, res: Response) => {
  try {
    const { category, specialties } = req.body
    if (!category || !VALID_CATEGORIES.includes(category)) {
      res.status(400).json({ error: "category must be one of: " + VALID_CATEGORIES.join(", ") })
      return
    }
    const existing = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { category: true, userTypes: true, primaryUserType: true, onboardingComplete: true },
    })
    if (!existing) { res.status(404).json({ error: "User not found" }); return }
    // Locked accounts can never change type: completed onboarding, or any CUSTOMER.
    if (existing.primaryUserType === "CUSTOMER") {
      res.status(403).json({ error: "Customer accounts are permanently locked. Contact support." })
      return
    }
    if (existing.onboardingComplete && existing.category) {
      res.status(403).json({ error: "Account type cannot be changed after onboarding. Contact support." })
      return
    }
    if ((category === "FUNDI" || category === "SERVICE_PROVIDER") && (!Array.isArray(specialties) || specialties.length === 0)) {
      res.status(400).json({ error: "Please select at least one specialty for " + category })
      return
    }
    if ((category === "AGENT" || category === "PROPERTY_OWNER" || category === "CUSTOMER") && Array.isArray(specialties) && specialties.length > 0) {
      res.status(400).json({ error: category + " does not require specialties" })
      return
    }
    let sanitized: string[] = []
    if (category === "FUNDI" || category === "SERVICE_PROVIDER") {
      sanitized = sanitizeSpecialties(specialties)
      if (sanitized.length === 0) {
        res.status(400).json({ error: "Please select at least one specialty for " + category })
        return
      }
    }
    const isCustomer = category === "CUSTOMER"
    // Legacy alias: FUNDI normalizes to SERVICE_PROVIDER (never written).
    const normalizedCategory = category === "FUNDI" ? "SERVICE_PROVIDER" : category
    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data: {
        category: normalizedCategory,
        specialties: sanitized,
        userTypes: [normalizedCategory],
        primaryUserType: normalizedCategory,
        // CUSTOMER locks immediately; advertisers stay incomplete until the
        // business onboarding form is submitted post-KYC.
        onboardingComplete: isCustomer,
      },
      select: { id: true, onboardingComplete: true, isAgent: true, userTypes: true, primaryUserType: true, category: true },
    })
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Choose-role error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/onboarding", authenticate, async (req: Request, res: Response) => {
  try {
    const { category, specialties } = req.body
    if (!category || !VALID_CATEGORIES.includes(category)) {
      res.status(400).json({ error: "category must be one of: " + VALID_CATEGORIES.join(", ") })
      return
    }
    // Locked accounts can never change type via onboarding either.
    const existing = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { category: true, primaryUserType: true, onboardingComplete: true },
    })
    if (existing?.primaryUserType === "CUSTOMER") {
      res.status(403).json({ error: "Customer accounts are permanently locked. Contact support." })
      return
    }
    if (existing?.onboardingComplete && existing?.category && existing.category !== category) {
      res.status(403).json({ error: "Account type cannot be changed after onboarding. Contact support." })
      return
    }
    if ((category === "FUNDI" || category === "SERVICE_PROVIDER") && (!Array.isArray(specialties) || specialties.length === 0)) {
      res.status(400).json({ error: "Please select at least one specialty for " + category })
      return
    }
    if ((category === "AGENT" || category === "PROPERTY_OWNER" || category === "CUSTOMER") && Array.isArray(specialties) && specialties.length > 0) {
      res.status(400).json({ error: category + " does not require specialties" })
      return
    }
    const data: Record<string, unknown> = {}
    const allowed = ["companyName", "contactPerson", "category", "specialties", "website", "estateSubLocation", "aplAgentId", "location", "email", "phone"]
    for (const key of allowed) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (data.specialties !== undefined) {
      data.specialties = sanitizeSpecialties(data.specialties)
    }
    if ((category === "FUNDI" || category === "SERVICE_PROVIDER") && (!Array.isArray(data.specialties) || (data.specialties as string[]).length === 0)) {
      res.status(400).json({ error: "Please select at least one specialty for " + category })
      return
    }
    if (req.body.aplAgentId) {
      const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.body.aplAgentId) } })
      if (!agent) { res.status(400).json({ error: "Invalid APL Representative code" }); return }
    }
    if (category === "AGENT" || category === "PROPERTY_OWNER" || category === "CUSTOMER") {
      data.specialties = []
    }
    // Legacy alias: FUNDI normalizes to SERVICE_PROVIDER (never written).
    const normalizedCategory = category === "FUNDI" ? "SERVICE_PROVIDER" : category
    if (data.category === "FUNDI") data.category = normalizedCategory
    data.userTypes = [normalizedCategory]
    data.primaryUserType = normalizedCategory
    data.onboardingComplete = true
    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data,
      select: { id: true, onboardingComplete: true, isAgent: true, userTypes: true, primaryUserType: true, category: true },
    })
    res.json({ user })
  } catch (error) {
    console.error("[USER]", "Onboarding error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

async function requireServiceProviderUser(req: Request, res: Response): Promise<boolean> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { userTypes: true },
    })
    const types = user?.userTypes ?? []
    if (!types.includes("FUNDI" as any) && !types.includes("SERVICE_PROVIDER" as any)) {
      res.status(403).json({ error: "Only Fundis and Service Providers can manage services" })
      return false
    }
    return true
  } catch {
    res.status(500).json({ error: "Internal server error" })
    return false
  }
}

router.get("/properties", authenticate, async (req: Request, res: Response) => {
  try {
    // Recycle bin view: ?deleted=1 lists soft-deleted only; default hides them.
    const deletedOnly = (req.query.deleted as string) === "1"
    const listings = await prisma.property.findMany({
      where: { agentId: req.user!.userId, deletedAt: deletedOnly ? { not: null } : null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, title: true, price: true, currency: true,
        listingPurpose: true, status: true, moderationStatus: true,
        city: true, createdAt: true,
        hasMultipleUnits: true,
        units: { select: { id: true, configuration: true, price: true, bedrooms: true } },
      },
    })
    res.json({ properties: listings })
  } catch (error) {
    console.error("[USER]", "Own properties error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/properties/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findFirst({
      where: { id: String(req.params.id), agentId: req.user!.userId, deletedAt: null },
      include: { units: { orderBy: { createdAt: "asc" } } },
    })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }
    res.json({ property })
  } catch (error) {
    console.error("[USER]", "Own property detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/services", authenticate, async (req: Request, res: Response) => {
  const ok = await requireServiceProviderUser(req, res)
  if (!ok) return

  try {
    const services = await prisma.serviceListing.findMany({
      where: { userId: req.user!.userId, deletedAt: (req.query.deleted as string) === "1" ? { not: null } : null },
      orderBy: { createdAt: "desc" },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        extraCategories: {
          select: { category: { select: { id: true, name: true, slug: true } } },
        },
      },
    })

    const reviewCounts = await prisma.review.groupBy({
      by: ["targetId"],
      where: { targetType: "SERVICE_LISTING", targetId: { in: services.map((s) => s.id) } },
      _count: { targetId: true },
    })
    const countMap = new Map(reviewCounts.map((r) => [r.targetId, r._count.targetId]))

    res.json({ services: services.map((s) => ({ ...withCategories(s as unknown as { category: unknown; extraCategories: { category: unknown }[] }), reviewCount: countMap.get(s.id) ?? 0 })) })
  } catch (error) {
    console.error("[USER]", "Own services error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/services/:id", authenticate, async (req: Request, res: Response) => {
  const ok = await requireServiceProviderUser(req, res)
  if (!ok) return

  try {
    const service = await prisma.serviceListing.findFirst({
      where: { id: String(req.params.id), userId: req.user!.userId },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        extraCategories: {
          select: { category: { select: { id: true, name: true, slug: true } } },
        },
      },
    })
    if (!service) { res.status(404).json({ error: "Service listing not found" }); return }
    res.json({ service: withCategories(service as unknown as { category: unknown; extraCategories: { category: unknown }[] }) })
  } catch (error) {
    console.error("[USER]", "Own service detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/stats", authenticate, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const [totalListings, totalServices, unreadNotifications] = await Promise.all([
      prisma.property.count({ where: { agentId: userId, deletedAt: null } }),
      prisma.serviceListing.count({ where: { userId, status: { not: "INACTIVE" }, deletedAt: null } }),
      prisma.notification.count({ where: { userId, read: false } }),
    ])
    res.json({ stats: { totalListings, totalServices, unreadNotifications } })
  } catch (error) {
    console.error("[USER]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/user/badges — single personal call powering Navbar badges
// (unread notifications + favorites count) on every page load.
router.get("/badges", authenticate, async (req: Request, res: Response) => {
  try {
    if (req.user!.authMethod !== "user") {
      res.status(403).json({ error: "Badges require a member account" })
      return
    }
    const userId = req.user!.userId
    const [unreadNotifications, favoritesCount] = await Promise.all([
      prisma.notification.count({ where: { userId, read: false } }),
      prisma.favorite.count({ where: { userId } }),
    ])
    res.json({ unreadNotifications, favoritesCount })
  } catch (error) {
    console.error("[USER]", "Badges error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Merge a partial prefs body over the current prefs (unspecified cells stay).
function mergePrefs(current: NotificationPrefs, incoming: unknown): NotificationPrefs {
  const raw = typeof incoming === "object" && incoming !== null ? (incoming as Record<string, unknown>) : {}
  const channels = { ...current.channels }
  const ch = raw.channels
  if (typeof ch === "object" && ch !== null) {
    const c = ch as Record<string, unknown>
    for (const key of OUTBOUND_CHANNELS) {
      if (typeof c[key] === "boolean") channels[key] = c[key]
    }
  }
  const events = { ...current.events }
  const ev = raw.events
  if (typeof ev === "object" && ev !== null) {
    const e = ev as Record<string, unknown>
    for (const key of EVENT_GROUPS) {
      if (typeof e[key] === "boolean") events[key] = e[key]
    }
  }
  return { channels, events }
}

// GET /api/user/notification-prefs — the member's own outbound-channel model.
router.get("/notification-prefs", authenticate, async (req: Request, res: Response) => {
  try {
    if (req.user!.authMethod !== "user") {
      res.status(403).json({ error: "Notification preferences require a member account" })
      return
    }
    const prefs = await getUserNotificationPrefs(req.user!.userId)
    res.json({ prefs })
  } catch (error) {
    console.error("[USER]", "Prefs get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// PATCH /api/user/notification-prefs — merge-update (validated subset).
router.patch("/notification-prefs", authenticate, rateLimitMiddleware({ max: 20, windowMs: 60 * 60 * 1000, name: "notification-prefs" }), async (req: Request, res: Response) => {
  try {
    if (req.user!.authMethod !== "user") {
      res.status(403).json({ error: "Notification preferences require a member account" })
      return
    }
    const current = await getUserNotificationPrefs(req.user!.userId)
    const merged = mergePrefs(current, req.body?.prefs ?? req.body)
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { notificationPrefs: merged as unknown as never },
    })
    res.json({ prefs: merged })
  } catch (error) {
    console.error("[USER]", "Prefs update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/user/issues — Phase 2 (2026-09): the dashboard banner feed.
// Own account flags (blank contacts, pending reset, incomplete KYC) plus
// own properties/services with content flags (location/photos/pin).
router.get("/issues", authenticate, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, email: true, phone: true, mustChangePassword: true,
        kycStatus: true, accountStatus: true, role: true, companyName: true, category: true,
        properties: {
          where: { deletedAt: null },
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true, title: true, slug: true, images: true, coverImage: true,
            address: true, city: true, latitude: true, longitude: true,
          },
        },
        serviceListings: {
          orderBy: { createdAt: "desc" },
          take: 100,
          select: { id: true, title: true, images: true, city: true, location: true, category: { select: { type: true, name: true } } },
        },
      },
    })
    if (!user) {
      res.status(404).json({ error: "User not found" })
      return
    }

    const issues = userIssues(
      { id: user.id, email: user.email, phone: user.phone, mustChangePassword: user.mustChangePassword, kycStatus: user.kycStatus as string, accountStatus: user.accountStatus as string, role: (user as { role?: string }).role ?? null, companyName: (user as { companyName?: string | null }).companyName ?? null, category: (user as { category?: string | null }).category ?? null },
      "/dashboard/profile",
    )
    const listings = []
    for (const p of user.properties) {
      const lIssues = listingIssues(
        { id: p.id, address: p.address, city: p.city, images: p.images, coverImage: p.coverImage, latitude: p.latitude, longitude: p.longitude },
        `/dashboard/listings/${p.id}/edit`,
      )
      if (lIssues.length) listings.push({ kind: "property", id: p.id, title: p.title, slug: p.slug, issues: lIssues })
    }
    for (const s of user.serviceListings) {
      const lIssues = listingIssues(
        { id: s.id, address: s.location, city: s.city, images: s.images, coverImage: null, latitude: null, longitude: null, companyName: user.companyName ?? null, categoryType: s.category?.type ?? null, categoryName: s.category?.name ?? null },
        "/dashboard/services",
      )
      if (lIssues.length) listings.push({ kind: "service", id: s.id, title: s.title, slug: null, issues: lIssues })
    }

    res.json({ issues, listings, total: issues.length + listings.length })
  } catch (error) {
    console.error("[USER]", "Issues error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
