import { config } from "../config"

const RESEND_API = "https://api.resend.com/emails"

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    if (!config.resend.apiKey) {
      console.warn("RESEND_API_KEY not configured — skipping email")
      return false
    }

    const res = await fetch(RESEND_API, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${config.resend.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: "All Property Link <onboarding@resend.dev>",
        to: [to],
        subject,
        html,
      }),
    })

    if (!res.ok) {
      const body = await res.text()
      console.error("[EMAIL]", "Resend error:", res.status, body)
      return false
    }

    return true
  } catch (error) {
    console.error("[EMAIL]", "Failed to send email:", error instanceof Error ? error.message : error)
    return false
  }
}
