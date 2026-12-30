import express from "express"
import cors from "cors"
import helmet from "helmet"
import cookieParser from "cookie-parser"
import { config } from "./config"
import { errorHandler } from "./middleware/error-handler"
import authRoutes from "./routes/auth"
import propertiesRoutes from "./routes/properties"

import notificationsRoutes from "./routes/notifications"
import uploadRoutes from "./routes/upload"
import uploadsRoutes, { privateKycRouter } from "./routes/uploads"

import contactRoutes from "./routes/contact"
import userRoutes from "./routes/user"
import aplAgentRoutes from "./routes/apl-agents"
import adminDashboardRoutes from "./routes/admin/dashboard"
import adminUsersRoutes from "./routes/admin/users"
import adminPropertiesRoutes from "./routes/admin/properties"
import adminSocialRoutes from "./routes/admin/social"
import adminAdsRoutes from "./routes/admin/ads"
import adminSocialInsightsRoutes from "./routes/admin/social-insights"
import adminKycRoutes from "./routes/admin/kyc"
import adminAgentsRoutes from "./routes/admin/agents"
import adminAuditRoutes from "./routes/admin/audit"
import adminSettingsRoutes from "./routes/admin/settings"
import adminCommissionRatesRoutes from "./routes/admin/commission-rates"
import aplAgentDashboardRoutes from "./routes/agent/dashboard"
import adminDisputesRoutes from "./routes/admin/disputes"
import adminClaimsRoutes from "./routes/admin/claims"
import adminExportRoutes from "./routes/admin/exports"
import adminMigrateRoutes from "./routes/admin/migrate"
import aplAgentClaimsRoutes from "./routes/agent/claims"
import servicesRoutes from "./routes/services"
import reviewsRoutes from "./routes/reviews"
import profilesRoutes from "./routes/profiles"
import adminServicesRoutes from "./routes/admin/services"
import { cacheGetResponse } from "./middleware/cache"
import { cacheHeaders } from "./middleware/cache-headers"
import { csrfProtection } from "./middleware/csrf"
import adminAdminsRoutes from "./routes/admin/admins"
import adminInviteRoutes from "./routes/admin/invite"
import adminCleanupRoutes from "./routes/admin/cleanup"
import adminDataMigrateRoutes from "./routes/admin/data-migrate"
import adminMigrateImagesRoutes from "./routes/admin/migrate-images"
import adminMigrateToLocalRoutes from "./routes/admin/migrate-to-local"
import adminCompressImagesRoutes from "./routes/admin/compress-images"
import adminSyncOldSiteRoutes from "./routes/admin/sync-old-site"
import adminSyncResyncRoutes from "./routes/admin/sync-resync"
import featureFlagsRoutes from "./routes/feature-flags"
import siteStatusRoutes from "./routes/site-status"
import adminFeatureFlagsRoutes from "./routes/admin/feature-flags"
import adminFixtureRoutes from "./routes/admin/fixture"
import adminMessagesRoutes from "./routes/admin/messages"
import adminReviewsRoutes from "./routes/admin/reviews"
import adminCategoriesRoutes from "./routes/admin/categories"
import adminBlogRoutes from "./routes/admin/blog"
import blogRoutes from "./routes/blog"
import newsletterRoutes from "./routes/newsletter"
import adminMaintenanceBypassRoutes from "./routes/admin/maintenance-bypass"
import adminBackfillCoverRoutes from "./routes/admin/backfill-cover"
import adminBackfillLifecycleRoutes from "./routes/admin/backfill-lifecycle"
import adminFixHistoricCoversRoutes from "./routes/admin/fix-historic-covers"
import adminIssuesRoutes from "./routes/admin/issues"
import adminSmsRoutes from "./routes/admin/sms"
import adminSecurityRoutes from "./routes/admin/security"
import adminLifecycleRoutes from "./routes/admin/lifecycle"
import adminDeliveryRoutes from "./routes/admin/delivery"
import webhooksRoutes from "./routes/webhooks"
import favoritesRoutes from "./routes/favorites"
import savedSearchesRoutes from "./routes/saved-searches"
import propertyRequestsPublicRoutes from "./routes/property-requests-public"
import propertyRequestsRoutes from "./routes/property-requests"
import adminPropertyRequestsRoutes from "./routes/admin/property-requests"
import statsRoutes from "./routes/stats"
import tenantsRoutes from "./routes/tenants"
import tenantInvitesRoutes from "./routes/tenant-invites"
import leasesRoutes from "./routes/leases"
import paymentsRoutes from "./routes/payments"
import maintenanceRoutes from "./routes/maintenance"
import announcementsRoutes from "./routes/announcements"
import documentsRoutes from "./routes/documents"
import inspectionsRoutes from "./routes/inspections"
import vacateRoutes from "./routes/vacate"
import unitVideosRoutes from "./routes/unit-videos"

const app = express()
app.set("trust proxy", 1)

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" }, crossOriginOpenerPolicy: false }))
app.use(cors({
  origin: config.cors.origins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "x-csrf-token"],
}))
app.use(cookieParser())

app.use(express.json({
  limit: "15mb",
  // Stash raw bytes for MobileSasa webhook HMAC verification (re-encoding
  // would change the bytes and break the signature check).
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf
  },
}))
app.use(express.urlencoded({ limit: "15mb", extended: true }))

app.use(cacheHeaders)

// CSRF protection for mutation requests
app.use(csrfProtection)

// Public GET caching.
// TTL is the FALLBACK bound on staleness, not the normal path: mutations evict
// these keys via invalidateCache(). The response cache is an in-process Map, so
// on a multi-worker Passenger app an eviction only reaches the worker that
// served the write and the others age out on TTL — kept short (30s) so that
// worst case stays inside the ~60s freshness budget the homepage shelves rely
// on (they sit behind a further 60s ISR revalidate on the frontend).
app.use("/api/properties", cacheGetResponse({ ttl: 30, keyPrefix: "properties" }))
app.use("/api/services", cacheGetResponse({ ttl: 60, keyPrefix: "services" }))
app.use("/api/reviews", cacheGetResponse({ ttl: 30, keyPrefix: "reviews" }))
app.use("/api/blog", cacheGetResponse({ ttl: 60, keyPrefix: "blog" }))
app.use("/api/health", cacheGetResponse({ ttl: 30, keyPrefix: "health" }))
app.use("/api/stats", cacheGetResponse({ ttl: 30, keyPrefix: "stats" }))



app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() })
})

app.use("/api/stats", statsRoutes)

app.use("/api/auth", authRoutes)
app.use("/api/properties", propertiesRoutes)
app.use("/api/tenants", tenantsRoutes)
app.use("/api/tenant-invites", tenantInvitesRoutes)
app.use("/api/leases", leasesRoutes)
app.use("/api/payments", paymentsRoutes)
app.use("/api/maintenance", maintenanceRoutes)
app.use("/api/announcements", announcementsRoutes)
app.use("/api/documents", documentsRoutes)
app.use("/api/inspections", inspectionsRoutes)
app.use("/api/vacate-notices", vacateRoutes)
app.use("/api/unit-videos", unitVideosRoutes)

app.use("/api/notifications", notificationsRoutes)
app.use("/api/favorites", favoritesRoutes)
app.use("/api/saved-searches", savedSearchesRoutes)
// Property requests: public reads (exact-handler cache inside the public router),
// member routes under /api/my (never cached), admin routes (never cached).
app.use("/api/property-requests", propertyRequestsPublicRoutes)
app.use("/api/my/property-requests", propertyRequestsRoutes)
app.use("/api/admin/property-requests", adminPropertyRequestsRoutes)
app.use("/uploads", uploadsRoutes)
// KYC bytes are rewritten here by .htaccess so Apache can never serve an
// identity document statically; this handler checks session + ownership.
app.use("/api/private-kyc", privateKycRouter)
app.use("/api/upload", uploadRoutes)
app.use("/api/contact", contactRoutes)
app.use("/api/user", userRoutes)
app.use("/api/apl-agents", aplAgentRoutes)
app.use("/api/admin/dashboard", adminDashboardRoutes)
app.use("/api/admin/users", adminUsersRoutes)
app.use("/api/admin/properties", adminPropertiesRoutes)
app.use("/api/admin/social", adminSocialRoutes)
app.use("/api/admin/ads", adminAdsRoutes)
app.use("/api/admin/social-insights", adminSocialInsightsRoutes)
app.use("/api/admin/kyc", adminKycRoutes)
app.use("/api/admin/agents", adminAgentsRoutes)
app.use("/api/admin/audit", adminAuditRoutes)
app.use("/api/admin/settings", adminSettingsRoutes)
app.use("/api/admin/commission-rates", adminCommissionRatesRoutes)

app.use("/api/agent", aplAgentDashboardRoutes)
// Legacy alias used by the main site agent dashboard pages (referrals, disputes, profile).
app.use("/api/referral-partner", aplAgentDashboardRoutes)
app.use("/api/admin/claims", adminClaimsRoutes)
app.use("/api/admin/disputes", adminDisputesRoutes)
app.use("/api/admin/exports", adminExportRoutes)
app.use("/api/claims", aplAgentClaimsRoutes)
app.use("/api/services", servicesRoutes)
app.use("/api/reviews", reviewsRoutes)
app.use("/api/profiles", profilesRoutes)
app.use("/api/admin/services", adminServicesRoutes)
app.use("/api/admin/admins", adminAdminsRoutes)
app.use("/api/admin/migrate", adminMigrateRoutes)
app.use("/api/admin/invite", adminInviteRoutes)
app.use("/api/admin/cleanup", adminCleanupRoutes)
app.use("/api/admin/data-migrate", adminDataMigrateRoutes)
app.use("/api/admin/migrate-images", adminMigrateImagesRoutes)
app.use("/api/admin/migrate-to-local", adminMigrateToLocalRoutes)
app.use("/api/admin/compress-images", adminCompressImagesRoutes)
app.use("/api/admin/sync-old-site", adminSyncOldSiteRoutes)
app.use("/api/admin/sync-resync", adminSyncResyncRoutes)
app.use("/api/feature-flags", featureFlagsRoutes)
app.use("/api/site-status", siteStatusRoutes)
app.use("/api/admin/feature-flags", adminFeatureFlagsRoutes)
app.use("/api/admin/fixture", adminFixtureRoutes)
app.use("/api/admin/messages", adminMessagesRoutes)
app.use("/api/admin/reviews", adminReviewsRoutes)
app.use("/api/admin/categories", adminCategoriesRoutes)
app.use("/api/admin/blog", adminBlogRoutes)
app.use("/api/admin/maintenance-bypass", adminMaintenanceBypassRoutes)
app.use("/api/admin/backfill-cover", adminBackfillCoverRoutes)
app.use("/api/admin/backfill-lifecycle", adminBackfillLifecycleRoutes)
app.use("/api/admin/fix-historic-covers", adminFixHistoricCoversRoutes)
app.use("/api/admin/issues", adminIssuesRoutes)
app.use("/api/admin/sms", adminSmsRoutes)
app.use("/api/admin/security", adminSecurityRoutes)
app.use("/api/admin/lifecycle", adminLifecycleRoutes)
app.use("/api/admin/delivery", adminDeliveryRoutes)
app.use("/api/webhooks", webhooksRoutes)
app.use("/api/blog", blogRoutes)
app.use("/api/newsletter", newsletterRoutes)

app.use(errorHandler)

export default app
