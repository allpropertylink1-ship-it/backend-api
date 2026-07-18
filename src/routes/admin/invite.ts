import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { config } from "../../config"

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

    res.status(201).json({
      success: true,
      message: "Admin invited successfully",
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
