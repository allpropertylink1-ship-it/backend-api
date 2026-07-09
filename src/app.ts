import express from "express"
import cors from "cors"
import helmet from "helmet"
import cookieParser from "cookie-parser"
import { config } from "./config"
import { errorHandler } from "./middleware/error-handler"
import { authenticate } from "./middleware/auth"

import authRoutes from "./routes/auth"
import propertiesRoutes from "./routes/properties"
import inquiriesRoutes from "./routes/inquiries"
import favoritesRoutes from "./routes/favorites"
import savedSearchesRoutes from "./routes/saved-searches"
import notificationsRoutes from "./routes/notifications"
import uploadRoutes from "./routes/upload"
import { uploadthingHandler } from "./routes/uploadthing"
import contactRoutes from "./routes/contact"
import userRoutes from "./routes/user"
import aplAgentRoutes from "./routes/apl-agents"
import adminDashboardRoutes from "./routes/admin/dashboard"
import adminUsersRoutes from "./routes/admin/users"
import adminPropertiesRoutes from "./routes/admin/properties"
import adminInquiriesRoutes from "./routes/admin/inquiries"
import adminKycRoutes from "./routes/admin/kyc"
import adminAgentsRoutes from "./routes/admin/agents"
import adminAuditRoutes from "./routes/admin/audit"
import adminSettingsRoutes from "./routes/admin/settings"
import adminCommissionsRoutes from "./routes/admin/commissions"
import agentDashboardRoutes from "./routes/agent/dashboard"
import adminPayoutsRoutes from "./routes/admin/payouts"

const app = express()

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" }, crossOriginOpenerPolicy: false }))
app.use(cors({
  origin: config.cors.origins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "x-uploadthing-package", "x-uploadthing-version"],
}))
app.use(cookieParser())

app.use(express.json({ limit: "1mb" }))
app.use(express.urlencoded({ limit: "1mb", extended: true }))

app.use("/api/uploadthing", authenticate, uploadthingHandler)

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() })
})

app.use("/api/auth", authRoutes)
app.use("/api/properties", propertiesRoutes)
app.use("/api/inquiries", inquiriesRoutes)
app.use("/api/favorites", favoritesRoutes)
app.use("/api/saved-searches", savedSearchesRoutes)
app.use("/api/notifications", notificationsRoutes)
app.use("/api/upload", uploadRoutes)
app.use("/api/contact", contactRoutes)
app.use("/api/user", userRoutes)
app.use("/api/apl-agents", aplAgentRoutes)
app.use("/api/admin/dashboard", adminDashboardRoutes)
app.use("/api/admin/users", adminUsersRoutes)
app.use("/api/admin/properties", adminPropertiesRoutes)
app.use("/api/admin/inquiries", adminInquiriesRoutes)
app.use("/api/admin/kyc", adminKycRoutes)
app.use("/api/admin/agents", adminAgentsRoutes)
app.use("/api/admin/audit", adminAuditRoutes)
app.use("/api/admin/settings", adminSettingsRoutes)
app.use("/api/admin/commissions", adminCommissionsRoutes)
app.use("/api/admin/payouts", adminPayoutsRoutes)
app.use("/api/agent", agentDashboardRoutes)

app.use(errorHandler)

export default app
