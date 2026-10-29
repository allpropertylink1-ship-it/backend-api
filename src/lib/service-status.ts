/**
 * ServiceListing status alignment (code-only, no schema change).
 *
 * ServiceListing.status is a raw string column (@default("ACTIVE")) that holds
 * "ACTIVE" | "INACTIVE" today. Property uses the PropertyStatus enum
 * (AVAILABLE | SOLD | RENTED). There is no 1:1 enum equivalent for INACTIVE in
 * PropertyStatus, so this is an additive alignment layer: a TypeScript type
 * alias plus a mapping helper for unified UI rendering. The DB column type is
 * intentionally left untouched so existing `status: "ACTIVE"` queries keep
 * working and no cPanel `db push` migration is required.
 *
 * NOTE (cPanel / db push only): converting ServiceListing.status to a real
 * Prisma enum would require a schema change + `db push --accept-data-loss` and
 * risks data loss / client drift. Do NOT change the column type without a
 * coordinated migration plan.
 */
export type ServiceStatus = "ACTIVE" | "INACTIVE"

/**
 * Map a ServiceListing status to the closest unified status for UI use.
 * - "ACTIVE"  -> "AVAILABLE"
 * - "INACTIVE" -> "INACTIVE" (no PropertyStatus equivalent; UI should treat
 *   as not-available / not publicly promotable)
 */
export function toPropertyStatus(
  serviceStatus: ServiceStatus,
): "AVAILABLE" | "SOLD" | "RENTED" | "INACTIVE" {
  switch (serviceStatus) {
    case "ACTIVE":
      return "AVAILABLE"
    case "INACTIVE":
      return "INACTIVE"
  }
}

/**
 * Reverse mapping: unified status -> ServiceStatus. Only AVAILABLE has a
 * direct service equivalent; anything else maps to INACTIVE.
 */
export function toServiceStatus(
  status: "AVAILABLE" | "SOLD" | "RENTED" | "INACTIVE",
): ServiceStatus {
  return status === "AVAILABLE" ? "ACTIVE" : "INACTIVE"
}
