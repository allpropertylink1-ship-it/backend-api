import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
    const unreadCount = await prisma.notification.count({
      where: { userId: req.user!.userId, read: false },
    })
    res.json({ notifications, unreadCount })
  } catch (error) {
    console.error("[NOTIFICATIONS]", "Notifications list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/", authenticate, async (req: Request, res: Response) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.userId, read: false },
      data: { read: true },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[NOTIFICATIONS]", "Notifications mark all read error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const notification = await prisma.notification.updateMany({
      where: { id: String(req.params.id), userId: req.user!.userId },
      data: { read: true },
    })
    res.json({ notification })
  } catch (error) {
    console.error("[NOTIFICATIONS]", "Notification update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
