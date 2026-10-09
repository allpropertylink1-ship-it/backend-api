import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// Mutable config double — tests flip the provider per case.
// vi.hoisted: the vi.mock factory below is hoisted above this line.
const mockConfig = vi.hoisted((): {
  sms: {
    provider: string
    zettatel: { apiKey: string; senderId: string }
    africastalking: { apiKey: string; username: string; from: string }
  }
  africastalking: { apiKey: string; username: string; from: string }
} => ({
  sms: {
    provider: "zettatel",
    zettatel: { apiKey: "zt-key", senderId: "APL" },
    africastalking: { apiKey: "", username: "", from: "" },
  },
  africastalking: { apiKey: "", username: "", from: "" },
}))

vi.mock("@/config", () => ({
  config: mockConfig,
}))

import { sendSms } from "@/services/sms"

describe("sendSms provider dispatch", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch
    vi.clearAllMocks()
    mockConfig.sms.provider = "zettatel"
    mockConfig.sms.zettatel = { apiKey: "zt-key", senderId: "APL" }
    mockConfig.sms.africastalking = { apiKey: "", username: "", from: "" }
    mockConfig.africastalking = { apiKey: "", username: "", from: "" }
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("sends via Zettatel with E.164 number converted to country-code form", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () =>
        JSON.stringify({ status: "success", statusCode: "200", transactionId: "txn-1", reason: "success" }),
    })

    const result = await sendSms("+254743634581", "Your code is 123456")

    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledOnce()
    const [url, opts] = mockFetch.mock.calls[0]
    expect(url).toBe("https://portal.zettatel.com/SMSApi/send")
    expect(opts.method).toBe("POST")
    expect(opts.headers["apikey"]).toBe("zt-key")
    const body = new URLSearchParams(opts.body)
    expect(body.get("mobile")).toBe("254743634581")
    expect(body.get("senderid")).toBe("APL")
    expect(body.get("sendMethod")).toBe("quick")
    expect(body.get("msgType")).toBe("text")
    expect(body.get("output")).toBe("json")
    expect(body.get("msg")).toBe("Your code is 123456")
  })

  it("returns false when Zettatel rejects the send", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ status: "failed", statusCode: "400", reason: "InvalidSender" }),
    })

    expect(await sendSms("+254743634581", "hi")).toBe(false)
  })

  it("returns false without calling fetch when Zettatel creds are missing", async () => {
    mockConfig.sms.zettatel = { apiKey: "", senderId: "" }

    expect(await sendSms("+254743634581", "hi")).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("falls back to Africa's Talking when configured", async () => {
    mockConfig.sms.provider = "africastalking"
    mockConfig.africastalking = { apiKey: "at-key", username: "sandbox", from: "" }
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () =>
        JSON.stringify({ SMSMessageData: { Message: "Sent to 1/1", Recipients: [{ cost: "KES 0" }] } }),
    })

    const result = await sendSms("+254743634581", "hi")

    expect(result).toBe(true)
    const [url] = mockFetch.mock.calls[0]
    expect(url).toBe("https://api.sandbox.africastalking.com/version1/messaging")
  })

  it("Africa's Talking path returns false without credentials", async () => {
    mockConfig.sms.provider = "africastalking"

    expect(await sendSms("+254743634581", "hi")).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
