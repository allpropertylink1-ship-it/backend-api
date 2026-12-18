/**
 * Shared HTML escaping helpers for email builders and any HTML output that
 * includes member-written text. Never put user text into HTML unescaped.
 */

export function escapeHtml(input: string): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Email subjects must be one line. Strip CR/LF so headers cannot be injected. */
export function safeSubject(input: string): string {
  return String(input ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim()
}
