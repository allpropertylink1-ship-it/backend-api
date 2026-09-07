import { Request, Response, NextFunction } from "express"
import { rateLimit as rateLimitFn } from "../lib/rate-limiter"
import crypto from "crypto"

interface RateLimitConfig {
  max: number
  windowMs: number
  name: string
}

export function rateLimitMiddleware(config: RateLimitConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ip = req.ip || req.socket.remoteAddress || "unknown"
    const rememberMe = req.body?.rememberMe ?? true
    
    // Use user-based identifier for rememberMe (email/phone/agentCode), IP-based otherwise
    const userIdentifier = req.body?.email || req.body?.phone || req.body?.agentCode
    const identifier = rememberMe && userIdentifier
      ? `user:${userIdentifier.toLowerCase()}`
      : `ip:${ip}`
    
    const isRememberMe = rememberMe === true || rememberMe === "true"
    const max = isRememberMe ? 3 : config.max
    const key = isRememberMe ? "login-remember" : config.name

    const { allowed, remaining } = await rateLimitFn(identifier, {
      max,
      windowMs: config.windowMs,
      key,
    })

    res.setHeader("X-RateLimit-Remaining", remaining)

    if (!allowed) {
      res.status(429).json({ error: "Too many requests. Please try again later." })
      return
    }

    next()
  }
}
