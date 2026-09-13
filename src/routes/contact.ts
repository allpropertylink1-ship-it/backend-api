import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { sendEmail } from "../services/email"

const router = Router()

function escapeHtml(str: string) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

router.post("/", rateLimitMiddleware({ max: 3, windowMs: 300000, name: "contact" }), async (req: Request, res: Response) => {
  try {
    const { name, email, subject, message } = req.body
    if (!name || !email || !message) {
      res.status(400).json({ error: "name, email, and message required" })
      return
    }

    // Persist first so the message is never lost if email delivery fails.
    const saved = await prisma.contactMessage.create({
      data: {
        name: String(name).slice(0, 200),
        email: String(email).slice(0, 320),
        subject: subject ? String(subject).slice(0, 300) : null,
        message: String(message).slice(0, 10000),
      },
      select: { id: true, createdAt: true },
    })

    const admins = await prisma.admin.findMany({ select: { email: true } })
    const adminEmails = admins.map(a => a.email)

    if (adminEmails.length > 0) {
      try {
        await sendEmail(
          adminEmails.join(","),
          `Contact Form: ${subject || "New Message"}`,
          `<p><strong>From:</strong> ${escapeHtml(name)} (${escapeHtml(email)})</p><p><strong>Subject:</strong> ${escapeHtml(subject || "N/A")}</p><p><strong>Message:</strong></p><p>${escapeHtml(message)}</p>`
        )
      } catch (emailError) {
        console.error("[CONTACT]", "Email notify failed (message persisted):", emailError instanceof Error ? emailError.message : emailError)
      }
    }

    res.json({ success: true, id: saved.id })
  } catch (error) {
    console.error("[CONTACT]", "Contact error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
