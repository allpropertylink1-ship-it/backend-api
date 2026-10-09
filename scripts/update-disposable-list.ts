/**
 * Refresh backend/src/lib/disposable-domains.ts from upstream.
 * Run: npx tsx scripts/update-disposable-list.ts
 * Upstream: disposable-email-domains/disposable-email-domains (MIT).
 */
const UPSTREAM =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf"

async function main() {
  const res = await fetch(UPSTREAM)
  if (!res.ok) throw new Error(`Upstream fetch failed: ${res.status}`)
  const text = await res.text()
  const domains = [...new Set(text.split("\n").map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith("#")))].sort()
  const fs = await import("node:fs")
  const path = await import("node:path")
  const out = [
    "/**",
    " * Vendored disposable-email domain blocklist.",
    " * Source: disposable-email-domains/disposable-email-domains (MIT).",
    ` * Count: ${domains.length} domains. Updated ${new Date().toISOString().slice(0, 10)}.`,
    " * DO NOT hand-edit - regenerate via backend/scripts/update-disposable-list.ts",
    " */",
    "",
    "export const DISPOSABLE_DOMAINS = new Set<string>([",
    ...domains.map((d) => `  "${d}",`),
    "]);",
    "",
  ].join("\n")
  const target = path.join(__dirname, "..", "src", "lib", "disposable-domains.ts")
  fs.writeFileSync(target, out, "utf8")
  console.log(`Updated ${domains.length} domains -> ${target}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
