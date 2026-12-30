import fs from "fs"
import path from "path"
import { config } from "../config"
import { prisma } from "../lib/prisma"

/**
 * TikTok organic posting — free, via the Content Posting API.
 *
 * A listing becomes a photo carousel (up to 35 photos) posted directly to the
 * signed-in TikTok account. Photos are pulled by TikTok from our own domain, so
 * that domain must be verified in the TikTok app (DNS TXT record).
 *
 * Two TikTok rules differ from Meta and drive this file:
 *  1. Tokens expire. The access token lives 24 hours, the refresh token 1 year,
 *     and a refresh usually returns a NEW refresh token. So the token pair is
 *     kept in a JSON file on disk (outside the web root) and refreshed by us.
 *  2. TikTok does not follow redirects when it pulls a photo. We therefore use
 *     the "www" host, which answers 200; the bare domain answers 308.
 *
 * Everything is best-effort: a failed TikTok post never fails the listing.
 */

const TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/"
const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/"
const SCOPES = "user.info.basic,video.publish,video.list"

export interface TikTokPostResult {
  platform: "TIKTOK"
  ok: boolean
  code: string
  message: string
  postId?: string
  postUrl?: string
}

interface TokenState {
  openId?: string
  accessToken: string
  refreshToken: string
  accessExpiresAt: number
  refreshExpiresAt: number
  scope?: string
  updatedAt: string
}

function tokenPath(): string {
  return config.tiktok.tokenFile || path.join(process.cwd(), ".tiktok-auth.json")
}

function readTokenState(): TokenState | null {
  try {
    const raw = fs.readFileSync(tokenPath(), "utf8")
    const parsed = JSON.parse(raw) as TokenState
    if (!parsed || !parsed.accessToken || !parsed.refreshToken) return null
    return parsed
  } catch {
    return null
  }
}

function writeTokenState(state: TokenState): void {
  const file = tokenPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(state, null, 2), { encoding: "utf8", mode: 0o600 })
}

/** True when the app keys exist and a usable token pair is on disk. */
export function isTikTokConfigured(): boolean {
  return Boolean(config.tiktok.clientKey && config.tiktok.clientSecret && readTokenState())
}

export function tiktokConnectionStatus(): {
  configured: boolean
  connected: boolean
  openId?: string
  accessExpiresAt?: string
  refreshExpiresAt?: string
} {
  const configured = Boolean(config.tiktok.clientKey && config.tiktok.clientSecret)
  const state = readTokenState()
  return {
    configured,
    connected: Boolean(state),
    openId: state?.openId,
    accessExpiresAt: state ? new Date(state.accessExpiresAt).toISOString() : undefined,
    refreshExpiresAt: state ? new Date(state.refreshExpiresAt).toISOString() : undefined,
  }
}

function mapTokenResponse(data: Record<string, unknown>, previous?: TokenState | null): TokenState {
  const now = Date.now()
  const expiresIn = Number(data.expires_in ?? 86400)
  const refreshExpiresIn = Number(data.refresh_expires_in ?? 31536000)
  return {
    openId: String(data.open_id ?? previous?.openId ?? ""),
    accessToken: String(data.access_token ?? ""),
    refreshToken: String(data.refresh_token ?? previous?.refreshToken ?? ""),
    accessExpiresAt: now + expiresIn * 1000,
    refreshExpiresAt: now + refreshExpiresIn * 1000,
    scope: String(data.scope ?? previous?.scope ?? ""),
    updatedAt: new Date(now).toISOString(),
  }
}

async function tokenRequest(body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({ client_key: config.tiktok.clientKey, client_secret: config.tiktok.clientSecret, ...body }).toString(),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || json.error) {
    const detail =
      (json.error_description as string | undefined) ||
      (json.error as string | undefined) ||
      `HTTP_${res.status}`
    throw new Error(`TikTok token request failed: ${detail}`)
  }
  return json
}

/** URL the admin opens once to approve the app. */
export function buildAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_key: config.tiktok.clientKey,
    scope: SCOPES,
    response_type: "code",
    redirect_uri: config.tiktok.redirectUri,
    state,
  })
  return `${AUTHORIZE_URL}?${params.toString()}`
}

/** One-time step: trade the authorization code for a token pair. */
export async function exchangeTikTokCode(code: string): Promise<TokenState> {
  const data = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: config.tiktok.redirectUri })
  const state = mapTokenResponse(data)
  writeTokenState(state)
  console.log("[TIKTOK]", "Connected account, token saved")
  return state
}

/** Returns a valid access token, refreshing it first when it is about to expire. */
async function getAccessToken(): Promise<string | null> {
  const state = readTokenState()
  if (!state) return null
  if (state.accessExpiresAt - Date.now() > 60_000) return state.accessToken

  if (state.refreshExpiresAt < Date.now()) {
    console.error("[TIKTOK]", "Refresh token expired — reconnect the account in the admin panel")
    return null
  }
  const data = await tokenRequest({ grant_type: "refresh_token", refresh_token: state.refreshToken })
  const next = mapTokenResponse(data, state)
  writeTokenState(next)
  console.log("[TIKTOK]", "Access token refreshed")
  return next.accessToken
}

async function apiPost(
  endpoint: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 20000)
  try {
    const res = await fetch(`${config.tiktok.apiBase}${endpoint}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const errorCode = (json.error as { code?: string } | undefined)?.code
    const ok = res.ok && (!errorCode || errorCode === "ok")
    return { ok, status: res.status, data: json }
  } catch (error) {
    console.error("[TIKTOK]", "Request failed:", endpoint, error instanceof Error ? error.message : error)
    return { ok: false, status: 0, data: {} }
  } finally {
    clearTimeout(t)
  }
}

function listingUrl(property: { city: string; slug: string }): string {
  return `${config.frontendUrl.replace(/\/+$/, "")}/properties/${String(property.city)
    .toLowerCase()
    .replace(/\s+/g, "-")}/${property.slug}`
}

/**
 * TikTok refuses redirects, so a stored "/uploads/..." path or a bare-domain
 * URL must be turned into a direct URL on the verified host.
 */
function tiktokMediaUrl(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") return null
  const raw = value.trim()
  if (!raw) return null
  const result = new URL(/^https?:\/\//i.test(raw) ? raw : `${config.frontendUrl.replace(/\/+$/, "")}/${raw.replace(/^\/+/, "")}`)
  result.protocol = "https:"
  if (/(^|\.)allpropertylink\.(com|co\.ke)$/i.test(result.hostname)) {
    result.hostname = config.tiktok.mediaHost
  }
  return result.toString()
}

function collectImages(property: { coverImage?: string | null; images?: string | string[] | null }): string[] {
  const out: string[] = []
  const cover = tiktokMediaUrl(property.coverImage)
  if (cover) out.push(cover)
  const extra = Array.isArray(property.images) ? property.images : []
  for (const img of extra) {
    const url = tiktokMediaUrl(img)
    if (url && !out.includes(url)) out.push(url)
  }
  return out.slice(0, 35)
}

async function persistTikTokPost(entry: { propertyId?: string; socialPostId?: string; postId: string; postUrl?: string }): Promise<void> {
  try {
    await prisma.metaPost.create({
      data: {
        propertyId: entry.propertyId ?? null,
        socialPostId: entry.socialPostId ?? null,
        platform: "TIKTOK",
        postId: entry.postId,
        postUrl: entry.postUrl ?? null,
      },
    })
  } catch (error) {
    console.error("[TIKTOK]", "Failed to persist post:", error instanceof Error ? error.message : error)
  }
}

/** Ask TikTok which privacy levels this account allows; unaudited apps get SELF_ONLY only. */
async function pickPrivacyLevel(accessToken: string): Promise<{ ok: boolean; level: string; message?: string }> {
  const options = config.tiktok.privacyLevel
  const info = await apiPost("/post/publish/creator_info/query/", accessToken, {})
  if (!info.ok) {
    const detail = (info.data.error as { message?: string; code?: string } | undefined)?.message
    return { ok: false, level: options, message: detail ?? `creator_info HTTP_${info.status}` }
  }
  const allowed = ((info.data.data as { privacy_level_options?: string[] } | undefined)?.privacy_level_options) || []
  if (allowed.length === 0) return { ok: true, level: options }
  if (allowed.includes(options)) return { ok: true, level: options }
  // Fall back to the strictest level TikTok offers for this account.
  console.log("[TIKTOK]", "Requested privacy level not allowed, using", allowed[allowed.length - 1])
  return { ok: true, level: allowed[allowed.length - 1] }
}

async function waitForPublish(accessToken: string, publishId: string): Promise<{ ok: boolean; postId?: string; message?: string }> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await new Promise((r) => setTimeout(r, 3000))
    const status = await apiPost("/post/publish/status/fetch/", accessToken, { publish_id: publishId })
    if (!status.ok) {
      const detail = (status.data.error as { message?: string } | undefined)?.message
      return { ok: false, message: detail ?? `status HTTP_${status.status}` }
    }
    const data = (status.data.data as { status?: string; publicaly_available_post_id?: string[]; fail_reason?: string } | undefined) ?? {}
    if (data.status === "PUBLISH_COMPLETE") {
      const published = data.publicaly_available_post_id?.[0]
      return { ok: true, postId: published ?? publishId }
    }
    if (data.status === "FAILED") {
      return { ok: false, message: data.fail_reason ?? "TikTok reports the post failed" }
    }
  }
  return { ok: false, message: "TikTok did not finish processing the post in time" }
}

/**
 * Post a listing to TikTok as a photo carousel. Never throws.
 */
export async function shareListingToTikTok(property: {
  id: string
  title: string
  description: string
  city: string
  slug: string
  coverImage?: string | null
  images?: string | string[] | null
}, captionOverride?: string | null): Promise<TikTokPostResult> {
  try {
    if (!config.tiktok.clientKey || !config.tiktok.clientSecret) {
      return {
        platform: "TIKTOK",
        ok: false,
        code: "NO_KEYS",
        message: "TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET not configured — TikTok posting skipped",
      }
    }
    const accessToken = await getAccessToken()
    if (!accessToken) {
      return {
        platform: "TIKTOK",
        ok: false,
        code: "NOT_CONNECTED",
        message: "TikTok account is not connected — use Connect TikTok in the admin panel",
      }
    }

    const photos = collectImages(property)
    if (photos.length === 0) {
      return { platform: "TIKTOK", ok: false, code: "NO_IMAGE", message: "No images — TikTok photo posts need at least one photo" }
    }

    const privacy = await pickPrivacyLevel(accessToken)
    if (!privacy.ok) {
      return { platform: "TIKTOK", ok: false, code: "CREATOR_INFO", message: `TikTok creator info failed: ${privacy.message}` }
    }

    const custom = (captionOverride || "").trim()
    const title = `${property.title}`.slice(0, 90)
    const description = (custom
      ? `${custom}\n\nView listing: ${listingUrl(property)}`
      : `${property.title}\n\n${property.description.slice(0, 1200)}${
          property.description.length > 1200 ? "…" : ""
        }\n\nView listing: ${listingUrl(property)}`
    ).slice(0, 4000)

    const init = await apiPost("/post/publish/content/init/", accessToken, {
      media_type: "PHOTO",
      post_mode: "DIRECT_POST",
      post_info: {
        title,
        description,
        privacy_level: privacy.level,
        disable_comment: false,
        // Required by TikTok for Direct Post. Our listing is organic content
        // for our own business, not a paid partnership.
        brand_content_toggle: false,
        brand_organic_toggle: true,
        auto_add_music: true,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_cover_index: 0,
        photo_images: photos,
      },
    })

    const publishId = String(((init.data.data as { publish_id?: string } | undefined)?.publish_id) ?? "")
    if (!init.ok || !publishId) {
      const error = init.data.error as { code?: string; message?: string; log_id?: string } | undefined
      console.error("[TIKTOK]", "Photo init failed:", init.status, error?.code, error?.message)
      return {
        platform: "TIKTOK",
        ok: false,
        code: error?.code ?? `HTTP_${init.status}`,
        message: error?.message ? `TikTok post failed: ${error.message}` : "TikTok post failed",
      }
    }

    const done = await waitForPublish(accessToken, publishId)
    if (!done.ok) {
      return { platform: "TIKTOK", ok: false, code: "PUBLISH_FAILED", message: done.message ?? "TikTok publish failed" }
    }

    await persistTikTokPost({ propertyId: property.id, postId: done.postId ?? publishId })
    console.log("[TIKTOK]", "Posted photo carousel:", done.postId ?? publishId, `(${photos.length} photos, ${privacy.level})`)
    return {
      platform: "TIKTOK",
      ok: true,
      code: "OK",
      message: "Posted to TikTok",
      postId: done.postId ?? publishId,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[TIKTOK]", "Share error:", message)
    return { platform: "TIKTOK", ok: false, code: "ERROR", message: `TikTok post failed: ${message}` }
  }
}

/** Post a free social post to TikTok as a photo carousel. Never throws. */
export async function shareContentPostToTikTok(content: {
  id: string
  body: string
  images: string[]
  link?: string | null
}): Promise<TikTokPostResult> {
  try {
    if (!config.tiktok.clientKey || !config.tiktok.clientSecret) {
      return { platform: "TIKTOK", ok: false, code: "NO_KEYS", message: "TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET not configured — TikTok posting skipped" }
    }
    const accessToken = await getAccessToken()
    if (!accessToken) {
      return { platform: "TIKTOK", ok: false, code: "NOT_CONNECTED", message: "TikTok account is not connected — use Connect TikTok in the admin panel" }
    }
    const photos = collectImages({ images: content.images })
    if (photos.length === 0) {
      return { platform: "TIKTOK", ok: false, code: "NO_IMAGE", message: "No images — TikTok photo posts need at least one photo" }
    }
    const privacy = await pickPrivacyLevel(accessToken)
    if (!privacy.ok) {
      return { platform: "TIKTOK", ok: false, code: "CREATOR_INFO", message: `TikTok creator info failed: ${privacy.message}` }
    }
    const body = content.body.trim()
    const title = (body.split("\n")[0] || "All Property Link").slice(0, 90)
    const description = `${body}${content.link ? `\n\nView more: ${content.link}` : ""}`.slice(0, 4000)
    const init = await apiPost("/post/publish/content/init/", accessToken, {
      media_type: "PHOTO",
      post_mode: "DIRECT_POST",
      post_info: {
        title,
        description,
        privacy_level: privacy.level,
        disable_comment: false,
        brand_content_toggle: false,
        brand_organic_toggle: true,
        auto_add_music: true,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_cover_index: 0,
        photo_images: photos,
      },
    })
    const publishId = String(((init.data.data as { publish_id?: string } | undefined)?.publish_id) ?? "")
    if (!init.ok || !publishId) {
      const error = init.data.error as { code?: string; message?: string } | undefined
      return {
        platform: "TIKTOK",
        ok: false,
        code: error?.code ?? `HTTP_${init.status}`,
        message: error?.message ? `TikTok post failed: ${error.message}` : "TikTok post failed",
      }
    }
    const done = await waitForPublish(accessToken, publishId)
    if (!done.ok) {
      return { platform: "TIKTOK", ok: false, code: "PUBLISH_FAILED", message: done.message ?? "TikTok publish failed" }
    }
    await persistTikTokPost({ socialPostId: content.id, postId: done.postId ?? publishId })
    return { platform: "TIKTOK", ok: true, code: "OK", message: "Posted to TikTok", postId: done.postId ?? publishId }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[TIKTOK]", "Content share error:", message)
    return { platform: "TIKTOK", ok: false, code: "ERROR", message: `TikTok post failed: ${message}` }
  }
}

/** True when TikTok keys exist, so the share endpoint can include it. */
export function tiktokReady(): boolean {
  return Boolean(config.tiktok.clientKey && config.tiktok.clientSecret && readTokenState())
}

export interface TikTokPostStats {
  likes: number | null
  comments: number | null
  shares: number | null
  reach: number | null
  saves: number | null
}

/**
 * Read stats for posted TikTok videos (Video Query API, scope `video.list`).
 * TikTok does not return saves or reach, so those stay null.
 * Batches up to 20 IDs per request. Never throws.
 */
export async function getTikTokPostStats(videoIds: string[]): Promise<{
  ok: boolean
  stats: Record<string, TikTokPostStats>
  error?: string
}> {
  const stats: Record<string, TikTokPostStats> = {}
  const ids = videoIds.filter(Boolean)
  if (ids.length === 0) return { ok: true, stats }
  const accessToken = await getAccessToken()
  if (!accessToken) return { ok: false, stats, error: "TikTok account is not connected" }

  let error = ""
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20)
    const res = await apiPost(
      "/video/query/?fields=id,like_count,comment_count,share_count,view_count",
      accessToken,
      { filters: { video_ids: chunk } },
    )
    if (!res.ok) {
      const detail = res.data.error as { code?: string; message?: string } | undefined
      error = detail?.message || detail?.code || `TikTok video query failed (HTTP ${res.status})`
      continue
    }
    const videos = ((res.data.data as { videos?: Array<Record<string, unknown>> } | undefined)?.videos) || []
    for (const video of videos) {
      const id = String(video.id ?? "")
      if (!id) continue
      const read = (v: unknown): number | null => {
        if (v == null) return null
        const n = Number(v)
        return Number.isFinite(n) ? Math.round(n) : null
      }
      stats[id] = {
        likes: read(video.like_count),
        comments: read(video.comment_count),
        shares: read(video.share_count),
        reach: null,
        saves: null,
      }
    }
  }
  return { ok: !error, stats, error: error || undefined }
}
