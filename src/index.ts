import app from "./app"
import { config } from "./config"
import { prisma } from "./lib/prisma"
import { getRedis, closeRedis } from "./lib/redis"

async function main() {
  await prisma.$connect()
  console.log("Connected to PostgreSQL")

  try {
    if (process.env.REDIS_URL) {
      const redis = getRedis()
      await redis.ping()
      console.log("Connected to Redis")
    }
  } catch {
    console.warn("Redis not available — rate limiting and caching will be disabled")
  }

  app.listen(config.port, () => {
    console.log(`API server running on port ${config.port}`)
  })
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
