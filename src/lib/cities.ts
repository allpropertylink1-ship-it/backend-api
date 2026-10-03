/**
 * City-chip cleaning for GET /api/properties/cities.
 *
 * The `city` column is free-typed (plus scrape imports), so a raw
 * groupBy returns ~120 "cities" including case duplicates
 * ("Nairobi" vs "NAIROBI"), plot sizes ("Mombasa 2.70 acre"),
 * bedroom strings ("2 Bedrooms") and street addresses
 * ("Kenyatta road off Thika super highway").
 *
 * cleanCityCounts() normalizes (trim/collapse/title-case), drops junk,
 * merges case-insensitive duplicates (summing counts) and sorts desc.
 * The frontend mirrors this in allpropertylink/lib/cities-client.ts as
 * defense-in-depth — keep the two in sync.
 */

export interface CityCount {
  city: string
  count: number
}

// Whole-word junk: sub-localities, street furniture, plot/bedroom leakage.
// Word boundaries so real towns never match ("Sagana" has no \barea\b, etc).
const JUNK_WORD =
  /\b(bedroom|bedrooms|bedsit|bedsitter|studio|acre|acres|plot|plots|road|roads|street|avenue|drive|estate|estates|court|ward|village|villages|area|areas|highway|along|shrine|corner|market|markets|stage|stop|floor|house|houses)\b/i

function displayCity(cleaned: string): string {
  return cleaned
    .split(" ")
    .map((w) =>
      w
        .split("-")
        .map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p))
        .join("-"),
    )
    .join(" ")
}

export function cleanCityCounts(rows: CityCount[], limit = 60): CityCount[] {
  // groupBy already orders by count desc, so the first row seen per key is
  // the largest contributor — its casing wins the display name.
  const merged = new Map<string, CityCount>()
  for (const row of rows) {
    const raw =
      typeof row?.city === "string" ? row.city.trim().replace(/\s+/g, " ") : ""
    const count =
      typeof row?.count === "number" && row.count > 0 ? Math.floor(row.count) : 0
    if (!raw || raw.length < 2 || raw.length > 26 || count <= 0) continue
    if (/[0-9]/.test(raw)) continue // plot sizes, "Solio Village 4", ...
    if (raw.includes(",")) continue // "Kambirwa, Muranga" — sub-locality
    if (JUNK_WORD.test(raw)) continue
    // "Kiambu County" / "Kiambu county" fold into "Kiambu".
    const key = raw.toLowerCase().replace(/\s+county$/, "")
    if (key.length < 2) continue
    const prev = merged.get(key)
    if (prev) {
      prev.count += count
    } else {
      merged.set(key, {
        city: displayCity(raw.replace(/\s+county$/i, "")),
        count,
      })
    }
  }
  return Array.from(merged.values()).sort((a, b) => b.count - a.count).slice(0, limit)
}
