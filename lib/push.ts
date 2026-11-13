import { localClock } from "./inventory.ts";

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

export function parseSubscription(value: unknown): Subscription | null {
  if (!value || typeof value !== "object" || !("endpoint" in value) || !("keys" in value)) return null;
  const { endpoint, keys } = value;
  if (typeof endpoint !== "string" || endpoint.length > 2048 || !keys || typeof keys !== "object" ||
    !("p256dh" in keys) || !("auth" in keys) || typeof keys.p256dh !== "string" || typeof keys.auth !== "string" ||
    !/^[\w-]{87}$/.test(keys.p256dh) || !/^[\w-]{22}$/.test(keys.auth)) return null;
  try {
    const url = new URL(endpoint);
    const host = url.hostname;
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      !(host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" ||
        host === "web.push.apple.com" || host.endsWith(".web.push.apple.com"))) return null;
    return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
  } catch { return null; }
}

export function validTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(zone)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; }
  catch { return false; }
}

export function deliveryDay(now: Date, zone: string, time: string) {
  const local = localClock(now, zone);
  return local.time >= time.slice(0, 5) ? local.day : null;
}
