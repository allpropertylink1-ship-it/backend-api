import crypto from "crypto"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// Mutable config double — MobileSasa is the ONLY provider.
const mockConfig = vi.hoisted((): {
  sms: {
    mobilesasa: { apiToken: string; senderId: string; webhookSecret: string }
  }
} => ({
  sms: {
    mobilesasa: { apiToken: "mbs_token", senderId: "", webhookSecret: "whsec_test" },
  },
}))

vi.mock("@/config", () => ({
  config: mockConfig,
}))

import { sendSms, smsErrorResponse, getSmsBalance, lookupDlr, verifyDlrSignature } from "@/services/sms"

describe("sendSms (MobileSasa only)", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch
    vi.clearAllMocks()
    mockConfig.sms.mobilesasa = { apiToken: "mbs_token", senderId: "", webhookSecret: "whsec_test" }
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("sends with E.164 number normalized to country-code form", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ status: true, responseCode: "0200", message: "Accepted", messageId: "m-1" }),
    })

    const result = await sendSms("+254743634581", "Your code is 123456")

    expect(result.ok).toBe(true)
    expect(result.code).toBe("0200")
    expect(result.messageId).toBe("m-1")
    expect(mockFetch).toHaveBeenCalledOnce()
    const [url, opts] = mockFetch.mock.calls[0]
    expect(url).toBe("https://api.mobilesasa.com/v1/send/message")
    expect(opts.method).toBe("POST")
    expect(opts.headers["Authorization"]).toBe("Bearer mbs_token")
    const body = JSON.parse(opts.body)
    expect(body.phone).toBe("254743634581")
    expect(body.senderID).toBe("MOBILESASA")
    expect(body.message).toBe("Your code is 123456")
  })

  it("uses the configured sender ID when set", async () => {
    mockConfig.sms.mobilesasa = { apiToken: "mbs_token", senderId: "APL", webhookSecret: "whsec_test" }
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ status: true, responseCode: "0200", message: "Accepted", messageId: "m-2" }),
    })

    expect((await sendSms("0712345678", "hi")).ok).toBe(true)
    const [, opts] = mockFetch.mock.calls[0]
    expect(JSON.parse(opts.body).senderID).toBe("APL")
  })

  it("returns the provider code when MobileSasa rejects the send", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ status: false, responseCode: "0422", message: "The phone is not a valid phone number." }),
    })

    const result = await sendSms("+254743634581", "hi")
    expect(result.ok).toBe(false)
    expect(result.code).toBe("0422")
  })

  it("returns NO_TOKEN without calling fetch when MOBILESASA_TOKEN is missing", async () => {
    mockConfig.sms.mobilesasa = { apiToken: "", senderId: "", webhookSecret: "" }

    const result = await sendSms("+254743634581", "hi")
    expect(result.ok).toBe(false)
    expect(result.code).toBe("NO_TOKEN")
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("returns BAD_RESPONSE on non-JSON responses", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => "<html>gateway error</html>",
    })

    const result = await sendSms("+254743634581", "hi")
    expect(result.ok).toBe(false)
    expect(result.code).toBe("BAD_RESPONSE")
  })
})

describe("smsErrorResponse", () => {
  it("maps 0402 (no balance) to 503", () => {
    expect(smsErrorResponse({ ok: false, code: "0402", message: "x" }).status).toBe(503)
  })

  it("maps 0409 (duplicate) to 429", () => {
    expect(smsErrorResponse({ ok: false, code: "0409", message: "x" }).status).toBe(429)
  })

  it("maps everything else to 500", () => {
    for (const code of ["0401", "0403", "0422", "NO_TOKEN", "NETWORK", "BAD_RESPONSE"]) {
      expect(smsErrorResponse({ ok: false, code, message: "x" }).status).toBe(500)
    }
  })
})

describe("getSmsBalance", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch
    mockConfig.sms.mobilesasa = { apiToken: "mbs_token", senderId: "", webhookSecret: "whsec_test" }
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("returns the balance on 0200", async () => {
    mockFetch.mockResolvedValueOnce({
      json: async () => ({ status: true, responseCode: "0200", balance: 14250 }),
    })

    const result = await getSmsBalance()
    expect(result).toEqual({ ok: true, balance: 14250, code: "0200", message: "OK" })
    const [url] = mockFetch.mock.calls[0]
    expect(url).toBe("https://api.mobilesasa.com/v1/get-balance/")
  })

  it("returns NO_TOKEN without calling fetch when unconfigured", async () => {
    mockConfig.sms.mobilesasa = { apiToken: "", senderId: "", webhookSecret: "" }

    const result = await getSmsBalance()
    expect(result.ok).toBe(false)
    expect(result.code).toBe("NO_TOKEN")
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe("lookupDlr", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch
    mockConfig.sms.mobilesasa = { apiToken: "mbs_token", senderId: "", webhookSecret: "whsec_test" }
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("posts messageId to /v1/dlr and returns the status", async () => {
    mockFetch.mockResolvedValueOnce({
      json: async () => ({ status: true, responseCode: "0200", message: "Delivered" }),
    })

    const result = await lookupDlr("msg-123")
    expect(result.ok).toBe(true)
    expect(result.message).toBe("Delivered")
    const [url, opts] = mockFetch.mock.calls[0]
    expect(url).toBe("https://api.mobilesasa.com/v1/dlr")
    expect(JSON.parse(opts.body)).toEqual({ messageId: "msg-123" })
  })
})

describe("verifyDlrSignature", () => {
  const secret = "whsec_test"
  const rawBody = JSON.stringify({ reference: "m-1", status: "Delivered" })
  const t = Math.floor(Date.now() / 1000)
  const v1 = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex")

  it("accepts a valid HMAC signature", () => {
    expect(verifyDlrSignature(rawBody, `t=${t},v1=${v1}`, undefined, secret).ok).toBe(true)
  })

  it("accepts secret equality without a signature (docs: sufficient over HTTPS)", () => {
    expect(verifyDlrSignature(rawBody, undefined, secret, secret).ok).toBe(true)
  })

  it("rejects secret mismatch", () => {
    expect(verifyDlrSignature(rawBody, undefined, "wrong", secret).ok).toBe(false)
  })

  it("rejects tampered bodies", () => {
    expect(verifyDlrSignature('{"tampered":true}', `t=${t},v1=${v1}`, undefined, secret).ok).toBe(false)
  })

  it("rejects stale timestamps", () => {
    const old = t - 600
    const oldV1 = crypto.createHmac("sha256", secret).update(`${old}.${rawBody}`).digest("hex")
    const res = verifyDlrSignature(rawBody, `t=${old},v1=${oldV1}`, undefined, secret, t * 1000)
    expect(res.ok).toBe(false)
    expect(res.reason).toBe("stale timestamp")
  })

  it("fails closed when no secret is configured", () => {
    expect(verifyDlrSignature(rawBody, `t=${t},v1=${v1}`, undefined, "").ok).toBe(false)
  })
})
