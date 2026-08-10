import { prisma } from "./prisma"
import { Prisma } from "@prisma/client"

export interface FeatureFlagRecord {
  key: string
  enabled: boolean
  allowList: string[] | null
  description: string | null
}

export const FEATURE_FLAG_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]*$/
export const MAX_ALLOWLIST_ENTRIES = 500
const LIST_TTL_MS = 30_000

export interface FeatureFlagStore {
  list(): Promise<FeatureFlagRecord[]>
  findByKey(key: string): Promise<FeatureFlagRecord | null>
  upsert(data: {
    key: string
    enabled: boolean
    allowList: string[] | null
    description: string | null
  }): Promise<void>
  remove(key: string): Promise<void>
}

let cachedList: { at: number; data: FeatureFlagRecord[] } | null = null

const prismaStore: FeatureFlagStore = {
  async list() {
    if (cachedList && Date.now() - cachedList.at < LIST_TTL_MS) return cachedList.data
    const rows = await prisma.featureFlag.findMany({ orderBy: { createdAt: "asc" } })
    const data = rows.map((row) => ({
      key: row.key,
      enabled: row.enabled,
      allowList: (row.allowList as string[] | null) ?? null,
      description: row.description,
    }))
    cachedList = { at: Date.now(), data }
    return data
  },
  async findByKey(key) {
    const rows = await prismaStore.list()
    return rows.find((row) => row.key === key) ?? null
  },
  async upsert(data) {
    await prisma.featureFlag.upsert({
      where: { key: data.key },
      update: {
        enabled: data.enabled,
        allowList: data.allowList ?? Prisma.JsonNull,
        description: data.description,
      },
      create: {
        key: data.key,
        enabled: data.enabled,
        allowList: data.allowList ?? Prisma.JsonNull,
        description: data.description,
      },
    })
    cachedList = null
  },
  async remove(key) {
    await prisma.featureFlag.delete({ where: { key } })
    cachedList = null
  },
}

// Test seam: tests replace these methods with in-memory fakes. Routes must only
// touch flags through this store, never prisma directly.
export const featureFlagStore: FeatureFlagStore = prismaStore

export function flagVisibleToUser(
  flag: FeatureFlagRecord | null | undefined,
  email: string | null | undefined
): boolean {
  if (!flag) return false
  if (!flag.enabled) return false
  // null / [] = everyone when enabled; anything else that is not an array is
  // corrupt data we cannot verify membership in — fail closed, never open.
  if (flag.allowList == null) return true
  if (!Array.isArray(flag.allowList)) return false
  if (flag.allowList.length === 0) return true
  if (!email) return false
  return flag.allowList.includes(email.toLowerCase())
}

export function isBetaFlag(flag: FeatureFlagRecord | null | undefined): boolean {
  if (!flag?.enabled) return false
  if (flag.allowList == null) return false
  if (!Array.isArray(flag.allowList)) return true
  return flag.allowList.length > 0
}

export function toPublicFlag(flag: FeatureFlagRecord): { key: string; enabled: boolean; beta: boolean } {
  return { key: flag.key, enabled: flag.enabled, beta: isBetaFlag(flag) }
}

export function validateFlagKey(key: unknown): string | null {
  if (typeof key !== "string") return "Key must be a string"
  const trimmed = key.trim()
  if (!trimmed) return "Key is required"
  if (trimmed.length > 64) return "Key must be 64 characters or fewer"
  if (!FEATURE_FLAG_KEY_PATTERN.test(trimmed)) {
    return "Key may only contain lowercase letters, numbers, underscores and hyphens, and must start with a letter or number"
  }
  return null
}

export function validateAllowList(value: unknown): { list: string[] | null; error: string | null } {
  if (value === undefined || value === null) return { list: null, error: null }
  if (!Array.isArray(value)) return { list: null, error: "allowList must be an array of emails" }
  if (value.length > MAX_ALLOWLIST_ENTRIES) {
    return { list: null, error: `allowList may not exceed ${MAX_ALLOWLIST_ENTRIES} emails` }
  }
  const list: string[] = []
  for (const item of value) {
    if (typeof item !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item)) {
      return { list: null, error: `Invalid email in allowList: ${String(item)}` }
    }
    list.push(item.toLowerCase())
  }
  return { list: [...new Set(list)], error: null }
}
