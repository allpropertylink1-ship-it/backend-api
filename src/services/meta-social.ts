import * as fs from "fs"
import * as path from "path"
import { config } from "../config"
import { prisma } from "../lib/prisma"
import { getUploadsDir } from "../lib/uploads"
import { sendSocialAlert } from "./social-alerts"
import { deleteTikTokPost } from "./tiktok-social"

let sharp: any = null
try { sharp = require("sharp") } catch {}

/**
 * Meta organic posting — free, via the Graph API.
 *
 * Facebook Page: POST /{page-id}/feed with attached_media for multiple photos
 * Instagram: carousel posts — create child containers then parent CAROUSEL container
 *              POST /{ig-account-id}/media_publish (publish)
 *
 * Needs a Meta app, a Facebook Page, an Instagram Business/Creator account
 * linked to that Page, and a long-lived Page access token with
 * pages_manage_posts + instagram_manage_posts.
 *
 * Everything is best-effort: a failed social post never fails the listing.
 */

const GRAPH_BASE = "https://graph.facebook.com"

export interface MetaPostResult {
  platform: "FACEBOOK" | "INSTAGRAM"
  ok: boolean
  code: string
  message: string
  postId?: string
  postUrl?: string
}

export interface MetaListing {
  id: string
  title: string
  description: string
  city: string
  slug: string
  coverImage?: string | null
  images?: string | string[] | null
  price?: number | string | null
  currency?: string | null
  listingPurpose?: string | null
  bedrooms?: number | null
  bathrooms?: number | null
  propertyType?: string | null
}

/**
 * Meta rejects relative media paths ("picture should represent a valid URL"),
 * but listing cover images are stored as "/uploads/...". Resolve them against
 * the public site so the post can carry a photo.
 */
function absoluteMediaUrl(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") return null
  const raw = value.trim()
  if (!raw) return null
  if (/^https?:\/\//i.test(raw)) return raw
  if (raw.startsWith("//")) return `https:${raw}`
  return `${config.frontendUrl.replace(/\/+$/, "")}/${raw.replace(/^\/+/, "")}`
}

function listingUrl(property: { city: string; slug: string }, platform: "facebook" | "instagram"): string {
  const base = `${config.frontendUrl.replace(/\/+$/, "")}/properties/${String(property.city)
    .toLowerCase()
    .replace(/\s+/g, "-")}/${property.slug}`
  // UTM tags show which platform and post type each click came from.
  return `${base}?utm_source=${platform}&utm_medium=organic_social&utm_campaign=listing`
}

/** Price + room facts shared by the Facebook and Instagram captions. */
function listingFacts(property: MetaListing): string {
  const parts: string[] = []
  const rawPrice = property.price == null ? NaN : Number(property.price)
  if (Number.isFinite(rawPrice) && rawPrice > 0) {
    try {
      const amount = new Intl.NumberFormat("en-KE", {
        style: "currency",
        currency: (property.currency || "KES").toUpperCase(),
        maximumFractionDigits: 0,
      }).format(rawPrice)
      const suffix =
        property.listingPurpose === "FOR_RENT_SHORT_TERM"
          ? "/night"
          : property.listingPurpose === "FOR_RENT_LONG_TERM"
            ? "/month"
            : ""
      parts.push(`${amount}${suffix}`)
    } catch {
      parts.push(`${property.currency || "KES"} ${rawPrice}`)
    }
  }
  if (property.bedrooms != null && Number(property.bedrooms) > 0) {
    parts.push(`${property.bedrooms} bed${Number(property.bedrooms) === 1 ? "" : "s"}`)
  }
  if (property.bathrooms != null && Number(property.bathrooms) > 0) {
    parts.push(`${property.bathrooms} bath${Number(property.bathrooms) === 1 ? "" : "s"}`)
  }
  if (property.city) parts.push(property.city)
  return parts.join(" · ")
}

/** Facebook allows text with a clickable link, so use a longer version. */
function facebookCaption(property: MetaListing, override?: string | null): string {
  const custom = (override || "").trim()
  if (custom) {
    return `${custom}\n\nView listing: ${listingUrl(property, "facebook")}`
  }
  const facts = listingFacts(property)
  const desc = property.description || ""
  return [
    property.title,
    facts,
    `${desc.slice(0, 400)}${desc.length > 400 ? "…" : ""}`,
    `View listing: ${listingUrl(property, "facebook")}`,
  ]
    .filter((part) => part && part.trim().length > 0)
    .join("\n\n")
}

/**
 * Instagram captions are short and have no clickable link. The direct listing
 * link goes in the first comment; the profile bio link should point to the site.
 */
function instagramCaption(property: MetaListing, override?: string | null): string {
  const custom = (override || "").trim()
  if (custom) return custom
  const facts = listingFacts(property)
  const desc = property.description || ""
  const cityTag = `#${String(property.city || "Kenya").replace(/[^a-zA-Z0-9]/g, "")}`
  return [
    property.title,
    facts,
    `${desc.slice(0, 180)}${desc.length > 180 ? "…" : ""}`,
    "Full details: link in bio (direct link in first comment)",
    `#AllPropertyLink #Kenya ${cityTag}`,
  ]
    .filter((part) => part && part.trim().length > 0)
    .join("\n\n")
}

async function postJson(
  path: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number }> {
  // The Graph API needs the credential on every call; without it the request
  // goes out unauthenticated and fails with "An access token is required".
  const url = `${GRAPH_BASE}${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(accessToken)}`
  // One retry for transient failures (network error, HTTP 5xx). Meta sometimes
  // resets a connection during a photo upload; retrying saves the whole post.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 20000)
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      const text = await res.text()
      let data: Record<string, unknown>
      try {
        data = JSON.parse(text)
      } catch {
        if (res.status >= 500 && attempt === 0) continue
        return { ok: false, status: res.status }
      }
      if (res.status >= 500 && attempt === 0) continue
      return { ok: res.ok && !data.error, data, status: res.status }
    } catch {
      if (attempt === 0) continue
      return { ok: false, status: 0 }
    } finally {
      clearTimeout(t)
    }
  }
  return { ok: false, status: 0 }
}

async function getJson(
  path: string,
  accessToken: string,
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number }> {
  const url = `${GRAPH_BASE}${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(accessToken)}`
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 10000)
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal })
    const text = await res.text()
    let data: Record<string, unknown>
    try {
      data = JSON.parse(text)
    } catch {
      return { ok: false, status: res.status }
    }
    return { ok: res.ok && !data.error, data, status: res.status }
  } catch {
    return { ok: false, status: 0 }
  } finally {
    clearTimeout(t)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type GraphErr = {
  message?: string
  code?: number
  error_subcode?: number
  error_user_msg?: string
  error_user_title?: string
}

/** Readable Meta error detail, e.g. "Media not ready · code 9007/2207027". */
function describeGraphError(res: { status: number; data?: Record<string, unknown> }): string {
  const err = res.data?.error as GraphErr | undefined
  if (!err) return res.status ? `HTTP ${res.status}` : "network error"
  const parts: string[] = []
  if (err.message) parts.push(err.message)
  if (err.error_user_msg && err.error_user_msg !== err.message) parts.push(err.error_user_msg)
  const code = [err.code, err.error_subcode].filter((v) => v != null).join("/")
  if (code) parts.push(`code ${code}`)
  return parts.join(" · ") || `HTTP ${res.status}`
}

/** True when Meta says the media container is not ready to publish yet. */
function isNotReadyError(res: { status: number; data?: Record<string, unknown> }): boolean {
  const err = res.data?.error as GraphErr | undefined
  if (!err) return false
  if (err.code === 9007 || err.error_subcode === 2207027) return true
  const text = `${err.message ?? ""} ${err.error_user_msg ?? ""}`
  return /not available|not ready|in progress|being processed|try again/i.test(text)
}

/**
 * Instagram processes media containers in the background. Publishing before
 * the container is FINISHED fails with "Media ID is not available" (code 9007).
 * Poll the container status until Meta says it is ready.
 */
async function waitForInstagramContainer(
  containerId: string,
  accessToken: string,
  label: string,
  timeoutMs = 90_000,
): Promise<{ ok: boolean; detail?: string }> {
  const { apiVersion } = config.meta
  const deadline = Date.now() + timeoutMs
  let last = ""
  while (Date.now() < deadline) {
    const res = await getJson(`/${apiVersion}/${containerId}?fields=status_code,status`, accessToken)
    const code = String(res.data?.status_code ?? "").toUpperCase()
    const status = String(res.data?.status ?? "")
    if (status) last = status
    if (code === "FINISHED" || code === "PUBLISHED") return { ok: true }
    if (code === "ERROR" || code === "EXPIRED") {
      return { ok: false, detail: status || code }
    }
    await sleep(2000)
  }
  return { ok: false, detail: last || `${label} was not ready after ${Math.round(timeoutMs / 1000)}s` }
}

/** Publish a ready container. Retries briefly if Meta says the media is not ready yet. */
async function publishInstagramContainer(
  instagramBusinessAccountId: string,
  creationId: string,
  accessToken: string,
  label: string,
): Promise<{ ok: boolean; postId?: string; detail?: string }> {
  const { apiVersion } = config.meta
  let detail = ""
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media_publish`, accessToken, {
      creation_id: creationId,
    })
    if (res.ok && res.data?.id) {
      return { ok: true, postId: String(res.data.id) }
    }
    detail = describeGraphError(res)
    if (!isNotReadyError(res) || attempt === 3) break
    await sleep(4000 * (attempt + 1))
  }
  return { ok: false, detail: detail || `${label} publish failed` }
}

async function persistMetaPost(entry: {
  propertyId?: string
  socialPostId?: string
  platform: "FACEBOOK" | "INSTAGRAM"
  postId: string
  postUrl?: string
}): Promise<void> {
  try {
    await prisma.metaPost.create({
      data: {
        propertyId: entry.propertyId ?? null,
        socialPostId: entry.socialPostId ?? null,
        platform: entry.platform,
        postId: entry.postId,
        postUrl: entry.postUrl ?? null,
      },
    })
  } catch (error) {
    console.error("[META]", "Failed to persist meta post:", error instanceof Error ? error.message : error)
  }
}

// ---------------------------------------------------------------------------
// Instagram image validation
// Rules from Meta: JPEG only, aspect ratio 4:5 (0.8) to 1.91:1, under 8 MB.
// ---------------------------------------------------------------------------

const IG_MAX_BYTES = 8 * 1024 * 1024
const IG_MIN_RATIO = 4 / 5
const IG_MAX_RATIO = 1.91

function localPathForUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (!parsed.pathname.startsWith("/uploads/")) return null
    const relative = parsed.pathname.replace(/^\/uploads\//, "")
    const uploadsDir = getUploadsDir()
    const resolved = path.resolve(path.join(uploadsDir, relative))
    if (!resolved.startsWith(path.resolve(uploadsDir))) return null
    return resolved
  } catch {
    return null
  }
}

async function checkInstagramImage(url: string): Promise<{ ok: boolean; reason?: string }> {
  const local = localPathForUrl(url)
  if (local) {
    if (!fs.existsSync(local)) return { ok: false, reason: "file is missing on the server" }
    try {
      const stat = fs.statSync(local)
      if (stat.size > IG_MAX_BYTES) return { ok: false, reason: "file is larger than 8 MB" }
    } catch {
      return { ok: false, reason: "file cannot be read" }
    }
    if (sharp) {
      try {
        const meta = await sharp(local).metadata()
        const format = String(meta.format || "").toLowerCase()
        if (format !== "jpeg" && format !== "jpg") {
          return { ok: false, reason: `must be JPEG (found ${format || "unknown"})` }
        }
        if (meta.width && meta.height) {
          const ratio = meta.width / meta.height
          if (ratio < IG_MIN_RATIO - 0.001 || ratio > IG_MAX_RATIO + 0.001) {
            return {
              ok: false,
              reason: `aspect ratio ${ratio.toFixed(2)}:1 is outside 4:5 to 1.91:1 (${meta.width}x${meta.height})`,
            }
          }
        }
        return { ok: true }
      } catch {
        return { ok: false, reason: "image format could not be read" }
      }
    }
    const ext = path.extname(local).toLowerCase()
    if (ext !== ".jpg" && ext !== ".jpeg") return { ok: false, reason: `must be JPEG (found ${ext || "unknown"})` }
    return { ok: true }
  }

  // Remote image: check type and size with a HEAD request. Dimensions are unknown.
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(url, { method: "HEAD", signal: controller.signal })
    if (!res.ok) return { ok: true } // let Meta report the real error
    const type = (res.headers.get("content-type") || "").toLowerCase()
    if (type && !type.includes("image/jpeg") && !type.includes("image/jpg")) {
      return { ok: false, reason: `must be JPEG (server reports ${type})` }
    }
    const length = Number(res.headers.get("content-length") || 0)
    if (length > IG_MAX_BYTES) return { ok: false, reason: "file is larger than 8 MB" }
    return { ok: true }
  } catch {
    return { ok: true }
  } finally {
    clearTimeout(t)
  }
}

async function validateInstagramImages(
  urls: string[],
): Promise<{ valid: string[]; skipped: Array<{ url: string; reason: string }> }> {
  const valid: string[] = []
  const skipped: Array<{ url: string; reason: string }> = []
  for (const url of urls) {
    const check = await checkInstagramImage(url)
    if (check.ok) valid.push(url)
    else skipped.push({ url, reason: check.reason || "failed Instagram image rules" })
  }
  return { valid, skipped }
}

/** Post the direct listing link as the first comment (best-effort). */
async function commentOnInstagram(mediaId: string, message: string): Promise<void> {
  const { pageAccessToken, apiVersion } = config.meta
  if (!pageAccessToken) return
  const res = await postJson(`/${apiVersion}/${mediaId}/comments`, pageAccessToken, { message })
  if (!res.ok) {
    const detail = (res.data?.error as { message?: string } | undefined)?.message
    console.warn("[META]", "Instagram first comment failed:", res.status, detail ?? "no detail")
  }
}

async function postToFacebook(property: MetaListing, captionOverride?: string | null): Promise<MetaPostResult> {
  const { pageAccessToken, pageId, apiVersion } = config.meta
  if (!pageAccessToken || !pageId) {
    return {
      platform: "FACEBOOK",
      ok: false,
      code: "NO_TOKEN",
      message: "META_PAGE_ACCESS_TOKEN / META_PAGE_ID not configured — organic Facebook posting skipped",
    }
  }

  const message = facebookCaption(property, captionOverride)

  // Collect all image URLs: coverImage first, then additional images
  const allImages: string[] = []
  const coverUrl = absoluteMediaUrl(property.coverImage)
  if (coverUrl) allImages.push(coverUrl)

  const additionalImages = Array.isArray(property.images) ? property.images : []
  for (const img of additionalImages) {
    const url = absoluteMediaUrl(img)
    if (url && !allImages.includes(url)) allImages.push(url)
  }

  // If no images, fall back to link post
  if (allImages.length === 0) {
    const result = await postJson(`/${apiVersion}/${pageId}/feed`, pageAccessToken, {
      message,
      link: listingUrl(property, "facebook"),
    })
    if (!result.ok || !result.data) {
      const detail = (result.data?.error as { message?: string } | undefined)?.message
      console.error("[META]", "Facebook post failed:", result.status, detail ?? "no error detail")
      return {
        platform: "FACEBOOK",
        ok: false,
        code: `HTTP_${result.status}`,
        message: detail ? `Facebook post failed: ${detail}` : "Facebook post failed",
      }
    }
    const postId = String(result.data.post_id ?? result.data.id)
    const postUrl = `https://www.facebook.com/${pageId}/posts/${postId.split("_").pop() ?? postId}`
    await persistMetaPost({ propertyId: property.id, platform: "FACEBOOK", postId, postUrl })
    console.log("[META]", "Posted to Facebook Page (link):", postId)
    return { platform: "FACEBOOK", ok: true, code: "OK", message: "Posted to Facebook", postId, postUrl }
  }

  // Upload each image as unpublished photo to get photo IDs
  const photoIds: string[] = []
  for (const imageUrl of allImages) {
    const uploadResult = await postJson(`/${apiVersion}/${pageId}/photos`, pageAccessToken, {
      url: imageUrl,
      published: false, // unpublished so we can attach to a feed post
    })
    if (!uploadResult.ok || !uploadResult.data) {
      const detail = (uploadResult.data?.error as { message?: string } | undefined)?.message
      console.error("[META]", "Facebook photo upload failed:", uploadResult.status, detail ?? "no error detail")
      // Continue with other images
      continue
    }
    const photoId = String(uploadResult.data.id)
    photoIds.push(photoId)
  }

  if (photoIds.length === 0) {
    return {
      platform: "FACEBOOK",
      ok: false,
      code: "NO_PHOTOS_UPLOADED",
      message: "Failed to upload any photos to Facebook",
    }
  }

  // Create feed post with attached_media
  const attachedMedia = photoIds.map((id) => ({ media_fbid: id }))
  const result = await postJson(`/${apiVersion}/${pageId}/feed`, pageAccessToken, {
    message,
    attached_media: attachedMedia,
  })

  if (!result.ok || !result.data) {
    const detail = (result.data?.error as { message?: string } | undefined)?.message
    console.error("[META]", "Facebook multi-photo post failed:", result.status, detail ?? "no error detail")
    return {
      platform: "FACEBOOK",
      ok: false,
      code: `HTTP_${result.status}`,
      message: detail ? `Facebook post failed: ${detail}` : "Facebook post failed",
    }
  }

  const postId = String(result.data.post_id ?? result.data.id)
  const postUrl = `https://www.facebook.com/${pageId}/posts/${postId.split("_").pop() ?? postId}`
  await persistMetaPost({ propertyId: property.id, platform: "FACEBOOK", postId, postUrl })
  console.log("[META]", "Posted to Facebook Page (multi-photo):", postId, `(${photoIds.length} photos)`)
  return { platform: "FACEBOOK", ok: true, code: "OK", message: "Posted to Facebook", postId, postUrl }
}

async function publishSingleInstagramPhoto(
  instagramBusinessAccountId: string,
  accessToken: string,
  imageUrl: string,
  caption: string,
  listingLink: string,
  property: MetaListing,
): Promise<MetaPostResult> {
  const { apiVersion } = config.meta
  const container = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media`, accessToken, {
    image_url: imageUrl,
    caption,
  })
  if (!container.ok || !container.data?.id) {
    const detail = describeGraphError(container)
    console.error("[META]", "Instagram media container creation failed:", container.status, detail)
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: `HTTP_${container.status}`,
      message: `Instagram photo preparation failed: ${detail}`,
    }
  }

  const creationId = String(container.data.id)
  const ready = await waitForInstagramContainer(creationId, accessToken, "Instagram photo")
  if (!ready.ok) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "MEDIA_NOT_READY",
      message: `Instagram photo was not ready to publish: ${ready.detail ?? "not ready"}`,
    }
  }

  const published = await publishInstagramContainer(instagramBusinessAccountId, creationId, accessToken, "Instagram photo")
  if (!published.ok || !published.postId) {
    console.error("[META]", "Instagram photo publish failed:", published.detail ?? "no detail")
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "PUBLISH_FAILED",
      message: `Instagram publish failed: ${published.detail ?? "unknown error"}`,
    }
  }

  const postId = published.postId
  const postUrl = `https://www.instagram.com/p/${postId}`
  await commentOnInstagram(postId, `View listing: ${listingLink}`)
  await persistMetaPost({ propertyId: property.id, platform: "INSTAGRAM", postId, postUrl })
  console.log("[META]", "Posted to Instagram (single):", postId)
  return { platform: "INSTAGRAM", ok: true, code: "OK", message: "Posted to Instagram", postId, postUrl }
}

async function postToInstagram(property: MetaListing, captionOverride?: string | null): Promise<MetaPostResult> {
  const {
    pageAccessToken,
    instagramBusinessAccountId,
    apiVersion,
  } = config.meta
  if (!pageAccessToken || !instagramBusinessAccountId) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_TOKEN",
      message: "META_PAGE_ACCESS_TOKEN / INSTAGRAM_BUSINESS_ACCOUNT_ID not configured — organic Instagram posting skipped",
    }
  }

  // Collect all image URLs: coverImage first, then additional images
  const allImages: string[] = []
  const coverUrl = absoluteMediaUrl(property.coverImage)
  if (coverUrl) allImages.push(coverUrl)

  const additionalImages = Array.isArray(property.images) ? property.images : []
  for (const img of additionalImages) {
    const url = absoluteMediaUrl(img)
    if (url && !allImages.includes(url)) allImages.push(url)
  }

  if (allImages.length === 0) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_IMAGE",
      message: "No images — Instagram posts require at least one photo",
    }
  }

  // Validate each image: JPEG, 4:5 to 1.91:1, under 8 MB.
  const checked = await validateInstagramImages(allImages)
  for (const skip of checked.skipped) {
    console.warn("[META]", "Instagram image skipped:", skip.url, "-", skip.reason)
  }
  if (checked.valid.length === 0) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_VALID_IMAGE",
      message: `No Instagram-ready photo (needs JPEG, 4:5 to 1.91:1, under 8 MB). ${checked.skipped[0]?.reason ?? ""}`.trim(),
    }
  }

  // Instagram carousels allow at most 10 items. Extra photos are dropped.
  const igImages = checked.valid.slice(0, 10)
  const caption = instagramCaption(property, captionOverride)
  const listingLink = listingUrl(property, "instagram")

  // Single photo: one container, wait until ready, then publish.
  if (igImages.length === 1) {
    return publishSingleInstagramPhoto(instagramBusinessAccountId, pageAccessToken, igImages[0], caption, listingLink, property)
  }

  // Multiple photos: create one child container per photo.
  const accepted: Array<{ id: string; url: string }> = []
  const childErrors: string[] = []
  for (const imageUrl of igImages) {
    const child = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media`, pageAccessToken, {
      image_url: imageUrl,
      is_carousel_item: true,
    })
    if (!child.ok || !child.data?.id) {
      const detail = describeGraphError(child)
      console.error("[META]", "Instagram carousel item creation failed:", child.status, detail)
      childErrors.push(detail)
      continue
    }
    accepted.push({ id: String(child.data.id), url: imageUrl })
  }

  if (accepted.length === 0) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_CAROUSEL_ITEMS",
      message: `Instagram could not accept any photo: ${childErrors[0] ?? "no detail"}`,
    }
  }

  // A carousel needs at least two items. If only one photo was accepted, post it alone.
  if (accepted.length === 1) {
    return publishSingleInstagramPhoto(instagramBusinessAccountId, pageAccessToken, accepted[0].url, caption, listingLink, property)
  }

  // Wait until Meta finishes processing every carousel item.
  for (const item of accepted) {
    const ready = await waitForInstagramContainer(item.id, pageAccessToken, "Instagram carousel item")
    if (!ready.ok) {
      return {
        platform: "INSTAGRAM",
        ok: false,
        code: "CAROUSEL_ITEM_NOT_READY",
        message: `Instagram could not process a carousel photo: ${ready.detail ?? "not ready"}`,
      }
    }
  }

  const childIds = accepted.map((item) => item.id)

  // Parent carousel container.
  const parent = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media`, pageAccessToken, {
    media_type: "CAROUSEL",
    children: childIds,
    caption,
  })
  if (!parent.ok || !parent.data?.id) {
    const detail = describeGraphError(parent)
    console.error("[META]", "Instagram carousel container creation failed:", parent.status, detail)
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: `HTTP_${parent.status}`,
      message: `Instagram carousel preparation failed: ${detail}`,
    }
  }

  const creationId = String(parent.data.id)
  const parentReady = await waitForInstagramContainer(creationId, pageAccessToken, "Instagram carousel")
  if (!parentReady.ok) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "CAROUSEL_NOT_READY",
      message: `Instagram carousel was not ready to publish: ${parentReady.detail ?? "not ready"}`,
    }
  }

  const published = await publishInstagramContainer(instagramBusinessAccountId, creationId, pageAccessToken, "Instagram carousel")
  if (!published.ok || !published.postId) {
    console.error("[META]", "Instagram carousel publish failed:", published.detail ?? "no detail")
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "PUBLISH_FAILED",
      message: `Instagram carousel publish failed: ${published.detail ?? "unknown error"}`,
    }
  }

  const postId = published.postId
  const postUrl = `https://www.instagram.com/p/${postId}`
  await commentOnInstagram(postId, `View listing: ${listingLink}`)
  await persistMetaPost({ propertyId: property.id, platform: "INSTAGRAM", postId, postUrl })
  console.log("[META]", "Posted to Instagram (carousel):", postId, `(${childIds.length} images)`)
  return { platform: "INSTAGRAM", ok: true, code: "OK", message: "Posted to Instagram", postId, postUrl }
}

/**
 * Post a listing organically to Facebook Page and/or Instagram.
 * Fire-and-safe: never throws; results are returned so callers can log them.
 */
export async function shareListingToMeta(
  property: MetaListing,
  platforms: ("FACEBOOK" | "INSTAGRAM")[],
  captionOverride?: string | null,
): Promise<MetaPostResult[]> {
  if (platforms.length === 0) return []

  const results: MetaPostResult[] = []

  if (platforms.includes("FACEBOOK")) {
    results.push(await postToFacebook(property, captionOverride))
  }
  if (platforms.includes("INSTAGRAM")) {
    results.push(await postToInstagram(property, captionOverride))
  }

  return results
}

// ---------------------------------------------------------------------------
// Free social posts (written in the admin panel, not tied to a listing)
// ---------------------------------------------------------------------------

export interface SocialContentInput {
  id: string
  body: string
  images: string[]
  link?: string | null
}

function contentImageUrls(images: string[]): string[] {
  const out: string[] = []
  for (const img of images) {
    const url = absoluteMediaUrl(img)
    if (url && !out.includes(url)) out.push(url)
  }
  return out
}

async function postContentToFacebook(content: SocialContentInput): Promise<MetaPostResult> {
  const { pageAccessToken, pageId, apiVersion } = config.meta
  if (!pageAccessToken || !pageId) {
    return {
      platform: "FACEBOOK",
      ok: false,
      code: "NO_TOKEN",
      message: "META_PAGE_ACCESS_TOKEN / META_PAGE_ID not configured — Facebook posting skipped",
    }
  }
  const message = content.body.trim()
  if (!message) {
    return { platform: "FACEBOOK", ok: false, code: "EMPTY", message: "Post text is empty" }
  }
  const images = contentImageUrls(content.images)

  // No photos: a link post (or text only).
  if (images.length === 0) {
    const body: Record<string, unknown> = { message }
    if (content.link) body.link = content.link
    const result = await postJson(`/${apiVersion}/${pageId}/feed`, pageAccessToken, body)
    if (!result.ok || !result.data) {
      const detail = (result.data?.error as { message?: string } | undefined)?.message
      console.error("[META]", "Facebook post failed:", result.status, detail ?? "no error detail")
      return { platform: "FACEBOOK", ok: false, code: `HTTP_${result.status}`, message: detail ? `Facebook post failed: ${detail}` : "Facebook post failed" }
    }
    const postId = String(result.data.post_id ?? result.data.id)
    const postUrl = `https://www.facebook.com/${pageId}/posts/${postId.split("_").pop() ?? postId}`
    await persistMetaPost({ socialPostId: content.id, platform: "FACEBOOK", postId, postUrl })
    return { platform: "FACEBOOK", ok: true, code: "OK", message: "Posted to Facebook", postId, postUrl }
  }

  const photoIds: string[] = []
  for (const imageUrl of images) {
    const uploadResult = await postJson(`/${apiVersion}/${pageId}/photos`, pageAccessToken, { url: imageUrl, published: false })
    if (!uploadResult.ok || !uploadResult.data) {
      const detail = (uploadResult.data?.error as { message?: string } | undefined)?.message
      console.error("[META]", "Facebook photo upload failed:", uploadResult.status, detail ?? "no error detail")
      continue
    }
    photoIds.push(String(uploadResult.data.id))
  }
  if (photoIds.length === 0) {
    return { platform: "FACEBOOK", ok: false, code: "NO_PHOTOS_UPLOADED", message: "Failed to upload any photos to Facebook" }
  }
  const result = await postJson(`/${apiVersion}/${pageId}/feed`, pageAccessToken, {
    message,
    attached_media: photoIds.map((id) => ({ media_fbid: id })),
  })
  if (!result.ok || !result.data) {
    const detail = (result.data?.error as { message?: string } | undefined)?.message
    console.error("[META]", "Facebook multi-photo post failed:", result.status, detail ?? "no error detail")
    return { platform: "FACEBOOK", ok: false, code: `HTTP_${result.status}`, message: detail ? `Facebook post failed: ${detail}` : "Facebook post failed" }
  }
  const postId = String(result.data.post_id ?? result.data.id)
  const postUrl = `https://www.facebook.com/${pageId}/posts/${postId.split("_").pop() ?? postId}`
  await persistMetaPost({ socialPostId: content.id, platform: "FACEBOOK", postId, postUrl })
  return { platform: "FACEBOOK", ok: true, code: "OK", message: "Posted to Facebook", postId, postUrl }
}

async function postContentToInstagram(content: SocialContentInput): Promise<MetaPostResult> {
  const { pageAccessToken, instagramBusinessAccountId, apiVersion } = config.meta
  if (!pageAccessToken || !instagramBusinessAccountId) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_TOKEN",
      message: "META_PAGE_ACCESS_TOKEN / INSTAGRAM_BUSINESS_ACCOUNT_ID not configured — Instagram posting skipped",
    }
  }
  const caption = content.body.trim()
  if (!caption) return { platform: "INSTAGRAM", ok: false, code: "EMPTY", message: "Post text is empty" }
  const images = contentImageUrls(content.images)
  if (images.length === 0) {
    return { platform: "INSTAGRAM", ok: false, code: "NO_IMAGE", message: "No images — Instagram posts require at least one photo" }
  }
  const checked = await validateInstagramImages(images)
  for (const skip of checked.skipped) {
    console.warn("[META]", "Instagram image skipped:", skip.url, "-", skip.reason)
  }
  if (checked.valid.length === 0) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_VALID_IMAGE",
      message: `No Instagram-ready photo (needs JPEG, 4:5 to 1.91:1, under 8 MB). ${checked.skipped[0]?.reason ?? ""}`.trim(),
    }
  }
  const igImages = checked.valid.slice(0, 10)
  const linkComment = content.link ? `View more: ${content.link}` : null

  // Single photo.
  if (igImages.length === 1) {
    const container = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media`, pageAccessToken, {
      image_url: igImages[0],
      caption,
    })
    if (!container.ok || !container.data?.id) {
      return { platform: "INSTAGRAM", ok: false, code: `HTTP_${container.status}`, message: `Instagram photo preparation failed: ${describeGraphError(container)}` }
    }
    const creationId = String(container.data.id)
    const ready = await waitForInstagramContainer(creationId, pageAccessToken, "Instagram photo")
    if (!ready.ok) return { platform: "INSTAGRAM", ok: false, code: "MEDIA_NOT_READY", message: `Instagram photo was not ready to publish: ${ready.detail ?? "not ready"}` }
    const published = await publishInstagramContainer(instagramBusinessAccountId, creationId, pageAccessToken, "Instagram photo")
    if (!published.ok || !published.postId) {
      return { platform: "INSTAGRAM", ok: false, code: "PUBLISH_FAILED", message: `Instagram publish failed: ${published.detail ?? "unknown error"}` }
    }
    const postId = published.postId
    const postUrl = `https://www.instagram.com/p/${postId}`
    if (linkComment) await commentOnInstagram(postId, linkComment)
    await persistMetaPost({ socialPostId: content.id, platform: "INSTAGRAM", postId, postUrl })
    return { platform: "INSTAGRAM", ok: true, code: "OK", message: "Posted to Instagram", postId, postUrl }
  }

  // Carousel.
  const accepted: string[] = []
  const childErrors: string[] = []
  for (const imageUrl of igImages) {
    const child = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media`, pageAccessToken, {
      image_url: imageUrl,
      is_carousel_item: true,
    })
    if (!child.ok || !child.data?.id) {
      childErrors.push(describeGraphError(child))
      continue
    }
    accepted.push(String(child.data.id))
  }
  if (accepted.length === 0) {
    return { platform: "INSTAGRAM", ok: false, code: "NO_CAROUSEL_ITEMS", message: `Instagram could not accept any photo: ${childErrors[0] ?? "no detail"}` }
  }
  for (const id of accepted) {
    const ready = await waitForInstagramContainer(id, pageAccessToken, "Instagram carousel item")
    if (!ready.ok) return { platform: "INSTAGRAM", ok: false, code: "CAROUSEL_ITEM_NOT_READY", message: `Instagram could not process a carousel photo: ${ready.detail ?? "not ready"}` }
  }
  const parent = await postJson(`/${apiVersion}/${instagramBusinessAccountId}/media`, pageAccessToken, {
    media_type: "CAROUSEL",
    children: accepted,
    caption,
  })
  if (!parent.ok || !parent.data?.id) {
    return { platform: "INSTAGRAM", ok: false, code: `HTTP_${parent.status}`, message: `Instagram carousel preparation failed: ${describeGraphError(parent)}` }
  }
  const creationId = String(parent.data.id)
  const parentReady = await waitForInstagramContainer(creationId, pageAccessToken, "Instagram carousel")
  if (!parentReady.ok) return { platform: "INSTAGRAM", ok: false, code: "CAROUSEL_NOT_READY", message: `Instagram carousel was not ready to publish: ${parentReady.detail ?? "not ready"}` }
  const published = await publishInstagramContainer(instagramBusinessAccountId, creationId, pageAccessToken, "Instagram carousel")
  if (!published.ok || !published.postId) {
    return { platform: "INSTAGRAM", ok: false, code: "PUBLISH_FAILED", message: `Instagram publish failed: ${published.detail ?? "unknown error"}` }
  }
  const postId = published.postId
  const postUrl = `https://www.instagram.com/p/${postId}`
  if (linkComment) await commentOnInstagram(postId, linkComment)
  await persistMetaPost({ socialPostId: content.id, platform: "INSTAGRAM", postId, postUrl })
  return { platform: "INSTAGRAM", ok: true, code: "OK", message: "Posted to Instagram", postId, postUrl }
}

/** Post a free social post to Facebook Page and/or Instagram. Never throws. */
export async function shareContentPostToMeta(
  content: SocialContentInput,
  platforms: ("FACEBOOK" | "INSTAGRAM")[],
): Promise<MetaPostResult[]> {
  const results: MetaPostResult[] = []
  if (platforms.includes("FACEBOOK")) results.push(await postContentToFacebook(content))
  if (platforms.includes("INSTAGRAM")) results.push(await postContentToInstagram(content))
  return results
}

/**
 * Post a listing organically to both Facebook and Instagram (best-effort).
 * Returns the combined results.
 */
export async function shareListingToMetaAll(property: MetaListing): Promise<MetaPostResult[]> {
  return shareListingToMeta(property, ["FACEBOOK", "INSTAGRAM"])
}

// ---------------------------------------------------------------------------
// Removing and updating old posts
// ---------------------------------------------------------------------------

/**
 * Delete stored Facebook/Instagram posts for a listing from Meta. Best-effort:
 * a row is marked removed (deletedAt) only after Meta accepts the delete or
 * reports the post is already gone, so its insight snapshots stay. TikTok posts
 * are left alone.
 */
export async function deleteMetaPostsForProperty(
  propertyId: string,
  platforms: string[] = ["FACEBOOK", "INSTAGRAM"],
): Promise<{ removed: number; failed: number }> {
  const { pageAccessToken, apiVersion } = config.meta
  let removed = 0
  let failed = 0
  let posts: Array<{ id: string; platform: string; postId: string }> = []
  try {
    posts = await prisma.metaPost.findMany({
      where: { propertyId, deletedAt: null, platform: { in: platforms.filter((p) => p === "FACEBOOK" || p === "INSTAGRAM") } },
      select: { id: true, platform: true, postId: true },
    })
  } catch (error) {
    console.error("[META]", "Load posts to delete failed:", error instanceof Error ? error.message : error)
    return { removed: 0, failed: 0 }
  }
  for (const post of posts) {
    let gone = false
    if (!pageAccessToken) {
      // Nothing can be removed at Meta without a token; keep the row.
      failed += 1
      continue
    }
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 15000)
    try {
      const url = `${GRAPH_BASE}/${apiVersion}/${encodeURIComponent(post.postId)}?access_token=${encodeURIComponent(pageAccessToken)}`
      const res = await fetch(url, { method: "DELETE", signal: controller.signal })
      const text = await res.text()
      let data: Record<string, unknown> = {}
      try { data = JSON.parse(text) } catch {}
      const err = data.error as { code?: number; message?: string } | undefined
      // 100/803 (object does not exist) means the post is already gone.
      if (res.ok && !err) gone = true
      else if (err && (err.code === 100 || err.code === 803)) gone = true
      else console.warn("[META]", "Delete post failed:", post.platform, post.postId, res.status, err?.message ?? "no detail")
    } catch (error) {
      console.warn("[META]", "Delete post error:", post.platform, post.postId, error instanceof Error ? error.message : error)
    } finally {
      clearTimeout(t)
    }
    if (gone) {
      try {
        await prisma.metaPost.update({ where: { id: post.id }, data: { deletedAt: new Date() } })
        removed += 1
      } catch {
        failed += 1
      }
    } else {
      failed += 1
    }
  }
  return { removed, failed }
}

/**
 * Delete one stored post from its platform and mark it removed. Used to take
 * back a single wrong post without touching the other posts of the listing.
 */
export async function deleteMetaPostRecord(id: string): Promise<{ ok: boolean; gone?: boolean; code?: string; message?: string }> {
  const post = await prisma.metaPost.findUnique({
    where: { id },
    select: { id: true, platform: true, postId: true, deletedAt: true },
  })
  if (!post) return { ok: false, code: "NOT_FOUND", message: "Post not found" }
  if (post.deletedAt) return { ok: true, gone: true, message: "Post was already removed" }

  if (post.platform === "TIKTOK") {
    const result = await deleteTikTokPost(post.postId)
    if (!result.gone) return { ok: false, gone: false, message: result.message || "TikTok delete failed" }
  } else {
    const { pageAccessToken, apiVersion } = config.meta
    if (!pageAccessToken) return { ok: false, message: "Meta token is not configured" }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const url = `${GRAPH_BASE}/${apiVersion}/${encodeURIComponent(post.postId)}?access_token=${encodeURIComponent(pageAccessToken)}`
      const res = await fetch(url, { method: "DELETE", signal: controller.signal })
      const text = await res.text()
      let data: Record<string, unknown> = {}
      try { data = JSON.parse(text) } catch {}
      const err = data.error as { code?: number; message?: string } | undefined
      // 100/803 (object does not exist) means the post is already gone.
      const gone = res.ok && !err ? true : Boolean(err && (err.code === 100 || err.code === 803))
      if (!gone) return { ok: false, gone: false, message: err?.message || `Meta delete failed (HTTP ${res.status})` }
    } catch (error) {
      return { ok: false, gone: false, message: error instanceof Error ? error.message : "Meta delete failed" }
    } finally {
      clearTimeout(timer)
    }
  }

  await prisma.metaPost.update({ where: { id: post.id }, data: { deletedAt: new Date() } })
  return { ok: true, gone: true, message: "Removed from the platform" }
}

/**
 * Facebook Page post text can be edited in place. Instagram captions cannot be
 * edited through the API, so only Facebook is updated here.
 */
export async function updateFacebookPostMessage(propertyId: string, property: MetaListing): Promise<void> {
  const { pageAccessToken, apiVersion } = config.meta
  if (!pageAccessToken) return
  let posts: Array<{ postId: string }> = []
  try {
    posts = await prisma.metaPost.findMany({
      where: { propertyId, platform: "FACEBOOK", deletedAt: null },
      select: { postId: true },
    })
  } catch {
    return
  }
  if (posts.length === 0) return
  const message = facebookCaption(property)
  for (const post of posts) {
    const res = await postJson(`/${apiVersion}/${encodeURIComponent(post.postId)}`, pageAccessToken, { message })
    if (!res.ok) {
      const detail = (res.data?.error as { message?: string } | undefined)?.message
      console.warn("[META]", "Facebook post update failed:", post.postId, res.status, detail ?? "no detail")
    }
  }
}

// ---------------------------------------------------------------------------
// Token health check
// ---------------------------------------------------------------------------

export interface MetaHealth {
  configured: boolean
  ok: boolean
  checkedAt: string
  expiresAt: number | null
  expiresInDays: number | null
  missingScopes?: string[]
  facebook: { ok: boolean; message: string }
  instagram: { ok: boolean; message: string }
  warning: string | null
}

let cachedHealth: MetaHealth | null = null

export function getCachedMetaHealth(): MetaHealth | null {
  return cachedHealth
}

/** Check token validity and both account IDs against the Graph API. */
export async function checkMetaHealth(): Promise<MetaHealth> {
  const { pageAccessToken, pageId, instagramBusinessAccountId, apiVersion, appId, appSecret } = config.meta
  const checkedAt = new Date().toISOString()
  const health: MetaHealth = {
    configured: Boolean(pageAccessToken && pageId),
    ok: false,
    checkedAt,
    expiresAt: null,
    expiresInDays: null,
    facebook: { ok: false, message: "Not configured" },
    instagram: { ok: false, message: "Not configured" },
    warning: null,
  }
  if (!pageAccessToken || !pageId) {
    health.warning = "Facebook/Instagram posting is not configured (missing token or Page ID)."
    cachedHealth = health
    return health
  }

  // Token expiry via debug_token (needs app id + secret).
  if (appId && appSecret) {
    const res = await getJson(
      `/${apiVersion}/debug_token?input_token=${encodeURIComponent(pageAccessToken)}`,
      `${appId}|${appSecret}`,
    )
    const data = (res.data?.data as { is_valid?: boolean; expires_at?: number } | undefined) ?? {}
    if (data.expires_at) {
      health.expiresAt = data.expires_at
      health.expiresInDays = Math.max(0, Math.floor((data.expires_at * 1000 - Date.now()) / (24 * 60 * 60 * 1000)))
    }
    // Report missing posting scopes so the fix is clear in the admin banner.
    const granted = Array.isArray((data as { scopes?: unknown }).scopes)
      ? ((data as { scopes?: string[] }).scopes ?? [])
      : null
    if (granted) {
      const required = ["pages_manage_posts", "pages_read_engagement", "instagram_basic", "instagram_content_publish"]
      const missing = required.filter((scope) => !granted.includes(scope))
      if (missing.length > 0) {
        health.missingScopes = missing
      }
    }
    if (data.is_valid === false) {
      health.facebook = { ok: false, message: "Page access token is not valid" }
      health.instagram = { ok: false, message: "Page access token is not valid" }
      health.warning = "Meta Page access token is no longer valid. Reconnect the Page token."
      cachedHealth = health
      return health
    }
  }

  // Facebook Page access.
  const pageRes = await getJson(`/${apiVersion}/${encodeURIComponent(pageId)}?fields=id,name`, pageAccessToken)
  if (pageRes.ok && pageRes.data) {
    health.facebook = { ok: true, message: `Connected to ${String(pageRes.data.name ?? pageId)}` }
  } else {
    const detail = (pageRes.data?.error as { message?: string } | undefined)?.message
    health.facebook = { ok: false, message: detail ?? `Page check failed (HTTP ${pageRes.status})` }
  }

  // Instagram business account access.
  if (instagramBusinessAccountId) {
    const igRes = await getJson(
      `/${apiVersion}/${encodeURIComponent(instagramBusinessAccountId)}?fields=id,username`,
      pageAccessToken,
    )
    if (igRes.ok && igRes.data) {
      health.instagram = { ok: true, message: `Connected as @${String(igRes.data.username ?? instagramBusinessAccountId)}` }
    } else {
      const detail = (igRes.data?.error as { message?: string } | undefined)?.message
      const noAccess = /unsupported get request|missing permissions|does not exist/i.test(detail ?? "") || igRes.status === 400
      health.instagram = {
        ok: false,
        message: noAccess
          ? "The Page token cannot read the Instagram account. Reconnect the Facebook Page and grant instagram_basic and instagram_content_publish, and make sure the Instagram Business account is linked to the Page."
          : detail ?? `Instagram check failed (HTTP ${igRes.status})`,
      }
    }
  } else {
    health.instagram = { ok: false, message: "INSTAGRAM_BUSINESS_ACCOUNT_ID is not set" }
  }

  health.ok = health.facebook.ok && health.instagram.ok

  const warnings: string[] = []
  if (health.missingScopes && health.missingScopes.length > 0) {
    warnings.push(`Meta token is missing permissions: ${health.missingScopes.join(", ")}. Reconnect the Facebook Page in Meta and grant them.`)
  }
  if (!health.facebook.ok) warnings.push(`Facebook: ${health.facebook.message}`)
  if (!health.instagram.ok) warnings.push(`Instagram: ${health.instagram.message}`)
  if (health.expiresInDays !== null && health.expiresInDays <= 7) {
    warnings.push(
      health.expiresInDays <= 0
        ? "Meta Page access token expires today."
        : `Meta Page access token expires in ${health.expiresInDays} day${health.expiresInDays === 1 ? "" : "s"}.`,
    )
  }
  health.warning = warnings.length > 0 ? warnings.join(" ") : null
  cachedHealth = health
  return health
}

/** Return the cached result when it is fresh (10 minutes), else run a check. */
export async function getMetaHealth(maxAgeMs = 10 * 60 * 1000): Promise<MetaHealth> {
  if (cachedHealth && Date.now() - new Date(cachedHealth.checkedAt).getTime() < maxAgeMs) {
    return cachedHealth
  }
  return checkMetaHealth()
}

let healthTimer: NodeJS.Timeout | null = null

/** Periodic token check every 6 hours; logs a warning when it fails. */
export function startMetaHealthCheck(): void {
  if (healthTimer) return
  const run = () => {
    void checkMetaHealth()
      .then((health) => {
        if (health.warning) {
          console.warn("[META/HEALTH]", health.warning)
          void sendSocialAlert({
            key: "meta_health",
            subject: "Meta connection warning",
            lines: [health.warning],
            cooldownMs: 12 * 60 * 60 * 1000,
          })
        } else console.log("[META/HEALTH]", "Token and accounts OK")
      })
      .catch((error) => console.error("[META/HEALTH]", "Check failed:", error instanceof Error ? error.message : error))
  }
  const initial = setTimeout(run, 60000)
  initial.unref?.()
  healthTimer = setInterval(run, 6 * 60 * 60 * 1000)
  healthTimer.unref?.()
}
