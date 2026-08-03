import "dotenv/config"
import { PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"

const prisma = new PrismaClient()

const TABLES = [
  "users",
  "kyc_documents",
  "properties",
  "service_listings",
  "reviews",
  "payment_claims",
  "disputes",
  "refresh_tokens",
  "accounts",
  "sessions",
  "notifications",
  "audit_logs",
  "pdf_files",
] as const

function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Date) return { $date: value.toISOString() }
  return value
}

async function main() {
  const outDir = path.resolve(__dirname, "../../scraped-data")
  fs.mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const outPath = path.join(outDir, `backup-${stamp}.json`)

  const snapshot: Record<string, unknown> = { takenAt: new Date().toISOString(), tables: {} }
  const counts: Record<string, number> = {}

  for (const table of TABLES) {
    const rows = await prisma.$queryRawUnsafe(`SELECT * FROM "${table}"`) as unknown[]
    counts[table] = rows.length
    snapshot.tables[table] = rows
  }

  fs.writeFileSync(outPath, JSON.stringify(snapshot, replacer, 2))
  console.log(`Snapshot written: ${outPath}`)
  console.log("Counts:", JSON.stringify(counts))
}

main()
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
