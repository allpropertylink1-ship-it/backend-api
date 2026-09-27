import { describe, it, expect } from "vitest";
import { normalizeCategoryIds, withCategories } from "@/routes/services";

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
});
