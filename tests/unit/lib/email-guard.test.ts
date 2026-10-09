import { describe, it, expect } from "vitest"
import {
  extractDomain,
  normalizeEmail,
  isDisposableDomain,
  validateSignupEmail,
  FRONTEND_QUICK_LIST,
} from "@/lib/email-guard"

describe("validateSignupEmail normalization", () => {
  it("trims whitespace and lowercases domain", () => {
    const res = validateSignupEmail("  JOHN@TempMail.com ")
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe("DISPOSABLE_EMAIL")
    expect(normalizeEmail("  JOHN@TempMail.com ")).toBe("JOHN@tempmail.com")
  })

  it("strips a single trailing dot from the domain", () => {
    expect(normalizeEmail("john@tempmail.com.")).toBe("john@tempmail.com")
    const res = validateSignupEmail("john@tempmail.com.")
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe("DISPOSABLE_EMAIL")
  })

  it("rejects invalid and non-string input as INVALID_EMAIL", () => {
    for (const bad of ["bad-email", ""]) {
      const res = validateSignupEmail(bad)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe("INVALID_EMAIL")
    }
    for (const bad of [null, undefined, 123, {}, []]) {
      const res = validateSignupEmail(bad)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe("INVALID_EMAIL")
    }
  })
})

describe("isDisposableDomain suffix match", () => {
  it("blocks subdomains of a listed disposable domain", () => {
    expect(isDisposableDomain("x.temp-mail.org")).toBe(true)
    const res = validateSignupEmail("a@x.temp-mail.org")
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe("DISPOSABLE_EMAIL")
  })
})

describe("EXTRA_BLOCK gaps", () => {
  it.each(["tempmail.com", "temp-mail.io", "tmpmail.com"])("blocks %s", (domain) => {
    expect(isDisposableDomain(domain)).toBe(true)
    const res = validateSignupEmail(`user@${domain}`)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe("DISPOSABLE_EMAIL")
  })
})

describe("privacy relays blocked", () => {
  it.each(["privaterelay.appleid.com", "relay.firefox.com"])("blocks %s", (domain) => {
    expect(isDisposableDomain(domain)).toBe(true)
    const res = validateSignupEmail(`user@${domain}`)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe("DISPOSABLE_EMAIL")
  })
})

describe("allowlist wins", () => {
  it.each([
    "user@gmail.com",
    "user@yahoo.com",
    "user@outlook.com",
    "user@icloud.com",
    "student@strathmore.edu",
    "student@strathmore.ac.ke",
    "info@kcb.co.ke",
    "info@redcross.or.ke",
    "info@ministry.go.ke",
    "user@uni.edu",
  ])("allows %s", (email) => {
    const res = validateSignupEmail(email)
    expect(res).toEqual({ ok: true, normalized: email.toLowerCase() })
  })
})

describe("FRONTEND_QUICK_LIST sanity", () => {
  it("flags every quick-list domain as DISPOSABLE via validateSignupEmail", () => {
    expect(FRONTEND_QUICK_LIST.length).toBeGreaterThan(0)
    for (const domain of FRONTEND_QUICK_LIST) {
      const res = validateSignupEmail(`user@${domain}`)
      expect(res, domain).toEqual({ ok: false, code: "DISPOSABLE_EMAIL" })
    }
  })
})

describe("extractDomain edge cases", () => {
  it("returns null for null, empty, and no-@ input", () => {
    expect(extractDomain(null)).toBeNull()
    expect(extractDomain(undefined)).toBeNull()
    expect(extractDomain("")).toBeNull()
    expect(extractDomain("   ")).toBeNull()
    expect(extractDomain("no-at-sign")).toBeNull()
    expect(extractDomain(123)).toBeNull()
  })
})
