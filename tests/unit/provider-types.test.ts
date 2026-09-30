import { describe, it, expect } from "vitest";
import { needsProviderMerge, normalizeProviderTypes } from "@/lib/provider-types";

describe("provider merge helpers", () => {
  it("maps FUNDI-only rows to SERVICE_PROVIDER", () => {
    const out = normalizeProviderTypes({
      userTypes: ["FUNDI"],
      primaryUserType: "FUNDI",
      category: "FUNDI",
    });
    expect(out).toEqual({
      userTypes: ["SERVICE_PROVIDER"],
      primaryUserType: "SERVICE_PROVIDER",
      category: "SERVICE_PROVIDER",
      changed: true,
    });
  });

  it("collapses dual FUNDI + SERVICE_PROVIDER holders to one value", () => {
    const out = normalizeProviderTypes({
      userTypes: ["FUNDI", "SERVICE_PROVIDER"],
      primaryUserType: "SERVICE_PROVIDER",
      category: "SERVICE_PROVIDER",
    });
    expect(out.userTypes).toEqual(["SERVICE_PROVIDER"]);
    expect(out.changed).toBe(true);
  });

  it("leaves unified and unrelated rows untouched", () => {
    for (const row of [
      { userTypes: ["SERVICE_PROVIDER"], primaryUserType: "SERVICE_PROVIDER", category: "Service Provider" },
      { userTypes: ["AGENT"], primaryUserType: "AGENT", category: "Real Estate Agent" },
      { userTypes: ["PROPERTY_OWNER", "AGENT"], primaryUserType: "PROPERTY_OWNER", category: null },
      { userTypes: [], primaryUserType: null, category: null },
      { userTypes: null, primaryUserType: undefined, category: undefined },
    ]) {
      expect(normalizeProviderTypes(row).changed).toBe(false);
    }
  });

  it("normalizes legacy free-text Fundi category without touching other text", () => {
    expect(
      normalizeProviderTypes({ userTypes: ["FUNDI"], primaryUserType: null, category: "Fundi" }).category
    ).toBe("Service Provider");
    const keep = normalizeProviderTypes({
      userTypes: ["SERVICE_PROVIDER"],
      primaryUserType: "SERVICE_PROVIDER",
      category: "General Fundi",
    });
    expect(keep.category).toBe("General Fundi");
    expect(keep.changed).toBe(false);
  });

  it("is idempotent", () => {
    const once = normalizeProviderTypes({
      userTypes: ["FUNDI", "AGENT"],
      primaryUserType: "FUNDI",
      category: "FUNDI",
    });
    const twice = normalizeProviderTypes(once);
    expect(twice).toEqual({ ...once, changed: false });
  });

  it("needsProviderMerge flags only legacy rows", () => {
    expect(needsProviderMerge({ userTypes: ["FUNDI"], primaryUserType: null, category: null })).toBe(true);
    expect(
      needsProviderMerge({ userTypes: ["SERVICE_PROVIDER"], primaryUserType: "FUNDI", category: null })
    ).toBe(true);
    expect(
      needsProviderMerge({ userTypes: ["SERVICE_PROVIDER"], primaryUserType: "SERVICE_PROVIDER", category: "Fundi" })
    ).toBe(true);
    expect(
      needsProviderMerge({
        userTypes: ["SERVICE_PROVIDER"],
        primaryUserType: "SERVICE_PROVIDER",
        category: "Service Provider",
      })
    ).toBe(false);
  });
});
