/**
 * Admin notification channel policy — pure-helper tests.
 * Covers category clamping, matrix normalization, and the fail-open/closed
 * decision semantics. No DB.
 *
 * Run with: npx tsx scripts/notification-policy.test.ts
 */

import assert from "node:assert/strict"
import {
  DEFAULT_POLICY,
  normalizeNotificationPolicy,
  resolveChannelDecision,
  resolveUserCategory,
} from "../src/lib/notification-policy"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

// ---- resolveUserCategory ----
check("primary user type wins", () => {
  assert.equal(resolveUserCategory("FUNDI", ["AGENT"]), "FUNDI")
})

check("falls back to first userType", () => {
  assert.equal(resolveUserCategory(null, ["SERVICE_PROVIDER", "CUSTOMER"]), "SERVICE_PROVIDER")
})

check("unknown categories clamp to CUSTOMER", () => {
  assert.equal(resolveUserCategory("SUPERHERO", []), "CUSTOMER")
  assert.equal(resolveUserCategory(null, ["MYSTERIOUS"]), "CUSTOMER")
})

check("blank account buckets to CUSTOMER", () => {
  assert.equal(resolveUserCategory(null, null), "CUSTOMER")
  assert.equal(resolveUserCategory(undefined, undefined), "CUSTOMER")
})

// ---- normalizeNotificationPolicy ----
check("empty/null input produces all-on defaults", () => {
  const policy = normalizeNotificationPolicy(undefined)
  for (const cat of ["PROPERTY_OWNER", "AGENT", "FUNDI", "SERVICE_PROVIDER", "CUSTOMER"] as const) {
    assert.deepEqual(policy[cat], { email: true, sms: true, whatsapp: true })
  }
  assert.deepEqual(normalizeNotificationPolicy({}), DEFAULT_POLICY)
})

check("overlays explicit off cells, keeps the rest on", () => {
  const policy = normalizeNotificationPolicy({ CUSTOMER: { whatsapp: false } })
  assert.equal(policy.CUSTOMER.whatsapp, false)
  assert.equal(policy.CUSTOMER.email, true)
  assert.equal(policy.AGENT.whatsapp, true)
})

check("strips unknown categories and channels; coerces non-booleans", () => {
  const policy = normalizeNotificationPolicy({
    BOGUS_CATEGORY: { email: false },
    CUSTOMER: { email: "no", sms: 0, whatsapp: "yes", push: true, smsNested: true },
  })
  assert.equal(policy.CUSTOMER.email, true) // "no" is not boolean → default true
  assert.equal(policy.CUSTOMER.sms, true) // 0 is not boolean → default true
  assert.equal(policy.CUSTOMER.whatsapp, true) // "yes" not boolean → default true
  assert.ok("CUSTOMER" in policy)
  assert.ok(!("BOGUS_CATEGORY" in policy))
})

check("keeps explicit boolean false after mixed junk", () => {
  const policy = normalizeNotificationPolicy({ PROPERTY_OWNER: { sms: false, spam: "junk" } })
  assert.equal(policy.PROPERTY_OWNER.sms, false)
  assert.equal(policy.PROPERTY_OWNER.email, true)
})

// ---- resolveChannelDecision (fail-open/closed) ----
check("missing policy: email fail-OPEN, paid fail-CLOSED", () => {
  assert.equal(resolveChannelDecision(null, "CUSTOMER", "email"), true)
  assert.equal(resolveChannelDecision(null, "CUSTOMER", "sms"), false)
  assert.equal(resolveChannelDecision(null, "CUSTOMER", "whatsapp"), false)
  assert.equal(resolveChannelDecision(undefined, "AGENT", "email"), true)
})

check("explicit off is respected when policy present", () => {
  const policy = normalizeNotificationPolicy({ CUSTOMER: { whatsapp: false } })
  assert.equal(resolveChannelDecision(policy, "CUSTOMER", "whatsapp"), false)
  assert.equal(resolveChannelDecision(policy, "CUSTOMER", "email"), true)
})

check("unknown channel is allowed", () => {
  assert.equal(resolveChannelDecision(null, "CUSTOMER", "push" as never), true)
})

console.log(`\nAll notification-policy scenarios passed (${passed})`)