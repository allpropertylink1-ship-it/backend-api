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
  userId?: string | null
}

export interface AuditLogStore {
  create(data: AuditLogData): Promise<unknown>
}

// NOTE (schema check 2026-10-09): prisma AuditLog has only `userId` —
// there is NO `adminId` column (Admin lives in a separate `admins` table,
// so an admin id would violate the user FK). Admin attribution is therefore
// persisted inside `newData` ({ ..., adminId }) + `ipAddress`, never as a
// `userId` value. `userId` is only set when it is a real User id.
const prismaAuditLogStore: AuditLogStore = {
  create(data) {
    let mergedNewData: unknown = data.newData ?? Prisma.JsonNull
    if (data.adminId) {
      if (
        mergedNewData &&
        typeof mergedNewData === "object" &&
        !Array.isArray(mergedNewData) &&
        (mergedNewData as object).constructor === Object
      ) {
        mergedNewData = {
          ...(mergedNewData as Record<string, unknown>),
          adminId: data.adminId,
        }
      } else if (
        mergedNewData === Prisma.JsonNull ||
        mergedNewData === null ||
        mergedNewData === undefined
      ) {
        mergedNewData = { adminId: data.adminId }
      }
      // Primitive/array newData shapes are left untouched so existing
      // readers never break; the adminId is still available via callers
      // that pass object newData (the convention in admin routes).
    }
    return prisma.auditLog.create({
      data: {
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        oldData: (data.oldData ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue,
        newData: mergedNewData as unknown as Prisma.InputJsonValue,
        ipAddress: data.ipAddress,
        userId: data.userId ?? null,
      },
    })
  },
}

// Test seam: tests stub this so integration tests never touch the database.
export const auditLogStore: AuditLogStore = prismaAuditLogStore
