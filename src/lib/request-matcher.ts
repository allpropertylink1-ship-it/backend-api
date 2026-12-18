/**
 * Property Request matcher — pure rules shared by:
 *  - auto-match alerts when a new listing is created
 *  - reply validation when an owner/agent answers a request
 *  - the "does not match current request" tag after a request edit
 *
 * Rules are strict: type, purpose, price period, currency and city must match;
 * budget, bedrooms, bathrooms and plot size are bounds. If a listing has
 * units, at least one unit must pass the unit-level rules.
 */

export type RequestMatchField =
  | "type"
  | "purpose"
  | "period"
  | "price"
  | "city"
  | "neighbourhood"
  | "bedrooms"
  | "bathrooms"
  | "size"
  | "currency"

export const REQUEST_MATCH_FIELDS: RequestMatchField[] = [
  "type",
  "purpose",
  "period",
  "price",
  "city",
  "neighbourhood",
  "bedrooms",
  "bathrooms",
  "size",
  "currency",
]

type Numeric = number | string | { toString(): string } | null | undefined

function num(value: Numeric): number | null {
  if (value === null || value === undefined) return null
  const n = typeof value === "number" ? value : Number(value.toString())
  return Number.isFinite(n) ? n : null
}

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase()
}

function normUpper(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase()
}

function includesInsensitive(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase())
}

export const SIZE_TO_SQFT: Record<string, number> = {
  SQFT: 1,
  SQM: 10.7639,
  ACRE: 43560,
  HECTARE: 107639,
}

/** Convert a plot size to square feet. Unknown units are treated as SQFT. */
export function toSquareFeet(size: Numeric, unit: string | null | undefined): number | null {
  const value = num(size)
  if (value === null) return null
  const factor = SIZE_TO_SQFT[normUpper(unit)] ?? 1
  return value * factor
}

export interface RequestLike {
  propertyType: string
  listingPurpose: string
  pricePeriod: string
  minPrice?: Numeric
  maxPrice?: Numeric
  currency?: string | null
  city: string
  region?: string | null
  neighbourhood?: string | null
  bedrooms?: number | null
  bathrooms?: number | null
  plotSize?: Numeric
  plotSizeUnit?: string | null
}

export interface PropertyUnitLike {
  listingPurpose?: string | null
  pricePeriod?: string | null
  price?: Numeric
  bedrooms?: number | null
  bathrooms?: number | null
  status?: string | null
}

export interface PropertyLike {
  title: string
  description?: string | null
  address?: string | null
  city: string
  region?: string | null
  propertyType: string
  listingPurpose?: string | null
  pricePeriod?: string | null
  price?: Numeric
  currency?: string | null
  bedrooms?: number | null
  bathrooms?: number | null
  plotSize?: Numeric
  plotSizeUnit?: string | null
  units?: PropertyUnitLike[] | null
}

interface Candidate {
  listingPurpose: string | null
  pricePeriod: string | null
  price: Numeric
  bedrooms: number | null
  bathrooms: number | null
}

function candidatesFor(property: PropertyLike): Candidate[] {
  const units = (property.units ?? []).filter(
    (u) => !u.status || normUpper(u.status) === "AVAILABLE",
  )
  if (units.length === 0) {
    return [{
      listingPurpose: property.listingPurpose ?? null,
      pricePeriod: property.pricePeriod ?? null,
      price: property.price,
      bedrooms: property.bedrooms ?? null,
      bathrooms: property.bathrooms ?? null,
    }]
  }
  return units.map((u) => ({
    listingPurpose: u.listingPurpose ?? property.listingPurpose ?? null,
    pricePeriod: u.pricePeriod ?? property.pricePeriod ?? null,
    price: u.price ?? property.price,
    bedrooms: u.bedrooms ?? property.bedrooms ?? null,
    bathrooms: u.bathrooms ?? property.bathrooms ?? null,
  }))
}

function baseFailures(request: RequestLike, property: PropertyLike): RequestMatchField[] {
  const fails: RequestMatchField[] = []

  if (normUpper(property.propertyType) !== normUpper(request.propertyType)) fails.push("type")
  if (norm(property.city) !== norm(request.city)) fails.push("city")

  const hood = (request.neighbourhood ?? "").trim()
  if (hood) {
    const hay = [
      property.city,
      property.region,
      property.address,
      property.title,
      property.description,
    ].filter((v): v is string => typeof v === "string" && v.length > 0).join(" ")
    if (!includesInsensitive(hay, hood)) fails.push("neighbourhood")
  }

  const reqCurrency = normUpper(request.currency || "KES")
  const propCurrency = normUpper(property.currency || "KES")
  if (reqCurrency !== propCurrency) fails.push("currency")

  // Plot size compares only when both sides have a size. Request size is a minimum.
  const reqSize = toSquareFeet(request.plotSize, request.plotSizeUnit || "SQFT")
  const propSize = toSquareFeet(property.plotSize, property.plotSizeUnit || "SQFT")
  if (reqSize !== null && propSize !== null && propSize + 1e-6 < reqSize) fails.push("size")

  return fails
}

function candidateFailures(request: RequestLike, candidate: Candidate): RequestMatchField[] {
  const fails: RequestMatchField[] = []

  if (normUpper(candidate.listingPurpose) !== normUpper(request.listingPurpose)) fails.push("purpose")
  if (normUpper(candidate.pricePeriod || "TOTAL") !== normUpper(request.pricePeriod)) fails.push("period")

  const min = num(request.minPrice)
  const max = num(request.maxPrice)
  const price = num(candidate.price)
  if (min !== null || max !== null) {
    if (price === null) {
      fails.push("price")
    } else {
      if (min !== null && price < min) fails.push("price")
      else if (max !== null && price > max) fails.push("price")
    }
  }

  if (request.bedrooms != null && request.bedrooms > 0) {
    if (candidate.bedrooms === null || candidate.bedrooms < request.bedrooms) fails.push("bedrooms")
  }
  if (request.bathrooms != null && request.bathrooms > 0) {
    if (candidate.bathrooms === null || candidate.bathrooms < request.bathrooms) fails.push("bathrooms")
  }

  return fails
}

/**
 * Return the rules a listing fails for a request, in a fixed order.
 * Empty array = match.
 */
export function requestMatchFailures(request: RequestLike, property: PropertyLike): RequestMatchField[] {
  const base = baseFailures(request, property)
  const candidates = candidatesFor(property)
  if (candidates.length === 0) {
    return orderFields(new Set([...base, "purpose", "period", "price"]))
  }

  const results = candidates.map((c) => candidateFailures(request, c))
  const passes = results.some((f) => f.length === 0)
  if (base.length === 0 && passes) return []

  // Describe the closest unit (fewest failures) when no unit matches.
  let best = results[0]
  for (const f of results) {
    if (f.length < best.length) best = f
  }
  return orderFields(new Set([...base, ...best]))
}

function orderFields(fields: Set<RequestMatchField>): RequestMatchField[] {
  return REQUEST_MATCH_FIELDS.filter((f) => fields.has(f))
}

export function matchesRequest(request: RequestLike, property: PropertyLike): boolean {
  return requestMatchFailures(request, property).length === 0
}

// ---------------------------------------------------------------------------
// Text checks (auto-moderation). Pure and unit-testable.
// ---------------------------------------------------------------------------

export const BANNED_WORDS = [
  "fuck",
  "fucking",
  "shit",
  "bitch",
  "asshole",
  "nigger",
  "faggot",
  "whore",
  "slut",
  "scam",
  "fraudster",
]

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const PHONE_CANDIDATE_RE = /\+?\d[\d\s().-]{6,}\d/g

function looksLikePhone(text: string): boolean {
  const matches = text.match(PHONE_CANDIDATE_RE) ?? []
  return matches.some((m) => (m.match(/\d/g)?.length ?? 0) >= 9)
}

export type RequestTextErrorCode = "TOO_SHORT" | "TOO_LONG" | "CONTACT_BLOCKED" | "BANNED_WORD"

export interface RequestTextCheck {
  ok: boolean
  code?: RequestTextErrorCode
  error?: string
}

/**
 * Check member-written request/reply text.
 * - Contact details (phone, email) are blocked unless `allowContact` is true.
 *   Thread messages allow contact details; public request text does not.
 * - Banned words are always blocked.
 */
export function validateRequestText(
  text: string,
  opts: { allowContact?: boolean; minLength?: number; maxLength?: number } = {},
): RequestTextCheck {
  const value = String(text ?? "").trim()
  const minLength = opts.minLength ?? 1
  const maxLength = opts.maxLength ?? 5000

  if (value.length < minLength) {
    return { ok: false, code: "TOO_SHORT", error: "Please write a little more." }
  }
  if (value.length > maxLength) {
    return { ok: false, code: "TOO_LONG", error: `Please use ${maxLength} characters or less.` }
  }

  if (!opts.allowContact) {
    if (EMAIL_RE.test(value) || looksLikePhone(value)) {
      return {
        ok: false,
        code: "CONTACT_BLOCKED",
        error: "Do not include phone numbers or email addresses. Use the app to talk.",
      }
    }
  }

  const lower = value.toLowerCase()
  for (const word of BANNED_WORDS) {
    const re = new RegExp(`(^|[^a-z])${word}([^a-z]|$)`, "i")
    if (re.test(lower)) {
      return {
        ok: false,
        code: "BANNED_WORD",
        error: "This text contains a word that is not allowed.",
      }
    }
  }

  return { ok: true }
}
