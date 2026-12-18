import { prisma } from "../lib/prisma"

type NotificationType = "LISTING_APPROVED" | "LISTING_REJECTED" | "LISTING_EXPIRING" | "PRICE_DROP" | "SAVED_SEARCH_MATCH" | "REQUEST_MATCH" | "REQUEST_RESPONSE" | "REQUEST_MESSAGE" | "SYSTEM" | "KYC_VERIFIED" | "KYC_REJECTED" | "SERVICE_APPROVED" | "SERVICE_REJECTED" | "NEW_REVIEW"

export async function createNotification(params: {
  userId: string
  title: string
  message: string
  type: NotificationType
  link?: string
}) {
  return prisma.notification.create({
    data: {
      userId: params.userId,
      title: params.title,
      message: params.message,
      type: params.type,
      link: params.link,
    },
  })
}
