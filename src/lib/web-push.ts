export type WebPushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

export type WebPushSubscriptionInput = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
};

const ALLOWED_PUSH_HOST_EXACT = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "updates-autopush.stage.mozaws.net",
  "updates-autopush.dev.mozaws.net",
  "web.push.apple.com",
  "notify.windows.com",
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  ".push.services.mozilla.com",
  ".push.apple.com",
  ".notify.windows.com",
  ".push.samsungosp.com",
  ".push.opera.com",
];

function isBase64Url(value: string): boolean {
  return /^[A-Za-z0-9_-]+=*$/.test(value);
}

/**
 * Validates that a Web Push endpoint uses HTTPS and belongs to a known browser
 * push relay host (blocking loopback, private IP, and arbitrary outbound URLs).
 */
export function isValidPushEndpointUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== "443") return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return false;
  if (ALLOWED_PUSH_HOST_EXACT.has(host)) return true;
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function validatePushSubscriptionInput(
  raw: unknown,
): { ok: true; value: WebPushSubscriptionInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, message: "Invalid push subscription payload." };
  }
  const obj = raw as Record<string, unknown>;
  const endpoint = typeof obj["endpoint"] === "string" ? obj["endpoint"].trim() : "";
  if (!isValidPushEndpointUrl(endpoint)) {
    return { ok: false, message: "Push subscription endpoint is not from a supported browser." };
  }
  const keysRaw = obj["keys"];
  if (!keysRaw || typeof keysRaw !== "object" || Array.isArray(keysRaw)) {
    return { ok: false, message: "Push subscription encryption keys are missing." };
  }
  const keys = keysRaw as Record<string, unknown>;
  const p256dh = typeof keys["p256dh"] === "string" ? keys["p256dh"].trim() : "";
  const auth = typeof keys["auth"] === "string" ? keys["auth"].trim() : "";
  if (p256dh.length < 40 || p256dh.length > 200 || !isBase64Url(p256dh)) {
    return { ok: false, message: "Invalid push subscription p256dh key." };
  }
  if (auth.length < 16 || auth.length > 80 || !isBase64Url(auth)) {
    return { ok: false, message: "Invalid push subscription auth key." };
  }
  const userAgent =
    typeof obj["userAgent"] === "string" && obj["userAgent"].trim()
      ? obj["userAgent"].trim().slice(0, 200)
      : undefined;
  return {
    ok: true,
    value: {
      endpoint,
      keys: { p256dh, auth },
      ...(userAgent ? { userAgent } : {}),
    },
  };
}

export function maskPushEndpoint(endpoint: string): string {
  try {
    const parsed = new URL(endpoint);
    const tail = parsed.pathname.slice(-8) || "";
    return `${parsed.hostname}/…${tail}`;
  } catch {
    return "push-device";
  }
}

export function safeNotificationUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return "/orders";
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/orders";
  return trimmed.slice(0, 300);
}

export function buildWebPushPayload(input: WebPushPayload): string {
  return JSON.stringify({
    title: (input.title || "Chopify order update").trim().slice(0, 120),
    body: (input.body || "Open Chopify to view your update.").trim().slice(0, 320),
    url: safeNotificationUrl(input.url),
    tag: (input.tag || "chopify-alert").trim().slice(0, 80),
  });
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = globalThis.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
