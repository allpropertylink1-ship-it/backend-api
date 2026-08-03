import "dotenv/config"
import { PrismaClient } from "@prisma/client"
import * as fs from "fs"
import * as path from "path"

const prisma = new PrismaClient()

const DELETE_ORDER = [
  "disputes",
  "payment_claims",
  "reviews",
  "kyc_documents",
  "refresh_tokens",
  "sessions",
  "accounts",
  "notifications",
  "audit_logs",
  "pdf_files",
  "service_listings",
  "properties",
  "users",
] as const

const INSERT_ORDER = [
  "users",
  "properties",
  "service_listings",
  "kyc_documents",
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

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === "object" && (value as any).$date) return new Date((value as any).$date)
  return value
}

function toParam(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === "object") return JSON.stringify(value)
  return value
}

async function main() {
  const args = process.argv.slice(2)
  if (!args.includes("--yes")) {
    console.error("Refusing to run without --yes. This DESTROYS and re-creates rows in 13 tables.")
    console.error("Usage: tsx scripts/import-v2-restore.ts <backup-file.json> --yes")
    process.exit(1)
  }
  const fileArg = args.find((a) => !a.startsWith("--"))
  const outDir = path.resolve(__dirname, "../../scraped-data")
  const filePath = fileArg && fs.existsSync(fileArg)
    ? path.resolve(fileArg)
    : fs.readdirSync(outDir).filter((f) => f.startsWith("backup-")).sort().reverse()[0]
  if (!filePath) {
    console.error("No backup file found")
    process.exit(1)
  }

  const raw = fs.readFileSync(filePath, "utf8")
  const snapshot = JSON.parse(raw, reviver)
  console.log(`Restoring from ${path.basename(filePath)} (taken ${snapshot.takenAt})`)

  for (const table of DELETE_ORDER) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`)
    console.log(`  deleted ${table}`)
  }

  for (const table of INSERT_ORDER) {
    const rows: any[] = snapshot.tables[table] || []
    for (const row of rows) {
      const cols = Object.keys(row)
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ")
      const values = cols.map((c) => toParam(row[c]))
      await prisma.$executeRawUnsafe(
        `INSERT INTO "${table}" ("${cols.join('", "')}") VALUES (${placeholders})`,
        ...values,
      )
    }
    console.log(`  inserted ${rows.length} ${table}`)
  }

  console.log("Restore complete")
}

main()
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
