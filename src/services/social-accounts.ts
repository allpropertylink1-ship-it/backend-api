import { config } from "../config"
import { prisma } from "../lib/prisma"

/**
 * Connected social accounts. Tokens saved by the admin connect flow live in
 * the social_accounts table. A saved row replaces the values in the server
 * environment, so reconnecting from the admin panel does not need a redeploy.
 */

const GRAPH_BASE = "https://graph.facebook.com"

export const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "pages_manage_engagement",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "business_management",
  // Paid ads (Ads Manager and posting boosts).
  "ads_read",
  "ads_management",
].join(",")

export interface MetaAccountStatus {
  connected: boolean
  pageId: string | null
  pageName: string | null
  instagramId: string | null
  instagramUsername: string | null
  scopes: string | null
  updatedAt: string | null
}

interface MetaExtra {
  pageName?: string
  igId?: string
  igUsername?: string
  /** Long-lived user token with ads permissions, saved by the connect flow. */
  userToken?: string | null
}

/** Load the saved Meta Page token into runtime config. Env values stay as fallback. */
export async function applySavedMetaAccount(): Promise<MetaAccountStatus | null> {
  try {
    const row = await prisma.socialAccount.findUnique({ where: { platform: "FACEBOOK" } })
    if (!row) return null
    if (row.accessToken) {
      config.meta.pageAccessToken = row.accessToken
      if (row.accountId) config.meta.pageId = row.accountId
      const extra = (row.extra ?? {}) as MetaExtra
      if (extra.igId) config.meta.instagramBusinessAccountId = extra.igId
      // A user token with ads_read / ads_management replaces the env ads token.
      if (extra.userToken) config.meta.systemUserAccessToken = extra.userToken
    }
    return {
      connected: Boolean(row.accessToken && row.accountId),
      pageId: row.accountId,
      pageName: ((row.extra ?? {}) as MetaExtra).pageName ?? row.accountName ?? null,
      instagramId: ((row.extra ?? {}) as MetaExtra).igId ?? null,
      instagramUsername: ((row.extra ?? {}) as MetaExtra).igUsername ?? null,
      scopes: row.scopes,
      updatedAt: row.updatedAt.toISOString(),
    }
  } catch (error) {
    console.error("[SOCIAL/ACCOUNTS]", "Load Meta account failed:", error instanceof Error ? error.message : error)
    return null
  }
}

export async function getMetaAccountStatus(): Promise<MetaAccountStatus | null> {
  try {
    const row = await prisma.socialAccount.findUnique({ where: { platform: "FACEBOOK" } })
    if (!row) return null
    const extra = (row.extra ?? {}) as MetaExtra
    return {
      connected: Boolean(row.accessToken && row.accountId),
      pageId: row.accountId,
      pageName: extra.pageName ?? row.accountName ?? null,
      instagramId: extra.igId ?? null,
      instagramUsername: extra.igUsername ?? null,
      scopes: row.scopes,
      updatedAt: row.updatedAt.toISOString(),
    }
  } catch {
    return null
  }
}

/** Facebook login URL the admin opens to reconnect the Page. */
export { metaRedirectUri }

export function buildMetaConnectUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.meta.appId,
    redirect_uri: metaRedirectUri(),
    state,
    scope: META_SCOPES,
    response_type: "code",
  })
  return `https://www.facebook.com/${config.meta.apiVersion}/dialog/oauth?${params.toString()}`
}

function metaRedirectUri(): string {
  return `${(process.env.BACKEND_PUBLIC_URL || "https://api.allpropertylink.co.ke").replace(/\/+$/, "")}/api/admin/social/meta/callback`
}

async function graphGet(path: string): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(`${GRAPH_BASE}${path}`, { signal: controller.signal })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const err = (json.error as { message?: string } | undefined)?.message
    return { ok: res.ok && !err, status: res.status, data: json }
  } catch {
    return { ok: false, status: 0, data: {} }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Trade the Facebook login code for a long-lived Page token, find the linked
 * Instagram business account, and save everything to social_accounts.
 */
export async function exchangeMetaCode(code: string): Promise<{
  ok: boolean
  pageName?: string
  instagramUsername?: string
  error?: string
}> {
  const { appId, appSecret, apiVersion } = config.meta
  if (!appId || !appSecret) return { ok: false, error: "META_APP_ID / META_APP_SECRET are not set" }
  const redirectUri = metaRedirectUri()

  const shortRes = await graphGet(
    `/${apiVersion}/oauth/access_token?client_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${encodeURIComponent(appSecret)}&code=${encodeURIComponent(code)}`,
  )
  const shortToken = String(shortRes.data.access_token ?? "")
  if (!shortRes.ok || !shortToken) {
    return { ok: false, error: `Facebook login failed${shortRes.data.error ? `: ${String((shortRes.data.error as { message?: string }).message ?? "")}` : ` (HTTP ${shortRes.status})`}` }
  }

  const longRes = await graphGet(
    `/${apiVersion}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(shortToken)}`,
  )
  const userToken = String(longRes.data.access_token ?? "") || shortToken

  const pagesRes = await graphGet(
    `/${apiVersion}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(userToken)}`,
  )
  if (!pagesRes.ok) {
    const detail = (pagesRes.data.error as { message?: string } | undefined)?.message
    return { ok: false, error: detail || `Could not list Facebook Pages (HTTP ${pagesRes.status})` }
  }
  const pages = (Array.isArray(pagesRes.data.data) ? pagesRes.data.data : []) as Array<{
    id?: string
    name?: string
    access_token?: string
    instagram_business_account?: { id?: string; username?: string }
  }>
  if (pages.length === 0) {
    return { ok: false, error: "No Facebook Page found for this login. Use an account that manages the Page." }
  }
  const page = pages.find((p) => p.id === config.meta.pageId) || pages[0]
  if (!page.id) return { ok: false, error: "Facebook did not return a Page ID" }

  let pageToken = page.access_token || ""
  if (!pageToken) {
    const tokenRes = await graphGet(`/${apiVersion}/${page.id}?fields=access_token&access_token=${encodeURIComponent(userToken)}`)
    pageToken = String(tokenRes.data.access_token ?? "")
  }
  if (!pageToken) return { ok: false, error: "Could not get a Page access token. Check the pages_show_list and pages_manage_posts permissions." }

  let igId = page.instagram_business_account?.id ?? ""
  let igUsername = page.instagram_business_account?.username ?? ""
  if (!igId) {
    const igRes = await graphGet(`/${apiVersion}/${page.id}?fields=instagram_business_account{id,username}&access_token=${encodeURIComponent(pageToken)}`)
    const ig = igRes.data.instagram_business_account as { id?: string; username?: string } | undefined
    igId = ig?.id ?? ""
    igUsername = ig?.username ?? ""
  }

  await prisma.socialAccount.upsert({
    where: { platform: "FACEBOOK" },
    create: {
      platform: "FACEBOOK",
      accountId: page.id,
      accountName: page.name ?? null,
      accessToken: pageToken,
      scopes: META_SCOPES,
      extra: { pageName: page.name ?? null, igId: igId || null, igUsername: igUsername || null, userToken },
    },
    update: {
      accountId: page.id,
      accountName: page.name ?? null,
      accessToken: pageToken,
      scopes: META_SCOPES,
      extra: { pageName: page.name ?? null, igId: igId || null, igUsername: igUsername || null, userToken },
    },
  })

  config.meta.pageAccessToken = pageToken
  config.meta.pageId = page.id
  if (igId) config.meta.instagramBusinessAccountId = igId
  // The user token carries ads_read / ads_management for the Ads Manager.
  if (userToken) config.meta.systemUserAccessToken = userToken

  return { ok: true, pageName: page.name, instagramUsername: igUsername || undefined }
}
