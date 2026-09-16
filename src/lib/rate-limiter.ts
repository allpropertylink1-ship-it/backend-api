import { getRedis } from "./redis"

interface RateLimitConfig {
  max: number
  windowMs: number
  key: string
}

const memoryStore = new Map<string, { count: number; resetAt: number }>()
// Periodic GC for in-memory fallback (no Redis on shared hosting) — sweep expired entries every 5 min
let gcTimer: ReturnType<typeof setInterval> | null = null
function ensureGc() {
  if (gcTimer || typeof setInterval === "undefined") return
  gcTimer = setInterval(() => {
    const now = Date.now()
    for (const [k, v] of memoryStore.entries()) {
      if (now > v.resetAt) memoryStore.delete(k)
      // Hard cap 500 entries (matches cache.ts policy) — delete oldest if over
      if (memoryStore.size > 500) break
    }
    if (memoryStore.size > 500) {
      const oldest = memoryStore.keys().next().value
      if (oldest) memoryStore.delete(oldest as string)
    }
  }, 5 * 60 * 1000)
  // Don't block process exit
  const t = gcTimer as unknown as { unref?: () => void }
  if (t.unref) t.unref()
}
ensureGc()

export async function rateLimit(
  identifier: string,
  config: RateLimitConfig
): Promise<{ allowed: boolean; remaining: number }> {
  const redis = getRedis()
  if (!redis) {
    const memKey = `${config.key}:${identifier}`
    const now = Date.now()
    const existing = memoryStore.get(memKey)
    if (!existing || now > existing.resetAt) {
      memoryStore.set(memKey, { count: 1, resetAt: now + config.windowMs })
      return { allowed: true, remaining: config.max - 1 }
    }
    existing.count++
    if (existing.count > config.max) {
      return { allowed: false, remaining: 0 }
    }
    return { allowed: true, remaining: Math.max(0, config.max - existing.count) }
  }

  try {
    const key = `ratelimit:${config.key}:${identifier}`
    const now = Date.now()
    const windowStart = now - config.windowMs

    const multi = redis.multi()
    multi.zremrangebyscore(key, 0, windowStart)
    multi.zcard(key)
    multi.zadd(key, now, `${now}-${Math.random()}`)
    multi.expire(key, Math.ceil(config.windowMs / 1000) + 1)

    const results = await multi.exec()
    const count = (results?.[1]?.[1] as number) ?? 0
    const allowed = count <= config.max

    return {
      allowed,
      remaining: Math.max(0, config.max - count),
    }
  } catch {
    const memKey = `${config.key}:${identifier}`
    const now = Date.now()
    const existing = memoryStore.get(memKey)
    if (!existing || now > existing.resetAt) {
      memoryStore.set(memKey, { count: 1, resetAt: now + config.windowMs })
      return { allowed: true, remaining: config.max - 1 }
    }
    existing.count++
    if (existing.count > config.max) {
      return { allowed: false, remaining: 0 }
    }
    return { allowed: true, remaining: Math.max(0, config.max - existing.count) }
  }
}
