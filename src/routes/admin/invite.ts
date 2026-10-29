import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { config } from "../../config"
import { sendEmail } from "../../services/email"

const router = Router()

router.post("/", requireAdmin, async (req: Request, res: Response) => {
  try {
    if (req.adminRole !== "SUPER_ADMIN") {
      res.status(403).json({ error: "Only super admins can invite new admins" })
      return
    }

    const { email, fullName, permissions } = req.body

    if (!email || !fullName) {
      res.status(400).json({ error: "Email and fullName are required" })
      return
    }

    const existing = await prisma.admin.findUnique({ where: { email } })
    if (existing) {
      res.status(409).json({ error: "An admin with this email already exists" })
      return
    }

    const tempPassword = crypto.randomBytes(8).toString("hex")
    const passwordHash = await bcrypt.hash(tempPassword, 12)

    const perms = permissions || {}

    await prisma.admin.create({
      data: {
        email,
        fullName,
        passwordHash,
        role: "ADMIN",
        permissions: perms,
      },
    })

    await sendEmail(
      email,
      "You've been invited to the All Property Link admin panel",
      `
        <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
          <div style="text-align:center;margin-bottom:24px">
            <div style="font-size:28px;font-weight:700;color:#D49A44">All Property Link</div>
            <div style="color:#A0896D;font-size:14px">Admin Panel Invitation</div>
          </div>
          <div style="background:#FAF7F2;border-radius:12px;padding:24px">
            <p style="margin:0 0 12px;font-size:15px;color:#2D2A25">Hi <strong>${fullName}</strong>,</p>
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
      `
    )

    res.status(201).json({
      success: true,
      message: "Admin invited successfully. An email has been sent with login instructions.",
      admin: { email, fullName, role: "ADMIN" },
      tempPassword: config.isProduction ? undefined : tempPassword,
    })
  } catch (error) {
    console.error("[ADMIN/INVITE]", error)
    res.status(500).json({ error: "Failed to invite admin" })
  }
})

router.get("/permissions", requireAdmin, async (_req: Request, res: Response) => {
  const { PERMISSION_SECTIONS } = require("../../lib/permissions")
  res.json({ sections: PERMISSION_SECTIONS })
})

export default router
