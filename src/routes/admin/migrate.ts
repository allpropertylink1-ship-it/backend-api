import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

router.post("/", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const result = await prisma.$executeRawUnsafe(`
      DO $$ DECLARE
        old_exists BOOLEAN;
        new_exists BOOLEAN;
        new_count INTEGER;
      BEGIN
        SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'referral_partners') INTO old_exists;
        IF NOT old_exists THEN
          RAISE NOTICE 'No referral_partners table found';
          RETURN;
        END IF;

        SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'apl_agents') INTO new_exists;
        SELECT COUNT(*) FROM "apl_agents" INTO new_count;

        IF new_exists AND new_count = 0 THEN
          DROP TABLE "apl_agents" CASCADE;
          ALTER TABLE "referral_partners" RENAME TO "apl_agents";
          RAISE NOTICE 'Migrated: dropped empty apl_agents, renamed referral_partners → apl_agents';
        ELSIF NOT new_exists THEN
          ALTER TABLE "referral_partners" RENAME TO "apl_agents";
          RAISE NOTICE 'Migrated: renamed referral_partners → apl_agents';
        ELSE
          RAISE NOTICE 'Both tables exist and apl_agents has data — no rename needed';
        END IF;
      END $$;
    `)
    res.json({ success: true, message: "Table migration completed" })
  } catch (error) {
    console.error("[ADMIN/MIGRATE]", "Table migration error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Migration failed" })
  }
})

export default router
