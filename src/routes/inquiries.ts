import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { createNotification } from "../services/notification"
import { sendEmail } from "../services/email"

const router = Router()

router.post("/", rateLimitMiddleware({ max: 5, windowMs: 300000, name: "inquiry-create" }), async (req: Request, res: Response) => {
  try {
    const { propertyId, name, email, phone, message } = req.body
    if (!name || !email || !message) {
      res.status(400).json({ error: "name, email, and message are required" })
      return
    }

    const inquiry = await prisma.inquiry.create({
      data: { propertyId, name, email, phone, message },
    })

    if (propertyId) {
      const property = await prisma.property.findUnique({
        where: { id: propertyId },
        include: { agent: { select: { id: true, email: true, firstName: true } } },
      })
      if (property?.agent) {
        await createNotification({
          userId: property.agent.id,
          title: "New Inquiry",
          message: `${name} inquired about "${property.title}"`,
          type: "INQUIRY",
          link: `/dashboard/inquiries`,
        })
        await sendEmail(
          property.agent.email!,
          "New Property Inquiry",
          `<p>${name} (${email}) has inquired about "${property.title}".</p><p>Message: ${message}</p>`
        )
      }
    }

    res.status(201).json({ inquiry })
  } catch (error) {
    console.error("[INQUIRIES]", "Inquiry create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
