import Redis from "ioredis"
import { config } from "../config"

let redis: Redis | null = null
let redisAttempted = false

export function getRedis(): Redis | null {
  if (!redis && !redisAttempted) {
    redisAttempted = true
    if (!process.env.REDIS_URL || !config.redis.url) {
      console.log("[Redis] REDIS_URL not set — using in-memory cache fallback")
      return null
    }
    try {
      redis = new Redis(config.redis.url, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
        retryStrategy(times) {
          if (times > 3) return null
          return Math.min(times * 100, 3000)
        },
        lazyConnect: true,
      })
      redis.connect().catch((e) => {
        console.warn("[Redis] connection failed, using in-memory fallback:", e.message)
        redis = null
      })
      redis.on("error", (e) => {
        console.warn("[Redis] error, falling back to memory:", e.message)
      })
    } catch (e: any) {
      console.warn("[Redis] init failed, using in-memory fallback:", e.message)
      return null
    }
  }
  return redis
}

export async function closeRedis(): Promise<void> {
  if (redis) {
    try { await redis.quit() } catch {}
    redis = null
  }
}
