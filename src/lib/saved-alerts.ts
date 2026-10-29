import { prisma } from "./prisma"
import { slugifyCity } from "./slug"
import { Prisma } from "@prisma/client"
import { createNotification } from "../services/notification"
import { sendEmail } from "../services/email"
import { sendWhatsApp } from "../services/whatsapp"
import { sendPush } from "../services/push"
import { isUnderAlertCap } from "./alert-channel"
import { shouldDeliverPaid } from "./user-notification-prefs"

/**
 * Notifications for users who favorited a property:
 *  - price drop  → in-app `PRICE_DROP` + (opt-in) WhatsApp `apl_price_drop`
 *  - removal     → in-app `SYSTEM` (never WhatsApp — no template, low value)
 * All helpers fail open on errors — a notification hiccup must never break
 * the property edit that triggered it.
 */

function fmt(n: Prisma.Decimal | number | null | undefined): string {
  const v = typeof n === "number" ? n : n === null || n === undefined ? null : Number(n)
  if (v === null || Number.isNaN(v)) return "—"
  return `KES ${v.toLocaleString()}`
}

function propertyPath(p: { city: string; slug: string; propertyType: string }): string {
  const base = (p.propertyType || "").toUpperCase() === "LAND" ? "/land" : "/properties"
  return `${base}/${slugifyCity(p.city)}/${p.slug}`
}

/**
 * Fire PRICE_DROP alerts for everyone who favorited this property. Only sends
 * when newPrice < oldPrice. WhatsApp is opt-in (`User.notifyPriceDropWhatsApp`)
 * and budget-gated (2 conversations/user/Nairobi-day).
 */
export async function notifyPriceDropForFavorites(opts: {
  propertyId: string
  oldPrice: Prisma.Decimal | number | null | undefined
  newPrice: Prisma.Decimal | number | null | undefined
}): Promise<void> {
  const newPrice = opts.newPrice === null || opts.newPrice === undefined ? null : Number(opts.newPrice)
  const oldPrice = opts.oldPrice === null || opts.oldPrice === undefined ? null : Number(opts.oldPrice)
  if (newPrice === null || oldPrice === null || newPrice >= oldPrice) return

  try {
    const [favorites, property] = await Promise.all([
      prisma.favorite.findMany({ where: { propertyId: opts.propertyId }, select: { userId: true } }),
      prisma.property.findUnique({
        where: { id: opts.propertyId },
        select: { title: true, city: true, slug: true, propertyType: true },
      }),
    ])
    if (favorites.length === 0 || !property) return

    const userIds = Array.from(new Set(favorites.map((f) => f.userId)))
    const title = property.title
    const link = propertyPath(property)
    const message = `"${title}" dropped from ${fmt(oldPrice)} to ${fmt(newPrice)}.`

    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: "PRICE_DROP" as const,
        title: "Price drop on a saved listing",
        message,
        link,
      })),
    })

    // WhatsApp opt-in: skip users without a verified phone or with the flag off.
    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, phoneVerified: true, notifyPriceDropWhatsApp: true },
      select: { id: true, phone: true, primaryUserType: true, userTypes: true },
    })

    // Admin channel policy + user prefs (master gate) — a blocked WhatsApp cell
    // overrides the per-user opt-in.
    for (const u of users) {
      if (!u.phone) continue
      if (!(await shouldDeliverPaid({ userId: u.id, user: u, group: "PRICE_DROP", channel: "whatsapp" }))) continue
      try {
        if (!(await isUnderAlertCap(u.id, "WHATSAPP"))) continue
        await sendWhatsApp(
          u.phone,
          "apl_price_drop",
          { body: [title, fmt(oldPrice), fmt(newPrice)], url: link },
          { purpose: "PRICE_DROP_ALERT", userId: u.id },
        )
      } catch { /* best-effort per user */ }
    }
  } catch (error) {
    console.error("[SAVED-ALERTS]", "Price-drop notify failed:", error instanceof Error ? error.message : error)
  }
}

/**
 * Fire a SYSTEM notification when a favorited listing is soft-deleted/removed,
 * so savers learn the home they shortlisted is gone.
 */
export async function notifyRemovalForFavorites(opts: {
  propertyId: string
  title: string
}): Promise<void> {
  try {
    const favorites = await prisma.favorite.findMany({ where: { propertyId: opts.propertyId }, select: { userId: true } })
    if (favorites.length === 0) return
    const userIds = Array.from(new Set(favorites.map((f) => f.userId)))
    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: "SYSTEM" as const,
        title: "A saved listing was removed",
        message: `"${opts.title}" is no longer available on All Property Link.`,
      })),
    })
  } catch (error) {
    console.error("[SAVED-ALERTS]", "Removal notify failed:", error instanceof Error ? error.message : error)
  }
}

/**
 * Fire LISTING_SOLD/RENTED notifications for everyone who favorited this property.
 * In-app always; email gated by LISTING_LIFECYCLE; WhatsApp opt-in + caps.
 */
export async function notifySoldForFavorites(opts: {
  propertyId: string
  title: string
  status: "SOLD" | "RENTED"
}): Promise<void> {
  try {
    const favorites = await prisma.favorite.findMany({ where: { propertyId: opts.propertyId }, select: { userId: true } })
    if (favorites.length === 0) return
    const userIds = Array.from(new Set(favorites.map((f) => f.userId)))

    const property = await prisma.property.findUnique({
      where: { id: opts.propertyId },
      select: { title: true, city: true, slug: true, propertyType: true },
    })
    if (!property) return

    const userIdsArr = userIds
    const title = property.title
    const link = `${(property.propertyType || "").toUpperCase() === "LAND" ? "/land" : "/properties"}/${slugifyCity(property.city)}/${property.slug}`
    const verb = opts.status === "SOLD" ? "sold" : "rented out"
    const type = opts.status === "SOLD" ? "LISTING_SOLD" : "LISTING_RENTED"
    const message = `"${title}" has been ${verb}.`

    // In-app notification (always)
    await prisma.notification.createMany({
      data: userIdsArr.map((userId) => ({
        userId,
        type: type as "LISTING_SOLD" | "LISTING_RENTED",
        title: "A saved listing is no longer available",
        message,
        link,
      })),
    })

    // Push to savers (best-effort; stub until FCM/APNS is configured).
    for (const userId of userIdsArr) {
      try {
        await sendPush(userId, `A saved listing is ${verb}`, message, {
          propertyId: opts.propertyId,
          status: opts.status,
          type,
          link,
        })
      } catch { /* best-effort per user */ }
    }

    // Email (gated by LISTING_LIFECYCLE)
    const users = await prisma.user.findMany({
      where: { id: { in: userIdsArr }, deletedAt: null },
      select: { id: true, email: true, primaryUserType: true, userTypes: true },
    })
    for (const u of users) {
      if (!u.email) continue
      if (!(await shouldDeliverPaid({ userId: u.id, user: u, group: "LISTING_LIFECYCLE", channel: "email" }))) continue
      try {
        const { sendMemberVerdictEmail } = await import("../services/email")
        await sendMemberVerdictEmail({
          to: u.email,
          headline: `A saved listing was ${opts.status.toLowerCase()}`,
          body: `"${title}" has been ${opts.status.toLowerCase()} and is no longer available on All Property Link.`,
          link,
          ctaLabel: "View archive",
        })
      } catch { /* best-effort per user */ }
    }

    // WhatsApp (opt-in + caps) - template apl_listing_sold
    const soldUsers = await prisma.user.findMany({
      where: { id: { in: userIdsArr }, phoneVerified: true },
      select: { id: true, phone: true, primaryUserType: true, userTypes: true },
    })
    const isRented = opts.status === "RENTED"
    const statusLabel = isRented ? "RENTED" : "SOLD"
    for (const u of soldUsers) {
      if (!u.phone) continue
      if (!(await shouldDeliverPaid({ userId: u.id, user: u, group: "LISTING_LIFECYCLE", channel: "whatsapp" }))) continue
      try {
        if (!(await isUnderAlertCap(u.id, "WHATSAPP"))) continue
        await sendWhatsApp(
          u.phone,
          "apl_listing_sold",
          { body: [title, property.city, statusLabel], url: link },
          { purpose: "LISTING_LIFECYCLE_ALERT", userId: u.id },
        )
      } catch { /* best-effort per user */ }
    }
  } catch (error) {
    console.error("[SAVED-ALERTS]", "Sold notify failed:", error instanceof Error ? error.message : error)
  }
}