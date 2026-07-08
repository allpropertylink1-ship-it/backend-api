import { Router, Request, Response } from "express"
import { v2 as cloudinary } from "cloudinary"
import { config } from "../config"

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

const router = Router()

router.post("/sign", async (req: Request, res: Response) => {
  try {
    const { folder } = req.body
    const timestamp = Math.round(new Date().getTime() / 1000)
    const params: Record<string, string | number> = {
      timestamp,
      folder: folder || "allpropertylink/kyc",
    }
    const signature = cloudinary.utils.api_sign_request(params, config.cloudinary.apiSecret!)
    res.json({ signature, timestamp, apiKey: config.cloudinary.apiKey, cloudName: config.cloudinary.cloudName })
  } catch (error) {
    console.error("[UPLOADTHING]", "Sign error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Failed to generate upload signature" })
  }
})

export const uploadthingHandler = router
