import { cacheDel } from "./cache"
import { clearMemCache } from "../middleware/cache"

// Redis SCAN patterns, keyed as middleware/cache.ts stores them:
// `cache:${req.originalUrl}`.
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
  blog: ["cache:/api/blog*"],
  "blog:*": ["cache:/api/admin/blog*"],
  propertyRequests: ["cache:/api/property-requests*"],
}

// Shared hosting runs with REDIS_URL unset, so the response cache actually
// lives in the middleware module's own in-memory Map (middleware/cache.ts
// `memCache`) — NOT the separate Map inside lib/cache.ts that `cacheDel`
// clears. Without this second eviction pass, every mutation below was a
// silent no-op in production and cached GETs only aged out by TTL. Values are
// plain URL substrings because `clearMemCache` matches with `includes`, and
// "/api/properties" does NOT match "cache:/api/admin/properties" (the segment
// order differs), so both spellings must be listed explicitly.
const MEM_CACHE_KEYS: Record<string, string[]> = {
  properties: ["/api/properties", "/api/admin/properties"],
  "properties:*": ["/api/admin/properties"],
  services: ["/api/services", "/api/admin/services"],
  "services:*": ["/api/admin/services"],
  reviews: ["/api/reviews"],
  health: ["/api/health"],
  "kyc:*": ["/api/admin/kyc"],
  "claims:*": ["/api/admin/claims", "/api/agent/claims", "/api/claims"],
  blog: ["/api/blog", "/api/admin/blog"],
  "blog:*": ["/api/admin/blog"],
  propertyRequests: ["/api/property-requests"],
}

export async function invalidateCache(...resources: string[]) {
  const patterns = resources.flatMap(r => INVALIDATIONS[r] || [])
  await Promise.all(patterns.map(p => cacheDel(p)))
  for (const resource of resources) {
    for (const needle of MEM_CACHE_KEYS[resource] || []) {
      clearMemCache(needle)
    }
  }
}
