import { describe, it, expect } from "vitest";
import {
  normalizeCategoryIds,
  sanitizeShelfPrices,
  withCategories,
  specialtySlugsForProfile,
  pruneShelfPricesToShelves,
  SINGLE_LISTING_LIMIT_CODE,
  SPECIALTIES_REQUIRED_CODE,
  SHELVES_SYNCED_CODE,
} from "@/routes/services";

describe("multi-shelf helpers", () => {
  it("normalizes single + array shelves, deduped, primary first, capped", () => {
    expect(normalizeCategoryIds({})).toEqual([]);
    expect(normalizeCategoryIds({ categoryId: "a" })).toEqual(["a"]);
    expect(normalizeCategoryIds({ categoryId: "a", categoryIds: ["b", "a", "c"] })).toEqual([
      "a",
      "b",
      "c",
    ]);
    const many = normalizeCategoryIds({
      categoryIds: Array.from({ length: 15 }, (_, i) => `c${i}`),
    });
    expect(many).toHaveLength(10);
  });

  it("shapes categories[] primary-first and deduped", () => {
    const primary = { id: "a", name: "A" };
    const row = {
      category: primary,
      extraCategories: [{ category: { id: "b", name: "B" } }, { category: primary }],
    };
    expect(withCategories(row).categories).toEqual([primary, { id: "b", name: "B" }]);
  });

  it("exposes single-listing error codes", () => {
    expect(SINGLE_LISTING_LIMIT_CODE).toBe("SINGLE_LISTING_LIMIT");
    expect(SPECIALTIES_REQUIRED_CODE).toBe("SPECIALTIES_REQUIRED");
    expect(SHELVES_SYNCED_CODE).toBe("SHELVES_SYNCED_FROM_PROFILE");
  });

  it("maps profile specialties to deduped slugs (alias-aware)", () => {
    expect(specialtySlugsForProfile([])).toEqual([]);
    expect(specialtySlugsForProfile("nope")).toEqual([]);
    // PLUMBING_SERVICES aliases to PLUMBING -> single "plumbing" shelf
    expect(specialtySlugsForProfile(["PLUMBING", "PLUMBING_SERVICES", "plumbing "])).toEqual([
      "plumbing",
    ]);
    expect(specialtySlugsForProfile(["ELECTRICAL", "CARPENTRY"])).toEqual([
      "electrical",
      "carpentry",
    ]);
  });

  it("prunes shelf prices to the listing's own shelves", () => {
    expect(
      pruneShelfPricesToShelves(
        [
          { categoryId: "a", price: 100 },
          { categoryId: "zzz", price: 200 },
        ],
        ["a", "b"]
      )
    ).toEqual([{ categoryId: "a", price: 100 }]);
  });

  it("sanitizes per-shelf prices against the listing shelves", () => {
    expect(sanitizeShelfPrices("nope" as unknown, ["a"])).toBeUndefined();
    expect(
      sanitizeShelfPrices(
        [
          { categoryId: "a", price: "1500" },
          { categoryId: "b", price: 2000 },
          { categoryId: "zzz", price: 100 },
          { categoryId: "a", price: 999 },
          { categoryId: "b", price: -5 },
          { categoryId: "b", price: "abc" },
        ],
        ["a", "b"]
      )
    ).toEqual([
      { categoryId: "a", price: 1500 },
      { categoryId: "b", price: 2000 },
    ]);
    expect(sanitizeShelfPrices([], ["a"])).toEqual([]);
  });
});
