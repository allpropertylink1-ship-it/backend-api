# Lifecycle Ops Runbook — All Property Link Backend

## 1. Flags overview

| Flag | Gates | File | Default |
|------|-------|------|---------|
| `listing_lifecycle_scheduler` | Purge sweeps (3-day recycle bin, archive retention, inactive retention, featured expiry) + availability check-in ladder (30/75/120 day emails + WhatsApp) | `src/lib/purge-sweep.ts:219,333,405` | **OFF** |
| `listing_lifecycle_filter` | Archive read path (`status: AVAILABLE` public predicate + archive mode in `GET /api/properties?archive`) | `src/routes/properties.ts:203,1072`, `src/lib/listing-lifecycle.ts:38` | **OFF** |

Both flags are stored in the `featureFlag` Prisma table, managed through `featureFlagStore` in `src/lib/feature-flags.ts`. They are **seeded OFF** by `scripts/backfill-lifecycle.ts:31-33` and are **not enabled by default**. An admin must explicitly turn them ON.

## 2. How to enable the scheduler flag

### Via Admin UI (Feature Flags page)
1. Log in to the admin panel at `https://admin.allpropertylink.co.ke` as an admin with `settings.write` permission.
2. Navigate to **Feature Flags** (`/feature-flags`, sidebar route, permission `settings`).
3. Find `listing_lifecycle_scheduler` (create it if absent with key `listing_lifecycle_scheduler`, description "Gate the check-in ladder + retention sweeps").
4. Toggle it to **Everyone** (enabled). Changes take effect within ~30s (store cache TTL).

### Via API
```
POST /api/admin/feature-flags
Body: { "key": "listing_lifecycle_scheduler", "enabled": true, "description": "Gate the check-in ladder + retention sweeps" }
```
Requires admin auth + `settings.write` permission.

### Via backfill (fresh deploy / re-seed)
`scripts/backfill-lifecycle.ts` creates both flags with `enabled: false`. Re-running it does **not** flip them ON — it preserves existing values (`update: { enabled: flag.enabled, ... }` keeps `false`). To enable on a fresh deploy, flip via UI/API after boot.

## 3. Default lifecycle policy values

Stored in `PlatformSettings.settings.lifecyclePolicy` (singleton row `id: "singleton"`), seeded by `scripts/backfill-lifecycle.ts:49-55` and read by `src/lib/purge-sweep.ts:getLifecyclePolicy()` (30s cache).

| Key | Default | Meaning |
|-----|---------|---------|
| `checkDays` | `[30, 75, 120]` | Availability check-in days after publish |
| `escalationAfterUnconfirmedChecks` | `3` | Unanswered checks before `availabilityUnconfirmed` |
| `archiveRetentionDays` | `60` | SOLD/RENTED purge retention |
| `inactiveRetentionDays` | `30` | Unpublished (inactive) purge retention |
| `binRetentionDays` | `3` | Soft-deleted recycle-bin purge retention (matches `PURGE_RETENTION_MS` = 3 days) |

These are **sane defaults** — no change needed.

### Where an admin overrides them
There is **no UI field** for `lifecyclePolicy` in the admin settings page (`admin-panel/app/(dashboard)/settings/page.tsx`) — that page handles platform name/URL/email/WhatsApp/maintenance/notification policy only. Override via API:

```
PUT /api/admin/settings
Body: { ...existingSettings, lifecyclePolicy: { checkDays: [30,75,120], escalationAfterUnconfirmedChecks: 3, archiveRetentionDays: 60, inactiveRetentionDays: 30, binRetentionDays: 3 } }
```

Or add lifecycle policy inputs to the settings page (Platform section) if you want a UI override. Until then, use the API directly or edit via `prisma.platformSettings` upsert.

## 4. Verify sweeps are running

### Health endpoint
`GET /api/health` → `200 { status: "ok", timestamp }` (cached 30s, see `src/app.ts:103`).

Add `GET /api/health/lifecycle` to report scheduler status. **Not yet implemented** — see section 6.

### Logs
- Bootstrap/scheduler stdout: `logs/bootstrap.log` on the cPanel server (SFTP).
- Look for `[PURGE-SWEEP]` lines:
  - `[PURGE-SWEEP] auto-purged N properties, M services`
  - `[PURGE-SWEEP] checks sent: N, archive purged: N, inactive purged: N`
  - `[PURGE-SWEEP] retired N expired featured placement(s)`
- Absence of `[PURGE-SWEEP]` lines with the scheduler ON means either nothing was due, or the flag read returned disabled.

### Scheduler startup
`src/index.ts:54-59` starts `startPurgeScheduler()` on boot (first run deferred 60s, then every 6h). It runs in-process — no cPanel cron needed.

## 5. Trigger a manual purge

`POST /api/internal/purge-sweep` — **to be added by the other subagent**. Once it exists:

```
POST /api/internal/purge-sweep
```
Requires admin auth. Returns `{ properties, services, featuredExpired, checksSent, archivePurged, inactivePurged }`.

Until then, invoke `runPurgeSweep()` directly via a one-off script or the admin Lifecycle overview page (`/api/admin/lifecycle/overview`) for read-only stats.

## 6. Check feature flag status

Public (per-visitor):
```
GET /api/feature-flags
```
Returns `data[].{ key, enabled, beta, visible }` — `visible` computed from the caller's JWT.

Admin (full, includes allowList):
```
GET /api/admin/feature-flags
```
Requires admin + `settings.read`.

To check a specific flag programmatically:
```
flag = await featureFlagStore.findByKey("listing_lifecycle_scheduler")
flag?.enabled === true  // scheduler active
```

## 7. Rollback — disable a flag to stop sweeps

To stop all lifecycle sweeps immediately:

```
POST /api/admin/feature-flags
Body: { "key": "listing_lifecycle_scheduler", "enabled": false }
```

This takes effect within ~30s (store cache TTL). The in-process `setInterval` in `startPurgeScheduler` keeps running but each `runPurgeSweep()` call reads the flag and returns 0 immediately at every sweep entry point (`runAvailabilityChecks`, `sweepSoldArchive`, `sweepInactive`, `sweepProperties`, `sweepServices`).

To stop archive reads only:
```
POST /api/admin/feature-flags
Body: { "key": "listing_lifecycle_filter", "enabled": false }
```

## 8. Health endpoint — current state and recommended change

### Current (`src/app.ts:107-109`)
```ts
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() })
})
```
Returns 200. No lifecycle info. Cached 30s (`src/app.ts:103`).

### Recommended addition
Add to `src/app.ts`:
```ts
app.get("/api/health/lifecycle", async (_req, res) => {
  const scheduler = await featureFlagStore.findByKey("listing_lifecycle_scheduler")
  const filter = await featureFlagStore.findByKey("listing_lifecycle_filter")
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    lifecycle: {
      schedulerEnabled: scheduler?.enabled === false ? false : true,
      filterEnabled: filter?.enabled === false ? false : true,
      schedulerFlag: scheduler ? { key: scheduler.key, enabled: scheduler.enabled } : null,
      filterFlag: filter ? { key: filter.key, enabled: filter.enabled } : null,
    },
  })
})
```
And mount it in `app.ts` alongside `/api/health` (before the cache middleware, or after with its own TTL).

**No changes to app.ts or routes have been made yet** — this runbook documents what to add.

## 9. File paths reference

| Item | Path |
|------|------|
| Feature flag store | `backend/src/lib/feature-flags.ts` |
| Feature flags route (public) | `backend/src/routes/feature-flags.ts` |
| Feature flags route (admin) | `backend/src/routes/admin/feature-flags.ts` |
| PlatformSettings route | `backend/src/routes/admin/settings.ts` |
| Purge sweep + scheduler | `backend/src/lib/purge-sweep.ts` |
| Listing lifecycle lib | `backend/src/lib/listing-lifecycle.ts` |
| Property filters | `backend/src/lib/property-filters.ts` |
| Properties route (filter flag usage) | `backend/src/routes/properties.ts:203,1072` |
| App / health endpoint | `backend/src/app.ts:107` |
| Index / scheduler boot | `backend/src/index.ts:54-59` |
| Backfill script (seeds flags + policy OFF) | `backend/scripts/backfill-lifecycle.ts` |
| Admin settings UI | `admin-panel/app/(dashboard)/settings/page.tsx` |
| Admin feature-flags UI | `admin-panel/app/(dashboard)/feature-flags/page.tsx` |
| Ops runbook (this file) | `backend/OPS-LIFECYCLE.md` |

## 10. Summary

- **Flags enabled by default?** No. Both `listing_lifecycle_scheduler` and `listing_lifecycle_filter` are seeded `enabled: false` by `scripts/backfill-lifecycle.ts` and stay off until an admin flips them.
- **PlatformSettings path:** `backend/src/routes/admin/settings.ts` (singleton `id: "singleton"`, column `settings` JSON). `lifecyclePolicy` lives inside that JSON.
- **Feature flag storage:** Prisma `featureFlag` table, accessed via `featureFlagStore` in `backend/src/lib/feature-flags.ts`.
- **OPS-LIFECYCLE.md:** Created at `backend/OPS-LIFECYCLE.md`.
- **Changes to app.ts / routes:** None yet. Recommended: add `GET /api/health/lifecycle` to `src/app.ts`. Manual purge route `POST /api/internal/purge-sweep` is the other subagent's deliverable.
