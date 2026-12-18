import { PrismaClient } from "@prisma/client"
import { execSync } from "child_process"
import fs from "fs"
import net from "net"
import path from "path"
import EmbeddedPostgres from "embedded-postgres"

/**
 * Integration test database.
 *
 * Uses TEST_DATABASE_URL when set. Otherwise starts a throwaway local
 * PostgreSQL with embedded-postgres in backend-api/.tmp-pg-<uuid> (the
 * directory must NOT exist before initdb runs on Windows).
 *
 * Env defaults are set here at module load so config.ts and route modules
 * see them when the test imports them.
 */

process.env.NODE_ENV = process.env.NODE_ENV || "test"
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret-that-is-at-least-32-chars"
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret-that-is-at-least-32-chars"
process.env.CORS_ORIGINS = process.env.CORS_ORIGINS || "http://localhost:3000"
process.env.FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000"
// Keep email sending off the network in tests.
process.env.BREVO_API_KEY = ""
// Force the in-memory response cache (no Redis).
delete process.env.REDIS_URL

const BACKEND_ROOT = path.resolve(__dirname, "../..")

let pg: EmbeddedPostgres | null = null
let pgDataDir: string | null = null
let prismaClient: PrismaClient | null = null

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address()
      const port = typeof addr === "object" && addr ? addr.port : 0
      server.close(() => (port ? resolve(port) : reject(new Error("Could not get a free port"))))
    })
  })
}

async function startEmbeddedPostgres(): Promise<string> {
  const port = await findFreePort()
  pgDataDir = path.join(BACKEND_ROOT, `.tmp-pg-${Date.now()}-${Math.floor(Math.random() * 1e6)}`)
  const instance = new EmbeddedPostgres({
    databaseDir: pgDataDir,
    user: "test",
    password: "test",
    port,
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: () => {},
    onError: () => {},
  })
  await instance.initialise()
  await instance.start()
  await instance.createDatabase("test")
  pg = instance
  return `postgresql://test:test@127.0.0.1:${port}/test?schema=public`
}

export async function setupTestDatabase() {
  const databaseUrl = process.env.TEST_DATABASE_URL || (await startEmbeddedPostgres())
  process.env.DATABASE_URL = databaseUrl

  // The migrations folder has no full baseline, so push the schema directly.
  execSync("npx prisma db push --force-reset --accept-data-loss --skip-generate", {
    cwd: BACKEND_ROOT,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  })

  prismaClient = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  await prismaClient.$connect()
  return { prisma: prismaClient, databaseUrl }
}

export async function teardownTestDatabase() {
  if (prismaClient) {
    await prismaClient.$disconnect().catch(() => {})
    prismaClient = null
  }
  // Disconnect the app singleton if a route module loaded it.
  try {
    const mod = await import("../../src/lib/prisma")
    await mod.prisma.$disconnect().catch(() => {})
  } catch {
    // Not loaded.
  }
  if (pg) {
    await pg.stop().catch(() => {})
    pg = null
  }
  if (pgDataDir) {
    try {
      fs.rmSync(pgDataDir, { recursive: true, force: true })
    } catch {
      // Windows may keep a file locked briefly; the dir is gitignored.
    }
    pgDataDir = null
  }
}

export async function cleanDatabase() {
  if (!prismaClient) return
  // Child rows before parent rows (foreign keys).
  const models = [
    "propertyRequestReport",
    "propertyRequestMessage",
    "propertyRequestResponse",
    "propertyRequest",
    "emailLog",
    "notification",
    "auditLog",
    "property",
    "user",
    "aplAgent",
  ]
  for (const model of models) {
    await (prismaClient as any)[model].deleteMany()
  }
}

export { prismaClient as prisma }
