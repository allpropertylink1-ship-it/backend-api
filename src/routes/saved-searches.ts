import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    const searches = await prisma.savedSearch.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: "desc" },
    })
    res.json({ searches })
  } catch (error) {
    console.error("[SAVED_SEARCHES]", "Saved searches list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", authenticate, async (req: Request, res: Response) => {
  try {
    const { name, filters } = req.body
    if (!name || !filters) {
      res.status(400).json({ error: "name and filters required" })
      return
    }
    const search = await prisma.savedSearch.create({
      data: { userId: req.user!.userId, name, filters },
    })
    res.status(201).json({ search })
  } catch (error) {
    console.error("[SAVED_SEARCHES]", "Saved search create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    await prisma.savedSearch.deleteMany({
      where: { id: String(req.params.id), userId: req.user!.userId },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[SAVED_SEARCHES]", "Saved search delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
