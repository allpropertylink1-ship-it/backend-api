import { cacheDel } from "./cache"

const INVALIDATIONS: Record<string, string[]> = {
  properties: ["cache:response:properties:*"],
  services: ["cache:response:services:*"],
  reviews: ["cache:response:reviews:*"],
  health: ["cache:response:health:*"],
}

export async function invalidateCache(...resources: string[]) {
  const patterns = resources.flatMap(r => INVALIDATIONS[r] || [])
  await Promise.all(patterns.map(p => cacheDel(p)))
}
