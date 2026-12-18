import { describe, it, expect } from "vitest"
import { sanitizeRequestFields, formatListingPriceText } from "@/lib/property-request-fields"

const base = {
  title: "3 bedroom apartment in Kilimani",
  description: "Looking for a quiet 3 bedroom apartment with parking in Kilimani.",
  propertyType: "APARTMENT",
  listingPurpose: "FOR_RENT_LONG_TERM",
  pricePeriod: "PER_MONTH",
  minPrice: 30000,
  maxPrice: 60000,
  currency: "KES",
  city: "Nairobi",
  neighbourhood: "Kilimani",
  bedrooms: 3,
  bathrooms: 2,
  plotSize: null,
  plotSizeUnit: "SQFT",
}

describe("sanitizeRequestFields", () => {
  it("accepts a valid request and applies defaults", () => {
    const result = sanitizeRequestFields(base)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.title).toBe(base.title)
    expect(result.data.minPrice).toBe(30000)
    expect(result.data.notifyEmail).toBe(true)
    expect(result.data.notifySms).toBe(false)
    expect(result.data.features).toEqual([])
  })

  it("blocks phone numbers and emails in title and description", () => {
    const phone = sanitizeRequestFields({ ...base, description: "Call me on 0712 345 678 please" })
    expect(phone.ok).toBe(false)
    if (!phone.ok) expect(phone.code).toBe("CONTACT_BLOCKED")
    const email = sanitizeRequestFields({ ...base, title: "Email me at grace@example.com" })
    expect(email.ok).toBe(false)
    if (!email.ok) expect(email.code).toBe("CONTACT_BLOCKED")
  })

  it("rejects bad budget ranges and missing budget", () => {
    const badRange = sanitizeRequestFields({ ...base, minPrice: 80000, maxPrice: 30000 })
    expect(badRange.ok).toBe(false)
    const noBudget = sanitizeRequestFields({ ...base, minPrice: null, maxPrice: null })
    expect(noBudget.ok).toBe(false)
  })

  it("rejects bad enum values", () => {
    expect(sanitizeRequestFields({ ...base, propertyType: "CASTLE" }).ok).toBe(false)
    expect(sanitizeRequestFields({ ...base, listingPurpose: "LEASE" }).ok).toBe(false)
    expect(sanitizeRequestFields({ ...base, plotSizeUnit: "MILES" }).ok).toBe(false)
  })

  it("keeps existing values when patching with a partial body", () => {
    const result = sanitizeRequestFields({ maxPrice: 45000 }, {
      ...base,
      minPrice: 30000,
      maxPrice: 60000,
      subType: null,
      region: null,
      country: "Kenya",
      features: [],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.maxPrice).toBe(45000)
    expect(result.data.title).toBe(base.title)
    expect(result.data.bedrooms).toBe(3)
  })
})

describe("formatListingPriceText", () => {
  it("formats price with period label", () => {
    expect(formatListingPriceText(45000, "PER_MONTH")).toBe("KES 45,000 / month")
    expect(formatListingPriceText(3000, "PER_NIGHT", "kes")).toBe("KES 3,000 / night")
    expect(formatListingPriceText(null, "TOTAL")).toBe("Price on request")
  })
})
