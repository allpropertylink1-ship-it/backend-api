/**
 * Kenyan phone-number normalization.
 *
 * Single source of truth for every auth flow (register, login, phone-login,
 * send-otp, verify-otp, update-registration). All phone identifiers are stored
 * and looked up in E.164 form: `+254XXXXXXXXX`.
 *
 * Accepted inputs:
 * - 9-digit mobile core:      712345678 / 112345678  (7xx Safaricom, 1xx Airtel)
 * - 0-prefixed:               0712345678 / 0112345678
 * - Country-coded:            +254712345678 / 254112345678
 *
 * Anything else (landlines, foreign numbers, short codes) returns null and
 * must be rejected with a 400 by the caller.
 */

const KENYAN_MOBILE_CORE = /^[17]\d{8}$/

/**
 * Normalize any accepted Kenyan phone shape to `+254XXXXXXXXX`.
 * Returns null when the input is not a valid Kenyan mobile number.
 */
export function normalizeKenyanPhone(input: unknown): string | null {
  if (typeof input !== "string") return null
  const digits = input.replace(/\D/g, "")
  if (digits.length === 0) return null

  let core: string | null = null
  if (KENYAN_MOBILE_CORE.test(digits)) {
    core = digits
  } else if (digits.length === 10 && digits.startsWith("0")) {
    const rest = digits.slice(1)
    if (KENYAN_MOBILE_CORE.test(rest)) core = rest
  } else if (digits.length === 12 && digits.startsWith("254")) {
    const rest = digits.slice(3)
    if (KENYAN_MOBILE_CORE.test(rest)) core = rest
  }

  if (!core) return null
  return `+254${core}`
}

/**
 * All stored shapes a normalized number may appear as in the DB.
 * Pre-fix rows were stored raw ("712345678") or 0-prefixed ("0712345678");
 * lookups must accept every shape so existing phone users are not stranded.
 */
export function phoneLookupVariants(normalized: string): string[] {
  const digits = normalized.replace(/\D/g, "")
  const core = digits.startsWith("254") ? digits.slice(3) : digits
  return [normalized, core, `0${core}`]
}

export function isValidKenyanPhone(input: unknown): boolean {
  return normalizeKenyanPhone(input) !== null
}

/**
 * Generalize any stored/entered phone to E.164 for outbound ALERT channels
 * (SMS/WhatsApp delivery), not auth. Unlike normalizeKenyanPhone this accepts
 * any international number so diaspora buyers can receive alerts:
 *  - Kenyan shapes (9/10/12-digit, +254, 07xx) → +254XXXXXXXXX
 *  - Other prefixes: "+442071234567" → +442071234567 (kept as-is, validated)
 *  - Bare digits without '+' that are not a recognizable Kenyan shape and do
 *    not start with 0 → treated as country-coded international (+<digits>).
 *  - 0-prefixed non-Kenyan, landline 0-prefixed, or too short → null (reject).
 * Returns digits-only E.164 without the leading '+'.
 */
export function normalizeE164(input: unknown): string | null {
  if (typeof input !== "string") return null
  const trimmed = input.trim()
  if (!trimmed) return null
  const digits = trimmed.replace(/\D/g, "")
  if (digits.length < 8 || digits.length > 15) return null

  const kenyan = normalizeKenyanPhone(trimmed)
  if (kenyan) return kenyan.slice(1)

  if (trimmed.startsWith("+")) return digits
  if (trimmed.startsWith("0")) return null
  return digits
}
