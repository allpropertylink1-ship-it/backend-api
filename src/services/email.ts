import { config } from "../config"
import { prisma } from "../lib/prisma"

const BREVO_API = "https://api.brevo.com/v3/smtp/email"

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    if (!config.brevo.apiKey) {
      console.warn("BREVO_API_KEY not configured — skipping email")
      return false
    }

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
    })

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

function escapeHtml(str: string): string {
  const map: Record<string, string> = {
    "&": "&",
    "<": "<",
    ">": ">",
    '"': '"',
  }
  return str.replace(/[&<>"']/g, (char) => map[char] || char)
}

function kycAdminEmailHtml(params: {
  userName: string
  userEmail: string
  documentType: string
  documentNumber: string
  submittedAt: string
  dashboardUrl: string
}): string {
  return `
    <div style="font-family:DM Sans,Inter,sans-serif;max-width:480px;margin:0 auto">
      <h2 style="color:#286255;margin:0 0 16px;font-family:Sora,Inter,sans-serif;font-size:18px;font-weight:600">New KYC Document Submitted</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">A user has submitted a KYC document that requires your review.</p>
      
      <table style="width:100%;border-collapse:collapse;margin:16px 0;background:#F6F4EF;border-radius:8px;overflow:hidden">
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#75716B;font-weight:600">User</td>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#2D2A25">${escapeHtml(params.userName)}</td>
        </tr>
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#75716B;font-weight:600">Email</td>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#2D2A25">${escapeHtml(params.userEmail)}</td>
        </tr>
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#75716B;font-weight:600">Document Type</td>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#2D2A25">${escapeHtml(params.documentType)}</td>
        </tr>
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#75716B;font-weight:600">Document Number</td>
          <td style="padding:12px 16px;border-bottom:1px solid #E2DDD3;font-size:13px;color:#2D2A25">${escapeHtml(params.documentNumber)}</td>
        </tr>
        <tr>
          <td style="padding:12px 16px;font-size:13px;color:#75716B;font-weight:600">Submitted</td>
          <td style="padding:12px 16px;font-size:13px;color:#2D2A25">${params.submittedAt}</td>
        </tr>
      </table>

      <p style="margin:24px 0 16px;font-size:14px;line-height:1.6;color:#2D2A25">Please review this submission in the admin dashboard.</p>
      
      <p style="margin:0 0 8px;text-align:center">
        <a href="${params.dashboardUrl}/kyc" style="display:inline-block;background:#286255;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;font-size:14px">Review KYC Document</a>
      </p>
    </div>
  `
}

export async function sendKycPendingNotification(params: {
  userId: string
  userName: string
  userEmail: string
  documentType: string
  documentNumber: string
  documentId: string
}): Promise<void> {
  try {
    const admins = await prisma.admin.findMany({ select: { email: true } })
    const adminEmails = admins.map(a => a.email).filter(Boolean) as string[]

    if (adminEmails.length === 0) {
      console.warn("[EMAIL] No admin emails found for KYC notification")
      return
    }

    const dashboardUrl = config.adminUrl
    const submittedAt = new Date().toLocaleString("en-KE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Nairobi",
    })

    const html = kycAdminEmailHtml({
      userName: params.userName,
      userEmail: params.userEmail,
      documentType: params.documentType,
      documentNumber: params.documentNumber,
      submittedAt,
      dashboardUrl,
    })

    await sendEmail(
      adminEmails.join(","),
      `KYC Pending Review: ${params.userName} (${params.documentType})`,
      html
    )

    console.log(`[EMAIL] KYC pending notification sent to ${adminEmails.length} admin(s) for user ${params.userId}`)
  } catch (error) {
    console.error("[EMAIL]", "Failed to send KYC pending notification:", error instanceof Error ? error.message : error)
  }
}
