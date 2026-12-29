import app from "./app"
import { config } from "./config"
import { prisma } from "./lib/prisma"
import { getRedis, closeRedis } from "./lib/redis"
import { startPurgeScheduler, runPurgeSweep } from "./lib/purge-sweep"
import { startMetaQueue } from "./services/meta-queue"
import { startMetaHealthCheck } from "./services/meta-social"
import { startSocialInsightsScheduler } from "./services/social-insights"
import { requireAdmin } from "./middleware/admin"

async function main() {
  await prisma.$connect()
  console.log("Connected to PostgreSQL")

  // Rename referral_partners ? apl_agents if the old table exists (data migration from rename period)
  try {
    await prisma.$executeRawUnsafe(`
      DO $$ DECLARE
        old_exists BOOLEAN;
        new_exists BOOLEAN;
        new_count INTEGER;
      BEGIN
        SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'referral_partners') INTO old_exists;
        IF NOT old_exists THEN RETURN; END IF;

        SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'apl_agents') INTO new_exists;
        SELECT COUNT(*) FROM "apl_agents" INTO new_count;

        IF new_exists AND new_count = 0 THEN
          DROP TABLE "apl_agents" CASCADE;
          ALTER TABLE "referral_partners" RENAME TO "apl_agents";
        ELSIF NOT new_exists THEN
          ALTER TABLE "referral_partners" RENAME TO "apl_agents";
        END IF;
      END $$;
    `)
    console.log("Migrated referral_partners ? apl_agents table")
  } catch { /* silent — already migrated or table doesn't exist */ }

  try {
    if (process.env.REDIS_URL) {
      const redis = getRedis()
      if (redis) {
        await redis.ping()
        console.log("Connected to Redis")
      }
    }
  } catch {
    console.warn("Redis not available — rate limiting and caching will be disabled")
  }

  // On-demand purge sweep trigger for external cron / uptime monitor.
  // Admin-gated; keeps the in-process interval as a fallback source of truth.
  app.post("/api/internal/purge-sweep", requireAdmin, async (_req, res) => {
    try {
      const result = await runPurgeSweep()
      res.json({ ok: true, ...result })
    } catch (error) {
      console.error("[INTERNAL/PURGE-SWEEP]", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Purge sweep failed" })
    }
  })

  app.listen(config.port, () => {
    console.log(`API server running on port ${config.port}`)
  })

  // 3-day recycle-bin auto-purge (in-process; no cPanel cron available).
  // First run deferred 60s so boot never blocks; then every 6h.
  try {
    startPurgeScheduler()
    console.log("Purge scheduler started (3-day retention, 6h interval)")
  } catch {
    console.warn("Purge scheduler failed to start — manual purge endpoints unaffected")
  }

  // Organic social share queue (Facebook, Instagram, TikTok), one post at a time.
  try {
    startMetaQueue()
    console.log("Social share queue started")
  } catch {
    console.warn("Social share queue failed to start — sharing still works on demand")
  }

  // Token and account health check every 6 hours.
  try {
    startMetaHealthCheck()
  } catch {
    console.warn("Meta health check failed to start")
  }

  // Daily organic social insight snapshots (likes, comments, shares, saves, reach).
  try {
    startSocialInsightsScheduler()
    console.log("Social insights scheduler started")
  } catch {
    console.warn("Social insights scheduler failed to start — manual refresh still works")
  }
}

main().catch((err) => {
  console.error("Failed to start server:", err)
  process.exit(1)
})

process.on("SIGTERM", async () => {
  await prisma.$disconnect()
  await closeRedis()
  process.exit(0)
})
