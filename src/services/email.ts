import { Resend } from "resend"
import { config } from "../config"

let client: Resend | null = null

function getClient(): Resend | null {
  if (!config.resend.apiKey) {
    console.warn("RESEND_API_KEY not configured — skipping email")
    return null
  }
  if (!client) {
    client = new Resend(config.resend.apiKey)
  }
  return client
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    const c = getClient()
    if (!c) return false

    const res = await c.emails.send({
      from: "All Property Link <onboarding@resend.dev>",
      to,
      subject,
      html,
    })

    if (res.error) {
      console.error("[EMAIL]", "Resend error:", res.error)
      return false
    }

    return true
  } catch (error) {
    console.error("[EMAIL]", "Failed to send email:", error instanceof Error ? error.message : error)
    return false
  }
}
