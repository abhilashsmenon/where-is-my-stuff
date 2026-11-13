import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { deliveryDay, parseSubscription, validTimeZone } from "../../../../lib/push";

export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("Authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return json({ error: "Unauthorized" }, 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!url || !serviceKey || !subject || !publicKey || !privateKey) return json({ error: "Push is not configured" }, 503);

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let after = "00000000-0000-0000-0000-000000000000";
  let sent = 0;
  let failures = 0;
  try {
    for (;;) {
      const { data: preferences, error } = await db.from("push_preferences").select("user_id,endpoint,subscription,timezone,delivery_time")
        .gt("user_id", after).order("user_id").limit(50);
      if (error) throw error;
      if (!preferences.length) break;
      after = preferences[preferences.length - 1].user_id;
      for (let index = 0; index < preferences.length; index += 5) {
        await Promise.all(preferences.slice(index, index + 5).map(async preference => {
          const subscription = parseSubscription(preference.subscription);
          if (!subscription || subscription.endpoint !== preference.endpoint || !validTimeZone(preference.timezone)) return;
          const day = deliveryDay(new Date(), preference.timezone, preference.delivery_time);
          if (!day) return;

          // Keep the claim after ambiguous network errors so overlapping jobs cannot send twice.
          const { data: claimed, error: claimError } = await db.rpc("claim_daily_reminder", {
            recipient: preference.user_id, local_date: day, expected_endpoint: preference.endpoint,
            expected_timezone: preference.timezone, expected_time: preference.delivery_time,
          });
          if (claimError) throw claimError;
          if (!claimed) return;

          try {
            await sendNotification(subscription, JSON.stringify({
              title: "Use Soon", body: "You have food reminders to review.", url: "/#soon",
            }), { TTL: 1800, timeout: 7000, vapidDetails: { subject, publicKey, privateKey } });
            sent++;
          } catch (reason) {
            const code = reason && typeof reason === "object" && "statusCode" in reason ? reason.statusCode : null;
            if (code === 404 || code === 410) {
              const cleanup = await db.from("push_preferences").delete().eq("user_id", preference.user_id).eq("endpoint", preference.endpoint);
              if (cleanup.error) throw cleanup.error;
            } else {
              failures++;
              if (code === 429) {
                const released = await db.from("push_deliveries").delete().eq("user_id", preference.user_id).eq("local_day", day);
                if (released.error) throw released.error;
              }
            }
          }
        }));
      }
    }
    const cutoff = new Date(Date.now() - 35 * 86_400_000).toISOString().slice(0, 10);
    const cleanup = await db.from("push_deliveries").delete().lt("local_day", cutoff);
    if (cleanup.error) throw cleanup.error;
    return json({ sent, failures }, failures ? 502 : 200);
  } catch {
    return json({ sent, failures, error: "Reminder job failed." }, 500);
  }
}
