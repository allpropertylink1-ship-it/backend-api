import { describe, it, expect } from "vitest"
import { escapeHtml, safeSubject } from "@/lib/escape-html"

describe("escapeHtml", () => {
  it("escapes all HTML special characters", () => {
    expect(escapeHtml(`<img src=x onerror="alert('1')">&`)).toBe("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;")
    expect(escapeHtml("<script>alert(1)</script>")).toBe("&lt;script&gt;alert(1)&lt;/script&gt;")
  })

  it("handles nullish input", () => {
    expect(escapeHtml(undefined as unknown as string)).toBe("")
  })
})

describe("safeSubject", () => {
  it("removes line breaks and extra spaces", () => {
    expect(safeSubject("Hello\r\nBcc: evil@example.com")).toBe("Hello Bcc: evil@example.com")
    expect(safeSubject("  a   b  ")).toBe("a b")
  })
})
