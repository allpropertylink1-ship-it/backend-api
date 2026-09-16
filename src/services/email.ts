import { config } from "../config"

const BREVO_API = "https://api.brevo.com/v3/smtp/email"

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    if (!config.brevo.apiKey) {
      console.warn("BREVO_API_KEY not configured — skipping email")
      return false
    }

    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(BREVO_API, {
      method: "POST",
      headers: {
        "accept": "application/json",
        "api-key": config.brevo.apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: { email: "info@allpropertylink.co.ke", name: "All Property Link" },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    if (!res.ok) {
      const body = await res.text()
      console.error("[EMAIL]", "Brevo error:", res.status, body)
      return false
    }

    return true
  } catch (error) {
    console.error("[EMAIL]", "Failed to send email:", error instanceof Error ? error.message : error)
    return false
  }
}

export async function sendListingCreatedByRepEmail(params: {
  to: string
  userFirstName: string
  listingTitle: string
  listingUrl: string
}): Promise<boolean> {
  const html = `
    <div style="font-family: system-ui; max-width: 600px; margin: 0 auto;">
      <h2>New Listing Created on Your Behalf</h2>
      <p>Hi ${params.userFirstName},</p>
      <p>Your All Property Link representative has created a new property listing on your behalf:</p>
      <h3 style="color: #1e40af;">${params.listingTitle}</h3>
      <p>
        <a href="${params.listingUrl}" 
           style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px; 
                  text-decoration: none; border-radius: 6px;">
          View Listing
        </a>
      </p>
      <hr style="margin: 24px 0; border-color: #e5e7eb;" />
      <p style="font-size: 12px; color: #6b7280;">
        If you didn't authorize this, contact support@allpropertylink.co.ke
      </p>
    </div>
  `
  return sendEmail(params.to, "New Listing Created on Your Behalf", html)
}
