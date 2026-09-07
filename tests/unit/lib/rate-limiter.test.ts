import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn(() => null),
  closeRedis: vi.fn(),
}))

import { rateLimit } from "@/lib/rate-limiter"

describe("rateLimit (memory store fallback)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it("allows first request", async () => {
    const result = await rateLimit("ip-1", { max: 10, windowMs: 60000, key: "test" })
    expect(result.allowed).toBe(true)
    expect(result.remaining).toBe(9)
  })

  it("tracks multiple requests from same identifier", async () => {
    await rateLimit("ip-2", { max: 3, windowMs: 60000, key: "test" })
    await rateLimit("ip-2", { max: 3, windowMs: 60000, key: "test" })
    const result = await rateLimit("ip-2", { max: 3, windowMs: 60000, key: "test" })
    expect(result.allowed).toBe(true)
    expect(result.remaining).toBe(0)
  })

  it("blocks when limit exceeded", async () => {
    await rateLimit("ip-3", { max: 2, windowMs: 60000, key: "test" })
    await rateLimit("ip-3", { max: 2, windowMs: 60000, key: "test" })
    const result = await rateLimit("ip-3", { max: 2, windowMs: 60000, key: "test" })
    expect(result.allowed).toBe(false)
    expect(result.remaining).toBe(0)
  })

  it("separates different identifiers", async () => {
    await rateLimit("ip-4", { max: 1, windowMs: 60000, key: "test" })
    const result = await rateLimit("ip-5", { max: 1, windowMs: 60000, key: "test" })
    expect(result.allowed).toBe(true)
  })

  it("separates different keys", async () => {
    await rateLimit("ip-6", { max: 1, windowMs: 60000, key: "key-a" })
    const result = await rateLimit("ip-6", { max: 1, windowMs: 60000, key: "key-b" })
    expect(result.allowed).toBe(true)
  })

  it("resets after window expires", async () => {
    await rateLimit("ip-7", { max: 1, windowMs: 10, key: "test" })
    await new Promise((r) => setTimeout(r, 20))
    const result = await rateLimit("ip-7", { max: 1, windowMs: 10, key: "test" })
    expect(result.allowed).toBe(true)
  })

  it("allows up to max requests", async () => {
    const max = 5
    for (let i = 0; i < max; i++) {
      const result = await rateLimit("ip-8", { max, windowMs: 60000, key: "test" })
      expect(result.allowed).toBe(true)
      expect(result.remaining).toBe(max - i - 1)
    }
    const blocked = await rateLimit("ip-8", { max, windowMs: 60000, key: "test" })
    expect(blocked.allowed).toBe(false)
  })
})