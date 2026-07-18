import twilio from "twilio"
import { config } from "../config"

const client = twilio(config.twilio.accountSid, config.twilio.authToken)

export async function sendSms(to: string, message: string): Promise<boolean> {
  try {
    if (!config.twilio.accountSid || !config.twilio.authToken || !config.twilio.from) {
      console.warn("Twilio not configured — skipping SMS")
      return false
    }

    const result = await client.messages.create({
      from: config.twilio.from,
      to,
      body: message,
    })

    if (result.errorCode || result.status === "failed" || result.status === "undelivered") {
      console.error("[SMS]", "Twilio error:", result.errorCode, result.errorMessage)
      return false
    }

    return true
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}
