import { Resend } from "resend"
import { config } from "../config"

let resend: Resend | null = null

function getResend(): Resend | null {
  if (!config.resend.apiKey) return null
  if (!resend) resend = new Resend(config.resend.apiKey)
  return resend
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    const client = getResend()
    if (!client) {
      console.warn("Resend not configured — skipping email to", to)
      return false
    }
    await client.emails.send({
      from: "All Property Link <onboarding@resend.dev>",
      to,
      subject,
      html,
    })
    return true
  } catch (error) {
    console.error("[EMAIL]", "Failed to send email:", error instanceof Error ? error.message : error)
    return false
  }
}
