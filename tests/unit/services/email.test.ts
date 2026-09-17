import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// Mock config before importing the module
vi.mock("@/config", () => ({
  config: {
    brevo: { apiKey: "test-key" },
    frontendUrl: "https://test.allpropertylink.co.ke",
  },
}))

import { sendListingCreatedByRepEmail, sendKycSubmittedAdminEmail } from "@/services/email"

describe("sendListingCreatedByRepEmail", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch
    vi.clearAllMocks()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("sends email with correct payload", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    })

    const result = await sendListingCreatedByRepEmail({
      to: "user@example.com",
      userFirstName: "John",
      listingTitle: "Beautiful Apartment",
      listingUrl: "https://test.allpropertylink.co.ke/properties/nairobi/beautiful-apartment",
    })

    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledOnce()
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe("https://api.brevo.com/v3/smtp/email")
    expect(call[1].method).toBe("POST")
    expect(call[1].headers["api-key"]).toBe("test-key")
    expect(call[1].headers["content-type"]).toBe("application/json")

    const body = JSON.parse(call[1].body)
    expect(body.sender).toEqual({ email: "info@allpropertylink.co.ke", name: "All Property Link" })
    expect(body.to).toEqual([{ email: "user@example.com" }])
    expect(body.subject).toBe("New Listing Created on Your Behalf")
    expect(body.htmlContent).toContain("John")
    expect(body.htmlContent).toContain("Beautiful Apartment")
    expect(body.htmlContent).toContain("https://test.allpropertylink.co.ke/properties/nairobi/beautiful-apartment")
  })

  it("returns false when Brevo API key not configured", async () => {
    // Create a fresh module with different config
    vi.resetModules()
    vi.doMock("@/config", () => ({
      config: { brevo: { apiKey: "" }, frontendUrl: "https://test.com" },
    }))

    const { sendListingCreatedByRepEmail: sendEmail } = await import("@/services/email")
    const result = await sendEmail({
      to: "user@example.com",
      userFirstName: "John",
      listingTitle: "Test",
      listingUrl: "https://test.com",
    })

    expect(result).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("returns false when Brevo API fails", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => "Internal Server Error",
    })

    const result = await sendListingCreatedByRepEmail({
      to: "user@example.com",
      userFirstName: "John",
      listingTitle: "Test",
      listingUrl: "https://test.com",
    })

    expect(result).toBe(false)
  })

  it("returns false when fetch throws", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network error"))

    const result = await sendListingCreatedByRepEmail({
      to: "user@example.com",
      userFirstName: "John",
      listingTitle: "Test",
      listingUrl: "https://test.com",
    })

    expect(result).toBe(false)
  })

  it("includes correct HTML structure", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    })

    await sendListingCreatedByRepEmail({
      to: "user@example.com",
      userFirstName: "Jane",
      listingTitle: "Luxury Villa",
      listingUrl: "https://test.com/properties/nairobi/luxury-villa",
    })

    const body = JSON.parse(mockFetch.mock.calls[0][1].body)
    const html = body.htmlContent

    expect(html).toContain("New Listing Created on Your Behalf")
    expect(html).toContain("Jane")
    expect(html).toContain("Luxury Villa")
    expect(html).toContain('href="https://test.com/properties/nairobi/luxury-villa"')
    expect(html).toContain("View Listing")
    expect(html).toContain("support@allpropertylink.co.ke")
    expect(html).toContain("font-family: system-ui")
  })
})

describe("sendKycSubmittedAdminEmail", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn()
    global.fetch = mockFetch
    vi.clearAllMocks()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  const baseParams = {
    adminEmails: ["admin1@example.com", "admin2@example.com"],
    submitterName: "Jane Doe",
    submitterEmail: "jane@example.com",
    documentType: "NATIONAL_ID",
    isResubmit: false,
    reviewUrl: "https://admin.allpropertylink.co.ke/kyc",
  }

  it("sends one Brevo call per admin with new-submission subject", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) })

    const result = await sendKycSubmittedAdminEmail(baseParams)

    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledTimes(2)
    const bodies = mockFetch.mock.calls.map((c) => JSON.parse(c[1].body))
    expect(bodies.map((b) => b.to)).toEqual([[{ email: "admin1@example.com" }], [{ email: "admin2@example.com" }]])
    for (const body of bodies) {
      expect(body.subject).toBe("New KYC Verification Request — Review Required")
      expect(body.htmlContent).toContain("Jane Doe")
      expect(body.htmlContent).toContain("jane@example.com")
      expect(body.htmlContent).toContain("NATIONAL_ID")
      expect(body.htmlContent).toContain("https://admin.allpropertylink.co.ke/kyc")
    }
  })

  it("uses resubmit subject when isResubmit is true", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) })

    await sendKycSubmittedAdminEmail({ ...baseParams, isResubmit: true })

    const body = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(body.subject).toBe("KYC Resubmitted — Review Required")
    expect(body.htmlContent).toContain("resubmitted")
  })

  it("returns false without calling Brevo when no admin emails", async () => {
    const result = await sendKycSubmittedAdminEmail({ ...baseParams, adminEmails: ["  ", ""] })

    expect(result).toBe(false)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("returns true if at least one admin delivery succeeds", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, text: async () => "err" })
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) })

    const result = await sendKycSubmittedAdminEmail(baseParams)

    expect(result).toBe(true)
  })

  it("returns false when all admin deliveries fail", async () => {
    mockFetch.mockRejectedValue(new Error("Network error"))

    const result = await sendKycSubmittedAdminEmail(baseParams)

    expect(result).toBe(false)
  })

  it("escapes HTML in submitter fields", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) })

    await sendKycSubmittedAdminEmail({
      ...baseParams,
      adminEmails: ["admin@example.com"],
      submitterName: "<script>alert(1)</script>",
    })

    const body = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(body.htmlContent).toContain("&lt;script&gt;")
    expect(body.htmlContent).not.toContain("<script>alert(1)</script>")
  })
})