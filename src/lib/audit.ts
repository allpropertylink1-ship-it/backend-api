import { prisma } from "./prisma"
import { Prisma } from "@prisma/client"

export interface AuditLogData {
  action: string
  entityType: string
  entityId?: string
  oldData?: unknown
  newData?: unknown
  ipAddress?: string
  adminId?: string
}

export interface AuditLogStore {
  create(data: AuditLogData): Promise<unknown>
}

const prismaAuditLogStore: AuditLogStore = {
  create(data) {
    return prisma.auditLog.create({
      data: {
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        oldData: data.oldData ?? Prisma.JsonNull,
        newData: data.newData ?? Prisma.JsonNull,
        ipAddress: data.ipAddress,
      },
    })
  },
}

// Test seam: tests stub this so integration tests never touch the database.
export const auditLogStore: AuditLogStore = prismaAuditLogStore
