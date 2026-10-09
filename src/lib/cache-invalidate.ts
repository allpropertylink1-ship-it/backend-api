import { cacheDel } from "./cache"

// Keys must match middleware/cache.ts: `cache:${req.originalUrl}`.
// Public GET caches: /api/properties, /api/services, /api/reviews,
// /api/health. Admin/agent prefixes are kept for symmetry even though no
// GET-cache middleware currently sits on those mounts — callers pass both
// keys (e.g. invalidateCache("properties", "properties:*")).
const INVALIDATIONS: Record<string, string[]> = {
  properties: ["cache:/api/properties*"],
  "properties:*": ["cache:/api/admin/properties*"],
  services: ["cache:/api/services*"],
  "services:*": ["cache:/api/admin/services*"],
  reviews: ["cache:/api/reviews*"],
  health: ["cache:/api/health*"],
  "kyc:*": ["cache:/api/admin/kyc*"],
  "claims:*": ["cache:/api/admin/claims*", "cache:/api/agent/claims*", "cache:/api/claims*"],
}

export async function invalidateCache(...resources: string[]) {
  const patterns = resources.flatMap(r => INVALIDATIONS[r] || [])
  await Promise.all(patterns.map(p => cacheDel(p)))
}
