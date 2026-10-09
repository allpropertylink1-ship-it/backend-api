import { DISPOSABLE_DOMAINS } from "./disposable-domains"

/**
 * Option A email guard — hard block disposable inboxes at signup.
 *
 * Policy (approved):
 * - Block: upstream disposable list + explicit privacy relays
 *   (Apple Private Relay, Firefox Relay, DuckDuckGo, Mozmail).
 * - Never block: big ISPs, universities, Kenyan corporate/institutions.
 *   Allowlist always wins over blocklist.
 * - Suffix match: x.temp-mail.org is blocked when temp-mail.org is listed.
 * - Backend is authoritative. Frontend ships a small quick-list only.
 */

const ALLOW_EXACT = new Set<string>([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
  "tutanota.com",
])

const ALLOW_SUFFIX = [".ac.ke", ".co.ke", ".or.ke", ".go.ke", ".edu", ".ac.uk", ".edu.ke"]

const RELAY_BLOCK = new Set<string>([
  "privaterelay.appleid.com",
  "relay.firefox.com",
  "mozmail.com",
  "duck.com",
  "simplelogin.co",
])

/** Well-known throwaways missing from upstream — verified 2026-10-09. */
const EXTRA_BLOCK = new Set<string>([
  "tempmail.com",
  "temp-mail.io",
  "temp-mail.net",
  "tmpmail.com",
  "tmpmail.net",
  "tmpmail.org",
])

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function extractDomain(email: unknown): string | null {
  if (typeof email !== "string") return null
  const trimmed = email.trim()
  const at = trimmed.lastIndexOf("@")
  if (at <= 0 || at === trimmed.length - 1) return null
  let domain = trimmed.slice(at + 1).trim().toLowerCase()
  domain = domain.replace(/\.+$/, "")
  try {
    domain = domain.normalize("NFKC")
  } catch {
    // ignore — default domain stands
  }
  if (!domain || domain.includes(" ") || !domain.includes(".")) return null
  return domain
}

export function normalizeEmail(email: unknown): string | null {
  if (typeof email !== "string") return null
  const trimmed = email.trim()
  if (!EMAIL_RE.test(trimmed)) return null
  const at = trimmed.lastIndexOf("@")
  const local = trimmed.slice(0, at).trim()
  const domain = extractDomain(trimmed)
  if (!local || !domain) return null
  return `${local}@${domain}`
}

function isAllowedDomain(domain: string): boolean {
  if (ALLOW_EXACT.has(domain)) return true
  return ALLOW_SUFFIX.some((s) => domain === s.slice(1) || domain.endsWith(s))
}

function parentDomains(domain: string): string[] {
  const parts = domain.split(".")
  const out: string[] = []
  for (let i = 0; i <= parts.length - 2; i++) out.push(parts.slice(i).join("."))
  return out
}

export function isDisposableDomain(domain: string): boolean {
  const d = domain.toLowerCase().replace(/\.+$/, "")
  if (isAllowedDomain(d)) return false
  if (RELAY_BLOCK.has(d)) return true
  for (const parent of parentDomains(d)) {
    if (RELAY_BLOCK.has(parent)) return true
    if (EXTRA_BLOCK.has(parent)) return true
    if (DISPOSABLE_DOMAINS.has(parent)) return true
  }
  return false
}

export type EmailCheck = { ok: true; normalized: string } | { ok: false; code: "INVALID_EMAIL" | "DISPOSABLE_EMAIL" }

export function validateSignupEmail(email: unknown): EmailCheck {
  const normalized = normalizeEmail(email)
  if (!normalized) return { ok: false, code: "INVALID_EMAIL" }
  const domain = extractDomain(normalized)!
  if (isDisposableDomain(domain)) return { ok: false, code: "DISPOSABLE_EMAIL" }
  return { ok: true, normalized }
}

/** Small frontend quick-list (popular throwaways + relays). Backend enforces full 9k. */
export const FRONTEND_QUICK_LIST = [
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "10minutemail.com",
  "10minutemail.net",
  "mailinator.com",
  "guerrillamail.com",
  "yopmail.com",
  "trashmail.com",
  "throwawaymail.com",
  "fakemail.net",
  "sharklasers.com",
  "privaterelay.appleid.com",
  "relay.firefox.com",
  "mozmail.com",
  "duck.com",
]
