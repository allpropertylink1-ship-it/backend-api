import { cacheDel } from "./cache"

const INVALIDATIONS: Record<string, string[]> = {
  properties: ["cache:response:properties:*"],
  "properties:*": ["cache:/api/admin/properties*"],
  services: ["cache:response:services:*"],
  "services:*": ["cache:/api/admin/services*"],
  reviews: ["cache:response:reviews:*"],
  health: ["cache:response:health:*"],
  "kyc:*": ["cache:/api/admin/kyc*"],
  "claims:*": ["cache:/api/admin/claims*", "cache:/api/agent/claims*"],
}

export async function invalidateCache(...resources: string[]) {
  const patterns = resources.flatMap(r => INVALIDATIONS[r] || [])
  await Promise.all(patterns.map(p => cacheDel(p)))
}
