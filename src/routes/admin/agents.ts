import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { sendEmail } from "../../services/email"
import { config } from "../../config"

const FRONTEND_URL = config.frontendUrl

const router = Router()

function generateAgentCode(fullName: string, count: number): string {
  const first3 = fullName.split(" ")[0].substring(0, 3).toUpperCase()
  const seq = String(count + 1).padStart(3, "0")
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const yy = String(now.getFullYear()).slice(2)
  return `APL-${first3}-${seq}-${mm}/${yy}`
}

router.get("/", requireAdmin, async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
    const where: Record<string, unknown> = {}
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { partnerCode: { contains: search, mode: "insensitive" } },
      ]
    }
    if (status) {
      where.status = status
    }
    const [agents, total] = await Promise.all([
      prisma.referralPartner.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        include: { _count: { select: { users: true } } },
      }),
      prisma.referralPartner.count({ where: where as any }),
    ])
    res.json({ agents, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone, commissionRate, commissionType, commissionCap } = req.body
    if (!fullName || !email || !phone) {
      res.status(400).json({ error: "fullName, email, and phone are required" }); return
    }
    const existing = await prisma.referralPartner.findUnique({ where: { email } })
    if (existing) {
      res.status(409).json({ error: "An Referral Partner with this email already exists" }); return
    }
    const existingUser = await prisma.user.findUnique({ where: { email } })
    if (existingUser && existingUser.referralPartnerId) {
      res.status(409).json({ error: "This email is already linked to an Referral Partner" }); return
    }

    const count = await prisma.referralPartner.count()
    const partnerCode = generateAgentCode(fullName, count)
    const nameParts = fullName.trim().split(/\s+/)
    const firstName = nameParts[0] || fullName
    const lastName = nameParts.slice(1).join(" ") || "."

    const activationToken = crypto.randomBytes(32).toString("hex")
    const hashedToken = crypto.createHash("sha256").update(activationToken).digest("hex")

    const result = await prisma.$transaction(async (tx) => {
      const agent = await tx.referralPartner.create({
        data: {
          fullName, email, phone, partnerCode,
          passwordChangedAt: new Date(),
          commissionRate: commissionRate !== undefined ? commissionRate : 0,
          commissionType: commissionType || "PERCENTAGE",
          commissionCap: commissionCap !== undefined ? commissionCap : null,
        },
        include: { _count: { select: { users: true } } },
      })

      await tx.passwordResetToken.create({
        data: { email, token: hashedToken, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
      })

      if (existingUser) {
        await tx.user.update({
          where: { id: existingUser.id },
          data: { isAgent: true, referralPartnerId: agent.id, accountStatus: "ACTIVE" },
        })
      } else {
        await tx.user.create({
          data: {
            email, firstName, lastName,
            phone, role: "AGENT", isAgent: true, referralPartnerId: agent.id,
            accountStatus: "ACTIVE",
          },
        })
      }

      return agent
    })

    let emailStatus = "sent"
    try {
      const delivered = await sendEmail(
        email,
        "Activate Your Referral Partner Account - All Property Link",
        `
          <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
            <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Welcome to All Property Link</h2>
            <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Your Referral Partner account has been created.</p>
            <p style="margin:0 0 4px;font-size:14px;color:#2D2A25"><strong>Your Agent Code:</strong></p>
            <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold;text-align:center;letter-spacing:2px;font-family:monospace;margin-bottom:20px">${partnerCode}</div>
            <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to set your password and activate your account.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
              <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
                <a href="${FRONTEND_URL}/auth/agent-activate?token=${activationToken}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Activate Account</a>
              </td></tr>
            </table>
            <p style="margin:0;font-size:13px;color:#75716B">This link expires in 7 days. If you didn't request this, please ignore this email.</p>
          </div>
        `,
      )
      if (!delivered) {
        emailStatus = "failed"
        console.error("[ADMIN/REFERRAL-PARTNERS]", `Welcome email delivery failed for ${email}`)
      }
    } catch (err) {
      emailStatus = "failed"
      console.error("[ADMIN/REFERRAL-PARTNERS]", `Welcome email threw for ${email}:`, err instanceof Error ? err.message : err)
    }

    res.status(201).json({ agent: result, credentials: { email, partnerCode }, emailStatus })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const agent = await prisma.referralPartner.findUnique({
      where: { id: String(req.params.id) },
      include: {
        _count: { select: { users: true } },
        users: {
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, category: true, accountStatus: true, kycStatus: true, createdAt: true, _count: { select: { properties: true } } },
          orderBy: { createdAt: "desc" },
        },
      },
    })
    if (!agent) { res.status(404).json({ error: "Referral Partner not found" }); return }

    const [commissionCounts, commissionAgg, payoutsData] = await Promise.all([
      prisma.commission.groupBy({
        by: ["status"],
        where: { referralPartnerId: agent.id },
        _count: true,
        _sum: { amount: true },
      }),
      prisma.commission.aggregate({
        where: { referralPartnerId: agent.id, status: "PAID" },
        _sum: { amount: true },
      }),
      prisma.payout.findMany({
        where: { referralPartnerId: agent.id },
        select: { amount: true, status: true },
      }),
    ])

    const totalCommissions = commissionCounts.reduce((s, c) => s + c._count, 0)
    const pendingCommissions = commissionCounts.find(c => c.status === "PENDING")?._count || 0
    const paidCommissions = commissionCounts.find(c => c.status === "PAID")?._count || 0
    const totalPaidAmount = commissionAgg._sum.amount || 0

    const payoutPendingCount = payoutsData.filter(p => p.status === "PENDING").length
    const payoutPaidCount = payoutsData.filter(p => p.status === "PAID").length
    const totalPayoutPaidAmount = payoutsData.filter(p => p.status === "PAID").reduce((s, p) => s + Number(p.amount), 0)

    res.json({ agent: {
      ...agent,
      _commissionCounts: { total: totalCommissions, pending: pendingCommissions, paid: paidCommissions, totalPaid: totalPaidAmount },
      _payoutCounts: { pending: payoutPendingCount, paid: payoutPaidCount, totalPaidAmount: totalPayoutPaidAmount },
    } })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone, commissionRate, commissionType, commissionCap } = req.body
    if (!fullName && !email && !phone && commissionRate === undefined && commissionType === undefined && commissionCap === undefined) {
      res.status(400).json({ error: "At least one field must be provided" }); return
    }
    const data: Record<string, unknown> = {}
    if (fullName) data.fullName = fullName
    if (email) data.email = email
    if (phone) data.phone = phone
    if (commissionRate !== undefined) data.commissionRate = commissionRate
    if (commissionType) data.commissionType = commissionType
    if (commissionCap !== undefined) data.commissionCap = commissionCap
    const agent = await prisma.referralPartner.update({
      where: { id: String(req.params.id) },
      data,
      include: { _count: { select: { users: true } } },
    })
    res.json({ agent })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    await prisma.referralPartner.delete({ where: { id: String(req.params.id) } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/suspend", requireAdmin, async (req: Request, res: Response) => {
  try {
    const agent = await prisma.referralPartner.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "Referral Partner not found" }); return }
    const updated = await prisma.referralPartner.update({
      where: { id: agent.id },
      data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: req.body.suspendedReason || null },
      include: { _count: { select: { users: true } } },
    })
    res.json({ agent: updated })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "Suspend error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/reactivate", requireAdmin, async (req: Request, res: Response) => {
  try {
    const agent = await prisma.referralPartner.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "Referral Partner not found" }); return }
    const updated = await prisma.referralPartner.update({
      where: { id: agent.id },
      data: { status: "ACTIVE", suspendedAt: null, suspendedReason: null },
      include: { _count: { select: { users: true } } },
    })
    res.json({ agent: updated })
  } catch (error) {
    console.error("[ADMIN/REFERRAL-PARTNERS]", "Reactivate error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/reset-password", requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);

    const agent = await prisma.referralPartner.findUnique({ where: { id } });
    if (!agent) {
      res.status(404).json({ error: "Agent not found" });
      return;
    }

    const targetEmail = agent.email;

    const tempPassword = crypto.randomBytes(4).toString("hex").toUpperCase();
    const hashed = await bcrypt.hash(tempPassword, 12);

    await prisma.referralPartner.update({
      where: { id },
      data: { passwordHash: hashed, passwordChangedAt: new Date(), mustChangePassword: true },
    });

    const user = await prisma.user.findFirst({ where: { referralPartnerId: id } });
    if (user) {
      const userHash = await bcrypt.hash(tempPassword, 12);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: userHash },
      });
    }

    try {
      await sendEmail(
        targetEmail,
        "Referral Partner - Password Reset",
        `
          <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
            <h2>Referral Partner Password Reset</h2>
            <p>Your Referral Partner account password has been reset by an administrator.</p>
            <p>Your temporary password is:</p>
            <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold;text-align:center;letter-spacing:2px;font-family:monospace">${tempPassword}</div>
            <p style="margin-top:16px">Please log in and change your password immediately.</p>
            <p style="color:#6b7280;font-size:12px">All Property Link</p>
          </div>
        `,
      );
    } catch {
      // email failure is non-fatal
    }

    await prisma.auditLog.create({
      data: {
        action: "PARTNER_PASSWORD_RESET",
        entityType: "ReferralPartner",
        entityId: id,
        newData: { adminId: req.adminId, adminEmail: req.adminEmail },
      },
    });

    res.json({ success: true, message: "Password reset email sent" });
  } catch (error) {
    console.error("[ADMIN] Reset agent password error:", error instanceof Error ? error.message : error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router
