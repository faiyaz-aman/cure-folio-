import "server-only";

import { sendNotification, setVapidDetails } from "web-push";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getVapidPublicKey, isWebPushConfigured } from "./config";

export interface GenericPushPayload {
  title: string;
  body: string;
  /** Optional notification tag (e.g. reminder instance UUID) so same-time doses do not replace each other. */
  tag?: string;
}

/**
 * Sends a generic (PHI-free) Web Push notification to all of a user's registered
 * browser subscriptions. Expired/invalid subscriptions (404/410) are pruned.
 */
export async function sendWebPushToUser(
  userId: string,
  payload: GenericPushPayload,
): Promise<{ sent: number; removed: number }> {
  if (!isWebPushConfigured()) return { sent: 0, removed: 0 };

  const admin = createSupabaseAdminClient();
  if (!admin) return { sent: 0, removed: 0 };

  const { data: subscriptions } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth_secret")
    .eq("user_id", userId);

  if (!subscriptions || subscriptions.length === 0) {
    return { sent: 0, removed: 0 };
  }

  setVapidDetails(
    process.env.VAPID_SUBJECT!.trim(),
    getVapidPublicKey(),
    process.env.VAPID_PRIVATE_KEY!.trim(),
  );

  let sent = 0;
  const expiredIds: string[] = [];

  for (const sub of subscriptions) {
    try {
      await sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth_secret },
        },
        JSON.stringify(payload),
        { TTL: 300, urgency: "high" },
      );
      sent += 1;
    } catch (err) {
      const statusCode =
        typeof err === "object" && err !== null && "statusCode" in err
          ? Number((err as { statusCode?: number }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        expiredIds.push(sub.id as string);
      }
    }
  }

  if (expiredIds.length > 0) {
    await admin.from("push_subscriptions").delete().in("id", expiredIds);
  }

  return { sent, removed: expiredIds.length };
}
