import { beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest"
import { GenericContainer, StartedTestContainer } from "testcontainers"
import { PrismaClient } from "@prisma/client"
import { execSync } from "child_process"

let container: StartedTestContainer
let prisma: PrismaClient

export async function setupTestDatabase() {
  container = await new GenericContainer("postgres:16-alpine")
    .withEnvironment({
      POSTGRES_USER: "test",
      POSTGRES_PASSWORD: "test",
      POSTGRES_DB: "test",
    })
    .withExposedPorts(5432)
    .start()

  const port = container.getMappedPort(5432)
  const databaseUrl = `postgresql://test:test@localhost:${port}/test?schema=public`
  process.env.DATABASE_URL = databaseUrl

  // Run migrations (Phase 5: was pointing at the retired backend-api fork).
  execSync("npx prisma migrate deploy", {
    cwd: "C:/Users/User/Documents/All Property Link/backend",
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  })

  prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  })

  return { prisma, container }
}

export async function teardownTestDatabase() {
  if (prisma) await prisma.$disconnect()
  if (container) await container.stop()
}

export async function cleanDatabase() {
  if (!prisma) return
  const models = [
    "property",
    "user",
    "aplAgent",
    "notification",
    "auditLog",
    "paymentClaim",
    "dispute",
    "serviceListing",
    "review",
    "kycDocument",
    "refreshToken",
    "session",
    "account",
    "magicLinkToken",
    "otpToken",
    "passwordResetToken",
    "csrfToken",
    "pdfFile",
    "featureFlag",
  ]
  for (const model of models) {
    try {
      await (prisma as any)[model].deleteMany()
    } catch {
      // Model might not exist or be empty
    }
  }
}

export { prisma }