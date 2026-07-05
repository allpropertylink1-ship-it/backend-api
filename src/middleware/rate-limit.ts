import { Request, Response, NextFunction } from "express"
import { rateLimit as rateLimitFn } from "../lib/rate-limiter"

interface RateLimitConfig {
  max: number
  windowMs: number
  name: string
}

export function rateLimitMiddleware(config: RateLimitConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ip = req.ip || req.socket.remoteAddress || "unknown"
    const { allowed, remaining } = await rateLimitFn(ip, {
      max: config.max,
      windowMs: config.windowMs,
      key: config.name,
    })

    res.setHeader("X-RateLimit-Remaining", remaining)

    if (!allowed) {
      res.status(429).json({ error: "Too many requests. Please try again later." })
      return
    }

    next()
  }
}
