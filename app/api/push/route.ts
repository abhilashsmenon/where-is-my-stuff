import { createClient } from "@supabase/supabase-js";
import { parseSubscription, validTimeZone } from "../../../lib/push";

const options = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const result = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function userClient(request: Request) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([^ ]+)$/)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !key) return null;
  const db = createClient(url, key, { auth: options, global: { headers: { Authorization: "Bearer " + token } } });
  const { data: { user }, error } = await db.auth.getUser(token);
  return user && !error ? { db, user } : null;
}

const configured = () => Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY &&
  process.env.VAPID_SUBJECT && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.CRON_SECRET);

export async function GET(request: Request) {
  const client = await userClient(request);
  if (!client) return result({ error: "Sign in first." }, 401);
  const { data, error } = await client.db.from("push_preferences").select("timezone, delivery_time").eq("user_id", client.user.id).maybeSingle();
  return error ? result({ error: "Could not load your preferences." }, 500) : result({ configured: configured(), preference: data });
}

export async function PUT(request: Request) {
  const client = await userClient(request);
  if (!client) return result({ error: "Sign in first." }, 401);
  if (!configured()) return result({ error: "Push is not configured on the server." }, 503);
  const payload = await request.json().catch(() => null);
  const subscription = parseSubscription(payload?.subscription);
  if (!subscription || !validTimeZone(payload?.timezone) || typeof payload?.time !== "string" ||
    !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(payload.time)) {
    return result({ error: "Check the device subscription, delivery time, and time zone." }, 400);
  }
  const { error } = await client.db.from("push_preferences").upsert({
    user_id: client.user.id, endpoint: subscription.endpoint, subscription, timezone: payload.timezone, delivery_time: payload.time,
  }, { onConflict: "user_id" });
  return error ? result({ error: "Could not save this device. Check that it isn’t registered to another account." }, 409) : result({ ok: true });
}

export async function DELETE(request: Request) {
  const client = await userClient(request);
  if (!client) return result({ error: "Sign in first." }, 401);
  const body = request.body ? await request.json().catch(() => null) : undefined;
  if (body !== undefined && (typeof body?.endpoint !== "string" || body.endpoint.length > 2048)) {
    return result({ error: "Invalid subscription endpoint." }, 400);
  }
  const endpoint = body?.endpoint;
  const query = client.db.from("push_preferences").delete().eq("user_id", client.user.id);
  const { error } = await (endpoint ? query.eq("endpoint", endpoint) : query);
  return error ? result({ error: "Could not disable push." }, 500) : result({ ok: true });
}
