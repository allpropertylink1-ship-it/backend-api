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
    // Only treat explicit rememberMe=true as rememberMe; undefined (register/send-otp etc.) must NOT default to true
    const rawRememberMe = req.body?.rememberMe
    const isRememberMe = rawRememberMe === true || rawRememberMe === "true"
    // Per-user bucket only when caller explicitly sent rememberMe=true with an identifier; otherwise per-IP
    const userIdentifier = req.body?.email || req.body?.phone || req.body?.agentCode
    const identifier = isRememberMe && userIdentifier
      ? `user:${String(userIdentifier).toLowerCase()}`
      : `ip:${ip}`
    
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

/**
 * Per-user limiter. Must run after `authenticate` and `rejectRep`.
 * Keys on the user id, not the IP, so many users behind one IP are separate.
 */
export function rateLimitUser(config: RateLimitConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user?.userId) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const identifier = `user:${req.user.userId}`
    const { allowed, remaining } = await rateLimitFn(identifier, {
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
