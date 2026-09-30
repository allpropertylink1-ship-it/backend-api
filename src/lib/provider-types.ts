/**
 * Provider merge (FUNDI + SERVICE_PROVIDER → SERVICE_PROVIDER).
 * Pure helpers — no DB access, easy to unit test. Used by
 * POST /api/admin/users/backfill-provider-types.
 */

export interface ProviderTypeRow {
  userTypes: string[] | null | undefined
  primaryUserType: string | null | undefined
  category: string | null | undefined
}

export interface NormalizedProviderTypes {
  userTypes: string[]
  primaryUserType: string | null | undefined
  category: string | null | undefined
  changed: boolean
}

/** True when a row still carries the legacy FUNDI marker anywhere. */
export function needsProviderMerge(row: ProviderTypeRow): boolean {
  const types = Array.isArray(row.userTypes) ? row.userTypes : []
  return (
    types.includes("FUNDI") ||
    row.primaryUserType === "FUNDI" ||
    row.category === "FUNDI" ||
    row.category === "Fundi"
  )
}

/**
 * Normalize one account row to the unified provider type. Idempotent:
 * normalizing an already-normalized row returns it unchanged with
 * `changed: false`. Never invents data — unknown values pass through.
 */
export function normalizeProviderTypes(row: ProviderTypeRow): NormalizedProviderTypes {
  const types = Array.isArray(row.userTypes) ? row.userTypes : []
  const userTypes = Array.from(
    new Set(types.map((t) => (t === "FUNDI" ? "SERVICE_PROVIDER" : t)))
  )
  const primaryUserType =
    row.primaryUserType === "FUNDI" ? "SERVICE_PROVIDER" : row.primaryUserType
  const category =
    row.category === "FUNDI"
      ? "SERVICE_PROVIDER"
      : row.category === "Fundi"
        ? "Service Provider"
        : row.category
  const before = JSON.stringify({
    t: [...types].sort(),
    p: row.primaryUserType ?? null,
    c: row.category ?? null,
  })
  const after = JSON.stringify({
    t: [...userTypes].sort(),
    p: primaryUserType ?? null,
    c: category ?? null,
  })
  return { userTypes, primaryUserType, category, changed: before !== after }
}
