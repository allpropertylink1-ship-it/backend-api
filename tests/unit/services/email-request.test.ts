import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/config", () => ({
  config: {
    brevo: { apiKey: "test-key", senderEmail: "info@allpropertylink.com", senderName: "All Property Link" },
    frontendUrl: "https://test.allpropertylink.com",
  },
}))

import {
  sendRequestMatchEmail,
  sendRequestResponseEmail,
  sendRequestMessageEmail,
} from "@/services/email"

describe("request emails escape member text", () => {
  const originalFetch = global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
    global.fetch = mockFetch
    vi.clearAllMocks()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  function lastBody() {
    const call = mockFetch.mock.calls[mockFetch.mock.calls.length - 1]
    return JSON.parse(call[1].body)
  }

  it("escapes the request title in the match email and strips line breaks from the subject", async () => {
    await sendRequestMatchEmail({
      to: "grace@example.com",
      property: { title: "3 Bed <b>Kilimani</b>", city: "Nairobi", slug: "3-bed-kilimani", propertyType: "APARTMENT" },
      requestTitle: "<img src=x onerror=alert(1)>\r\nBcc: evil@example.com",
      matchedSavedSearch: true,
    })
    const body = lastBody()
    expect(body.subject).not.toMatch(/[\r\n]/)
    expect(body.htmlContent).not.toContain("<img src=x")
    expect(body.htmlContent).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect(body.htmlContent).toContain("&lt;b&gt;Kilimani&lt;/b&gt;")
    expect(body.htmlContent).toContain("saved search and your request")
  })

  it("escapes responder name and note in the reply email", async () => {
    await sendRequestResponseEmail({
      to: "grace@example.com",
      firstName: "Grace",
      requestTitle: "3 bed <script>x</script>",
      responderName: "<b>Kip</b>",
      propertyTitle: "Listing <img src=x>",
      note: "<script>alert(1)</script>",
      link: "https://test.allpropertylink.com/dashboard/requests/abc",
    })
    const body = lastBody()
    expect(body.htmlContent).not.toContain("<script>alert(1)</script>")
    expect(body.htmlContent).not.toContain("<b>Kip</b>")
    expect(body.htmlContent).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(body.htmlContent).toContain("&lt;b&gt;Kip&lt;/b&gt;")
    expect(body.subject).not.toMatch(/[\r\n]/)
  })

  it("truncates and escapes the message preview in the thread email", async () => {
    const long = "<script>alert(1)</script>" + "x".repeat(500)
    await sendRequestMessageEmail({
      to: "grace@example.com",
      firstName: "Grace",
      senderName: "Kip <b>",
      requestTitle: "3 bed",
      message: long,
      link: "https://test.allpropertylink.com/dashboard/requests/abc",
    })
    const body = lastBody()
    expect(body.htmlContent).not.toContain("<script>alert(1)</script>")
    expect(body.htmlContent).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(body.htmlContent).toContain("...")
    expect(body.htmlContent).not.toContain("x".repeat(400))
  })
})
