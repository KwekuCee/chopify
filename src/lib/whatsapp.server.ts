import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildWasenderImagePayload,
  buildWasenderTextPayload,
  extractWasenderError,
  formatWasenderPhone,
  isWasenderSessionDisconnected,
  validateWasenderApiUrl,
  validateWhatsappImageUrl,
  type WasenderMessageDeliveryStatus,
  type WasenderSessionStatus,
} from "./whatsapp";
import { recordNotificationDeliveryLog } from "./notifications-log.server";

function cleanSecret(raw: string | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "");
}

export function resolveWasenderConfig(): {
  apiKey: string;
  endpoint: string;
  configured: boolean;
} {
  const apiKey =
    cleanSecret(process.env["WASSENDER_API_KEY"]) || cleanSecret(process.env["WASENDER_API_KEY"]);
  const endpoint = validateWasenderApiUrl(
    process.env["WASSENDER_API_URL"] || process.env["WASENDER_API_URL"],
  );
  return {
    apiKey,
    endpoint,
    configured: Boolean(apiKey),
  };
}

const DATA_DIR = path.resolve(process.cwd(), ".data");
const STATUS_PATH = path.resolve(DATA_DIR, "chopify-wasender-status.json");
const SESSION_DISCONNECT_TTL_MS = 30 * 60 * 1000;

export type WasenderSessionState = {
  status: WasenderSessionStatus;
  sessionId?: string;
  message: string;
  updatedAt: string;
};

let cachedSessionState: WasenderSessionState | null = null;

function readSessionState(): WasenderSessionState | null {
  if (cachedSessionState) return cachedSessionState;
  try {
    if (!fs.existsSync(STATUS_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(STATUS_PATH, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      if (typeof rec["status"] === "string" && typeof rec["updatedAt"] === "string") {
        cachedSessionState = {
          status: rec["status"] as WasenderSessionStatus,
          ...(typeof rec["sessionId"] === "string" && rec["sessionId"]
            ? { sessionId: rec["sessionId"] }
            : {}),
          message: typeof rec["message"] === "string" ? rec["message"] : "",
          updatedAt: rec["updatedAt"],
        };
        return cachedSessionState;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function writeSessionState(state: WasenderSessionState): void {
  cachedSessionState = state;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATUS_PATH, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Read-only serverless filesystems keep the in-memory cache cleanly.
  }
}

export function resolveWasenderWebhookSecret(): string {
  return (
    cleanSecret(process.env["WASSENDER_WEBHOOK_SECRET"]) ||
    cleanSecret(process.env["WASENDER_WEBHOOK_SECRET"])
  );
}

/**
 * Verifies the incoming X-Webhook-Signature header using constant-time HMAC-SHA256
 * over rawBody (when provided and signature is a hex digest), or constant-time
 * SHA-256 shared-secret comparison for legacy static header callbacks.
 * Fails closed when either secret or signature is missing.
 */
export function verifyWasenderWebhookSignature(
  signatureHeader: string | null | undefined,
  expectedSecret?: string,
  rawBody?: string,
): boolean {
  const secret = (expectedSecret ?? resolveWasenderWebhookSecret()).trim();
  const provided = cleanSecret(signatureHeader ?? undefined);
  if (!secret || !provided) return false;

  const normalizedHex = provided.toLowerCase().startsWith("sha256=")
    ? provided.slice("sha256=".length).trim().toLowerCase()
    : provided.trim().toLowerCase();

  if (rawBody !== undefined && /^[0-9a-f]{64}$/.test(normalizedHex)) {
    const expectedHmac = createHmac("sha256", secret).update(rawBody, "utf8").digest();
    const providedHmac = Buffer.from(normalizedHex, "hex");
    if (
      expectedHmac.length === providedHmac.length &&
      timingSafeEqual(expectedHmac, providedHmac)
    ) {
      return true;
    }
  }

  const expectedDigest = createHash("sha256").update(secret, "utf8").digest();
  const providedDigest = createHash("sha256").update(provided, "utf8").digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

export function getWasenderStatus(): {
  configured: boolean;
  endpoint: string;
  webhookConfigured: boolean;
  sessionState: WasenderSessionState | null;
} {
  const cfg = resolveWasenderConfig();
  return {
    configured: cfg.configured,
    endpoint: cfg.endpoint,
    webhookConfigured: Boolean(resolveWasenderWebhookSecret()),
    sessionState: readSessionState(),
  };
}

export async function recordWasenderWebhookSessionEvent(input: {
  sessionId?: string;
  status: WasenderSessionStatus;
  message: string;
}): Promise<WasenderSessionState> {
  const next: WasenderSessionState = {
    status: input.status,
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    message: input.message.slice(0, 180),
    updatedAt: new Date().toISOString(),
  };
  writeSessionState(next);

  const logStatus =
    input.status === "connected"
      ? "sent"
      : isWasenderSessionDisconnected(input.status)
        ? "failed"
        : "preview";

  await recordNotificationDeliveryLog({
    eventType: "whatsapp_session",
    channel: "whatsapp",
    recipient: input.sessionId || "session",
    status: logStatus,
    providerMessage: next.message || `Session ${input.status}`,
  });

  return next;
}

export async function recordWasenderWebhookMessageUpdate(input: {
  messageId?: string;
  recipient?: string;
  deliveryStatus: WasenderMessageDeliveryStatus;
  rawStatus: string;
}): Promise<void> {
  const logStatus =
    input.deliveryStatus === "failed"
      ? "failed"
      : input.deliveryStatus === "sent" ||
          input.deliveryStatus === "delivered" ||
          input.deliveryStatus === "read"
        ? "sent"
        : "preview";

  const detailParts = [
    `Status: ${input.deliveryStatus !== "unknown" ? input.deliveryStatus : input.rawStatus || "updated"}`,
    ...(input.messageId ? [`ID: ${input.messageId}`] : []),
  ];

  await recordNotificationDeliveryLog({
    eventType: "whatsapp_delivery",
    channel: "whatsapp",
    recipient: input.recipient || "recipient",
    status: logStatus,
    providerMessage: detailParts.join(" · "),
  });
}

export type WasenderSendResult = {
  ok: boolean;
  status: number;
  messageId?: string;
  error?: string;
  skipped?: boolean;
};

const REQUEST_TIMEOUT_MS = 8_000;

export async function sendWasenderWhatsappMessage(input: {
  to: string;
  text: string;
  imageUrl?: string | undefined;
  forceAttempt?: boolean;
}): Promise<WasenderSendResult> {
  const cfg = resolveWasenderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 0,
      skipped: true,
      error: "WASSENDER_API_KEY is not configured.",
    };
  }

  if (!input.forceAttempt) {
    const state = readSessionState();
    if (state && isWasenderSessionDisconnected(state.status)) {
      const updatedMs = Date.parse(state.updatedAt);
      if (Number.isFinite(updatedMs) && Date.now() - updatedMs < SESSION_DISCONNECT_TTL_MS) {
        return {
          ok: false,
          status: 503,
          skipped: true,
          error: `WhatsApp session is currently ${state.status.replace(/_/g, " ")}. Falling back to SMS.`,
        };
      }
    }
  }

  const recipient = formatWasenderPhone(input.to);
  if (!recipient) {
    return {
      ok: false,
      status: 400,
      error: "Invalid recipient phone number for WhatsApp.",
    };
  }

  const textPayload = buildWasenderTextPayload(recipient, input.text);
  if (!textPayload.text) {
    return {
      ok: false,
      status: 400,
      error: "WhatsApp message text cannot be empty.",
    };
  }

  const safeImageUrl = validateWhatsappImageUrl(
    input.imageUrl,
    process.env["PUBLIC_APP_URL"]?.trim(),
  );
  const payload = safeImageUrl
    ? buildWasenderImagePayload(recipient, input.text, safeImageUrl)
    : textPayload;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const postPayload = async (bodyObj: Record<string, unknown>) => {
    const res = await fetch(cfg.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });
    const raw = await res.text().catch(() => "");
    return { response: res, rawText: raw };
  };

  try {
    let { response, rawText } = await postPayload(payload);
    // If provider rejects the optional imageUrl field, fall back cleanly to branded text.
    if (!response.ok && safeImageUrl && response.status !== 401 && response.status !== 403) {
      ({ response, rawText } = await postPayload(textPayload));
    }
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as unknown;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: extractWasenderError(parsed, rawText, response.status),
      };
    }

    const rec = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    const nestedData =
      rec && rec["data"] && typeof rec["data"] === "object"
        ? (rec["data"] as Record<string, unknown>)
        : null;
    const successFlag = rec?.["success"];
    if (successFlag === false) {
      return {
        ok: false,
        status: response.status,
        error: extractWasenderError(parsed, rawText, response.status),
      };
    }

    const rawMsgId = nestedData?.["msgId"] ?? nestedData?.["id"] ?? rec?.["id"];
    const messageId =
      typeof rawMsgId === "string" || typeof rawMsgId === "number" ? String(rawMsgId) : undefined;

    // A successful send confirms the session is live again even before the next webhook.
    const prevState = readSessionState();
    if (!prevState || isWasenderSessionDisconnected(prevState.status)) {
      writeSessionState({
        status: "connected",
        ...(prevState?.sessionId ? { sessionId: prevState.sessionId } : {}),
        message: "Verified active via outbound message.",
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      ok: true,
      status: response.status,
      ...(messageId ? { messageId } : {}),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: 0,
      error: isAbort ? "WasenderAPI request timed out." : "Could not reach WasenderAPI endpoint.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendWasenderWhatsappBatch(input: {
  recipients: string[];
  text: string;
  imageUrl?: string | undefined;
}): Promise<{
  sentPhones: string[];
  failedPhones: string[];
  firstMessageId?: string;
  lastError?: string;
}> {
  const sentPhones: string[] = [];
  const failedPhones: string[] = [];
  let firstMessageId: string | undefined;
  let lastError: string | undefined;

  for (const phone of input.recipients) {
    const res = await sendWasenderWhatsappMessage({
      to: phone,
      text: input.text,
      ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
    });
    if (res.ok) {
      sentPhones.push(phone);
      if (!firstMessageId && res.messageId) firstMessageId = res.messageId;
    } else {
      failedPhones.push(phone);
      if (res.error) lastError = res.error;
    }
  }

  return {
    sentPhones,
    failedPhones,
    ...(firstMessageId ? { firstMessageId } : {}),
    ...(lastError ? { lastError } : {}),
  };
}
