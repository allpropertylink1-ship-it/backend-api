import { prisma } from "../lib/prisma"

type NotificationType = "LISTING_APPROVED" | "LISTING_REJECTED" | "LISTING_EXPIRING" | "PRICE_DROP" | "SAVED_SEARCH_MATCH" | "REQUEST_MATCH" | "REQUEST_RESPONSE" | "REQUEST_MESSAGE" | "SYSTEM" | "KYC_VERIFIED" | "KYC_REJECTED" | "SERVICE_APPROVED" | "SERVICE_REJECTED" | "NEW_REVIEW" | "LISTING_VIEW_MILESTONE" | "LISTING_SAVED" | "LISTING_SHARED_META" | "LISTING_UPDATE_REMINDER"

export async function createNotification(params: {
  userId: string
  title: string
  message: string
  type: NotificationType
  link?: string
  /** Optional wa.me link: tap it to get the same details on WhatsApp. */
  waUrl?: string
}) {
  return prisma.notification.create({
    data: {
      userId: params.userId,
      title: params.title,
      message: params.message,
      type: params.type,
      link: params.link,
      waUrl: params.waUrl,
    },
  })
}
