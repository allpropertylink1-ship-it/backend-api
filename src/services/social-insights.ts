import { config } from "../config"
import { prisma } from "../lib/prisma"
import { getTikTokPostStats, isTikTokConfigured } from "./tiktok-social"
import { sendSocialAlert } from "./social-alerts"

/**
 * Organic social insights — daily snapshots of likes, comments, shares, saves
 * and reach for each Facebook, Instagram and TikTok post saved in `meta_posts`.
 *
 * Counts are cumulative totals reported by the platform. One row per post per
 * day (Africa/Nairobi). Re-running on the same day updates that row.
 * Missing metrics stay null; the UI shows "—" for them.
 * TikTok's API does not provide saves or reach.
 */

const GRAPH_BASE = "https://graph.facebook.com"
const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000

export interface SnapshotMetrics {
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  reach: number | null
}

export interface SocialInsightRunInfo {
  trigger: string
  startedAt: string
  finishedAt?: string
  total: number
  ok: number
  failed: number
}

export interface SocialInsightsPlatformStatus {
  facebook: boolean
  instagram: boolean
  tiktok: boolean
}

interface MetaPostRow {
  id: string
  platform: string
  postId: string
}

export interface SocialInsightProgress {
  done: number
  total: number
  ok: number
  failed: number
}

let running = false
let lastRun: SocialInsightRunInfo | null = null
let progress: SocialInsightProgress | null = null
let schedulerStarted = false

export function socialInsightsPlatformStatus(): SocialInsightsPlatformStatus {
  return {
    facebook: Boolean(config.meta.pageAccessToken && config.meta.pageId),
    instagram: Boolean(config.meta.pageAccessToken && config.meta.instagramBusinessAccountId),
    tiktok: isTikTokConfigured(),
  }
}

export function getSocialInsightsRunState(): {
  running: boolean
  lastRun: SocialInsightRunInfo | null
  progress: SocialInsightProgress | null
} {
  return { running, lastRun, progress: progress ? { ...progress } : null }
}

/** YYYY-MM-DD in Kenya time (UTC+3, no daylight saving). */
export function kenyaDateString(now: Date = new Date()): string {
  return new Date(now.getTime() + KENYA_OFFSET_MS).toISOString().slice(0, 10)
}

function emptyMetrics(): SnapshotMetrics {
  return { likes: null, comments: null, shares: null, saves: null, reach: null }
}

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : null
}

function errorMessage(data: Record<string, unknown> | undefined): string {
  const err = data?.error as { message?: string } | undefined
  return err?.message ? String(err.message) : ""
}

async function graphGet(
  path: string,
  token: string,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; error?: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(`${GRAPH_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const detail = errorMessage(json)
    return { ok: res.ok && !detail, status: res.status, data: json, error: detail || (res.ok ? undefined : `HTTP ${res.status}`) }
  } catch (error) {
    return { ok: false, status: 0, data: {}, error: error instanceof Error ? error.message : "Request failed" }
  } finally {
    clearTimeout(timer)
  }
}

/** Reads `data[]` insight rows, accepting both `values[0].value` and `total_value.value`. */
function parseInsightRows(data: Record<string, unknown>): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  const rows = Array.isArray(data.data) ? (data.data as Array<Record<string, unknown>>) : []
  for (const row of rows) {
    const name = String(row.name ?? "")
    if (!name) continue
    const totalValue = row.total_value as { value?: unknown } | undefined
    const values = Array.isArray(row.values) ? (row.values as Array<{ value?: unknown }>) : []
    const raw = totalValue?.value ?? values[0]?.value
    out[name] = asNumber(raw)
  }
  return out
}

async function fetchFacebookMetrics(
  post: MetaPostRow,
  token: string,
  apiVersion: string,
): Promise<{ metrics: SnapshotMetrics; error?: string }> {
  const metrics = emptyMetrics()
  const id = encodeURIComponent(post.postId)
  const fields = "reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares"
  const base = await graphGet(`/${apiVersion}/${id}?fields=${encodeURIComponent(fields)}`, token)
  if (!base.ok) {
    return { metrics, error: base.error || `Facebook request failed (HTTP ${base.status})` }
  }
  const reactions = base.data.reactions as { summary?: { total_count?: unknown } } | undefined
  const comments = base.data.comments as { summary?: { total_count?: unknown } } | undefined
  const shares = base.data.shares as { count?: unknown } | undefined
  metrics.likes = asNumber(reactions?.summary?.total_count)
  metrics.comments = asNumber(comments?.summary?.total_count)
  metrics.shares = asNumber(shares?.count)

  // Reach: page post insight. Metric names changed across Graph versions, so
  // try the newer name first and fall back to the older one. Failure here does
  // not fail the counts.
  let reachError = ""
  for (const metric of ["post_impressions_unique", "post_impressions"]) {
    const ins = await graphGet(`/${apiVersion}/${id}/insights?metric=${metric}`, token)
    if (ins.ok) {
      const parsed = parseInsightRows(ins.data)
      const value = parsed[metric]
      if (value != null) {
        metrics.reach = value
        reachError = ""
        break
      }
    } else if (!reachError) {
      reachError = ins.error || `HTTP ${ins.status}`
    }
  }
  return { metrics, error: reachError ? `Reach not available: ${reachError}` : undefined }
}

async function fetchInstagramMetric(
  id: string,
  metric: string,
  token: string,
  apiVersion: string,
): Promise<number | null> {
  const res = await graphGet(`/${apiVersion}/${id}/insights?metric=${metric}`, token)
  if (!res.ok) return null
  const parsed = parseInsightRows(res.data)
  return parsed[metric] ?? null
}

async function fetchInstagramMetrics(
  post: MetaPostRow,
  token: string,
  apiVersion: string,
): Promise<{ metrics: SnapshotMetrics; error?: string }> {
  const metrics = emptyMetrics()
  const id = encodeURIComponent(post.postId)
  const base = await graphGet(`/${apiVersion}/${id}?fields=like_count,comments_count`, token)
  if (!base.ok) {
    return { metrics, error: base.error || `Instagram request failed (HTTP ${base.status})` }
  }
  metrics.likes = asNumber(base.data.like_count)
  metrics.comments = asNumber(base.data.comments_count)

  // Insights metrics differ by media type (image, carousel, reel). Ask for all
  // at once; if Meta rejects the set, ask one by one and keep what works.
  const combined = await graphGet(`/${apiVersion}/${id}/insights?metric=reach,saved,shares`, token)
  if (combined.ok) {
    const parsed = parseInsightRows(combined.data)
    metrics.reach = parsed.reach ?? null
    metrics.saves = parsed.saved ?? null
    metrics.shares = parsed.shares ?? null
  } else {
    metrics.reach = await fetchInstagramMetric(id, "reach", token, apiVersion)
    metrics.saves = await fetchInstagramMetric(id, "saved", token, apiVersion)
    metrics.shares = await fetchInstagramMetric(id, "shares", token, apiVersion)
  }
  return { metrics }
}

async function saveSnapshot(
  post: MetaPostRow,
  date: string,
  metrics: SnapshotMetrics | null,
  error: string | null,
): Promise<void> {
  const clippedError = error ? error.slice(0, 500) : null
  if (metrics) {
    await prisma.socialInsightSnapshot.upsert({
      where: { metaPostId_snapshotDate: { metaPostId: post.id, snapshotDate: date } },
      create: { metaPostId: post.id, snapshotDate: date, ...metrics, error: clippedError, fetchedAt: new Date() },
      update: { ...metrics, error: clippedError, fetchedAt: new Date() },
    })
    return
  }
  // Failure: keep any earlier numbers saved for today, only record the error.
  await prisma.socialInsightSnapshot.upsert({
    where: { metaPostId_snapshotDate: { metaPostId: post.id, snapshotDate: date } },
    create: { metaPostId: post.id, snapshotDate: date, error: clippedError, fetchedAt: new Date() },
    update: { error: clippedError },
  })
}

/**
 * Collect one snapshot for every saved organic post (or the given post IDs).
 * Never throws. Concurrent calls are ignored (the running call wins).
 */
export async function collectSocialInsights(options?: {
  postIds?: string[]
  trigger?: string
}): Promise<SocialInsightRunInfo> {
  if (running) {
    return { trigger: options?.trigger ?? "manual", startedAt: new Date().toISOString(), total: 0, ok: 0, failed: 0 }
  }
  running = true
  const info: SocialInsightRunInfo = {
    trigger: options?.trigger ?? "manual",
    startedAt: new Date().toISOString(),
    total: 0,
    ok: 0,
    failed: 0,
  }
  const date = kenyaDateString()
  const status = socialInsightsPlatformStatus()
  const { apiVersion, pageAccessToken } = config.meta

  try {
    const posts = (await prisma.metaPost.findMany({
      where: {
        deletedAt: null,
        archivedAt: null,
        ...(options?.postIds?.length ? { id: { in: options.postIds } } : {}),
      },
      select: { id: true, platform: true, postId: true },
      orderBy: { createdAt: "desc" },
    })) as MetaPostRow[]
    info.total = posts.length
    progress = { done: 0, total: posts.length, ok: 0, failed: 0 }

    const tiktokPosts = posts.filter((p) => p.platform === "TIKTOK")
    let tiktokStats: Record<string, { likes: number | null; comments: number | null; shares: number | null; reach: number | null; saves: number | null }> = {}
    let tiktokError = ""
    if (tiktokPosts.length > 0) {
      if (!status.tiktok) {
        tiktokError = "TikTok is not connected in the admin panel"
      } else {
        const result = await getTikTokPostStats(tiktokPosts.map((p) => p.postId))
        tiktokStats = result.stats
        tiktokError = result.error ?? ""
      }
    }

    for (const post of posts) {
      let saved = false
      try {
        if (post.platform === "FACEBOOK") {
          if (!status.facebook) {
            await saveSnapshot(post, date, null, "Facebook is not configured")
          } else {
            const res = await fetchFacebookMetrics(post, pageAccessToken, apiVersion)
            const hasCounts = res.metrics.likes != null || res.metrics.comments != null || res.metrics.shares != null
            if (!hasCounts) {
              await saveSnapshot(post, date, null, res.error || "No Facebook stats returned")
            } else {
              await saveSnapshot(post, date, res.metrics, res.error ?? null)
              saved = true
            }
          }
        } else if (post.platform === "INSTAGRAM") {
          if (!status.instagram) {
            await saveSnapshot(post, date, null, "Instagram is not configured")
          } else {
            const res = await fetchInstagramMetrics(post, pageAccessToken, apiVersion)
            const hasCounts = res.metrics.likes != null || res.metrics.comments != null || res.metrics.reach != null
            if (!hasCounts) {
              await saveSnapshot(post, date, null, res.error || "No Instagram stats returned")
            } else {
              await saveSnapshot(post, date, res.metrics, res.error ?? null)
              saved = true
            }
          }
        } else if (post.platform === "TIKTOK") {
          const stats = tiktokStats[post.postId]
          if (!stats) {
            await saveSnapshot(post, date, null, tiktokError || "TikTok post not found")
          } else {
            await saveSnapshot(post, date, stats, null)
            saved = true
          }
        } else {
          await saveSnapshot(post, date, null, `Unsupported platform: ${post.platform}`)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error("[SOCIAL INSIGHTS]", "Snapshot failed for post", post.id, message)
        await saveSnapshot(post, date, null, message).catch(() => undefined)
      }
      if (saved) {
        info.ok += 1
        if (progress) progress.ok += 1
      } else {
        info.failed += 1
        if (progress) progress.failed += 1
      }
      if (progress) progress.done += 1
    }
  } catch (error) {
    console.error("[SOCIAL INSIGHTS]", "Collect run failed:", error instanceof Error ? error.message : error)
  } finally {
    info.finishedAt = new Date().toISOString()
    lastRun = info
    progress = null
    running = false
    console.log("[SOCIAL INSIGHTS]", `Snapshot run (${info.trigger}): ${info.ok}/${info.total} posts saved, ${info.failed} failed`)
    if (info.failed > 0) {
      void sendSocialAlert({
        key: `insights:${date}`,
        subject: "Social insights run had failures",
        lines: [
          `${info.failed} of ${info.total} post(s) could not be collected on ${date}.`,
          "Open Social Insights in the admin panel to see the error on each post.",
        ],
        cooldownMs: 6 * 60 * 60 * 1000,
      })
    }
  }
  return info
}

/**
 * Daily collection: one pass shortly after boot, then every 6 hours.
 * Re-running on the same day refreshes that day's snapshot with newer counts.
 */
export function startSocialInsightsScheduler(): void {
  if (schedulerStarted) return
  schedulerStarted = true
  const first = setTimeout(() => {
    void collectSocialInsights({ trigger: "startup" })
  }, 90_000)
  first.unref?.()
  const interval = setInterval(() => {
    void collectSocialInsights({ trigger: "schedule" })
  }, 6 * 60 * 60 * 1000)
  interval.unref?.()
}
