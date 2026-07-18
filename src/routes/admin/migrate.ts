import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

router.post("/", requireAdmin, (req, res, next) => { if (req.adminRole !== "SUPER_ADMIN") { res.status(403).json({ error: "Only super admins can run migrations" }); return }; next() }, async (_req: Request, res: Response) => {
  try {
    const result = await prisma.$executeRawUnsafe(`
      DO $$ DECLARE
        old_exists BOOLEAN;
        new_exists BOOLEAN;
        new_count INTEGER;
        old_count INTEGER;
      BEGIN
        SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'referral_partners') INTO old_exists;
        SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'apl_agents') INTO new_exists;

        IF old_exists THEN
          EXECUTE 'SELECT COUNT(*) FROM "referral_partners"' INTO old_count;
        ELSE
          old_count := -1;
        END IF;

        IF new_exists THEN
          EXECUTE 'SELECT COUNT(*) FROM "apl_agents"' INTO new_count;
        ELSE
          new_count := -1;
        END IF;

        IF old_exists AND new_exists AND new_count = 0 THEN
          DROP TABLE "apl_agents" CASCADE;
          ALTER TABLE "referral_partners" RENAME TO "apl_agents";
        ELSIF old_exists AND NOT new_exists THEN
          ALTER TABLE "referral_partners" RENAME TO "apl_agents";
        END IF;
      END $$;
    `)
    res.json({ success: true, message: "Table migration completed" })
  } catch (error) {
    console.error("[ADMIN/MIGRATE]", "Table migration error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Migration failed" })
  }
})

router.get("/", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const tables = await prisma.$queryRawUnsafe(`
      SELECT table_name, 
        (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = t.table_name) as col_count,
        (SELECT reltuples::bigint FROM pg_class WHERE relname = t.table_name) as row_estimate
      FROM information_schema.tables t
      WHERE table_schema = 'public' 
        AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `) as any[]
    res.json({
      tables: tables.map((t: any) => ({
        name: t.table_name,
        columns: Number(t.col_count),
        rows: Math.max(0, Math.round(Number(t.row_estimate || 0))),
      })),
    })
  } catch (error) {
    console.error("[ADMIN/MIGRATE]", "Diagnostic error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Diagnostic failed" })
  }
})

export default router
