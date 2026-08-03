/**
 * Shared data-cleaning + SEO helpers for the fresh-transfer pipeline.
 * Reused by build-fresh-data.ts (staging) and fresh-transfer.ts (import).
 */
export const OLD_SITE = "https://allpropertylink.com"

export const canonPhone = (p: unknown): string => String(p || "").replace(/\D/g, "").slice(-9)
export const normName = (n: unknown): string => String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "")

export function stripHtml(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#0?39;/g, "'").replace(/&quot;/gi, '"')
    .replace(/&rsquo;|&lsquo;/gi, "'").replace(/&ndash;|&mdash;/gi, "-")
    .replace(/\s{2,}/g, " ").trim()
}

export function normalizeTitle(raw: string): string {
  let t = stripHtml(raw)
  t = t.replace(/\bi(?=\s+(?:bd|bed|bedroom|bedsitter)\b)/gi, "1")
  t = t.replace(/\bbd(?:room)?\b/gi, "Bedroom")
  t = t.replace(/\bbr\b/gi, "Bedroom")
  t = t.replace(/\bair bnb\b/gi, "Airbnb")
  t = t.replace(/\s{2,}/g, " ").trim()
  return t
}

/** "NG'ARUA" → "Ng'arua", "CBD" → "CBD", "karen" → "Karen" */
export function titleCasePlace(s: string): string {
  return String(s || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const isAcronym = w.length <= 4 && w === w.toUpperCase() && /^[A-Za-z]+$/.test(w)
      const hasMixed = w !== w.toUpperCase() && w !== w.toLowerCase()
      if (isAcronym || hasMixed) return w
      const lower = w.toLowerCase()
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(" ")
}

const LAND_PAT = /\b(?:land|plot|acre|acres|ha\b|hectares?|plots?)\b|(?:[0-9]{1,3}\s*[*x×]\s*[0-9]{1,3})/i
const COMMERCIAL_PAT = /\b(?:office|shop|retail|store|commercial|warehouse|restaurant)\b/i
const HOUSE_PAT = /\b(?:bedsitter|bedroom|maisonette|bungalow|villa|house|mansion|townhouse|duplex)\b/i
const APARTMENT_PAT = /\b(?:apartment|flat|studio|single room|unit)\b/i

export function inferPropertyType(title: string, current?: string): string {
  const t = String(title || "")
  if (COMMERCIAL_PAT.test(t)) return "COMMERCIAL"
  if (LAND_PAT.test(t)) return "LAND"
  if (HOUSE_PAT.test(t)) return "HOUSE"
  if (APARTMENT_PAT.test(t)) return "APARTMENT"
  return current || "HOUSE"
}

const AREA_PAT = /^\s*\d+(?:\.\d+)?\s*(?:acre|acres|sqm|sq\.?m|m2|sqft|ha|hectare|hectares)?\.?\s*$/i
export function cleanLocation(raw: string): string {
  const parts = String(raw || "").split(/[•·|]/).map((s) => s.trim()).filter(Boolean)
  const seen = new Set<string>()
  const kept: string[] = []
  for (const p of parts) {
    if (AREA_PAT.test(p)) continue
    const key = p.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(titleCasePlace(p))
  }
  return kept.join(", ")
}

export function clampDesc(desc: string, max = 155): string {
  const d = String(desc || "").trim()
  if (d.length <= max) return d
  const cut = d.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(" ")
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…"
}

export function slugify(s: string): string {
  return s.toLowerCase()
    .replace(/&/g, " and ")
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80) || "listing"
}

export function uniqueSlug(base: string, used: Set<string>): string {
  let slug = slugify(base)
  let n = 2
  while (used.has(slug)) slug = `${slugify(base)}-${n++}`
  used.add(slug)
  return slug
}

export const PERIOD_LABEL: Record<string, string> = {
  TOTAL: "", PER_MONTH: "/month", PER_NIGHT: "/night", PER_DAY: "/day", PER_WEEK: "/week", PER_YEAR: "/year",
}
export function formatPrice(price: number | null | undefined, period?: string, currency = "KES"): string {
  const n = Number(price)
  if (!n || Number.isNaN(n)) return ""
  return `${currency} ${n.toLocaleString("en-KE")}${PERIOD_LABEL[period || "TOTAL"] || ""}`
}

export const TYPE_LABEL: Record<string, string> = {
  HOUSE: "House", APARTMENT: "Apartment", LAND: "Land", COMMERCIAL: "Commercial",
}
export const PURPOSE_VERB: Record<string, string> = {
  FOR_SALE: "for Sale", FOR_RENT_LONG_TERM: "to Let", FOR_RENT_SHORT_TERM: "Short-Term Rental",
}

/** Parse a "KES 6,500/mo" or "KES 9,500/night" style price string (or HTML containing it). */
export function parsePriceText(raw: string): { price: number | null; period: string } {
  const m = String(raw || "").match(/(?:KES|KSh|Kshs?|KSH)\s*([\d,]+(?:\.\d+)?)\s*(\/?(?:month|mo|night|day|week|year|per month|per night|per day))?/i)
  if (!m) return { price: null, period: "TOTAL" }
  const price = parseFloat(m[1].replace(/,/g, ""))
  const p = (m[2] || "").toLowerCase().replace(/\//, "")
  const period = p.includes("night") ? "PER_NIGHT" : p.includes("week") ? "PER_WEEK" : p.includes("year") ? "PER_YEAR" : p.includes("day") ? "PER_DAY" : p.includes("month") || p.includes("mo") ? "PER_MONTH" : "TOTAL"
  return { price, period }
}

/** Extract phone/email from possibly-HTML-polluted agent blobs. */
export function extractAgent(raw: any): { company: string; phone: string; email: string; contactPerson: string; photo: string } {
  const str = (v: unknown): string => String(v || "")
  const companyRaw = str(raw?.company)
  const personRaw = str(raw?.contactPerson)
  const photo = str(raw?.photo)
  const phone = (String(raw?.phone || "").match(/\+?\d[\d\s()-]{8,14}\d/) || [])[0] || ""
  const email = (companyRaw + " " + personRaw + " " + str(raw?.email)).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/) || []
  const clean = (s: string) => stripHtml(s).replace(/alt="[^"]*"/g, "").replace(/\s{2,}/g, " ").trim()
  let company = clean(companyRaw)
  const person = clean(personRaw)
  if (company.length > 80) company = ""
  return { company, phone: phone.replace(/[\s-]/g, ""), email: email[0] || "", contactPerson: person.length > 60 ? "" : person, photo }
}

export function absOldUrl(url: string): string {
  if (!url) return ""
  if (/^https?:\/\//.test(url)) return url
  if (url.startsWith("//")) return `https:${url}`
  return `${OLD_SITE}${url.startsWith("/") ? "" : "/"}${url}`
}
