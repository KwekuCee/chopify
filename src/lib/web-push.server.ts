import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sendNotification, setVapidDetails } from "web-push";
import { getSupabaseAdminClient, isSupabaseMissingTableError } from "./supabase-admin.server";
import type { PortalRole } from "./auth-types";
import {
  buildWebPushPayload,
  isValidPushEndpointUrl,
  maskPushEndpoint,
  validatePushSubscriptionInput,
  type WebPushPayload,
  type WebPushSubscriptionInput,
} from "./web-push";

export type StoredPushSubscription = {
  id: string;
  accountId: string;
  role: PortalRole;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
  lastSentAt?: string;
};

type PushStoreDb = {
  subscriptions: StoredPushSubscription[];
};

const DATA_DIR = path.resolve(process.cwd(), ".data");
const STORE_PATH = path.resolve(DATA_DIR, "chopify-push-subscriptions.json");

function cleanSecret(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "");
}

function readLocalPushDb(): PushStoreDb {
  try {
    if (!fs.existsSync(STORE_PATH)) return { subscriptions: [] };
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, "utf8")) as Partial<PushStoreDb>;
    return {
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
    };
  } catch {
    return { subscriptions: [] };
  }
}

function writeLocalPushDb(db: PushStoreDb): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(db, null, 2), "utf8");
  } catch {
    // Read-only serverless filesystems skip local JSON fallback cleanly.
  }
}

function mapSupabaseRow(row: Record<string, unknown>): StoredPushSubscription {
  return {
    id: String(row["id"] ?? randomUUID()),
    accountId: String(row["account_id"] ?? ""),
    role: (row["role"] as PortalRole) || "customer",
    endpoint: String(row["endpoint"] ?? ""),
    p256dh: String(row["p256dh"] ?? ""),
    auth: String(row["auth"] ?? ""),
    ...(typeof row["user_agent"] === "string" && row["user_agent"]
      ? { userAgent: row["user_agent"] }
      : {}),
    createdAt: String(row["created_at"] ?? new Date().toISOString()),
    updatedAt: String(row["updated_at"] ?? new Date().toISOString()),
    ...(typeof row["last_sent_at"] === "string" && row["last_sent_at"]
      ? { lastSentAt: row["last_sent_at"] }
      : {}),
  };
}

export function resolveWebPushConfig(): {
  configured: boolean;
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  const publicKey =
    cleanSecret(process.env["VAPID_PUBLIC_KEY"]) ||
    cleanSecret(process.env["VITE_VAPID_PUBLIC_KEY"]);
  const privateKey = cleanSecret(process.env["VAPID_PRIVATE_KEY"]);
  const rawSubject = cleanSecret(process.env["VAPID_SUBJECT"]);
  const subject =
    rawSubject && (rawSubject.startsWith("mailto:") || rawSubject.startsWith("https://"))
      ? rawSubject
      : "mailto:support@chopify.shop";
  return {
    configured: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

export function getPublicWebPushConfig(): {
  configured: boolean;
  publicKey: string;
} {
  const cfg = resolveWebPushConfig();
  return {
    configured: cfg.configured,
    publicKey: cfg.configured ? cfg.publicKey : "",
  };
}

export async function savePushSubscription(
  account: { id: string; role: PortalRole },
  rawInput: unknown,
): Promise<{ ok: true; endpointMasked: string } | { ok: false; message: string }> {
  const validated = validatePushSubscriptionInput(rawInput);
  if (!validated.ok) return validated;
  const sub: WebPushSubscriptionInput = validated.value;
  const now = new Date().toISOString();

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { error } = await supabase.from("web_push_subscriptions").upsert(
      {
        account_id: account.id,
        role: account.role,
        endpoint: sub.endpoint,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        user_agent: sub.userAgent ?? null,
        updated_at: now,
      },
      { onConflict: "endpoint" },
    );
    if (!error) {
      return { ok: true, endpointMasked: maskPushEndpoint(sub.endpoint) };
    }
    if (!isSupabaseMissingTableError(error)) {
      return { ok: false, message: "Could not save push notification subscription." };
    }
  }

  const db = readLocalPushDb();
  const existingIdx = db.subscriptions.findIndex((item) => item.endpoint === sub.endpoint);
  const record: StoredPushSubscription = {
    id: existingIdx >= 0 ? db.subscriptions[existingIdx]!.id : randomUUID(),
    accountId: account.id,
    role: account.role,
    endpoint: sub.endpoint,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
    ...(sub.userAgent ? { userAgent: sub.userAgent } : {}),
    createdAt: existingIdx >= 0 ? db.subscriptions[existingIdx]!.createdAt : now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    db.subscriptions[existingIdx] = record;
  } else {
    db.subscriptions.unshift(record);
  }
  writeLocalPushDb(db);
  return { ok: true, endpointMasked: maskPushEndpoint(sub.endpoint) };
}

export async function removePushSubscription(
  account: { id: string; role: PortalRole },
  endpoint: string,
): Promise<{ ok: true }> {
  const cleanEndpoint = endpoint.trim();
  if (!cleanEndpoint) return { ok: true };

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    let query = supabase.from("web_push_subscriptions").delete().eq("endpoint", cleanEndpoint);
    if (account.role !== "admin") {
      query = query.eq("account_id", account.id);
    }
    const { error } = await query;
    if (!error || !isSupabaseMissingTableError(error)) {
      return { ok: true };
    }
  }

  const db = readLocalPushDb();
  db.subscriptions = db.subscriptions.filter((item) => {
    if (item.endpoint !== cleanEndpoint) return true;
    return account.role !== "admin" && item.accountId !== account.id;
  });
  writeLocalPushDb(db);
  return { ok: true };
}

async function deleteExpiredEndpoint(endpoint: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { error } = await supabase
      .from("web_push_subscriptions")
      .delete()
      .eq("endpoint", endpoint);
    if (!error || !isSupabaseMissingTableError(error)) return;
  }
  const db = readLocalPushDb();
  db.subscriptions = db.subscriptions.filter((item) => item.endpoint !== endpoint);
  writeLocalPushDb(db);
}

async function markSubscriptionSent(endpoint: string, sentAt: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { error } = await supabase
      .from("web_push_subscriptions")
      .update({ last_sent_at: sentAt, updated_at: sentAt })
      .eq("endpoint", endpoint);
    if (!error || !isSupabaseMissingTableError(error)) return;
  }
  const db = readLocalPushDb();
  const hit = db.subscriptions.find((item) => item.endpoint === endpoint);
  if (hit) {
    hit.lastSentAt = sentAt;
    hit.updatedAt = sentAt;
    writeLocalPushDb(db);
  }
}

export async function listAllPushSubscriptions(): Promise<StoredPushSubscription[]> {
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { data, error } = await supabase.from("web_push_subscriptions").select("*");
    if (!error && Array.isArray(data)) {
      return data.map((row) => mapSupabaseRow(row as Record<string, unknown>));
    }
    if (error && !isSupabaseMissingTableError(error)) return [];
  }
  return readLocalPushDb().subscriptions;
}

export async function getAccountPushStatus(
  accountId: string,
  endpoint?: string,
): Promise<{
  configured: boolean;
  publicKey: string;
  deviceCount: number;
  thisDeviceSubscribed: boolean;
}> {
  const cfg = resolveWebPushConfig();
  const all = await listAllPushSubscriptions();
  const mine = all.filter((item) => item.accountId === accountId);
  const cleanEndpoint = endpoint?.trim() || "";
  return {
    configured: cfg.configured,
    publicKey: cfg.configured ? cfg.publicKey : "",
    deviceCount: mine.length,
    thisDeviceSubscribed: Boolean(
      cleanEndpoint && mine.some((item) => item.endpoint === cleanEndpoint),
    ),
  };
}

export async function getWebPushDiagnostics(): Promise<{
  configured: boolean;
  publicKeyPreview: string;
  subject: string;
  totalDevices: number;
  customerDevices: number;
  vendorDevices: number;
  courierDevices: number;
  adminDevices: number;
}> {
  const cfg = resolveWebPushConfig();
  const all = await listAllPushSubscriptions();
  const counts = { customer: 0, vendor: 0, courier: 0, admin: 0 };
  for (const sub of all) {
    if (sub.role in counts) {
      counts[sub.role] += 1;
    }
  }
  return {
    configured: cfg.configured,
    publicKeyPreview: cfg.publicKey
      ? `${cfg.publicKey.slice(0, 12)}…${cfg.publicKey.slice(-8)}`
      : "",
    subject: cfg.subject,
    totalDevices: all.length,
    customerDevices: counts.customer,
    vendorDevices: counts.vendor,
    courierDevices: counts.courier,
    adminDevices: counts.admin,
  };
}

export type WebPushSendResult = {
  channel: "web_push" | "preview";
  targetCount: number;
  sentCount: number;
  failedCount: number;
  removedExpiredCount: number;
  message: string;
};

export async function sendWebPushToSubscriptions(
  subs: StoredPushSubscription[],
  payload: WebPushPayload,
): Promise<WebPushSendResult> {
  const uniqueSubs = Array.from(new Map(subs.map((s) => [s.endpoint, s])).values()).filter((s) =>
    isValidPushEndpointUrl(s.endpoint),
  );
  if (uniqueSubs.length === 0) {
    return {
      channel: "preview",
      targetCount: 0,
      sentCount: 0,
      failedCount: 0,
      removedExpiredCount: 0,
      message: "No subscribed devices found for this recipient.",
    };
  }
  const cfg = resolveWebPushConfig();
  if (!cfg.configured) {
    return {
      channel: "preview",
      targetCount: uniqueSubs.length,
      sentCount: 0,
      failedCount: 0,
      removedExpiredCount: 0,
      message: "Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the server to send live Web Push.",
    };
  }

  try {
    setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
  } catch {
    return {
      channel: "preview",
      targetCount: uniqueSubs.length,
      sentCount: 0,
      failedCount: uniqueSubs.length,
      removedExpiredCount: 0,
      message: "Invalid VAPID keys configured on the server.",
    };
  }

  const serialized = buildWebPushPayload(payload);
  const now = new Date().toISOString();
  let sentCount = 0;
  let failedCount = 0;
  let removedExpiredCount = 0;
  let lastError = "";

  const sendOne = async (sub: StoredPushSubscription) => {
    try {
      await sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        serialized,
        { TTL: 3600 },
      );
      sentCount += 1;
      void markSubscriptionSent(sub.endpoint, now);
    } catch (err) {
      const statusCode =
        err && typeof err === "object" && "statusCode" in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        removedExpiredCount += 1;
        await deleteExpiredEndpoint(sub.endpoint);
      } else {
        failedCount += 1;
        lastError = statusCode
          ? `Push relay returned HTTP ${statusCode}`
          : "Could not deliver Web Push notification.";
      }
    }
  };

  const CHUNK_SIZE = 10;
  for (let i = 0; i < uniqueSubs.length; i += CHUNK_SIZE) {
    await Promise.all(uniqueSubs.slice(i, i + CHUNK_SIZE).map(sendOne));
  }

  if (sentCount > 0) {
    return {
      channel: "web_push",
      targetCount: uniqueSubs.length,
      sentCount,
      failedCount,
      removedExpiredCount,
      message: `Sent push alert to ${sentCount}/${uniqueSubs.length} device${uniqueSubs.length === 1 ? "" : "s"}.`,
    };
  }
  return {
    channel: "preview",
    targetCount: uniqueSubs.length,
    sentCount: 0,
    failedCount,
    removedExpiredCount,
    message:
      removedExpiredCount > 0 && failedCount === 0
        ? `Removed ${removedExpiredCount} expired device subscription(s).`
        : lastError || "Web Push delivery failed.",
  };
}

export async function sendWebPushToAccount(
  accountId: string | undefined,
  payload: WebPushPayload,
): Promise<WebPushSendResult> {
  if (!accountId) {
    return {
      channel: "preview",
      targetCount: 0,
      sentCount: 0,
      failedCount: 0,
      removedExpiredCount: 0,
      message: "No recipient account linked.",
    };
  }
  const all = await listAllPushSubscriptions();
  return sendWebPushToSubscriptions(
    all.filter((item) => item.accountId === accountId),
    payload,
  );
}

export async function sendWebPushToAccounts(
  accountIds: string[],
  payload: WebPushPayload,
): Promise<WebPushSendResult> {
  const idSet = new Set(accountIds.filter(Boolean));
  if (idSet.size === 0) {
    return {
      channel: "preview",
      targetCount: 0,
      sentCount: 0,
      failedCount: 0,
      removedExpiredCount: 0,
      message: "No recipient accounts matched.",
    };
  }
  const all = await listAllPushSubscriptions();
  return sendWebPushToSubscriptions(
    all.filter((item) => idSet.has(item.accountId)),
    payload,
  );
}

export async function sendWebPushToRole(
  role: PortalRole,
  payload: WebPushPayload,
): Promise<WebPushSendResult> {
  const all = await listAllPushSubscriptions();
  return sendWebPushToSubscriptions(
    all.filter((item) => item.role === role),
    payload,
  );
}
