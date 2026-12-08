import { config } from "../config"
import { prisma } from "../lib/prisma"

/**
 * Meta organic posting — free, via the Graph API.
 *
 * Facebook Page: POST /{page-id}/feed  (message + link + picture)
 * Instagram: two-step — POST /{ig-account-id}/media (container) then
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

  // Facebook refuses `picture` together with `link` unless the Page owns the
  // link's domain ("Only owners of the URL have the ability to specify the
  // picture…"), so a listing with a cover image is published as a photo post
  // and the listing link travels inside the caption.
  const picture = absoluteMediaUrl(property.coverImage)
  const path = picture ? `/${apiVersion}/${pageId}/photos` : `/${apiVersion}/${pageId}/feed`
  const body: Record<string, unknown> = picture
    ? { url: picture, caption: message, published: true }
    : { message, link: listingUrl(property) }

  const result = await postJson(path, pageAccessToken, body)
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
  console.log("[META]", "Posted to Facebook Page:", postId)
  return { platform: "FACEBOOK", ok: true, code: "OK", message: "Posted to Facebook", postId, postUrl }
}

async function postToInstagram(property: {
  id: string
  title: string
  description: string
  city: string
  slug: string
  coverImage?: string | null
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

  const imageUrl = absoluteMediaUrl(property.coverImage)
  if (!imageUrl) {
    return {
      platform: "INSTAGRAM",
      ok: false,
      code: "NO_IMAGE",
      message: "No cover image — Instagram posts require a photo",
    }
  }

  const caption = `${property.title}\n\n${property.description.slice(0, 180)}${property.description.length > 180 ? "…" : ""}\n\nLink in bio: ${listingUrl(property)}`

  // Step 1: create media container
  const container = await postJson(
    `/${apiVersion}/${instagramBusinessAccountId}/media`,
    pageAccessToken,
    {
      image_url: imageUrl,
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

  // Step 2: publish the container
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
  console.log("[META]", "Posted to Instagram:", postId)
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
  },
): Promise<MetaPostResult[]> {
  return shareListingToMeta(property, ["FACEBOOK", "INSTAGRAM"])
}
