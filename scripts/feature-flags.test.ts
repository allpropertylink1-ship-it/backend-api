/**
 * Feature-flag system tests: pure decision logic + HTTP integration.
 *
 * HTTP tests boot the real Express app on an ephemeral port (app.listen(0))
 * and call it with Node's built-in fetch — no new dependencies. All flag and
 * audit data access goes through the exported seams (featureFlagStore,
 * auditLogStore), which tests replace with in-memory fakes, so no database is
 * ever touched.
 */

process.env.NODE_ENV = "test"
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test"
process.env.JWT_ACCESS_SECRET = "test-access-secret-0123456789abcdef"
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-0123456789abcdef"

import assert from "node:assert/strict"
import { once } from "node:events"
import type { AddressInfo } from "node:net"
import jwt from "jsonwebtoken"
import express, { type Express, type Request, type Response, type NextFunction, type RequestHandler } from "express"
import cookieParser from "cookie-parser"
import {
  featureFlagStore,
  flagVisibleToUser,
  isBetaFlag,
  toPublicFlag,
  validateAllowList,
  validateFlagKey,
  type FeatureFlagRecord,
  type FeatureFlagStore,
} from "../src/lib/feature-flags"
import { auditLogStore } from "../src/lib/audit"

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET as string

let app: Express
let authenticate: (req: Request, res: Response, next: NextFunction) => void
let requireFeature: (key: string, options?: { allowPublic?: boolean }) => RequestHandler

function adminToken(email = "admin@test.com"): string {
  return jwt.sign(
    { userId: "admin-1", adminId: "admin-1", email, role: "SUPER_ADMIN", authMethod: "admin" },
    ACCESS_SECRET
  )
}

function userToken(email: string): string {
  return jwt.sign({ userId: "user-1", email, role: "APPLICANT", authMethod: "user" }, ACCESS_SECRET)
}

function flag(key: string, enabled: boolean, allowList: string[] | null): FeatureFlagRecord {
  return { key, enabled, allowList, description: null }
}

// ---------------------------------------------------------------- test runner
let failures = 0
const tests: { name: string; fn: () => Promise<void> | void }[] = []
function test(name: string, fn: () => Promise<void> | void) {
  tests.push({ name, fn })
}
async function run() {
  for (const t of tests) {
    try {
      await t.fn()
      console.log(`  ok - ${t.name}`)
    } catch (error) {
      failures++
      console.error(`  FAIL - ${t.name}`)
      console.error(error)
    }
  }
  if (failures > 0) {
    console.error(`\n${failures} test(s) failed`)
    process.exit(1)
  }
  console.log(`\nAll ${tests.length} tests passed`)
}

// ------------------------------------------------------------- in-memory seams
function installFakes() {
  const mem = new Map<string, FeatureFlagRecord>()
  const fakeStore: FeatureFlagStore = {
    list: async () => [...mem.values()],
    findByKey: async (key) => mem.get(key) ?? null,
    upsert: async (data) => {
      mem.set(data.key, { ...data, description: data.description ?? null })
    },
    remove: async (key) => {
      if (!mem.has(key)) {
        const err = new Error("Record to delete does not exist.") as Error & { code?: string }
        err.code = "P2025"
        throw err
      }
      mem.delete(key)
    },
  }
  const auditEntries: { action: string; entityType: string; entityId?: string }[] = []
  Object.assign(featureFlagStore, fakeStore)
  Object.assign(auditLogStore, {
    create: async (data: { action: string; entityType: string; entityId?: string }) => {
      auditEntries.push({ action: data.action, entityType: data.entityType, entityId: data.entityId })
      return {}
    },
  })
  return { mem, auditEntries }
}

// ------------------------------------------------------------------- HTTP boot
let server: ReturnType<typeof app.listen> | null = null
let base = ""

async function bootApp() {
  server = app.listen(0)
  await once(server, "listening")
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

async function closeApp() {
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()))
    server = null
  }
}

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {}
  if (options.cookie) headers.cookie = options.cookie
  if (options.body !== undefined) headers["content-type"] = "application/json"
  const res = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, body }
}

// ------------------------------------------------------------- pure logic tests
test("missing/unknown flag fails closed", () => {
  assert.equal(flagVisibleToUser(undefined, "a@b.com"), false)
  assert.equal(flagVisibleToUser(null, "a@b.com"), false)
})

test("disabled flag is off for everyone", () => {
  const f = flag("payments", false, null)
  assert.equal(flagVisibleToUser(f, "a@b.com"), false)
  assert.equal(flagVisibleToUser(f, null), false)
})

test("everyone-mode flag is on for anyone, including anonymous", () => {
  const f = flag("payments", true, null)
  assert.equal(flagVisibleToUser(f, "a@b.com"), true)
  assert.equal(flagVisibleToUser(f, null), true)
  assert.equal(flagVisibleToUser(flag("payments", true, []), null), true)
})

test("beta flag visible only to allowlisted emails, case-insensitive", () => {
  const f = flag("payments", true, ["beta@example.com"])
  assert.equal(flagVisibleToUser(f, "beta@example.com"), true)
  assert.equal(flagVisibleToUser(f, "BETA@example.com"), true)
  assert.equal(flagVisibleToUser(f, "other@example.com"), false)
  assert.equal(flagVisibleToUser(f, null), false)
  assert.equal(isBetaFlag(f), true)
  assert.equal(isBetaFlag(flag("x", true, null)), false)
  assert.equal(isBetaFlag(flag("x", false, ["a@b.com"])), false)
})

test("malformed allowList fails closed — never everyone mode", () => {
  const object = flag("payments", true, null) as FeatureFlagRecord & { allowList: unknown }
  object.allowList = { oops: true }
  assert.equal(flagVisibleToUser(object, "a@b.com"), false)
  assert.equal(flagVisibleToUser(object, null), false)
  assert.equal(isBetaFlag(object), true, "malformed allowList must be treated as restricted")

  const string = { ...flag("payments", true, null), allowList: "not-an-array" } as FeatureFlagRecord & { allowList: unknown }
  assert.equal(flagVisibleToUser(string, "a@b.com"), false)
  assert.equal(flagVisibleToUser(string, null), false)
  assert.equal(isBetaFlag(string), true)

  const empty = flag("payments", true, [])
  assert.equal(flagVisibleToUser(empty, "a@b.com"), true, "empty array is still everyone-mode")
  assert.equal(isBetaFlag(empty), false)
})

test("flag key validation", () => {
  assert.equal(validateFlagKey("payments"), null)
  assert.equal(validateFlagKey("premium_listings-v2"), null)
  assert.equal(validateFlagKey("9lives"), null)
  assert.notEqual(validateFlagKey(""), null)
  assert.notEqual(validateFlagKey("   "), null)
  assert.notEqual(validateFlagKey("Bad Key"), null)
  assert.notEqual(validateFlagKey("Payments"), null)
  assert.notEqual(validateFlagKey("-leading"), null)
  assert.notEqual(validateFlagKey("a".repeat(65)), null)
  assert.notEqual(validateFlagKey(42), null)
  assert.equal(validateFlagKey(42), "Key must be a string")
  assert.equal(validateFlagKey(""), "Key is required")
  assert.equal(validateFlagKey("a".repeat(65)), "Key must be 64 characters or fewer")
  assert.equal(validateFlagKey("Bad Key"), "Key may only contain lowercase letters, numbers, underscores and hyphens, and must start with a letter or number")
})

test("allowList validation: lowercases, dedupes, caps at 500", () => {
  const ok = validateAllowList(["A@B.com", "a@b.com", "c@d.com"])
  assert.equal(ok.error, null)
  assert.deepEqual(ok.list, ["a@b.com", "c@d.com"])
  assert.equal(validateAllowList(null).list, null)
  assert.equal(validateAllowList(undefined).list, null)
  assert.notEqual(validateAllowList("not-an-array").error, null)
  assert.notEqual(validateAllowList(["nope"]).error, null)
  const many = Array.from({ length: 501 }, (_, i) => `user${i}@example.com`)
  assert.notEqual(validateAllowList(many).error, null)
})

test("public flag shape never leaks allowList or description", () => {
  const f = flag("payments", true, ["secret@example.com"])
  assert.deepEqual(toPublicFlag(f), { key: "payments", enabled: true, beta: true })
  const g = flag("payments", true, null)
  assert.deepEqual(toPublicFlag(g), { key: "payments", enabled: true, beta: false })
})

// ------------------------------------------------------- public endpoint tests
test("GET /api/feature-flags returns empty list and no-store headers", async () => {
  installFakes()
  const { status, body } = await request("/api/feature-flags")
  assert.equal(status, 200)
  assert.deepEqual(body, { data: [] })
  const res = await fetch(`${base}/api/feature-flags`)
  assert.equal(res.headers.get("cache-control"), "private, no-store")
})

test("GET /api/feature-flags computes per-visitor visibility without leaking emails", async () => {
  const { mem } = installFakes()
  mem.set("beta_feature", flag("beta_feature", true, ["beta@example.com"]))
  mem.set("open_feature", flag("open_feature", true, null))

  const anonymous = await request("/api/feature-flags")
  assert.equal(anonymous.status, 200)
  const byKey = Object.fromEntries(anonymous.body.data.map((f: any) => [f.key, f]))
  assert.equal(byKey.beta_feature.enabled, true)
  assert.equal(byKey.beta_feature.beta, true)
  assert.equal(byKey.beta_feature.visible, false)
  assert.equal(byKey.open_feature.visible, true)
  assert.equal("allowList" in byKey.beta_feature, false)
  assert.equal("description" in byKey.beta_feature, false)
  assert.equal(JSON.stringify(anonymous.body).includes("beta@example.com"), false)

  const allowlisted = await request("/api/feature-flags", { cookie: `access_token=${userToken("beta@example.com")}` })
  const allowlistedByKey = Object.fromEntries(allowlisted.body.data.map((f: any) => [f.key, f]))
  assert.equal(allowlistedByKey.beta_feature.visible, true)

  const other = await request("/api/feature-flags", { cookie: `access_token=${userToken("other@example.com")}` })
  const otherByKey = Object.fromEntries(other.body.data.map((f: any) => [f.key, f]))
  assert.equal(otherByKey.beta_feature.visible, false)
})

// --------------------------------------------------------- admin endpoint tests
test("admin feature-flags requires admin auth", async () => {
  installFakes()
  const unauth = await request("/api/admin/feature-flags")
  assert.equal(unauth.status, 401)

  const nonAdmin = await request("/api/admin/feature-flags", {
    cookie: `access_token=${userToken("user@example.com")}`,
  })
  assert.equal(nonAdmin.status, 403)
})

test("admin can create a flag; invalid input is rejected", async () => {
  const { mem, auditEntries } = installFakes()
  const cookie = `access_token=${adminToken()}`

  const badKey = await request("/api/admin/feature-flags", {
    method: "POST",
    cookie,
    body: { key: "Bad Key" },
  })
  assert.equal(badKey.status, 400)

  const badList = await request("/api/admin/feature-flags", {
    method: "POST",
    cookie,
    body: { key: "payments", allowList: ["not-an-email"] },
  })
  assert.equal(badList.status, 400)

  const created = await request("/api/admin/feature-flags", {
    method: "POST",
    cookie,
    body: { key: "payments", enabled: true, allowList: ["beta@example.com"], description: "Test" },
  })
  assert.equal(created.status, 200)
  assert.deepEqual(created.body, { success: true })
  assert.equal(mem.get("payments")?.allowList?.[0], "beta@example.com")

  const list = await request("/api/admin/feature-flags", { cookie })
  assert.equal(list.status, 200)
  const stored = list.body.data.find((f: any) => f.key === "payments")
  assert.equal(stored.allowList[0], "beta@example.com")
  assert.equal(stored.description, "Test")

  const audit = auditEntries.find((e) => e.action === "UPDATE_FEATURE_FLAG")
  assert.ok(audit, "audit log entry written")
  assert.equal(audit?.entityId, "payments")
})

test("admin can toggle and delete a flag; audit entries written", async () => {
  const { mem, auditEntries } = installFakes()
  const cookie = `access_token=${adminToken()}`
  mem.set("payments", flag("payments", false, null))

  await request("/api/admin/feature-flags", {
    method: "POST",
    cookie,
    body: { key: "payments", enabled: true },
  })
  assert.equal(mem.get("payments")?.enabled, true)

  const deleted = await request(`/api/admin/feature-flags/payments`, { method: "DELETE", cookie })
  assert.equal(deleted.status, 200)
  assert.equal(mem.has("payments"), false)
  assert.ok(auditEntries.some((e) => e.action === "DELETE_FEATURE_FLAG" && e.entityId === "payments"))

  const publicList = await request("/api/feature-flags")
  assert.deepEqual(publicList.body, { data: [] })
})

test("admin delete of unknown key returns 404", async () => {
  const { mem } = installFakes()
  const cookie = `access_token=${adminToken()}`
  mem.set("keep", flag("keep", false, null))

  const missing = await request("/api/admin/feature-flags/does-not-exist", {
    method: "DELETE",
    cookie,
  })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error, "Feature flag not found")
  assert.equal(mem.has("keep"), true, "other flags untouched")
})

test("flag write and delete succeed even when audit logging fails", async () => {
  const { mem } = installFakes()
  const cookie = `access_token=${adminToken()}`
  Object.assign(auditLogStore, {
    create: async () => {
      throw new Error("audit database down")
    },
  })

  const created = await request("/api/admin/feature-flags", {
    method: "POST",
    cookie,
    body: { key: "payments", enabled: true },
  })
  assert.equal(created.status, 200, "flag create must not fail when audit logging fails")
  assert.equal(mem.get("payments")?.enabled, true)

  const deleted = await request("/api/admin/feature-flags/payments", { method: "DELETE", cookie })
  assert.equal(deleted.status, 200, "flag delete must not fail when audit logging fails")
  assert.equal(mem.has("payments"), false)
})

// ------------------------------------------------------- requireFeature tests
test("requireFeature fails closed and respects beta allowlists", async () => {
  const { mem } = installFakes()

  const guardApp = express()
  guardApp.use(express.json())
  guardApp.use(cookieParser())
  guardApp.get("/api/test/gated", authenticate, requireFeature("premium"), (_req, res) => {
    res.json({ ok: true })
  })
  guardApp.get("/api/test/public-gated", requireFeature("premium", { allowPublic: true }), (_req, res) => {
    res.json({ ok: true })
  })
  const server2 = guardApp.listen(0)
  await once(server2, "listening")
  const port = (server2.address() as AddressInfo).port
  const gbase = `http://127.0.0.1:${port}`

  async function g(path: string, cookie?: string) {
    const res = await fetch(`${gbase}${path}`, {
      headers: cookie ? { cookie } : {},
    })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }

  try {
    assert.equal((await g("/api/test/gated")).status, 401, "no token on authenticated gate")
    assert.equal((await g("/api/test/public-gated")).status, 403, "missing flag fails closed")

    mem.set("premium", flag("premium", false, null))
    assert.equal((await g("/api/test/public-gated")).status, 403, "disabled flag fails closed")

    mem.set("premium", flag("premium", true, null))
    assert.equal((await g("/api/test/public-gated")).status, 200, "everyone-mode public gate passes")
    assert.equal(
      (await g("/api/test/gated", `access_token=${userToken("user@example.com")}`)).status,
      200,
      "everyone-mode authenticated gate passes"
    )

    mem.set("premium", flag("premium", true, ["beta@example.com"]))
    assert.equal((await g("/api/test/public-gated")).status, 403, "beta anonymous public gate fails closed")
    assert.equal(
      (await g("/api/test/gated", `access_token=${userToken("beta@example.com")}`)).status,
      200,
      "beta allowlisted user passes"
    )
    assert.equal(
      (await g("/api/test/gated", `access_token=${userToken("other@example.com")}`)).status,
      403,
      "beta non-allowlisted user fails closed"
    )
  } finally {
    await new Promise<void>((resolve) => server2.close(() => resolve()))
  }
})

// ---------------------------------------------------------------------- run
async function main() {
  const loaded = await import("../src/app")
  app = loaded.default
  const auth = await import("../src/middleware/auth")
  authenticate = auth.authenticate
  const feature = await import("../src/middleware/feature")
  requireFeature = feature.requireFeature

  await bootApp()
  try {
    await run()
  } finally {
    await closeApp()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
