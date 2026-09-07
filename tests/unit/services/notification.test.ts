import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", () => ({
  prisma: {
    notification: {
      create: vi.fn(),
    },
  },
}))

import { createNotification } from "@/services/notification"
import { prisma } from "@/lib/prisma"

describe("createNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("creates notification with all required fields", async () => {
    ;(prisma.notification.create as any).mockResolvedValue({ id: "notif-1" })

    const result = await createNotification({
      userId: "user-123",
      title: "Test Notification",
      message: "This is a test message",
      type: "SYSTEM",
      link: "/dashboard/listings",
    })

    expect(result).toEqual({ id: "notif-1" })
    expect(prisma.notification.create).toHaveBeenCalledOnce()
    expect(prisma.notification.create).toHaveBeenCalledWith({
      data: {
        userId: "user-123",
        title: "Test Notification",
        message: "This is a test message",
        type: "SYSTEM",
        link: "/dashboard/listings",
      },
    })
  })

  it("creates notification without optional link", async () => {
    ;(prisma.notification.create as any).mockResolvedValue({ id: "notif-2" })

    const result = await createNotification({
      userId: "user-456",
      title: "No Link",
      message: "Message without link",
      type: "KYC_VERIFIED",
    })

    expect(result).toEqual({ id: "notif-2" })
    expect(prisma.notification.create).toHaveBeenCalledWith({
      data: {
        userId: "user-456",
        title: "No Link",
        message: "Message without link",
        type: "KYC_VERIFIED",
        link: undefined,
      },
    })
  })

  it("accepts all notification types", async () => {
    const types = [
      "LISTING_APPROVED",
      "LISTING_REJECTED",
      "LISTING_EXPIRING",
      "PRICE_DROP",
      "SAVED_SEARCH_MATCH",
      "SYSTEM",
      "KYC_VERIFIED",
      "KYC_REJECTED",
      "SERVICE_APPROVED",
      "SERVICE_REJECTED",
      "NEW_REVIEW",
    ] as const

    for (const type of types) {
      ;(prisma.notification.create as any).mockResolvedValue({ id: `notif-${type}` })
      const result = await createNotification({
        userId: "user-1",
        title: "Test",
        message: "Test",
        type,
      })
      expect(result.id).toBe(`notif-${type}`)
    }
  })

  it("throws when prisma throws", async () => {
    ;(prisma.notification.create as any).mockRejectedValue(new Error("DB error"))

    await expect(
      createNotification({
        userId: "user-1",
        title: "Test",
        message: "Test",
        type: "SYSTEM",
      })
    ).rejects.toThrow("DB error")
  })
})