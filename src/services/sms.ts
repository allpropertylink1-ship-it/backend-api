import { config } from "../config"

export async function sendSms(to: string, message: string): Promise<boolean> {
  try {
    const { apiKey, username } = config.africastalking
    if (!apiKey || !username) {
      console.warn("[SMS] AT_API_KEY or AT_USERNAME not configured — skipping SMS")
      return false
    }

    const isSandbox = username === "sandbox"
    const baseUrl = isSandbox ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com"

    const senderId = config.africastalking.from || username
    const formData = new URLSearchParams({
      username,
      to,
      message,
      from: senderId,
    })

    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(`${baseUrl}/version1/messaging`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        apiKey,
      },
      body: formData.toString(),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const text = await res.text()
    console.log("[SMS_DEBUG] AT response:", res.status, text)

    if (!res.ok) {
      console.error("[SMS]", "Africa's Talking error:", res.status, text)
      return false
    }

    if (text.includes("UserInBlacklist")) {
      console.error("[SMS]", "Phone number is blacklisted:", to)
      return false
    }

    const responseData = JSON.parse(text)
    const smsData = responseData?.SMSMessageData
    const messageParts = smsData?.Message || ""

    if (messageParts.includes("Sent to 0/")) {
      console.error("[SMS]", "SMS not delivered:", messageParts)
      return false
    }

    const cost = smsData?.Recipients?.[0]?.cost || "unknown"
    console.log("[SMS]", "Sent via AT, cost:", cost, "to:", to)
    return true
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}
