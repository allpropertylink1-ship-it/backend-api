import { describe, it, expect, vi } from "vitest"
import { cacheHeaders, isPublicRequestGetPath, isPrivateRequestPath } from "@/middleware/cache-headers"

function run(method: string, path: string) {
  const headers: Record<string, string> = {}
  const req = { method, path } as never
  const res = {
    set: (k: string, v: string) => { headers[k] = v },
  } as never
  const next = vi.fn()
  cacheHeaders(req, res, next)
  return { headers, next }
}

describe("request cache headers", () => {
  it("marks only the exact public request paths as public", () => {
    expect(isPublicRequestGetPath("/api/property-requests")).toBe(true)
    expect(isPublicRequestGetPath("/api/property-requests/")).toBe(true)
    expect(isPublicRequestGetPath("/api/property-requests/3-bed-kilimani-ab12cd")).toBe(true)
    expect(isPublicRequestGetPath("/api/property-requests/mine")).toBe(false)
    expect(isPublicRequestGetPath("/api/property-requests/id/responses")).toBe(false)
    expect(isPublicRequestGetPath("/api/property-requests/a/b")).toBe(false)
    expect(isPublicRequestGetPath("/api/property-requests-extra")).toBe(false)
  })

  it("treats member and admin request paths as private", () => {
    expect(isPrivateRequestPath("/api/my/property-requests/mine")).toBe(true)
    expect(isPrivateRequestPath("/api/my/property-requests/responses/r1/messages")).toBe(true)
    expect(isPrivateRequestPath("/api/admin/property-requests")).toBe(true)
  })

  it("sets public cache control on GET list and detail", () => {
    expect(run("GET", "/api/property-requests").headers["Cache-Control"]).toContain("public")
    expect(run("GET", "/api/property-requests/3-bed").headers["Cache-Control"]).toContain("public")
  })

  it("sets private, no-store for member and admin reads and writes", () => {
    expect(run("GET", "/api/my/property-requests/mine").headers["Cache-Control"]).toBe("private, no-store")
    expect(run("POST", "/api/my/property-requests").headers["Cache-Control"]).toBe("private, no-store")
    expect(run("GET", "/api/admin/property-requests").headers["Cache-Control"]).toBe("private, no-store")
    expect(run("GET", "/api/property-requests/mine").headers["Cache-Control"]).toBe("private, no-store")
  })

  it("keeps existing public rules for properties", () => {
    expect(run("GET", "/api/properties").headers["Cache-Control"]).toContain("public")
  })
})
