import { describe, it, expect, vi, beforeEach } from "vitest"
import { slugify, uniqueSlug } from "@/lib/slug"

vi.mock("@/lib/prisma", () => ({
  prisma: {
    property: {
      findUnique: vi.fn(),
    },
    purgedSlug: {
      findUnique: vi.fn(),
    },
  },
}))

import { prisma } from "@/lib/prisma"

describe("slug utilities", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(prisma.purgedSlug.findUnique as any).mockResolvedValue(null)
  })

  describe("slugify", () => {
    it("converts string to lowercase", () => {
      expect(slugify("HELLO WORLD")).toBe("hello-world")
    })

    it("replaces non-alphanumeric chars with hyphens", () => {
      expect(slugify("Hello @ World!")).toBe("hello-world")
    })

    it("collapses multiple hyphens", () => {
      expect(slugify("Hello---World")).toBe("hello-world")
    })

    it("trims leading/trailing hyphens", () => {
      expect(slugify("-hello-world-")).toBe("hello-world")
    })

    it("truncates to 60 chars", () => {
      const long = "a".repeat(70)
      expect(slugify(long)).toHaveLength(60)
    })

    it("handles empty string", () => {
      expect(slugify("")).toBe("")
    })

    it("handles special characters", () => {
      expect(slugify("Property #1: Nairobi's Best!")).toBe("property-1-nairobi-s-best")
    })

    it("handles unicode", () => {
      expect(slugify("Nairobi Kenya")).toBe("nairobi-kenya")
    })
  })

  describe("uniqueSlug", () => {
    it("returns base slug when unique", async () => {
      ;(prisma.property.findUnique as any).mockResolvedValue(null)
      const result = await uniqueSlug("My Property")
      expect(result).toBe("my-property")
      expect(prisma.property.findUnique).toHaveBeenCalledOnce()
    })

    it("appends number when slug exists", async () => {
      ;(prisma.property.findUnique as any)
        .mockResolvedValueOnce({ id: "1" }) // my-property exists
        .mockResolvedValueOnce({ id: "2" }) // my-property-2 exists
        .mockResolvedValueOnce(null) // my-property-3 is free

      const result = await uniqueSlug("My Property")
      expect(result).toBe("my-property-3")
      expect(prisma.property.findUnique).toHaveBeenCalledTimes(3)
    })

    it("handles empty base string", async () => {
      ;(prisma.property.findUnique as any).mockResolvedValue(null)
      const result = await uniqueSlug("")
      expect(result).toBe("property")
    })

    it("handles only special chars", async () => {
      ;(prisma.property.findUnique as any).mockResolvedValue(null)
      const result = await uniqueSlug("!@#$%")
      expect(result).toBe("property")
    })

    it("skips slugs reserved in purged_slugs", async () => {
      ;(prisma.property.findUnique as any).mockResolvedValue(null)
      ;(prisma.purgedSlug.findUnique as any)
        .mockResolvedValueOnce({ slug: "my-property" })
        .mockResolvedValueOnce(null)
      const result = await uniqueSlug("My Property")
      expect(result).toBe("my-property-2")
    })
  })
})