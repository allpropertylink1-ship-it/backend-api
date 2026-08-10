import { Request, Response, NextFunction } from "express"
import { featureFlagStore, flagVisibleToUser, isBetaFlag } from "../lib/feature-flags"

export function requireFeature(key: string, options: { allowPublic?: boolean } = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const flag = await featureFlagStore.findByKey(key)
      const email = req.user?.email

      // Public routes: a logged-out visitor only passes when the flag is ON for
      // everyone (no allowlist). Beta-mode and disabled flags fail closed.
      if (options.allowPublic && !email && flag?.enabled && !isBetaFlag(flag)) {
        next()
        return
      }

      if (flagVisibleToUser(flag, email)) {
        next()
        return
      }

      res.status(403).json({ error: "Feature disabled" })
    } catch (error) {
      console.error("[FEATURE]", "Feature check error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
}
