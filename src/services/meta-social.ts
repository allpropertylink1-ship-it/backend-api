import { config } from "../config"
import { prisma } from "../lib/prisma"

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

function listingUrl(property: { city: string; slug: string }): string {
  return `${config.frontendUrl.replace(/\/+$/, "")}/properties/${String(property.city)
    .toLowerCase()
    .replace(/\s+/g, "-")}/${property.slug}`
}

async function postJson(
  path: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number }> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 10000)
  // The Graph API needs the credential on every call; without it the request
  // goes out unauthenticated and fails with "An access token is required".
  const url = `${GRAPH_BASE}${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(accessToken)}`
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
      return { ok: false, status: res.status }
    }
    return { ok: res.ok && !data.error, data, status: res.status }
  } catch {
    return { ok: false, status: 0 }
  } finally {
    clearTimeout(t)
  }
}

async function persistMetaPost(entry: {
  propertyId: string
  platform: "FACEBOOK" | "INSTAGRAM"
  postId: string
  postUrl?: string
}): Promise<void> {
  try {
    await prisma.metaPost.create({
      data: {
        propertyId: entry.propertyId,
        platform: entry.platform,
        postId: entry.postId,
        postUrl: entry.postUrl ?? null,
      },
    })
  } catch (error) {
    console.error("[META]", "Failed to persist meta post:", error instanceof Error ? error.message : error)
  }
}

async function postToFacebook(property: {
  id: string
  title: string
  description: string
  city: string
  slug: string
  coverImage?: string | null
  images?: string | string[] | null
}): Promise<MetaPostResult> {
  const { pageAccessToken, pageId, apiVersion } = config.meta
  if (!pageAccessToken || !pageId) {
    return {
      platform: "FACEBOOK",
      ok: false,
      code: "NO_TOKEN",
      message: "META_PAGE_ACCESS_TOKEN / META_PAGE_ID not configured — organic Facebook posting skipped",
    }
  }

  const message = `${property.title}\n\n${property.description.slice(0, 200)}${property.description.length > 200 ? "…" : ""}\n\nView listing: ${listingUrl(property)}`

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
      link: listingUrl(property),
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

async function postToInstagram(property: {
  id: string
  title: string
  description: string
  city: string
  slug: string
  coverImage?: string | null
  images?: string | string[] | null
}): Promise<MetaPostResult> {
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

  const caption = `${property.title}\n\n${property.description.slice(0, 180)}${property.description.length > 180 ? "…" : ""}\n\nLink in bio: ${listingUrl(property)}`

  // For single image, use simple flow
  if (allImages.length === 1) {
    const container = await postJson(
      `/${apiVersion}/${instagramBusinessAccountId}/media`,
      pageAccessToken,
      {
        image_url: allImages[0],
        caption,
      },
    )
    if (!container.ok || !container.data) {
      return {
        platform: "INSTAGRAM",
        ok: false,
        code: `HTTP_${container.status}`,
        message: "Instagram media container creation failed",
      }
    }

    const creationId = String(container.data.id)
    const published = await postJson(
      `/${apiVersion}/${instagramBusinessAccountId}/media_publish`,
      pageAccessToken,
      { creation_id: creationId },
    )
    if (!published.ok || !published.data) {
      return {
        platform: "INSTAGRAM",
        ok: false,
        code: `HTTP_${published.status}`,
        message: "Instagram media publish failed",
      }
    }

    const postId = String(published.data.id)
    const postUrl = `https://www.instagram.com/p/${postId}`
    await persistMetaPost({ propertyId: property.id, platform: "INSTAGRAM", postId, postUrl })
    console.log("[META]", "Posted to Instagram (single):", postId)
    return { platform: "INSTAGRAM", ok: true, code: "OK", message: "Posted to Instagram", postId, postUrl }
  }

  // For multiple images: create carousel
  // Step 1: create child containers for each image
  const childIds: string[] = []
  for (const imageUrl of allImages) {
    const child = await postJson(
      `/${apiVersion}/${instagramBusinessAccountId}/media`,
      pageAccessToken,
      {
        image_url: imageUrl,
        is_carousel_item: true,
      },
    )
    if (!child.ok || !child.data) {
      const detail = (child.data?.error as { message?: string } | undefined)?.message
      console.error("[META]", "Instagram carousel item creation failed:", child.status, detail ?? "no error detail")
      // Continue with other images
      continue
    }
    childIds.push(String(child.data.id))
  }

  if (childIds.length === 0) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_CAROUSEL_ITEMS",
      message: "Failed to create any carousel items for Instagram",
    }
  }

  // Step 2: create parent carousel container
  const parent = await postJson(
    `/${apiVersion}/${instagramBusinessAccountId}/media`,
    pageAccessToken,
    {
      media_type: "CAROUSEL",
      children: childIds,
      caption,
    },
  )
  if (!parent.ok || !parent.data) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: `HTTP_${parent.status}`,
      message: "Instagram carousel container creation failed",
    }
  }

  const creationId = String(parent.data.id)

  // Step 3: publish the carousel
  const published = await postJson(
    `/${apiVersion}/${instagramBusinessAccountId}/media_publish`,
    pageAccessToken,
    { creation_id: creationId },
  )
  if (!published.ok || !published.data) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: `HTTP_${published.status}`,
      message: "Instagram carousel publish failed",
    }
  }

  const postId = String(published.data.id)
  const postUrl = `https://www.instagram.com/p/${postId}`
  await persistMetaPost({ propertyId: property.id, platform: "INSTAGRAM", postId, postUrl })
  console.log("[META]", "Posted to Instagram (carousel):", postId, `(${childIds.length} images)`)
  return { platform: "INSTAGRAM", ok: true, code: "OK", message: "Posted to Instagram", postId, postUrl }
}

/**
 * Post a listing organically to Facebook Page and/or Instagram.
 * Fire-and-safe: never throws; results are returned so callers can log them.
 */
export async function shareListingToMeta(
  property: {
    id: string
    title: string
    description: string
    city: string
    slug: string
    coverImage?: string | null
    images?: string | string[] | null
  },
  platforms: ("FACEBOOK" | "INSTAGRAM")[],
): Promise<MetaPostResult[]> {
  if (platforms.length === 0) return []

  const results: MetaPostResult[] = []

  if (platforms.includes("FACEBOOK")) {
    results.push(await postToFacebook(property))
  }
  if (platforms.includes("INSTAGRAM")) {
    results.push(await postToInstagram(property))
  }

  return results
}

/**
 * Post a listing organically to both Facebook and Instagram (best-effort).
 * Returns the combined results.
 */
export async function shareListingToMetaAll(
  property: {
    id: string
    title: string
    description: string
    city: string
    slug: string
    coverImage?: string | null
    images?: string | string[] | null
  },
): Promise<MetaPostResult[]> {
  return shareListingToMeta(property, ["FACEBOOK", "INSTAGRAM"])
}
