import nodemailer from "nodemailer"
import dns from "dns"
import { config } from "../config"

const TIMEOUT = 10000

let transporter: nodemailer.Transporter | null = null

async function resolveHost(): Promise<string> {
  try {
    const addresses = await dns.promises.resolve4("smtp.gmail.com")
    if (addresses.length > 0) {
      console.log("[EMAIL] Resolved smtp.gmail.com to", addresses[0])
      return addresses[0]
    }
  } catch {
    // fallback to hostname
  }
  return "smtp.gmail.com"
}

async function getTransporter(): Promise<nodemailer.Transporter | null> {
  if (!config.gmail.user || !config.gmail.appPassword) {
    console.warn("GMAIL_USER and GMAIL_APP_PASSWORD not configured — skipping email")
    return null
  }
  if (!transporter) {
    const host = await resolveHost()
    transporter = nodemailer.createTransport({
      host,
      port: 587,
      secure: false,
      auth: { user: config.gmail.user, pass: config.gmail.appPassword },
      connectionTimeout: TIMEOUT,
      greetingTimeout: TIMEOUT,
      socketTimeout: TIMEOUT,
    })
  }
  return transporter
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    const t = await getTransporter()
    if (!t) return false

    await t.sendMail({
      from: `"All Property Link" <${config.gmail.user}>`,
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