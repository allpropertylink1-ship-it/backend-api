import { Router, Request, Response } from "express"
import multer from "multer"
import { v2 as cloudinary } from "cloudinary"
import { config } from "../config"

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })
const router = Router()

router.post("/", upload.array("files", 10), async (req: Request, res: Response) => {
  try {
    const files = req.files as Express.Multer.File[]
    if (!files || files.length === 0) {
      res.status(400).json({ error: "No files provided" })
      return
    }
    const results = await Promise.all(
      files.map(async (file) => {
        const isPdf = file.mimetype === "application/pdf"
        const b64 = Buffer.from(file.buffer).toString("base64")
        const dataUri = `data:${file.mimetype};base64,${b64}`
        const result = await cloudinary.uploader.upload(dataUri, {
          folder: "allpropertylink/kyc",
          resource_type: isPdf ? "raw" : "image",
        })
        return { url: result.secure_url, publicId: result.public_id, name: file.originalname }
      })
    )
    res.json(results)
  } catch (error) {
    console.error("[UPLOADTHING]", "Upload error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Upload failed" })
  }
})

export const uploadthingHandler = router
