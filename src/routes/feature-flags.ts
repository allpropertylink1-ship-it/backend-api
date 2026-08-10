import { Router, Request, Response } from "express"
import { featureFlagStore, flagVisibleToUser, toPublicFlag } from "../lib/feature-flags"
import { verifyAccessToken } from "../lib/jwt"

const router = Router()

// Public, per-visitor view of feature flags. Never exposes allowlists; `visible`
// is computed server-side from the visitor's access token, so beta membership
// never leaves the server. Response varies per user -> no-store.
router.get("/", async (req: Request, res: Response) => {
  try {
    let email: string | null = null
    const token = req.cookies?.access_token
    if (token) {
      try {
        const payload = verifyAccessToken(token)
        if (payload.email) email = payload.email
      } catch {
        // Invalid/expired token — treat as anonymous
      }
    }
    const flags = await featureFlagStore.list()
    res.set("Cache-Control", "private, no-store")
    res.json({
      data: flags.map((flag) => ({
        ...toPublicFlag(flag),
        visible: flagVisibleToUser(flag, email),
      })),
    })
  } catch (error) {
    console.error("[FEATURE-FLAGS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
