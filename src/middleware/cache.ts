import { Request, Response, NextFunction } from "express"
import { cacheGet, cacheSet } from "../lib/cache"

interface CacheOptions {
  ttl?: number
  keyPrefix?: string
}

export function cacheGetResponse(options: CacheOptions = {}) {
  const { ttl = 60, keyPrefix = "api" } = options
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") return next()
    const key = `response:${keyPrefix}:${req.originalUrl}`
    const cached = await cacheGet<{ body: string; status: number; type: string }>(key)
    if (cached) {
      res.set("X-Cache", "HIT")
      res.set("Content-Type", cached.type)
      res.status(cached.status).send(cached.body)
      return
    }
    const originalJson = res.json.bind(res)
    res.json = (body: unknown) => {
      const json = JSON.stringify(body)
      cacheSet(key, { body: json, status: res.statusCode, type: "application/json" }, ttl)
      res.set("X-Cache", "MISS")
      return originalJson(body)
    }
    next()
  }
}
