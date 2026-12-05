import * as path from "path"

/**
 * Single source of truth for the on-disk uploads directory.
 * Must be used by every writer/reader that touches /uploads.
 *
 * __dirname after build = dist/lib → ../../uploads = DOCROOT/uploads
 * (cPanel: /home/uurpnicr/public_html/api.allpropertylink.co.ke/uploads)
 * This is intentionally NOT process.cwd()-based — Passenger cwd can differ
 * from dist location and caused silent 404s (fix-historic-covers divergence).
 */
export function getUploadsDir(): string {
  return path.resolve(__dirname, "../../uploads")
}

export function thumbNameFor(filename: string): string {
  const dot = filename.lastIndexOf(".")
  if (dot <= 0) return `${filename}-thumb.jpg`
  const base = filename.slice(0, dot)
  const ext = filename.slice(dot).toLowerCase()
  const thumbExt = ext === ".webp" ? ".webp" : ".jpg"
  return `${base}-thumb${thumbExt}`
}

export function thumbUrlFor(url: string): string | null {
  if (!url.startsWith("/uploads/properties/") && !url.startsWith("/uploads/services/")) return null
  if (url.includes("-thumb.")) return url
  const dot = url.lastIndexOf(".")
  if (dot <= 0) return null
  const base = url.slice(0, dot)
  const ext = url.slice(dot).toLowerCase()
  const thumbExt = ext === ".webp" ? ".webp" : ".jpg"
  return `${base}-thumb${thumbExt}`
}
