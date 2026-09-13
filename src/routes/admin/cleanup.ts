import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

interface CleanupResult {
  deleted: Record<string, number>
  kept: string[]
}

router.post("/", requireAdmin, (req, res, next) => { if (req.adminRole !== "SUPER_ADMIN") { res.status(403).json({ error: "Only super admins can run cleanup" }); return }; next() }, async (_req: Request, res: Response) => {
  try {
    const result: CleanupResult = { deleted: {}, kept: [] }

    // Delete order: children first, then parents (respecting FK constraints)

    // 1. OtpToken (no FK to User)
    result.deleted.otpTokens = (await prisma.otpToken.deleteMany()).count

    // 2. MagicLinkToken (no FK to User)
    result.deleted.magicLinkTokens = (await prisma.magicLinkToken.deleteMany()).count

    // 3. PasswordResetToken (no FK to User)
    result.deleted.passwordResetTokens = (await prisma.passwordResetToken.deleteMany()).count

    // 4. PdfFile (FK to User)
    result.deleted.pdfFiles = (await prisma.pdfFile.deleteMany()).count

    // 5. Notification (FK to User)
    result.deleted.notifications = (await prisma.notification.deleteMany()).count

    // 6. Review (FK to User)
    result.deleted.reviews = (await prisma.review.deleteMany()).count

    // 7. Session (FK to User)
    result.deleted.sessions = (await prisma.session.deleteMany()).count

    // 8. Account (FK to User)
    result.deleted.accounts = (await prisma.account.deleteMany()).count

    // 9. RefreshToken (FK to User)
    result.deleted.refreshTokens = (await prisma.refreshToken.deleteMany()).count

    // 10. CsrfToken (FK to User/Admin)
    result.deleted.csrfTokens = (await prisma.csrfToken.deleteMany()).count

    // 11. AuditLog (FK to User)
    result.deleted.auditLogs = (await prisma.auditLog.deleteMany()).count

    // 11b. ContactMessage (no FK — contact inbox)
    result.deleted.contactMessages = (await prisma.contactMessage.deleteMany()).count

    // 12. Dispute (FK to AplAgent, PaymentClaim)
    result.deleted.disputes = (await prisma.dispute.deleteMany()).count

    // 13. PaymentClaim (FK to AplAgent, Property)
    result.deleted.paymentClaims = (await prisma.paymentClaim.deleteMany()).count

    // 14. ServiceListing (FK to User, ServiceCategory)
    result.deleted.serviceListings = (await prisma.serviceListing.deleteMany()).count

    // 15. KycDocument (FK to User)
    result.deleted.kycDocuments = (await prisma.kycDocument.deleteMany()).count

    // 16. Property (FK to User)
    result.deleted.properties = (await prisma.property.deleteMany()).count

    // 17. User (keep only admins — admin accounts are in 'admins' table, not 'users')
    const adminUser = await prisma.user.findFirst({ where: { email: "allpropertylink1@gmail.com" } })
    const adminUserId = adminUser?.id
    if (adminUserId) {
      result.deleted.users = (await prisma.user.deleteMany({ where: { id: { not: adminUserId } } })).count
      result.kept.push("admin@allpropertylink.com user account")
    } else {
      result.deleted.users = (await prisma.user.deleteMany()).count
    }

    // 18. AplAgent — keep them (APL reps are separate from users)
    result.kept.push("all APL representatives (apl_agents)")

    // Tables we keep untouched
    result.kept.push("admins (admin accounts)")
    result.kept.push("service_categories")
    result.kept.push("platform_settings")

    res.json({ success: true, result })
  } catch (error: any) {
    console.error("Cleanup failed:", error)
    res.status(500).json({ error: error.message })
  }
})

export default router
