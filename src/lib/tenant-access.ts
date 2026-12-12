import { prisma } from "./prisma"

/**
 * A property is managed by its owner (agentId === userId), an admin, or an
 * APL representative whose aplAgentId matches the owner's. Mirrors the rule
 * used by routes/properties.ts so tenant/lease writes cannot widen access.
 */
type PropertyManagerRow = {
  agentId: string | null
  agent: { aplAgentId: string | null } | null
}

type Caller = {
  userId: string
  role: string
  authMethod?: string
  aplAgentId?: string | null
}

export function isPropertyManager(property: PropertyManagerRow, user: Caller): boolean {
  if (user.role === "ADMIN" || user.authMethod === "admin") return true
  if (property.agentId === user.userId) return true
  if (user.aplAgentId && property.agent?.aplAgentId === user.aplAgentId) return true
  return false
}

/**
 * Leases are private between the owner and the tenant. Only the owner (or an
 * admin) may read or change them — an APL representative must not see them.
 */
export function isOwnerOrAdmin(property: { agentId: string | null }, user: Caller): boolean {
  if (user.role === "ADMIN" || user.authMethod === "admin") return true
  return property.agentId === user.userId
}

export async function canManageProperty(propertyId: string, user: Caller): Promise<boolean> {
  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { agentId: true, agent: { select: { aplAgentId: true } } },
  })
  if (!property) return false
  return isPropertyManager(property, user)
}

/**
 * One tenant record with the facts every tenant-era route needs: the linked
 * account, the unit, and the owner/rep of the property. Routes use this to
 * check access without repeating the nested selects.
 */
export type TenantScope = {
  id: string
  userId: string
  unitId: string
  propertyId: string
  isActive: boolean
  agentId: string | null
  aplAgentId: string | null
}

export async function loadTenantScope(tenantId: string): Promise<TenantScope | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      userId: true,
      propertyUnitId: true,
      isActive: true,
      propertyUnit: {
        select: {
          propertyId: true,
          property: { select: { agentId: true, agent: { select: { aplAgentId: true } } } },
        },
      },
    },
  })
  if (!tenant) return null
  return {
    id: tenant.id,
    userId: tenant.userId,
    unitId: tenant.propertyUnitId,
    propertyId: tenant.propertyUnit.propertyId,
    isActive: tenant.isActive,
    agentId: tenant.propertyUnit.property.agentId,
    aplAgentId: tenant.propertyUnit.property.agent?.aplAgentId ?? null,
  }
}

/** The tenant record of the logged-in account, or null. */
export async function loadTenantScopeForUser(userId: string): Promise<TenantScope | null> {
  const row = await prisma.tenant.findUnique({ where: { userId }, select: { id: true } })
  if (!row) return null
  return loadTenantScope(row.id)
}

/** True when the caller owns (or administers) the property behind a tenant. */
export function canManageTenant(scope: TenantScope, user: Caller): boolean {
  return isPropertyManager({ agentId: scope.agentId, agent: { aplAgentId: scope.aplAgentId } }, user)
}

/** True when the caller is the tenant account itself. */
export function isOwnTenant(scope: TenantScope, user: Caller): boolean {
  return scope.userId === user.userId && user.authMethod === "user"
}

/** True when the caller is the logged-in tenant account itself. */
export async function getTenantForUser(userId: string) {
  return prisma.tenant.findUnique({
    where: { userId },
    include: {
      propertyUnit: { include: { property: { select: { id: true, title: true, internalName: true, city: true, region: true, address: true, agentId: true } } } },
      user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
    },
  })
}
