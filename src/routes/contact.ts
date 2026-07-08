import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { sendEmail } from "../services/email"

const router = Router()

router.post("/", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "contact" }), async (req: Request, res: Response) => {
  try {
    const { name, email, subject, message } = req.body
    if (!name || !email || !message) {
      res.status(400).json({ error: "name, email, and message required" })
      return
    }

    const admins = await prisma.user.findMany({
      where: { role: "ADMIN" },
      select: { email: true },
    })

    if (admins.length > 0) {
      await sendEmail(
        admins.map((a) => a.email!).join(","),
        `Contact Form: ${subject || "New Message"}`,
        `<p><strong>From:</strong> ${name} (${email})</p><p><strong>Subject:</strong> ${subject || "N/A"}</p><p><strong>Message:</strong></p><p>${message}</p>`
      )
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[CONTACT]", "Contact error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
