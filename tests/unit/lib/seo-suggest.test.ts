import { describe, it, expect } from "vitest"
import {
  suggestSeo,
  classifyCategory,
  categoryLabelFromSeoTitle,
  slugifyCat,
} from "@/lib/seo-suggest"

describe("suggestSeo", () => {
  it("builds a full SEO title and description", () => {
    const out = suggestSeo({
      propertyType: "APARTMENT",
      listingPurpose: "FOR_RENT_LONG_TERM",
      city: "Nairobi",
      area: "Githurai 45",
      price: 6500,
      pricePeriod: "PER_MONTH",
      description: "Spacious bedsitter near the road.",
    })
    expect(out.seoTitle).toBe("Apartment to Let in Githurai 45, Nairobi — KES 6,500/month")
    expect(out.seoDescription).toBe("Spacious bedsitter near the road.")
  })

  it("never invents place or price segments when missing", () => {
    const out = suggestSeo({ propertyType: "HOUSE", listingPurpose: "FOR_SALE" })
    expect(out.seoTitle).toBe("House for Sale")
    expect(out.seoDescription).toContain("House for Sale")
  })

  it("falls back to a contact line when description is empty", () => {
    const out = suggestSeo({ propertyType: "LAND", listingPurpose: "FOR_SALE", city: "Masinga" })
    expect(out.seoTitle).toBe("Land for Sale in Masinga")
    expect(out.seoDescription).toContain("Contact the lister")
  })

  it("clamps long descriptions to 155 chars", () => {
    const out = suggestSeo({ description: "x".repeat(300) })
    expect(out.seoDescription.length).toBeLessThanOrEqual(155)
  })

  it("strips HTML and bullet junk from place fields", () => {
    const out = suggestSeo({ propertyType: "HOUSE", city: "Nyali ·, Mombasa" })
    expect(out.seoTitle).not.toContain("·")
    expect(out.seoTitle).not.toContain("<")
  })
})

describe("classifyCategory", () => {
  it("recovers true labels verbatim", () => {
    expect(classifyCategory("Clothing & Footwear")).toEqual({
      name: "Clothing & Footwear",
      slug: "clothing-and-footwear",
      fundi: false,
    })
    expect(classifyCategory("Beautification & Landscaping")?.slug).toBe("beautification-and-landscaping")
  })

  it("flags fundi trades", () => {
    expect(classifyCategory("Electronics Repair,Mobile Phone Repair")?.fundi).toBe(true)
    expect(classifyCategory("Plumbing")?.fundi).toBe(true)
  })

  it("returns null for empty or mojibake labels", () => {
    expect(classifyCategory("")).toBeNull()
    expect(classifyCategory("—")).toBeNull()
    expect(classifyCategory("�")).toBeNull()
  })
})

describe("categoryLabelFromSeoTitle", () => {
  it("extracts the label from migrated SEO titles", () => {
    expect(categoryLabelFromSeoTitle("Shikx — Clothing & Footwear in Nairobi")).toBe("Clothing & Footwear")
    expect(categoryLabelFromSeoTitle("David — Plumbing in Utawala")).toBe("Plumbing")
  })

  it("returns null when the pattern is absent", () => {
    expect(categoryLabelFromSeoTitle("Just a title")).toBeNull()
    expect(categoryLabelFromSeoTitle("")).toBeNull()
  })
})

describe("slugifyCat", () => {
  it("slugifies category names", () => {
    expect(slugifyCat("Painting & Decorating")).toBe("painting-and-decorating")
  })
})
