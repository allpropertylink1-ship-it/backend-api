import { Request, Response, NextFunction } from "express"

export function cacheHeaders(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET") {
    if (req.path.startsWith("/api/properties") || req.path.startsWith("/api/services")) {
      res.set("Cache-Control", "public, max-age=120, stale-while-revalidate=300")
    } else if (req.path.startsWith("/api/reviews")) {
      res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120")
    } else {
      res.set("Cache-Control", "no-cache")
    }
  } else {
    res.set("Cache-Control", "no-store")
  }
  res.set("X-Content-Type-Options", "nosniff")
  next()
}
