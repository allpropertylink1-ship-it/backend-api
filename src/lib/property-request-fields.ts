import { validateRequestText } from "./request-matcher"

/**
 * Pure validation and shaping for property request create/edit input.
 * Shared by the member routes and unit-tested directly.
 */

export const REQUEST_PROPERTY_TYPES = ["APARTMENT", "HOUSE", "LAND", "COMMERCIAL"] as const
export const REQUEST_LISTING_PURPOSES = ["FOR_SALE", "FOR_RENT_LONG_TERM", "FOR_RENT_SHORT_TERM"] as const
export const REQUEST_PRICE_PERIODS = ["TOTAL", "PER_MONTH", "PER_NIGHT", "PER_WEEK", "PER_SQM"] as const
export const REQUEST_PLOT_UNITS = ["SQFT", "SQM", "ACRE", "HECTARE"] as const

export type RequestPropertyType = (typeof REQUEST_PROPERTY_TYPES)[number]
export type RequestListingPurpose = (typeof REQUEST_LISTING_PURPOSES)[number]
export type RequestPricePeriod = (typeof REQUEST_PRICE_PERIODS)[number]

export interface RequestFieldsData {
  title: string
  description: string
  propertyType: RequestPropertyType
  listingPurpose: RequestListingPurpose
  subType: string | null
  pricePeriod: RequestPricePeriod
  minPrice: number | null
  maxPrice: number | null
  currency: string
  city: string
  region: string | null
  neighbourhood: string | null
  country: string
  bedrooms: number | null
  bathrooms: number | null
  plotSize: number | null
  plotSizeUnit: string
  features: string[]
  notifyEmail: boolean
  notifySms: boolean
  notifyWhatsApp: boolean
}

export type RequestFieldsResult =
  | { ok: true; data: RequestFieldsData }
  | { ok: false; error: string; code: string; fields?: string[] }

export interface RequestFieldsBase {
  title?: string
  description?: string
  propertyType?: string
  listingPurpose?: string
  subType?: string | null
  pricePeriod?: string
  minPrice?: number | string | null
  maxPrice?: number | string | null
  currency?: string
  city?: string
  region?: string | null
  neighbourhood?: string | null
  country?: string
  bedrooms?: number | null
  bathrooms?: number | null
  plotSize?: number | string | null
  plotSizeUnit?: string
  features?: string[]
  notifyEmail?: boolean
  notifySms?: boolean
  notifyWhatsApp?: boolean
}

function has(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined
}

function pick(body: Record<string, unknown>, base: RequestFieldsBase | undefined, key: keyof RequestFieldsBase): unknown {
  if (has(body, key)) return body[key]
  return base ? (base as Record<string, unknown>)[key as string] : undefined
}

function toTrimmedString(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  if (typeof value !== "string") return null
  return value.trim()
}

function toNumberOrNull(value: unknown): { ok: true; value: number | null } | { ok: false } {
  if (value === null || value === "" || value === undefined) return { ok: true, value: null }
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim())
  if (!Number.isFinite(n)) return { ok: false }
  return { ok: true, value: n }
}

export function formatListingPriceText(
  price: number | string | { toString(): string } | null | undefined,
  period: string | null | undefined,
  currency = "KES",
): string {
  if (price === null || price === undefined || price === "") return "Price on request"
  const n = Number(price)
  if (!Number.isFinite(n)) return "Price on request"
  const labels: Record<string, string> = {
    TOTAL: "",
    PER_MONTH: " / month",
    PER_NIGHT: " / night",
    PER_WEEK: " / week",
    PER_SQM: " / sqm",
  }
  const suffix = labels[(period || "TOTAL").toUpperCase()] ?? ""
  return `${(currency || "KES").toUpperCase()} ${n.toLocaleString("en-KE")}${suffix}`
}

export function sanitizeRequestFields(bodyInput: unknown, base?: RequestFieldsBase): RequestFieldsResult {
  const body = (typeof bodyInput === "object" && bodyInput !== null ? bodyInput : {}) as Record<string, unknown>

  // Title + description: public text, no phone/email, no banned words.
  const title = toTrimmedString(pick(body, base, "title")) ?? ""
  const titleCheck = validateRequestText(title, { minLength: 3, maxLength: 150 })
  if (!titleCheck.ok) return { ok: false, error: titleCheck.error || "Invalid title", code: titleCheck.code || "INVALID", fields: ["title"] }

  const description = toTrimmedString(pick(body, base, "description")) ?? ""
  const descCheck = validateRequestText(description, { minLength: 10, maxLength: 5000 })
  if (!descCheck.ok) return { ok: false, error: descCheck.error || "Invalid description", code: descCheck.code || "INVALID", fields: ["description"] }

  const propertyType = (toTrimmedString(pick(body, base, "propertyType")) ?? "").toUpperCase()
  if (!(REQUEST_PROPERTY_TYPES as readonly string[]).includes(propertyType)) {
    return { ok: false, error: "propertyType must be APARTMENT, HOUSE, LAND, or COMMERCIAL.", code: "INVALID_FIELD", fields: ["propertyType"] }
  }
  const listingPurpose = (toTrimmedString(pick(body, base, "listingPurpose")) ?? "").toUpperCase()
  if (!(REQUEST_LISTING_PURPOSES as readonly string[]).includes(listingPurpose)) {
    return { ok: false, error: "listingPurpose must be FOR_SALE, FOR_RENT_LONG_TERM, or FOR_RENT_SHORT_TERM.", code: "INVALID_FIELD", fields: ["listingPurpose"] }
  }
  const pricePeriod = (toTrimmedString(pick(body, base, "pricePeriod")) ?? "").toUpperCase()
  if (!(REQUEST_PRICE_PERIODS as readonly string[]).includes(pricePeriod)) {
    return { ok: false, error: "pricePeriod must be TOTAL, PER_MONTH, PER_NIGHT, PER_WEEK, or PER_SQM.", code: "INVALID_FIELD", fields: ["pricePeriod"] }
  }

  const subTypeRaw = toTrimmedString(pick(body, base, "subType"))
  if (subTypeRaw !== null && subTypeRaw.length > 60) {
    return { ok: false, error: "subType must be 60 characters or less.", code: "INVALID_FIELD", fields: ["subType"] }
  }

  const minParsed = toNumberOrNull(pick(body, base, "minPrice"))
  const maxParsed = toNumberOrNull(pick(body, base, "maxPrice"))
  if (!minParsed.ok || !maxParsed.ok) {
    return { ok: false, error: "minPrice and maxPrice must be numbers.", code: "INVALID_FIELD", fields: ["minPrice", "maxPrice"] }
  }
  const minPrice = minParsed.value
  const maxPrice = maxParsed.value
  if (minPrice !== null && minPrice < 0) return { ok: false, error: "minPrice cannot be negative.", code: "INVALID_FIELD", fields: ["minPrice"] }
  if (maxPrice !== null && maxPrice < 0) return { ok: false, error: "maxPrice cannot be negative.", code: "INVALID_FIELD", fields: ["maxPrice"] }
  if (minPrice === null && maxPrice === null) {
    return { ok: false, error: "Enter a minimum or maximum budget.", code: "INVALID_FIELD", fields: ["maxPrice"] }
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return { ok: false, error: "minPrice cannot be more than maxPrice.", code: "INVALID_FIELD", fields: ["minPrice", "maxPrice"] }
  }

  const currency = ((toTrimmedString(pick(body, base, "currency")) || "KES").toUpperCase())
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "currency must be a 3-letter code, for example KES.", code: "INVALID_FIELD", fields: ["currency"] }
  }

  const city = toTrimmedString(pick(body, base, "city")) ?? ""
  const cityCheck = validateRequestText(city, { minLength: 2, maxLength: 80 })
  if (!cityCheck.ok) return { ok: false, error: cityCheck.error || "Invalid city", code: cityCheck.code || "INVALID", fields: ["city"] }

  const regionRaw = toTrimmedString(pick(body, base, "region"))
  const region = regionRaw ? regionRaw.slice(0, 80) : null
  const hoodRaw = toTrimmedString(pick(body, base, "neighbourhood"))
  if (hoodRaw) {
    const hoodCheck = validateRequestText(hoodRaw, { minLength: 2, maxLength: 100 })
    if (!hoodCheck.ok) return { ok: false, error: hoodCheck.error || "Invalid neighbourhood", code: hoodCheck.code || "INVALID", fields: ["neighbourhood"] }
  }
  const neighbourhood = hoodRaw || null
  const country = (toTrimmedString(pick(body, base, "country")) || "Kenya").slice(0, 80)

  const bedroomsParsed = toNumberOrNull(pick(body, base, "bedrooms"))
  const bathroomsParsed = toNumberOrNull(pick(body, base, "bathrooms"))
  const bedrooms = bedroomsParsed.ok ? bedroomsParsed.value : null
  const bathrooms = bathroomsParsed.ok ? bathroomsParsed.value : null
  if (!bedroomsParsed.ok || !bathroomsParsed.ok || (bedrooms !== null && (!Number.isInteger(bedrooms) || bedrooms < 0 || bedrooms > 50)) || (bathrooms !== null && (!Number.isInteger(bathrooms) || bathrooms < 0 || bathrooms > 50))) {
    return { ok: false, error: "bedrooms and bathrooms must be whole numbers from 0 to 50.", code: "INVALID_FIELD", fields: ["bedrooms", "bathrooms"] }
  }

  const plotParsed = toNumberOrNull(pick(body, base, "plotSize"))
  if (!plotParsed.ok || (plotParsed.value !== null && plotParsed.value <= 0)) {
    return { ok: false, error: "plotSize must be a positive number.", code: "INVALID_FIELD", fields: ["plotSize"] }
  }
  const plotSize = plotParsed.value
  const plotSizeUnit = ((toTrimmedString(pick(body, base, "plotSizeUnit")) || "SQFT").toUpperCase())
  if (!(REQUEST_PLOT_UNITS as readonly string[]).includes(plotSizeUnit)) {
    return { ok: false, error: "plotSizeUnit must be SQFT, SQM, ACRE, or HECTARE.", code: "INVALID_FIELD", fields: ["plotSizeUnit"] }
  }

  const rawFeatures = pick(body, base, "features")
  let features: string[] = []
  if (rawFeatures !== undefined && rawFeatures !== null) {
    if (!Array.isArray(rawFeatures)) {
      return { ok: false, error: "features must be a list of words.", code: "INVALID_FIELD", fields: ["features"] }
    }
    features = rawFeatures
      .filter((f): f is string => typeof f === "string")
      .map((f) => f.trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 30)
  }

  const bool = (key: "notifyEmail" | "notifySms" | "notifyWhatsApp", fallback: boolean): boolean => {
    if (has(body, key)) return body[key] === true
    const baseVal = base?.[key]
    return typeof baseVal === "boolean" ? baseVal : fallback
  }

  return {
    ok: true,
    data: {
      title,
      description,
      propertyType: propertyType as RequestPropertyType,
      listingPurpose: listingPurpose as RequestListingPurpose,
      subType: subTypeRaw || null,
      pricePeriod: pricePeriod as RequestPricePeriod,
      minPrice,
      maxPrice,
      currency,
      city,
      region,
      neighbourhood,
      country,
      bedrooms,
      bathrooms,
      plotSize,
      plotSizeUnit,
      features,
      notifyEmail: bool("notifyEmail", true),
      notifySms: bool("notifySms", false),
      notifyWhatsApp: bool("notifyWhatsApp", false),
    },
  }
}
