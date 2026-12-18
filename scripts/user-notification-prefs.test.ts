/**
 * User notification-prefs pure-helper tests (the member layer under the admin
 * MASTER channel policy). No DB.
 *
 * Run with: npx tsx scripts/user-notification-prefs.test.ts
 */

import assert from "node:assert/strict"
import {
  DEFAULT_NOTIFICATION_PREFS,
  EVENT_GROUPS,
  normalizeNotificationPrefs,
  notificationEventGroup,
  notificationsUserAllows,
  OUTBOUND_CHANNELS,
} from "../src/lib/user-notification-prefs"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

// ---- normalizeNotificationPrefs ----
check("null/undefined input -> all-on defaults", () => {
  assert.deepEqual(normalizeNotificationPrefs(null), DEFAULT_NOTIFICATION_PREFS)
  assert.deepEqual(normalizeNotificationPrefs(undefined), DEFAULT_NOTIFICATION_PREFS)
  assert.deepEqual(normalizeNotificationPrefs({}), DEFAULT_NOTIFICATION_PREFS)
})

check("overlays explicit channel/event booleans, keeps the rest on", () => {
  const prefs = normalizeNotificationPrefs({ channels: { whatsapp: false }, events: { REVIEWS: false } })
  assert.equal(prefs.channels.whatsapp, false)
  assert.equal(prefs.channels.email, true)
  assert.equal(prefs.events.REVIEWS, false)
  assert.equal(prefs.events.PRICE_DROP, true)
})

check("strips unknown keys and coerces non-booleans", () => {
  const prefs = normalizeNotificationPrefs({
    channels: { email: "no", sms: 0, push: true },
    events: { REVIEWS: "no", MADE_UP: true },
    junk: true,
  })
  assert.equal(prefs.channels.email, true) // "no" not boolean -> default true
  assert.equal(prefs.channels.sms, true) // 0 not boolean -> default true
  assert.equal(prefs.events.REVIEWS, true) // "no" not boolean -> default true
  assert.ok(!("push" in prefs.channels))
  assert.ok(!("MADE_UP" in prefs.events))
})

// ---- notificationEventGroup ----
check("event-group mapping covers every notification type", () => {
  assert.equal(notificationEventGroup("PRICE_DROP"), "PRICE_DROP")
  assert.equal(notificationEventGroup("SAVED_SEARCH_MATCH"), "SAVED_SEARCH_MATCH")
  assert.equal(notificationEventGroup("REQUEST_MATCH"), "PROPERTY_REQUESTS")
  assert.equal(notificationEventGroup("REQUEST_RESPONSE"), "PROPERTY_REQUESTS")
  assert.equal(notificationEventGroup("REQUEST_MESSAGE"), "PROPERTY_REQUESTS")
  assert.equal(notificationEventGroup("LISTING_APPROVED"), "LISTING_LIFECYCLE")
  assert.equal(notificationEventGroup("LISTING_REJECTED"), "LISTING_LIFECYCLE")
  assert.equal(notificationEventGroup("LISTING_EXPIRING"), "LISTING_LIFECYCLE")
  assert.equal(notificationEventGroup("SERVICE_APPROVED"), "LISTING_LIFECYCLE")
  assert.equal(notificationEventGroup("SERVICE_REJECTED"), "LISTING_LIFECYCLE")
  assert.equal(notificationEventGroup("KYC_VERIFIED"), "KYC_VERDICT")
  assert.equal(notificationEventGroup("KYC_REJECTED"), "KYC_VERDICT")
  assert.equal(notificationEventGroup("NEW_REVIEW"), "REVIEWS")
  assert.equal(notificationEventGroup("SYSTEM"), "SYSTEM")
  assert.equal(notificationEventGroup("UNKNOWN_THING"), "SYSTEM")
})

// ---- notificationsUserAllows ----
check("channel AND event must both be on", () => {
  const prefs = normalizeNotificationPrefs({ channels: { email: false }, events: { REVIEWS: false } })
  assert.equal(notificationsUserAllows(prefs, "REVIEWS", "email"), false)
  assert.equal(notificationsUserAllows({ ...prefs, channels: { email: true, sms: true, whatsapp: true } }, "REVIEWS", "email"), false) // event off
  assert.equal(notificationsUserAllows({ ...prefs, events: { ...prefs.events, REVIEWS: true } }, "REVIEWS", "email"), false) // channel off
  assert.equal(notificationsUserAllows(DEFAULT_NOTIFICATION_PREFS, "KYC_VERDICT", "whatsapp"), true)
})

check("unknown channel is allowed", () => {
  assert.equal(notificationsUserAllows(DEFAULT_NOTIFICATION_PREFS, "SYSTEM", "push" as never), true)
})

// ---- constants sanity ----
check("OUTBOUND_CHANNELS matches the three paid channels", () => {
  assert.deepEqual([...OUTBOUND_CHANNELS].sort(), ["email", "sms", "whatsapp"])
  for (const g of ["PRICE_DROP", "SAVED_SEARCH_MATCH", "PROPERTY_REQUESTS", "LISTING_LIFECYCLE", "KYC_VERDICT", "REVIEWS", "SYSTEM"]) {
    assert.ok(EVENT_GROUPS.includes(g as (typeof EVENT_GROUPS)[number]))
  }
})

console.log(`\nAll user-notification-prefs scenarios passed (${passed})`)