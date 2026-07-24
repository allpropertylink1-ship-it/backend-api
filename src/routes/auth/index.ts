import { Router } from "express"
import userRoutes from "./user"
import adminRoutes from "./admin"
import agentRoutes from "./agent"

const router = Router()
router.use(userRoutes)
router.use(adminRoutes)
router.use(agentRoutes)

export default router
