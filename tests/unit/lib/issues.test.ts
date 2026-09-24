import { describe, it, expect } from "vitest"
import { userIssues, listingIssues, dismissalKey } from "@/lib/issues"

describe("userIssues", () => {
  it("flags a contact-less account with both codes", () => {
    const issues = userIssues(
      { id: "u1", email: null, phone: null, mustChangePassword: true, kycStatus: "NONE", accountStatus: "ACTIVE" },
      "/users/u1",
    )
    expect(issues.map((i) => i.code)).toEqual(["NO_EMAIL", "NO_PHONE", "PASSWORD_RESET_PENDING", "KYC_INCOMPLETE"])
  })

  it("flags an Agent wearing the default fundi bucket", () => {
    const issues = userIssues(
      { id: "u1", email: "a@b.co.ke", phone: "+254700000000", kycStatus: "VERIFIED", accountStatus: "ACTIVE", role: "AGENT", category: "General Fundi" },
      "/users/u1",
    )
    expect(issues.map((i) => i.code)).toEqual(["ROLE_TRADE_MISMATCH"])
  })

  it("flags company names containing web code", () => {
    const issues = userIssues(
      { id: "u1", email: "a@b.co.ke", phone: "+254700000000", kycStatus: "VERIFIED", accountStatus: "ACTIVE", role: "AGENT", companyName: '<div class="apl-wrap">' },
      "/users/u1",
    )
    expect(issues.map((i) => i.code)).toEqual(["COMPANY_HTML"])
  })

  it("does not flag a genuine fundi trade", () => {
    expect(
      userIssues(
        { id: "u1", email: null, phone: "+254700000000", kycStatus: "VERIFIED", accountStatus: "ACTIVE", role: "APPLICANT", category: "Plumbing" },
        "/users/u1",
      ),
    ).toEqual([])
  })

  it("does not flag phone-only or email-only accounts", () => {
    expect(
      userIssues(
        { id: "u1", email: null, phone: "+254700000000", mustChangePassword: false, kycStatus: "VERIFIED", accountStatus: "ACTIVE" },
        "/users/u1",
      ),
    ).toEqual([])
    expect(
      userIssues(
        { id: "u1", email: "a@b.co.ke", phone: null, mustChangePassword: false, kycStatus: "VERIFIED", accountStatus: "ACTIVE" },
        "/users/u1",
      ),
    ).toEqual([])
  })

  it("returns empty for a clean account", () => {
    expect(
      userIssues(
        { id: "u1", email: "a@b.co.ke", phone: "+254700000000", mustChangePassword: false, kycStatus: "VERIFIED", accountStatus: "ACTIVE" },
        "/users/u1",
      ),
    ).toEqual([])
  })

  it("flags pending accounts", () => {
    const issues = userIssues(
      { id: "u1", email: "a@b.co.ke", phone: "+254700000000", kycStatus: "VERIFIED", accountStatus: "PENDING_APPROVAL" },
      "/users/u1",
    )
    expect(issues.map((i) => i.code)).toEqual(["ACCOUNT_PENDING"])
  })
})

describe("dismissalKey", () => {
  it("is order-independent", () => {
    expect(dismissalKey("b", "a")).toEqual(["a", "b"])
    expect(dismissalKey("a", "b")).toEqual(["a", "b"])
  })
})

describe("listingIssues", () => {
  it("flags a migrated listing with legacy photos and no pin", () => {
    const issues = listingIssues(
      {
        id: "p1",
        address: "Kasarani, Nairobi",
        city: "Nairobi",
        images: ["https://allpropertylink.com/uploads/x.jpg"],
        coverImage: null,
        latitude: null,
        longitude: null,
      },
      "/properties/p1",
    )
    expect(issues.map((i) => i.code)).toEqual(["NO_COVER", "LEGACY_PHOTOS", "NO_PIN"])
  })

  it("flags location- and photo-less rows", () => {
    const issues = listingIssues(
      { id: "p1", address: "", city: "", images: [], coverImage: null, latitude: null, longitude: null },
      "/properties/p1",
    )
    expect(issues.map((i) => i.code)).toEqual(["NO_LOCATION", "NO_PHOTOS", "NO_PIN"])
  })

  it("returns empty for a complete listing", () => {
    expect(
      listingIssues(
        {
          id: "p1",
          address: "Kasarani, Nairobi",
          city: "Nairobi",
          images: ["/uploads/a.jpg"],
          coverImage: "/uploads/a.jpg",
          latitude: -1.22,
          longitude: 36.89,
        },
        "/properties/p1",
      ),
    ).toEqual([])
  })
})
