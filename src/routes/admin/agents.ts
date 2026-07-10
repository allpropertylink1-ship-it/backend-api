import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"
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

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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
        { agentCode: { contains: search, mode: "insensitive" } },
      ]
    }
    if (status) {
      where.status = status
    }
    const [agents, total] = await Promise.all([
      prisma.aplAgent.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        include: { _count: { select: { users: true } } },
      }),
      prisma.aplAgent.count({ where: where as any }),
    ])
    res.json({ agents, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone, commissionRate, commissionType, commissionCap } = req.body
    if (!fullName || !email || !phone) {
      res.status(400).json({ error: "fullName, email, and phone are required" }); return
    }
    const existing = await prisma.aplAgent.findUnique({ where: { email } })
    if (existing) {
      res.status(409).json({ error: "An APL Representative with this email already exists" }); return
    }
    const existingUser = await prisma.user.findUnique({ where: { email } })
    if (existingUser && existingUser.aplAgentId) {
      res.status(409).json({ error: "This email is already linked to an APL Representative" }); return
    }

    const count = await prisma.aplAgent.count()
    const agentCode = generateAgentCode(fullName, count)
    const nameParts = fullName.trim().split(/\s+/)
    const firstName = nameParts[0] || fullName
    const lastName = nameParts.slice(1).join(" ") || "."
    const generatedPassword = crypto.randomBytes(5).toString("hex")
    const agentPasswordHash = await bcrypt.hash(generatedPassword, 12)

    const result = await prisma.$transaction(async (tx) => {
      const agent = await tx.aplAgent.create({
        data: {
          fullName, email, phone, agentCode,
          passwordHash: agentPasswordHash,
          passwordChangedAt: new Date(),
          mustChangePassword: true,
          commissionRate: commissionRate !== undefined ? commissionRate : 0,
          commissionType: commissionType || "PERCENTAGE",
          commissionCap: commissionCap !== undefined ? commissionCap : null,
        },
        include: { _count: { select: { users: true } } },
      })

      if (existingUser) {
        await tx.user.update({
          where: { id: existingUser.id },
          data: { isAgent: true, aplAgentId: agent.id, accountStatus: "ACTIVE" },
        })
      } else {
        const userPasswordHash = await bcrypt.hash(generatedPassword, 12)
        await tx.user.create({
          data: {
            email, passwordHash: userPasswordHash, firstName, lastName,
            phone, role: "AGENT", isAgent: true, aplAgentId: agent.id,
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
        "Welcome to All Property Link - Your APL Representative Account",
        `
          <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
            <h2>Welcome to All Property Link</h2>
            <p>Your APL Representative account has been created.</p>
            <p style="margin-bottom:4px"><strong>Agent Code:</strong></p>
            <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold;text-align:center;letter-spacing:2px;font-family:monospace">${agentCode}</div>
            <p style="margin:16px 0 4px"><strong>Your temporary password:</strong></p>
            <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold;text-align:center;letter-spacing:2px;font-family:monospace">${generatedPassword}</div>
            <p style="margin-top:16px">Please log in at <a href="${FRONTEND_URL}/auth/login">${FRONTEND_URL}/auth/login</a> using the APL Representative tab. You will be required to set a new password on first login.</p>
            <p style="color:#6b7280;font-size:12px">All Property Link</p>
          </div>
        `,
      )
      if (!delivered) {
        emailStatus = "failed"
        console.error("[ADMIN/APL-AGENTS]", `Welcome email delivery failed for ${email} — RESEND_API_KEY may be missing or invalid`)
      }
    } catch (err) {
      emailStatus = "failed"
      console.error("[ADMIN/APL-AGENTS]", `Welcome email threw for ${email}:`, err instanceof Error ? err.message : err)
    }

    res.status(201).json({ agent: result, credentials: { email, password: generatedPassword }, emailStatus })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({
      where: { id: String(req.params.id) },
      include: {
        _count: { select: { users: true } },
        users: {
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, category: true, accountStatus: true, kycStatus: true, createdAt: true, _count: { select: { properties: true } } },
          orderBy: { createdAt: "desc" },
        },
      },
    })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }

    const [commissionCounts, commissionAgg, payoutsData] = await Promise.all([
      prisma.commission.groupBy({
        by: ["status"],
        where: { aplAgentId: agent.id },
        _count: true,
        _sum: { amount: true },
      }),
      prisma.commission.aggregate({
        where: { aplAgentId: agent.id, status: "PAID" },
        _sum: { amount: true },
      }),
      prisma.payout.findMany({
        where: { aplAgentId: agent.id },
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
    console.error("[ADMIN/APL-AGENTS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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
    const agent = await prisma.aplAgent.update({
      where: { id: String(req.params.id) },
      data,
      include: { _count: { select: { users: true } } },
    })
    res.json({ agent })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    await prisma.aplAgent.delete({ where: { id: String(req.params.id) } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/suspend", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }
    const updated = await prisma.aplAgent.update({
      where: { id: agent.id },
      data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: req.body.suspendedReason || null },
      include: { _count: { select: { users: true } } },
    })
    res.json({ agent: updated })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Suspend error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/reactivate", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }
    const updated = await prisma.aplAgent.update({
      where: { id: agent.id },
      data: { status: "ACTIVE", suspendedAt: null, suspendedReason: null },
      include: { _count: { select: { users: true } } },
    })
    res.json({ agent: updated })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Reactivate error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/reset-password", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);

    const agent = await prisma.aplAgent.findUnique({ where: { id } });
    if (!agent) {
      res.status(404).json({ error: "Agent not found" });
      return;
    }

    const targetEmail = agent.email;

    const tempPassword = crypto.randomBytes(4).toString("hex").toUpperCase();
    const hashed = await bcrypt.hash(tempPassword, 12);

    await prisma.aplAgent.update({
      where: { id },
      data: { passwordHash: hashed, passwordChangedAt: new Date(), mustChangePassword: true },
    });

    const user = await prisma.user.findFirst({ where: { aplAgentId: id } });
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
        "APL Representative - Password Reset",
        `
          <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
            <h2>APL Representative Password Reset</h2>
            <p>Your APL Representative account password has been reset by an administrator.</p>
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
        action: "AGENT_PASSWORD_RESET",
        entityType: "AplAgent",
        entityId: id,
        userId: req.user!.userId,
      },
    });

    res.json({ success: true, message: "Password reset email sent" });
  } catch (error) {
    console.error("[ADMIN] Reset agent password error:", error instanceof Error ? error.message : error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router
