/**
 * Phase 3 (2026-09): listing SEO suggestions + service-category classification.
 * Pure functions (no DB) shared by the suggest endpoint, the title-restore /
 * category-remap seed blocks, and unit tests.
 *
 * RULE (locked with the owner): `title` is always the human truth. SEO text
 * is a suggestion until accepted — nothing auto-overwrites, ever again.
 */

export const TYPE_LABEL: Record<string, string> = {
  HOUSE: "House",
  APARTMENT: "Apartment",
  LAND: "Land",
  COMMERCIAL: "Commercial",
}

export const PURPOSE_VERB: Record<string, string> = {
  FOR_SALE: "for Sale",
  FOR_RENT_LONG_TERM: "to Let",
  FOR_RENT_SHORT_TERM: "Short-Term Rental",
}

export const PERIOD_LABEL: Record<string, string> = {
  TOTAL: "",
  PER_MONTH: "/month",
  PER_NIGHT: "/night",
  PER_DAY: "/day",
  PER_WEEK: "/week",
  PER_YEAR: "/year",
}

export function stripHtml(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s{2,}/g, " ")
    .trim()
}

export function formatPriceKe(price: number | null | undefined, period?: string): string {
  const n = Number(price)
  if (!n || Number.isNaN(n)) return ""
  return `KES ${n.toLocaleString("en-KE")}${PERIOD_LABEL[period || "TOTAL"] || ""}`
}

export function clampDesc(desc: string, max = 155): string {
  const d = String(desc || "").trim()
  if (d.length <= max) return d
  const cut = d.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

export interface SuggestInput {
  title?: string
  propertyType?: string
  listingPurpose?: string
  city?: string
  area?: string
  price?: number | null
  pricePeriod?: string
  description?: string
  hasMultipleUnits?: boolean
  unitMixDescription?: string
}

export interface SuggestOutput {
  seoTitle: string
  seoDescription: string
}

export function suggestSeo(input: SuggestInput): SuggestOutput {
  const typeLabel = TYPE_LABEL[String(input.propertyType || "")] || "Property"
  const verb = PURPOSE_VERB[String(input.listingPurpose || "")] || ""
  const city = stripHtml(String(input.city || "")).split(/[•·|]/)[0]?.trim() || ""
  const area = stripHtml(String(input.area || "")).trim()
  const priceText = formatPriceKe(input.price ?? null, input.pricePeriod)
  const place = area && city ? `in ${area}, ${city}` : city ? `in ${city}` : ""
  const mixBit = input.hasMultipleUnits ? " with multiple unit options" : ""
  const seoTitle = [typeLabel, verb, place, priceText ? `— ${priceText}` : ""].filter(Boolean).join(" ") + mixBit
  const rawDesc = stripHtml(String(input.description || "")).replace(/[\r\n]+/g, " ").trim()
  const mixDesc = stripHtml(String(input.unitMixDescription || "")).trim()
  const fallbackBase = rawDesc || `${seoTitle}. Contact the lister for details, price, and availability.`
  const seoDescription = clampDesc(
    input.hasMultipleUnits && mixDesc ? `${fallbackBase} Units: ${mixDesc}` : fallbackBase,
  )
  return { seoTitle, seoDescription }
}

// ---------------------------------------------------------------------------
// Service categories: the migration collapsed the old catalogue
// ("Clothing & Footwear", "Beautification & Landscaping", ...) into 11
// buckets. classifyCategory recovers the TRUE label from free text so the
// seed remap can restore it as a real category. Returns null only when the
// text is empty or mojibake.
// ---------------------------------------------------------------------------

export interface ClassifiedCategory {
  name: string
  slug: string
  fundi: boolean
}

export function slugifyCat(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80)
}

const FUNDI_HINTS = [
  "plumb", "electr", "carpent", "furniture", "wood", "cabinet",
  "paint", "decorat", "wallpaper", "mason", "tile", "brick",
  "repair", "fundi", "tailor", "barber", "salon", "mechanic",
]

export function classifyCategory(raw: string): ClassifiedCategory | null {
  const name = stripHtml(raw).replace(/\s{2,}/g, " ").trim()
  if (!name || name === "—" || name === "�") return null
  const slug = slugifyCat(name) || "general"
  const lower = name.toLowerCase()
  return { name, slug, fundi: FUNDI_HINTS.some((h) => lower.includes(h)) }
}

/** Extract the original category label from a migrated SEO service title
 *  (`Company — Label in City`). Returns null when the pattern is absent. */
export function categoryLabelFromSeoTitle(seoTitle: string): string | null {
  const m = String(seoTitle || "").match(/—\s*(.+?)\s+in\s+/i)
  const label = (m?.[1] || "").trim()
  return label || null
}
