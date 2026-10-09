import { describe, it, expect } from "vitest"
import { normalizeKenyanPhone, phoneLookupVariants, isValidKenyanPhone } from "@/lib/phone"

describe("normalizeKenyanPhone", () => {
  it("accepts 9-digit Safaricom core", () => {
    expect(normalizeKenyanPhone("712345678")).toBe("+254712345678")
  })

  it("accepts 9-digit Airtel 1xx core", () => {
    expect(normalizeKenyanPhone("112345678")).toBe("+254112345678")
  })

  it("accepts 0-prefixed 07xx", () => {
    expect(normalizeKenyanPhone("0712345678")).toBe("+254712345678")
  })

  it("accepts 0-prefixed 01xx (Airtel)", () => {
    expect(normalizeKenyanPhone("0112345678")).toBe("+254112345678")
  })

  it("accepts +254 and bare 254 forms", () => {
    expect(normalizeKenyanPhone("+254712345678")).toBe("+254712345678")
    expect(normalizeKenyanPhone("254112345678")).toBe("+254112345678")
  })

  it("strips spaces and dashes", () => {
    expect(normalizeKenyanPhone("0712 345 678")).toBe("+254712345678")
    expect(normalizeKenyanPhone("+254-712-345-678")).toBe("+254712345678")
  })

  it("rejects wrong lengths", () => {
    expect(normalizeKenyanPhone("71234567")).toBeNull()
    expect(normalizeKenyanPhone("7123456789")).toBeNull()
    expect(normalizeKenyanPhone("")).toBeNull()
  })

  it("rejects non-mobile and foreign numbers", () => {
    expect(normalizeKenyanPhone("020123456")).toBeNull() // Nairobi landline
    expect(normalizeKenyanPhone("+14155552671")).toBeNull() // US number
    expect(normalizeKenyanPhone("+971501234567")).toBeNull() // UAE number
    expect(normalizeKenyanPhone("abcdefghi")).toBeNull()
  })

  it("rejects non-string input", () => {
    expect(normalizeKenyanPhone(null)).toBeNull()
    expect(normalizeKenyanPhone(undefined)).toBeNull()
    expect(normalizeKenyanPhone(712345678)).toBeNull()
  })
})

describe("phoneLookupVariants", () => {
  it("covers normalized, raw, and 0-prefixed shapes", () => {
    expect(phoneLookupVariants("+254712345678")).toEqual([
      "+254712345678",
      "712345678",
      "0712345678",
    ])
  })
})

describe("isValidKenyanPhone", () => {
  it("mirrors normalizeKenyanPhone", () => {
    expect(isValidKenyanPhone("0712345678")).toBe(true)
    expect(isValidKenyanPhone("0112345678")).toBe(true)
    expect(isValidKenyanPhone("not-a-number")).toBe(false)
  })
})
