import { Router, Request, Response } from "express"
import multer from "multer"
import { v2 as cloudinary } from "cloudinary"
import { config } from "../config"
import { authenticate } from "../middleware/auth"

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })
const router = Router()

if (config.cloudinary.cloudName) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  })
}

router.post("/", authenticate, upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file provided" })
      return
    }

    if (config.cloudinary.cloudName) {
      const isPdf = req.file.mimetype === "application/pdf"
      const b64 = Buffer.from(req.file.buffer).toString("base64")
      const dataUri = `data:${req.file.mimetype};base64,${b64}`
      const result = await cloudinary.uploader.upload(dataUri, {
        folder: "allpropertylink",
        resource_type: isPdf ? "raw" : "image",
      })
      res.json({ url: result.secure_url, publicId: result.public_id })
    } else {
      res.json({ url: `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}` })
    }
  } catch (error) {
    console.error("Upload error:", error)
    res.status(500).json({ error: "Upload failed" })
  }
})

export default router
