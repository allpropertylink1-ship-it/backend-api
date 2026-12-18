import { describe, it, expect } from "vitest"
import {
  matchesRequest,
  requestMatchFailures,
  toSquareFeet,
  validateRequestText,
  type PropertyLike,
  type RequestLike,
} from "@/lib/request-matcher"

const request: RequestLike = {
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

const property: PropertyLike = {
  title: "3 Bedroom Apartment in Kilimani",
  description: "Spacious apartment with parking.",
  address: "Argwings Kodhek Road, Kilimani",
  city: "Nairobi",
  region: "Nairobi County",
  propertyType: "APARTMENT",
  listingPurpose: "FOR_RENT_LONG_TERM",
  pricePeriod: "PER_MONTH",
  price: 55000,
  currency: "KES",
  bedrooms: 3,
  bathrooms: 2,
  plotSize: null,
  plotSizeUnit: "SQFT",
}

describe("matchesRequest", () => {
  it("matches a listing that passes every rule", () => {
    expect(matchesRequest(request, property)).toBe(true)
    expect(requestMatchFailures(request, property)).toEqual([])
  })

  it("fails on wrong type, purpose and period", () => {
    const bad = { ...property, propertyType: "COMMERCIAL", listingPurpose: "FOR_SALE", pricePeriod: "TOTAL" }
    const fields = requestMatchFailures(request, bad)
    expect(fields).toEqual(expect.arrayContaining(["type", "purpose", "period"]))
    expect(matchesRequest(request, bad)).toBe(false)
  })

  it("fails when price is above the budget or listing has no price", () => {
    expect(requestMatchFailures(request, { ...property, price: 65000 })).toEqual(["price"])
    expect(requestMatchFailures(request, { ...property, price: null })).toEqual(["price"])
    expect(matchesRequest(request, { ...property, price: 30000 })).toBe(true)
    expect(matchesRequest(request, { ...property, price: 60000 })).toBe(true)
  })

  it("matches city after normalising case and spacing", () => {
    expect(matchesRequest(request, { ...property, city: "  nairobi  " })).toBe(true)
    expect(requestMatchFailures(request, { ...property, city: "Mombasa" })).toEqual(["city"])
  })

  it("finds neighbourhood text in address, title or description", () => {
    expect(matchesRequest(request, { ...property, title: "Kilimani 3 bed", address: "Nairobi" })).toBe(true)
    expect(matchesRequest(request, { ...property, description: "Near kilimani mall", address: "Nairobi" })).toBe(true)
    expect(requestMatchFailures(request, { ...property, title: "3 bed", address: "Westlands", description: "Nice" })).toEqual(["neighbourhood"])
  })

  it("fails when bedrooms or bathrooms are below the minimum", () => {
    expect(requestMatchFailures(request, { ...property, bedrooms: 2 })).toEqual(["bedrooms"])
    expect(requestMatchFailures(request, { ...property, bathrooms: 1 })).toEqual(["bathrooms"])
    expect(requestMatchFailures(request, { ...property, bedrooms: null })).toEqual(["bedrooms"])
  })

  it("fails on a different currency", () => {
    expect(requestMatchFailures(request, { ...property, currency: "USD" })).toEqual(["currency"])
  })

  it("matches a unit that fits price, period and bedrooms", () => {
    const withUnits: PropertyLike = {
      ...property,
      bedrooms: 2,
      price: 100000,
      units: [
        { bedrooms: 2, bathrooms: 1, price: 45000, pricePeriod: "PER_MONTH", listingPurpose: "FOR_RENT_LONG_TERM", status: "AVAILABLE" },
        { bedrooms: 3, bathrooms: 2, price: 55000, pricePeriod: "PER_MONTH", listingPurpose: "FOR_RENT_LONG_TERM", status: "AVAILABLE" },
      ],
    }
    expect(matchesRequest(request, withUnits)).toBe(true)
  })

  it("fails when no unit fits", () => {
    const withUnits: PropertyLike = {
      ...property,
      price: null,
      units: [
        { bedrooms: 2, bathrooms: 2, price: 45000, pricePeriod: "PER_MONTH", listingPurpose: "FOR_RENT_LONG_TERM", status: "AVAILABLE" },
      ],
    }
    expect(requestMatchFailures(request, withUnits)).toEqual(["bedrooms"])
  })
})

describe("plot size matching", () => {
  const landRequest: RequestLike = {
    propertyType: "LAND",
    listingPurpose: "FOR_SALE",
    pricePeriod: "TOTAL",
    minPrice: 1000000,
    maxPrice: 5000000,
    currency: "KES",
    city: "Kiambu",
    plotSize: 4000,
    plotSizeUnit: "SQM",
  }
  const land: PropertyLike = {
    title: "1 acre plot in Kiambu",
    city: "Kiambu",
    propertyType: "LAND",
    listingPurpose: "FOR_SALE",
    pricePeriod: "TOTAL",
    price: 3000000,
    currency: "KES",
    plotSize: 1,
    plotSizeUnit: "ACRE",
  }

  it("converts units to square feet", () => {
    expect(toSquareFeet(1, "ACRE")).toBe(43560)
    expect(toSquareFeet(1, "HECTARE")).toBeCloseTo(107639, 0)
    expect(toSquareFeet(1, "SQM")).toBeCloseTo(10.7639, 3)
    expect(toSquareFeet(1, "SQFT")).toBe(1)
  })

  it("matches 1 acre against a 4000 sqm minimum", () => {
    // 1 acre = 43,560 sq ft; 4,000 sqm = 43,055.6 sq ft
    expect(matchesRequest(landRequest, land)).toBe(true)
  })

  it("fails when the listing plot is smaller than the request", () => {
    const small = { ...land, plotSize: 3000, plotSizeUnit: "SQM" }
    expect(requestMatchFailures(landRequest, small)).toEqual(["size"])
  })

  it("skips the size check when either side has no size", () => {
    expect(matchesRequest(landRequest, { ...land, plotSize: null })).toBe(true)
    expect(matchesRequest({ ...landRequest, plotSize: null }, land)).toBe(true)
  })
})

describe("validateRequestText", () => {
  it("accepts a normal request text", () => {
    expect(validateRequestText("Looking for a 3 bedroom apartment in Kilimani, budget KES 55,000 per month.")).toEqual({ ok: true })
  })

  it("blocks phone numbers and emails in public text", () => {
    expect(validateRequestText("Call me on 0712 345 678").code).toBe("CONTACT_BLOCKED")
    expect(validateRequestText("Email me at grace@example.com").code).toBe("CONTACT_BLOCKED")
    expect(validateRequestText("+254712345678").code).toBe("CONTACT_BLOCKED")
  })

  it("allows contact details only when allowContact is true", () => {
    expect(validateRequestText("Call me on 0712 345 678", { allowContact: true })).toEqual({ ok: true })
  })

  it("blocks banned words even when contact details are allowed", () => {
    expect(validateRequestText("This is a scam listing", { allowContact: true }).code).toBe("BANNED_WORD")
  })

  it("checks length bounds", () => {
    expect(validateRequestText("   ").code).toBe("TOO_SHORT")
    expect(validateRequestText("a".repeat(20), { maxLength: 10 }).code).toBe("TOO_LONG")
  })
})
