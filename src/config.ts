import dotenv from "dotenv"
dotenv.config()

function env(key: string, fallback?: string): string {
  const val = process.env[key] || fallback
  if (!val) throw new Error(`Missing required env var: ${key}`)
  return val
}

function parseCorsOrigins(raw: string | undefined): string[] {
  const list = (raw || "http://localhost:3000")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => s.replace(/\/+$/, ""))
  // Validate each origin is a proper URL
  for (const o of list) {
    try {
      const u = new URL(o)
      if (!u.protocol.startsWith("http")) throw new Error("must be http(s)")
    } catch {
      throw new Error(`Invalid CORS_ORIGINS entry: "${o}" — must be valid http(s) URL`)
    }
  }
  if (list.length === 0) throw new Error("CORS_ORIGINS must contain at least one origin")
  return list
}

function assertSecret(name: string, val: string): string {
  if (val.length < 32) throw new Error(`${name} must be at least 32 characters (got ${val.length})`)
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
    accessSecret: assertSecret("JWT_ACCESS_SECRET", env("JWT_ACCESS_SECRET")),
    refreshSecret: assertSecret("JWT_REFRESH_SECRET", env("JWT_REFRESH_SECRET")),
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || "15m",
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || "7d",
    rememberMeExpiry: process.env.JWT_REMEMBER_ME_EXPIRY || "30d",
  },
  cors: {
    origins: parseCorsOrigins(process.env.CORS_ORIGINS),
  },
  brevo: {
    apiKey: process.env.BREVO_API_KEY || "",
    // Must be a sender that Brevo has validated, or Brevo rejects every send.
    senderEmail: process.env.BREVO_SENDER_EMAIL || "info@allpropertylink.co.ke",
    senderName: process.env.BREVO_SENDER_NAME || "All Property Link",
  },
  sms: {
    // MobileSasa is the ONLY SMS provider (OTP codes).
    mobilesasa: {
      apiToken: process.env.MOBILESASA_TOKEN || "",
      senderId: process.env.MOBILESASA_SENDER_ID || "",
      // Portal → Settings → Webhooks. Verifies DLR/inbound posts.
      webhookSecret: process.env.MOBILESASA_WEBHOOK_SECRET || "",
    },
  },
  whatsapp: {
    // Meta WhatsApp Cloud API (business-initiated template messages).
    token: process.env.WHATSAPP_TOKEN || "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
    // Meta app secret — verifies webhook X-Hub-Signature-256.
    appSecret: process.env.WHATSAPP_APP_SECRET || "",
    // Meta webhook verify token (hub.verify_token handshake).
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || "",
    // Public business number for wa.me links (E.164). Empty = relay links off.
    businessNumber: process.env.WHATSAPP_BUSINESS_NUMBER || "",
    apiVersion: process.env.WHATSAPP_API_VERSION || "v23.0",
  },
  frontendUrl: process.env.FRONTEND_URL || "https://allpropertylink.com",
  adminUrl: process.env.ADMIN_URL || "https://admin.allpropertylink.com",
  externalSale: {
    // Shared secret for off-platform MLS/sale webhooks (POST /api/webhooks/external-sale).
    webhookSecret: process.env.EXTERNAL_SALE_WEBHOOK_SECRET || "",
  },
  meta: {
    // Organic posting — Meta Graph API (Facebook Page feed + Instagram publish).
    pageAccessToken: process.env.META_PAGE_ACCESS_TOKEN || "",
    pageId: process.env.META_PAGE_ID || "",
    instagramBusinessAccountId: process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || "",
    // Paid ads — Meta Marketing API.
    adAccountId: process.env.META_AD_ACCOUNT_ID || "",
    systemUserAccessToken: process.env.META_SYSTEM_USER_ACCESS_TOKEN || "",
    appId: process.env.META_APP_ID || "",
    appSecret: process.env.META_APP_SECRET || "",
    apiVersion: process.env.META_API_VERSION || "v23.0",
    // Organic post queue controls.
    // Instagram allows 25 media publishes per rolling 24 hours.
    instagramDailyLimit: Number(process.env.INSTAGRAM_DAILY_POST_LIMIT || 25),
    // Wait between queued listings so Meta rate limits are not hit.
    postIntervalMs: Number(process.env.META_POST_INTERVAL_MS || 30000),
  },
  tiktok: {
    // Organic posting — TikTok Content Posting API (photo carousel, direct post).
    clientKey: process.env.TIKTOK_CLIENT_KEY || "",
    clientSecret: process.env.TIKTOK_CLIENT_SECRET || "",
    // Must match the redirect URI registered in the TikTok app exactly.
    redirectUri: process.env.TIKTOK_REDIRECT_URI || "https://api.allpropertylink.co.ke/api/admin/tiktok/callback",
    // TikTok tokens rotate: the access token lives 24h, the refresh token 1 year.
    // They are kept in a JSON file outside the web root, not in the env file.
    tokenFile: process.env.TIKTOK_TOKEN_FILE || "/home/uurpnicr/tiktok-auth.json",
    // TikTok does not follow redirects, so photos must come from this host
    // (allpropertylink.com answers with a 308 and www answers with 200).
    mediaHost: process.env.TIKTOK_MEDIA_HOST || "www.allpropertylink.com",
    // Unaudited apps may only post privately. "SELF_ONLY" until the audit passes.
    privacyLevel: process.env.TIKTOK_PRIVACY_LEVEL || "SELF_ONLY",
    apiBase: "https://open.tiktokapis.com/v2",
  },
  // AI caption draft (BytePlus ModelArk, OpenAI-compatible endpoint).
  // Optional: AI draft stays off until a key and model are set.
  aiDraft: {
    apiKey: process.env.AI_DRAFT_API_KEY || process.env.ARK_API_KEY || "",
    model: process.env.AI_DRAFT_MODEL || process.env.ARK_MODEL_ID || "",
    baseUrl: (process.env.AI_DRAFT_API_URL || "https://ark.ap-southeast.bytepluses.com/api/v3").replace(/\/+$/, ""),
  },
  termsVersion: process.env.TERMS_VERSION || "2026-09-17",
  lifecycleSigningSecret: process.env.LIFECYCLE_SIGNING_SECRET || "",
  isProduction: process.env.NODE_ENV === "production",
}

// Startup diagnostics — visible in cPanel logs and bootstrap.log
if (process.env.NODE_ENV !== "test") {
  console.log(`[config] NODE_ENV=${process.env.NODE_ENV} CORS_ORIGINS=${config.cors.origins.join(", ")}`)
}
