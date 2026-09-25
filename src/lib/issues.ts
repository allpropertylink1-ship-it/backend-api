/**
 * Phase 2 (2026-09): account + listing issue flags for the rep issues queue
 * (GET /api/referral-partner/issues) and the user dashboard banner
 * (GET /api/user/issues). Pure functions — no DB access, easy to unit test.
 */

export type UserIssueCode =
  | "NO_EMAIL"
  | "NO_PHONE"
  | "PASSWORD_RESET_PENDING"
  | "KYC_INCOMPLETE"
  | "ACCOUNT_PENDING"
  | "ROLE_TRADE_MISMATCH"
  | "COMPANY_HTML"

export type ListingIssueCode =
  | "NO_LOCATION"
  | "NO_COVER"
  | "NO_PHOTOS"
  | "LEGACY_PHOTOS"
  | "NO_PIN"
  | "TRADE_MISMATCH"

export interface Issue {
  code: UserIssueCode | ListingIssueCode
  label: string
  fixHref: string
}

interface IssueUser {
  id: string
  email: string | null
  phone: string | null
  mustChangePassword?: boolean | null
  kycStatus?: string | null
  accountStatus?: string | null
  role?: string | null
  companyName?: string | null
  category?: string | null
}

interface IssueListing {
  id: string
  address?: string | null
  city?: string | null
  images?: unknown
  coverImage?: string | null
  latitude?: unknown
  longitude?: unknown
  // Service-only context for the TRADE_MISMATCH check. Callers that do not
  // provide these (e.g. property scans) simply never trigger the rule.
  companyName?: string | null
  categoryType?: string | null
  categoryName?: string | null
}

const asImages = (images: unknown): string[] => {
  if (Array.isArray(images)) return images.filter((i): i is string => typeof i === "string")
  if (typeof images === "string") {
    try {
      const parsed: unknown = JSON.parse(images)
      return Array.isArray(parsed) ? parsed.filter((i): i is string => typeof i === "string") : []
    } catch {
      return []
    }
  }
  return []
}

export function userIssues(u: IssueUser, profileHref: string): Issue[] {
  const issues: Issue[] = []
  // Product rule: email OR phone is sufficient — only flag contacts when
  // NEITHER exists. A phone-only (or email-only) account is fully working.
  if (!u.email && !u.phone) {
    issues.push({ code: "NO_EMAIL", label: "No email address — add one to enable email login and resets", fixHref: profileHref })
    issues.push({ code: "NO_PHONE", label: "No phone number — add one to enable SMS login codes", fixHref: profileHref })
  }
  if (u.mustChangePassword) {
    issues.push({ code: "PASSWORD_RESET_PENDING", label: "Password reset required before full access", fixHref: "/auth?mode=reset" })
  }
  if (u.kycStatus === "NONE" || u.kycStatus === "PENDING") {
    issues.push({ code: "KYC_INCOMPLETE", label: "ID verification not completed — required before posting", fixHref: "/dashboard/kyc" })
  }
  if (u.accountStatus === "PENDING_APPROVAL") {
    issues.push({ code: "ACCOUNT_PENDING", label: "Account awaiting approval", fixHref: profileHref })
  }
  // Phase 5b: the old sync stamped listing trades onto people (by phone,
  // email, or bare name). An AGENT wearing the default fundi bucket — or a
  // company name containing web code — needs human eyes, everywhere.
  if (u.role === "AGENT" && (u.category || "") === "General Fundi") {
    issues.push({ code: "ROLE_TRADE_MISMATCH", label: `Shows as Agent but carries fundi trade "${u.category}" — verify or clear it`, fixHref: profileHref })
  }
  if ((u.companyName || "").includes("<")) {
    issues.push({ code: "COMPANY_HTML", label: "Company name contains web code — clear or correct it", fixHref: profileHref })
  }
  return issues
}

export function listingIssues(l: IssueListing, editHref: string): Issue[] {
  const issues: Issue[] = []
  const address = (l.address || "").trim()
  const city = (l.city || "").trim()
  if (!address && !city) {
    issues.push({ code: "NO_LOCATION", label: "Missing location — buyers cannot find this on the map", fixHref: editHref })
  }
  const images = asImages(l.images)
  if (images.length === 0) {
    issues.push({ code: "NO_PHOTOS", label: "No photos — listings with photos get far more enquiries", fixHref: editHref })
  } else {
    if (!l.coverImage) {
      issues.push({ code: "NO_COVER", label: "No cover photo chosen", fixHref: editHref })
    }
    if (images.some((i) => i.includes("allpropertylink.com"))) {
      issues.push({ code: "LEGACY_PHOTOS", label: "Photos still on the old site — re-upload so they always load", fixHref: editHref })
    }
  }
  const lat = l.latitude === null || l.latitude === undefined ? null : Number(l.latitude)
  const lng = l.longitude === null || l.longitude === undefined ? null : Number(l.longitude)
  if (!lat || !lng) {
    issues.push({ code: "NO_PIN", label: "No map pin — drop one so buyers can navigate here", fixHref: editHref })
  }
  // Bulk-imported provider directory entries: a rentals/Airbnb/lodging
  // business sitting in a fundi trade bucket is almost certainly a
  // caretaker, landlord, or host swept up by the old-site sync — not a
  // fundi. Flagged for the referring rep to verify, never auto-removed.
  // Deliberately narrow (apartments/suites/rentals/Airbnb/lodging only):
  // "Homes"/"Realty"/"Property" names stay unflagged to avoid false hits
  // on legitimate property-service businesses.
  if (
    l.categoryType === "FUNDI" &&
    /\b(apartments?|suites?|residency|rentals?|airbnb|lodging|guest\s*house|hostels?|villas?)\b/i.test(l.companyName || "")
  ) {
    issues.push({
      code: "TRADE_MISMATCH",
      label: `Listed under fundi trade "${l.categoryName || "fundi"}" but the business looks like rentals/lodging — verify the trade or move it`,
      fixHref: editHref,
    })
  }
  return issues
}

/** Stable pair key for duplicate verdicts (order-independent). */
export function dismissalKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a]
}
