import Redis from "ioredis"
import { config } from "../config"

let redis: Redis | null = null
let redisAttempted = false

export function getRedis(): Redis {
  if (!redis && !redisAttempted) {
    redisAttempted = true
    if (!process.env.REDIS_URL) {
      throw new Error("REDIS_URL not set")
    }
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
      console.warn("Redis connection failed, rate limiter will use in-memory fallback:", e.message)
    })
  }
  if (!redis) throw new Error("Redis not available")
  return redis
}

export async function closeRedis(): Promise<void> {
  if (redis) {
    await redis.quit()
    redis = null
  }
}
