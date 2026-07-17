import { config } from "../config"

const AT_API = "https://api.africastalking.com/version1/messaging"

export async function sendSms(to: string, message: string): Promise<boolean> {
  try {
    if (!config.africastalking.apiKey || !config.africastalking.username) {
      console.warn("AT_API_KEY or AT_USERNAME not configured — skipping SMS")
      return false
    }

    const formData = new URLSearchParams({
      username: config.africastalking.username,
      to,
      message,
      ...(config.africastalking.from ? { from: config.africastalking.from } : {}),
    })

    const res = await fetch(AT_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        apiKey: config.africastalking.apiKey,
      },
      body: formData.toString(),
    })

    const text = await res.text()
    if (!res.ok) {
      console.error("[SMS]", "Africa's Talking error:", res.status, text)
      return false
    }

    if (text.includes("UserInBlacklist")) {
      console.error("[SMS]", "Phone number is blacklisted by Africa's Talking:", to)
      return false
    }
    if (text.includes("Sent to 0/")) {
      console.error("[SMS]", "SMS not delivered:", text)
      return false
    }

    return true
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}
