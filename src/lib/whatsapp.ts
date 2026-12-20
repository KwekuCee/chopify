export type WhatsAppWebhookStatusEvent = {
  id: string;
  localMessageId: string;
  recipientId: string;
  status: string;
  timestamp: string;
  errorCode: string;
  errorTitle: string;
};

export type WhatsAppWebhookInboundMessage = {
  id: string;
  from: string;
  type: string;
  text: string;
  timestamp: string;
};

export type ParsedWhatsAppWebhook = {
  eventType: string;
  statuses: WhatsAppWebhookStatusEvent[];
  messages: WhatsAppWebhookInboundMessage[];
};

const ALLOWED_WATI_HOST_SUFFIX = ".wati.io";
const ALLOWED_WATI_MCP_HOSTS = new Set(["mcp.wati.io", "eu-mcp.wati.io", "ksa-mcp.wati.io"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
}

/**
 * Constant-time string comparison without importing node:crypto so pure
 * webhook checks stay portable across runtimes and unit tests.
 */
export function constantTimeEqualString(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

/**
 * Normalizes a Ghana phone number to WATI digits-only E.164 format
 * (e.g. "024 123 4567" -> "233241234567").
 */
export function toWhatsAppE164Digits(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("233") && digits.length === 12) return digits;
  if (digits.startsWith("0") && digits.length === 10) return `233${digits.slice(1)}`;
  if (digits.length === 9) return `233${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : "";
}

/**
 * Validates and normalizes a WATI API origin (blocks non-HTTPS and non-WATI
 * hosts to prevent SSRF if an environment variable is misconfigured).
 * Returns `{ origin, tenantIdFromUrl }` when valid, or `null` when invalid.
 */
export function parseWatiApiBaseUrl(
  rawUrl: string,
): { origin: string; tenantIdFromUrl: string } | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "wati.io" && !host.endsWith(ALLOWED_WATI_HOST_SUFFIX)) {
    return null;
  }
  const pathSegments = parsed.pathname.split("/").filter(Boolean);
  const firstSegment = pathSegments[0] ?? "";
  // Accept legacy dashboard base URLs like https://live-mt-server.wati.io/123456
  const tenantIdFromUrl = /^\d{3,}$/.test(firstSegment) ? firstSegment : "";
  return { origin: parsed.origin, tenantIdFromUrl };
}

/**
 * Validates a WATI hosted MCP endpoint URL against WATI's official regional hosts.
 */
export function validateWatiMcpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "https://mcp.wati.io/mcp";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (!ALLOWED_WATI_MCP_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const path = parsed.pathname === "/" ? "/mcp" : parsed.pathname;
  return `${parsed.origin}${path}`;
}

/**
 * Builds a WATI API v3 template send payload (`POST /api/ext/v3/messageTemplates/send`).
 */
export function buildWatiV3TemplatePayload(input: {
  to: string;
  templateName: string;
  broadcastName: string;
  channel?: string;
  localMessageId?: string;
  customParams: Array<{ name: string; value: string }>;
}) {
  const digits = toWhatsAppE164Digits(input.to);
  const recipient: {
    phone_number: string;
    target: string;
    local_message_id?: string;
    custom_params: Array<{ name: string; value: string }>;
  } = {
    phone_number: digits,
    target: digits,
    custom_params: input.customParams.map((p) => ({
      name: p.name.trim(),
      value: p.value.trim().replace(/\s+/g, " ").slice(0, 950),
    })),
  };
  if (input.localMessageId?.trim()) {
    recipient.local_message_id = input.localMessageId.trim();
  }
  return {
    template_name: input.templateName.trim(),
    broadcast_name: input.broadcastName.trim(),
    ...(input.channel?.trim() ? { channel: input.channel.trim() } : {}),
    recipients: [recipient],
  };
}

/**
 * Builds a WATI API v1 template send payload (`POST /{tenantId}/api/v1/sendTemplateMessage`).
 */
export function buildWatiV1TemplatePayload(input: {
  templateName: string;
  broadcastName: string;
  channelNumber?: string;
  parameters: Array<{ name: string; value: string }>;
}) {
  return {
    template_name: input.templateName.trim(),
    broadcast_name: input.broadcastName.trim(),
    ...(input.channelNumber?.trim() ? { channel_number: input.channelNumber.trim() } : {}),
    parameters: input.parameters.map((p) => ({
      name: p.name.trim(),
      value: p.value.trim().replace(/\s+/g, " ").slice(0, 950),
    })),
  };
}

/**
 * Builds a WATI API v3 session text message payload
 * (`POST /api/ext/v3/conversations/messages/text`).
 */
export function buildWatiV3TextPayload(input: { to: string; message: string; isBot?: boolean }) {
  return {
    target: toWhatsAppE164Digits(input.to),
    text: input.message.trim().slice(0, 4000),
    is_bot: input.isBot ?? true,
  };
}

/**
 * Extracts `v1=<hex>` signature candidates from WATI's `X-WAT-Signature` header
 * (supports comma-separated signatures during secret rotation).
 */
export function parseWatiSignatureHeader(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice("v1=".length).toLowerCase())
    .filter((hex) => /^[a-f0-9]{64}$/.test(hex));
}

/**
 * Safely extracts message status updates and inbound messages from WATI v1/v2/v3
 * webhook payloads.
 */
export function extractWatiWebhookEvents(payload: unknown): ParsedWhatsAppWebhook {
  const statuses: WhatsAppWebhookStatusEvent[] = [];
  const messages: WhatsAppWebhookInboundMessage[] = [];
  if (!isRecord(payload)) {
    return { eventType: "", statuses, messages };
  }

  const eventType = asString(payload["eventType"] || payload["event"] || payload["type"]);
  const dataObj = isRecord(payload["data"]) ? payload["data"] : payload;

  const statusString = asString(
    dataObj["statusString"] || dataObj["status"] || payload["statusString"] || payload["status"],
  ).toLowerCase();
  const id = asString(
    dataObj["whatsappMessageId"] || dataObj["id"] || payload["whatsappMessageId"] || payload["id"],
  );
  const localMessageId = asString(
    dataObj["localMessageId"] ||
      dataObj["local_message_id"] ||
      payload["localMessageId"] ||
      payload["local_message_id"],
  );
  const waId = asString(
    dataObj["waId"] || dataObj["phoneNumber"] || payload["waId"] || payload["recipient"],
  );
  const timestamp = asString(
    dataObj["timestamp"] || dataObj["created"] || payload["timestamp"] || payload["created"],
  );
  const text = asString(dataObj["text"] || payload["text"]);
  const owner = dataObj["owner"] === true || payload["owner"] === true;
  const loweredEvent = eventType.toLowerCase();

  const isStatusEvent =
    loweredEvent.includes("delivered") ||
    loweredEvent.includes("read") ||
    loweredEvent.includes("sent") ||
    loweredEvent.includes("failed") ||
    loweredEvent.includes("status") ||
    statusString === "sent" ||
    statusString === "delivered" ||
    statusString === "read" ||
    statusString === "failed";

  const isInboundMessage =
    !owner &&
    (loweredEvent === "message" ||
      loweredEvent === "message.created" ||
      loweredEvent === "message_received" ||
      (Boolean(text) && !isStatusEvent));

  if (isStatusEvent) {
    const normalizedStatus = loweredEvent.includes("failed")
      ? "failed"
      : loweredEvent.includes("delivered")
        ? "delivered"
        : loweredEvent.includes("read")
          ? "read"
          : statusString || "sent";
    const errObj = isRecord(dataObj["error"])
      ? dataObj["error"]
      : isRecord(payload["error"])
        ? payload["error"]
        : null;
    statuses.push({
      id,
      localMessageId,
      recipientId: waId,
      status: normalizedStatus,
      timestamp,
      errorCode: asString(
        (errObj && errObj["code"]) || dataObj["failedCode"] || payload["failedCode"],
      ),
      errorTitle: asString(
        (errObj && errObj["message"]) ||
          dataObj["failedDetail"] ||
          dataObj["reason"] ||
          payload["failedDetail"] ||
          payload["reason"],
      ),
    });
  }

  if (isInboundMessage) {
    messages.push({
      id,
      from: waId,
      type: asString(dataObj["type"] || payload["type"]) || "text",
      text,
      timestamp,
    });
  }

  return { eventType, statuses, messages };
}

export function maskWhatsAppPhone(phone: string): string {
  const digits = toWhatsAppE164Digits(phone) || phone.trim();
  if (digits.length < 7) return digits;
  return `${digits.slice(0, 5)}•••${digits.slice(-3)}`;
}
