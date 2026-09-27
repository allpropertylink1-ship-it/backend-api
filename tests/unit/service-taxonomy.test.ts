import { describe, it, expect } from "vitest";
import {
  SECTORS,
  OTHER_SECTOR_ID,
  SPECIALTY_ALIASES,
  TAXONOMY_VERSION,
  canonicalCode,
  categorySlugForSpecialty,
  isOtherSpecialty,
  labelForSpecialty,
  sectorForSpecialty,
  validateSpecialties,
} from "@/lib/service-taxonomy";

describe("service taxonomy", () => {
  it("has 17 sectors A-Z with Other last", () => {
    expect(SECTORS).toHaveLength(17);
    const names = SECTORS.map((s) => s.name);
    expect(names[names.length - 1]).toBe("Other");
    expect(SECTORS[SECTORS.length - 1].id).toBe(OTHER_SECTOR_ID);
    const alpha = names.slice(0, -1);
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    expect([...alpha].sort(cmp)).toEqual(alpha);
  });

  it("keeps every specialty list A-Z with Other pinned last", () => {
    for (const s of SECTORS) {
      if (s.id === OTHER_SECTOR_ID) continue;
      const last = s.specialties[s.specialties.length - 1];
      expect(last.isOther).toBe(true);
      const labels = s.specialties.slice(0, -1).map((sp) => sp.label);
      const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      expect([...labels].sort(cmp)).toEqual(labels);
    }
  });

  it("resolves aliases to one shelf", () => {
    expect(canonicalCode("PLUMBING_SERVICES")).toBe("PLUMBING");
    expect(categorySlugForSpecialty("PLUMBING_SERVICES")).toBe(
      categorySlugForSpecialty("PLUMBING")
    );
    for (const alias of Object.keys(SPECIALTY_ALIASES)) {
      expect(sectorForSpecialty(alias)?.id).toBe(sectorForSpecialty(canonicalCode(alias))?.id);
    }
  });

  it("routes unknown customs to the Other sector", () => {
    expect(sectorForSpecialty("SOLAR_WATER_HEATING")?.id).toBe(OTHER_SECTOR_ID);
    expect(labelForSpecialty("SOLAR_WATER_HEATING")).toBe("Solar Water Heating");
  });

  it("detects Other buckets", () => {
    expect(isOtherSpecialty("PLUMBING_WATER_OTHER")).toBe(true);
    expect(isOtherSpecialty("OTHER_CUSTOM")).toBe(true);
    expect(isOtherSpecialty("PLUMBING")).toBe(false);
  });

  it("enforces total + per-sector caps, exempting Other buckets", () => {
    const plumbing = SECTORS.find((s) => s.id === "PLUMBING_WATER")!.specialties
      .filter((sp) => !sp.isOther)
      .map((sp) => sp.code);
    const { valid, errors } = validateSpecialties([
      ...plumbing,
      "PLUMBING_WATER_OTHER",
      "OTHER_CUSTOM",
      "PLUMBING",
      "plumbing ",
    ]);
    // 11 plumbing + 2 buckets, deduped (PLUMBING twice, case-insensitive)
    expect(errors.length).toBeGreaterThan(0); // 11 > 8 per-sector cap
    expect(valid.length).toBeLessThanOrEqual(20);
    expect(TAXONOMY_VERSION).toBe(1);
  });
});
