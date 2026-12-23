import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getSupabaseAdminClient, isSupabaseMissingTableError } from "./supabase-admin.server";

export type NotificationEventType =
  | "otp_sent"
  | "welcome_email"
  | "order_cooking"
  | "order_ready"
  | "order_picked_up"
  | "order_at_gate"
  | "order_delivered"
  | "chopified_email"
  | "vendor_new_order"
  | "courier_dispatch"
  | "whatsapp_session"
  | "whatsapp_delivery"
  | "admin_test";

export type NotificationChannel = "sms" | "whatsapp" | "web_push" | "email";
export type NotificationStatus = "sent" | "failed" | "preview";

export type NotificationDeliveryLogEntry = {
  id: string;
  accountId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  recipientMasked: string;
  status: NotificationStatus;
  providerMessage: string;
  createdAt: string;
};

const DATA_DIR = path.resolve(process.cwd(), ".data");
const LOGS_PATH = path.resolve(DATA_DIR, "chopify-notification-logs.json");
const MAX_LOCAL_LOGS = 200;

export function maskRecipientValue(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "unknown";
  if (clean.includes("@")) {
    const [local = "", domain = ""] = clean.split("@");
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  }
  const digits = clean.replace(/\D/g, "");
  if (digits.length >= 7) {
    return `${clean.slice(0, 4)}***${digits.slice(-3)}`;
  }
  return clean.slice(0, 24);
}

function readLocalLogs(): NotificationDeliveryLogEntry[] {
  try {
    if (!fs.existsSync(LOGS_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(LOGS_PATH, "utf8")) as unknown;
    return Array.isArray(parsed) ? (parsed as NotificationDeliveryLogEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalLogs(entries: NotificationDeliveryLogEntry[]): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LOGS_PATH, JSON.stringify(entries.slice(0, MAX_LOCAL_LOGS), null, 2), "utf8");
  } catch {
    // Read-only serverless filesystems skip local JSON fallback cleanly.
  }
}

export async function recordNotificationDeliveryLog(input: {
  accountId?: string | null | undefined;
  orderId?: string | null | undefined;
  orderNumber?: string | null | undefined;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  recipient: string;
  status: NotificationStatus;
  providerMessage?: string | undefined;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const entry: NotificationDeliveryLogEntry = {
    id: randomUUID(),
    accountId: input.accountId?.trim() || null,
    orderId: input.orderId?.trim() || null,
    orderNumber: input.orderNumber?.trim() || null,
    eventType: input.eventType,
    channel: input.channel,
    recipientMasked: maskRecipientValue(input.recipient),
    status: input.status,
    providerMessage: (input.providerMessage ?? "").trim().slice(0, 240),
    createdAt: nowIso,
  };

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { error } = await supabase.from("notification_delivery_logs").insert({
      id: entry.id,
      account_id: entry.accountId,
      order_id: entry.orderId,
      order_number: entry.orderNumber,
      event_type: entry.eventType,
      channel: entry.channel,
      recipient_masked: entry.recipientMasked,
      status: entry.status,
      provider_message: entry.providerMessage || null,
      created_at: entry.createdAt,
    });
    if (!error || !isSupabaseMissingTableError(error)) return;
  }

  const existing = readLocalLogs();
  existing.unshift(entry);
  writeLocalLogs(existing);
}

export async function listNotificationDeliveryLogs(
  limit = 40,
): Promise<NotificationDeliveryLogEntry[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("notification_delivery_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(safeLimit);
    if (!error && Array.isArray(data)) {
      return data.map((row) => ({
        id: String(row.id),
        accountId: row.account_id ? String(row.account_id) : null,
        orderId: row.order_id ? String(row.order_id) : null,
        orderNumber: row.order_number ? String(row.order_number) : null,
        eventType: (row.event_type as NotificationEventType) || "admin_test",
        channel: (row.channel as NotificationChannel) || "web_push",
        recipientMasked: String(row.recipient_masked ?? ""),
        status: (row.status as NotificationStatus) || "preview",
        providerMessage: String(row.provider_message ?? ""),
        createdAt: String(row.created_at ?? new Date().toISOString()),
      }));
    }
    if (error && !isSupabaseMissingTableError(error)) return [];
  }
  return readLocalLogs().slice(0, safeLimit);
}
