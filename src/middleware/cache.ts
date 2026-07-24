import { Request, Response, NextFunction } from "express"
import { getRedis } from "../lib/redis"

async function cacheSet(key: string, body: any, ttl = 120) {
  try {
    const redis = getRedis()
    if (redis) await redis.setex(key, ttl, JSON.stringify(body))
  } catch { /* silent */ }
}

export function cacheGetResponse(options: { ttl?: number; keyPrefix?: string } = {}) {
  const { ttl = 120 } = options
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") return next()

    const key = `cache:${req.originalUrl}`

    try {
      const redis = getRedis()
      if (redis) {
        const cached = await redis.get(key)
        if (cached) {
          try { return res.json(JSON.parse(cached as string)) } catch { /* ignore */ }
        }
      }
    } catch { /* fall through */ }

    const originalJson = res.json.bind(res)
    res.json = function (this: any, body: any) {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        cacheSet(key, body)
      }
      return originalJson(body)
    }

    next()
  }
}
