import { getRedis } from "./redis"

interface RateLimitConfig {
  max: number
  windowMs: number
  key: string
}

export async function rateLimit(
  clientIp: string,
  config: RateLimitConfig
): Promise<{ allowed: boolean; remaining: number }> {
  try {
    const redis = getRedis()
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
    return { allowed: true, remaining: 1 }
  }
}
