import { PrismaClient } from "@prisma/client"

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined }

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  // Passenger may fork multiple workers; keep pool small to avoid exhausting cPanel PG max_connections
  datasources: undefined,
})

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma
