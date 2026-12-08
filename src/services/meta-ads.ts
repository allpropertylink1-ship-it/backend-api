import { config } from "../config"
import { prisma } from "../lib/prisma"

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
 * All functions here return a result object; failures never throw so the
 * listing flow is never blocked by ads setup.
 *
 * TODO: wire actual campaign/ad-set/ad/creative creation once you have:
 *   - META_AD_ACCOUNT_ID  (e.g. "act_123456789")
 *   - META_SYSTEM_USER_ACCESS_TOKEN
 *   - META_APP_ID / META_APP_SECRET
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

function headers(token: string): Record<string, string> {
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
}

async function postJson(
  path: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number }> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 10000)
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

function notConfigured(): MetaAdsResult {
  return {
    ok: false,
    code: "NO_TOKEN",
    message:
      "Meta paid ads not configured — set META_AD_ACCOUNT_ID, META_SYSTEM_USER_ACCESS_TOKEN, META_APP_ID, META_APP_SECRET and complete Meta app review for ads_management.",
  }
}

/**
 * Create a paid campaign + ad set + ad creative + ad for a listing.
 *
 * Returns an ads result; the ad IDs can be stored if you want to track spend
 * per listing (not stored here yet — add a MetaAd model to the schema if needed).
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
    dailyBudget?: number // cents, e.g. 1000 = $10/day
    specialAdCategory?: "HOUSING" | "EMPLOYMENT" | "CREDIT" | "NONE"
  },
): Promise<MetaAdsResult> {
  const {
    adAccountId,
    systemUserAccessToken,
    apiVersion,
  } = config.meta
  if (!adAccountId || !systemUserAccessToken) {
    return notConfigured()
  }

  const listingUrl = `${config.frontendUrl.replace(/\/+$/, "")}/properties/${String(property.city)
    .toLowerCase()
    .replace(/\s+/g, "-")}/${property.slug}`

  // --- Step 1: Campaign ---
  const campaignResult = await postJson(
    `/${apiVersion}/act_${adAccountId.replace(/^act_/, "")}/campaigns`,
    systemUserAccessToken,
    {
      name: `APL Listing: ${property.title}`,
      objective: "LINK_CLICKS",
      status: "PAUSED", // start paused; owner/admin reviews and activates in Meta Ads Manager
      special_ad_category: opts?.specialAdCategory ?? "NONE",
    },
  )
  if (!campaignResult.ok || !campaignResult.data) {
    return { ok: false, code: `HTTP_${campaignResult.status}`, message: "Meta campaign creation failed" }
  }
  const campaignId = String(campaignResult.data.id)

  // --- Step 2: Ad Set ---
  const adSetResult = await postJson(
    `/${apiVersion}/ad_sets`,
    systemUserAccessToken,
    {
      name: `APL Ad Set: ${property.title}`,
      campaign_id: campaignId,
      daily_budget: opts?.dailyBudget ?? 500, // $5.00/day default
      billing_event: "LINK_CLICKS",
      optimization_goal: "LINK_CLICKS",
      bid_amount: opts?.dailyBudget ?? 500,
      targeting: {
        geo_locations: { countries: ["KE"] }, // adjust to your market
        // Special Ad Category restricts age/gender/zips — omit those when HOUSING
      },
      status: "PAUSED",
    },
  )
  if (!adSetResult.ok || !adSetResult.data) {
    return {
      ok: false,
      code: `HTTP_${adSetResult.status}`,
      message: "Meta ad set creation failed",
      campaignId,
    }
  }
  const adSetId = String(adSetResult.data.id)

  // --- Step 3: Ad Creative ---
  const creativeResult = await postJson(
    `/${apiVersion}/ad_creatives`,
    systemUserAccessToken,
    {
      name: `APL Creative: ${property.title}`,
      object_story_spec: {
        page_id: config.meta.pageId, // Facebook Page ID (organic page linked to ad account)
        link_data: {
          message: `Check out this ${property.listingPurpose ?? "property"} in ${property.city}`,
          link: listingUrl,
          picture: property.coverImage ?? undefined,
          description: (property.description ?? "").slice(0, 125),
          call_to_action: { type: "LEARN_MORE", value: { link: listingUrl } },
        },
      },
    },
  )
  if (!creativeResult.ok || !creativeResult.data) {
    return {
      ok: false,
      code: `HTTP_${creativeResult.status}`,
      message: "Meta ad creative creation failed",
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
      status: "PAUSED",
    },
  )
  if (!adResult.ok || !adResult.data) {
    return {
      ok: false,
      code: `HTTP_${adResult.status}`,
      message: "Meta ad creation failed",
      campaignId,
      adSetId,
      adCreativeId,
    }
  }

  const adId = String(adResult.data.id)
  console.log("[META ADS]", "Created ad:", adId, "for listing", property.id)
  return {
    ok: true,
    code: "OK",
    message: "Meta ad created (PAUSED — activate in Meta Ads Manager)",
    campaignId,
    adSetId,
    adId,
    adCreativeId,
  }
}
