import { describe, it, expect } from "vitest"
import { propertyCreateSchema, type PropertyCreateInput } from "@/lib/validations"

describe("propertyCreateSchema", () => {
  const validInput: PropertyCreateInput = {
    title: "Test Property",
    description: "A beautiful test property for sale",
    price: 5000000,
    currency: "KES",
    propertyType: "APARTMENT",
    listingPurpose: "FOR_SALE",
    address: "123 Test Street",
    city: "Nairobi",
    region: "Nairobi County",
    bedrooms: 3,
    bathrooms: 2,
    area: 1500,
    features: ["parking", "pool", "garden"],
    images: ["https://example.com/image1.jpg"],
    coverImage: "https://example.com/image1.jpg",
    latitude: -1.2921,
    longitude: 36.8219,
  }

  describe("valid inputs", () => {
    it("accepts complete valid input", () => {
      const result = propertyCreateSchema.safeParse(validInput)
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.title).toBe("Test Property")
        expect(result.data.price).toBe(5000000)
        expect(result.data.propertyType).toBe("APARTMENT")
      }
    })

    it("accepts minimal required fields", () => {
      // coverImage is required and must be one of images — minimal means
      // "no optional extras", not "no photos".
      const minimal = {
        title: "Minimal Property",
        description: "Minimal description here",
        propertyType: "HOUSE" as const,
        address: "456 Minimal Ave",
        city: "Mombasa",
        region: "Coast",
        images: ["https://example.com/minimal.jpg"],
        coverImage: "https://example.com/minimal.jpg",
      }
      const result = propertyCreateSchema.safeParse(minimal)
      expect(result.success).toBe(true)
    })

    it("defaults currency to KES", () => {
      const input = { ...validInput, currency: undefined }
      const result = propertyCreateSchema.safeParse(input)
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.currency).toBe("KES")
      }
    })

    it("accepts all property types", () => {
      const types = ["APARTMENT", "HOUSE", "LAND", "COMMERCIAL"] as const
      types.forEach((type) => {
        const result = propertyCreateSchema.safeParse({ ...validInput, propertyType: type })
        expect(result.success).toBe(true)
      })
    })

    it("accepts all listing purposes", () => {
      const purposes = ["FOR_SALE", "FOR_RENT_LONG_TERM", "FOR_RENT_SHORT_TERM", undefined] as const
      purposes.forEach((purpose) => {
        const input = { ...validInput, listingPurpose: purpose }
        const result = propertyCreateSchema.safeParse(input)
        expect(result.success).toBe(true)
      })
    })

    it("accepts optional fields as undefined", () => {
      const input = {
        ...validInput,
        price: undefined,
        listingPurpose: undefined,
        bedrooms: undefined,
        bathrooms: undefined,
        area: undefined,
        features: undefined,
        latitude: undefined,
        longitude: undefined,
      }
      const result = propertyCreateSchema.safeParse(input)
      expect(result.success).toBe(true)
    })

    it("accepts price as null", () => {
      const input = { ...validInput, price: null }
      const result = propertyCreateSchema.safeParse(input)
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.price).toBeNull()
      }
    })

    it("accepts empty array for features", () => {
      const input = { ...validInput, features: [] }
      const result = propertyCreateSchema.safeParse(input)
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.features).toEqual([])
      }
    })

    it("rejects empty images when a cover photo is required", () => {
      const input = { ...validInput, images: [] }
      const result = propertyCreateSchema.safeParse(input)
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.coverImage?.[0]).toContain("one of the uploaded images")
      }
    })
  })

  describe("invalid inputs", () => {
    it("rejects title shorter than 3 chars", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, title: "Ab" })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.title?.[0]).toContain("3 characters")
      }
    })

    it("rejects description shorter than 10 chars", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, description: "Short" })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.description?.[0]).toContain("10 characters")
      }
    })

    it("rejects non-positive price", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, price: -100 })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.price?.[0]).toContain("positive")
      }
    })

    it("rejects zero price", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, price: 0 })
      expect(result.success).toBe(false)
    })

    it("rejects invalid property type", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, propertyType: "INVALID" as any })
      expect(result.success).toBe(false)
    })

    it("rejects invalid listing purpose", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, listingPurpose: "INVALID" as any })
      expect(result.success).toBe(false)
    })

    it("rejects empty address", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, address: "" })
      expect(result.success).toBe(false)
    })

    it("rejects empty city", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, city: "" })
      expect(result.success).toBe(false)
    })

    it("rejects empty region", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, region: "" })
      expect(result.success).toBe(false)
    })

    it("rejects negative bedrooms", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, bedrooms: -1 })
      expect(result.success).toBe(false)
    })

    it("rejects negative bathrooms", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, bathrooms: -1 })
      expect(result.success).toBe(false)
    })

    it("rejects negative area", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, area: -100 })
      expect(result.success).toBe(false)
    })

    it("rejects non-integer bedrooms", () => {
      const result = propertyCreateSchema.safeParse({ ...validInput, bedrooms: 2.5 })
      expect(result.success).toBe(false)
    })

    it("accepts string features array", () => {
      const input = { ...validInput, features: "parking, pool, garden" }
      // The schema expects array of strings - this will fail as designed
      const result = propertyCreateSchema.safeParse(input)
      expect(result.success).toBe(false)
    })

    it("returns all validation errors at once", () => {
      const result = propertyCreateSchema.safeParse({
        title: "Ab",
        description: "Short",
        price: -100,
        propertyType: "INVALID",
        address: "",
        city: "",
        region: "",
      })
      expect(result.success).toBe(false)
      if (!result.success) {
        const errors = result.error.flatten().fieldErrors
        expect(errors.title).toBeDefined()
        expect(errors.description).toBeDefined()
        expect(errors.price).toBeDefined()
        expect(errors.propertyType).toBeDefined()
        expect(errors.address).toBeDefined()
        expect(errors.city).toBeDefined()
        expect(errors.region).toBeDefined()
      }
    })
  })
})