import { randomInt, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildEmailLogoHeaderHtml,
  getAccountFromToken,
  sendTransactionalEmail,
  verifySessionToken,
} from "./auth.server";
import type { SupportTicketCategory, SupportTicketRecord, SupportTicketStatus } from "./ops-types";
import type { Database } from "@/integrations/supabase/types";
import { getSupabaseAdminClient, isSupabaseMissingTableError } from "./supabase-admin.server";

const SUPPORT_DATA_DIR = path.resolve(process.cwd(), ".data");
const SUPPORT_FILE = path.resolve(SUPPORT_DATA_DIR, "chopify-support.json");
const SUPPORT_BCC_GMAIL = "chopifygh@gmail.com";
const SUPPORT_FROM_EMAIL = "Chopify Support Portal <support@chopify.shop>";

const VALID_CATEGORIES = new Set<SupportTicketCategory>([
  "customer",
  "vendor",
  "courier",
  "general",
  "payment",
]);

const VALID_STATUSES = new Set<SupportTicketStatus>(["open", "in_progress", "resolved", "closed"]);

const SUPPORT_RATE_WINDOW_MS = 10 * 60 * 1000;
const SUPPORT_RATE_COOLDOWN_MS = 30 * 1000;
const SUPPORT_RATE_MAX_PER_EMAIL = 3;
const SUPPORT_RATE_MAX_PER_IP = 6;
const supportRateBuckets = new Map<string, number[]>();

function checkSupportRateLimit(key: string, maxRequests: number, enforceCooldown: boolean): void {
  const now = Date.now();
  const prev = (supportRateBuckets.get(key) ?? []).filter(
    (ts) => now - ts < SUPPORT_RATE_WINDOW_MS,
  );
  if (
    enforceCooldown &&
    prev.length > 0 &&
    now - prev[prev.length - 1]! < SUPPORT_RATE_COOLDOWN_MS
  ) {
    throw new Error("Please wait 30 seconds before sending another support request.");
  }
  if (prev.length >= maxRequests) {
    throw new Error("Too many support requests sent recently. Please try again in 10 minutes.");
  }
  prev.push(now);
  supportRateBuckets.set(key, prev);
  if (supportRateBuckets.size > 1000) {
    for (const [k, timestamps] of supportRateBuckets.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < SUPPORT_RATE_WINDOW_MS);
      if (fresh.length === 0) supportRateBuckets.delete(k);
      else supportRateBuckets.set(k, fresh);
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function resolveDepartmentInbox(category: SupportTicketCategory): string {
  if (category === "vendor") return "vendor@chopify.shop";
  if (category === "courier") return "courier@chopify.shop";
  return "support@chopify.shop";
}

function normalizeTicketCategory(raw: string): SupportTicketCategory {
  const clean = raw.trim().toLowerCase();
  if (VALID_CATEGORIES.has(clean as SupportTicketCategory)) {
    return clean as SupportTicketCategory;
  }
  if (
    clean === "missing_item" ||
    clean === "wrong_order" ||
    clean === "food_safety" ||
    clean === "late_run"
  ) {
    return "customer";
  }
  return "general";
}

function normalizeTicketStatus(raw: string): SupportTicketStatus {
  const clean = raw.trim().toLowerCase() as SupportTicketStatus;
  if (VALID_STATUSES.has(clean)) return clean;
  return "open";
}

function readLocalTickets(): SupportTicketRecord[] {
  try {
    if (fs.existsSync(SUPPORT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUPPORT_FILE, "utf8")) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as SupportTicketRecord[];
      }
    }
  } catch {
    // ignore corrupt fallback file
  }
  return [];
}

function writeLocalTickets(tickets: SupportTicketRecord[]): void {
  try {
    fs.mkdirSync(SUPPORT_DATA_DIR, { recursive: true });
    fs.writeFileSync(SUPPORT_FILE, JSON.stringify(tickets, null, 2), "utf8");
  } catch {
    // ignore write failures in read-only environments
  }
}

export function resetLocalSupportTicketsForTest(): void {
  writeLocalTickets([]);
}

function mapRowToSupportTicket(row: Record<string, unknown>): SupportTicketRecord {
  const category = normalizeTicketCategory(String(row["category"] ?? "general"));
  const targetInbox =
    typeof row["target_inbox"] === "string" && row["target_inbox"]
      ? row["target_inbox"]
      : resolveDepartmentInbox(category);
  const message =
    typeof row["message"] === "string" && row["message"]
      ? row["message"]
      : typeof row["description"] === "string"
        ? row["description"]
        : "";
  const createdAt =
    typeof row["created_at"] === "string" && row["created_at"]
      ? row["created_at"]
      : new Date().toISOString();
  const updatedAt =
    typeof row["updated_at"] === "string" && row["updated_at"] ? row["updated_at"] : createdAt;

  return {
    id: String(row["id"] ?? randomUUID()),
    ticketNumber:
      typeof row["ticket_number"] === "string" && row["ticket_number"]
        ? row["ticket_number"]
        : `TKT-${String(row["id"] ?? "0000")
            .slice(0, 6)
            .toUpperCase()}`,
    accountId:
      typeof row["account_id"] === "string"
        ? row["account_id"]
        : typeof row["user_id"] === "string"
          ? row["user_id"]
          : null,
    senderRole:
      row["sender_role"] === "vendor" ||
      row["sender_role"] === "courier" ||
      row["sender_role"] === "admin" ||
      row["sender_role"] === "guest"
        ? row["sender_role"]
        : "customer",
    senderName:
      typeof row["sender_name"] === "string" && row["sender_name"]
        ? row["sender_name"]
        : "Chopify User",
    senderPhone: typeof row["sender_phone"] === "string" ? row["sender_phone"] : "",
    senderEmail: typeof row["sender_email"] === "string" ? row["sender_email"] : "",
    category,
    targetInbox,
    orderNumber: typeof row["order_number"] === "string" ? row["order_number"] : "",
    subject:
      typeof row["subject"] === "string" && row["subject"]
        ? row["subject"]
        : `Support request (${category})`,
    message,
    status: normalizeTicketStatus(String(row["status"] ?? "open")),
    adminNotes: typeof row["admin_notes"] === "string" ? row["admin_notes"] : "",
    resendMessageId: typeof row["resend_message_id"] === "string" ? row["resend_message_id"] : null,
    createdAt,
    updatedAt,
  };
}

function buildSupportEmailContent(ticket: SupportTicketRecord): {
  subject: string;
  html: string;
  text: string;
} {
  const categoryUpper = ticket.category.toUpperCase();
  const emailSubject = `[Chopify Support - ${categoryUpper}] ${ticket.subject}`;
  const safeTicket = escapeHtml(ticket.ticketNumber);
  const safeRole = escapeHtml(ticket.senderRole.toUpperCase());
  const safeName = escapeHtml(ticket.senderName);
  const safePhone = escapeHtml(ticket.senderPhone || "Not provided");
  const safeEmail = escapeHtml(ticket.senderEmail);
  const safeInbox = escapeHtml(ticket.targetInbox);
  const safeOrder = escapeHtml(ticket.orderNumber || "None");
  const safeSubject = escapeHtml(ticket.subject);
  const safeMessage = escapeHtml(ticket.message).replace(/\n/g, "<br />");

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(emailSubject)}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#faf7f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1614;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;">
      <tr>
        <td style="background:#9e2a2b;padding:22px 26px;color:#ffffff;">
          ${buildEmailLogoHeaderHtml(`Support Desk · Ticket ${ticket.ticketNumber} · ${ticket.targetInbox}`, true)}
        </td>
      </tr>
      <tr>
        <td style="padding:26px;">
          <h2 style="margin:0 0 12px;font-size:18px;color:#1f1614;">${safeSubject}</h2>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="4" style="background:#fdf6f2;border:1px solid #f0ded6;border-radius:10px;padding:12px;font-size:13px;margin-bottom:18px;">
            <tr><td style="color:#6e615d;width:130px;">Ticket Ref</td><td><strong>${safeTicket}</strong></td></tr>
            <tr><td style="color:#6e615d;">Category</td><td><strong>${escapeHtml(categoryUpper)}</strong> (${safeInbox})</td></tr>
            <tr><td style="color:#6e615d;">Sender Role</td><td><strong>${safeRole}</strong></td></tr>
            <tr><td style="color:#6e615d;">Sender Name</td><td>${safeName}</td></tr>
            <tr><td style="color:#6e615d;">Phone</td><td>${safePhone}</td></tr>
            <tr><td style="color:#6e615d;">Reply Email</td><td>${safeEmail}</td></tr>
            <tr><td style="color:#6e615d;">Order Ref</td><td>${safeOrder}</td></tr>
          </table>
          <div style="font-size:14px;line-height:1.65;color:#2b211e;border-left:3px solid #9e2a2b;padding-left:14px;">
            ${safeMessage}
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `Chopify Support Ticket ${ticket.ticketNumber}`,
    `Department: ${categoryUpper} (${ticket.targetInbox})`,
    `Role: ${ticket.senderRole}`,
    `From: ${ticket.senderName} | Phone: ${ticket.senderPhone || "Not provided"} | Email: ${ticket.senderEmail}`,
    `Order Ref: ${ticket.orderNumber || "None"}`,
    `Subject: ${ticket.subject}`,
    "",
    ticket.message,
  ].join("\n");

  return { subject: emailSubject, html, text };
}

export async function submitSupportTicket(
  token: string | null | undefined,
  input: {
    senderName?: string | undefined;
    senderPhone?: string | undefined;
    senderEmail: string;
    category: string;
    subject: string;
    message: string;
    orderNumber?: string | undefined;
    orderId?: string | undefined;
    requestIp?: string | undefined;
  },
): Promise<{
  ticket: SupportTicketRecord;
  emailSent: boolean;
  emailChannel: "resend" | "preview";
  message: string;
}> {
  const caller = await getAccountFromToken(token).catch(() => null);
  const account = caller?.account;
  const senderRole: SupportTicketRecord["senderRole"] = caller?.role ?? "guest";

  const senderEmail = (input.senderEmail || account?.email || "").trim().toLowerCase();
  if (!senderEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
    throw new Error("Enter a valid email address so our support team can reply to you.");
  }

  checkSupportRateLimit(`email:${senderEmail}`, SUPPORT_RATE_MAX_PER_EMAIL, true);
  const cleanIp = (input.requestIp || "").split(",")[0]?.trim();
  if (cleanIp) {
    checkSupportRateLimit(`ip:${cleanIp}`, SUPPORT_RATE_MAX_PER_IP, false);
  }

  const senderName = (input.senderName || account?.fullName || "Chopify User").trim().slice(0, 120);
  const senderPhone = (input.senderPhone || account?.phone || "").trim().slice(0, 40);
  const subject = input.subject.trim().slice(0, 180);
  const message = input.message.trim().slice(0, 2000);
  const orderNumber = (input.orderNumber ?? "").trim().slice(0, 40);

  if (subject.length < 3) {
    throw new Error("Enter a short subject describing your support request.");
  }
  if (message.length < 10) {
    throw new Error("Please describe your issue in at least 10 characters.");
  }

  const category = normalizeTicketCategory(input.category);
  const targetInbox = resolveDepartmentInbox(category);
  const nowIso = new Date().toISOString();
  const ticketId = randomUUID();
  const ticketNumber = `TKT-${randomInt(100000, 999999)}`;

  const ticket: SupportTicketRecord = {
    id: ticketId,
    ticketNumber,
    accountId: account?.id ?? null,
    senderRole,
    senderName,
    senderPhone,
    senderEmail,
    category,
    targetInbox,
    orderNumber,
    subject,
    message,
    status: "open",
    adminNotes: "",
    resendMessageId: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let emailSent = false;
  let emailChannel: "resend" | "preview" = "preview";

  const emailContent = buildSupportEmailContent(ticket);
  try {
    const emailRes = await sendTransactionalEmail({
      from: SUPPORT_FROM_EMAIL,
      to: targetInbox,
      bcc: [SUPPORT_BCC_GMAIL],
      replyTo: senderEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
    emailSent = emailRes.sent;
    emailChannel = emailRes.channel;
    ticket.resendMessageId = emailRes.emailId ?? null;
  } catch {
    // Do not drop support ticket persistence if Resend experiences transient network failures
    emailSent = false;
    emailChannel = "preview";
  }

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const isUuid =
      typeof input.orderId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.orderId);
    const { data, error } = await supabase
      .from("support_tickets")
      .insert({
        id: ticket.id,
        ticket_number: ticket.ticketNumber,
        account_id: ticket.accountId,
        user_id: null,
        sender_role: ticket.senderRole,
        sender_name: ticket.senderName,
        sender_phone: ticket.senderPhone,
        sender_email: ticket.senderEmail,
        category: ticket.category,
        target_inbox: ticket.targetInbox,
        order_id: isUuid && input.orderId ? input.orderId : null,
        order_number: ticket.orderNumber,
        subject: ticket.subject,
        description: ticket.message,
        message: ticket.message,
        status: ticket.status,
        admin_notes: "",
        resend_message_id: ticket.resendMessageId ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .maybeSingle();

    if (error && !isSupabaseMissingTableError(error)) {
      // Fallback safely to local storage if older table schema lacks upgraded columns
      const local = readLocalTickets();
      local.unshift(ticket);
      writeLocalTickets(local.slice(0, 500));
    } else if (data) {
      const normalized = mapRowToSupportTicket(data as Record<string, unknown>);
      const local = readLocalTickets().filter((entry) => entry.id !== normalized.id);
      local.unshift(normalized);
      writeLocalTickets(local.slice(0, 500));
      return {
        ticket: normalized,
        emailSent,
        emailChannel,
        message: emailSent
          ? `Support ticket ${normalized.ticketNumber} submitted and dispatched to ${targetInbox}.`
          : `Support ticket ${normalized.ticketNumber} saved for ${targetInbox} review.`,
      };
    }
  }

  const local = readLocalTickets().filter((entry) => entry.id !== ticket.id);
  local.unshift(ticket);
  writeLocalTickets(local.slice(0, 500));

  return {
    ticket,
    emailSent,
    emailChannel,
    message: emailSent
      ? `Support ticket ${ticket.ticketNumber} submitted and dispatched to ${targetInbox}.`
      : `Support ticket ${ticket.ticketNumber} saved for ${targetInbox} review.`,
  };
}

export async function listSupportTicketsForAdmin(
  token: string | null | undefined,
): Promise<SupportTicketRecord[]> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }

  const local = readLocalTickets();
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return local;
  }

  const { data, error } = await supabase
    .from("support_tickets")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    return local;
  }

  const remote = (data ?? []).map((row) => mapRowToSupportTicket(row as Record<string, unknown>));
  const merged = new Map<string, SupportTicketRecord>();
  for (const row of remote) merged.set(row.id, row);
  for (const row of local) {
    if (!merged.has(row.id)) merged.set(row.id, row);
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function updateSupportTicketAdmin(
  token: string | null | undefined,
  input: {
    ticketId: string;
    status: SupportTicketStatus;
    adminNotes?: string | undefined;
  },
): Promise<SupportTicketRecord> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }

  const nextStatus = normalizeTicketStatus(input.status);
  const nowIso = new Date().toISOString();
  const notes = input.adminNotes !== undefined ? input.adminNotes.trim().slice(0, 1000) : undefined;

  const supabase = getSupabaseAdminClient();
  let updatedRemote: SupportTicketRecord | null = null;
  if (supabase) {
    const patch: Database["public"]["Tables"]["support_tickets"]["Update"] = {
      status: nextStatus,
      updated_at: nowIso,
      ...(notes !== undefined ? { admin_notes: notes } : {}),
    };
    const { data, error } = await supabase
      .from("support_tickets")
      .update(patch)
      .eq("id", input.ticketId)
      .select("*")
      .maybeSingle();
    if (!error && data) {
      updatedRemote = mapRowToSupportTicket(data as Record<string, unknown>);
    }
  }

  const local = readLocalTickets();
  const idx = local.findIndex((item) => item.id === input.ticketId);
  if (idx >= 0) {
    const current = local[idx]!;
    const updated: SupportTicketRecord = {
      ...current,
      status: nextStatus,
      ...(notes !== undefined ? { adminNotes: notes } : {}),
      updatedAt: nowIso,
    };
    local[idx] = updated;
    writeLocalTickets(local);
    return updatedRemote ?? updated;
  }

  if (updatedRemote) {
    local.unshift(updatedRemote);
    writeLocalTickets(local.slice(0, 500));
    return updatedRemote;
  }

  throw new Error("Support ticket not found.");
}

export async function deleteSupportTicketAdmin(
  token: string | null | undefined,
  ticketId: string,
): Promise<{ ok: true; deletedTicketNumber: string }> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }

  const cleanId = ticketId.trim();
  if (!cleanId) {
    throw new Error("Ticket ID is required.");
  }

  let deletedNumber = cleanId;
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { data } = await supabase
      .from("support_tickets")
      .select("ticket_number")
      .eq("id", cleanId)
      .maybeSingle();
    if (data && typeof (data as Record<string, unknown>)["ticket_number"] === "string") {
      deletedNumber = String((data as Record<string, unknown>)["ticket_number"]);
    }
    await supabase.from("support_tickets").delete().eq("id", cleanId);
  }

  const local = readLocalTickets();
  const matched = local.find((item) => item.id === cleanId);
  if (matched) {
    deletedNumber = matched.ticketNumber;
    writeLocalTickets(local.filter((item) => item.id !== cleanId));
  }

  return { ok: true, deletedTicketNumber: deletedNumber };
}
