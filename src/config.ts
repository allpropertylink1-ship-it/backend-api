import dotenv from "dotenv"
dotenv.config()

function env(key: string, fallback?: string): string {
  const val = process.env[key] || fallback
  if (!val) throw new Error(`Missing required env var: ${key}`)
  return val
}

export const config = {
  port: parseInt(process.env.PORT || "8080", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  database: {
    url: env("DATABASE_URL"),
  },
  redis: {
    url: process.env.REDIS_URL || "",
  },
  jwt: {
    accessSecret: env("JWT_ACCESS_SECRET"),
    refreshSecret: env("JWT_REFRESH_SECRET"),
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || "15m",
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || "7d",
    rememberMeExpiry: process.env.JWT_REMEMBER_ME_EXPIRY || "30d",
  },
  cors: {
    origins: (process.env.CORS_ORIGINS || "http://localhost:3000").split(",").map(s => s.trim()),
  },
  brevo: {
    apiKey: process.env.BREVO_API_KEY || "",
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
    apiKey: process.env.CLOUDINARY_API_KEY || "",
    apiSecret: process.env.CLOUDINARY_API_SECRET || "",
  },
  africastalking: {
    apiKey: process.env.AT_API_KEY || "",
    username: process.env.AT_USERNAME || "",
    from: process.env.AT_SENDER_ID || "",
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || "",
  },
  uploadthing: {
    token: process.env.UPLOADTHING_TOKEN || "",
  },
  frontendUrl: process.env.FRONTEND_URL || "https://allpropertylink.co.ke",
  adminUrl: process.env.ADMIN_URL || "https://admin.allpropertylink.co.ke",
  isProduction: process.env.NODE_ENV === "production",
}
