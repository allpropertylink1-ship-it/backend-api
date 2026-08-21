import { getRedis } from "./redis"

const NO_CACHE = process.env.NODE_ENV === "development"

export interface CacheOptions {
  ttl?: number
  key?: string
}

const defaultTTL = 60

// In-memory fallback for when Redis is not available
const memCacheLib = new Map<string, { value: string; expiresAt: number }>()
function memGetLib(key: string): string | null {
  const e = memCacheLib.get(key)
  if (!e) return null
  if (Date.now() > e.expiresAt) { memCacheLib.delete(key); return null }
  return e.value
}
function memSetLib(key: string, value: string, ttl: number): void {
  memCacheLib.set(key, { value, expiresAt: Date.now() + ttl * 1000 })
  if (memCacheLib.size > 500) {
    const first = memCacheLib.keys().next().value
    if (first) memCacheLib.delete(first)
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (NO_CACHE) return null
  try {
    const redis = getRedis()
    if (!redis) {
      const mem = memGetLib(key)
      return mem ? JSON.parse(mem) : null
    }
    const data = await redis.get(key)
    return data ? JSON.parse(data as string) : null
  } catch {
    return null
  }
}

export async function cacheSet(key: string, data: unknown, ttl = defaultTTL): Promise<void> {
  if (NO_CACHE) return
  const serialized = JSON.stringify(data)
  try {
    const redis = getRedis()
    if (!redis) { memSetLib(key, serialized, ttl); return }
    await redis.setex(key, ttl, serialized)
  } catch {
    // silent fail - try memory
    try { memSetLib(key, serialized, ttl) } catch {}
  }
}

export async function cacheDel(pattern: string): Promise<void> {
  if (NO_CACHE) return
  try {
    const redis = getRedis()
    if (!redis) {
      // Memory fallback: delete keys containing pattern (without wildcards)
      const clean = pattern.replace(/\*/g, "")
      for (const k of memCacheLib.keys()) if (k.includes(clean)) memCacheLib.delete(k)
      return
    }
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
