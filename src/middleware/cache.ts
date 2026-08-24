import { Request, Response, NextFunction } from "express"
import { getRedis } from "../lib/redis"

// In-memory fallback when Redis is unavailable (shared hosting has no Redis)
const memCache = new Map<string, { value: string; expiresAt: number }>()

function memGet(key: string): string | null {
  const entry = memCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    memCache.delete(key)
    return null
  }
  return entry.value
}

function memSet(key: string, value: string, ttlSec: number): void {
  memCache.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 })
  // Simple LRU: cap at 500 entries, evict oldest
  if (memCache.size > 500) {
    const firstKey = memCache.keys().next().value
    if (firstKey) memCache.delete(firstKey)
  }
}

// Periodic cleanup of expired entries (every 5 min)
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of memCache) {
    if (now > v.expiresAt) memCache.delete(k)
  }
}, 5 * 60 * 1000).unref()

async function cacheSet(key: string, body: any, ttl = 120) {
  const serialized = JSON.stringify(body)
  try {
    const redis = getRedis()
    if (redis) {
      await redis.setex(key, ttl, serialized)
      return
    }
  } catch { /* fallback to memory */ }
  memSet(key, serialized, ttl)
}

export function cacheGetResponse(options: { ttl?: number; keyPrefix?: string } = {}) {
  const { ttl = 120 } = options
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") return next()

    const key = `cache:${req.originalUrl}`

    // Try Redis first, then memory fallback
    try {
      const redis = getRedis()
      if (redis) {
        const cached = await redis.get(key)
        if (cached) {
          res.set("X-Cache", "HIT")
          try { return res.json(JSON.parse(cached as string)) } catch { /* ignore */ }
        }
      }
    } catch { /* fall through to memory */ }

    const memCached = memGet(key)
    if (memCached) {
      console.log("[CACHE] HIT " + key)
      res.set("X-Cache", "HIT")
      try { return res.json(JSON.parse(memCached)) } catch { /* ignore */ }
    }
    console.log("[CACHE] MISS " + key)
    res.set("X-Cache", "MISS")

    const originalJson = res.json.bind(res)
    res.json = function (this: any, body: any) {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        cacheSet(key, body, ttl)
      }
      return originalJson(body)
    }

    next()
  }
}

export function clearMemCache(pattern?: string): void {
  if (!pattern) {
    memCache.clear()
    return
  }
  for (const k of memCache.keys()) {
    if (k.includes(pattern)) memCache.delete(k)
  }
}
