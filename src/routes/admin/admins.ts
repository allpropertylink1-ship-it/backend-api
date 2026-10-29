import { Router, Request, Response, NextFunction } from "express"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { sendEmail } from "../../services/email"
import { config } from "../../config"
import { auditLogStore } from "../../lib/audit"

const router = Router()

router.use(requireAdmin)

router.use((req: Request, res: Response, next: NextFunction) => {
  if (req.adminRole !== "SUPER_ADMIN") {
    res.status(403).json({ error: "Only super admins can manage admin accounts" })
    return
  }
  next()
})

router.get("/", async (_req: Request, res: Response) => {
  try {
    const raw = await prisma.admin.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, fullName: true, role: true, permissions: true, createdAt: true, updatedAt: true, lastLogin: true },
    })
    const admins = raw.map((a) => ({ ...a, hasActivated: a.lastLogin !== null }))
    res.json({ admins })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", async (req: Request, res: Response) => {
  try {
    const { email, fullName, password, role, permissions } = req.body as {
      email?: string; fullName?: string; password?: string; role?: string; permissions?: Record<string, { read: boolean; write: boolean }>
    }
    if (!email || !fullName || !password) {
      res.status(400).json({ error: "email, fullName, and password are required" })
      return
    }
    if (password.length < 8) {
      res.status(400).json({ error: "Password must be at least 8 characters" })
      return
    }
    const existing = await prisma.admin.findUnique({ where: { email } })
    if (existing) {
      res.status(409).json({ error: "An admin with this email already exists" })
      return
    }
    const passwordHash = await bcrypt.hash(password, 12)
    const admin = await prisma.admin.create({
      data: { email, fullName, passwordHash, role: role || "ADMIN", permissions: permissions || {} },
      select: { id: true, email: true, fullName: true, role: true, permissions: true, createdAt: true },
    })
    try {
      await auditLogStore.create({
        action: "CREATE_ADMIN",
        entityType: "ADMIN",
        entityId: admin.id,
        newData: { email: admin.email, fullName: admin.fullName, role: admin.role, createdBy: req.adminId, createdByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }
    res.status(201).json({ admin })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {}
    if (req.body.fullName) data.fullName = req.body.fullName
    if (req.body.email) data.email = req.body.email
    if (req.body.password) {
      if (String(req.body.password).length < 8) {
        res.status(400).json({ error: "Password must be at least 8 characters" })
        return
      }
      data.passwordHash = await bcrypt.hash(String(req.body.password), 12)
    }
    if (req.body.role) data.role = req.body.role
    if (req.body.permissions) data.permissions = req.body.permissions
    const previous = await prisma.admin.findUnique({ where: { id: String(req.params.id) }, select: { email: true, fullName: true, role: true } })
    await prisma.admin.update({ where: { id: String(req.params.id) }, data })
    try {
      await auditLogStore.create({
        action: "UPDATE_ADMIN",
        entityType: "ADMIN",
        entityId: String(req.params.id),
        oldData: previous ? { email: previous.email, fullName: previous.fullName, role: previous.role } : undefined,
        newData: { updates: Object.keys(data), updatedBy: req.adminId, updatedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", async (req: Request, res: Response) => {
  try {
    if (req.adminId === String(req.params.id)) {
      res.status(400).json({ error: "You cannot delete your own admin account" })
      return
    }
    const admin = await prisma.admin.findUnique({ where: { id: String(req.params.id) } })
    if (!admin) { res.status(404).json({ error: "Admin not found" }); return }
    await prisma.admin.delete({ where: { id: String(req.params.id) } })
    try {
      await auditLogStore.create({
        action: "DELETE_ADMIN",
        entityType: "ADMIN",
        entityId: String(req.params.id),
        oldData: { email: admin.email, fullName: admin.fullName, role: admin.role },
        newData: { deletedBy: req.adminId, deletedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/resend-invite", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const admin = await prisma.admin.findUnique({ where: { id } })
    if (!admin) {
      res.status(404).json({ error: "Admin not found" }); return
    }

    const tempPassword = crypto.randomBytes(8).toString("hex")
    const passwordHash = await bcrypt.hash(tempPassword, 12)

    await prisma.admin.update({
      where: { id },
      data: { passwordHash, lastLogin: null },
    })

    const delivered = await sendEmail(
      admin.email,
      "Invitation Reminder: Admin Panel Access - All Property Link",
      `
        <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
          <div style="text-align:center;margin-bottom:24px">
            <div style="font-size:28px;font-weight:700;color:#D49A44">All Property Link</div>
            <div style="color:#A0896D;font-size:14px">Admin Panel Invitation</div>
          </div>
          <div style="background:#FAF7F2;border-radius:12px;padding:24px">
            <p style="margin:0 0 12px;font-size:15px;color:#2D2A25">Hi <strong>${admin.fullName}</strong>,</p>
            <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#4A4540">You've been invited to manage the <strong>All Property Link</strong> platform. Use the credentials below to sign in.</p>
            <div style="background:#FFFFFF;border-radius:8px;padding:16px;margin:0 0 16px">
              <p style="margin:0 0 6px;font-size:13px;color:#A0896D">Temporary Password</p>
              <p style="margin:0;font-size:18px;font-weight:600;color:#2D2A25;font-family:monospace">${tempPassword}</p>
            </div>
            <p style="margin:0 0 8px;font-size:13px;color:#A0896D">Sign in at:</p>
            <a href="${config.adminUrl}/login" style="display:inline-block;background:#D49A44;color:#FFFFFF;text-decoration:none;padding:10px 24px;border-radius:8px;font-size:14px;font-weight:600">Go to Admin Panel</a>
            <p style="margin:16px 0 0;font-size:12px;color:#A0896D;line-height:1.4">For security, you'll be asked to change this password after your first login. If you didn't expect this invitation, please ignore this email.</p>
          </div>
        </div>
      `,
    )

    try {
      await auditLogStore.create({
        action: "RESEND_ADMIN_INVITE",
        entityType: "ADMIN",
        entityId: id,
        newData: { email: admin.email, emailStatus: delivered ? "sent" : "failed", invitedBy: req.adminId, invitedByEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({
      success: true,
      message: "Invitation email resent",
      emailStatus: delivered ? "sent" : "failed",
      tempPassword: config.isProduction ? undefined : tempPassword,
    })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "Resend invite error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "delete":
        const filtered = ids.filter(id => id !== req.adminId)
        if (filtered.length === 0) {
          res.status(400).json({ error: "You cannot delete your own admin account" })
          return
        }
        if (filtered.length < ids.length) {
          console.warn("[ADMIN/ADMINS]", "Admin attempted self-deletion in bulk — skipped self")
        }
        await prisma.admin.deleteMany({ where: { id: { in: filtered } } })
        try {
          await auditLogStore.create({
            action: "BULK_ADMIN_ACTION",
            entityType: "ADMIN",
            entityId: filtered.join(","),
            newData: { action, count: filtered.length, deletedBy: req.adminId, deletedByEmail: req.adminEmail },
            adminId: req.adminId,
            ipAddress: req.ip,
          })
        } catch {
          // audit must never fail the request
        }
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
