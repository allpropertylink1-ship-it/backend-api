import { config } from "../config"
import { prisma } from "../lib/prisma"

const BREVO_API = "https://api.brevo.com/v3/smtp/email"

async function persistEmailLog(entry: { to: string; subject: string; ok: boolean; error?: string }): Promise<void> {
  try {
    await prisma.emailLog.create({ data: entry })
  } catch (error) {
    console.error("[EMAIL]", "Failed to persist email log:", error instanceof Error ? error.message : error)
  }
}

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
    .replace(/&/gi, "&")
    .replace(/</gi, "<")
    .replace(/>/gi, ">")
    .replace(/"/g, '"')
    .replace(/'|&apos;/gi, "'")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim()
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    if (!config.brevo.apiKey) {
      console.warn("BREVO_API_KEY not configured - skipping email")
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
      await persistEmailLog({ to, subject, ok: false, error: "Brevo " + res.status + ": " + body.slice(0, 500) })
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

function esc(s: string): string {
  return s.replace(/&/g, "&").replace(/</g, "<").replace(/>/g, ">").replace(/"/g, '"')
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
  const action = params.isResubmit ? "resubmitted" : "submitted"
  const subject = params.isResubmit
    ? "KYC Resubmitted - Review Required"
    : "New KYC Verification Request - Review Required"
  const repName = (params.repName || "").trim()
  const repCode = (params.repCode || "").trim()
  const repEmail = (params.repEmail || "").trim()
  const hasRep = repName !== "" || repCode !== ""
  const repLine = hasRep
    ? esc(repName || "APL Representative") + (repCode ? " (" + esc(repCode) + ")" : "")
    : "None - direct signup (no referring rep)"
  const repRow = hasRep
    ? "<tr><td style=\"padding:8px;border:1px solid #ddd;font-size:13px;color:#666\">Referred by (APL Rep)</td><td style=\"padding:8px;border:2px solid #1e40af;font-size:14px;font-weight:bold;background:#eff6ff\">" + esc(repName || "APL Representative") + (repCode ? " (" + esc(repCode) + ")" : "") + (repEmail ? "<br/><span style=\"font-size:12px;font-weight:normal;color:#555\">" + esc(repEmail) + "</span>" : "") + "</td></tr>"
    : "<tr><td style=\"padding:8px;border:1px solid #ddd;font-size:13px;color:#666\">Referred by (APL Rep)</td><td style=\"padding:8px;border:1px solid #ddd;font-size:13px;color:#6b7280\">None - direct signup</td></tr>"
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>KYC ${action} - action required</h2>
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
      <p>Hi ${esc(params.userFirstName)},</p>
      <p>Your All Property Link representative has created a new property listing on your behalf:</p>
      <h3 style="color: #1e40af;">${esc(params.listingTitle)}</h3>
      <p>
        <a href="${esc(params.listingUrl)}" 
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

export async function sendSavedSearchMatchEmail(params: {
  to: string
  property: { title: string; city: string; slug: string; propertyType?: string | null }
}): Promise<boolean> {
  const isLand = (params.property.propertyType || "").toUpperCase() === "LAND"
  const base = isLand ? "/land" : "/properties"
  const listingUrl = config.frontendUrl + base + "/" + encodeURIComponent(params.property.city.toLowerCase()) + "/" + encodeURIComponent(params.property.slug)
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
  return sendEmail(params.to, "New matching property: " + params.property.title, html)
}

export async function sendMemberVerdictEmail(params: {
  to: string
  headline: string
  body: string
  link?: string
  ctaLabel?: string
}): Promise<boolean> {
  const cta = params.link
    ? "<p>" +
      "<a href=\"" + esc(params.link) + "\"" +
      "style=\"display: inline-block; background: #1e40af; color: white; padding: 12px 24px;" +
      "text-decoration: none; border-radius: 6px;\">" +
      esc(params.ctaLabel || "Open dashboard") +
      "</a>" +
      "</p>"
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

export async function sendListingCheckEmail(params: {
  to: string
  firstName: string
  title: string
  city: string
  yesUrl: string
  soldUrl: string
  reminder: 1 | 2 | 3
  dashboardUrl: string
}): Promise<boolean> {
  const subjects = {
    1: "Is \"" + params.title + "\" still available?",
    2: "We haven't heard about \"" + params.title + "\" - still available?",
    3: "Final check: is \"" + params.title + "\" still on the market?",
  }
  const heads = {
    1: "Quick check on your listing",
    2: "Still live on All Property Link?",
    3: "One last check before we look into it",
  }
  const notes = {
    1: "This is just a quick check so your listing shows correctly to buyers and tenants.",
    2: "We haven't heard back yet. If it's already sold or rented out, that's great news - just tell us and we'll update it. Otherwise, confirm it's still live so it stays visible.",
    3: "This is our last automatic reminder. If we don't hear from you, our team will review the listing to make sure it's still up to date. You can also simply manage it from your dashboard.",
  }
  const headsR = heads[params.reminder]
  const notesR = notes[params.reminder]
  const yesUrlE = esc(params.yesUrl)
  const soldUrlE = esc(params.soldUrl)
  const dashE = esc(params.dashboardUrl)
  const firstNameE = esc(params.firstName)
  const titleE = esc(params.title)
  const cityE = esc(params.city)
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color:#1e40af;">${esc(headsR)}</h2>
      <p>Hi ${esc(params.firstName)},</p>
      <h3 style="color:#1e40af;">${titleE}</h3>
      <p style="color:#6b7280;">${cityE}</p>
      <p>${esc(notesR)}</p>
      <p>
        <a href="${yesUrlE}"
           style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px;
                  text-decoration: none; border-radius: 6px;">
          Yes, still available
        </a>&nbsp;
        <a href="${soldUrlE}"
           style="display: inline-block; background: #f3f4f6; color: #111827; padding: 12px 24px;
                  text-decoration: none; border-radius: 6px; border: 1px solid #d1d5db;">
          It's no longer available
        </a>
      </p>
      <p style="font-size: 13px; color: #6b7280;">
        Reminder ${params.reminder} of 3.
      </p>
      <p style="font-size: 13px;">
        <a href="${dashE}" style="color: #1e40af;">Manage your listings</a>
      </p>
      <hr style="margin: 24px 0; border-color: #e5e7eb;" />
      <p style="font-size: 12px; color: #6b7280;">
        You're receiving this for a listing on All Property Link. Change how we reach you from your dashboard notification preferences.
      </p>
    </div>
  `
  return sendEmail(params.to, subjects[params.reminder], html)
}

export async function sendInactivePurgeWarningEmail(params: {
  to: string
  firstName: string
  title: string
  daysLeft: 7 | 1
  dashboardUrl: string
}): Promise<boolean> {
  const subject = params.daysLeft === 7
    ? "\"" + params.title + "\" will be removed in 7 days"
    : "Reminder: \"" + params.title + "\" is removed tomorrow"
  const lead = params.daysLeft === 7
    ? "has been inactive for a few weeks"
    : "is scheduled for permanent removal tomorrow"
  const body = params.daysLeft === 7
    ? "Your listing \"" + params.title + "\" has been inactive for a few weeks. If it's not reactivated, it will be permanently removed in 7 days. Reactivate it to keep it on our site, or let us know if you no longer need it."
    : "Your listing \"" + params.title + "\" is scheduled for permanent removal tomorrow because it has stayed inactive. If it should stay live, reactivate it before then. Once removed it cannot be recovered."
  const dashE = esc(params.dashboardUrl)
  const titleE = esc(params.title)
  const leadE = esc(params.daysLeft === 7 ? "has been inactive for a few weeks" : "is scheduled for permanent removal tomorrow")
  const bodyE = esc(params.daysLeft === 7
    ? "Your listing \"" + params.title + "\" has been inactive for a few weeks. If it's not reactivated, it will be permanently removed in 7 days. Reactivate it to keep it on our site, or let us know if you no longer need it."
    : "Your listing \"" + params.title + "\" is scheduled for permanent removal tomorrow because it has stayed inactive. If it should stay live, reactivate it before then. Once removed it cannot be recovered.")
  const html = "<div style=\"font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;\">" +
    "<h2 style=\"color:#1e40af;\">" + leadE + "</h2>" +
    "<h3 style=\"color:#1e40af;\">" + titleE + "</h3>" +
    "<p>" + bodyE + "</p>" +
    "<p>" +
    "<a href=\"" + dashE + "\"" +
    "style=\"display: inline-block; background: #1e40af; color: white; padding: 12px 24px;" +
    "text-decoration: none; border-radius: 6px;\">" +
    "Reactivate listing" +
    "</a>" +
    "</p>" +
    "<hr style=\"margin: 24px 0; border-color: #e5e7eb;\" />" +
    "<p style=\"font-size: 12px; color: #6b7280;\">" +
    "Sent because this listing was set to inactive. Manage it any time from your dashboard." +
    "</p>" +
    "</div>"
  return sendEmail(params.to, subject, html)
}

export async function sendBlogPublishedEmail(params: {
  to: string
  title: string
  slug: string
  excerpt?: string | null
  authorName: string
}): Promise<boolean> {
  const link = `${config.frontendUrl}/blog/${encodeURIComponent(params.slug)}`
  const excerptLine = params.excerpt
    ? `<p style="color:#6b7280;">${esc(params.excerpt)}</p>`
    : ""
  const html = `
    <div style="font-family:'Noto Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color:#1e40af;">New story on All Property Link</h2>
      <p>${esc(params.authorName)} published: <strong style="color:#1e40af;">${esc(params.title)}</strong></p>
      ${excerptLine}
      <p>
        <a href="${esc(link)}"
           style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px;
                 text-decoration: none; border-radius: 6px;">
          Read story
        </a>
      </p>
      <hr style="margin: 24px 0; border-color: #e5e7eb;" />
      <p style="font-size: 12px; color: #6b7280;">
        You're receiving this because you subscribed to blog updates from All Property Link.
      </p>
    </div>
  `
  return sendEmail(params.to, `New blog post: ${esc(params.title)}`, html)
}