import { config } from "../config"

/**
 * Meta paid ads — Meta Marketing API.
 *
 * This is a SEPARATE setup from organic posting (meta-social.ts).
 * Paid ads require:
 *   1. A Meta Business Manager (business.facebook.com)
 *   2. An ad account with a payment method
 *   3. A Meta app with `ads_management` permission (app review required)
 *   4. A system user access token (never expires unless rotated)
 *   5. For housing/real-estate ads: likely "Special Ad Category" in some countries,
 *      which restricts targeting (age, gender, zip code, etc.)
 *
 * All functions return a result object; failures never throw so the admin
 * flow is never blocked by ads setup.
 */

const GRAPH_BASE = "https://graph.facebook.com"

export interface MetaAdsResult {
  ok: boolean
  code: string
  message: string
  campaignId?: string
  adSetId?: string
  adId?: string
  adCreativeId?: string
}

export interface MetaAdsStatus {
  configured: boolean
  message: string
  missing: string[]
}

export interface CampaignInsights {
  spend: number
  impressions: number
  clicks: number
  reach: number
  ctr: number
  cpc: number
  cpm: number
}

export interface AdCampaign {
  id: string
  name: string
  status: string
  effectiveStatus: string
  objective: string
  dailyBudget: number | null
  lifetimeBudget: number | null
  createdTime: string | null
  startTime: string | null
  stopTime: string | null
  insights: CampaignInsights
}

export interface AdAccountInfo {
  id: string
  name: string
  currency: string
  accountStatus: number | null
  amountSpent: number | null
}

export interface DailyInsight {
  date: string
  spend: number
  impressions: number
  clicks: number
  reach: number
  ctr: number
  cpc: number
}

export const AD_DATE_PRESETS = ["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month"] as const
export type AdDatePreset = (typeof AD_DATE_PRESETS)[number]

export const SPECIAL_AD_CATEGORIES = ["NONE", "HOUSING", "EMPLOYMENT", "CREDIT", "SOCIAL_ISSUES_ELECTIONS_POLITICS"] as const
export type SpecialAdCategory = (typeof SPECIAL_AD_CATEGORIES)[number]

function headers(token: string): Record<string, string> {
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
}

function errorDetail(data: Record<string, unknown> | undefined): string {
  const err = data?.error as { message?: string } | undefined
  return err?.message ? String(err.message) : ""
}

function adAccountPath(): string {
  return `act_${config.meta.adAccountId.replace(/^act_/, "")}`
}

function absoluteMediaUrl(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") return null
  const raw = value.trim()
  if (!raw) return null
  if (/^https?:\/\//i.test(raw)) return raw
  if (raw.startsWith("//")) return `https:${raw}`
  return `${config.frontendUrl.replace(/\/+$/, "")}/${raw.replace(/^\/+/, "")}`
}

async function postJson(
  path: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number }> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(`${GRAPH_BASE}${path}`, {
      method: "POST",
      headers: headers(accessToken),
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

async function getJson(
  path: string,
  accessToken: string,
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number }> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 15000)
  try {
    const url = `${GRAPH_BASE}${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(accessToken)}`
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

async function deleteJson(path: string, accessToken: string): Promise<void> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 8000)
  try {
    await fetch(`${GRAPH_BASE}${path}?access_token=${encodeURIComponent(accessToken)}`, {
      method: "DELETE",
      signal: controller.signal,
    })
  } catch {
    // best-effort cleanup
  } finally {
    clearTimeout(t)
  }
}

export function metaAdsStatus(): MetaAdsStatus {
  const { adAccountId, systemUserAccessToken, pageId } = config.meta
  const missing: string[] = []
  if (!adAccountId) missing.push("META_AD_ACCOUNT_ID")
  if (!systemUserAccessToken) missing.push("META_SYSTEM_USER_ACCESS_TOKEN")
  if (!pageId) missing.push("META_PAGE_ID")
  if (missing.length > 0) {
    return {
      configured: false,
      missing,
      message:
        "Meta paid ads not configured — set META_AD_ACCOUNT_ID, META_SYSTEM_USER_ACCESS_TOKEN and META_PAGE_ID in the backend .env, and give the token ads_management permission.",
    }
  }
  return { configured: true, missing: [], message: "Meta ads connected" }
}

export function normalizeDatePreset(value: unknown): AdDatePreset {
  return (AD_DATE_PRESETS as readonly string[]).includes(String(value)) ? (value as AdDatePreset) : "last_7d"
}

export function normalizeSpecialAdCategory(value: unknown): SpecialAdCategory {
  return (SPECIAL_AD_CATEGORIES as readonly string[]).includes(String(value))
    ? (value as SpecialAdCategory)
    : "NONE"
}

function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""))
  return Number.isFinite(n) ? n : 0
}

function parseInsights(raw: unknown): CampaignInsights {
  const first = Array.isArray(raw) ? (raw[0] as Record<string, unknown> | undefined) : undefined
  return {
    spend: toNumber(first?.spend),
    impressions: toNumber(first?.impressions),
    clicks: toNumber(first?.clicks),
    reach: toNumber(first?.reach),
    ctr: toNumber(first?.ctr),
    cpc: toNumber(first?.cpc),
    cpm: toNumber(first?.cpm),
  }
}

export async function getAdAccountInfo(): Promise<{ ok: boolean; account?: AdAccountInfo; error?: string }> {
  const { systemUserAccessToken, apiVersion } = config.meta
  if (!metaAdsStatus().configured) return { ok: false, error: "Meta ads not configured" }
  const res = await getJson(`/${apiVersion}/${adAccountPath()}?fields=name,currency,account_status,amount_spent`, systemUserAccessToken)
  if (!res.ok || !res.data) {
    return { ok: false, error: errorDetail(res.data) || `Meta account request failed (HTTP ${res.status})` }
  }
  const d = res.data
  return {
    ok: true,
    account: {
      id: String(d.id ?? adAccountPath()),
      name: String(d.name ?? "Meta Ad Account"),
      currency: String(d.currency ?? "USD"),
      accountStatus: d.account_status != null ? Number(d.account_status) : null,
      amountSpent: d.amount_spent != null ? Number(d.amount_spent) : null,
    },
  }
}

export async function listCampaigns(
  datePreset: AdDatePreset,
): Promise<{ ok: boolean; campaigns: AdCampaign[]; error?: string }> {
  const { systemUserAccessToken, apiVersion } = config.meta
  if (!metaAdsStatus().configured) return { ok: false, campaigns: [], error: "Meta ads not configured" }
  const fields = [
    "id",
    "name",
    "status",
    "effective_status",
    "objective",
    "daily_budget",
    "lifetime_budget",
    "created_time",
    "start_time",
    "stop_time",
    `insights.date_preset(${datePreset}){spend,impressions,clicks,reach,ctr,cpc,cpm}`,
  ].join(",")
  const res = await getJson(
    `/${apiVersion}/${adAccountPath()}/campaigns?fields=${encodeURIComponent(fields)}&limit=100`,
    systemUserAccessToken,
  )
  if (!res.ok || !res.data) {
    return { ok: false, campaigns: [], error: errorDetail(res.data) || `Meta campaigns request failed (HTTP ${res.status})` }
  }
  const rows = Array.isArray(res.data.data) ? (res.data.data as Record<string, unknown>[]) : []
  const campaigns: AdCampaign[] = rows.map((c) => {
    const ins = c.insights as { data?: unknown } | undefined
    return {
      id: String(c.id),
      name: String(c.name ?? ""),
      status: String(c.status ?? ""),
      effectiveStatus: String(c.effective_status ?? c.status ?? ""),
      objective: String(c.objective ?? ""),
      dailyBudget: c.daily_budget != null ? Number(c.daily_budget) : null,
      lifetimeBudget: c.lifetime_budget != null ? Number(c.lifetime_budget) : null,
      createdTime: c.created_time ? String(c.created_time) : null,
      startTime: c.start_time ? String(c.start_time) : null,
      stopTime: c.stop_time ? String(c.stop_time) : null,
      insights: parseInsights(ins?.data),
    }
  })
  return { ok: true, campaigns }
}

export async function getCampaignDailyInsights(
  campaignId: string,
  datePreset: AdDatePreset,
): Promise<{ ok: boolean; series: DailyInsight[]; error?: string }> {
  const { systemUserAccessToken, apiVersion } = config.meta
  if (!metaAdsStatus().configured) return { ok: false, series: [], error: "Meta ads not configured" }
  const res = await getJson(
    `/${apiVersion}/${encodeURIComponent(campaignId)}/insights?date_preset=${datePreset}&time_increment=1&fields=spend,impressions,clicks,reach,ctr,cpc`,
    systemUserAccessToken,
  )
  if (!res.ok || !res.data) {
    return { ok: false, series: [], error: errorDetail(res.data) || `Meta insights request failed (HTTP ${res.status})` }
  }
  const rows = Array.isArray(res.data.data) ? (res.data.data as Record<string, unknown>[]) : []
  const series: DailyInsight[] = rows.map((r) => ({
    date: String(r.date_start ?? ""),
    spend: toNumber(r.spend),
    impressions: toNumber(r.impressions),
    clicks: toNumber(r.clicks),
    reach: toNumber(r.reach),
    ctr: toNumber(r.ctr),
    cpc: toNumber(r.cpc),
  }))
  return { ok: true, series }
}

export async function updateCampaignStatus(
  campaignId: string,
  status: "ACTIVE" | "PAUSED",
): Promise<{ ok: boolean; error?: string }> {
  const { systemUserAccessToken, apiVersion } = config.meta
  if (!metaAdsStatus().configured) return { ok: false, error: "Meta ads not configured" }
  const res = await postJson(
    `/${apiVersion}/${encodeURIComponent(campaignId)}`,
    systemUserAccessToken,
    { status },
  )
  if (!res.ok) return { ok: false, error: errorDetail(res.data) || `Meta update failed (HTTP ${res.status})` }
  return { ok: true }
}

export async function updateCampaignBudget(
  campaignId: string,
  dailyBudgetCents: number,
): Promise<{ ok: boolean; error?: string }> {
  const { systemUserAccessToken, apiVersion } = config.meta
  if (!metaAdsStatus().configured) return { ok: false, error: "Meta ads not configured" }
  const sets = await getJson(
    `/${apiVersion}/${encodeURIComponent(campaignId)}/adsets?fields=id,name&limit=1`,
    systemUserAccessToken,
  )
  if (!sets.ok || !sets.data) {
    return { ok: false, error: errorDetail(sets.data) || `Meta ad set lookup failed (HTTP ${sets.status})` }
  }
  const first = Array.isArray(sets.data.data) ? (sets.data.data[0] as Record<string, unknown> | undefined) : undefined
  if (!first?.id) return { ok: false, error: "This campaign has no ad set to update" }
  const res = await postJson(
    `/${apiVersion}/${String(first.id)}`,
    systemUserAccessToken,
    { daily_budget: dailyBudgetCents },
  )
  if (!res.ok) return { ok: false, error: errorDetail(res.data) || `Meta budget update failed (HTTP ${res.status})` }
  return { ok: true }
}

/**
 * Create a paid campaign + ad set + ad creative + ad for a listing.
 *
 * With `opts.active` the campaign, ad set and ad start ACTIVE right away
 * (used by the admin Ads Manager "Boost" button). Without it they start
 * PAUSED so an admin can review them first in Meta Ads Manager.
 *
 * Special Ad Category: if your ad account is in a country where housing ads
 * are a Special Ad Category, pass specialAdCategory: "HOUSING" and note that
 * detailed targeting (age, gender, zip) is restricted.
 */
export async function createListingAd(
  property: {
    id: string
    title: string
    description: string
    city: string
    slug: string
    coverImage?: string | null
    price?: number | null
    currency?: string
    listingPurpose?: string
  },
  opts?: {
    dailyBudget?: number // cents, e.g. 500 = 5.00 in the ad account currency
    durationDays?: number
    specialAdCategory?: SpecialAdCategory
    active?: boolean
  },
): Promise<MetaAdsResult> {
  const { systemUserAccessToken, apiVersion } = config.meta
  if (!metaAdsStatus().configured) {
    return {
      ok: false,
      code: "NO_TOKEN",
      message: metaAdsStatus().message,
    }
  }

  const active = opts?.active === true
  const startStatus = active ? "ACTIVE" : "PAUSED"
  const specialCategory = normalizeSpecialAdCategory(opts?.specialAdCategory)
  const listingUrl = `${config.frontendUrl.replace(/\/+$/, "")}/properties/${String(property.city)
    .toLowerCase()
    .replace(/\s+/g, "-")}/${property.slug}?utm_source=facebook&utm_medium=paid&utm_campaign=boost`

  // Campaign name carries the listing slug so the Ads Manager page can link
  // the Meta campaign back to the listing without a new database table.
  const campaignName = `APL Boost: ${property.title} [${property.slug}]`

  // --- Step 1: Campaign ---
  const campaignResult = await postJson(
    `/${apiVersion}/${adAccountPath()}/campaigns`,
    systemUserAccessToken,
    {
      name: campaignName,
      objective: "OUTCOME_TRAFFIC",
      status: startStatus,
      special_ad_categories: [specialCategory],
    },
  )
  if (!campaignResult.ok || !campaignResult.data) {
    return {
      ok: false,
      code: `HTTP_${campaignResult.status}`,
      message: `Meta campaign creation failed${errorDetail(campaignResult.data) ? `: ${errorDetail(campaignResult.data)}` : ""}`,
    }
  }
  const campaignId = String(campaignResult.data.id)

  // --- Step 2: Ad Set ---
  const adSetBody: Record<string, unknown> = {
    name: `APL Ad Set: ${property.title}`,
    campaign_id: campaignId,
    daily_budget: opts?.dailyBudget ?? 500,
    billing_event: "IMPRESSIONS",
    optimization_goal: "LINK_CLICKS",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    targeting: {
      geo_locations: { countries: ["KE"] },
      // Special Ad Category restricts age/gender/zips — omit those.
    },
    status: startStatus,
    start_time: new Date().toISOString(),
  }
  if (opts?.durationDays && opts.durationDays > 0) {
    adSetBody.end_time = new Date(Date.now() + opts.durationDays * 24 * 60 * 60 * 1000).toISOString()
  }
  const adSetResult = await postJson(
    `/${apiVersion}/ad_sets`,
    systemUserAccessToken,
    adSetBody,
  )
  if (!adSetResult.ok || !adSetResult.data) {
    await deleteJson(`/${apiVersion}/${campaignId}`, systemUserAccessToken)
    return {
      ok: false,
      code: `HTTP_${adSetResult.status}`,
      message: `Meta ad set creation failed${errorDetail(adSetResult.data) ? `: ${errorDetail(adSetResult.data)}` : ""}`,
      campaignId,
    }
  }
  const adSetId = String(adSetResult.data.id)

  // --- Step 3: Ad Creative ---
  const picture = absoluteMediaUrl(property.coverImage)
  const linkData: Record<string, unknown> = {
    message: `Check out this ${property.listingPurpose ?? "property"} in ${property.city}`,
    link: listingUrl,
    description: (property.description ?? "").slice(0, 125),
    call_to_action: { type: "LEARN_MORE", value: { link: listingUrl } },
  }
  if (picture) linkData.picture = picture
  const creativeResult = await postJson(
    `/${apiVersion}/ad_creatives`,
    systemUserAccessToken,
    {
      name: `APL Creative: ${property.title}`,
      object_story_spec: {
        page_id: config.meta.pageId,
        link_data: linkData,
      },
    },
  )
  if (!creativeResult.ok || !creativeResult.data) {
    await deleteJson(`/${apiVersion}/${campaignId}`, systemUserAccessToken)
    return {
      ok: false,
      code: `HTTP_${creativeResult.status}`,
      message: `Meta ad creative creation failed${errorDetail(creativeResult.data) ? `: ${errorDetail(creativeResult.data)}` : ""}`,
      campaignId,
      adSetId,
    }
  }
  const adCreativeId = String(creativeResult.data.id)

  // --- Step 4: Ad ---
  const adResult = await postJson(
    `/${apiVersion}/ads`,
    systemUserAccessToken,
    {
      name: `APL Ad: ${property.title}`,
      adset_id: adSetId,
      creative: { creative_id: adCreativeId },
      status: startStatus,
    },
  )
  if (!adResult.ok || !adResult.data) {
    await deleteJson(`/${apiVersion}/${campaignId}`, systemUserAccessToken)
    return {
      ok: false,
      code: `HTTP_${adResult.status}`,
      message: `Meta ad creation failed${errorDetail(adResult.data) ? `: ${errorDetail(adResult.data)}` : ""}`,
      campaignId,
      adSetId,
      adCreativeId,
    }
  }

  const adId = String(adResult.data.id)
  console.log("[META ADS]", "Created ad:", adId, "for listing", property.id, active ? "(ACTIVE)" : "(PAUSED)")
  return {
    ok: true,
    code: "OK",
    message: active
      ? "Meta ad created and active"
      : "Meta ad created (PAUSED — activate in Ads Manager)",
    campaignId,
    adSetId,
    adId,
    adCreativeId,
  }
}

/**
 * Boost an existing Facebook Page post or Instagram post with Meta ads.
 * Facebook uses object_story_id (pageId_postId). Instagram uses the linked
 * Instagram business account plus the media ID.
 */
export async function createPostAd(
  post: { id: string; platform: string; postId: string; title: string },
  opts?: {
    dailyBudget?: number // cents
    durationDays?: number
    specialAdCategory?: SpecialAdCategory
    active?: boolean
  },
): Promise<MetaAdsResult> {
  const { systemUserAccessToken, apiVersion, pageId, instagramBusinessAccountId } = config.meta
  if (!metaAdsStatus().configured) {
    return { ok: false, code: "NO_TOKEN", message: metaAdsStatus().message }
  }
  const platform = String(post.platform || "").toUpperCase()
  if (platform !== "FACEBOOK" && platform !== "INSTAGRAM") {
    return { ok: false, code: "UNSUPPORTED", message: "Only Facebook and Instagram posts can be boosted with Meta ads." }
  }
  if (platform === "FACEBOOK" && !pageId) {
    return { ok: false, code: "NO_PAGE", message: "META_PAGE_ID is not set" }
  }
  if (platform === "INSTAGRAM" && !instagramBusinessAccountId) {
    return { ok: false, code: "NO_IG", message: "INSTAGRAM_BUSINESS_ACCOUNT_ID is not set" }
  }

  const active = opts?.active === true
  const startStatus = active ? "ACTIVE" : "PAUSED"
  const specialCategory = normalizeSpecialAdCategory(opts?.specialAdCategory)
  const title = (post.title || "Social post").trim().slice(0, 100)
  const campaignName = `APL Post Boost: ${title}`

  // --- Step 1: Campaign (post engagement) ---
  const campaignResult = await postJson(`/${apiVersion}/${adAccountPath()}/campaigns`, systemUserAccessToken, {
    name: campaignName,
    objective: "OUTCOME_ENGAGEMENT",
    status: startStatus,
    special_ad_categories: [specialCategory],
  })
  if (!campaignResult.ok || !campaignResult.data) {
    return {
      ok: false,
      code: `HTTP_${campaignResult.status}`,
      message: `Meta campaign creation failed${errorDetail(campaignResult.data) ? `: ${errorDetail(campaignResult.data)}` : ""}`,
    }
  }
  const campaignId = String(campaignResult.data.id)

  // --- Step 2: Ad Set ---
  const adSetBody: Record<string, unknown> = {
    name: `APL Post Ad Set: ${title}`,
    campaign_id: campaignId,
    daily_budget: opts?.dailyBudget ?? 500,
    billing_event: "IMPRESSIONS",
    optimization_goal: "POST_ENGAGEMENT",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    targeting: { geo_locations: { countries: ["KE"] } },
    status: startStatus,
    start_time: new Date().toISOString(),
  }
  if (opts?.durationDays && opts.durationDays > 0) {
    adSetBody.end_time = new Date(Date.now() + opts.durationDays * 24 * 60 * 60 * 1000).toISOString()
  }
  const adSetResult = await postJson(`/${apiVersion}/ad_sets`, systemUserAccessToken, adSetBody)
  if (!adSetResult.ok || !adSetResult.data) {
    await deleteJson(`/${apiVersion}/${campaignId}`, systemUserAccessToken)
    return {
      ok: false,
      code: `HTTP_${adSetResult.status}`,
      message: `Meta ad set creation failed${errorDetail(adSetResult.data) ? `: ${errorDetail(adSetResult.data)}` : ""}`,
      campaignId,
    }
  }
  const adSetId = String(adSetResult.data.id)

  // --- Step 3: Ad Creative for the existing post ---
  const creativeBody: Record<string, unknown> = {
    name: `APL Post Creative: ${title}`,
  }
  if (platform === "FACEBOOK") {
    creativeBody.object_story_id = post.postId.includes("_") ? post.postId : `${pageId}_${post.postId}`
  } else {
    creativeBody.instagram_actor_id = instagramBusinessAccountId
    creativeBody.source_instagram_media_id = post.postId
  }
  const creativeResult = await postJson(`/${apiVersion}/ad_creatives`, systemUserAccessToken, creativeBody)
  if (!creativeResult.ok || !creativeResult.data) {
    await deleteJson(`/${apiVersion}/${campaignId}`, systemUserAccessToken)
    return {
      ok: false,
      code: `HTTP_${creativeResult.status}`,
      message: `Meta ad creative creation failed${errorDetail(creativeResult.data) ? `: ${errorDetail(creativeResult.data)}` : ""}`,
      campaignId,
      adSetId,
    }
  }
  const adCreativeId = String(creativeResult.data.id)

  // --- Step 4: Ad ---
  const adResult = await postJson(`/${apiVersion}/ads`, systemUserAccessToken, {
    name: `APL Post Ad: ${title}`,
    adset_id: adSetId,
    creative: { creative_id: adCreativeId },
    status: startStatus,
  })
  if (!adResult.ok || !adResult.data) {
    await deleteJson(`/${apiVersion}/${campaignId}`, systemUserAccessToken)
    return {
      ok: false,
      code: `HTTP_${adResult.status}`,
      message: `Meta ad creation failed${errorDetail(adResult.data) ? `: ${errorDetail(adResult.data)}` : ""}`,
      campaignId,
      adSetId,
      adCreativeId,
    }
  }

  const adId = String(adResult.data.id)
  console.log("[META ADS]", "Created post ad:", adId, "for", platform, "post", post.id, active ? "(ACTIVE)" : "(PAUSED)")
  return {
    ok: true,
    code: "OK",
    message: active ? "Meta post boost created and active" : "Meta post boost created (PAUSED)",
    campaignId,
    adSetId,
    adId,
    adCreativeId,
  }
}
