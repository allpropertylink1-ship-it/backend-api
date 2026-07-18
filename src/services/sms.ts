import { config } from "../config"

export async function sendSms(to: string, message: string): Promise<boolean> {
  try {
    const { apiKey, username } = config.africastalking
    if (!apiKey || !username) {
      console.warn("AT_API_KEY or AT_USERNAME not configured — skipping SMS")
      return false
    }

    const isSandbox = username === "sandbox"
    const baseUrl = isSandbox ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com"

    const formData = new URLSearchParams({
      username,
      to,
      message,
      ...(config.africastalking.from ? { from: config.africastalking.from } : {}),
    })

    const res = await fetch(`${baseUrl}/version1/messaging`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        apiKey,
      },
      body: formData.toString(),
    })

    const text = await res.text()
    if (!res.ok) {
      console.error("[SMS]", "Africa's Talking error:", res.status, text)
      console.log("[SMS_DEBUG] Request URL:", baseUrl, "username:", username, "to:", to)
      return false
    }

    if (text.includes("UserInBlacklist")) {
      console.error("[SMS]", "Phone number is blacklisted:", to)
      return false
    }
    if (text.includes("Sent to 0/")) {
      console.error("[SMS]", "SMS not delivered:", text)
      return false
    }

    console.log("[SMS]", "Sent successfully via AT")
    return true
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}
