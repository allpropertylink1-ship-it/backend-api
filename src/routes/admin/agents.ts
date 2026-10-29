import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { sendEmail } from "../../services/email"
import { config } from "../../config"
import { normalizeKenyanPhone, phoneLookupVariants } from "../../lib/phone"

const FRONTEND_URL = config.frontendUrl

const router = Router()

// Region vocabulary shared with PATCH /api/apl-agents/profile — keep in sync.
const KENYA_REGIONS = [
  "Nairobi", "Central", "Coast", "Eastern",
  "North-Eastern", "Nyanza", "Rift Valley", "Western",
] as const

function generateAgentCode(fullName: string, count: number): string {
  const first3 = fullName.split(" ")[0].substring(0, 3).toUpperCase()
  const seq = String(count + 1).padStart(3, "0")
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const yy = String(now.getFullYear()).slice(2)
  return `APL-${first3}-${seq}-${mm}/${yy}`
}

router.get("/", requireAdmin, requirePermission("agents", "read"), async (req: Request, res: Response) => {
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
    const agents = await prisma.aplAgent.findMany({
      where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
      include: { _count: { select: { users: true } } },
    })
    const agentsWithActivation = agents.map((a) => ({
      ...a, hasActivated: a.passwordHash !== null,
    }))
    const total = await prisma.aplAgent.count({ where: where as any })
    res.json({ agents: agentsWithActivation, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone } = req.body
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
    // Phone formats vary (+254... vs 07...); compare all stored shapes so a
    // rep's existing account is found instead of duplicated.
    const normPhone = normalizeKenyanPhone(phone)
    const existingPhoneUser = await prisma.user.findFirst({
      where: normPhone ? { phone: { in: phoneLookupVariants(normPhone) } } : { phone },
    })
    if (existingPhoneUser && existingPhoneUser.id !== existingUser?.id) {
      if (existingPhoneUser.aplAgentId || existingPhoneUser.deletedAt) {
        res.status(409).json({ error: "This phone number is already in use by another account" }); return
      }
    }

    const count = await prisma.aplAgent.count()
    const agentCode = generateAgentCode(fullName, count)
    const nameParts = fullName.trim().split(/\s+/)
    const firstName = nameParts[0] || fullName
    const lastName = nameParts.slice(1).join(" ") || "."

    const activationToken = crypto.randomBytes(32).toString("hex")
    const hashedToken = crypto.createHash("sha256").update(activationToken).digest("hex")

    const result = await prisma.$transaction(async (tx) => {
      const agent = await tx.aplAgent.create({
        data: {
          fullName, email, phone, agentCode,
          passwordChangedAt: new Date(),
        },
        include: { _count: { select: { users: true } } },
      })

      await tx.passwordResetToken.create({
        data: { email, token: hashedToken, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
      })

      // Invite hygiene: any older live invite for this email dies here, so
      // only the newest activation link works (covers re-created accounts).
      await tx.passwordResetToken.updateMany({
        where: { email, usedAt: null, expiresAt: { gt: new Date() }, NOT: { token: hashedToken } },
        data: { usedAt: new Date() },
      })

      if (existingUser) {
        await tx.user.update({
          where: { id: existingUser.id },
          data: { isAgent: true, aplAgentId: agent.id, accountStatus: "ACTIVE" },
        })
      } else if (existingPhoneUser) {
        await tx.user.update({
          where: { id: existingPhoneUser.id },
          data: { isAgent: true, aplAgentId: agent.id, accountStatus: "ACTIVE" },
        })
      } else {
        await tx.user.create({
          data: {
            email, firstName, lastName,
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
        "Activate Your APL Representative Account - All Property Link",
        `
          <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">
            <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Welcome to All Property Link</h2>
            <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Your APL Representative account has been created.</p>
            <p style="margin:0 0 4px;font-size:14px;color:#2D2A25"><strong>Your APL Representative Code:</strong></p>
            <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold;text-align:center;letter-spacing:2px;font-family:monospace;margin-bottom:20px">${agentCode}</div>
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
        console.error("[ADMIN/APL-AGENTS]", `Welcome email delivery failed for ${email}`)
      }
    } catch (err) {
      emailStatus = "failed"
      console.error("[ADMIN/APL-AGENTS]", `Welcome email threw for ${email}:`, err instanceof Error ? err.message : err)
    }

    res.status(201).json({ agent: result, credentials: { email, agentCode }, emailStatus })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("agents", "read"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({
      where: { id: String(req.params.id) },
      include: {
        _count: { select: { users: true } },
        users: {
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, category: true, accountStatus: true, kycStatus: true, createdAt: true, _count: { select: { properties: true } }, properties: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, title: true, slug: true, price: true, currency: true, propertyType: true, moderationStatus: true, city: true, createdAt: true, coverImage: true, images: true, hasMultipleUnits: true, units: { select: { id: true } } } } },
          orderBy: { createdAt: "desc" },
        },
      },
    })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }

    res.json({ agent })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone, regions, specificArea } = req.body
    if (!fullName && !email && !phone && regions === undefined && specificArea === undefined) {
      res.status(400).json({ error: "At least one field must be provided" }); return
    }
    const data: Record<string, unknown> = {}
    if (fullName) data.fullName = fullName
    if (email) data.email = email
    if (phone) data.phone = phone
    // Coverage fields (admin detail "Cities Covered" editor). Same region
    // vocabulary as PATCH /api/apl-agents/profile.
    if (regions !== undefined) {
      if (!Array.isArray(regions)) {
        res.status(400).json({ error: "regions must be an array" }); return
      }
      const invalid = (regions as string[]).filter((r) => !KENYA_REGIONS.includes(r as any))
      if (invalid.length > 0) {
        res.status(400).json({ error: `Invalid regions: ${invalid.join(", ")}` }); return
      }
      data.regions = [...new Set(regions as string[])]
    }
    if (specificArea !== undefined) {
      const trimmed = typeof specificArea === "string" ? specificArea.trim() : ""
      data.specificArea = trimmed || null
    }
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

router.delete("/:id", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }
    // Deleting a rep cascades to their claims/disputes — refuse while financial
    // history exists. Suspend instead; finance keeps its records.
    const [claimCount, disputeCount] = await Promise.all([
      prisma.paymentClaim.count({ where: { aplAgentId: agent.id } }),
      prisma.dispute.count({ where: { aplAgentId: agent.id } }),
    ])
    if (claimCount > 0 || disputeCount > 0) {
      res.status(409).json({ error: `Cannot delete: this representative has ${claimCount} claim(s) and ${disputeCount} dispute(s). Suspend instead to preserve history.` }); return
    }
    await prisma.aplAgent.delete({ where: { id: String(req.params.id) } })
    await prisma.auditLog.create({ data: { action: "DELETE", entityType: "APL_AGENT", entityId: String(req.params.id), newData: { deletedBy: req.adminId, deletedByEmail: req.adminEmail, name: agent.fullName } } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/suspend", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }
    const updated = await prisma.aplAgent.update({
      where: { id: agent.id },
      data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: req.body.suspendedReason || null },
      include: { _count: { select: { users: true } } },
    })
    await prisma.auditLog.create({ data: { action: "SUSPEND", entityType: "APL_AGENT", entityId: agent.id, newData: { suspendedBy: req.adminId, suspendedByEmail: req.adminEmail, suspendedReason: req.body.suspendedReason || null } } })
    res.json({ agent: updated })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Suspend error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/reactivate", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const agent = await prisma.aplAgent.findUnique({ where: { id: String(req.params.id) } })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }
    const updated = await prisma.aplAgent.update({
      where: { id: agent.id },
      data: { status: "ACTIVE", suspendedAt: null, suspendedReason: null },
      include: { _count: { select: { users: true } } },
    })
    await prisma.auditLog.create({ data: { action: "REACTIVATE", entityType: "APL_AGENT", entityId: agent.id, newData: { reactivatedBy: req.adminId, reactivatedByEmail: req.adminEmail } } })
    res.json({ agent: updated })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Reactivate error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/reset-password", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);

    const agent = await prisma.aplAgent.findUnique({ where: { id } });
    if (!agent) {
      res.status(404).json({ error: "APL Representative not found" });
      return;
    }

    const targetEmail = agent.email;

    const tempPassword = crypto.randomBytes(12).toString("hex").toUpperCase();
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
          <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">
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
        newData: { adminId: req.adminId, adminEmail: req.adminEmail },
      },
    });

    res.json({ success: true, message: "Password reset email sent" });
  } catch (error) {
    console.error("[ADMIN] Reset agent password error:", error instanceof Error ? error.message : error);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/:id/change-email", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const { newEmail } = req.body
    if (!newEmail || typeof newEmail !== "string") {
      res.status(400).json({ error: "newEmail is required" }); return
    }
    const trimmed = newEmail.trim().toLowerCase()

    const agent = await prisma.aplAgent.findUnique({ where: { id } })
    if (!agent) {
      res.status(404).json({ error: "APL Representative not found" }); return
    }
    if (trimmed === agent.email.toLowerCase()) {
      res.status(400).json({ error: "New email is the same as the current email" }); return
    }

    const existing = await prisma.aplAgent.findUnique({ where: { email: trimmed } })
    if (existing) {
      res.status(409).json({ error: "Another APL Representative already uses this email" }); return
    }

    const token = crypto.randomBytes(32).toString("hex")
    const hashedToken = crypto.createHash("sha256").update(token).digest("hex")

    await prisma.aplAgent.update({
      where: { id },
      data: {
        pendingEmail: trimmed,
        emailChangeToken: hashedToken,
        emailChangeTokenExpiry: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    const verifyUrl = `${config.adminUrl}/login/verify-email-change?token=${token}`

    await sendEmail(
      trimmed,
      "Verify your new email - All Property Link",
      `
        <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">
          <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Email Change Request</h2>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">An administrator requested to change the email on your APL Representative account to this address.</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Click the button below to verify this email and set a new password for your account.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
            <tr><td style="background:#D49A44;border-radius:6px;padding:12px 24px">
              <a href="${verifyUrl}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">Verify Email & Set Password</a>
            </td></tr>
          </table>
          <p style="margin:0 0 8px;font-size:13px;color:#75716B">This link expires in 7 days.</p>
          <p style="margin:0;font-size:13px;color:#75716B">If you didn't request this change, please contact support immediately.</p>
        </div>
      `,
    )

    await sendEmail(
      agent.email,
      "Alert: Your APL Representative email is being changed - All Property Link",
      `
        <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">
          <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Email Change Notification</h2>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">An administrator has requested to change the email on your APL Representative account from <strong>${agent.email}</strong> to <strong>${trimmed}</strong>.</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">If you did not authorize this change, please contact support immediately.</p>
          <p style="margin:0;font-size:13px;color:#75716B">All Property Link</p>
        </div>
      `,
    )

    await prisma.auditLog.create({
      data: {
        action: "AGENT_EMAIL_CHANGE_INITIATED",
        entityType: "AplAgent",
        entityId: id,
        oldData: { email: agent.email },
        newData: { pendingEmail: trimmed, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })

    res.json({ success: true, message: "Verification email sent to the new address. A notification was sent to the current address." })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Change email error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/resend-invite", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const agent = await prisma.aplAgent.findUnique({ where: { id } })
    if (!agent) {
      res.status(404).json({ error: "APL Representative not found" }); return
    }
    if (agent.passwordHash) {
      res.status(400).json({ error: "This representative has already activated their account" }); return
    }

    const activationToken = crypto.randomBytes(32).toString("hex")
    const hashedToken = crypto.createHash("sha256").update(activationToken).digest("hex")

    // Invite hygiene: kill older live invites so only the newest link works.
    await prisma.passwordResetToken.updateMany({
      where: { email: agent.email, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    })

    await prisma.passwordResetToken.create({
      data: { email: agent.email, token: hashedToken, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    })

    let emailStatus = "sent"
    try {
      const delivered = await sendEmail(
        agent.email,
        "Invitation Reminder: Activate Your APL Representative Account - All Property Link",
        `
          <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto">
            <h2 style="margin:0 0 12px;font-size:18px;font-weight:600;color:#286255">Welcome to All Property Link</h2>
            <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Your APL Representative account has been created. Please activate it to get started.</p>
            <p style="margin:0 0 4px;font-size:14px;color:#2D2A25"><strong>Your APL Representative Code:</strong></p>
            <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold;text-align:center;letter-spacing:2px;font-family:monospace;margin-bottom:20px">${agent.agentCode}</div>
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
        console.error("[ADMIN/APL-AGENTS]", `Resend invite email delivery failed for ${agent.email}`)
      }
    } catch (err) {
      emailStatus = "failed"
      console.error("[ADMIN/APL-AGENTS]", `Resend invite email threw for ${agent.email}:`, err instanceof Error ? err.message : err)
    }

    res.json({ success: true, message: "Invitation email resent", emailStatus })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Resend invite error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("agents", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "delete": {
        const linkedClaims = await prisma.paymentClaim.count({ where: { aplAgentId: { in: ids } } })
        const linkedDisputes = await prisma.dispute.count({ where: { aplAgentId: { in: ids } } })
        if (linkedClaims > 0 || linkedDisputes > 0) {
          res.status(409).json({ error: `Cannot delete: selected representatives hold ${linkedClaims} claim(s) and ${linkedDisputes} dispute(s). Suspend instead to preserve history.` }); return
        }
        await prisma.aplAgent.deleteMany({ where: { id: { in: ids } } })
        await prisma.auditLog.create({ data: { action: "BULK_DELETE", entityType: "APL_AGENT", entityId: ids.join(","), newData: { deletedBy: req.adminId, deletedByEmail: req.adminEmail, count: ids.length } } })
        break
      }
      case "suspend":
        await prisma.aplAgent.updateMany({ where: { id: { in: ids } }, data: { status: "SUSPENDED", suspendedAt: new Date() } })
        await prisma.auditLog.create({ data: { action: "BULK_SUSPEND", entityType: "APL_AGENT", entityId: ids.join(","), newData: { suspendedBy: req.adminId, suspendedByEmail: req.adminEmail, count: ids.length } } })
        break
      case "reactivate":
        await prisma.aplAgent.updateMany({ where: { id: { in: ids } }, data: { status: "ACTIVE", suspendedAt: null, suspendedReason: null } })
        await prisma.auditLog.create({ data: { action: "BULK_REACTIVATE", entityType: "APL_AGENT", entityId: ids.join(","), newData: { reactivatedBy: req.adminId, reactivatedByEmail: req.adminEmail, count: ids.length } } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/APL-AGENTS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
