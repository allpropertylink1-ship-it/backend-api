import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { auditLogStore } from "../../lib/audit"
import { config } from "../../config"
import { drainAdQueue } from "../../services/ad-queue"
import {
  getAdAccountInfo,
  getCampaignDailyInsights,
  listCampaigns,
  metaAdsStatus,
  normalizeDatePreset,
  normalizeSpecialAdCategory,
  updateCampaignBudget,
  updateCampaignStatus,
  type AdCampaign,
} from "../../services/meta-ads"

const router = Router()

interface BoostJobRow {
  id: string
  propertyId: string | null
  metaPostId?: string | null
  postPlatform?: string | null
  propertyTitle: string
  status: string
  message: string | null
  error: string | null
  campaignId: string | null
  createdAt: Date
  finishedAt: Date | null
}

interface BoostJobView {
  id: string
  propertyId: string | null
  metaPostId?: string
  postPlatform?: string
  propertyTitle: string
  status: "queued" | "creating" | "done" | "failed"
  message?: string
  error?: string
  campaignId?: string
  createdAt: string
  finishedAt?: string
}

function serializeJob(j: BoostJobRow): BoostJobView {
  return {
    id: j.id,
    propertyId: j.propertyId,
    metaPostId: j.metaPostId ?? undefined,
    postPlatform: j.postPlatform ?? undefined,
    propertyTitle: j.propertyTitle,
    status: j.status.toLowerCase() as BoostJobView["status"],
    message: j.message ?? undefined,
    error: j.error ?? undefined,
    campaignId: j.campaignId ?? undefined,
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt ? j.finishedAt.toISOString() : undefined,
  }
}

const BOOST_LIMITS = () => ({
  maxDailyBudgetCents: config.meta.adsMaxDailyBudgetCents,
  maxActiveDailyCents: config.meta.adsMaxActiveDailyCents,
})

/** Daily budget already committed to live or queued boosts. */
async function activeDailyCommitmentCents(): Promise<number> {
  const now = Date.now()
  const jobs = await prisma.adBoostJob.findMany({
    where: {
      dismissedAt: null,
      OR: [{ status: { in: ["QUEUED", "CREATING"] } }, { status: "DONE" }],
    },
    select: { status: true, dailyBudget: true, durationDays: true, createdAt: true, finishedAt: true },
  })
  let total = 0
  for (const job of jobs) {
    if (job.status === "DONE") {
      const end = (job.finishedAt ?? job.createdAt).getTime() + job.durationDays * 24 * 60 * 60 * 1000
      if (end <= now) continue
    }
    total += job.dailyBudget
  }
  return total
}

function slugFromCampaignName(name: string): string | null {
  const match = /\[([^\]]+)\]\s*$/.exec(name)
  return match ? match[1] : null
}

function titleFromCampaignName(name: string): string | null {
  const match = /^APL (?:Boost|Listing):\s*(.+?)(?:\s*\[[^\]]+\])?\s*$/.exec(name)
  return match ? match[1] : null
}

function summarize(campaigns: AdCampaign[]) {
  const total = campaigns.reduce(
    (acc, c) => {
      acc.spend += c.insights.spend
      acc.impressions += c.insights.impressions
      acc.clicks += c.insights.clicks
      acc.reach += c.insights.reach
      return acc
    },
    { spend: 0, impressions: 0, clicks: 0, reach: 0 },
  )
  const activeCampaigns = campaigns.filter((c) => c.effectiveStatus === "ACTIVE").length
  return {
    spend: total.spend,
    impressions: total.impressions,
    clicks: total.clicks,
    reach: total.reach,
    ctr: total.impressions > 0 ? (total.clicks / total.impressions) * 100 : 0,
    cpc: total.clicks > 0 ? total.spend / total.clicks : 0,
    cpm: total.impressions > 0 ? (total.spend / total.impressions) * 1000 : 0,
    totalCampaigns: campaigns.length,
    activeCampaigns,
  }
}

function propertyRefFromCampaign(c: { name: string }): { slug: string | null; title: string | null } {
  return { slug: slugFromCampaignName(c.name), title: titleFromCampaignName(c.name) }
}

/**
 * Undismissed boost jobs:
 *   - queued / creating jobs stay until they finish or fail
 *   - failed jobs stay until an admin dismisses them
 *   - done jobs show for 1 hour after creation, then drop off the list
 */
async function loadJobs(): Promise<BoostJobView[]> {
  const doneCutoff = new Date(Date.now() - 60 * 60 * 1000)
  try {
    const rows = await prisma.adBoostJob.findMany({
      where: {
        dismissedAt: null,
        OR: [
          { status: { in: ["QUEUED", "CREATING", "FAILED"] } },
          { status: "DONE", createdAt: { gte: doneCutoff } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    })
    return rows.map(serializeJob)
  } catch (error) {
    console.error("[ADMIN/ADS]", "Loading boost jobs failed:", error instanceof Error ? error.message : error)
    return []
  }
}

/**
 * GET /api/admin/ads?datePreset=last_7d
 * Ad account info, all campaigns with insights for the period, recent boost
 * requests, and the linked listing for each campaign.
 */
router.get("/", requireAdmin, requirePermission("ads", "read"), async (req: Request, res: Response) => {
  const status = metaAdsStatus()
  const datePreset = normalizeDatePreset(req.query.datePreset)
  if (!status.configured) {
    res.json({
      configured: false,
      reason: status.message,
      missing: status.missing,
      datePreset,
      account: null,
      campaigns: [],
      summary: summarize([]),
      jobs: await loadJobs(),
      limits: BOOST_LIMITS(),
    })
    return
  }

  try {
    const [accountRes, campaignsRes, jobs] = await Promise.all([
      getAdAccountInfo(),
      listCampaigns(datePreset),
      loadJobs(),
    ])
    if (!campaignsRes.ok) {
      res.json({
        configured: true,
        datePreset,
        account: accountRes.account ?? null,
        campaigns: [],
        summary: summarize([]),
        jobs,
        limits: BOOST_LIMITS(),
        error: campaignsRes.error || "Could not load Meta campaigns",
      })
      return
    }

    const campaigns = campaignsRes.campaigns
    const slugs = new Set<string>()
    const titles = new Set<string>()
    for (const c of campaigns) {
      const ref = propertyRefFromCampaign(c)
      if (ref.slug) slugs.add(ref.slug)
      if (ref.title) titles.add(ref.title)
    }

    let properties: Array<{
      id: string
      slug: string
      title: string
      city: string
      coverImage: string | null
      listingPurpose: string | null
      price: number | null
      currency: string
      isPublished: boolean
      moderationStatus: string
    }> = []
    if (slugs.size > 0 || titles.size > 0) {
      const or: Record<string, unknown>[] = []
      if (slugs.size > 0) or.push({ slug: { in: Array.from(slugs) } })
      if (titles.size > 0) or.push({ title: { in: Array.from(titles) } })
      const rows = await prisma.property.findMany({
        where: { OR: or },
        select: {
          id: true,
          slug: true,
          title: true,
          city: true,
          coverImage: true,
          listingPurpose: true,
          price: true,
          currency: true,
          isPublished: true,
          moderationStatus: true,
        },
      })
      properties = rows.map((p) => ({
        ...p,
        price: p.price != null ? Number(p.price) : null,
        listingPurpose: p.listingPurpose ?? null,
        moderationStatus: String(p.moderationStatus),
      }))
    }
    const bySlug = new Map(properties.map((p) => [p.slug, p]))
    const byTitle = new Map(properties.map((p) => [p.title.toLowerCase(), p]))

    const enriched = campaigns.map((c) => {
      const ref = propertyRefFromCampaign(c)
      const prop = (ref.slug ? bySlug.get(ref.slug) : undefined) ?? (ref.title ? byTitle.get(ref.title.toLowerCase()) : undefined) ?? null
      return { ...c, property: prop }
    })

    res.json({
      configured: true,
      datePreset,
      account: accountRes.account ?? null,
      accountError: accountRes.ok ? undefined : accountRes.error,
      campaigns: enriched,
      summary: summarize(campaigns),
      jobs,
    })
  } catch (error) {
    console.error("[ADMIN/ADS]", "Overview error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * DELETE /api/admin/ads/jobs/:id
 * Dismiss a boost request (mainly failed jobs) from the Ads Manager list.
 */
router.delete("/jobs/:id", requireAdmin, requirePermission("ads", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const result = await prisma.adBoostJob.updateMany({
      where: { id, dismissedAt: null },
      data: { dismissedAt: new Date() },
    })
    if (result.count === 0) {
      const existing = await prisma.adBoostJob.findUnique({ where: { id }, select: { id: true } })
      if (!existing) {
        res.status(404).json({ error: "Boost request not found" })
        return
      }
    }
    res.json({ success: true, id })
  } catch (error) {
    console.error("[ADMIN/ADS]", "Dismiss job error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * GET /api/admin/ads/boost-config — spend caps and account currency for the
 * boost dialogs (Ads Manager and Social Insights).
 */
router.get("/boost-config", requireAdmin, requirePermission("ads", "read"), async (_req: Request, res: Response) => {
  const status = metaAdsStatus()
  let currency: string | null = null
  let accountError: string | undefined
  if (status.configured) {
    const acc = await getAdAccountInfo()
    currency = acc.account?.currency ?? null
    if (!acc.ok) accountError = acc.error
  }
  res.json({
    configured: status.configured,
    message: status.message,
    limits: BOOST_LIMITS(),
    currency,
    error: accountError,
  })
})

/**
 * GET /api/admin/ads/:campaignId/insights?datePreset=last_7d
 * Daily performance series for one campaign (chart data).
 */
router.get("/:campaignId/insights", requireAdmin, requirePermission("ads", "read"), async (req: Request, res: Response) => {
  try {
    const status = metaAdsStatus()
    if (!status.configured) {
      res.status(400).json({ error: status.message })
      return
    }
    const datePreset = normalizeDatePreset(req.query.datePreset)
    const result = await getCampaignDailyInsights(String(req.params.campaignId), datePreset)
    if (!result.ok) {
      res.status(502).json({ error: result.error || "Could not load campaign insights" })
      return
    }
    res.json({ campaignId: String(req.params.campaignId), datePreset, series: result.series })
  } catch (error) {
    console.error("[ADMIN/ADS]", "Insights error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * POST /api/admin/ads/boost
 * Body: { propertyId } to boost a listing, or { metaPostId } to boost an
 * existing Facebook / Instagram post. Also dailyBudget (cents), durationDays,
 * specialAdCategory. Answers 202 at once and creates the ad in the background.
 * The job row in `ad_boost_jobs` carries the status and any error.
 */
router.post("/boost", requireAdmin, requirePermission("ads", "write"), async (req: Request, res: Response) => {
  try {
    const status = metaAdsStatus()
    if (!status.configured) {
      res.status(400).json({ error: status.message })
      return
    }
    const body = req.body as {
      propertyId?: string
      metaPostId?: string
      metaPostIds?: unknown
      dailyBudget?: number
      durationDays?: number
      specialAdCategory?: string
    }
    const propertyId = String(body.propertyId || "")
    const rawIds = Array.isArray(body.metaPostIds) ? body.metaPostIds : []
    const metaPostIds = Array.from(
      new Set(
        [String(body.metaPostId || ""), ...rawIds]
          .filter((v): v is string => typeof v === "string" && v.length > 0)
      )
    )
    if (!propertyId && metaPostIds.length === 0) {
      res.status(400).json({ error: "Pick a listing or a post to boost" })
      return
    }
    if (metaPostIds.length > 20) {
      res.status(400).json({ error: "Up to 20 posts can be boosted at once" })
      return
    }
    const dailyBudget = Math.round(Number(body.dailyBudget))
    if (!Number.isFinite(dailyBudget) || dailyBudget < 100) {
      res.status(400).json({ error: "Daily budget must be at least 1.00 (in your ad account currency)" })
      return
    }
    if (dailyBudget > 50_000_000) {
      res.status(400).json({ error: "Daily budget is too large" })
      return
    }
    const rawDays = body.durationDays == null ? 7 : Math.round(Number(body.durationDays))
    if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 90) {
      res.status(400).json({ error: "Duration must be between 1 and 90 days" })
      return
    }
    const specialAdCategory = normalizeSpecialAdCategory(body.specialAdCategory)

    // Spend safety limits. These stop an admin from starting a boost that is
    // too large, or from stacking boosts beyond the daily cap.
    const limits = BOOST_LIMITS()
    if (dailyBudget > limits.maxDailyBudgetCents) {
      res.status(400).json({
        error: `Daily budget is above the cap of ${(limits.maxDailyBudgetCents / 100).toFixed(2)} per day. Lower the budget or raise ADS_MAX_DAILY_BUDGET_CENTS on the server.`,
      })
      return
    }
    // A batch creates one job per post, so the total daily spend counts every post.
    const postCount = metaPostIds.length > 0 ? metaPostIds.length : 1
    const totalDaily = dailyBudget * postCount
    const committed = await activeDailyCommitmentCents()
    if (committed + totalDaily > limits.maxActiveDailyCents) {
      const remaining = Math.max(0, limits.maxActiveDailyCents - committed)
      const room = postCount > 1 ? ` Total needed: ${(totalDaily / 100).toFixed(2)} per day for ${postCount} posts.` : ""
      res.status(400).json({
        error: `This boost would pass the active daily spend cap of ${(limits.maxActiveDailyCents / 100).toFixed(2)} per day. Remaining room: ${(remaining / 100).toFixed(2)} per day.${room} Pause or wait for a boost to end first.`,
      })
      return
    }

    type BoostJobData = {
      propertyId: string | null
      metaPostId?: string
      postPlatform?: string
      sourcePostId?: string
      propertyTitle: string
    }
    let jobsData: BoostJobData[] = []
    if (metaPostIds.length > 0) {
      const posts = await prisma.metaPost.findMany({
        where: { id: { in: metaPostIds } },
        select: {
          id: true,
          platform: true,
          postId: true,
          deletedAt: true,
          archivedAt: true,
          property: { select: { title: true } },
          socialPost: { select: { label: true, body: true } },
        },
      })
      if (posts.length !== metaPostIds.length) {
        res.status(404).json({ error: "Some posts are no longer available. Reload and try again." })
        return
      }
      if (posts.some((p) => p.deletedAt || p.archivedAt)) {
        res.status(400).json({ error: "Removed or archived posts cannot be boosted" })
        return
      }
      if (posts.some((p) => p.platform !== "FACEBOOK" && p.platform !== "INSTAGRAM")) {
        res.status(400).json({ error: "Only Facebook and Instagram posts can be boosted with Meta ads" })
        return
      }
      jobsData = posts.map((post) => {
        const label = (post.property?.title || post.socialPost?.label || post.socialPost?.body || "Social post")
          .split("\n")[0]
          .trim()
        return {
          propertyId: null,
          metaPostId: post.id,
          postPlatform: post.platform,
          sourcePostId: post.postId,
          propertyTitle: label,
        }
      })
    } else {
      const property = await prisma.property.findUnique({
        where: { id: propertyId },
        select: {
          id: true,
          title: true,
          description: true,
          city: true,
          slug: true,
          coverImage: true,
          price: true,
          currency: true,
          listingPurpose: true,
          deletedAt: true,
        },
      })
      if (!property || property.deletedAt) {
        res.status(404).json({ error: "Property not found" })
        return
      }
      jobsData = [{ propertyId: property.id, propertyTitle: property.title }]
    }

    const jobIds: string[] = []
    for (const data of jobsData) {
      const job = await prisma.adBoostJob.create({
        data: {
          ...data,
          dailyBudget,
          durationDays: rawDays,
          specialAdCategory,
          status: "QUEUED",
          adminId: req.adminId ?? null,
        },
        select: { id: true },
      })
      jobIds.push(job.id)
    }

    const count = jobIds.length
    const perDay = `${(dailyBudget / 100).toFixed(2)}/day`
    const days = `${rawDays} day${rawDays === 1 ? "" : "s"}`
    const message = count === 1
      ? `Boost for "${jobsData[0].propertyTitle}" queued. It starts in a few seconds at ${perDay} for ${days}.`
      : `${count} boost requests queued. Each starts in a few seconds at ${perDay} for ${days}.`
    res.status(202).json({
      queued: true,
      jobId: jobIds[0],
      jobIds,
      count,
      message,
    })

    void drainAdQueue()
  } catch (error) {
    console.error("[ADMIN/ADS]", "Boost error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Could not create boost request" })
  }
})

/**
 * POST /api/admin/ads/:campaignId/status
 * Body: { status: "ACTIVE" | "PAUSED" }
 */
router.post("/:campaignId/status", requireAdmin, requirePermission("ads", "write"), async (req: Request, res: Response) => {
  try {
    const status = metaAdsStatus()
    if (!status.configured) {
      res.status(400).json({ error: status.message })
      return
    }
    const next = String((req.body as { status?: string }).status || "").toUpperCase()
    if (next !== "ACTIVE" && next !== "PAUSED") {
      res.status(400).json({ error: "status must be ACTIVE or PAUSED" })
      return
    }
    const campaignId = String(req.params.campaignId)
    const result = await updateCampaignStatus(campaignId, next)
    if (!result.ok) {
      res.status(502).json({ error: result.error || "Could not update campaign status" })
      return
    }
    try {
      await auditLogStore.create({
        action: next === "ACTIVE" ? "RESUME_AD_CAMPAIGN" : "PAUSE_AD_CAMPAIGN",
        entityType: "META_CAMPAIGN",
        entityId: campaignId,
        newData: { status: next, adminId: req.adminId },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never affect the result
    }
    res.json({ success: true, campaignId, status: next })
  } catch (error) {
    console.error("[ADMIN/ADS]", "Status error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * PATCH /api/admin/ads/:campaignId/budget
 * Body: { dailyBudget: number (cents) }
 */
router.patch("/:campaignId/budget", requireAdmin, requirePermission("ads", "write"), async (req: Request, res: Response) => {
  try {
    const status = metaAdsStatus()
    if (!status.configured) {
      res.status(400).json({ error: status.message })
      return
    }
    const dailyBudget = Math.round(Number((req.body as { dailyBudget?: number }).dailyBudget))
    if (!Number.isFinite(dailyBudget) || dailyBudget < 100) {
      res.status(400).json({ error: "Daily budget must be at least 1.00 (in your ad account currency)" })
      return
    }
    if (dailyBudget > 50_000_000) {
      res.status(400).json({ error: "Daily budget is too large" })
      return
    }
    const campaignId = String(req.params.campaignId)
    const result = await updateCampaignBudget(campaignId, dailyBudget)
    if (!result.ok) {
      res.status(502).json({ error: result.error || "Could not update campaign budget" })
      return
    }
    try {
      await auditLogStore.create({
        action: "UPDATE_AD_BUDGET",
        entityType: "META_CAMPAIGN",
        entityId: campaignId,
        newData: { dailyBudget, adminId: req.adminId },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never affect the result
    }
    res.json({ success: true, campaignId, dailyBudget })
  } catch (error) {
    console.error("[ADMIN/ADS]", "Budget error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
