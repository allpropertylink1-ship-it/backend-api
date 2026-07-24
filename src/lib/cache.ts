import { getRedis } from "./redis"

const NO_CACHE = process.env.NODE_ENV === "development"

export interface CacheOptions {
  ttl?: number
  key?: string
}

const defaultTTL = 60

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (NO_CACHE) return null
  try {
    const redis = getRedis()
    const data = await redis.get(key)
    return data ? JSON.parse(data) : null
  } catch {
    return null
  }
}

export async function cacheSet(key: string, data: unknown, ttl = defaultTTL): Promise<void> {
  if (NO_CACHE) return
  try {
    const redis = getRedis()
    await redis.setex(key, ttl, JSON.stringify(data))
  } catch {
    // silent fail
  }
}

export async function cacheDel(pattern: string): Promise<void> {
  if (NO_CACHE) return
  try {
    const redis = getRedis()
    let cursor = "0"
    do {
      const [nextCursor, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100)
      if (keys.length > 0) await redis.del(...keys)
      cursor = nextCursor
    } while (cursor !== "0")
  } catch {
    // silent fail
  }
}

export function cacheKey(prefix: string, ...parts: (string | number | undefined)[]): string {
  return `cache:${prefix}:${parts.filter(p => p !== undefined).join(":")}`
}
