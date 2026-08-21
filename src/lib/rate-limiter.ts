import { getRedis } from "./redis"

interface RateLimitConfig {
  max: number
  windowMs: number
  key: string
}

const memoryStore = new Map<string, { count: number; resetAt: number }>()

export async function rateLimit(
  clientIp: string,
  config: RateLimitConfig
): Promise<{ allowed: boolean; remaining: number }> {
  const redis = getRedis()
  if (!redis) {
    // In-memory fallback when Redis is unavailable
    const memKey = `${config.key}:${clientIp}`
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
    const key = `ratelimit:${config.key}:${clientIp}`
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
    // In-memory fallback on Redis error
    const memKey = `${config.key}:${clientIp}`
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
