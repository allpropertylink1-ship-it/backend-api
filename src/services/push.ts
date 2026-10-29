/**
 * Push notification skeleton.
 *
 * FCM / APNS are not configured yet. This stub logs the send so that
 * notification code (notifySoldForFavorites, owner-sold, etc.) can call it
 * today and be wired to a real provider later without changing call sites.
 */
export async function sendPush(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  console.log(
    `[PUSH-STUB] to=${userId} title="${title}" body="${body}" data=${JSON.stringify(data ?? {})}`,
  )
  // No provider configured — intentionally a no-op beyond logging.
}
