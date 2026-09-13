#!/usr/bin/env node
// apply-trigram.mjs — attempts to enable pg_trgm and create indexes.
// Usage: node scripts/apply-trigram.mjs
// Requires DATABASE_URL in env (same as backend/.env).
// Safe to re-run: all statements are IF NOT EXISTS / CONCURRENTLY.

import { readFileSync } from "fs"
import { fileURLToPath } from "url"
import path from "path"

const sqlPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "enable-trigram.sql")
const sql = readFileSync(sqlPath, "utf-8")

// Split on semicolons, keep non-empty statements
const statements = sql.split(";").map(s => s.trim()).filter(s => s && !s.startsWith("--"))

console.log(`Found ${statements.length} statements. Connecting...`)

let prisma
try {
  const { PrismaClient } = await import("@prisma/client")
  prisma = new PrismaClient()
} catch (e) {
  console.error("Failed to load PrismaClient:", e.message)
  process.exit(1)
}

for (const stmt of statements) {
  const preview = stmt.slice(0, 80).replace(/\s+/g, " ")
  process.stdout.write(`→ ${preview}... `)
  try {
    await prisma.$executeRawUnsafe(stmt)
    console.log("OK")
  } catch (e) {
    const msg = e.message?.slice(0, 300) || String(e)
    if (msg.includes("permission denied") && stmt.includes("CREATE EXTENSION")) {
      console.log("SKIPPED (needs host to run CREATE EXTENSION pg_trgm)")
    } else if (msg.includes("already exists")) {
      console.log("SKIPPED (already exists)")
    } else if (msg.includes("cannot run inside a transaction block") && stmt.includes("CONCURRENTLY")) {
      console.log("SKIPPED (CONCURRENTLY needs psql outside transaction — run enable-trigram.sql via psql)")
    } else {
      console.log(`FAILED: ${msg}`)
    }
  }
}

await prisma.$disconnect()
console.log("Done. Verify with: psql -c \"\\dx\" and \"\\di\"")
