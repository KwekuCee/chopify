import { randomUUID } from "node:crypto";
import {
  buildWatiV1TemplatePayload,
  buildWatiV3TemplatePayload,
  buildWatiV3TextPayload,
  maskWhatsAppPhone,
  parseWatiApiBaseUrl,
  toWhatsAppE164Digits,
  validateWatiMcpUrl,
} from "./whatsapp";

const DEFAULT_WATI_API_ORIGIN = "https://live-mt-server.wati.io";
const DEFAULT_WATI_MCP_URL = "https://mcp.wati.io/mcp";

function cleanSecret(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isContactNotFoundError(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes("contact") && lower.includes("not found");
}

function isSessionWindowError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("24") ||
    lower.includes("session") ||
    lower.includes("window") ||
    lower.includes("ticket") ||
    lower.includes("re-engage")
  );
}

export type WhatsAppServerConfig = {
  provider: "wati";
  enabled: boolean;
  apiOrigin: string;
  apiUrlValid: boolean;
  apiMode: "v3" | "v1";
  tenantId: string;
  apiToken: string;
  channel: string;
  otpTemplateName: string;
  alertTemplateName: string;
  mirrorAlerts: boolean;
  mcpUrl: string;
  mcpUrlValid: boolean;
  mcpAccessTokenConfigured: boolean;
  configured: boolean;
};

export function resolveWhatsAppConfig(): WhatsAppServerConfig {
  const enabledRaw = cleanSecret(process.env["WATI_ENABLED"]).toLowerCase();
  const enabled = enabledRaw !== "false" && enabledRaw !== "0";

  const rawBaseUrl = cleanSecret(process.env["WATI_API_BASE_URL"]) || DEFAULT_WATI_API_ORIGIN;
  const parsedBase = parseWatiApiBaseUrl(rawBaseUrl);
  const apiOrigin = parsedBase?.origin || "";
  const apiUrlValid = Boolean(parsedBase);

  const envTenantId = cleanSecret(process.env["WATI_TENANT_ID"]).replace(/\D/g, "");
  const tenantId = envTenantId || parsedBase?.tenantIdFromUrl || "";
  const apiMode: "v3" | "v1" = tenantId ? "v1" : "v3";

  const apiToken = cleanSecret(process.env["WATI_API_TOKEN"]);
  const channel = cleanSecret(process.env["WATI_CHANNEL"]);
  const otpTemplateName = cleanSecret(process.env["WATI_OTP_TEMPLATE_NAME"]) || "chopify_otp";
  const alertTemplateName = cleanSecret(process.env["WATI_ALERT_TEMPLATE_NAME"]);
  const mirrorRaw = cleanSecret(process.env["WATI_MIRROR_ALERTS"]).toLowerCase();
  const mirrorAlerts = mirrorRaw !== "false" && mirrorRaw !== "0";

  const rawMcpUrl = cleanSecret(process.env["WATI_MCP_URL"]) || DEFAULT_WATI_MCP_URL;
  const validatedMcpUrl = validateWatiMcpUrl(rawMcpUrl);
  const mcpUrl = validatedMcpUrl || DEFAULT_WATI_MCP_URL;
  const mcpUrlValid = Boolean(validatedMcpUrl);
  const mcpAccessTokenConfigured = Boolean(cleanSecret(process.env["WATI_MCP_ACCESS_TOKEN"]));

  return {
    provider: "wati",
    enabled,
    apiOrigin,
    apiUrlValid,
    apiMode,
    tenantId,
    apiToken,
    channel,
    otpTemplateName,
    alertTemplateName,
    mirrorAlerts,
    mcpUrl,
    mcpUrlValid,
    mcpAccessTokenConfigured,
    configured: enabled && apiUrlValid && Boolean(apiToken),
  };
}

export function getWhatsAppConfigStatus(): {
  provider: "wati";
  configured: boolean;
  apiOrigin: string;
  apiMode: "v3" | "v1";
  otpTemplateName: string;
  alertTemplateName: string;
  webhookPath: string;
  mirrorAlerts: boolean;
  mcpUrl: string;
  mcpAccessTokenConfigured: boolean;
} {
  const cfg = resolveWhatsAppConfig();
  return {
    provider: "wati",
    configured: cfg.configured,
    apiOrigin: cfg.apiOrigin || DEFAULT_WATI_API_ORIGIN,
    apiMode: cfg.apiMode,
    otpTemplateName: cfg.otpTemplateName,
    alertTemplateName: cfg.alertTemplateName,
    webhookPath: "/api/whatsapp/webhook",
    mirrorAlerts: cfg.mirrorAlerts,
    mcpUrl: cfg.mcpUrl,
    mcpAccessTokenConfigured: cfg.mcpAccessTokenConfigured,
  };
}

function extractWatiError(parsed: unknown, fallbackStatus: number, rawText?: string): string {
  if (isRecord(parsed)) {
    const directError = parsed["error"] ?? parsed["info"] ?? parsed["message"] ?? parsed["detail"];
    if (typeof directError === "string" && directError.trim()) {
      return `WATI API (${fallbackStatus}): ${directError.trim()}`;
    }
    if (isRecord(directError) && typeof directError["message"] === "string") {
      return `WATI API (${fallbackStatus}): ${directError["message"].trim()}`;
    }
    if (typeof parsed["title"] === "string" && parsed["title"].trim()) {
      const errorsObj = parsed["errors"];
      if (isRecord(errorsObj)) {
        const firstDetail = Object.entries(errorsObj)
          .flatMap(([k, v]) =>
            Array.isArray(v) ? v.map((item) => `${k}: ${String(item)}`) : [`${k}: ${String(v)}`],
          )
          .slice(0, 2)
          .join("; ");
        if (firstDetail) {
          return `WATI API (${fallbackStatus}): ${parsed["title"].trim()} — ${firstDetail}`;
        }
      }
      return `WATI API (${fallbackStatus}): ${parsed["title"].trim()}`;
    }
    if (Array.isArray(parsed["errors"]) && parsed["errors"].length > 0) {
      const first = parsed["errors"][0];
      if (typeof first === "string" && first.trim()) {
        return `WATI API (${fallbackStatus}): ${first.trim()}`;
      }
      if (isRecord(first) && typeof first["message"] === "string") {
        return `WATI API (${fallbackStatus}): ${first["message"].trim()}`;
      }
    }
    if (isRecord(parsed["errors"])) {
      const detail = Object.entries(parsed["errors"])
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
        .slice(0, 2)
        .join("; ");
      if (detail) return `WATI API (${fallbackStatus}): ${detail}`;
    }
  }
  const cleanRaw = (rawText ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  if (cleanRaw) {
    return `WATI API (${fallbackStatus}): ${cleanRaw}`;
  }
  return `WATI API failed with HTTP ${fallbackStatus}.`;
}

function extractWatiMessageId(parsed: unknown, fallbackId: string): string {
  if (!isRecord(parsed)) return fallbackId;
  if (Array.isArray(parsed["receivers"]) && isRecord(parsed["receivers"][0])) {
    const localId = parsed["receivers"][0]["localMessageId"];
    if (typeof localId === "string" && localId) return localId;
  }
  if (isRecord(parsed["message"]) && typeof parsed["message"]["id"] === "string") {
    return parsed["message"]["id"];
  }
  if (typeof parsed["messageId"] === "string" && parsed["messageId"]) return parsed["messageId"];
  if (typeof parsed["localMessageId"] === "string" && parsed["localMessageId"]) {
    return parsed["localMessageId"];
  }
  if (typeof parsed["id"] === "string" && parsed["id"]) return parsed["id"];
  return fallbackId;
}

async function postWatiRequest(
  cfg: WhatsAppServerConfig,
  url: string,
  body?: Record<string, unknown>,
  localMessageId?: string,
): Promise<{ ok: true; messageId: string } | { ok: false; status: number; message: string }> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiToken}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : { "Content-Length": "0" }),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const rawText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = rawText ? (JSON.parse(rawText) as unknown) : null;
  } catch {
    parsed = null;
  }

  // WATI APIs sometimes return HTTP 200 with `{ result: false, info/error: ... }`
  const apiRejected =
    isRecord(parsed) &&
    (parsed["result"] === false ||
      (Array.isArray(parsed["receivers"]) &&
        isRecord(parsed["receivers"][0]) &&
        parsed["receivers"][0]["isValidWhatsAppNumber"] === false));

  if (!response.ok || apiRejected) {
    return {
      ok: false,
      status: response.ok ? 400 : response.status,
      message: extractWatiError(parsed, response.status, rawText),
    };
  }
  return {
    ok: true,
    messageId: extractWatiMessageId(parsed, localMessageId || ""),
  };
}

/**
 * Registers or updates a contact in WATI Contacts automatically so new users
 * (customers, vendors, couriers) don't need to message Chopify first before
 * WATI recognizes their phone number.
 */
async function ensureWatiContact(
  cfg: WhatsAppServerConfig,
  to: string,
  meta?: { name?: string; email?: string; role?: string },
) {
  const displayName = (meta?.name?.trim() || "Chopify Customer").slice(0, 80);
  const customParams: Array<{ name: string; value: string }> = [
    { name: "source", value: "chopify" },
  ];
  if (meta?.role?.trim()) {
    customParams.push({ name: "role", value: meta.role.trim().slice(0, 40) });
  }
  if (meta?.email?.trim()) {
    customParams.push({ name: "email", value: meta.email.trim().toLowerCase().slice(0, 120) });
  }

  if (cfg.apiMode === "v1") {
    const url = `${cfg.apiOrigin}/${encodeURIComponent(cfg.tenantId)}/api/v1/addContact/${encodeURIComponent(to)}`;
    return postWatiRequest(cfg, url, {
      name: displayName,
      customParams,
    });
  }
  const url = `${cfg.apiOrigin}/api/ext/v3/contacts`;
  return postWatiRequest(cfg, url, {
    whatsapp_number: to,
    name: displayName,
    ...(customParams.length > 0 ? { custom_params: customParams } : {}),
  });
}

/**
 * Safe public helper to auto-register a Chopify user in WATI during signup,
 * onboarding, OTP request, or checkout. Never throws or blocks user flows.
 */
export async function syncWatiContact(input: {
  phone: string;
  name?: string;
  email?: string;
  role?: string;
}): Promise<{ ok: boolean; syncedAt?: string; message: string }> {
  const cfg = resolveWhatsAppConfig();
  if (!cfg.configured) {
    return { ok: false, message: "WATI is not configured yet." };
  }
  const to = toWhatsAppE164Digits(input.phone);
  if (!to) {
    return { ok: false, message: "Invalid phone number for WATI contact sync." };
  }
  try {
    const res = await ensureWatiContact(cfg, to, {
      ...(input.name ? { name: input.name } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.role ? { role: input.role } : {}),
    });
    if (res.ok) {
      return { ok: true, syncedAt: new Date().toISOString(), message: "Contact synced to WATI." };
    }
    return { ok: false, message: res.message };
  } catch {
    return { ok: false, message: "Could not reach WATI to register contact." };
  }
}

async function sendWatiTemplate(
  cfg: WhatsAppServerConfig,
  input: {
    to: string;
    templateName: string;
    broadcastName: string;
    params: Array<{ name: string; value: string }>;
  },
) {
  const localMessageId = randomUUID();
  if (cfg.apiMode === "v1") {
    const url = `${cfg.apiOrigin}/${encodeURIComponent(cfg.tenantId)}/api/v1/sendTemplateMessage?whatsappNumber=${encodeURIComponent(input.to)}`;
    const payload = buildWatiV1TemplatePayload({
      templateName: input.templateName,
      broadcastName: input.broadcastName,
      ...(cfg.channel ? { channelNumber: cfg.channel } : {}),
      parameters: input.params,
    });
    return postWatiRequest(cfg, url, payload, localMessageId);
  }
  const url = `${cfg.apiOrigin}/api/ext/v3/messageTemplates/send`;
  const payload = buildWatiV3TemplatePayload({
    to: input.to,
    templateName: input.templateName,
    broadcastName: input.broadcastName,
    ...(cfg.channel ? { channel: cfg.channel } : {}),
    localMessageId,
    customParams: input.params,
  });
  return postWatiRequest(cfg, url, payload, localMessageId);
}

async function sendWatiSessionTextOnce(
  cfg: WhatsAppServerConfig,
  input: { to: string; message: string },
  localMessageId: string,
) {
  if (cfg.apiMode === "v1") {
    const url = `${cfg.apiOrigin}/${encodeURIComponent(cfg.tenantId)}/api/v1/sendSessionMessage/${encodeURIComponent(input.to)}?messageText=${encodeURIComponent(input.message.trim().slice(0, 4000))}`;
    return postWatiRequest(cfg, url, undefined, localMessageId);
  }
  const url = `${cfg.apiOrigin}/api/ext/v3/conversations/messages/text`;
  const payload = buildWatiV3TextPayload({
    to: input.to,
    message: input.message,
    isBot: true,
  });
  return postWatiRequest(cfg, url, payload, localMessageId);
}

async function sendWatiSessionText(
  cfg: WhatsAppServerConfig,
  input: { to: string; message: string; contactName?: string },
): Promise<{ ok: true; messageId: string } | { ok: false; status: number; message: string }> {
  const localMessageId = randomUUID();
  const first = await sendWatiSessionTextOnce(cfg, input, localMessageId);
  if (first.ok) return first;

  if (isContactNotFoundError(first.message)) {
    const contactRes = await ensureWatiContact(
      cfg,
      input.to,
      input.contactName ? { name: input.contactName } : undefined,
    );
    if (contactRes.ok) {
      const retry = await sendWatiSessionTextOnce(cfg, input, localMessageId);
      if (retry.ok) return retry;
      if (isContactNotFoundError(retry.message) || isSessionWindowError(retry.message)) {
        return {
          ok: false,
          status: retry.status,
          message: `Contact ${input.to} was registered in WATI, but WhatsApp blocks free-form session text until that phone has messaged your WATI number within 24h (or set WATI_ALERT_TEMPLATE_NAME to use an approved template).`,
        };
      }
      return retry;
    }
    return {
      ok: false,
      status: first.status,
      message: `${first.message}. Auto-add contact failed (${contactRes.message}).`,
    };
  }

  if (isSessionWindowError(first.message)) {
    return {
      ok: false,
      status: first.status,
      message: `${first.message}. WhatsApp requires either an active 24h chat or an approved template (WATI_ALERT_TEMPLATE_NAME).`,
    };
  }
  return first;
}

export async function sendWhatsAppOtp(input: {
  phone: string;
  code: string;
  contactName?: string;
  email?: string;
  role?: string;
}): Promise<{ ok: true; messageId: string } | { ok: false; message: string }> {
  const cfg = resolveWhatsAppConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      message: !cfg.apiUrlValid
        ? "WATI_API_BASE_URL must be a valid https://*.wati.io URL."
        : "WATI is not configured (set WATI_API_TOKEN and WATI_API_BASE_URL).",
    };
  }
  const to = toWhatsAppE164Digits(input.phone);
  if (!to) {
    return { ok: false, message: "Invalid phone number for WATI WhatsApp delivery." };
  }
  const cleanCode = input.code.replace(/\D/g, "").slice(0, 8);
  try {
    // Auto-register contact in WATI before sending OTP so WATI recognizes new users immediately
    await ensureWatiContact(cfg, to, {
      ...(input.contactName ? { name: input.contactName } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.role ? { role: input.role } : {}),
    }).catch(() => undefined);

    const res = await sendWatiTemplate(cfg, {
      to,
      templateName: cfg.otpTemplateName,
      broadcastName: "chopify_otp",
      params: [{ name: "1", value: cleanCode }],
    });
    if (res.ok) return res;

    // Fallback to an active 24h session text message when testing before template approval
    if (res.status === 400 || res.status === 404) {
      const textAttempt = await sendWatiSessionText(cfg, {
        to,
        message: `Your Chopify verification code is ${cleanCode}. Valid for 10 minutes. Never share this code with anyone.`,
        ...(input.contactName ? { contactName: input.contactName } : {}),
      });
      if (textAttempt.ok) return textAttempt;
      return { ok: false, message: textAttempt.message };
    }
    return { ok: false, message: res.message };
  } catch {
    return {
      ok: false,
      message: "Could not reach WATI API. Check network access and try again.",
    };
  }
}

export async function sendWhatsAppAlertBatch(input: {
  recipients: string[];
  message: string;
  mode?: "auto" | "text" | "template";
  contactNames?: Record<string, string>;
}): Promise<{
  channel: "notify" | "preview";
  recipientCount: number;
  recipientsMasked: string[];
  sentCount: number;
  failedCount: number;
  messageIds: string[];
  providerMessage: string;
}> {
  const uniqueDigits = Array.from(
    new Set(input.recipients.map((p) => toWhatsAppE164Digits(p)).filter(Boolean)),
  );
  const recipientsMasked = uniqueDigits.map(maskWhatsAppPhone);
  const cfg = resolveWhatsAppConfig();

  if (!cfg.configured) {
    return {
      channel: "preview",
      recipientCount: uniqueDigits.length,
      recipientsMasked,
      sentCount: 0,
      failedCount: 0,
      messageIds: [],
      providerMessage: !cfg.apiUrlValid
        ? "Invalid WATI_API_BASE_URL (must be https://*.wati.io)"
        : "Preview queue (set WATI_API_TOKEN for live WATI WhatsApp)",
    };
  }
  if (uniqueDigits.length === 0) {
    return {
      channel: "preview",
      recipientCount: 0,
      recipientsMasked: [],
      sentCount: 0,
      failedCount: 0,
      messageIds: [],
      providerMessage: "No valid WhatsApp recipient phone numbers queued.",
    };
  }

  const useTemplate =
    input.mode === "template"
      ? Boolean(cfg.alertTemplateName)
      : input.mode !== "text" && Boolean(cfg.alertTemplateName);

  const messageIds: string[] = [];
  let failedCount = 0;
  let lastError = "";

  const sendOne = async (to: string) => {
    const contactName = input.contactNames?.[to];
    try {
      const res = useTemplate
        ? await sendWatiTemplate(cfg, {
            to,
            templateName: cfg.alertTemplateName,
            broadcastName: "chopify_order_alert",
            params: [{ name: "1", value: input.message }],
          })
        : await sendWatiSessionText(cfg, {
            to,
            message: input.message,
            ...(contactName ? { contactName } : {}),
          });
      if (res.ok) {
        if (res.messageId) messageIds.push(res.messageId);
      } else {
        failedCount += 1;
        lastError = res.message;
      }
    } catch {
      failedCount += 1;
      lastError = "Could not reach WATI API.";
    }
  };

  // Send in small bounded chunks to respect WATI rate limits
  const CHUNK_SIZE = 5;
  for (let i = 0; i < uniqueDigits.length; i += CHUNK_SIZE) {
    const slice = uniqueDigits.slice(i, i + CHUNK_SIZE);
    await Promise.all(slice.map(sendOne));
  }

  const sentCount = uniqueDigits.length - failedCount;
  if (sentCount > 0) {
    return {
      channel: "notify",
      recipientCount: uniqueDigits.length,
      recipientsMasked,
      sentCount,
      failedCount,
      messageIds,
      providerMessage:
        failedCount > 0
          ? `Sent ${sentCount}/${uniqueDigits.length} via WATI (${failedCount} failed: ${lastError})`
          : `Sent ${sentCount} via WATI ${cfg.apiMode.toUpperCase()} (${useTemplate ? "approved template" : "session text"})`,
    };
  }
  return {
    channel: "preview",
    recipientCount: uniqueDigits.length,
    recipientsMasked,
    sentCount: 0,
    failedCount,
    messageIds: [],
    providerMessage: lastError || "WATI WhatsApp delivery failed.",
  };
}

/**
 * Safely probes the official WATI hosted MCP endpoint (`https://mcp.wati.io/mcp`
 * or regional equivalent). Does not send credentials unless WATI_MCP_ACCESS_TOKEN
 * is explicitly configured on the server.
 */
export async function probeWatiMcpConnection(): Promise<{
  ok: boolean;
  status: number;
  url: string;
  authRequired: boolean;
  message: string;
  tools: string[];
}> {
  const cfg = resolveWhatsAppConfig();
  if (!cfg.mcpUrlValid) {
    return {
      ok: false,
      status: 0,
      url: cfg.mcpUrl,
      authRequired: false,
      message: "WATI_MCP_URL must be an official https://*.wati.io MCP endpoint.",
      tools: [],
    };
  }
  const token = cleanSecret(process.env["WATI_MCP_ACCESS_TOKEN"]);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const initRes = await fetch(cfg.mcpUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "chopify-admin", version: "1.0.0" },
        },
      }),
      signal: controller.signal,
    });

    if (initRes.status === 401 || initRes.status === 403) {
      return {
        ok: true,
        status: initRes.status,
        url: cfg.mcpUrl,
        authRequired: true,
        message: token
          ? `WATI MCP rejected WATI_MCP_ACCESS_TOKEN (HTTP ${initRes.status}). Re-authorize via OAuth in your MCP client or rotate the token.`
          : "WATI MCP server is reachable and requires browser OAuth sign-in from your MCP client (Claude, Cursor, ChatGPT).",
        tools: [],
      };
    }

    if (!initRes.ok) {
      return {
        ok: false,
        status: initRes.status,
        url: cfg.mcpUrl,
        authRequired: false,
        message: `WATI MCP returned HTTP ${initRes.status}.`,
        tools: [],
      };
    }

    const sessionId = initRes.headers.get("mcp-session-id");
    let tools: string[] = [];
    if (token) {
      try {
        const listRes = await fetch(cfg.mcpUrl, {
          method: "POST",
          headers: {
            ...headers,
            ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          }),
          signal: controller.signal,
        });
        if (listRes.ok) {
          const text = await listRes.text();
          const parsed = JSON.parse(text) as unknown;
          if (
            isRecord(parsed) &&
            isRecord(parsed["result"]) &&
            Array.isArray(parsed["result"]["tools"])
          ) {
            tools = parsed["result"]["tools"]
              .map((item) =>
                isRecord(item) && typeof item["name"] === "string" ? item["name"] : "",
              )
              .filter(Boolean)
              .slice(0, 30);
          }
        }
      } catch {
        tools = [];
      }
    }

    return {
      ok: true,
      status: initRes.status,
      url: cfg.mcpUrl,
      authRequired: false,
      message:
        tools.length > 0
          ? `Connected to WATI MCP (${tools.length} tools available).`
          : `Connected to WATI MCP (${cfg.mcpUrl}).`,
      tools,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      url: cfg.mcpUrl,
      authRequired: false,
      message: "Could not reach WATI MCP server right now. Check network access and try again.",
      tools: [],
    };
  } finally {
    clearTimeout(timeout);
  }
}
