export type WebPushAction = {
  action: string;
  title: string;
};

export type OrderTrackingPushStage =
  "placed" | "preparing" | "ready" | "picked_up" | "at_gate" | "delivered" | "cancelled";

export type VendorOrderPushStage = "new" | "receipt_uploaded" | "accepted" | "cancelled";

export type WebPushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  orderNumber?: string;
  requireInteraction?: boolean;
  renotify?: boolean;
  urgent?: boolean;
  repeatAlert?: boolean;
  stopAlert?: boolean;
  clearOnClose?: boolean;
  autoCloseMs?: number;
  actions?: WebPushAction[];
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

/**
 * Stable notification tag shared across every stage of one order so browsers
 * replace/update a single persistent tracking card in-place instead of stacking.
 */
export function getOrderTrackingTag(orderNumber: string): string {
  const cleaned = orderNumber
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return `order-track-${cleaned || "live"}`.slice(0, 80);
}

/**
 * Stable notification tag for an incoming vendor order alert so updates
 * (receipt uploaded, accepted, cancelled) replace or clear the exact card.
 */
export function getVendorOrderAlertTag(orderNumber: string): string {
  const cleaned = orderNumber
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return `vendor-order-${cleaned || "live"}`.slice(0, 80);
}

export function buildVendorOrderAlertPushPayload(input: {
  orderNumber: string;
  stage: VendorOrderPushStage;
  itemsSummary?: string;
  foodTotalPesewas?: number;
  customerName?: string;
  paidLabel?: string;
}): WebPushPayload {
  const orderNumber = input.orderNumber.trim();
  const tag = getVendorOrderAlertTag(orderNumber);
  const items = input.itemsSummary?.trim() || "New lunch order";
  const customer = input.customerName?.trim() || "A customer";
  const totalText =
    typeof input.foodTotalPesewas === "number" && Number.isFinite(input.foodTotalPesewas)
      ? `GH¢${(Math.max(0, Math.round(input.foodTotalPesewas)) / 100).toFixed(2)}`
      : "";
  const paidNote = input.paidLabel?.trim() ? ` · ${input.paidLabel.trim()}` : "";

  if (input.stage === "accepted") {
    return {
      title: `Accepted · ${orderNumber}`,
      body: "Order accepted. Alarm cleared.",
      url: "/vendor",
      tag,
      orderNumber,
      requireInteraction: false,
      renotify: false,
      urgent: false,
      repeatAlert: false,
      stopAlert: true,
      clearOnClose: true,
      autoCloseMs: 3500,
    };
  }
  if (input.stage === "cancelled") {
    return {
      title: `Cancelled · ${orderNumber}`,
      body: "Order was cancelled. Alarm cleared.",
      url: "/vendor",
      tag,
      orderNumber,
      requireInteraction: false,
      renotify: false,
      urgent: false,
      repeatAlert: false,
      stopAlert: true,
      clearOnClose: true,
      autoCloseMs: 4000,
    };
  }
  if (input.stage === "receipt_uploaded") {
    return {
      title: `URGENT Receipt · ${orderNumber}`,
      body: `${customer} uploaded a MoMo payment screenshot${totalText ? ` (${totalText})` : ""}. Tap to verify and accept now.`,
      url: "/vendor",
      tag,
      orderNumber,
      requireInteraction: true,
      renotify: true,
      urgent: true,
      repeatAlert: true,
      actions: [{ action: "open", title: "Verify & Accept" }],
    };
  }
  return {
    title: `NEW ORDER · ${orderNumber}`,
    body: `${items}${totalText ? ` · ${totalText}` : ""}${paidNote}. Tap to accept immediately.`,
    url: "/vendor",
    tag,
    orderNumber,
    requireInteraction: true,
    renotify: true,
    urgent: true,
    repeatAlert: true,
    actions: [{ action: "open", title: "Accept Order" }],
  };
}

export const COURIER_STANDBY_TAG = "chopify-courier-standby";

export type CourierOrderPushStage = "ready" | "claimed" | "cancelled";

export function getCourierOrderAlertTag(orderNumber: string): string {
  const cleaned = orderNumber
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return `courier-order-${cleaned || "live"}`.slice(0, 80);
}

export function buildCourierOrderAlertPushPayload(input: {
  orderNumber: string;
  stage: CourierOrderPushStage;
  vendorName?: string | undefined;
  vendorLocation?: string | undefined;
  dropTypeLabel?: string | undefined;
  deliveryFeePesewas?: number | undefined;
}): WebPushPayload {
  const orderNumber = input.orderNumber.trim();
  const tag = getCourierOrderAlertTag(orderNumber);
  const url = `/courier?order=${encodeURIComponent(orderNumber)}`;

  if (input.stage === "claimed" || input.stage === "cancelled") {
    return {
      title:
        input.stage === "claimed"
          ? `Run claimed · ${orderNumber}`
          : `Run cancelled · ${orderNumber}`,
      body:
        input.stage === "claimed"
          ? "Order accepted. Alarm cleared."
          : "Order cancelled. Alarm cleared.",
      url: "/courier",
      tag,
      orderNumber,
      requireInteraction: false,
      renotify: false,
      urgent: false,
      repeatAlert: false,
      stopAlert: true,
      clearOnClose: true,
      autoCloseMs: 3500,
    };
  }

  const vendor = input.vendorName?.trim() || "a Chopify kitchen";
  const location = input.vendorLocation?.trim() ? ` (${input.vendorLocation.trim()})` : "";
  const dropType = input.dropTypeLabel?.trim() || "Delivery";
  const feeText =
    typeof input.deliveryFeePesewas === "number" && Number.isFinite(input.deliveryFeePesewas)
      ? `GH¢${(Math.max(0, Math.round(input.deliveryFeePesewas)) / 100).toFixed(2)}`
      : "";

  return {
    title: `DELIVERY READY · ${orderNumber}`,
    body: `${vendor}${location} · ${dropType}${feeText ? ` · Earn ${feeText}` : ""}. Tap to accept now!`,
    url,
    tag,
    orderNumber,
    requireInteraction: true,
    renotify: true,
    urgent: true,
    repeatAlert: true,
    actions: [{ action: "open", title: "Accept Run" }],
  };
}

function buildProgressBar(step: number, totalSteps: number): string {
  const clamped = Math.max(0, Math.min(totalSteps, step));
  return `${"■".repeat(clamped)}${"□".repeat(totalSteps - clamped)}`;
}

export function buildOrderTrackingPushPayload(input: {
  orderNumber: string;
  stage: OrderTrackingPushStage;
  vendorName: string;
  dropPoint: string;
  handoverCode: string;
  courierName?: string | null;
}): WebPushPayload {
  const orderNumber = input.orderNumber.trim();
  const tag = getOrderTrackingTag(orderNumber);
  const url = `/orders?order=${encodeURIComponent(orderNumber)}`;
  const vendor = input.vendorName.trim() || "your kitchen";
  const drop = input.dropPoint.trim() || "your drop point";
  const code = input.handoverCode.trim();
  const courier = input.courierName?.trim() || "Your Chopify courier";

  if (input.stage === "placed") {
    return {
      title: `Order placed · ${orderNumber}`,
      body: `${buildProgressBar(1, 5)} Sent to ${vendor}. This tracker stays updated until delivery.${code ? ` PIN: ${code}` : ""}`,
      url,
      tag,
      requireInteraction: true,
      renotify: false,
      actions: [{ action: "track", title: "Track order" }],
    };
  }
  if (input.stage === "preparing") {
    return {
      title: `Cooking now · ${orderNumber}`,
      body: `${buildProgressBar(2, 5)} ${vendor} is preparing your meal. We'll update this when it's ready.`,
      url,
      tag,
      requireInteraction: true,
      renotify: true,
      actions: [{ action: "track", title: "Track order" }],
    };
  }
  if (input.stage === "ready") {
    return {
      title: `Ready for pickup · ${orderNumber}`,
      body: `${buildProgressBar(3, 5)} Packed at ${vendor} and waiting for a courier.${code ? ` Handover PIN: ${code}` : ""}`,
      url,
      tag,
      requireInteraction: true,
      renotify: true,
      actions: [{ action: "track", title: "Track order" }],
    };
  }
  if (input.stage === "picked_up") {
    return {
      title: `On the way · ${orderNumber}`,
      body: `${buildProgressBar(4, 5)} ${courier} picked up your order and is heading to ${drop}.${code ? ` PIN: ${code}` : ""}`,
      url,
      tag,
      requireInteraction: true,
      renotify: true,
      actions: [{ action: "track", title: "Track live" }],
    };
  }
  if (input.stage === "at_gate") {
    return {
      title: `Courier arrived · ${orderNumber}`,
      body: `${buildProgressBar(5, 5)} ${courier} is at ${drop}.${code ? ` Share handover PIN: ${code}` : ""}`,
      url,
      tag,
      requireInteraction: true,
      renotify: true,
      actions: [{ action: "track", title: "Show PIN" }],
    };
  }
  if (input.stage === "cancelled") {
    return {
      title: `Order cancelled · ${orderNumber}`,
      body: `Your order from ${vendor} has been cancelled. This tracker will clear shortly.`,
      url,
      tag,
      requireInteraction: false,
      renotify: true,
      clearOnClose: true,
      autoCloseMs: 8000,
      actions: [{ action: "dismiss", title: "Clear" }],
    };
  }
  return {
    title: `Order delivered · ${orderNumber}`,
    body: "You have been Chopified! Thanks for eating with Chopify — enjoy your meal!",
    url,
    tag,
    requireInteraction: false,
    renotify: true,
    clearOnClose: true,
    autoCloseMs: 12000,
    actions: [
      { action: "track", title: "Rate & receipt" },
      { action: "dismiss", title: "Clear" },
    ],
  };
}

function sanitizeActions(raw: WebPushAction[] | undefined): WebPushAction[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item) =>
        item &&
        typeof item.action === "string" &&
        typeof item.title === "string" &&
        item.action.trim() &&
        item.title.trim(),
    )
    .slice(0, 2)
    .map((item) => ({
      action: item.action.trim().slice(0, 32),
      title: item.title.trim().slice(0, 40),
    }));
}

export function buildWebPushPayload(input: WebPushPayload): string {
  const autoCloseMs =
    typeof input.autoCloseMs === "number" && Number.isFinite(input.autoCloseMs)
      ? Math.max(3000, Math.min(25000, Math.round(input.autoCloseMs)))
      : undefined;
  const actions = sanitizeActions(input.actions);
  const orderNumber =
    typeof input.orderNumber === "string" && input.orderNumber.trim()
      ? input.orderNumber.trim().slice(0, 48)
      : undefined;
  return JSON.stringify({
    title: (input.title || "Chopify order update").trim().slice(0, 120),
    body: (input.body || "Open Chopify to view your update.").trim().slice(0, 320),
    url: safeNotificationUrl(input.url),
    tag: (input.tag || "chopify-alert").trim().slice(0, 80),
    ...(orderNumber ? { orderNumber } : {}),
    requireInteraction: Boolean(input.requireInteraction),
    renotify: input.renotify !== false,
    urgent: Boolean(input.urgent),
    repeatAlert: Boolean(input.repeatAlert),
    stopAlert: Boolean(input.stopAlert),
    clearOnClose: Boolean(input.clearOnClose),
    ...(autoCloseMs ? { autoCloseMs } : {}),
    ...(actions.length > 0 ? { actions } : {}),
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
