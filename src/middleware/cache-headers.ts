import { Request, Response, NextFunction } from "express"

/**
 * Exact-path cache headers.
 *
 * Public request reads may be cached. Private request reads/writes, member
 * routes, and admin routes are never cached. Do not widen the public rule to a
 * prefix: `/api/my/property-requests` and `/api/property-requests/mine` must
 * never be public.
 */

export function isPublicRequestGetPath(path: string): boolean {
  if (path === "/api/property-requests" || path === "/api/property-requests/") return true
  const match = path.match(/^\/api\/property-requests\/([^/]+)\/?$/)
  if (!match) return false
  const slug = match[1]
  // Reserved non-slug names must never be treated as public.
  return slug !== "mine" && slug !== "responses"
}

export function isPrivateRequestPath(path: string): boolean {
  return (
    path === "/api/my" ||
    path.startsWith("/api/my/") ||
    path === "/api/admin/property-requests" ||
    path.startsWith("/api/admin/property-requests/")
  )
}

export function cacheHeaders(req: Request, res: Response, next: NextFunction) {
  const path = req.path

  if (isPrivateRequestPath(path) || (path.startsWith("/api/property-requests") && !isPublicRequestGetPath(path))) {
    res.set("Cache-Control", "private, no-store")
    res.set("X-Content-Type-Options", "nosniff")
    next()
    return
  }

  if (req.method === "GET") {
    if (isPublicRequestGetPath(path)) {
      res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=60")
    } else if (path.startsWith("/api/properties") || path.startsWith("/api/services")) {
      res.set("Cache-Control", "public, max-age=120, stale-while-revalidate=300")
    } else if (path.startsWith("/api/reviews")) {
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
