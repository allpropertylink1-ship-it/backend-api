import { prisma } from "./prisma"
import { createNotification } from "../services/notification"
import { sendListingNotificationEmail } from "../services/email"
import { sendWhatsApp, type WhatsappTemplateName } from "../services/whatsapp"
import { shouldDeliverPaid } from "./user-notification-prefs"
import { createListingSavedRelay } from "./whatsapp-relay"
import { config } from "../config"

const VIEW_MILESTONES = [20, 75, 140, 250, 390, 550, 600]

/** True if the given view count just hit a milestone we notify on. */
export function isViewMilestone(count: number): boolean {
  return VIEW_MILESTONES.includes(count)
}

/** Build the public listing detail URL. */
function listingUrl(city: string, slug: string): string {
  return `${config.frontendUrl}/properties/${encodeURIComponent(city.toLowerCase())}/${encodeURIComponent(slug)}`
}

/** Build a customer-details URL for the property owner to tap. */
function customerUrl(customerId: string): string {
  return `${config.frontendUrl}/users/${customerId}`
}

/** Best-effort: send in-app + email + WhatsApp (never SMS). Never throws. */
async function notifyOwner(
  ownerId: string,
  owner: { primaryUserType?: string | null; userTypes?: string[] | null; email?: string | null; phone?: string | null } | null,
  type: Parameters<typeof createNotification>[0]["type"],
  title: string,
  message: string,
  link: string | undefined,
  templateName?: WhatsappTemplateName,
  waParams?: { body: (string | number)[]; url?: string },
  extras?: { waUrl?: string | null; listingTitle?: string; eyebrow?: string },
): Promise<void> {
  if (!ownerId) return

  // In-app bell notification — always delivered, never gated.
  try {
    await createNotification({ userId: ownerId, title, message, type, link, waUrl: extras?.waUrl ?? undefined })
  } catch (error) {
    console.error("[LISTING-NOTIFICATIONS]", "createNotification failed:", error instanceof Error ? error.message : error)
  }

  if (!owner) return

  const group = "LISTING_LIFECYCLE"

  // Email — gated by shouldDeliverPaid (fail-open email).
  if (owner.email) {
    try {
      if (await shouldDeliverPaid({ userId: ownerId, user: owner, group, channel: "email" })) {
        // wa.me link: the member taps Send, then we reply with the same details
        // as a free service message (inside Meta's 24-hour window).
        await sendListingNotificationEmail({
          to: owner.email,
          subject: title,
          eyebrow: extras?.eyebrow ?? "LISTING UPDATE",
          heading: title,
          body: message,
          listingTitle: extras?.listingTitle ?? title,
          link: link ?? config.frontendUrl,
          linkLabel: "Open listing",
          waUrl: extras?.waUrl,
        })
      }
    } catch (error) {
      console.error("[LISTING-NOTIFICATIONS]", "email failed:", error instanceof Error ? error.message : error)
    }
  }

  // WhatsApp — gated by shouldDeliverPaid (fail-closed). Only if a template is configured.
  if (owner.phone && templateName) {
    try {
      if (await shouldDeliverPaid({ userId: ownerId, user: owner, group, channel: "whatsapp" })) {
        await sendWhatsApp(owner.phone, templateName, waParams ?? { body: [title, message], url: link }, {
          purpose: type,
          userId: ownerId,
        })
      }
    } catch (error) {
      console.error("[LISTING-NOTIFICATIONS]", "whatsapp failed:", error instanceof Error ? error.message : error)
    }
  }
}

/**
 * View-milestone notification for the listing owner.
 * Fired when viewCount hits 20, 75, 140, 250, 390, 550, or 600.
 */
export async function notifyViewMilestone(opts: {
  propertyId: string
  ownerId: string | null
  owner: { primaryUserType?: string | null; userTypes?: string[] | null; email?: string | null; phone?: string | null } | null
  viewCount: number
  city: string
  slug: string
  title: string
}): Promise<void> {
  if (!opts.ownerId) return
  if (!isViewMilestone(opts.viewCount)) return
  try {
    const label = opts.viewCount >= 600 ? "600+" : String(opts.viewCount)
    await notifyOwner(
      opts.ownerId,
      opts.owner,
      "LISTING_VIEW_MILESTONE",
      `${label} views on your listing`,
      `"${opts.title}" has reached ${label} views.`,
      listingUrl(opts.city, opts.slug),
      "apl_listing_view_milestone",
      { body: [opts.title, label], url: listingUrl(opts.city, opts.slug) },
      { listingTitle: opts.title, eyebrow: "LISTING VIEWS" },
    )
  } catch (error) {
    console.error("[LISTING-NOTIFICATIONS]", "view-milestone failed:", error instanceof Error ? error.message : error)
  }
}

/**
 * Saved-listing notification for the listing owner.
 * Fired only on a new save (skipDuplicates handles idempotency at the DB layer).
 */
export async function notifyListingSaved(opts: {
  propertyId: string
  ownerId: string | null
  owner: { primaryUserType?: string | null; userTypes?: string[] | null; email?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null } | null
  customerId: string
  customerFirstName: string
  customerLastName: string
  listingTitle: string
  city: string
  slug: string
}): Promise<void> {
  if (!opts.ownerId) return
  try {
    const message = `${opts.customerFirstName} ${opts.customerLastName}, saved your "${opts.listingTitle}"! Reach out to them and see if you might have what they are looking for!`
    const detailsUrl = customerUrl(opts.customerId)
    // Free WhatsApp route: member taps the link, sends the pre-filled text,
    // and gets the same details back as a service message.
    const waUrl = await createListingSavedRelay({
      userId: opts.ownerId,
      ownerFirstName: opts.owner?.firstName ?? null,
      customerFirstName: opts.customerFirstName,
      customerLastName: opts.customerLastName,
      listingTitle: opts.listingTitle,
      customerUrl: detailsUrl,
    })
    await notifyOwner(
      opts.ownerId,
      opts.owner,
      "LISTING_SAVED",
      "Someone saved your listing",
      message,
      detailsUrl,
      "apl_listing_saved",
      { body: [opts.customerFirstName, opts.customerLastName, opts.listingTitle], url: detailsUrl },
      { waUrl, listingTitle: opts.listingTitle, eyebrow: "LISTING SAVED" },
    )
  } catch (error) {
    console.error("[LISTING-NOTIFICATIONS]", "listing-saved failed:", error instanceof Error ? error.message : error)
  }
}

/**
 * Meta-share notification for the listing owner.
 * Fired when the listing is posted to Facebook/Instagram so the owner can reshare.
 */
export async function notifyListingSharedMeta(opts: {
  propertyId: string
  ownerId: string | null
  owner: { primaryUserType?: string | null; userTypes?: string[] | null; email?: string | null; phone?: string | null } | null
  listingTitle: string
  city: string
  slug: string
}): Promise<void> {
  if (!opts.ownerId) return
  try {
    await notifyOwner(
      opts.ownerId,
      opts.owner,
      "LISTING_SHARED_META",
      "Your listing was shared on Meta",
      `Your listing "${opts.listingTitle}" has been posted to our Facebook and Instagram pages. Reshare it on your own Meta accounts to get more views.`,
      listingUrl(opts.city, opts.slug),
      "apl_listing_shared_meta",
      { body: [opts.listingTitle], url: listingUrl(opts.city, opts.slug) },
      { listingTitle: opts.listingTitle, eyebrow: "SHARED ON META" },
    )
  } catch (error) {
    console.error("[LISTING-NOTIFICATIONS]", "listing-shared-meta failed:", error instanceof Error ? error.message : error)
  }
}

/**
 * 45-day listing update reminder for the listing owner.
 * Encourages updating listing info, adding images, marking availability.
 */
export async function notifyListingUpdateReminder(opts: {
  propertyId: string
  ownerId: string | null
  owner: { primaryUserType?: string | null; userTypes?: string[] | null; email?: string | null; phone?: string | null } | null
  listingTitle: string
  city: string
  slug: string
}): Promise<void> {
  if (!opts.ownerId) return
  try {
    await notifyOwner(
      opts.ownerId,
      opts.owner,
      "LISTING_UPDATE_REMINDER",
      "Time to refresh your listing",
      `Your listing "${opts.listingTitle}" has been live for 45 days. Please update the listing info, add new images, and mark it as still available or not.`,
      listingUrl(opts.city, opts.slug),
      "apl_listing_update_reminder",
      { body: [opts.listingTitle], url: listingUrl(opts.city, opts.slug) },
      { listingTitle: opts.listingTitle, eyebrow: "LISTING UPDATE" },
    )
  } catch (error) {
    console.error("[LISTING-NOTIFICATIONS]", "listing-update-reminder failed:", error instanceof Error ? error.message : error)
  }
}
