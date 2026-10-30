import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { rateLimitMiddleware } from "../middleware/rate-limit"

const router = Router()

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** POST /api/newsletter/subscribe — public newsletter signup */
router.post("/subscribe", rateLimitMiddleware({ max: 10, windowMs: 60000, name: "newsletter-subscribe" }), async (req: Request, res: Response) => {
  try {
    const { email } = req.body

    if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ error: "A valid email address is required" })
      return
    }

    const normalized = email.trim().toLowerCase()

    const existing = await prisma.newsletterSignup.findUnique({ where: { email: normalized } })
    if (existing) {
      if (existing.unsubscribedAt !== null) {
        // Re-subscribe after unsubscribing
        await prisma.newsletterSignup.update({
          where: { email: normalized },
          data: { unsubscribedAt: null },
        })
        res.json({ message: "You're back on the list" })
      } else {
        res.status(409).json({ error: "You're already subscribed" })
      }
      return
    }

    await prisma.newsletterSignup.create({
      data: { email: normalized, source: "blog" },
    })

    res.status(201).json({ message: "Thanks for subscribing" })
  } catch (error) {
    console.error("[NEWSLETTER]", "Subscribe error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
