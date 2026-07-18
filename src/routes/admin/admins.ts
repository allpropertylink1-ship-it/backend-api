import { Router, Request, Response, NextFunction } from "express"
import bcrypt from "bcryptjs"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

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
    const admins = await prisma.admin.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, fullName: true, role: true, permissions: true, createdAt: true, updatedAt: true },
    })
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
    await prisma.admin.update({ where: { id: String(req.params.id) }, data })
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
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/ADMINS]", "Delete error:", error instanceof Error ? error.message : error)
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
