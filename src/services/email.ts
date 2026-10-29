import { config } from "../config"
import { prisma } from "../lib/prisma"

const BREVO_API = "https://api.brevo.com/v3/smtp/email"

/** Best-effort delivery-truth persistence. Never throws. */
async function persistEmailLog(entry: { to: string; subject: string; ok: boolean; error?: string }): Promise<void> {
  try {
    await prisma.emailLog.create({ data: entry })
  } catch (error) {
    console.error("[EMAIL]", "Failed to persist email log:", error instanceof Error ? error.message : error)
  }
}

/**
 * Plain-text fallback derived from the HTML body: parsers (Gmail copy-chip,
 * iOS Mail detection) and spam filters see contiguous digits as text.
 * Runs before sendEmail so the text part can never drift from the HTML.
 */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/(p|div|table|tr|h1|h2|h3|h4|li)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&zwnj;|&#8205;/gi, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&middot;|&#183;/gi, " | ")
    .replace(/&diams;|&#9670;/gi, "diamond")
    .replace(/&copy;|&#169;/gi, "(c)")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim()
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    if (!config.brevo.apiKey) {
      console.warn("BREVO_API_KEY not configured — skipping email")
      await persistEmailLog({ to, subject, ok: false, error: "BREVO_API_KEY not configured" })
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
        textContent: htmlToPlainText(html),
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    if (!res.ok) {
      const body = await res.text()
      console.error("[EMAIL]", "Brevo error:", res.status, body)
      await persistEmailLog({ to, subject, ok: false, error: `Brevo ${res.status}: ${body.slice(0, 500)}` })
      return false
    }

    await persistEmailLog({ to, subject, ok: true })
    return true
  } catch (error) {
    console.error("[EMAIL]", "Failed to send email:", error instanceof Error ? error.message : error)
    await persistEmailLog({ to, subject, ok: false, error: error instanceof Error ? error.message : String(error) })
    return false
  }
}

export async function sendKycSubmittedAdminEmail(params: {
  adminEmails: string[]
  submitterName: string
  submitterEmail: string
  documentType: string
  isResubmit: boolean
  reviewUrl: string
  repName?: string | null
  repCode?: string | null
  repEmail?: string | null
}): Promise<boolean> {
  const recipients = params.adminEmails.map((e) => e.trim()).filter(Boolean)
  if (recipients.length === 0) return false
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  const action = params.isResubmit ? "resubmitted" : "submitted"
  const subject = params.isResubmit
    ? "KYC Resubmitted — Review Required"
    : "New KYC Verification Request — Review Required"
  const repName = (params.repName || "").trim()
  const repCode = (params.repCode || "").trim()
  const repEmail = (params.repEmail || "").trim()
  const hasRep = repName !== "" || repCode !== ""
  const repLine = hasRep
    ? `${esc(repName || "APL Representative")}${repCode ? ` (${esc(repCode)})` : ""}`
    : "None — direct signup (no referring rep)"
  const repRow = hasRep
    ? `<tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Referred by (APL Rep)</td><td style="padding:8px;border:2px solid #1e40af;font-size:14px;font-weight:bold;background:#eff6ff">${repLine}${repEmail ? `<br/><span style="font-size:12px;font-weight:normal;color:#555">${esc(repEmail)}</span>` : ""}</td></tr>`
    : `<tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Referred by (APL Rep)</td><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#6b7280">None — direct signup</td></tr>`
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>KYC ${action} — action required</h2>
      <p>A user has ${action} KYC documents for verification:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0">
        <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Name</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${esc(params.submitterName)}</td></tr>
        <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Email</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${esc(params.submitterEmail)}</td></tr>
        <tr><td style="padding:8px;border:1px solid #ddd;font-size:13px;color:#666">Document type</td><td style="padding:8px;border:1px solid #ddd;font-size:13px">${esc(params.documentType)}</td></tr>
        ${repRow}
      </table>
      <p>
        <a href="${esc(params.reviewUrl)}"
           style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px;
                  text-decoration: none; border-radius: 6px;">
          Review in Admin Panel
        </a>
      </p>
    </div>
  `
  // One Brevo call per admin: the low-level sendEmail() takes a single
  // recipient, so a comma-joined string would fail validation for 2+ admins.
  const results = await Promise.allSettled(recipients.map((to) => sendEmail(to, subject, html)))
  return results.some((r) => r.status === "fulfilled" && r.value === true)
}

export async function sendListingCreatedByRepEmail(params: {
  to: string
  userFirstName: string
  listingTitle: string
  listingUrl: string
}): Promise<boolean> {
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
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

/**
 * Saved-search match alert email (SAVED_SEARCH_MATCH). Escape everything —
 * listing titles are user input.
 */
export async function sendSavedSearchMatchEmail(params: {
  to: string
  property: { title: string; city: string; slug: string; propertyType?: string | null }
}): Promise<boolean> {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  const isLand = (params.property.propertyType || "").toUpperCase() === "LAND"
  const base = isLand ? "/land" : "/properties"
  const listingUrl = `${config.frontendUrl}${base}/${encodeURIComponent(params.property.city.toLowerCase())}/${encodeURIComponent(params.property.slug)}`
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>New matching property</h2>
      <p>We found a new property that matches one of your saved searches:</p>
      <h3 style="color: #1e40af;">${esc(params.property.title)}</h3>
      <p style="color:#6b7280;">${esc(params.property.city)}</p>
      <p>
        <a href="${esc(listingUrl)}"
           style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px;
                  text-decoration: none; border-radius: 6px;">
          View Property
        </a>
      </p>
      <hr style="margin: 24px 0; border-color: #e5e7eb;" />
      <p style="font-size: 12px; color: #6b7280;">
        You're receiving this because it matches a search you saved. Manage or disable from your dashboard.
      </p>
    </div>
  `
  return sendEmail(params.to, `New matching property: ${params.property.title}`, html)
}

/**
 * Membership verdict email (KYC verified/rejected, listing/services
 * approved/rejected). Sent ONLY when the gated path (admin matrix + user
 * prefs) allows email for that event group. Escape all dynamic text.
 */
export async function sendMemberVerdictEmail(params: {
  to: string
  headline: string
  body: string
  link?: string
  ctaLabel?: string
}): Promise<boolean> {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  const cta = params.link
    ? `<p>
        <a href="${esc(params.link)}"
           style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px;
                  text-decoration: none; border-radius: 6px;">
          ${esc(params.ctaLabel ?? "Open dashboard")}
        </a>
      </p>`
    : ""
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color:#1e40af;">${esc(params.headline)}</h2>
      <p>${esc(params.body)}</p>
      ${cta}
      <hr style="margin: 24px 0; border-color: #e5e7eb;" />
      <p style="font-size: 12px; color: #6b7280;">
        You're receiving this because you have a member account on All Property Link. Manage your notification preferences from your dashboard.
      </p>
    </div>
  `
  return sendEmail(params.to, params.headline, html)
}
