export const DEFAULT_WASENDER_API_URL = "https://www.wasenderapi.com/api/send-message";
export const MAX_WASENDER_TEXT_LENGTH = 4096;
export const MAX_DEFAULT_WHATSAPP_BATCH = 5;

export const SUPPORT_WHATSAPP_NUMBER = "+233538865802";
export const SUPPORT_WHATSAPP_DISPLAY = "+233 53 886 5802";
export const SUPPORT_WHATSAPP_DIGITS = "233538865802";

export function buildSupportWhatsappUrl(text?: string): string {
  const clean = text?.trim();
  if (!clean) {
    return `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}`;
  }
  return `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}?text=${encodeURIComponent(clean)}`;
}

const ALLOWED_WASENDER_HOSTS = new Set(["wasenderapi.com", "www.wasenderapi.com"]);

/**
 * Formats a Ghana phone number (e.g. 0241234567, 233241234567, +233241234567)
 * into strict E.164 format (+233XXXXXXXXX) expected by WasenderAPI.
 * Returns null if invalid.
 */
export function formatWasenderPhone(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;

  let local9 = "";
  if (digits.startsWith("233") && digits.length === 12) {
    local9 = digits.slice(3);
  } else if (digits.startsWith("0") && digits.length === 10) {
    local9 = digits.slice(1);
  } else if (digits.length === 9) {
    local9 = digits;
  } else if (digits.length >= 10 && digits.length <= 15 && raw.trim().startsWith("+")) {
    return `+${digits}`;
  } else {
    return null;
  }

  if (!/^[2-9]\d{8}$/.test(local9)) return null;
  return `+233${local9}`;
}

/**
 * Validates that the configured WasenderAPI URL uses HTTPS and points only to
 * an official WasenderAPI host to prevent outbound SSRF.
 */
export function validateWasenderApiUrl(rawUrl: string | undefined): string {
  const candidate = rawUrl?.trim();
  if (!candidate) return DEFAULT_WASENDER_API_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return DEFAULT_WASENDER_API_URL;
    if (!ALLOWED_WASENDER_HOSTS.has(parsed.hostname.toLowerCase())) {
      return DEFAULT_WASENDER_API_URL;
    }
    return parsed.toString();
  } catch {
    return DEFAULT_WASENDER_API_URL;
  }
}

export function buildWasenderTextPayload(to: string, text: string): { to: string; text: string } {
  const cleanText = text.trim().slice(0, MAX_WASENDER_TEXT_LENGTH);
  return {
    to: to.trim(),
    text: cleanText,
  };
}

const DEFAULT_CHOPIFY_APP_ORIGIN = "https://chopify.shop";
const ALLOWED_BRAND_IMAGE_HOSTS = new Set(["chopify.shop", "www.chopify.shop"]);

/**
 * Builds a safe HTTPS deep link into the Chopify web app / installed PWA so
 * WhatsApp alerts open straight to the exact vendor, courier, or customer order.
 */
export function buildWhatsappActionUrl(baseUrl: string | undefined, path: string): string {
  const safePath = path.startsWith("/") && !path.startsWith("//") ? path : "/orders";
  const candidate = baseUrl?.trim();
  if (!candidate) return `${DEFAULT_CHOPIFY_APP_ORIGIN}${safePath}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return `${DEFAULT_CHOPIFY_APP_ORIGIN}${safePath}`;
    return `${parsed.origin}${safePath}`;
  } catch {
    return `${DEFAULT_CHOPIFY_APP_ORIGIN}${safePath}`;
  }
}

/**
 * Allows attaching only safe HTTPS brand images from Chopify's origin or an
 * explicitly trusted app origin to avoid leaking internal/SSRF URLs.
 */
export function validateWhatsappImageUrl(
  rawUrl: string | undefined,
  trustedBaseUrl?: string,
): string | null {
  const candidate = rawUrl?.trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_BRAND_IMAGE_HOSTS.has(host)) return parsed.toString();
    if (trustedBaseUrl) {
      const trusted = new URL(trustedBaseUrl);
      if (trusted.protocol === "https:" && trusted.hostname.toLowerCase() === host) {
        return parsed.toString();
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function buildWasenderImagePayload(
  to: string,
  text: string,
  imageUrl: string,
): { to: string; text: string; imageUrl: string } {
  const cleanText = text.trim().slice(0, MAX_WASENDER_TEXT_LENGTH);
  return {
    to: to.trim(),
    text: cleanText,
    imageUrl: imageUrl.trim(),
  };
}

export type BrandedWhatsappField = {
  label: string;
  value: string;
};

export type BrandedWhatsappMessageInput = {
  badge: string;
  title: string;
  body: string;
  fields?: BrandedWhatsappField[];
  actionLabel?: string;
  actionUrl?: string;
  footer?: string;
};

/**
 * Formats a clean, high-readability Chopify-branded WhatsApp message card
 * using WhatsApp-native bold/monospace structure and concise line breaks.
 */
export function formatBrandedWhatsappMessage(input: BrandedWhatsappMessageInput): string {
  const badge = input.badge.trim().toUpperCase();
  const title = input.title.trim();
  const body = input.body.trim();
  const lines: string[] = [`*CHOPIFY*  ·  *${badge}*`, `━━━━━━━━━━━━━━━━━━`, `*${title}*`];

  if (body) {
    lines.push("", body);
  }

  const validFields = (input.fields ?? [])
    .map((f) => ({ label: f.label.trim(), value: f.value.trim() }))
    .filter((f) => f.label && f.value);

  if (validFields.length > 0) {
    lines.push("");
    for (const field of validFields) {
      lines.push(`• *${field.label}:* ${field.value}`);
    }
  }

  if (input.actionUrl && input.actionUrl.trim()) {
    const label = input.actionLabel?.trim() || "Open Chopify";
    lines.push("", `━━━━━━━━━━━━━━━━━━`, `👉 *${label}*`, input.actionUrl.trim());
  }

  if (input.footer?.trim()) {
    lines.push("", `_${input.footer.trim()}_`);
  } else {
    lines.push("", `_Chopify · Fresh food, delivered fast_`);
  }

  return lines.join("\n").slice(0, MAX_WASENDER_TEXT_LENGTH);
}

export function extractWasenderError(payload: unknown, rawText: string, status: number): string {
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    const candidate = rec["message"] ?? rec["error"] ?? rec["details"];
    if (typeof candidate === "string" && candidate.trim()) {
      return `WasenderAPI (${status}): ${candidate.trim().slice(0, 180)}`;
    }
  }
  const cleanRaw = rawText.trim().replace(/\s+/g, " ");
  if (cleanRaw) {
    return `WasenderAPI (${status}): ${cleanRaw.slice(0, 180)}`;
  }
  return `WasenderAPI request failed (${status}).`;
}

/**
 * Automatically uses WhatsApp for OTPs and small transactional batches (1–5
 * recipients, such as order updates, vendor alerts, and courier dispatch) while
 * leaving large marketing broadcasts on SMS unless explicitly opted in.
 */
export function shouldAttemptWhatsappForBatch(
  recipientCount: number,
  explicitPrefer?: boolean,
): boolean {
  if (recipientCount <= 0) return false;
  if (typeof explicitPrefer === "boolean") return explicitPrefer;
  return recipientCount <= MAX_DEFAULT_WHATSAPP_BATCH;
}

export type WasenderSessionStatus =
  "connected" | "connecting" | "disconnected" | "logged_out" | "need_scan" | "unknown";

export type WasenderMessageDeliveryStatus = "sent" | "delivered" | "read" | "failed" | "unknown";

export type ParsedWasenderWebhookEvent =
  | {
      kind: "session_status";
      event: string;
      sessionId?: string;
      status: WasenderSessionStatus;
      message: string;
    }
  | {
      kind: "message_update";
      event: string;
      sessionId?: string;
      messageId?: string;
      recipient?: string;
      deliveryStatus: WasenderMessageDeliveryStatus;
      rawStatus: string;
    }
  | {
      kind: "ignored";
      event: string;
    };

export function normalizeWasenderSessionStatus(raw: unknown): WasenderSessionStatus {
  if (typeof raw !== "string") return "unknown";
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (value === "connected" || value === "open" || value === "ready" || value === "authenticated") {
    return "connected";
  }
  if (value === "connecting" || value === "opening" || value === "pairing") {
    return "connecting";
  }
  if (value === "logged_out" || value === "logout") {
    return "logged_out";
  }
  if (value === "need_scan" || value === "needs_scan" || value === "qr" || value === "scan_qr") {
    return "need_scan";
  }
  if (value === "disconnected" || value === "close" || value === "closed" || value === "offline") {
    return "disconnected";
  }
  return "unknown";
}

export function isWasenderSessionDisconnected(
  status: WasenderSessionStatus | null | undefined,
): boolean {
  return status === "disconnected" || status === "logged_out" || status === "need_scan";
}

function extractPhoneFromJid(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const beforeAt = raw.split("@")[0]?.trim() ?? "";
  const digits = beforeAt.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return undefined;
  return `+${digits}`;
}

function normalizeMessageDeliveryStatus(raw: unknown): {
  deliveryStatus: WasenderMessageDeliveryStatus;
  rawStatus: string;
} {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw === 0 || raw < 0) return { deliveryStatus: "failed", rawStatus: String(raw) };
    if (raw === 1 || raw === 2) return { deliveryStatus: "sent", rawStatus: String(raw) };
    if (raw === 3) return { deliveryStatus: "delivered", rawStatus: String(raw) };
    if (raw >= 4) return { deliveryStatus: "read", rawStatus: String(raw) };
  }
  if (typeof raw === "string") {
    const clean = raw.trim().toLowerCase();
    if (clean === "read" || clean === "played" || clean === "seen") {
      return { deliveryStatus: "read", rawStatus: clean };
    }
    if (clean === "delivered" || clean === "delivery_ack" || clean === "received") {
      return { deliveryStatus: "delivered", rawStatus: clean };
    }
    if (clean === "sent" || clean === "server_ack" || clean === "pending") {
      return { deliveryStatus: "sent", rawStatus: clean };
    }
    if (clean === "failed" || clean === "error" || clean === "deleted") {
      return { deliveryStatus: "failed", rawStatus: clean };
    }
    return { deliveryStatus: "unknown", rawStatus: clean.slice(0, 40) };
  }
  return { deliveryStatus: "unknown", rawStatus: "" };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readShortString(value: unknown, maxLen = 180): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

export function parseWasenderWebhookEvent(body: unknown): ParsedWasenderWebhookEvent | null {
  const root = asRecord(body);
  if (!root) return null;
  const event = readShortString(root["event"], 80)?.toLowerCase();
  if (!event) return null;

  const data = asRecord(root["data"]);
  const sessionId =
    readShortString(root["sessionId"], 80) ??
    readShortString(root["session"], 80) ??
    readShortString(data?.["sessionId"], 80) ??
    readShortString(data?.["session"], 80);

  if (event === "session.status" || event === "sessions.update") {
    const rawStatus = root["status"] ?? data?.["status"];
    const status = normalizeWasenderSessionStatus(rawStatus);
    const message =
      readShortString(root["message"], 180) ??
      readShortString(data?.["message"], 180) ??
      `WhatsApp session status: ${status.replace(/_/g, " ")}`;
    return {
      kind: "session_status",
      event,
      ...(sessionId ? { sessionId } : {}),
      status,
      message,
    };
  }

  if (event === "messages.update" || event === "message.status" || event === "messages.receipt") {
    const key = asRecord(data?.["key"]) ?? asRecord(root["key"]);
    const update = asRecord(data?.["update"]) ?? asRecord(root["update"]);
    const rawMessageId =
      data?.["id"] ?? data?.["msgId"] ?? key?.["id"] ?? root["id"] ?? root["msgId"];
    const messageId =
      typeof rawMessageId === "string" || typeof rawMessageId === "number"
        ? String(rawMessageId).trim().slice(0, 120)
        : undefined;
    const recipient =
      extractPhoneFromJid(data?.["remoteJid"]) ??
      extractPhoneFromJid(key?.["remoteJid"]) ??
      extractPhoneFromJid(data?.["to"]) ??
      extractPhoneFromJid(root["remoteJid"]);
    const rawStatus = update?.["status"] ?? data?.["status"] ?? root["status"];
    const { deliveryStatus, rawStatus: normalizedRaw } = normalizeMessageDeliveryStatus(rawStatus);
    return {
      kind: "message_update",
      event,
      ...(sessionId ? { sessionId } : {}),
      ...(messageId ? { messageId } : {}),
      ...(recipient ? { recipient } : {}),
      deliveryStatus,
      rawStatus: normalizedRaw,
    };
  }

  return { kind: "ignored", event };
}
