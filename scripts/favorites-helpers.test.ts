/**
 * Saved-search matcher + alert-recipient normalization tests.
 *
 * Pure logic only (no DB): matchesCriteria() AND-semantics incl. multi-unit
 * price/bed fallbacks, plus normalizeE164() general E.164 handling for
 * SMS/WhatsApp alert recipients.
 *
 * Run with: npx tsx scripts/favorites-helpers.test.ts
 */

import assert from "node:assert/strict"
import { matchesCriteria } from "../src/lib/saved-search-matcher"
import { normalizeE164 } from "../src/lib/phone"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

const baseProperty = {
  id: "p1",
  title: "3-Bed Apartment in Lavington",
  description: "Sunny gated apartment near Valley Arcade",
  city: "Nairobi",
  region: "Nairobi",
  propertyType: "APARTMENT",
  listingPurpose: "FOR_SALE",
  price: 12500000,
  bedrooms: 3,
  slug: "3-bed-apartment-in-lavington",
}

// ---- matchesCriteria: AND semantics ----
check("empty criteria matches everything", () => {
  assert.equal(matchesCriteria({}, baseProperty), true)
})

check("query matches title (case-insensitive)", () => {
  assert.equal(matchesCriteria({ query: "lavINGTON" }, baseProperty), true)
})

check("query mismatch rejects", () => {
  assert.equal(matchesCriteria({ query: "mombasa" }, baseProperty), false)
})

check("city matches (case-insensitive)", () => {
  assert.equal(matchesCriteria({ city: "nairobi" }, baseProperty), true)
  assert.equal(matchesCriteria({ city: "Nakuru" }, baseProperty), false)
})

check("propertyType is normalized and exact", () => {
  assert.equal(matchesCriteria({ propertyType: "apartment" }, baseProperty), true)
  assert.equal(matchesCriteria({ propertyType: "HOUSE" }, baseProperty), false)
})

check("listingPurpose is normalized and exact", () => {
  assert.equal(matchesCriteria({ listingPurpose: "for_sale" }, baseProperty), true)
  assert.equal(matchesCriteria({ listingPurpose: "FOR_RENT_LONG_TERM" }, baseProperty), false)
})

check("price range inclusive", () => {
  assert.equal(matchesCriteria({ minPrice: 10_000_000, maxPrice: 15_000_000 }, baseProperty), true)
  assert.equal(matchesCriteria({ minPrice: 13_000_000 }, baseProperty), false)
  assert.equal(matchesCriteria({ maxPrice: 10_000_000 }, baseProperty), false)
})

check("bedrooms is a minimum", () => {
  assert.equal(matchesCriteria({ bedrooms: 2 }, baseProperty), true)
  assert.equal(matchesCriteria({ bedrooms: 4 }, baseProperty), false)
})

check("multiple filters combine with AND", () => {
  assert.equal(
    matchesCriteria({ city: "Nairobi", propertyType: "APARTMENT", bedrooms: 2, minPrice: 5_000_000 }, baseProperty),
    true,
  )
  assert.equal(
    matchesCriteria({ city: "Nairobi", propertyType: "APARTMENT", bedrooms: 4 }, baseProperty),
    false,
  )
})

// ---- matchesCriteria: multi-unit (headline/units) fallbacks ----
const multiUnit = {
  ...baseProperty,
  price: null, // headline null — fall back to min unit price
  bedrooms: null, // headline null — fall back to max unit beds
  units: [
    { bedrooms: 1, price: 40000 },
    { bedrooms: 2, price: 55000 },
  ],
}

check("multi-unit: effective price = min unit price", () => {
  assert.equal(matchesCriteria({ maxPrice: 50000 }, multiUnit), true) // min unit 40000
  assert.equal(matchesCriteria({ minPrice: 60000 }, multiUnit), false) // min unit 40000
})

check("multi-unit: effective beds = max unit beds", () => {
  assert.equal(matchesCriteria({ bedrooms: 2 }, multiUnit), true)
  assert.equal(matchesCriteria({ bedrooms: 3 }, multiUnit), false)
})

check("null price outside any range still matches minPrice-null criteria", () => {
  assert.equal(matchesCriteria({ propertyType: "APARTMENT" }, { ...multiUnit, units: [] }), true)
})

// ---- normalizeE164: general E.164 for SMS/WhatsApp alert recipients ----
check("Kenyan shorthand normalizes to +254 digits (no plus)", () => {
  assert.equal(normalizeE164("0712345678"), "254712345678")
  assert.equal(normalizeE164("+254712345678"), "254712345678")
})

check("non-Kenyan international number is kept (diaspora)", () => {
  assert.equal(normalizeE164("+442071234567"), "442071234567")
})

check("bare country-coded digits are accepted", () => {
  assert.equal(normalizeE164("254712345678"), "254712345678")
})

check("0-prefixed non-Kenyan / short / empty are rejected", () => {
  assert.equal(normalizeE164("0550123456"), null) // ambiguous 0-prefixed (not 1x/7x)
  assert.equal(normalizeE164("12345"), null) // too short
  assert.equal(normalizeE164(""), null)
  assert.equal(normalizeE164("nope"), null)
})

// ---- verifyWhatsAppSignature: independent re-implementation via crypto ----
import crypto from "node:crypto"
import { verifyWhatsAppSignature } from "../src/services/whatsapp"

check("WhatsApp webhook signature verifies correct hmac", () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}')
  const sig = `sha256=${crypto.createHmac("sha256", "appsecret").update(body).digest("hex")}`
  assert.equal(verifyWhatsAppSignature(body, sig, "appsecret").ok, true)
})

check("WhatsApp webhook signature rejects wrong secret/format", () => {
  const body = Buffer.from("payload")
  const sig = `sha256=${crypto.createHmac("sha256", "wrong").update(body).digest("hex")}`
  assert.equal(verifyWhatsAppSignature(body, sig, "appsecret").ok, false)
  assert.equal(verifyWhatsAppSignature(body, "garbage", "appsecret").ok, false)
  assert.equal(verifyWhatsAppSignature(body, undefined, "appsecret").ok, false)
  assert.equal(verifyWhatsAppSignature(body, sig, "").ok, false)
})

console.log(`\nAll favorites-helper scenarios passed (${passed})`)