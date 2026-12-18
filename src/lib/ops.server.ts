import { randomInt, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { supabase as publicSupabase } from "@/lib/supabase-client";
import type { Database, Json } from "@/integrations/supabase/types";
import type { AccountProfile } from "./auth-types";
import {
  deidentifyAccountInStore,
  getAccountFromToken,
  getNotifyConfigStatus,
  listRegisteredAccountsInternal,
  normalizeGhanaPhone,
  resolvePublicAppUrl,
  sanitizeCourierPhotoUrl,
  sendNotifySmsBatch,
  sendTransactionalEmail,
  setCourierAccountProfilePhoto,
  setCustomerAccountProfilePhoto,
  setVendorAccountMenuMode,
  verifySessionToken,
} from "./auth.server";
import { listSupportTicketsForAdmin, updateSupportTicketAdmin } from "./support.server";
import {
  ALL_WEEKDAYS,
  getGhanaWeekdayKey,
  getWeekdayLabel,
  isItemScheduledForDay,
  PILOT_SITE,
  SLOT_CUTOFF_LABEL,
  SLOT_HANDOVER_LABEL,
  type VendorMenuMode,
  type WeekdayKey,
} from "./catalog";
import {
  aggregateCourierRating,
  deductBondServiceCharge,
  isCourierBondEligible,
  isCourierEligibleForDispatchAlert,
  isTimeInBreakWindow,
  outsideBreakDeliveryFeePesewas,
} from "./money";
import {
  getSupabaseAdminClient,
  hasSupabaseAdminConfig,
  isSupabaseMissingTableError,
  resolveSupabaseAdminEnv,
} from "./supabase-admin.server";
import {
  createKorapayCheckout,
  getCourierBondLedger,
  getCourierCreditWallet,
  getKorapayPaymentStatus,
  getVendorCommissionStatement,
  getVendorOpenCommissionStatement,
  setVendorSettlementStatus,
  settleCourierDeliveryCharge,
  upsertVendorCommissionStatement,
} from "./korapay.server";
import type {
  AccountDeletionRequestRecord,
  AccountDeletionStatus,
  AdminDashboardData,
  AdminFinanceSummary,
  ConnectedOrder,
  ConnectedOrderStatus,
  CourierBondEntry,
  CourierCreditLedgerEntry,
  CourierLivenessStatus,
  CourierPortalData,
  CourierRatingRecord,
  CourierSecurityBondStatus,
  CourierSecuritySnapshot,
  FinancialAdjustment,
  HandoverPoint,
  OpsAuditEntry,
  OpsIncident,
  OpsSettings,
  PublicOpsConfig,
  RegisteredCustomerSummary,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
  SmsDispatchAlert,
  SupportTicketRecord,
  SupportTicketStatus,
  VendorBillingSettlement,
  VendorCommissionStatement,
  VendorPortalData,
} from "./ops-types";

type VendorRow = Database["public"]["Tables"]["vendors"]["Row"];
type MenuItemRow = Database["public"]["Tables"]["menu_items"]["Row"];
type JsonObject = { [key: string]: Json | undefined };
type MenuItemOverride = {
  available?: boolean;
  price_pesewas?: number;
  stock_limit?: number | null;
  image_key?: string;
};

const DEMO_VENDOR_IDS = new Set(["efua", "waakye", "mama", "grill"]);
const COURIER_DELIVERY_SERVICE_CHARGE_PESEWAS = 150;
const MENU_IMAGES_BUCKET = "menu-images";
const COURIER_AVATARS_BUCKET = "courier-avatars";
const VALID_WEEKDAY_SET = new Set<WeekdayKey>(ALL_WEEKDAYS);

type CourierSecurityRecord = {
  livenessStatus: CourierLivenessStatus;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
  securityBondReference: string;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  probationGraduated: boolean;
  isOnline?: boolean;
  lastOnlineAt?: string;
};

type OpsDatabase = {
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  orders: ConnectedOrder[];
  smsAlerts: SmsDispatchAlert[];
  auditLog: OpsAuditEntry[];
  incidents: OpsIncident[];
  vendorRatesBps: Record<string, number>;
  partnerStatuses: Record<string, "active" | "paused" | "suspended" | "pending">;
  extraCouriers: RegisteredDispatchCourier[];
  courierSecurity: Record<string, CourierSecurityRecord>;
  courierBondLedger: CourierBondEntry[];
  courierRatings: CourierRatingRecord[];
  vendorSettlements: Record<string, VendorBillingSettlement>;
  financialAdjustments: FinancialAdjustment[];
  customMenuItems: MenuItemRow[];
  menuItemOverrides: Record<string, MenuItemOverride>;
  vendorMenuModes: Record<string, VendorMenuMode>;
  menuItemDays: Record<string, WeekdayKey[]>;
  courierCreditLedgers: Record<string, CourierCreditLedgerEntry[]>;
  accountDeletionRequests: AccountDeletionRequestRecord[];
};

const DATA_DIR = path.resolve(process.cwd(), ".data");
const OPS_FILE = path.resolve(DATA_DIR, "chopify-ops.json");

function formatGmtNow(): string {
  return (
    new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " GMT"
  );
}

function defaultOpsDatabase(): OpsDatabase {
  const nowIso = new Date().toISOString();
  const rawAdminPhone = process.env["ADMIN_PHONE"]?.trim() || "";
  return {
    settings: {
      slotOpen: true,
      maintenanceMode: false,
      maintenanceBanner:
        "Scheduled platform maintenance is in progress. Ordering will resume shortly.",
      announcementBanner: "",
      allowOfficeDelivery: true,
      officeDeliveryNote:
        "Want lunch brought straight to your office? Enter your building, floor, room, and mobile number.",
      cutoffLabel: "11:30 AM",
      handoverLabel: "12:30 PM",
      deliveryFeePesewas: 500,
      serviceChargePesewas: 150,
      courierMinCreditPesewas: 1500,
      courierCashCapPesewas: 30000,
      courierRequiredBondPesewas: 1500,
      courierProbationDropsLimit: 3,
      courierProbationMaxOrdersPerRun: 2,
      courierProbationCodCapPesewas: 15000,
      maxOrdersPerRun: 20,
      maxOrdersPerSlot: 60,
      notifySenderId:
        process.env["MNOTIFY_SENDER_ID"]?.trim() ||
        process.env["NOTIFY_SENDER_ID"]?.trim() ||
        "Chopify",
      adminNotificationEmail: process.env["ADMIN_EMAIL"]?.trim() || "primehaven26@gmail.com",
      adminNotificationPhone: rawAdminPhone ? normalizeGhanaPhone(rawAdminPhone) : "",
    },
    handoverPoints: [
      {
        id: "hp-main-gate",
        name: "Parliament House · Main gate",
        area: "Parliament House Complex",
        instructions:
          "Meet your courier at the main pedestrian security bay between 12:25 PM and 12:40 PM.",
        active: true,
        createdAt: nowIso,
      },
      {
        id: "hp-job-600",
        name: "Job 600 · Ground Floor Reception",
        area: "Parliament Annex (Job 600)",
        instructions:
          "Courier checks in at the Job 600 front security desk for quick lunch handover.",
        active: true,
        createdAt: nowIso,
      },
      {
        id: "hp-ministries",
        name: "Ministries Enclave · Tower Forecourt",
        area: "Ministries / Ridge",
        instructions: "Collect at the shaded canopy beside the visitor reception gate.",
        active: true,
        createdAt: nowIso,
      },
    ],
    orders: [],
    smsAlerts: [],
    auditLog: [],
    incidents: [],
    vendorRatesBps: {},
    partnerStatuses: {},
    extraCouriers: [],
    courierSecurity: {},
    courierBondLedger: [],
    courierRatings: [],
    vendorSettlements: {},
    financialAdjustments: [],
    customMenuItems: [],
    menuItemOverrides: {},
    vendorMenuModes: {},
    menuItemDays: {},
    courierCreditLedgers: {},
    accountDeletionRequests: [],
  };
}

let memoryOpsDb: OpsDatabase | null = null;

function readOpsDb(): OpsDatabase {
  if (memoryOpsDb) return memoryOpsDb;
  try {
    if (fs.existsSync(OPS_FILE)) {
      const raw = fs.readFileSync(OPS_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<OpsDatabase>;
      const fallback = defaultOpsDatabase();
      memoryOpsDb = {
        settings: { ...fallback.settings, ...(parsed.settings ?? {}) },
        handoverPoints: Array.isArray(parsed.handoverPoints)
          ? parsed.handoverPoints
          : fallback.handoverPoints,
        orders: Array.isArray(parsed.orders) ? parsed.orders : fallback.orders,
        smsAlerts: Array.isArray(parsed.smsAlerts) ? parsed.smsAlerts : fallback.smsAlerts,
        auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : fallback.auditLog,
        incidents: Array.isArray(parsed.incidents) ? parsed.incidents : fallback.incidents,
        vendorRatesBps:
          parsed.vendorRatesBps && typeof parsed.vendorRatesBps === "object"
            ? parsed.vendorRatesBps
            : {},
        partnerStatuses:
          parsed.partnerStatuses && typeof parsed.partnerStatuses === "object"
            ? parsed.partnerStatuses
            : {},
        extraCouriers: Array.isArray(parsed.extraCouriers)
          ? parsed.extraCouriers
          : fallback.extraCouriers,
        courierSecurity:
          parsed.courierSecurity && typeof parsed.courierSecurity === "object"
            ? parsed.courierSecurity
            : {},
        courierBondLedger: Array.isArray(parsed.courierBondLedger) ? parsed.courierBondLedger : [],
        courierRatings: Array.isArray(parsed.courierRatings) ? parsed.courierRatings : [],
        vendorSettlements:
          parsed.vendorSettlements && typeof parsed.vendorSettlements === "object"
            ? parsed.vendorSettlements
            : {},
        financialAdjustments: Array.isArray(parsed.financialAdjustments)
          ? parsed.financialAdjustments
          : [],
        customMenuItems: Array.isArray(parsed.customMenuItems) ? parsed.customMenuItems : [],
        menuItemOverrides:
          parsed.menuItemOverrides && typeof parsed.menuItemOverrides === "object"
            ? parsed.menuItemOverrides
            : {},
        vendorMenuModes:
          parsed.vendorMenuModes && typeof parsed.vendorMenuModes === "object"
            ? parsed.vendorMenuModes
            : {},
        menuItemDays:
          parsed.menuItemDays && typeof parsed.menuItemDays === "object" ? parsed.menuItemDays : {},
        courierCreditLedgers:
          parsed.courierCreditLedgers && typeof parsed.courierCreditLedgers === "object"
            ? parsed.courierCreditLedgers
            : {},
        accountDeletionRequests: Array.isArray(parsed.accountDeletionRequests)
          ? parsed.accountDeletionRequests
          : [],
      };
      return memoryOpsDb;
    }
  } catch {
    // Fall back to fresh in-memory store
  }
  memoryOpsDb = defaultOpsDatabase();
  writeOpsDb(memoryOpsDb);
  return memoryOpsDb;
}

function writeOpsDb(db: OpsDatabase): void {
  memoryOpsDb = db;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const target = path.resolve(DATA_DIR, "chopify-ops.json");
    if (!target.startsWith(DATA_DIR + path.sep)) return;
    fs.writeFileSync(target, JSON.stringify(db, null, 2), "utf8");
  } catch {
    // Ignore filesystem persistence failure in read-only runtimes
  }
}

function getPersistentOperationsClient() {
  const client = getSupabaseAdminClient();
  if (!client && (process.env["NODE_ENV"] === "production" || process.env["VERCEL"] === "1")) {
    throw new Error(
      "Live operations require SUPABASE_URL and the server-only SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return client;
}

function serializeOrder(order: ConnectedOrder): JsonObject {
  return JSON.parse(JSON.stringify(order)) as JsonObject;
}

function isConnectedOrder(value: unknown): value is ConnectedOrder {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const order = value as Record<string, unknown>;
  return (
    typeof order["id"] === "string" &&
    typeof order["orderNumber"] === "string" &&
    typeof order["vendorId"] === "string" &&
    typeof order["customerName"] === "string" &&
    Array.isArray(order["items"]) &&
    typeof order["foodTotalPesewas"] === "number" &&
    typeof order["deliveryFeePesewas"] === "number" &&
    typeof order["createdAt"] === "string"
  );
}

function liveOrderPersistenceError(error: { code?: string; message?: string }): Error {
  if (isSupabaseMissingTableError(error)) {
    return new Error(
      "Live-order storage is missing. Run supabase/operations-reliability-upgrade.sql in Supabase first.",
    );
  }
  return new Error(error.message || "Could not persist live order state.");
}

function toLiveOrderRow(order: ConnectedOrder, emitEvents = true) {
  return {
    id: order.id,
    order_number: order.orderNumber,
    customer_account_id: order.customerAccountId ?? null,
    customer_phone: order.customerPhone,
    vendor_id: order.vendorId,
    assigned_courier_id: order.assignedCourierId,
    status: order.status,
    order_data: serializeOrder(order),
    emit_events: emitEvents,
    created_at: order.createdAt,
    updated_at: order.updatedAt ?? order.createdAt,
  };
}

async function loadLiveOrders(db: OpsDatabase): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;

  const { data, error } = await client
    .from("chopgate_live_orders")
    .select("id, order_data, updated_at")
    .order("created_at", { ascending: false });
  if (error) throw liveOrderPersistenceError(error);

  if (data.length === 0 && db.orders.length > 0) {
    const { error: importError } = await client.from("chopgate_live_orders").upsert(
      db.orders.map((order) => toLiveOrderRow(order, false)),
      {
        onConflict: "id",
        ignoreDuplicates: true,
      },
    );
    if (importError) throw liveOrderPersistenceError(importError);
  }

  if (data.length === 0) return;
  db.orders = data.map((row) => {
    const parsed: unknown = JSON.parse(JSON.stringify(row.order_data));
    if (!isConnectedOrder(parsed) || parsed.id !== row.id) {
      throw new Error(`Stored live order ${row.id} has invalid order data.`);
    }
    return { ...parsed, updatedAt: row.updated_at };
  });
}

async function insertLiveOrder(order: ConnectedOrder): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;
  const { error } = await client.from("chopgate_live_orders").insert(toLiveOrderRow(order));
  if (error) throw liveOrderPersistenceError(error);
}

async function updateLiveOrder(order: ConnectedOrder, expectedUpdatedAt: string): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;
  const { data, error } = await client
    .from("chopgate_live_orders")
    .update(toLiveOrderRow(order))
    .eq("id", order.id)
    .eq("updated_at", expectedUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error) throw liveOrderPersistenceError(error);
  if (!data) {
    throw new Error("This order was updated elsewhere. Refresh the page and try again.");
  }
}

const courierBondStatuses = new Set<CourierSecurityBondStatus>([
  "unpaid",
  "pending_review",
  "posted",
  "slashed",
  "refunded",
]);

async function syncCourierStateFromSupabase(
  db: OpsDatabase,
  accounts: AccountProfile[],
  accountIds?: string[],
): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;
  const courierIds = (
    accountIds ?? accounts.filter((a) => a.role === "courier").map((a) => a.id)
  ).filter(Boolean);
  if (!courierIds.length) return;

  const { data, error } = await client.from("couriers").select("*").in("account_id", courierIds);
  if (error) {
    if (isSupabaseMissingTableError(error)) {
      throw new Error("Courier state storage is missing. Run supabase_ops_schema.sql first.");
    }
    throw new Error(error.message || "Could not load persisted courier approval state.");
  }

  for (const courier of data) {
    if (!courier.account_id) continue;
    db.partnerStatuses[courier.account_id] = toCourierStatus(courier.status, "pending");
    const existing = db.courierSecurity[courier.account_id];
    const rawCourier = courier as unknown as Record<string, unknown>;
    const persistedOnline =
      typeof rawCourier["is_online"] === "boolean" ? rawCourier["is_online"] : undefined;
    const persistedLastOnline =
      typeof rawCourier["last_online_at"] === "string" ? rawCourier["last_online_at"] : undefined;
    const lastOnlineAt = persistedLastOnline ?? existing?.lastOnlineAt;
    db.courierSecurity[courier.account_id] = {
      livenessStatus:
        courier.liveness_status === "submitted" ||
        courier.liveness_status === "verified" ||
        courier.liveness_status === "rejected"
          ? courier.liveness_status
          : (existing?.livenessStatus ?? "not_submitted"),
      securityBondPesewas: courier.security_bond_pesewas ?? existing?.securityBondPesewas ?? 0,
      securityBondStatus: courierBondStatuses.has(
        courier.security_bond_status as CourierSecurityBondStatus,
      )
        ? (courier.security_bond_status as CourierSecurityBondStatus)
        : (existing?.securityBondStatus ?? "unpaid"),
      securityBondReference:
        courier.security_bond_reference ?? existing?.securityBondReference ?? "",
      probationCompletedDrops:
        courier.probation_completed_drops ?? existing?.probationCompletedDrops ?? 0,
      probationLimitDrops:
        courier.probation_limit_drops ??
        existing?.probationLimitDrops ??
        db.settings.courierProbationDropsLimit,
      probationGraduated: courier.probation_graduated ?? existing?.probationGraduated ?? false,
      isOnline: persistedOnline ?? existing?.isOnline ?? false,
      ...(lastOnlineAt ? { lastOnlineAt } : {}),
    };
  }
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "PGRST204" ||
    code === "42703" ||
    (msg.includes("column") && (msg.includes("does not exist") || msg.includes("schema cache")))
  );
}

async function loadCourierRatings(db: OpsDatabase): Promise<void> {
  if (!hasSupabaseAdminConfig()) return;
  const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
  if (!url || !serviceRoleKey) return;
  try {
    const headers = new Headers({
      apikey: serviceRoleKey,
      Accept: "application/json",
    });
    if (!serviceRoleKey.startsWith("sb_secret_")) {
      headers.set("Authorization", `Bearer ${serviceRoleKey}`);
    }
    const res = await fetch(
      `${url}/rest/v1/courier_ratings?select=id,order_id,order_number,courier_id,customer_account_id,customer_name,rating,comment,created_at&order=created_at.desc&limit=1000`,
      { headers },
    );
    if (!res.ok) return;
    const rows = (await res.json()) as unknown;
    if (!Array.isArray(rows)) return;
    const mapped: CourierRatingRecord[] = [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const ratingNum = Number(row["rating"]);
      if (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 5) continue;
      mapped.push({
        id: String(row["id"] ?? ""),
        orderId: String(row["order_id"] ?? ""),
        orderNumber: String(row["order_number"] ?? ""),
        courierId: String(row["courier_id"] ?? ""),
        customerAccountId:
          typeof row["customer_account_id"] === "string" ? row["customer_account_id"] : null,
        customerName: String(row["customer_name"] ?? ""),
        rating: Math.round(ratingNum),
        comment: String(row["comment"] ?? ""),
        createdAt: String(row["created_at"] ?? new Date().toISOString()),
      });
    }
    const byOrder = new Map<string, CourierRatingRecord>();
    for (const item of mapped) {
      if (item.orderId) byOrder.set(item.orderId, item);
    }
    for (const local of db.courierRatings) {
      if (local.orderId && !byOrder.has(local.orderId)) {
        byOrder.set(local.orderId, local);
      }
    }
    db.courierRatings = Array.from(byOrder.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  } catch {
    // Gracefully fall back to local cache before v4 SQL migration is applied
  }
}

async function persistCourierRatingToSupabase(record: CourierRatingRecord): Promise<void> {
  if (!hasSupabaseAdminConfig()) return;
  const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
  if (!url || !serviceRoleKey) return;
  const headers = new Headers({
    apikey: serviceRoleKey,
    "Content-Type": "application/json",
    Accept: "application/json",
    Prefer: "return=minimal",
  });
  if (!serviceRoleKey.startsWith("sb_secret_")) {
    headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  }
  const res = await fetch(`${url}/rest/v1/courier_ratings`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      order_id: record.orderId,
      order_number: record.orderNumber,
      courier_id: record.courierId,
      customer_account_id: record.customerAccountId,
      customer_name: record.customerName,
      rating: record.rating,
      comment: record.comment,
      created_at: record.createdAt,
    }),
  });
  if (res.ok || res.status === 404) return;
  const text = await res.text();
  if (res.status === 409 || text.includes("23505")) {
    throw new Error("You have already rated the courier for this delivery.");
  }
  if (text.includes("PGRST205") || text.includes("42P01") || text.includes("courier_ratings")) {
    return;
  }
}

async function persistCourierState(
  db: OpsDatabase,
  courierId: string,
  account: AccountProfile,
): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;
  const security = getCourierSecurityRecord(db, courierId);
  const status = toCourierStatus(db.partnerStatuses[courierId], "pending");
  const profile = account.courierProfile;
  const payload = {
    status,
    liveness_status: security.livenessStatus,
    security_bond_pesewas: security.securityBondPesewas,
    security_bond_status: security.securityBondStatus,
    security_bond_reference: security.securityBondReference,
    probation_completed_drops: security.probationCompletedDrops,
    probation_limit_drops: security.probationLimitDrops,
    probation_graduated: security.probationGraduated,
    full_name: account.fullName || "Registered Courier",
    phone: account.phone,
    email: account.email,
    vehicle_type: profile?.vehicleType ?? "motorbike",
    plate_number: profile?.plateNumber ?? "",
    ghana_card_id: profile?.ghanaCardId ?? "",
    momo_number: profile?.momoNumber ?? account.phone,
    guarantor_name: profile?.guarantorName ?? "",
    guarantor_phone: profile?.guarantorPhone ?? "",
    preferred_zone: profile?.preferredZone ?? "Parliament House",
    updated_at: new Date().toISOString(),
  };
  const payloadWithOnline = {
    ...payload,
    is_online: Boolean(security.isOnline),
    last_online_at: security.lastOnlineAt ?? null,
  } as typeof payload;
  const { data: existing, error: lookupError } = await client
    .from("couriers")
    .select("id")
    .eq("account_id", courierId)
    .maybeSingle();
  if (lookupError) {
    if (isSupabaseMissingTableError(lookupError)) {
      throw new Error("Courier state storage is missing. Run supabase_ops_schema.sql first.");
    }
    throw new Error(lookupError.message || "Could not check the courier record.");
  }

  if (existing) {
    const { error } = await client.from("couriers").update(payloadWithOnline).eq("id", existing.id);
    if (error && isMissingColumnError(error)) {
      const retry = await client.from("couriers").update(payload).eq("id", existing.id);
      if (retry.error) {
        throw new Error(retry.error.message || "Could not save courier approval state.");
      }
      return;
    }
    if (error) throw new Error(error.message || "Could not save courier approval state.");
    return;
  }

  const { error } = await client.from("couriers").insert({
    account_id: courierId,
    ...payloadWithOnline,
    credit_balance_pesewas: 0,
  });
  if (error && isMissingColumnError(error)) {
    const retry = await client.from("couriers").insert({
      account_id: courierId,
      ...payload,
      credit_balance_pesewas: 0,
    });
    if (retry.error) {
      throw new Error(retry.error.message || "Could not create persistent courier state.");
    }
    return;
  }
  if (error) throw new Error(error.message || "Could not create persistent courier state.");
}

function appendAudit(
  db: OpsDatabase,
  actor: string,
  orderNumber: string,
  event: string,
  reason: string,
) {
  db.auditLog.unshift({
    id: `aud-${randomUUID().slice(0, 8)}`,
    timestamp: formatGmtNow(),
    actor,
    orderNumber,
    event,
    reason,
  });
  if (db.auditLog.length > 300) {
    db.auditLog = db.auditLog.slice(0, 300);
  }
}

function requireAdmin(token: string | null | undefined): void {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
}

function toCourierStatus(
  status: string | undefined,
  fallback: RegisteredDispatchCourier["status"],
): RegisteredDispatchCourier["status"] {
  if (status === "active" || status === "pending" || status === "suspended") return status;
  if (status === "paused") return "suspended";
  return fallback;
}

function buildSmsDispatchAlert(params: {
  orderId: string;
  orderNumber: string;
  title: string;
  message: string;
  res: Awaited<ReturnType<typeof sendNotifySmsBatch>>;
  createdAt?: string;
}): SmsDispatchAlert {
  const { res } = params;
  return {
    id: `sms-${randomUUID().slice(0, 8)}`,
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    title: params.title,
    message: params.message,
    recipientCount: res.recipientCount,
    recipientsMasked: res.recipientsMasked,
    channel: res.channel,
    ...(res.campaignId !== undefined ? { campaignId: res.campaignId } : {}),
    ...(res.creditLeft !== undefined ? { creditLeft: res.creditLeft } : {}),
    ...(res.providerMessage !== undefined ? { providerMessage: res.providerMessage } : {}),
    createdAt: params.createdAt ?? new Date().toISOString(),
  };
}

function getCourierSecurityRecord(
  db: OpsDatabase,
  courierId: string,
  extra?: RegisteredDispatchCourier,
): CourierSecurityRecord {
  const existing = db.courierSecurity[courierId];
  const deliveredCount = db.orders.filter(
    (o) => o.assignedCourierId === courierId && o.status === "delivered",
  ).length;
  const derivedLiveness: CourierLivenessStatus =
    existing?.livenessStatus ?? extra?.livenessStatus ?? "not_submitted";
  const probationLimitDrops = Math.min(
    existing?.probationLimitDrops ??
      extra?.probationLimitDrops ??
      db.settings.courierProbationDropsLimit,
    db.settings.courierProbationDropsLimit,
  );
  const probationCompletedDrops = Math.max(
    existing?.probationCompletedDrops ?? extra?.probationCompletedDrops ?? 0,
    deliveredCount,
  );
  const probationGraduated =
    Boolean(existing?.probationGraduated ?? extra?.probationGraduated) ||
    probationCompletedDrops >= probationLimitDrops;

  const lastOnlineAt = existing?.lastOnlineAt ?? extra?.lastOnlineAt;
  return {
    livenessStatus: derivedLiveness,
    securityBondPesewas: existing?.securityBondPesewas ?? extra?.securityBondPesewas ?? 0,
    securityBondStatus: existing?.securityBondStatus ?? extra?.securityBondStatus ?? "unpaid",
    securityBondReference: existing?.securityBondReference ?? extra?.securityBondReference ?? "",
    probationCompletedDrops,
    probationLimitDrops,
    probationGraduated,
    isOnline: Boolean(existing?.isOnline ?? extra?.isOnline ?? false),
    ...(lastOnlineAt ? { lastOnlineAt } : {}),
  };
}

function hasValidCourierBond(
  db: OpsDatabase,
  sec: Pick<CourierSecurityRecord, "securityBondStatus" | "securityBondPesewas">,
): boolean {
  return isCourierBondEligible(
    sec.securityBondStatus,
    sec.securityBondPesewas,
    db.settings.courierRequiredBondPesewas,
    db.settings.serviceChargePesewas,
  );
}

function canReceiveCourierOrderAlert(
  db: OpsDatabase,
  courier: RegisteredDispatchCourier,
  order: ConnectedOrder,
): boolean {
  const sec = getCourierSecurityRecord(db, courier.id, courier);
  return isCourierEligibleForDispatchAlert({
    status: courier.status,
    phone: courier.phone,
    isOnline: Boolean(courier.isOnline ?? sec.isOnline),
    bondEligible: hasValidCourierBond(db, courier),
    isOfficeDelivery: order.deliveryType === "office",
    probationGraduated: sec.probationGraduated,
  });
}

function getCourierActiveRunOrders(db: OpsDatabase, courierId: string): ConnectedOrder[] {
  return db.orders.filter(
    (o) =>
      o.assignedCourierId === courierId &&
      ["placed", "accepted", "ready", "picked_up", "at_gate"].includes(o.status),
  );
}

function getMergedCouriers(
  db: OpsDatabase,
  accounts: AccountProfile[],
): RegisteredDispatchCourier[] {
  const authCouriers = accounts
    .filter(
      (a) =>
        a.role === "courier" && !a.phone.startsWith("DEL_") && a.fullName !== "Deleted Account",
    )
    .map<RegisteredDispatchCourier>((a) => {
      const sec = getCourierSecurityRecord(db, a.id);
      const ratingStats = aggregateCourierRating(db.courierRatings, a.id);
      return {
        id: a.id,
        fullName: a.fullName || "Registered Courier",
        phone: a.phone,
        email: a.email,
        vehicleType: a.courierProfile?.vehicleType ?? "motorbike",
        plateNumber: a.courierProfile?.plateNumber ?? "Pending plate",
        ghanaCardId: a.courierProfile?.ghanaCardId ?? "Pending ID",
        livenessStatus: sec.livenessStatus,
        securityBondPesewas: sec.securityBondPesewas,
        securityBondStatus: sec.securityBondStatus,
        ...(sec.securityBondReference ? { securityBondReference: sec.securityBondReference } : {}),
        probationCompletedDrops: sec.probationCompletedDrops,
        probationLimitDrops: sec.probationLimitDrops,
        probationGraduated: sec.probationGraduated,
        ...(a.courierProfile?.guarantorName
          ? { guarantorName: a.courierProfile.guarantorName }
          : {}),
        ...(a.courierProfile?.guarantorPhone
          ? { guarantorPhone: a.courierProfile.guarantorPhone }
          : {}),
        preferredZone: a.courierProfile?.preferredZone ?? "Parliament House",
        profilePhotoUrl: sanitizeCourierPhotoUrl(a.courierProfile?.profilePhotoUrl) ?? null,
        isOnline: Boolean(sec.isOnline),
        ...(sec.lastOnlineAt ? { lastOnlineAt: sec.lastOnlineAt } : {}),
        ratingAverage: ratingStats.average,
        ratingCount: ratingStats.count,
        status: toCourierStatus(db.partnerStatuses[a.id], "pending"),
        source: "signup",
        updatedAt: a.updatedAt,
      };
    });

  const extra = db.extraCouriers.map((c) => {
    const sec = getCourierSecurityRecord(db, c.id, c);
    const ratingStats = aggregateCourierRating(db.courierRatings, c.id);
    return {
      ...c,
      livenessStatus: sec.livenessStatus,
      securityBondPesewas: sec.securityBondPesewas,
      securityBondStatus: sec.securityBondStatus,
      ...(sec.securityBondReference ? { securityBondReference: sec.securityBondReference } : {}),
      probationCompletedDrops: sec.probationCompletedDrops,
      probationLimitDrops: sec.probationLimitDrops,
      probationGraduated: sec.probationGraduated,
      isOnline: Boolean(sec.isOnline),
      ...(sec.lastOnlineAt ? { lastOnlineAt: sec.lastOnlineAt } : {}),
      ratingAverage: ratingStats.average,
      ratingCount: ratingStats.count,
      status: toCourierStatus(db.partnerStatuses[c.id], c.status),
    };
  });

  const seenPhones = new Set(authCouriers.map((c) => c.phone).filter(Boolean));
  return [...authCouriers, ...extra.filter((c) => !c.phone || !seenPhones.has(c.phone))];
}

function getMergedVendors(db: OpsDatabase, accounts: AccountProfile[]): RegisteredVendorSummary[] {
  return accounts
    .filter(
      (a) => a.role === "vendor" && !a.phone.startsWith("DEL_") && a.fullName !== "Deleted Account",
    )
    .map<RegisteredVendorSummary>((a) => ({
      id: a.id,
      name: a.vendorProfile?.shopName || a.fullName || "New Partner Kitchen",
      ownerName: a.fullName || "Vendor Owner",
      phone: a.phone,
      momoNumber: a.vendorProfile?.momoNumber || a.phone,
      cuisine: a.vendorProfile?.cuisine || "Ghanaian local",
      shopAddress: a.vendorProfile?.shopAddress || "Location pending",
      shopLat: a.vendorProfile?.shopLat ?? null,
      shopLng: a.vendorProfile?.shopLng ?? null,
      menuMode: a.vendorProfile?.menuMode ?? "daily",
      hygieneCertNumber: a.vendorProfile?.hygieneCertNumber || "Pending",
      hygieneCertExpiry: a.vendorProfile?.hygieneCertExpiry || "",
      commissionBps: db.vendorRatesBps[a.id] ?? 800,
      status:
        (db.partnerStatuses[a.id] as "active" | "paused" | "pending") ??
        (a.profileCompleted ? "active" : "pending"),
      source: "signup",
    }));
}

function getRegisteredCustomers(
  db: OpsDatabase,
  accounts: AccountProfile[],
): RegisteredCustomerSummary[] {
  return accounts
    .filter(
      (a) =>
        a.role === "customer" && !a.phone.startsWith("DEL_") && a.fullName !== "Deleted Account",
    )
    .map((a) => {
      const custOrders = db.orders.filter(
        (o) =>
          (a.phone && o.customerPhone === a.phone) || (a.fullName && o.customerName === a.fullName),
      );
      const totalSpentPesewas = custOrders
        .filter((o) => o.status !== "cancelled")
        .reduce((sum, o) => sum + o.foodTotalPesewas + o.deliveryFeePesewas, 0);
      return {
        id: a.id,
        fullName: a.fullName || "Customer",
        phone: a.phone,
        email: a.email,
        onboardingStatus: a.onboardingStatus,
        ordersCount: custOrders.length,
        totalSpentPesewas,
        defaultDropPoint: a.customerPreferences?.defaultDropPoint || "Parliament House · Main gate",
        updatedAt: a.updatedAt,
      };
    });
}

function computeAdminFinances(db: OpsDatabase): AdminFinanceSummary {
  const activeOrders = db.orders.filter((o) => o.status !== "cancelled");
  const ongoingStatuses: ConnectedOrderStatus[] = [
    "placed",
    "awaiting_payment",
    "accepted",
    "preparing",
    "ready",
    "picked_up",
    "at_gate",
  ];
  const ongoingOrders = db.orders.filter((o) => ongoingStatuses.includes(o.status)).length;
  const deliveredList = db.orders.filter((o) => o.status === "delivered");
  const cancelledOrLockedOrders = db.orders.filter(
    (o) => o.status === "cancelled" || o.status === "locked",
  ).length;
  const awaitingMomoOrders = db.orders.filter(
    (o) => o.paymentMode === "momo" && !o.momoConfirmed && o.status !== "cancelled",
  ).length;
  const unclaimedOrders = db.orders.filter(
    (o) => !o.assignedCourierId && o.status !== "delivered" && o.status !== "cancelled",
  ).length;

  const totalGmvPesewas = activeOrders.reduce(
    (sum, o) => sum + o.foodTotalPesewas + o.deliveryFeePesewas,
    0,
  );
  const deliveredFoodPesewas = deliveredList.reduce((sum, o) => sum + o.foodTotalPesewas, 0);
  const totalCommissionPesewas = activeOrders.reduce((sum, o) => {
    const rate = o.commissionBpsSnapshot ?? db.vendorRatesBps[o.vendorId] ?? 800;
    return sum + Math.round((o.foodTotalPesewas * rate) / 10000);
  }, 0);
  const deliveryFeePoolPesewas = activeOrders.reduce((sum, o) => sum + o.deliveryFeePesewas, 0);
  const serviceChargeRevenuePesewas = deliveredList.length * db.settings.serviceChargePesewas;
  const momoVolumePesewas = activeOrders
    .filter((o) => o.paymentMode === "momo")
    .reduce((sum, o) => sum + o.foodTotalPesewas, 0);
  const cashVolumePesewas = activeOrders
    .filter((o) => o.paymentMode === "cash")
    .reduce((sum, o) => sum + o.foodTotalPesewas + o.deliveryFeePesewas, 0);
  const netVendorPayablePesewas = Math.max(
    0,
    activeOrders.reduce((sum, o) => sum + o.foodTotalPesewas, 0) - totalCommissionPesewas,
  );
  const adjustmentsTotalPesewas = db.financialAdjustments.reduce(
    (sum, adj) =>
      sum +
      (adj.kind === "refund" || adj.kind === "payout" ? -adj.amountPesewas : adj.amountPesewas),
    0,
  );

  return {
    totalOrders: db.orders.length,
    ongoingOrders,
    deliveredOrders: deliveredList.length,
    cancelledOrLockedOrders,
    awaitingMomoOrders,
    unclaimedOrders,
    totalGmvPesewas,
    deliveredFoodPesewas,
    totalCommissionPesewas,
    deliveryFeePoolPesewas,
    serviceChargeRevenuePesewas,
    momoVolumePesewas,
    cashVolumePesewas,
    netVendorPayablePesewas,
    adjustmentsTotalPesewas,
  };
}

function getUtcDayKey(iso = new Date().toISOString()): string {
  return iso.slice(0, 10);
}

function getTodayOutsideBreakOrders(db: OpsDatabase, now = new Date()): ConnectedOrder[] {
  const today = getUtcDayKey(now.toISOString());
  return db.orders.filter(
    (o) =>
      o.deliveryWindow === "outside_break" &&
      o.status !== "cancelled" &&
      getUtcDayKey(o.createdAt) === today,
  );
}

function recalculateTodayOutsideBreakFees(db: OpsDatabase, now = new Date()): number {
  const pool = getTodayOutsideBreakOrders(db, now);
  if (pool.length === 0) return outsideBreakDeliveryFeePesewas(1);
  const fee = outsideBreakDeliveryFeePesewas(pool.length);
  for (const o of pool) {
    if (o.status !== "delivered") {
      o.deliveryFeePesewas = fee;
    }
  }
  return fee;
}

export async function getPublicOpsConfig(): Promise<PublicOpsConfig> {
  const db = readOpsDb();
  await loadLiveOrders(db);
  const accounts = await listRegisteredAccountsInternal();
  const vendors = getMergedVendors(db, accounts);
  const outsideBreakOrdersToday = getTodayOutsideBreakOrders(db).length;
  return {
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((hp) => hp.active),
    pausedVendorIds: vendors.filter((v) => v.status !== "active").map((v) => v.id),
    extraVendors: vendors.filter((v) => v.source === "signup" && v.status === "active"),
    outsideBreakOrdersToday,
    outsideBreakFeePesewas: outsideBreakDeliveryFeePesewas(outsideBreakOrdersToday + 1),
  };
}

export async function placeConnectedOrderAndNotify(
  token: string | null | undefined,
  input: {
    vendorId: string;
    items: Array<{ id: string; name?: string; quantity: number; price_pesewas?: number }>;
    paymentMode: "momo" | "cash";
    notes: string;
    deliveryType: "handover_point" | "office";
    handoverPointId?: string | null;
    officeAddress?: string;
    deliveryContactPhone?: string;
    deliveryWindow?: "break" | "outside_break";
    requestedDeliveryTime?: string;
    customerName?: string;
    orderNumber?: string;
    handoverCode?: string;
  },
): Promise<{
  order: ConnectedOrder;
  smsAlert: SmsDispatchAlert;
}> {
  const db = readOpsDb();
  await loadLiveOrders(db);
  if (db.settings.maintenanceMode) {
    throw new Error(db.settings.maintenanceBanner || "Platform is in scheduled maintenance.");
  }
  if (!db.settings.slotOpen) {
    throw new Error("Lunch slots are currently closed (Recess / Holiday).");
  }
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 20) {
    throw new Error("Choose between 1 and 20 menu items.");
  }

  const [caller, registeredAccounts] = await Promise.all([
    getAccountFromToken(token),
    listRegisteredAccountsInternal(),
  ]);
  await syncCourierStateFromSupabase(db, registeredAccounts);
  const customerName =
    caller?.account?.fullName?.trim() || input.customerName?.trim() || "Preview Customer";

  let normalizedContactPhone = normalizeGhanaPhone(
    input.deliveryContactPhone?.trim() || caller?.account?.phone || "",
  );
  if (input.deliveryType === "office") {
    if (!db.settings.allowOfficeDelivery) {
      throw new Error("Office delivery is currently disabled by coordinator settings.");
    }
    if (!input.officeAddress || input.officeAddress.trim().length < 4) {
      throw new Error("Enter your office building, floor, and room (e.g. Job 600, 4th Floor).");
    }
    if (!normalizedContactPhone || normalizedContactPhone.length < 13) {
      throw new Error("Enter a valid 9-digit Ghana delivery contact phone number.");
    }
  } else if (!normalizedContactPhone) {
    normalizedContactPhone = caller?.account?.phone || "";
  }

  let selectedHandover: HandoverPoint | undefined;
  let dropPoint = db.handoverPoints.find((h) => h.active)?.name ?? "Parliament House · Main gate";
  if (input.deliveryType === "handover_point") {
    selectedHandover = db.handoverPoints.find((h) => h.id === input.handoverPointId && h.active);
    if (!selectedHandover) {
      selectedHandover = db.handoverPoints.find((h) => h.active);
    }
    if (!selectedHandover) {
      throw new Error("No active handover point is currently configured.");
    }
    dropPoint = selectedHandover.name;
  } else {
    dropPoint = `Office · ${input.officeAddress!.trim()}`;
  }

  let foodTotalPesewas = 0;
  const resolvedItems: ConnectedOrder["items"] = [];
  const todayKey = getGhanaWeekdayKey();
  const vendorMenuMode: VendorMenuMode =
    db.vendorMenuModes[input.vendorId] ??
    registeredAccounts.find((a) => a.id === input.vendorId && a.role === "vendor")?.vendorProfile
      ?.menuMode ??
    "daily";

  let supabaseMenuItems: MenuItemRow[] = [];
  try {
    const reader = getSupabaseAdminClient() ?? publicSupabase;
    const itemsRes = await reader
      .from("menu_items")
      .select("*")
      .eq("vendor_id", input.vendorId)
      .limit(200);
    if (!itemsRes.error && itemsRes.data) {
      supabaseMenuItems = itemsRes.data;
    }
  } catch {
    // Use local store fallback if Supabase read fails
  }

  for (const line of input.items) {
    const qty = Number(line.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new Error("Each item quantity must be between 1 and 20.");
    }
    const customItem = db.customMenuItems.find((m) => m.id === line.id);
    const dbItem = supabaseMenuItems.find((m) => m.id === line.id);
    const knownItem = customItem ?? dbItem;
    const itemName = knownItem ? knownItem.name : String(line.name ?? line.id);
    if (
      !isItemScheduledForDay({
        menuMode: vendorMenuMode,
        itemDays: db.menuItemDays[line.id],
        dayKey: todayKey,
      })
    ) {
      throw new Error(
        `${itemName} is not scheduled for today's (${getWeekdayLabel(todayKey)}) menu.`,
      );
    }
    const override = db.menuItemOverrides[line.id];
    const unitPrice =
      override?.price_pesewas ??
      (knownItem
        ? knownItem.price_pesewas
        : Math.max(100, Math.round(Number(line.price_pesewas ?? 0))));
    foodTotalPesewas += unitPrice * qty;
    resolvedItems.push({
      id: line.id,
      name: itemName,
      quantity: qty,
      price_pesewas: unitPrice,
    });
  }

  if (input.paymentMode === "cash" && foodTotalPesewas > db.settings.courierCashCapPesewas) {
    throw new Error(
      `Cash food orders cannot exceed GH¢${(db.settings.courierCashCapPesewas / 100).toFixed(2)}.`,
    );
  }

  const vendorMatch = getMergedVendors(db, registeredAccounts).find((v) => v.id === input.vendorId);
  if (vendorMatch && vendorMatch.status !== "active") {
    throw new Error(`${vendorMatch.name} is currently paused for this lunch slot.`);
  }
  const vendorName = vendorMatch?.name ?? input.vendorId;
  const commissionBpsSnapshot = vendorMatch?.commissionBps ?? 800;
  const orderNumber =
    input.orderNumber?.trim() ||
    `CH-${randomInt(1000, 9999)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  const handoverCode =
    input.handoverCode && /^\d{4}$/.test(input.handoverCode)
      ? input.handoverCode
      : String(randomInt(0, 10000)).padStart(4, "0");

  const deliveryWindow: "break" | "outside_break" =
    input.deliveryWindow === "outside_break" ? "outside_break" : "break";
  const requestedDeliveryTime =
    input.requestedDeliveryTime?.trim() ||
    (deliveryWindow === "outside_break"
      ? "Outside 12:00 PM – 1:00 PM break"
      : db.settings.handoverLabel);
  if (
    deliveryWindow === "outside_break" &&
    input.requestedDeliveryTime?.trim() &&
    isTimeInBreakWindow(input.requestedDeliveryTime)
  ) {
    throw new Error(
      "That delivery time is inside the 12:00 PM – 1:00 PM break. Choose the standard break slot instead.",
    );
  }

  const outsideBreakPoolAfterAdd =
    deliveryWindow === "outside_break" ? getTodayOutsideBreakOrders(db).length + 1 : 0;
  const orderDeliveryFeePesewas =
    deliveryWindow === "outside_break"
      ? outsideBreakDeliveryFeePesewas(outsideBreakPoolAfterAdd)
      : db.settings.deliveryFeePesewas;

  const nowIso = new Date().toISOString();
  const order: ConnectedOrder = {
    id: `ord-${randomUUID()}`,
    orderNumber,
    vendorId: input.vendorId,
    vendorName,
    customerAccountId: caller?.account?.id ?? null,
    customerName,
    customerPhone: normalizedContactPhone,
    deliveryType: input.deliveryType,
    handoverPointId: selectedHandover?.id ?? null,
    dropPoint,
    officeAddress: input.deliveryType === "office" ? (input.officeAddress ?? "").trim() : "",
    deliveryContactPhone: normalizedContactPhone,
    deliveryWindow,
    requestedDeliveryTime,
    items: resolvedItems,
    foodTotalPesewas,
    deliveryFeePesewas: orderDeliveryFeePesewas,
    paymentMode: input.paymentMode,
    momoConfirmed: input.paymentMode === "cash",
    vendorCashSettled: input.paymentMode === "momo",
    notes: input.notes.slice(0, 140),
    handoverCode,
    status: input.paymentMode === "momo" ? "awaiting_payment" : "placed",
    assignedCourierId: null,
    assignedCourierName: null,
    assignedCourierPhone: null,
    assignedCourierPhotoUrl: null,
    failedHandoverAttempts: 0,
    customerRating: null,
    ratingComment: "",
    commissionBpsSnapshot,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const previousOutsideBreakFees = new Map(
    db.orders.map((existing) => [existing.id, existing.deliveryFeePesewas]),
  );
  db.orders.unshift(order);
  if (deliveryWindow === "outside_break") {
    recalculateTodayOutsideBreakFees(db);
  }

  await insertLiveOrder(order);
  if (deliveryWindow === "outside_break") {
    await Promise.all(
      db.orders
        .filter(
          (existing) =>
            existing.id !== order.id &&
            previousOutsideBreakFees.has(existing.id) &&
            previousOutsideBreakFees.get(existing.id) !== existing.deliveryFeePesewas,
        )
        .map((existing) => updateLiveOrder(existing, existing.updatedAt ?? existing.createdAt)),
    );
  }
  const vendor = getMergedVendors(db, registeredAccounts).find((v) => v.id === order.vendorId);
  const itemsSummary = order.items.map((item) => `${item.quantity}x ${item.name}`).join(", ");
  const windowPart =
    deliveryWindow === "outside_break" ? ` Requested time: ${requestedDeliveryTime}.` : "";
  const smsMessage = `Chopify: New order ${order.orderNumber} for ${order.vendorName}. ${itemsSummary}. Total GH¢${(order.foodTotalPesewas / 100).toFixed(2)}.${windowPart} Open the Vendor Portal to accept and prepare.`;

  const smsRes = await sendNotifySmsBatch({
    recipients: vendor?.phone ? [vendor.phone] : [],
    message: smsMessage,
    senderId: db.settings.notifySenderId,
  });

  const smsAlert = buildSmsDispatchAlert({
    orderId: order.id,
    orderNumber: order.orderNumber,
    title: `New Order · ${order.orderNumber} (${order.deliveryType === "office" ? "Office Drop" : "Handover Point"}${deliveryWindow === "outside_break" ? " · Outside Break" : ""})`,
    message: smsMessage,
    res: smsRes,
    createdAt: order.createdAt,
  });

  db.smsAlerts.unshift(smsAlert);
  if (db.smsAlerts.length > 150) {
    db.smsAlerts = db.smsAlerts.slice(0, 150);
  }

  appendAudit(
    db,
    customerName,
    order.orderNumber,
    `Order placed (${order.deliveryType === "office" ? "Office delivery" : "Handover point"}${deliveryWindow === "outside_break" ? " · Outside break" : ""})`,
    `${order.dropPoint} · Fee GH¢${(order.deliveryFeePesewas / 100).toFixed(2)} · vendor SMS ${smsRes.channel === "notify" ? "sent" : "not confirmed"} (${smsRes.recipientCount} recipient(s)).`,
  );

  writeOpsDb(db);
  return { order, smsAlert };
}

function getCourierPhotoUrlForId(
  accounts: AccountProfile[],
  courierId: string | null | undefined,
): string | null {
  if (!courierId) return null;
  const acc = accounts.find((a) => a.id === courierId && a.role === "courier");
  return sanitizeCourierPhotoUrl(acc?.courierProfile?.profilePhotoUrl) ?? null;
}

function attachCourierPhotos(
  orders: ConnectedOrder[],
  accounts: AccountProfile[],
  ratings: CourierRatingRecord[] = [],
): ConnectedOrder[] {
  const ratingByOrder = new Map(ratings.map((r) => [r.orderId, r]));
  return orders.map((order) => {
    const resolved =
      getCourierPhotoUrlForId(accounts, order.assignedCourierId) ??
      sanitizeCourierPhotoUrl(order.assignedCourierPhotoUrl) ??
      null;
    const stats = aggregateCourierRating(ratings, order.assignedCourierId);
    const orderCourierRating = ratingByOrder.get(order.id);
    const courierRating = order.courierRating ?? orderCourierRating?.rating ?? null;
    const courierRatingComment = order.courierRatingComment ?? orderCourierRating?.comment ?? "";
    const courierRatedAt = order.courierRatedAt ?? orderCourierRating?.createdAt;
    return {
      ...order,
      assignedCourierPhotoUrl: resolved,
      assignedCourierRating: stats.average,
      assignedCourierRatingCount: stats.count,
      courierRating,
      ...(courierRatingComment ? { courierRatingComment } : {}),
      ...(courierRatedAt ? { courierRatedAt } : {}),
    };
  });
}

export async function getMyConnectedOrders(
  token: string | null | undefined,
): Promise<ConnectedOrder[]> {
  const caller = await getAccountFromToken(token);
  if (!caller) return [];
  const db = readOpsDb();
  await Promise.all([loadLiveOrders(db), loadCourierRatings(db)]);
  const accounts = await listRegisteredAccountsInternal();
  const matching =
    caller.role === "admin"
      ? db.orders
      : db.orders.filter(
          (order) =>
            (caller.account?.id && order.customerAccountId === caller.account.id) ||
            (!order.customerAccountId &&
              caller.account?.phone &&
              order.customerPhone === caller.account.phone),
        );
  return attachCourierPhotos(matching, accounts, db.courierRatings);
}

export async function cancelCustomerConnectedOrder(
  token: string | null | undefined,
  input: { orderId?: string; orderNumber?: string },
): Promise<ConnectedOrder | null> {
  const caller = await getAccountFromToken(token);
  if (!caller) {
    throw new Error("Sign in to cancel your order.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find(
    (o) =>
      (input.orderId && o.id === input.orderId) ||
      (input.orderNumber && o.orderNumber === input.orderNumber),
  );
  if (!order) return null;

  const isOwner =
    caller.role === "admin" ||
    (caller.account?.id && order.customerAccountId === caller.account.id) ||
    (!order.customerAccountId &&
      caller.account?.phone &&
      order.customerPhone === caller.account.phone);
  if (!isOwner) {
    throw new Error("You can only cancel your own orders.");
  }
  if (!["placed", "awaiting_payment", "accepted"].includes(order.status)) {
    throw new Error("Orders already cooking or picked up cannot be cancelled here.");
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.status = "cancelled";
  order.updatedAt = new Date().toISOString();
  if (order.deliveryWindow === "outside_break") {
    recalculateTodayOutsideBreakFees(db);
  }
  appendAudit(
    db,
    caller.account?.fullName || "Customer",
    order.orderNumber,
    "Order cancelled by customer",
    "Cancelled prior to kitchen preparation.",
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return order;
}

export async function rateCustomerConnectedOrder(
  token: string | null | undefined,
  input: { orderId?: string; orderNumber?: string; rating: number; comment?: string },
): Promise<ConnectedOrder | null> {
  const caller = await getAccountFromToken(token);
  if (!caller) {
    throw new Error("Sign in to rate your order.");
  }
  const stars = Math.round(Number(input.rating));
  if (stars < 1 || stars > 5) {
    throw new Error("Select a rating between 1 and 5 stars.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find(
    (o) =>
      (input.orderId && o.id === input.orderId) ||
      (input.orderNumber && o.orderNumber === input.orderNumber),
  );
  if (!order) return null;

  const isOwner =
    caller.role === "admin" ||
    (caller.account?.id && order.customerAccountId === caller.account.id) ||
    (!order.customerAccountId &&
      caller.account?.phone &&
      order.customerPhone === caller.account.phone);
  if (!isOwner) {
    throw new Error("You can only rate your own orders.");
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.customerRating = stars;
  order.ratingComment = (input.comment ?? "").trim().slice(0, 200);
  order.updatedAt = new Date().toISOString();
  appendAudit(
    db,
    caller.account?.fullName || "Customer",
    order.orderNumber,
    `Customer rated ${stars}/5`,
    order.ratingComment || "Star rating submitted.",
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return order;
}

export async function rateOrderCourier(
  token: string | null | undefined,
  input: { orderId?: string; orderNumber?: string; rating: number; comment?: string },
): Promise<{
  order: ConnectedOrder;
  ratingRecord: CourierRatingRecord;
  ratingAverage: number | null;
  ratingCount: number;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller) {
    throw new Error("Sign in to rate your courier.");
  }
  const stars = Math.round(Number(input.rating));
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
    throw new Error("Select a courier rating between 1 and 5 stars.");
  }
  const db = readOpsDb();
  await Promise.all([loadLiveOrders(db), loadCourierRatings(db)]);
  const order = db.orders.find(
    (o) =>
      (input.orderId && o.id === input.orderId) ||
      (input.orderNumber && o.orderNumber === input.orderNumber),
  );
  if (!order) {
    throw new Error("Order not found.");
  }
  const isOwner =
    caller.role === "admin" ||
    (caller.account?.id && order.customerAccountId === caller.account.id) ||
    (!order.customerAccountId &&
      caller.account?.phone &&
      order.customerPhone === caller.account.phone);
  if (!isOwner) {
    throw new Error("You can only rate couriers on your own orders.");
  }
  if (order.status !== "delivered") {
    throw new Error("You can rate your courier after the delivery is completed.");
  }
  if (!order.assignedCourierId || order.assignedCourierId === "admin") {
    throw new Error("No courier was assigned to this delivery.");
  }
  if (
    order.courierRating != null ||
    db.courierRatings.some((existing) => existing.orderId === order.id)
  ) {
    throw new Error("You have already rated the courier for this delivery.");
  }

  const nowIso = new Date().toISOString();
  const comment = (input.comment ?? "").trim().slice(0, 240);
  const ratingRecord: CourierRatingRecord = {
    id: `crat-${randomUUID().slice(0, 10)}`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    courierId: order.assignedCourierId,
    customerAccountId: caller.account?.id ?? order.customerAccountId ?? null,
    customerName: caller.account?.fullName || order.customerName || "Customer",
    rating: stars,
    comment,
    createdAt: nowIso,
  };

  await persistCourierRatingToSupabase(ratingRecord);
  db.courierRatings.unshift(ratingRecord);

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.courierRating = stars;
  order.courierRatingComment = comment;
  order.courierRatedAt = nowIso;
  order.updatedAt = nowIso;
  const stats = aggregateCourierRating(db.courierRatings, order.assignedCourierId);
  order.assignedCourierRating = stats.average;
  order.assignedCourierRatingCount = stats.count;

  appendAudit(
    db,
    caller.account?.fullName || "Customer",
    order.orderNumber,
    `Courier rated ${stars}/5`,
    `${order.assignedCourierName || order.assignedCourierId} · ${comment || "Delivery rating submitted."} (Avg ${stats.average ?? stars}/5 from ${stats.count}).`,
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return {
    order,
    ratingRecord,
    ratingAverage: stats.average,
    ratingCount: stats.count,
  };
}

export async function submitCustomerMomoReference(
  token: string | null | undefined,
  input: { orderId: string; reference: string },
): Promise<{ orderId: string; reference: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "customer" || !caller.account) {
    throw new Error("Sign in as the customer who placed this order.");
  }
  const reference = input.reference.trim().replace(/\s+/g, " ");
  if (reference.length < 4 || reference.length > 80) {
    throw new Error("Enter a valid MoMo transaction reference (4–80 characters).");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  const isOwner =
    order.customerAccountId === caller.account.id ||
    (!order.customerAccountId &&
      Boolean(caller.account.phone && order.customerPhone === caller.account.phone));
  if (!isOwner) throw new Error("You can only submit a reference for your own order.");
  if (order.paymentMode !== "momo") {
    throw new Error("This order is not using direct MoMo payment.");
  }
  if (order.status === "cancelled" || order.status === "delivered") {
    throw new Error("This order can no longer accept a payment reference.");
  }
  if (order.momoConfirmed) {
    throw new Error("The vendor has already confirmed payment for this order.");
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.momoPaymentReference = reference;
  order.updatedAt = new Date().toISOString();
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return { orderId: order.id, reference };
}

function assertCourierApproved(
  db: OpsDatabase,
  accounts: AccountProfile[],
  caller: NonNullable<Awaited<ReturnType<typeof getAccountFromToken>>>,
): "active" | "pending" | "suspended" {
  if (caller.role === "admin") return "active";
  if (caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as an approved Courier to access dispatch runs.");
  }
  const match = getMergedCouriers(db, accounts).find((c) => c.id === caller.account?.id);
  const status = match?.status ?? "pending";
  if (status === "pending") {
    throw new Error(
      "Your courier account is pending in-person Admin verification. Runs and SMS alerts unlock after approval.",
    );
  }
  if (status === "suspended") {
    throw new Error("Your courier account is suspended. Contact the operations coordinator.");
  }
  return status;
}

export async function notifyAdminOfPendingCourier(account: AccountProfile): Promise<{
  emailSent: boolean;
  smsSent: boolean;
}> {
  const db = readOpsDb();
  const currentStatus = db.partnerStatuses[account.id];
  if (!currentStatus) {
    db.partnerStatuses[account.id] = "pending";
  }

  if (currentStatus === "active") {
    writeOpsDb(db);
    return { emailSent: false, smsSent: false };
  }

  const adminEmail =
    db.settings.adminNotificationEmail?.trim() ||
    process.env["ADMIN_EMAIL"]?.trim() ||
    "primehaven26@gmail.com";
  const rawAdminPhone =
    db.settings.adminNotificationPhone?.trim() || process.env["ADMIN_PHONE"]?.trim() || "";
  const adminPhone = rawAdminPhone ? normalizeGhanaPhone(rawAdminPhone) : "";

  const name = account.fullName || "New Courier";
  const phone = account.phone || "No phone provided";
  const cp = account.courierProfile;
  const livenessLabel = "Manual identity check required";
  const vehicle = `${cp?.vehicleType || "motorbike"} (${cp?.plateNumber || "No plate"})`;
  const guarantor = cp?.guarantorName
    ? `${cp.guarantorName} (${cp.guarantorPhone || "No guarantor phone"})`
    : "Not listed";
  const zone = cp?.preferredZone || "Parliament House";

  let emailSent = false;
  if (adminEmail) {
    const emailRes = await sendTransactionalEmail({
      to: adminEmail,
      subject: `Chopify Admin Action: Verify new courier ${name} (${phone})`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5ddd6;border-radius:12px;">
          <h2 style="margin:0 0 12px;color:#9e2a2b;">New Courier Registration Pending Verification</h2>
          <p style="font-size:14px;color:#333;">A rider has registered for Chopify dispatch and requires an in-person or live-video identity check before receiving delivery orders:</p>
          <ul style="font-size:14px;line-height:1.7;color:#222;">
            <li><strong>Name:</strong> ${escapeTicketHtml(name)}</li>
            <li><strong>Phone:</strong> ${escapeTicketHtml(phone)}</li>
            <li><strong>Email:</strong> ${escapeTicketHtml(account.email || "Not set")}</li>
            <li><strong>Ghana Card ID:</strong> Available in the secure courier application record</li>
            <li><strong>Manual identity check:</strong> ${escapeTicketHtml(livenessLabel)}</li>
            <li><strong>Vehicle &amp; Plate:</strong> ${escapeTicketHtml(vehicle)}</li>
            <li><strong>Preferred Zone:</strong> ${escapeTicketHtml(zone)}</li>
            <li><strong>Guarantor:</strong> ${escapeTicketHtml(guarantor)}</li>
          </ul>
          <p style="font-size:13px;color:#555;">Arrange a live identity check, inspect the applicant's physical Ghana Card, record the outcome in <strong>/admin &rarr; Approvals &amp; incidents</strong>, confirm their refundable Courier Credit, and start their ${db.settings.courierProbationDropsLimit}-run probation.</p>
        </div>
      `,
      text: [
        "NEW COURIER REGISTRATION PENDING VERIFICATION",
        `Name: ${name}`,
        `Phone: ${phone}`,
        `Email: ${account.email || "Not set"}`,
        "Ghana Card: Available in the secure courier application record",
        `Manual identity check: ${livenessLabel}`,
        `Vehicle: ${vehicle}`,
        `Preferred Zone: ${zone}`,
        `Guarantor: ${guarantor}`,
        "Arrange an in-person or live-video identity check, record the outcome in /admin -> Approvals, confirm their refundable Courier Credit, and start probation.",
      ].join("\n"),
    });
    emailSent = emailRes.sent;
  }

  let smsSent = false;
  const smsMessage = `Chopify Admin Alert: New courier ${name} (${phone}) awaits in-person verification or a live video identity check. Open /admin to review.`;
  if (adminPhone && adminPhone.length >= 13) {
    const smsRes = await sendNotifySmsBatch({
      recipients: [adminPhone],
      message: smsMessage,
      senderId: db.settings.notifySenderId,
    });
    smsSent = smsRes.channel === "notify" && smsRes.recipientCount > 0;
    db.smsAlerts.unshift(
      buildSmsDispatchAlert({
        orderId: `courier-app-${account.id}`,
        orderNumber: "COURIER-APP",
        title: `Admin Alert · Pending Courier (${name})`,
        message: smsMessage,
        res: smsRes,
      }),
    );
  }

  appendAudit(
    db,
    "System (Courier Onboarding)",
    account.id,
    "Courier account submitted (Pending approval)",
    `${name} (${phone}) · Liveness: ${livenessLabel} · Admin notified (Email: ${emailSent ? "sent" : adminEmail ? "logged" : "none"}, SMS: ${smsSent ? "sent" : adminPhone ? "preview" : "no admin phone set"}).`,
  );
  writeOpsDb(db);
  return { emailSent, smsSent };
}

export async function dispatchReadyForDeliverySmsToCouriers(
  db: OpsDatabase,
  accounts: AccountProfile[],
  order: ConnectedOrder,
): Promise<SmsDispatchAlert> {
  const activeCouriers = getMergedCouriers(db, accounts).filter((courier) =>
    canReceiveCourierOrderAlert(db, courier, order),
  );
  const courierPhones = activeCouriers.map((c) => c.phone);
  const vendor = getMergedVendors(db, accounts).find((v) => v.id === order.vendorId);
  const vendorLocation =
    vendor?.shopAddress && vendor.shopAddress !== "Location pending"
      ? ` (${vendor.shopAddress})`
      : "";
  const dropType = order.deliveryType === "office" ? "Office drop" : "Gate handover";
  const smsMessage = `Chopify READY FOR DELIVERY ${order.orderNumber}: Ready for pickup at ${order.vendorName}${vendorLocation}. ${dropType} · delivery fee GH¢${(order.deliveryFeePesewas / 100).toFixed(2)}. Open Courier Portal to accept and view delivery details.`;

  const smsRes = await sendNotifySmsBatch({
    recipients: courierPhones,
    message: smsMessage,
    senderId: db.settings.notifySenderId,
  });

  const alert = buildSmsDispatchAlert({
    orderId: order.id,
    orderNumber: order.orderNumber,
    title: `Ready for Delivery · ${order.orderNumber}`,
    message: smsMessage,
    res: smsRes,
  });

  db.smsAlerts.unshift(alert);
  if (db.smsAlerts.length > 150) {
    db.smsAlerts = db.smsAlerts.slice(0, 150);
  }

  appendAudit(
    db,
    "Dispatch System",
    order.orderNumber,
    "Ready-for-delivery SMS sent to couriers",
    `Alerted ${smsRes.recipientCount} approved courier(s) via ${smsRes.channel === "notify" ? "mNotify BMS" : "Preview Log"}.`,
  );

  return alert;
}

export async function getCourierPortalData(
  token: string | null | undefined,
): Promise<CourierPortalData> {
  const db = readOpsDb();
  const claims = verifySessionToken(token);
  const accounts = await listRegisteredAccountsInternal();
  await Promise.all([
    loadLiveOrders(db),
    loadCourierRatings(db),
    syncCourierStateFromSupabase(
      db,
      accounts,
      claims?.role === "courier" ? [claims.sub] : undefined,
    ),
  ]);
  const isCourierOrAdmin = claims?.role === "courier" || claims?.role === "admin";
  const vendors = getMergedVendors(db, accounts);
  if (!isCourierOrAdmin) {
    return {
      authenticated: false,
      settings: db.settings,
      handoverPoints: db.handoverPoints.filter((h) => h.active),
      vendors,
      orders: [],
      smsAlerts: [],
    };
  }

  let courierStatus: "active" | "pending" | "suspended" = "active";
  let isOnline = false;
  let ratingAverage: number | null = null;
  let ratingCount = 0;
  let courierSecurity: CourierSecuritySnapshot | undefined;
  let creditBalancePesewas: number | undefined;
  let creditLedger: CourierCreditLedgerEntry[] | undefined;

  if (claims.role === "courier") {
    const courierAcc = accounts.find((a) => a.id === claims.sub);
    const match = getMergedCouriers(db, accounts).find((c) => c.id === claims.sub);
    courierStatus = match?.status ?? "pending";
    const sec = getCourierSecurityRecord(db, claims.sub, match);
    isOnline = Boolean(sec.isOnline);
    const myRating = aggregateCourierRating(db.courierRatings, claims.sub);
    ratingAverage = myRating.average;
    ratingCount = myRating.count;
    const activeClaimedCount = getCourierActiveRunOrders(db, claims.sub).length;
    courierSecurity = {
      livenessStatus: sec.livenessStatus,
      ghanaCardId: courierAcc?.courierProfile?.ghanaCardId ?? match?.ghanaCardId ?? "",
      securityBondPesewas: sec.securityBondPesewas,
      securityBondStatus: sec.securityBondStatus,
      ...(sec.securityBondReference ? { securityBondReference: sec.securityBondReference } : {}),
      probationCompletedDrops: sec.probationCompletedDrops,
      probationLimitDrops: sec.probationLimitDrops,
      probationGraduated: sec.probationGraduated,
      activeClaimedCount,
      effectiveMaxActiveRuns: sec.probationGraduated
        ? db.settings.maxOrdersPerRun
        : db.settings.courierProbationMaxOrdersPerRun,
      effectiveCodCapPesewas: sec.probationGraduated
        ? db.settings.courierCashCapPesewas
        : db.settings.courierProbationCodCapPesewas,
      bondLedger: db.courierBondLedger.filter((entry) => entry.courierId === claims.sub),
    };
    if (hasSupabaseAdminConfig()) {
      const [walletValue, bondValue] = await Promise.all([
        getCourierCreditWallet(claims.sub),
        getCourierBondLedger(claims.sub),
      ]);
      if (
        !isRecord(walletValue) ||
        !Array.isArray(walletValue["entries"]) ||
        !Array.isArray(bondValue)
      ) {
        throw new Error("Supabase returned an invalid Courier Credit or bond ledger.");
      }
      creditBalancePesewas = numberField(walletValue["balancePesewas"], "Courier Credit balance");
      creditLedger = walletValue["entries"].map((entry) => normalizeCourierCreditEntry(entry));
      if (
        hasValidCourierBond(db, courierSecurity) &&
        creditBalancePesewas === 0 &&
        creditLedger.length === 0
      ) {
        const seeded = await syncSupabaseCourierBondToWallet(
          claims.sub,
          courierSecurity.securityBondPesewas || db.settings.courierRequiredBondPesewas,
        );
        if (seeded) {
          const refreshedWallet = await getCourierCreditWallet(claims.sub);
          if (isRecord(refreshedWallet) && Array.isArray(refreshedWallet["entries"])) {
            creditBalancePesewas = numberField(
              refreshedWallet["balancePesewas"],
              "Courier Credit balance",
            );
            creditLedger = refreshedWallet["entries"].map((entry) =>
              normalizeCourierCreditEntry(entry),
            );
          }
        }
      }
      courierSecurity = {
        ...courierSecurity,
        bondLedger: bondValue.map((entry) => normalizeCourierBondEntry(entry, claims.sub)),
      };
    } else {
      if (
        hasValidCourierBond(db, courierSecurity) &&
        !db.courierCreditLedgers[claims.sub]?.length
      ) {
        ensureLocalCourierCreditSeeded(
          db,
          claims.sub,
          courierSecurity.securityBondPesewas || db.settings.courierRequiredBondPesewas,
        );
        writeOpsDb(db);
      }
      const localEntries = db.courierCreditLedgers[claims.sub] ?? [];
      creditLedger = localEntries;
      creditBalancePesewas = Math.max(
        0,
        localEntries.reduce((sum, entry) => sum + entry.amountPesewas, 0),
      );
    }
  }

  const paymentData = {
    ...(creditBalancePesewas !== undefined ? { creditBalancePesewas } : {}),
    ...(creditLedger ? { creditLedger } : {}),
  };
  const bondSatisfied =
    claims.role === "admin" || (courierSecurity ? hasValidCourierBond(db, courierSecurity) : false);

  if (courierStatus !== "active" || !bondSatisfied) {
    return {
      authenticated: true,
      courierStatus,
      isOnline,
      ratingAverage,
      ratingCount,
      ...(courierSecurity ? { courierSecurity } : {}),
      ...paymentData,
      settings: db.settings,
      handoverPoints: db.handoverPoints.filter((h) => h.active),
      vendors,
      orders: [],
      smsAlerts: [],
    };
  }

  const courierOrders =
    claims.role === "admin"
      ? db.orders
      : db.orders
          .filter(
            (order) =>
              order.assignedCourierId === claims.sub ||
              (order.status === "ready" &&
                !order.assignedCourierId &&
                (courierSecurity?.probationGraduated || order.deliveryType !== "office")),
          )
          .map((order) =>
            order.assignedCourierId === claims.sub
              ? order
              : {
                  ...order,
                  customerAccountId: null,
                  customerName: "Customer",
                  customerPhone: "",
                  deliveryContactPhone: "",
                  dropPoint: order.deliveryType === "office" ? "Office drop" : "Gate handover",
                  officeAddress: "",
                  handoverCode: "",
                  notes: "",
                },
          );
  const courierOrderIds = new Set(courierOrders.map((order) => order.id));
  const courierSmsAlerts =
    claims.role === "admin"
      ? db.smsAlerts
      : db.smsAlerts.filter((alert) => courierOrderIds.has(alert.orderId));

  return {
    authenticated: true,
    courierStatus,
    isOnline,
    ratingAverage,
    ratingCount,
    ...(courierSecurity ? { courierSecurity } : {}),
    ...paymentData,
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((h) => h.active),
    vendors,
    orders: attachCourierPhotos(courierOrders, accounts, db.courierRatings),
    smsAlerts: courierSmsAlerts,
  };
}

export async function setCourierOnlineStatus(
  token: string | null | undefined,
  input: { isOnline: boolean },
): Promise<{ isOnline: boolean; lastOnlineAt?: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to change your online availability.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(db, accounts, [caller.account.id]);
  const nextOnline = Boolean(input.isOnline);
  const sec = getCourierSecurityRecord(db, caller.account.id);
  if (nextOnline) {
    assertCourierApproved(db, accounts, caller);
    if (!hasValidCourierBond(db, sec)) {
      throw new Error(
        `Top up your refundable Security Bond (min GH¢${((db.settings.serviceChargePesewas || COURIER_DELIVERY_SERVICE_CHARGE_PESEWAS) / 100).toFixed(2)}) before going online.`,
      );
    }
  }
  const nowIso = new Date().toISOString();
  const lastOnlineAt = nextOnline ? nowIso : sec.lastOnlineAt;
  db.courierSecurity[caller.account.id] = {
    ...sec,
    isOnline: nextOnline,
    ...(lastOnlineAt ? { lastOnlineAt } : {}),
  };
  await persistCourierState(db, caller.account.id, caller.account);
  appendAudit(
    db,
    caller.account.fullName || "Courier",
    caller.account.id,
    nextOnline ? "Courier went online" : "Courier went offline",
    nextOnline
      ? "Marked online to receive ready-for-delivery SMS alerts."
      : "Marked offline; SMS delivery alerts paused until online again.",
  );
  writeOpsDb(db);
  return { isOnline: nextOnline, ...(lastOnlineAt ? { lastOnlineAt } : {}) };
}

export async function claimCourierOrder(
  token: string | null | undefined,
  orderId: string,
): Promise<ConnectedOrder> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to accept delivery runs.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await loadLiveOrders(db);
  await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
  assertCourierApproved(db, accounts, caller);

  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Order not found.");
  if (order.status !== "ready") {
    throw new Error("Orders can be claimed after the kitchen marks them ready for pickup.");
  }
  if (order.assignedCourierId) {
    throw new Error(`Already claimed by ${order.assignedCourierName || "another courier"}.`);
  }

  if (caller.role === "courier" && caller.account) {
    const sec = getCourierSecurityRecord(db, caller.account.id);
    if (!hasValidCourierBond(db, sec)) {
      throw new Error(
        `Security Bond required: Post and get Admin confirmation for your GH¢${(db.settings.courierRequiredBondPesewas / 100).toFixed(2)} refundable bond before accepting delivery runs.`,
      );
    }
    if (!sec.probationGraduated && order.deliveryType === "office") {
      throw new Error(
        `Probation couriers must complete ${sec.probationLimitDrops} verified gate handovers before claiming office deliveries.`,
      );
    }

    const activeRuns = getCourierActiveRunOrders(db, caller.account.id);
    const alreadyMine = activeRuns.some((o) => o.id === order.id);
    const maxRuns = sec.probationGraduated
      ? db.settings.maxOrdersPerRun
      : db.settings.courierProbationMaxOrdersPerRun;
    if (!alreadyMine && activeRuns.length >= maxRuns) {
      throw new Error(
        sec.probationGraduated
          ? `Active run limit reached (${maxRuns} orders). Deliver an order before accepting another.`
          : `Probation cap: You can carry at most ${maxRuns} active run(s) per batch until completing ${sec.probationLimitDrops} verified drops (${sec.probationCompletedDrops}/${sec.probationLimitDrops} done).`,
      );
    }

    if (order.paymentMode === "cash") {
      const effectiveCodCap = sec.probationGraduated
        ? db.settings.courierCashCapPesewas
        : db.settings.courierProbationCodCapPesewas;
      const currentCashHeld = activeRuns
        .filter((o) => o.paymentMode === "cash" && o.id !== order.id)
        .reduce((sum, o) => sum + o.foodTotalPesewas, 0);
      if (currentCashHeld + order.foodTotalPesewas > effectiveCodCap) {
        throw new Error(
          sec.probationGraduated
            ? `Cash carrying cap exceeded (GH¢${(effectiveCodCap / 100).toFixed(2)}). Settle cash before taking more COD orders.`
            : `Probation COD cap: Carrying this order exceeds your GH¢${(effectiveCodCap / 100).toFixed(2)} probation cash limit.`,
        );
      }
    }
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.assignedCourierId = caller.account?.id ?? "admin";
  order.assignedCourierName = caller.account?.fullName || "Verified Courier";
  order.assignedCourierPhone = caller.account?.phone || "";
  order.assignedCourierPhotoUrl =
    sanitizeCourierPhotoUrl(caller.account?.courierProfile?.profilePhotoUrl) ?? null;
  order.updatedAt = new Date().toISOString();

  appendAudit(
    db,
    order.assignedCourierName,
    order.orderNumber,
    "Courier accepted delivery run",
    `Assigned to ${order.assignedCourierName} for ${order.dropPoint}.`,
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return order;
}

export async function advanceCourierOrderStatus(
  token: string | null | undefined,
  input: { orderId: string; status: "picked_up" | "at_gate" },
): Promise<{ order: ConnectedOrder; customerSmsSent: boolean }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to update delivery stage.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await loadLiveOrders(db);
  await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
  assertCourierApproved(db, accounts, caller);

  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (
    caller.role === "courier" &&
    order.assignedCourierId &&
    order.assignedCourierId !== caller.account?.id
  ) {
    throw new Error("This delivery run is assigned to another courier.");
  }
  if (["cancelled", "delivered", "locked"].includes(order.status)) {
    throw new Error("This order is already completed or closed.");
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.status = input.status;
  order.updatedAt = new Date().toISOString();
  if (!order.assignedCourierId) {
    order.assignedCourierId = caller.account?.id ?? "admin";
    order.assignedCourierName = caller.account?.fullName || "Verified Courier";
    order.assignedCourierPhone = caller.account?.phone || "";
  }
  order.assignedCourierPhotoUrl =
    getCourierPhotoUrlForId(accounts, order.assignedCourierId) ??
    sanitizeCourierPhotoUrl(caller.account?.courierProfile?.profilePhotoUrl) ??
    order.assignedCourierPhotoUrl ??
    null;
  await updateLiveOrder(order, previousUpdatedAt);

  let customerSmsSent = false;
  if (input.status === "at_gate") {
    const targetPhone = order.deliveryContactPhone || order.customerPhone;
    const msg = `Chopify: Courier ${order.assignedCourierName || "has"} arrived at ${order.dropPoint} with order ${order.orderNumber}. Handover code: ${order.handoverCode}.`;
    const res = await sendNotifySmsBatch({
      recipients: targetPhone ? [targetPhone] : [],
      message: msg,
      senderId: db.settings.notifySenderId,
    });
    customerSmsSent = res.recipientCount > 0;
    db.smsAlerts.unshift(
      buildSmsDispatchAlert({
        orderId: order.id,
        orderNumber: order.orderNumber,
        title: `Customer Arrival Alert · ${order.orderNumber}`,
        message: msg,
        res,
      }),
    );
  }

  appendAudit(
    db,
    order.assignedCourierName || "Courier",
    order.orderNumber,
    input.status === "picked_up" ? "Order picked up from kitchen" : "Courier arrived at drop point",
    input.status === "at_gate"
      ? `Customer notified at ${order.dropPoint}.`
      : `Picked up from ${order.vendorName}.`,
  );
  writeOpsDb(db);
  return { order, customerSmsSent };
}

async function completeDeliveredOrderForCourier(
  db: OpsDatabase,
  accounts: AccountProfile[],
  order: ConnectedOrder,
  caller: NonNullable<Awaited<ReturnType<typeof getAccountFromToken>>>,
  auditTitle: string,
  auditDetail: string,
): Promise<boolean> {
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const wasDelivered = order.status === "delivered";
  const completedAt = new Date().toISOString();
  const updatedOrder: ConnectedOrder = {
    ...order,
    status: "delivered",
    deliveredAt: order.deliveredAt ?? (wasDelivered ? previousUpdatedAt : completedAt),
    updatedAt: completedAt,
    ...(!order.assignedCourierId
      ? {
          assignedCourierId: caller.account?.id ?? "admin",
          assignedCourierName: caller.account?.fullName || "Verified Courier",
          assignedCourierPhone: caller.account?.phone || "",
        }
      : {}),
  };
  const courierId = updatedOrder.assignedCourierId || caller.account?.id;
  const isRegisteredCourier = accounts.some(
    (account) => account.id === courierId && account.role === "courier",
  );
  updatedOrder.assignedCourierPhotoUrl =
    getCourierPhotoUrlForId(accounts, updatedOrder.assignedCourierId) ??
    sanitizeCourierPhotoUrl(caller.account?.courierProfile?.profilePhotoUrl) ??
    updatedOrder.assignedCourierPhotoUrl ??
    null;
  const chargePesewas = Math.max(
    0,
    db.settings.serviceChargePesewas || COURIER_DELIVERY_SERVICE_CHARGE_PESEWAS,
  );
  let supabaseHandledOrderUpdate = false;
  let serviceChargeRecorded = false;
  if (!wasDelivered && courierId && courierId !== "admin" && isRegisteredCourier) {
    const sec = getCourierSecurityRecord(db, courierId);
    if (hasSupabaseAdminConfig()) {
      const rpcRes = await settleCourierDeliveryCharge({
        orderId: updatedOrder.id,
        expectedUpdatedAt: previousUpdatedAt,
        orderData: serializeOrder(updatedOrder),
        courierAccountId: courierId,
        chargePesewas,
      });
      supabaseHandledOrderUpdate = true;
      serviceChargeRecorded = !(isRecord(rpcRes) && rpcRes["alreadyDelivered"] === true);
      if (isRecord(rpcRes)) {
        const nextBond =
          typeof rpcRes["bondBalancePesewas"] === "number"
            ? rpcRes["bondBalancePesewas"]
            : sec.securityBondPesewas;
        const nextStatusRaw = rpcRes["bondStatus"];
        const nextStatus = courierBondStatuses.has(nextStatusRaw as CourierSecurityBondStatus)
          ? (nextStatusRaw as CourierSecurityBondStatus)
          : nextBond < chargePesewas
            ? "unpaid"
            : sec.securityBondStatus;
        db.courierSecurity[courierId] = {
          ...sec,
          securityBondPesewas: nextBond,
          securityBondStatus: nextStatus,
        };
      }
    } else if (chargePesewas > 0) {
      const bondRef = `delivery:${updatedOrder.orderNumber}`;
      const alreadyDeducted = db.courierBondLedger.some(
        (entry) =>
          entry.courierId === courierId &&
          entry.kind === "service_charge_deducted" &&
          (entry.reference === bondRef || entry.reference === `delivery:${updatedOrder.id}`),
      );
      if (!alreadyDeducted) {
        const { deductedPesewas, nextBalancePesewas, depletedBelowCharge } =
          deductBondServiceCharge(sec.securityBondPesewas, chargePesewas);
        db.courierSecurity[courierId] = {
          ...sec,
          securityBondPesewas: nextBalancePesewas,
          securityBondStatus: depletedBelowCharge ? "unpaid" : sec.securityBondStatus,
        };
        if (deductedPesewas > 0) {
          db.courierBondLedger.unshift({
            id: `bond-${randomUUID().slice(0, 8)}`,
            courierId,
            kind: "service_charge_deducted",
            amountPesewas: -deductedPesewas,
            balanceAfterPesewas: nextBalancePesewas,
            reference: bondRef,
            note: `GH¢${(deductedPesewas / 100).toFixed(2)} service charge deducted from Security Bond for ${updatedOrder.orderNumber}.`,
            createdAt: completedAt,
          });
          serviceChargeRecorded = true;
        }
      }
    }
  }
  Object.assign(order, updatedOrder);

  if (!wasDelivered && courierId && courierId !== "admin") {
    const courierAcc = accounts.find((a) => a.id === courierId);
    const sec = getCourierSecurityRecord(db, courierId);
    const nextDrops = sec.probationCompletedDrops;
    const graduatedNow = !sec.probationGraduated && nextDrops >= sec.probationLimitDrops;
    db.courierSecurity[courierId] = {
      ...sec,
      probationCompletedDrops: nextDrops,
      probationGraduated: sec.probationGraduated || graduatedNow,
    };
    if (courierAcc) {
      await persistCourierState(db, courierId, courierAcc);
    }
    if (graduatedNow) {
      appendAudit(
        db,
        "System (Probation)",
        order.orderNumber,
        "Courier graduated from probation",
        `${courierAcc?.fullName || order.assignedCourierName || courierId} completed ${sec.probationLimitDrops} verified handovers. Full run & COD caps unlocked.`,
      );
      if (courierAcc?.phone) {
        await sendNotifySmsBatch({
          recipients: [courierAcc.phone],
          message: `Chopify: Congrats ${courierAcc.fullName}! You completed ${sec.probationLimitDrops} verified drops and graduated from probation. Full batch & COD limits are now unlocked.`,
          senderId: db.settings.notifySenderId,
        });
      }
    }
  }

  appendAudit(
    db,
    caller.account?.fullName || "Courier",
    order.orderNumber,
    auditTitle,
    auditDetail,
  );
  if (!supabaseHandledOrderUpdate) {
    await updateLiveOrder(order, previousUpdatedAt);
  }
  writeOpsDb(db);
  return serviceChargeRecorded;
}

export async function markCourierOrderDelivered(
  token: string | null | undefined,
  input: { orderId: string },
): Promise<{ order: ConnectedOrder; serviceChargeRecorded: boolean }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to mark orders delivered.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await loadLiveOrders(db);
  await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
  assertCourierApproved(db, accounts, caller);

  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (
    caller.role === "courier" &&
    order.assignedCourierId &&
    order.assignedCourierId !== caller.account?.id
  ) {
    throw new Error("This delivery run is assigned to another courier.");
  }
  if (order.status === "cancelled" || order.status === "locked") {
    throw new Error("Cancelled or locked orders cannot be marked delivered.");
  }
  if (
    caller.role === "courier" &&
    order.status !== "picked_up" &&
    order.status !== "at_gate" &&
    order.status !== "delivered"
  ) {
    throw new Error("Tap Package picked up first before marking this order delivered.");
  }

  const serviceChargeRecorded = await completeDeliveredOrderForCourier(
    db,
    accounts,
    order,
    caller,
    "Order marked delivered by courier",
    `Delivered at ${order.dropPoint}.`,
  );
  return { order, serviceChargeRecorded };
}

export async function verifyCourierHandover(
  token: string | null | undefined,
  input: { orderId: string; code: string },
): Promise<{
  ok: boolean;
  locked: boolean;
  attemptsLeft: number;
  order: ConnectedOrder;
  serviceChargeRecorded?: boolean;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to verify handovers.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await loadLiveOrders(db);
  await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
  assertCourierApproved(db, accounts, caller);

  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (
    caller.role === "courier" &&
    order.assignedCourierId &&
    order.assignedCourierId !== caller.account?.id
  ) {
    throw new Error("This delivery run is assigned to another courier.");
  }
  if (order.status === "locked") {
    return { ok: false, locked: true, attemptsLeft: 0, order };
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode === order.handoverCode) {
    const serviceChargeRecorded = await completeDeliveredOrderForCourier(
      db,
      accounts,
      order,
      caller,
      "Handover verified & delivered",
      `4-digit code verified at ${order.dropPoint}.`,
    );
    return { ok: true, locked: false, attemptsLeft: 3, order, serviceChargeRecorded };
  }

  order.failedHandoverAttempts += 1;
  order.updatedAt = new Date().toISOString();
  const locked = order.failedHandoverAttempts >= 3;
  if (locked) {
    order.status = "locked";
    appendAudit(
      db,
      caller.account?.fullName || "Courier",
      order.orderNumber,
      "Handover locked after 3 failed codes",
      "Coordinator alerted for manual customer verification.",
    );
  }
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return {
    ok: false,
    locked,
    attemptsLeft: Math.max(0, 3 - order.failedHandoverAttempts),
    order,
  };
}

function findCustomerAccountForOrder(
  order: ConnectedOrder,
  accounts: AccountProfile[],
): AccountProfile | undefined {
  return accounts.find(
    (a) =>
      Boolean(a.email) &&
      (order.customerAccountId
        ? a.id === order.customerAccountId
        : Boolean(order.customerPhone && a.phone === order.customerPhone)),
  );
}

function getVendorStatementWindow(now: Date): {
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueAt: string;
  graceUntil: string;
  status: VendorCommissionStatement["status"];
} {
  const day = now.getUTCDay();
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysSinceMonday = (day + 6) % 7;
  const usePreviousWeek = day === 0 || day === 6 || (day === 1 && minutes < 10 * 60 + 30);
  const monday = startOfToday - (daysSinceMonday + (usePreviousWeek ? 7 : 0)) * 86_400_000;
  const fridayClose = monday + 4 * 86_400_000 + 17 * 60 * 60 * 1000;
  const statementIssue = fridayClose + 30 * 60 * 1000;
  const mondayDue = monday + 7 * 86_400_000 + 10 * 60 * 60 * 1000;
  const graceEnd = mondayDue + 30 * 60 * 1000;
  const toDate = (time: number) => new Date(time).toISOString();
  return {
    periodStart: new Date(monday).toISOString().slice(0, 10),
    periodEnd: new Date(monday + 4 * 86_400_000).toISOString().slice(0, 10),
    issuedAt: toDate(statementIssue),
    dueAt: toDate(mondayDue),
    graceUntil: toDate(graceEnd),
    status:
      now.getTime() >= graceEnd
        ? "overdue"
        : now.getTime() >= mondayDue
          ? "grace"
          : now.getTime() >= statementIssue
            ? "issued"
            : "accruing",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function numberField(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`KoraPay returned an invalid ${label}.`);
  }
  return parsed;
}

function signedIntegerField(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`KoraPay returned an invalid ${label}.`);
  }
  return parsed;
}

function normalizeCourierCreditEntry(value: unknown): CourierCreditLedgerEntry {
  if (!isRecord(value)) throw new Error("Courier Credit ledger entry is invalid.");
  const entryType = value["entry_type"];
  if (
    entryType !== "topup" &&
    entryType !== "run_reserve" &&
    entryType !== "delivery_settle" &&
    entryType !== "reserve_release" &&
    entryType !== "refund_debit" &&
    entryType !== "admin_adjustment"
  ) {
    throw new Error("Courier Credit ledger contains an unsupported entry type.");
  }
  return {
    id: String(value["id"] ?? ""),
    entryType,
    amountPesewas: signedIntegerField(value["amount_pesewas"], "ledger amount"),
    balanceAfterPesewas: numberField(value["balance_after_pesewas"], "ledger balance"),
    referenceId: String(value["reference_id"] ?? ""),
    reason: String(value["reason"] ?? ""),
    createdAt: String(value["created_at"] ?? ""),
  };
}

function normalizeCourierBondEntry(value: unknown, accountId: string): CourierBondEntry {
  if (!isRecord(value)) throw new Error("Courier bond ledger entry is invalid.");
  const kind = value["kind"];
  if (
    kind !== "deposit_submitted" &&
    kind !== "bond_confirmed" &&
    kind !== "bond_slashed" &&
    kind !== "bond_refunded" &&
    kind !== "service_charge_deducted"
  ) {
    throw new Error("Courier bond ledger contains an unsupported entry type.");
  }
  return {
    id: String(value["id"] ?? ""),
    courierId: accountId,
    kind,
    amountPesewas: signedIntegerField(value["amount_pesewas"], "bond amount"),
    balanceAfterPesewas: numberField(value["balance_after_pesewas"], "bond balance"),
    reference: String(value["reference"] ?? ""),
    note: String(value["note"] ?? ""),
    createdAt: String(value["created_at"] ?? ""),
  };
}

function normalizeVendorCommissionStatement(value: unknown): VendorCommissionStatement {
  if (!isRecord(value)) {
    throw new Error("The vendor commission statement is not available.");
  }
  const status = value["status"];
  if (
    status !== "accruing" &&
    status !== "issued" &&
    status !== "grace" &&
    status !== "overdue" &&
    status !== "paid"
  ) {
    throw new Error("KoraPay returned an invalid vendor commission status.");
  }
  return {
    periodStart: String(value["period_start"] ?? ""),
    periodEnd: String(value["period_end"] ?? ""),
    orderCount: numberField(value["order_count"], "statement order count"),
    foodSubtotalPesewas: numberField(value["food_subtotal_pesewas"], "statement subtotal"),
    commissionBps: numberField(value["commission_bps"], "commission rate"),
    amountDuePesewas: numberField(value["amount_due_pesewas"], "statement amount"),
    status,
    issuedAt: String(value["issued_at"] ?? ""),
    dueAt: String(value["due_at"] ?? ""),
    graceUntil: String(value["grace_until"] ?? ""),
  };
}

function buildVendorCommissionStatement(
  orders: ConnectedOrder[],
  vendorId: string,
  now: Date,
): VendorCommissionStatement {
  const window = getVendorStatementWindow(now);
  const periodStartMs = Date.parse(`${window.periodStart}T00:00:00.000Z`);
  const periodEndMs = Date.parse(window.issuedAt);
  const deliveredOrders = orders.filter((order) => {
    if (order.vendorId !== vendorId || order.status !== "delivered") return false;
    const deliveredAt = Date.parse(order.deliveredAt || order.updatedAt || order.createdAt);
    return deliveredAt >= periodStartMs && deliveredAt <= periodEndMs;
  });
  const foodSubtotalPesewas = deliveredOrders.reduce(
    (total, order) => total + Math.max(0, Math.round(order.foodTotalPesewas)),
    0,
  );
  const amountDuePesewas = deliveredOrders.reduce(
    (total, order) => total + Math.round((Math.max(0, order.foodTotalPesewas) * 800) / 10_000),
    0,
  );
  return {
    periodStart: window.periodStart,
    periodEnd: window.periodEnd,
    orderCount: deliveredOrders.length,
    foodSubtotalPesewas,
    commissionBps: 800,
    amountDuePesewas,
    status: amountDuePesewas === 0 && window.status === "overdue" ? "issued" : window.status,
    issuedAt: window.issuedAt,
    dueAt: window.dueAt,
    graceUntil: window.graceUntil,
  };
}

async function getCurrentVendorCommissionStatement(
  orders: ConnectedOrder[],
  vendorId: string,
): Promise<VendorCommissionStatement> {
  const statement = buildVendorCommissionStatement(orders, vendorId, new Date());
  if (!hasSupabaseAdminConfig()) return statement;
  const persisted = await upsertVendorCommissionStatement({ vendorId, ...statement });
  const openStatement = await getVendorOpenCommissionStatement(vendorId);
  return openStatement
    ? normalizeVendorCommissionStatement(openStatement)
    : normalizeVendorCommissionStatement(persisted);
}

export async function getVendorPortalData(
  token: string | null | undefined,
): Promise<VendorPortalData> {
  const db = readOpsDb();
  const claims = verifySessionToken(token);
  const accounts = await listRegisteredAccountsInternal();
  await Promise.all([loadLiveOrders(db), loadCourierRatings(db)]);
  const isVendorOrAdmin = claims?.role === "vendor" || claims?.role === "admin";
  const orders = isVendorOrAdmin
    ? attachCourierPhotos(
        db.orders.filter((o) => claims?.role === "admin" || o.vendorId === claims.sub),
        accounts,
        db.courierRatings,
      ).map((o) => ({
        ...o,
        customerEmailRegistered: Boolean(findCustomerAccountForOrder(o, accounts)?.email),
      }))
    : [];
  const commissionStatement =
    claims?.role === "vendor"
      ? await getCurrentVendorCommissionStatement(db.orders, claims.sub)
      : undefined;
  return {
    authenticated: isVendorOrAdmin,
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((h) => h.active),
    vendors: getMergedVendors(db, accounts),
    vendorSettlements: db.vendorSettlements,
    ...(commissionStatement ? { commissionStatement } : {}),
    orders,
  };
}

export async function beginVendorCommissionPayment(
  token: string | null | undefined,
): Promise<{ reference: string; checkoutUrl: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "vendor" || !caller.account) {
    throw new Error("Sign in as a Vendor to pay the weekly commission.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const statement = await getCurrentVendorCommissionStatement(db.orders, caller.account.id);
  if (
    statement.amountDuePesewas <= 0 ||
    !["issued", "grace", "overdue"].includes(statement.status)
  ) {
    throw new Error("This weekly commission statement is not currently payable.");
  }

  if (hasSupabaseAdminConfig()) {
    const rawStatement = await getVendorCommissionStatement(
      caller.account.id,
      statement.periodStart,
    );
    if (isRecord(rawStatement) && typeof rawStatement["payment_reference"] === "string") {
      const pending = await getKorapayPaymentStatus(
        caller.account.id,
        rawStatement["payment_reference"],
      );
      if (isRecord(pending) && pending["status"] === "pending") {
        if (typeof pending["checkout_url"] !== "string" || !pending["checkout_url"]) {
          throw new Error("A KoraPay checkout is already being prepared. Try again shortly.");
        }
        return {
          reference: rawStatement["payment_reference"],
          checkoutUrl: pending["checkout_url"],
        };
      }
    }
  }

  return createKorapayCheckout({
    accountId: caller.account.id,
    amountPesewas: statement.amountDuePesewas,
    customerEmail: caller.account.email ?? "",
    customerName: caller.account.fullName || "ChopGate Vendor",
    purpose: "vendor_commission",
    returnPath: "/vendor",
    vendorId: caller.account.id,
    periodStart: statement.periodStart,
  });
}

export async function updateVendorConnectedOrder(
  token: string | null | undefined,
  input: {
    orderId: string;
    status?: ConnectedOrderStatus;
    momoConfirmed?: boolean;
    vendorCashSettled?: boolean;
  },
): Promise<ConnectedOrder> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to update kitchen orders.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (caller.role === "vendor" && order.vendorId !== caller.account?.id) {
    throw new Error("You can only update orders for your own kitchen.");
  }

  const previousStatus = order.status;
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  if (input.status === "delivered" && previousStatus !== "delivered") {
    throw new Error("Only courier handover verification can complete a delivery.");
  }

  if (typeof input.momoConfirmed === "boolean") {
    order.momoConfirmed = input.momoConfirmed;
    if (input.momoConfirmed && order.status === "awaiting_payment") {
      order.status = "placed";
    }
  }
  if (typeof input.vendorCashSettled === "boolean") {
    order.vendorCashSettled = input.vendorCashSettled;
  }
  if (input.status) {
    order.status = input.status;
  }
  order.updatedAt = new Date().toISOString();

  appendAudit(
    db,
    caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Vendor",
    order.orderNumber,
    `Vendor updated order (${order.status})`,
    input.vendorCashSettled
      ? "Vendor confirmed courier food-cash settlement."
      : input.momoConfirmed
        ? "MoMo transfer confirmed by kitchen."
        : `Kitchen status -> ${order.status}.`,
  );

  await updateLiveOrder(order, previousUpdatedAt);

  if (previousStatus !== "ready" && order.status === "ready") {
    const accounts = await listRegisteredAccountsInternal();
    await syncCourierStateFromSupabase(db, accounts);
    await dispatchReadyForDeliverySmsToCouriers(db, accounts, order);
  }

  writeOpsDb(db);
  return order;
}

export async function toggleVendorOwnOpenStatus(
  token: string | null | undefined,
  input: { vendorId: string; active: boolean },
): Promise<{ status: "active" | "paused" }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to change kitchen availability.");
  }
  const db = readOpsDb();
  const nextStatus = input.active ? "active" : "paused";
  db.partnerStatuses[input.vendorId] = nextStatus;
  appendAudit(
    db,
    caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Vendor",
    input.vendorId,
    `Kitchen ${nextStatus === "active" ? "opened" : "paused"} for today`,
    "Updated via Vendor Kitchen Portal.",
  );
  writeOpsDb(db);
  return { status: nextStatus };
}

export async function getAdminDashboardData(
  token: string | null | undefined,
): Promise<AdminDashboardData> {
  requireAdmin(token);
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const [supportTickets, accountDeletionRequests] = await Promise.all([
    listSupportTicketsForAdmin(token),
    listAccountDeletionRequests(db),
    loadLiveOrders(db),
    loadCourierRatings(db),
    syncCourierStateFromSupabase(db, accounts),
  ]).then(([tickets, deletions]) => [tickets, deletions] as const);
  const notifyStatus = getNotifyConfigStatus();
  return {
    settings: db.settings,
    handoverPoints: db.handoverPoints,
    orders: attachCourierPhotos(db.orders, accounts, db.courierRatings),
    smsAlerts: db.smsAlerts,
    auditLog: db.auditLog,
    incidents: db.incidents,
    supportTickets,
    accountDeletionRequests,
    vendors: getMergedVendors(db, accounts),
    couriers: getMergedCouriers(db, accounts),
    courierBondLedger: db.courierBondLedger,
    customers: getRegisteredCustomers(db, accounts),
    vendorSettlements: db.vendorSettlements,
    financialAdjustments: db.financialAdjustments,
    finances: computeAdminFinances(db),
    notifyConfigured: notifyStatus.configured,
    notifyEndpoint: notifyStatus.endpoint,
  };
}

export function upsertHandoverPoint(
  token: string | null | undefined,
  input: {
    id?: string;
    name: string;
    area: string;
    instructions: string;
    active: boolean;
  },
): HandoverPoint[] {
  requireAdmin(token);
  const name = input.name.trim();
  const area = input.area.trim();
  const instructions = input.instructions.trim();
  if (name.length < 3) throw new Error("Enter a handover point name.");

  const db = readOpsDb();
  if (input.id) {
    const existing = db.handoverPoints.find((h) => h.id === input.id);
    if (!existing) throw new Error("Handover point not found.");
    existing.name = name;
    existing.area = area || existing.area;
    existing.instructions = instructions;
    existing.active = input.active;
    appendAudit(
      db,
      "Admin",
      existing.id,
      "Updated handover point",
      `${existing.name} (${existing.active ? "Active" : "Paused"})`,
    );
  } else {
    const created: HandoverPoint = {
      id: `hp-${randomUUID().slice(0, 6)}`,
      name,
      area: area || "Accra Central",
      instructions: instructions || "Meet your courier at this handover point at 12:30 PM.",
      active: input.active,
      createdAt: new Date().toISOString(),
    };
    db.handoverPoints.push(created);
    appendAudit(db, "Admin", created.id, "Added handover point", created.name);
  }
  writeOpsDb(db);
  return db.handoverPoints;
}

export function deleteHandoverPoint(token: string | null | undefined, id: string): HandoverPoint[] {
  requireAdmin(token);
  const db = readOpsDb();
  const target = db.handoverPoints.find((h) => h.id === id);
  if (!target) throw new Error("Handover point not found.");
  if (db.handoverPoints.length <= 1) {
    throw new Error("Keep at least one handover point on the platform.");
  }
  db.handoverPoints = db.handoverPoints.filter((h) => h.id !== id);
  appendAudit(db, "Admin", id, "Removed handover point", target.name);
  writeOpsDb(db);
  return db.handoverPoints;
}

export function updateAdminSettings(
  token: string | null | undefined,
  patch: Partial<OpsSettings>,
): OpsSettings {
  requireAdmin(token);
  const db = readOpsDb();
  const nextAdminPhone =
    patch.adminNotificationPhone !== undefined
      ? patch.adminNotificationPhone.trim()
        ? normalizeGhanaPhone(patch.adminNotificationPhone.trim())
        : ""
      : db.settings.adminNotificationPhone;
  db.settings = {
    ...db.settings,
    ...patch,
    deliveryFeePesewas: Math.max(
      0,
      Number(patch.deliveryFeePesewas ?? db.settings.deliveryFeePesewas),
    ),
    serviceChargePesewas: Math.max(
      0,
      Number(patch.serviceChargePesewas ?? db.settings.serviceChargePesewas),
    ),
    courierMinCreditPesewas: Math.max(
      0,
      Number(patch.courierMinCreditPesewas ?? db.settings.courierMinCreditPesewas),
    ),
    courierCashCapPesewas: Math.max(
      0,
      Number(patch.courierCashCapPesewas ?? db.settings.courierCashCapPesewas),
    ),
    courierRequiredBondPesewas: Math.max(
      0,
      Number(patch.courierRequiredBondPesewas ?? db.settings.courierRequiredBondPesewas),
    ),
    courierProbationDropsLimit: Math.max(
      1,
      Math.round(
        Number(patch.courierProbationDropsLimit ?? db.settings.courierProbationDropsLimit),
      ),
    ),
    courierProbationMaxOrdersPerRun: Math.max(
      1,
      Math.round(
        Number(
          patch.courierProbationMaxOrdersPerRun ?? db.settings.courierProbationMaxOrdersPerRun,
        ),
      ),
    ),
    courierProbationCodCapPesewas: Math.max(
      0,
      Number(patch.courierProbationCodCapPesewas ?? db.settings.courierProbationCodCapPesewas),
    ),
    maxOrdersPerRun: Math.max(1, Number(patch.maxOrdersPerRun ?? db.settings.maxOrdersPerRun)),
    maxOrdersPerSlot: Math.max(1, Number(patch.maxOrdersPerSlot ?? db.settings.maxOrdersPerSlot)),
    notifySenderId:
      (patch.notifySenderId ?? db.settings.notifySenderId).trim().slice(0, 11) || "Chopify",
    adminNotificationEmail:
      patch.adminNotificationEmail !== undefined
        ? patch.adminNotificationEmail.trim()
        : db.settings.adminNotificationEmail,
    adminNotificationPhone: nextAdminPhone,
  };
  appendAudit(
    db,
    "Admin",
    "SETTINGS",
    "Updated platform settings",
    `Slot ${db.settings.slotOpen ? "Open" : "Closed"} · Maintenance ${db.settings.maintenanceMode ? "ON" : "OFF"} · Cut-off ${db.settings.cutoffLabel}`,
  );
  writeOpsDb(db);
  return db.settings;
}

export async function updateAdminOrder(
  token: string | null | undefined,
  input: {
    orderId: string;
    status?: ConnectedOrderStatus;
    momoConfirmed?: boolean;
    assignedCourierId?: string | null;
    reason?: string;
  },
): Promise<ConnectedOrder> {
  requireAdmin(token);
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");

  const previousStatus = order.status;
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const markDelivered = input.status === "delivered" && previousStatus !== "delivered";
  const accounts = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(db, accounts);

  if (typeof input.momoConfirmed === "boolean") {
    order.momoConfirmed = input.momoConfirmed;
    if (input.momoConfirmed && order.status === "awaiting_payment") {
      order.status = "placed";
    }
  }
  if (input.status && !markDelivered) {
    order.status = input.status;
    if (input.status !== "locked") {
      order.failedHandoverAttempts = 0;
    }
  }
  if (input.assignedCourierId !== undefined) {
    if (!input.assignedCourierId) {
      order.assignedCourierId = null;
      order.assignedCourierName = null;
      order.assignedCourierPhone = null;
      order.assignedCourierPhotoUrl = null;
    } else {
      const courier = getMergedCouriers(db, accounts).find((c) => c.id === input.assignedCourierId);
      if (courier) {
        order.assignedCourierId = courier.id;
        order.assignedCourierName = courier.fullName;
        order.assignedCourierPhone = courier.phone;
        order.assignedCourierPhotoUrl = courier.profilePhotoUrl ?? null;
      }
    }
  }
  if (markDelivered) {
    const caller = await getAccountFromToken(token);
    if (!caller || caller.role !== "admin") {
      throw new Error("Administrator authorization is required to complete an order.");
    }
    await completeDeliveredOrderForCourier(
      db,
      accounts,
      order,
      caller,
      "Order marked delivered by Admin",
      input.reason?.trim() || "Administrator verified order completion.",
    );
    return order;
  }
  order.updatedAt = new Date().toISOString();

  appendAudit(
    db,
    "Admin",
    order.orderNumber,
    `Admin updated order (${order.status})`,
    input.reason?.trim() || `Assigned courier: ${order.assignedCourierName ?? "Unassigned"}`,
  );

  await updateLiveOrder(order, previousUpdatedAt);
  if (order.deliveryWindow === "outside_break" && input.status === "cancelled") {
    const previousFees = new Map(
      db.orders.map((candidate) => [candidate.id, candidate.deliveryFeePesewas]),
    );
    recalculateTodayOutsideBreakFees(db);
    await Promise.all(
      db.orders
        .filter(
          (candidate) =>
            candidate.id !== order.id &&
            previousFees.has(candidate.id) &&
            previousFees.get(candidate.id) !== candidate.deliveryFeePesewas,
        )
        .map((candidate) => updateLiveOrder(candidate, candidate.updatedAt ?? candidate.createdAt)),
    );
  }

  if (previousStatus !== "ready" && order.status === "ready") {
    await dispatchReadyForDeliverySmsToCouriers(db, accounts, order);
  }

  writeOpsDb(db);
  return order;
}

export async function broadcastCourierSms(
  token: string | null | undefined,
  input: { orderId?: string; customMessage?: string },
): Promise<SmsDispatchAlert> {
  requireAdmin(token);
  const db = readOpsDb();
  await loadLiveOrders(db);
  const accounts = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(db, accounts);
  const targetOrder = input.orderId ? db.orders.find((o) => o.id === input.orderId) : undefined;
  if (input.orderId && !targetOrder) throw new Error("Order not found.");

  const activeCouriers = getMergedCouriers(db, accounts).filter((c) =>
    targetOrder
      ? canReceiveCourierOrderAlert(db, c, targetOrder)
      : isCourierEligibleForDispatchAlert({
          status: c.status,
          phone: c.phone,
          isOnline: Boolean(c.isOnline),
          bondEligible: hasValidCourierBond(db, c),
        }),
  );
  const courierPhones = activeCouriers.map((c) => c.phone);

  let orderNumber = "BROADCAST";
  let title = "Coordinator Courier Broadcast";
  let message = input.customMessage?.trim() || "";

  if (targetOrder) {
    const order = targetOrder;
    orderNumber = order.orderNumber;
    title = `Re-broadcast · ${order.orderNumber}`;
    message =
      message ||
      `Chopify Priority Dispatch ${order.orderNumber}: ${order.vendorName} -> ${order.dropPoint}. Contact: ${order.deliveryContactPhone || "At gate"}. Payout GH¢${(order.deliveryFeePesewas / 100).toFixed(2)}.`;
  }

  if (message.length < 5) {
    throw new Error("Enter an SMS message to send to approved couriers.");
  }

  const res = await sendNotifySmsBatch({
    recipients: courierPhones,
    message,
    senderId: db.settings.notifySenderId,
  });

  const alert = buildSmsDispatchAlert({
    orderId: input.orderId || "broadcast",
    orderNumber,
    title,
    message,
    res,
  });

  db.smsAlerts.unshift(alert);
  appendAudit(
    db,
    "Admin",
    orderNumber,
    "Courier SMS alert broadcast",
    `Sent to ${res.recipientCount} approved courier(s) via ${res.channel === "notify" ? "mNotify BMS" : "Preview Log"}.`,
  );
  writeOpsDb(db);
  return alert;
}

export async function testMnotifySms(
  token: string | null | undefined,
  input: { phone: string; message?: string },
): Promise<SmsDispatchAlert> {
  requireAdmin(token);
  const normalizedPhone = normalizeGhanaPhone(input.phone);
  if (!normalizedPhone || normalizedPhone.length < 13) {
    throw new Error("Enter a valid 9-digit Ghana phone number to test mNotify BMS.");
  }
  const db = readOpsDb();
  const text =
    input.message?.trim() ||
    `Chopify mNotify BMS live test OK (${formatGmtNow()}). Couriers and customers are ready.`;

  const res = await sendNotifySmsBatch({
    recipients: [normalizedPhone],
    message: text,
    senderId: db.settings.notifySenderId,
  });

  const alert = buildSmsDispatchAlert({
    orderId: "mnotify-test",
    orderNumber: "BMS-TEST",
    title: "mNotify BMS API Diagnostic Test",
    message: text,
    res,
  });

  db.smsAlerts.unshift(alert);
  appendAudit(
    db,
    "Admin",
    "BMS-TEST",
    "mNotify BMS test SMS executed",
    res.providerMessage || `Channel: ${res.channel}`,
  );
  writeOpsDb(db);
  return alert;
}

export async function updatePartnerManagement(
  token: string | null | undefined,
  input: {
    partnerId: string;
    partnerKind: "vendor" | "courier";
    status?: "active" | "paused" | "suspended" | "pending";
    commissionBps?: number;
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const db = readOpsDb();
  const accounts = input.partnerKind === "courier" ? await listRegisteredAccountsInternal() : [];
  if (input.partnerKind === "courier") {
    await syncCourierStateFromSupabase(db, accounts);
  }
  const previousStatus = db.partnerStatuses[input.partnerId];
  const courierAcc = accounts.find((a) => a.id === input.partnerId && a.role === "courier");
  if (input.partnerKind === "courier" && input.status === "active") {
    if (!courierAcc) throw new Error("Courier account was not found.");
    const security = getCourierSecurityRecord(db, input.partnerId);
    if (security.livenessStatus !== "verified") {
      throw new Error(
        "Complete and record the manual Ghana Card and liveness check before approval.",
      );
    }
    if (!hasValidCourierBond(db, security)) {
      throw new Error(
        `Confirm the refundable GH¢${(db.settings.courierRequiredBondPesewas / 100).toFixed(2)} Courier Credit before approval.`,
      );
    }
  }
  if (input.status) {
    db.partnerStatuses[input.partnerId] = input.status;
  }
  if (
    input.partnerKind === "vendor" &&
    typeof input.commissionBps === "number" &&
    input.commissionBps >= 1000 &&
    input.commissionBps <= 1500
  ) {
    db.vendorRatesBps[input.partnerId] = input.commissionBps;
  }

  if (input.partnerKind === "courier" && input.status) {
    if (input.status === "active") {
      const sec = getCourierSecurityRecord(db, input.partnerId);
      db.courierSecurity[input.partnerId] = {
        ...sec,
        livenessStatus: sec.livenessStatus,
      };

      if (courierAcc) await persistCourierState(db, input.partnerId, courierAcc);

      if (previousStatus !== "active") {
        const needsBond = !hasValidCourierBond(db, sec);
        const bondSuffix = needsBond
          ? ` Post your GH¢${(db.settings.courierRequiredBondPesewas / 100).toFixed(2)} refundable security bond in Courier Portal to unlock runs.`
          : ` Probation started (${sec.probationCompletedDrops}/${sec.probationLimitDrops} drops).`;
        if (courierAcc?.phone) {
          await sendNotifySmsBatch({
            recipients: [courierAcc.phone],
            message: `Chopify: Congratulations ${courierAcc.fullName}! Your courier account is verified & approved.${bondSuffix}`,
            senderId: db.settings.notifySenderId,
          });
        }
        if (courierAcc?.email) {
          await sendTransactionalEmail({
            to: courierAcc.email,
            subject: "Chopify Courier Account Approved — Verification Complete",
            html: `<p>Hello ${escapeTicketHtml(courierAcc.fullName || "Courier")},</p><p>Your Chopify courier account has passed verification and is now <strong>Active</strong>.${escapeTicketHtml(bondSuffix)}</p>`,
            text: `Hello ${courierAcc.fullName || "Courier"}, your Chopify courier account is verified and Active.${bondSuffix}`,
          });
        }
      }
    } else if (courierAcc) {
      await persistCourierState(db, input.partnerId, courierAcc);
    }
  }

  appendAudit(
    db,
    "Admin",
    input.partnerId,
    `Updated ${input.partnerKind} partner status`,
    `Status: ${input.status ?? "unchanged"}${input.commissionBps ? ` · Rate: ${input.commissionBps / 100}%` : ""}`,
  );
  writeOpsDb(db);
  return { ok: true };
}

export function addDispatchCourierPhone(
  token: string | null | undefined,
  input: { fullName: string; phone: string; vehicleType?: string; preferredZone?: string },
): RegisteredDispatchCourier {
  requireAdmin(token);
  const fullName = input.fullName.trim();
  const normalizedPhone = normalizeGhanaPhone(input.phone);
  if (fullName.length < 2) throw new Error("Enter courier full name.");
  if (!normalizedPhone || normalizedPhone.length < 13) {
    throw new Error("Enter a valid 9-digit Ghana phone number.");
  }

  const db = readOpsDb();
  const requiredBond = db.settings.courierRequiredBondPesewas;
  const courierId = `courier-${randomUUID().slice(0, 6)}`;
  const courier: RegisteredDispatchCourier = {
    id: courierId,
    fullName,
    phone: normalizedPhone,
    email: "",
    vehicleType: input.vehicleType?.trim() || "motorbike",
    plateNumber: "Assigned at briefing",
    ghanaCardId: "Verified by Admin",
    livenessStatus: "verified",
    securityBondPesewas: requiredBond,
    securityBondStatus: "posted",
    securityBondReference: "ADMIN-BRIEFED",
    probationCompletedDrops: 0,
    probationLimitDrops: db.settings.courierProbationDropsLimit,
    probationGraduated: false,
    preferredZone: input.preferredZone?.trim() || "Parliament House · All gates",
    isOnline: false,
    status: "active",
    source: "admin",
    updatedAt: new Date().toISOString(),
  };
  db.courierSecurity[courierId] = {
    livenessStatus: "verified",
    securityBondPesewas: requiredBond,
    securityBondStatus: "posted",
    securityBondReference: "ADMIN-BRIEFED",
    probationCompletedDrops: 0,
    probationLimitDrops: db.settings.courierProbationDropsLimit,
    probationGraduated: false,
    isOnline: false,
  };
  db.extraCouriers.unshift(courier);
  appendAudit(
    db,
    "Admin",
    courier.id,
    "Added courier to SMS dispatch roster",
    `${courier.fullName} (${courier.phone}) briefed in person & added for mNotify BMS order alerts (Probation 0/${db.settings.courierProbationDropsLimit}).`,
  );
  writeOpsDb(db);
  return courier;
}

export async function updateVendorSettlement(
  token: string | null | undefined,
  input: {
    vendorId: string;
    status: VendorBillingSettlement["status"];
    note?: string;
  },
): Promise<Record<string, VendorBillingSettlement>> {
  requireAdmin(token);
  const db = readOpsDb();
  const note = input.note?.trim() || `Marked ${input.status.toUpperCase()} by coordinator`;
  if (hasSupabaseAdminConfig()) {
    await setVendorSettlementStatus({
      vendorId: input.vendorId,
      status: input.status,
      note,
    });
  }
  db.vendorSettlements[input.vendorId] = {
    vendorId: input.vendorId,
    status: input.status,
    note,
    updatedAt: new Date().toISOString(),
  };
  if (input.status === "paused") {
    db.partnerStatuses[input.vendorId] = "paused";
  } else if (input.status === "paid" || input.status === "accruing" || input.status === "grace") {
    db.partnerStatuses[input.vendorId] = "active";
  }
  appendAudit(
    db,
    "Admin",
    input.vendorId,
    `Vendor billing marked ${input.status}`,
    db.vendorSettlements[input.vendorId]!.note,
  );
  writeOpsDb(db);
  return db.vendorSettlements;
}

export function addFinancialAdjustment(
  token: string | null | undefined,
  input: {
    kind: FinancialAdjustment["kind"];
    targetName: string;
    amountPesewas: number;
    reason: string;
  },
): FinancialAdjustment[] {
  requireAdmin(token);
  const targetName = input.targetName.trim();
  const reason = input.reason.trim();
  const amountPesewas = Math.max(100, Math.round(Number(input.amountPesewas)));
  if (targetName.length < 2 || reason.length < 3) {
    throw new Error("Enter target recipient and reason for this financial adjustment.");
  }

  const db = readOpsDb();
  const entry: FinancialAdjustment = {
    id: `adj-${randomUUID().slice(0, 6)}`,
    kind: input.kind,
    targetName,
    amountPesewas,
    reason,
    createdAt: new Date().toISOString(),
  };
  db.financialAdjustments.unshift(entry);
  appendAudit(
    db,
    "Admin",
    entry.id,
    `Financial ${input.kind} logged`,
    `${targetName}: GH¢${(amountPesewas / 100).toFixed(2)} — ${reason}`,
  );
  writeOpsDb(db);
  return db.financialAdjustments;
}

export function createAdminIncident(
  token: string | null | undefined,
  input: { category: string; summary: string },
): OpsIncident[] {
  requireAdmin(token);
  const summary = input.summary.trim();
  if (summary.length < 5) throw new Error("Enter a short summary of the incident.");
  const db = readOpsDb();
  const ticket = `SUP-${randomInt(1100, 9999)}`;
  db.incidents.unshift({
    id: `inc-${randomUUID().slice(0, 6)}`,
    ticket,
    category: input.category.trim() || "Operations",
    summary,
    status: "open",
    createdAt: new Date().toISOString(),
  });
  appendAudit(db, "Admin", ticket, "Incident ticket created", summary);
  writeOpsDb(db);
  return db.incidents;
}

export function resolveAdminIncident(
  token: string | null | undefined,
  input: { incidentId: string; status: "open" | "investigating" | "resolved"; note?: string },
): OpsIncident[] {
  requireAdmin(token);
  const db = readOpsDb();
  const inc = db.incidents.find((i) => i.id === input.incidentId);
  if (!inc) throw new Error("Incident ticket not found.");
  inc.status = input.status;
  appendAudit(
    db,
    "Admin",
    inc.ticket,
    `Incident marked ${input.status}`,
    input.note?.trim() || inc.summary,
  );
  writeOpsDb(db);
  return db.incidents;
}

export async function resetDemoOrders(token: string | null | undefined): Promise<{ ok: true }> {
  requireAdmin(token);
  const db = readOpsDb();
  const client = getPersistentOperationsClient();
  if (client) {
    const { error } = await client.from("chopgate_live_orders").delete().neq("id", "");
    if (error) throw liveOrderPersistenceError(error);
  }
  db.orders = [];
  db.smsAlerts = [];
  db.incidents = [];
  db.extraCouriers = [];
  db.financialAdjustments = [];
  db.vendorSettlements = {};
  appendAudit(
    db,
    "Admin",
    "MAINTENANCE",
    "Operations data wiped clean",
    "Orders, SMS log, incidents, and test courier entries cleared. Handover points, platform settings, and registered accounts preserved.",
  );
  writeOpsDb(db);
  return { ok: true };
}

function buildVendorRowFromAccount(account: AccountProfile, status?: string): VendorRow {
  const vp = account.vendorProfile;
  return {
    id: account.id,
    owner_user_id: null,
    owner_name: account.fullName,
    name: vp?.shopName?.trim() || account.fullName || "Partner Kitchen",
    description:
      vp?.shopDescription?.trim() ||
      `${vp?.cuisine?.trim() || "Ghanaian"} lunch kitchen on Chopify.`,
    cuisine: vp?.cuisine?.trim() || "Ghanaian local",
    phone: account.phone,
    momo_number: vp?.momoNumber?.trim() || account.phone,
    momo_account_name: vp?.momoAccountName?.trim() || account.fullName,
    shop_address: vp?.shopAddress?.trim() || "",
    shop_place_id: vp?.shopPlaceId?.trim() || "",
    shop_lat: vp?.shopLat ?? null,
    shop_lng: vp?.shopLng ?? null,
    menu_mode: vp?.menuMode ?? "daily",
    daily_capacity: Math.max(1, vp?.dailyCapacity || 40),
    opening_hours: vp?.openingHours?.trim() || "08:00 - 15:00",
    hygiene_cert_number: vp?.hygieneCertNumber?.trim() || "",
    hygiene_cert_expiry: vp?.hygieneCertExpiry?.trim() || null,
    is_demo: false,
    is_open: status ? status === "active" : true,
    billing_status: "active",
    rating: 5.0,
    review_count: 0,
    commission_bps: 800,
    updated_at: account.updatedAt,
  };
}

function normalizeWeekdayList(days: unknown): WeekdayKey[] | undefined {
  if (!Array.isArray(days)) return undefined;
  const cleaned: WeekdayKey[] = [];
  for (const entry of days) {
    if (typeof entry === "string" && VALID_WEEKDAY_SET.has(entry as WeekdayKey)) {
      const key = entry as WeekdayKey;
      if (!cleaned.includes(key)) cleaned.push(key);
    }
  }
  return cleaned;
}

export async function getSyncedCatalog(): Promise<{
  vendors: VendorRow[];
  items: MenuItemRow[];
  vendorSchedules: Record<string, VendorMenuMode>;
  itemDays: Record<string, WeekdayKey[]>;
}> {
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();

  let baseVendors: VendorRow[] = [];
  let baseItems: MenuItemRow[] = [];

  try {
    const reader = getSupabaseAdminClient() ?? publicSupabase;
    const [vendorsRes, itemsRes] = await Promise.all([
      reader.from("vendors").select("*").order("id").limit(100),
      reader.from("menu_items").select("*").order("id").limit(400),
    ]);
    if (!vendorsRes.error && vendorsRes.data) {
      baseVendors = vendorsRes.data.filter((v) => !v.is_demo && !DEMO_VENDOR_IDS.has(v.id));
    }
    if (!itemsRes.error && itemsRes.data) {
      baseItems = itemsRes.data.filter((i) => !DEMO_VENDOR_IDS.has(i.vendor_id));
    }
  } catch (error) {
    console.warn("[Chopify] Catalog DB read failed:", error);
  }

  const vendorMap = new Map<string, VendorRow>();
  const vendorSchedules: Record<string, VendorMenuMode> = {};
  for (const v of baseVendors) {
    const partnerStatus = db.partnerStatuses[v.id];
    const modeOverride = db.vendorMenuModes[v.id];
    const resolvedMode: VendorMenuMode =
      modeOverride ?? (v.menu_mode === "weekly" ? "weekly" : "daily");
    vendorSchedules[v.id] = resolvedMode;
    vendorMap.set(
      v.id,
      partnerStatus
        ? { ...v, menu_mode: resolvedMode, is_open: partnerStatus === "active" }
        : { ...v, menu_mode: resolvedMode },
    );
  }
  for (const acc of accounts) {
    if (acc.role !== "vendor") continue;
    const modeOverride = db.vendorMenuModes[acc.id];
    const resolvedMode: VendorMenuMode =
      modeOverride ?? (acc.vendorProfile?.menuMode === "weekly" ? "weekly" : "daily");
    vendorSchedules[acc.id] = resolvedMode;
    if (!vendorMap.has(acc.id)) {
      const partnerStatus = db.partnerStatuses[acc.id];
      const built = buildVendorRowFromAccount(acc, partnerStatus);
      vendorMap.set(acc.id, { ...built, menu_mode: resolvedMode });
    }
  }

  const itemMap = new Map<string, MenuItemRow>();
  const itemDays: Record<string, WeekdayKey[]> = {};
  for (const item of baseItems) {
    const ov = db.menuItemOverrides[item.id];
    itemMap.set(item.id, ov ? { ...item, ...ov } : item);
    const dbRowDays = normalizeWeekdayList(
      (item as MenuItemRow & { available_days?: unknown }).available_days,
    );
    const storedDays = db.menuItemDays[item.id] ?? dbRowDays;
    if (storedDays) {
      itemDays[item.id] = storedDays;
    }
  }
  for (const customItem of db.customMenuItems) {
    if (!itemMap.has(customItem.id)) {
      const ov = db.menuItemOverrides[customItem.id];
      itemMap.set(customItem.id, ov ? { ...customItem, ...ov } : customItem);
    }
    if (db.menuItemDays[customItem.id]) {
      itemDays[customItem.id] = db.menuItemDays[customItem.id]!;
    }
  }

  return {
    vendors: Array.from(vendorMap.values()),
    items: Array.from(itemMap.values()),
    vendorSchedules,
    itemDays,
  };
}

function assertVendorCanManage(
  caller: NonNullable<Awaited<ReturnType<typeof getAccountFromToken>>>,
  vendorId: string,
): void {
  if (caller.role === "admin") return;
  if (caller.role !== "vendor") {
    throw new Error("Sign in as a Vendor to manage menu items.");
  }
  if (vendorId === caller.account?.id) {
    return;
  }
  throw new Error("You can only manage menu items for your own kitchen.");
}

export async function updateVendorMenuSchedule(
  token: string | null | undefined,
  input: { vendorId: string; menuMode: VendorMenuMode },
): Promise<{ menuMode: VendorMenuMode; account: AccountProfile | null }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to update menu schedules.");
  }
  const vendorId = input.vendorId.trim();
  if (!vendorId) {
    throw new Error("Kitchen ID is required.");
  }
  assertVendorCanManage(caller, vendorId);

  const menuMode: VendorMenuMode = input.menuMode === "weekly" ? "weekly" : "daily";
  const db = readOpsDb();
  db.vendorMenuModes[vendorId] = menuMode;
  appendAudit(
    db,
    caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Vendor",
    vendorId,
    `Menu schedule set to ${menuMode}`,
    menuMode === "weekly"
      ? "Weekly day-by-day schedule active on customer menus."
      : "One-time / daily menu active on customer menus.",
  );
  writeOpsDb(db);

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    await supabaseAdmin.from("vendors").update({ menu_mode: menuMode }).eq("id", vendorId);
  }

  let updatedAccount: AccountProfile | null = null;
  if (caller.account && caller.account.id === vendorId) {
    updatedAccount = await setVendorAccountMenuMode(vendorId, menuMode);
  }

  return { menuMode, account: updatedAccount };
}

function matchesImageMagicBytes(buffer: Buffer, mime: string): boolean {
  if (buffer.byteLength < 12) return false;
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === "image/png") {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mime === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mime === "image/gif") {
    const header = buffer.subarray(0, 6).toString("ascii");
    return header === "GIF87a" || header === "GIF89a";
  }
  return false;
}

async function convertImageBufferToLowDataWebp(
  buffer: Buffer,
  mime: string,
  options: { maxDimension: number; quality: number; label: string },
): Promise<Buffer> {
  if (buffer.byteLength === 0 || buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error(`${options.label} must be under 10 MB.`);
  }
  if (!matchesImageMagicBytes(buffer, mime)) {
    throw new Error(`Uploaded file is not a valid JPG, PNG, WebP, or GIF image.`);
  }

  let webpBuffer: Buffer;
  try {
    webpBuffer = await sharp(buffer, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({
        width: options.maxDimension,
        height: options.maxDimension,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: options.quality, effort: 4 })
      .toBuffer();
  } catch {
    throw new Error("Could not decode image file. Upload a valid JPG, PNG, WebP, or GIF photo.");
  }

  if (
    webpBuffer.byteLength === 0 ||
    webpBuffer.byteLength > 2 * 1024 * 1024 ||
    !matchesImageMagicBytes(webpBuffer, "image/webp")
  ) {
    throw new Error("Converted WebP image exceeded the 2 MB low-data limit.");
  }

  return webpBuffer;
}

export async function uploadVendorDishImage(
  token: string | null | undefined,
  input: {
    vendorId: string;
    fileName: string;
    contentType: string;
    base64Data: string;
  },
): Promise<{
  imageUrl: string;
  bucket: string;
  storage: "supabase" | "inline";
  path?: string;
  contentType: "image/webp";
  byteLength: number;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to upload dish photos.");
  }
  const vendorId = input.vendorId.trim();
  if (!vendorId) {
    throw new Error("Kitchen ID is required.");
  }
  assertVendorCanManage(caller, vendorId);

  const allowedTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
  const mime = input.contentType.trim().toLowerCase();
  if (!allowedTypes.has(mime)) {
    throw new Error("Upload a JPG, PNG, WebP, or GIF food image.");
  }

  const stripped = input.base64Data.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new Error("Invalid image upload payload.");
  }
  const rawBuffer = Buffer.from(stripped, "base64");
  const webpBuffer = await convertImageBufferToLowDataWebp(rawBuffer, mime, {
    maxDimension: 960,
    quality: 78,
    label: "Food image",
  });

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    const bucketCheck = await supabaseAdmin.storage.getBucket(MENU_IMAGES_BUCKET);
    if (bucketCheck.error) {
      const createdBucket = await supabaseAdmin.storage.createBucket(MENU_IMAGES_BUCKET, {
        public: true,
        fileSizeLimit: 5 * 1024 * 1024,
        allowedMimeTypes: ["image/webp", "image/jpeg", "image/png", "image/gif"],
      });
      if (
        createdBucket.error &&
        !createdBucket.error.message.toLowerCase().includes("already exists")
      ) {
        throw new Error(createdBucket.error.message || "Could not prepare Supabase image bucket.");
      }
    }

    const safeStem =
      input.fileName
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 28) || "dish";
    const objectPath = `${vendorId}/${Date.now()}-${randomUUID().slice(0, 6)}-${safeStem}.webp`;

    const uploadRes = await supabaseAdmin.storage
      .from(MENU_IMAGES_BUCKET)
      .upload(objectPath, webpBuffer, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: false,
      });

    if (uploadRes.error) {
      throw new Error(uploadRes.error.message || "Could not upload image to Supabase bucket.");
    }

    const publicUrlRes = supabaseAdmin.storage.from(MENU_IMAGES_BUCKET).getPublicUrl(objectPath);

    return {
      imageUrl: publicUrlRes.data.publicUrl,
      bucket: MENU_IMAGES_BUCKET,
      storage: "supabase",
      path: objectPath,
      contentType: "image/webp",
      byteLength: webpBuffer.byteLength,
    };
  }

  return {
    imageUrl: `data:image/webp;base64,${webpBuffer.toString("base64")}`,
    bucket: MENU_IMAGES_BUCKET,
    storage: "inline",
    contentType: "image/webp",
    byteLength: webpBuffer.byteLength,
  };
}

export async function uploadCourierProfilePhoto(
  token: string | null | undefined,
  input: {
    fileName: string;
    contentType: string;
    base64Data: string;
  },
): Promise<{
  photoUrl: string;
  bucket: string;
  storage: "supabase" | "inline";
  contentType: "image/webp";
  byteLength: number;
  account: AccountProfile | null;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to upload your profile photo.");
  }

  const allowedTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
  const mime = input.contentType.trim().toLowerCase();
  if (!allowedTypes.has(mime)) {
    throw new Error("Upload a JPG, PNG, WebP, or GIF portrait photo.");
  }

  const stripped = input.base64Data.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new Error("Invalid image upload payload.");
  }
  const rawBuffer = Buffer.from(stripped, "base64");
  const webpBuffer = await convertImageBufferToLowDataWebp(rawBuffer, mime, {
    maxDimension: 480,
    quality: 78,
    label: "Profile photo",
  });

  let photoUrl = `data:image/webp;base64,${webpBuffer.toString("base64")}`;
  let storage: "supabase" | "inline" = "inline";

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    const bucketCheck = await supabaseAdmin.storage.getBucket(COURIER_AVATARS_BUCKET);
    if (bucketCheck.error) {
      const createdBucket = await supabaseAdmin.storage.createBucket(COURIER_AVATARS_BUCKET, {
        public: true,
        fileSizeLimit: 2 * 1024 * 1024,
        allowedMimeTypes: ["image/webp", "image/jpeg", "image/png"],
      });
      if (
        createdBucket.error &&
        !createdBucket.error.message.toLowerCase().includes("already exists")
      ) {
        throw new Error(createdBucket.error.message || "Could not prepare courier photo bucket.");
      }
    }

    const safeStem =
      input.fileName
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24) || "courier";
    const objectPath = `${caller.account.id}/${Date.now()}-${randomUUID().slice(0, 6)}-${safeStem}.webp`;

    const uploadRes = await supabaseAdmin.storage
      .from(COURIER_AVATARS_BUCKET)
      .upload(objectPath, webpBuffer, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: false,
      });

    if (uploadRes.error) {
      throw new Error(uploadRes.error.message || "Could not upload courier profile photo.");
    }

    const publicUrlRes = supabaseAdmin.storage
      .from(COURIER_AVATARS_BUCKET)
      .getPublicUrl(objectPath);
    photoUrl = publicUrlRes.data.publicUrl;
    storage = "supabase";
  }

  const updatedAccount = await setCourierAccountProfilePhoto(caller.account.id, photoUrl);
  const db = readOpsDb();
  for (const order of db.orders) {
    if (order.assignedCourierId === caller.account.id) {
      order.assignedCourierPhotoUrl = photoUrl;
    }
  }
  appendAudit(
    db,
    caller.account.fullName || "Courier",
    caller.account.id,
    "Courier profile photo updated",
    `Uploaded ${storage === "supabase" ? "to Supabase Storage" : "inline portrait"} for customer identification.`,
  );
  writeOpsDb(db);

  return {
    photoUrl,
    bucket: COURIER_AVATARS_BUCKET,
    storage,
    contentType: "image/webp",
    byteLength: webpBuffer.byteLength,
    account: updatedAccount,
  };
}

export async function uploadCustomerProfilePhoto(
  token: string | null | undefined,
  input: {
    fileName: string;
    contentType: string;
    base64Data: string;
  },
): Promise<{
  photoUrl: string;
  bucket: string;
  storage: "supabase" | "inline";
  contentType: "image/webp";
  byteLength: number;
  account: AccountProfile | null;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "customer" || !caller.account) {
    throw new Error("Sign in as a Customer to upload your profile photo.");
  }

  const allowedTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
  const mime = input.contentType.trim().toLowerCase();
  if (!allowedTypes.has(mime)) {
    throw new Error("Upload a JPG, PNG, WebP, or GIF profile photo.");
  }

  const stripped = input.base64Data.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new Error("Invalid image upload payload.");
  }
  const rawBuffer = Buffer.from(stripped, "base64");
  const webpBuffer = await convertImageBufferToLowDataWebp(rawBuffer, mime, {
    maxDimension: 480,
    quality: 78,
    label: "Profile photo",
  });

  let photoUrl = `data:image/webp;base64,${webpBuffer.toString("base64")}`;
  let storage: "supabase" | "inline" = "inline";

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    const bucketCheck = await supabaseAdmin.storage.getBucket(COURIER_AVATARS_BUCKET);
    if (bucketCheck.error) {
      const createdBucket = await supabaseAdmin.storage.createBucket(COURIER_AVATARS_BUCKET, {
        public: true,
        fileSizeLimit: 2 * 1024 * 1024,
        allowedMimeTypes: ["image/webp", "image/jpeg", "image/png"],
      });
      if (
        createdBucket.error &&
        !createdBucket.error.message.toLowerCase().includes("already exists")
      ) {
        throw new Error(createdBucket.error.message || "Could not prepare profile photo bucket.");
      }
    }

    const safeStem =
      input.fileName
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24) || "customer";
    const objectPath = `customers/${caller.account.id}/${Date.now()}-${randomUUID().slice(0, 6)}-${safeStem}.webp`;

    const uploadRes = await supabaseAdmin.storage
      .from(COURIER_AVATARS_BUCKET)
      .upload(objectPath, webpBuffer, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: false,
      });

    if (uploadRes.error) {
      throw new Error(uploadRes.error.message || "Could not upload profile photo.");
    }

    const publicUrlRes = supabaseAdmin.storage
      .from(COURIER_AVATARS_BUCKET)
      .getPublicUrl(objectPath);
    photoUrl = publicUrlRes.data.publicUrl;
    storage = "supabase";
  }

  const updatedAccount = await setCustomerAccountProfilePhoto(caller.account.id, photoUrl);
  return {
    photoUrl,
    bucket: COURIER_AVATARS_BUCKET,
    storage,
    contentType: "image/webp",
    byteLength: webpBuffer.byteLength,
    account: updatedAccount,
  };
}

export async function createVendorMenuItem(
  token: string | null | undefined,
  input: {
    vendorId: string;
    name: string;
    pricePesewas: number;
    description?: string | undefined;
    category?: string | undefined;
    imageKey?: string | undefined;
    availableDays?: WeekdayKey[] | undefined;
  },
): Promise<MenuItemRow> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to add menu items.");
  }

  const vendorId = input.vendorId.trim();
  if (!vendorId) {
    throw new Error("Select a kitchen before adding a dish.");
  }
  assertVendorCanManage(caller, vendorId);

  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error("Enter a valid dish name.");
  }
  const pricePesewas = Math.round(Number(input.pricePesewas));
  if (!Number.isFinite(pricePesewas) || pricePesewas <= 0) {
    throw new Error("Enter a valid dish price.");
  }

  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32) || "dish";
  const id = `${vendorId}-${slug}-${Date.now()}`;

  const newItem: MenuItemRow = {
    id,
    vendor_id: vendorId,
    name,
    description: input.description?.trim() || "Vendor-created dish",
    price_pesewas: pricePesewas,
    category: input.category?.trim() || "Local dishes",
    image_key: input.imageKey?.trim() || "jollof",
    available: true,
    stock_limit: null,
  };

  const normalizedDays = normalizeWeekdayList(input.availableDays);
  const db = readOpsDb();
  if (normalizedDays) {
    db.menuItemDays[id] = normalizedDays;
  }

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    if (caller.account && vendorId === caller.account.id) {
      const row = buildVendorRowFromAccount(caller.account, db.partnerStatuses[vendorId]);
      await supabaseAdmin.from("vendors").upsert(row, { onConflict: "id" });
    }

    const { data, error } = await supabaseAdmin
      .from("menu_items")
      .insert({
        id: newItem.id,
        vendor_id: newItem.vendor_id,
        name: newItem.name,
        description: newItem.description,
        price_pesewas: newItem.price_pesewas,
        category: newItem.category,
        image_key: newItem.image_key,
        available: newItem.available,
      })
      .select("*")
      .single();

    if (error) {
      throw new Error(error.message || "Could not add dish to menu.");
    }

    appendAudit(
      db,
      caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Vendor",
      vendorId,
      "Menu dish added",
      `${newItem.name} (GH¢${(newItem.price_pesewas / 100).toFixed(2)})`,
    );
    writeOpsDb(db);
    return data ?? newItem;
  }

  db.customMenuItems.push(newItem);
  appendAudit(
    db,
    caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Vendor",
    vendorId,
    "Menu dish added",
    `${newItem.name} (GH¢${(newItem.price_pesewas / 100).toFixed(2)})`,
  );
  writeOpsDb(db);
  return newItem;
}

export async function updateVendorMenuItem(
  token: string | null | undefined,
  input: {
    itemId: string;
    available?: boolean | undefined;
    pricePesewas?: number | undefined;
    stockLimit?: number | null | undefined;
    imageKey?: string | undefined;
    availableDays?: WeekdayKey[] | undefined;
  },
): Promise<{ ok: true }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to update menu items.");
  }

  const itemId = input.itemId.trim();
  if (!itemId) {
    throw new Error("Menu item ID is required.");
  }

  const patch: Database["public"]["Tables"]["menu_items"]["Update"] = {};
  if (typeof input.available === "boolean") {
    patch.available = input.available;
  }
  if (input.pricePesewas !== undefined) {
    const nextPrice = Math.round(Number(input.pricePesewas));
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      throw new Error("Enter a valid shop price in cedis.");
    }
    patch.price_pesewas = nextPrice;
  }
  if (input.stockLimit !== undefined) {
    if (input.stockLimit !== null && (!Number.isFinite(input.stockLimit) || input.stockLimit < 0)) {
      throw new Error("Enter a valid daily slot capacity.");
    }
    patch.stock_limit = input.stockLimit === null ? null : Math.round(input.stockLimit);
  }
  if (input.imageKey !== undefined && input.imageKey.trim()) {
    patch.image_key = input.imageKey.trim();
  }
  const normalizedDays = normalizeWeekdayList(input.availableDays);

  if (Object.keys(patch).length === 0 && normalizedDays === undefined) {
    return { ok: true };
  }

  const db = readOpsDb();
  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    const { data: existing, error: fetchError } = await supabaseAdmin
      .from("menu_items")
      .select("id, vendor_id")
      .eq("id", itemId)
      .maybeSingle();

    if (fetchError) {
      throw new Error(fetchError.message || "Could not locate menu item.");
    }
    if (existing) {
      assertVendorCanManage(caller, existing.vendor_id);
      if (Object.keys(patch).length > 0) {
        const { error: updateError } = await supabaseAdmin
          .from("menu_items")
          .update(patch)
          .eq("id", itemId);
        if (updateError) {
          throw new Error(updateError.message || "Could not update menu item.");
        }
      }
      if (normalizedDays !== undefined) {
        db.menuItemDays[itemId] = normalizedDays;
      }
      writeOpsDb(db);
      return { ok: true };
    }
  }

  const customItem = db.customMenuItems.find((i) => i.id === itemId);
  const targetVendorId = customItem?.vendor_id;
  if (!targetVendorId) {
    throw new Error("Menu item not found.");
  }
  assertVendorCanManage(caller, targetVendorId);

  if (normalizedDays !== undefined) {
    db.menuItemDays[itemId] = normalizedDays;
  }

  if (customItem) {
    if (patch.available !== undefined) customItem.available = patch.available;
    if (patch.price_pesewas !== undefined) customItem.price_pesewas = patch.price_pesewas;
    if (patch.stock_limit !== undefined) customItem.stock_limit = patch.stock_limit;
    if (patch.image_key !== undefined) customItem.image_key = patch.image_key;
  } else if (Object.keys(patch).length > 0) {
    db.menuItemOverrides[itemId] = {
      ...(db.menuItemOverrides[itemId] ?? {}),
      ...(patch.available !== undefined ? { available: patch.available } : {}),
      ...(patch.price_pesewas !== undefined ? { price_pesewas: patch.price_pesewas } : {}),
      ...(patch.stock_limit !== undefined ? { stock_limit: patch.stock_limit } : {}),
      ...(patch.image_key !== undefined ? { image_key: patch.image_key } : {}),
    };
  }
  writeOpsDb(db);
  return { ok: true };
}

function escapeTicketHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendVendorA6TicketEmail(
  token: string | null | undefined,
  input: {
    vendorId: string;
    recipientType: "vendor" | "customer";
    orderId?: string | undefined;
    fallbackOrders?: Array<{
      orderNumber: string;
      customerLabel: string;
      dropPoint: string;
      itemsSummary: string;
      notes: string;
      paymentSummary: string;
      foodTotalPesewas: number;
    }>;
  },
): Promise<{
  sent: boolean;
  channel: "resend" | "preview";
  to: string;
  message: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to email tickets.");
  }

  const vendorId = input.vendorId.trim();
  assertVendorCanManage(caller, vendorId);

  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const vendorAcc =
    caller.account?.id === vendorId
      ? caller.account
      : accounts.find((a) => a.id === vendorId && a.role === "vendor");
  const kitchenName =
    vendorAcc?.vendorProfile?.shopName ||
    getMergedVendors(db, accounts).find((v) => v.id === vendorId)?.name ||
    "Kitchen";

  const vendorOrders = db.orders.filter((o) => o.vendorId === vendorId && o.status !== "cancelled");
  const targetOrder = input.orderId
    ? vendorOrders.find((o) => o.id === input.orderId)
    : vendorOrders[0];

  let targetEmail = "";
  if (input.recipientType === "vendor") {
    targetEmail = caller.account?.email || vendorAcc?.email || "";
    if (!targetEmail) {
      throw new Error(
        "Add your registered vendor email in Shop profile & location before emailing tickets.",
      );
    }
  } else {
    if (!targetOrder) {
      throw new Error("Select a connected customer order to email the customer ticket.");
    }
    const customerAcc = findCustomerAccountForOrder(targetOrder, accounts);
    targetEmail = customerAcc?.email || "";
    if (!targetEmail) {
      throw new Error(`No registered email address is on file for ${targetOrder.customerName}.`);
    }
  }

  const ticketRows = input.orderId
    ? targetOrder
      ? [
          {
            orderNumber: targetOrder.orderNumber,
            customerLabel: targetOrder.customerName,
            dropPoint: targetOrder.dropPoint || PILOT_SITE,
            itemsSummary: targetOrder.items.map((i) => `${i.quantity}x ${i.name}`).join(", "),
            notes: targetOrder.notes,
            paymentSummary:
              targetOrder.paymentMode === "momo"
                ? targetOrder.momoConfirmed
                  ? "MoMo Paid"
                  : "MoMo Pending"
                : "Cash on delivery",
            foodTotalPesewas: targetOrder.foodTotalPesewas,
            handoverCode: input.recipientType === "customer" ? targetOrder.handoverCode : undefined,
          },
        ]
      : []
    : vendorOrders.length > 0
      ? vendorOrders.map((o) => ({
          orderNumber: o.orderNumber,
          customerLabel: o.customerName,
          dropPoint: o.dropPoint || PILOT_SITE,
          itemsSummary: o.items.map((i) => `${i.quantity}x ${i.name}`).join(", "),
          notes: o.notes,
          paymentSummary: o.paymentMode === "momo" ? "MoMo" : "Cash",
          foodTotalPesewas: o.foodTotalPesewas,
          handoverCode: undefined,
        }))
      : (input.fallbackOrders ?? []).map((o) => ({ ...o, handoverCode: undefined }));

  const subject =
    ticketRows.length === 1 && ticketRows[0]
      ? `Chopify A6 Ticket · ${ticketRows[0].orderNumber} (${kitchenName})`
      : `Chopify A6 Batch Ticket · ${kitchenName} (${SLOT_HANDOVER_LABEL})`;

  const htmlRows = ticketRows
    .map(
      (r) => `
      <tr>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc9;vertical-align:top;">
          <strong>${escapeTicketHtml(r.orderNumber)}</strong><br />
          <span style="font-size:11px;color:#5f5552;">${escapeTicketHtml(r.customerLabel)}</span>
        </td>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc9;vertical-align:top;">
          ${escapeTicketHtml(r.itemsSummary)}
          ${r.notes ? `<div style="font-size:11px;color:#9e2a2b;margin-top:2px;">Note: ${escapeTicketHtml(r.notes)}</div>` : ""}
        </td>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc9;vertical-align:top;">
          ${escapeTicketHtml(r.dropPoint)}<br />
          <span style="font-size:11px;color:#5f5552;">${escapeTicketHtml(r.paymentSummary)} · GH¢${(r.foodTotalPesewas / 100).toFixed(2)}</span>
          ${r.handoverCode ? `<div style="font-size:12px;font-weight:700;color:#9e2a2b;margin-top:2px;">Code: ${escapeTicketHtml(r.handoverCode)}</div>` : ""}
        </td>
      </tr>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:16px;background:#faf7f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1614;">
    <div style="max-width:410px;margin:0 auto;background:#ffffff;border:1px solid #d6cfc9;border-radius:10px;padding:16px;">
      <div style="border-bottom:2px solid #9e2a2b;padding-bottom:8px;margin-bottom:10px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1px;color:#9e2a2b;text-transform:uppercase;">Chopify · A6 Lunch Ticket</div>
        <div style="font-size:17px;font-weight:800;margin-top:2px;">${escapeTicketHtml(kitchenName)}</div>
        <div style="font-size:11px;color:#5f5552;">Handover ${escapeTicketHtml(SLOT_HANDOVER_LABEL)} · Cut-off ${escapeTicketHtml(SLOT_CUTOFF_LABEL)}</div>
      </div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:12px;border-collapse:collapse;">
        <thead>
          <tr style="text-align:left;font-size:10px;color:#6e615d;text-transform:uppercase;border-bottom:1px solid #d6cfc9;">
            <th style="padding:4px 6px;">Order</th>
            <th style="padding:4px 6px;">Items</th>
            <th style="padding:4px 6px;">Drop &amp; Pay</th>
          </tr>
        </thead>
        <tbody>
          ${htmlRows || '<tr><td colspan="3" style="padding:10px 6px;color:#6e615d;">No active orders in batch.</td></tr>'}
        </tbody>
      </table>
    </div>
  </body>
</html>`;

  const textLines = [
    `CHOPIFY A6 TICKET - ${kitchenName}`,
    `Handover: ${SLOT_HANDOVER_LABEL} | Cut-off: ${SLOT_CUTOFF_LABEL}`,
    "----------------------------------------",
    ...ticketRows.map(
      (r) =>
        `${r.orderNumber} | ${r.customerLabel} | ${r.itemsSummary} | ${r.dropPoint} | ${r.paymentSummary} (GH¢${(r.foodTotalPesewas / 100).toFixed(2)})${r.notes ? ` | Note: ${r.notes}` : ""}${r.handoverCode ? ` | Handover Code: ${r.handoverCode}` : ""}`,
    ),
  ];

  const emailRes = await sendTransactionalEmail({
    to: targetEmail,
    subject,
    html,
    text: textLines.join("\n"),
  });

  appendAudit(
    db,
    kitchenName,
    targetOrder?.orderNumber || "BATCH-A6",
    `A6 ticket emailed to ${input.recipientType}`,
    emailRes.message,
  );
  writeOpsDb(db);

  return emailRes;
}

export async function submitCourierIdentityVerification(
  token: string | null | undefined,
): Promise<{ ok: true; livenessStatus: CourierLivenessStatus }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to request an identity check.");
  }
  const cardId = caller.account.courierProfile?.ghanaCardId?.trim() ?? "";
  if (!caller.account.profileCompleted || !/^GHA-\d{9}-\d$/i.test(cardId)) {
    throw new Error("Complete your courier profile and enter a valid Ghana Card ID first.");
  }

  const db = readOpsDb();
  await syncCourierStateFromSupabase(db, [caller.account], [caller.account.id]);
  const sec = getCourierSecurityRecord(db, caller.account.id);
  if (sec.livenessStatus === "verified") {
    return { ok: true, livenessStatus: "verified" };
  }
  if (sec.livenessStatus === "submitted") {
    return { ok: true, livenessStatus: "submitted" };
  }
  db.courierSecurity[caller.account.id] = {
    ...sec,
    livenessStatus: "submitted",
  };
  await persistCourierState(db, caller.account.id, caller.account);
  appendAudit(
    db,
    caller.account.fullName || "Courier",
    caller.account.id,
    "Requested manual courier identity check",
    "Applicant will present their physical Ghana Card during an in-person or live-video liveness check.",
  );
  writeOpsDb(db);
  await notifyAdminOfPendingCourier(caller.account);
  return { ok: true, livenessStatus: "submitted" };
}

export async function beginCourierBondPayment(
  token: string | null | undefined,
  input: { amountPesewas: number },
): Promise<{ reference: string; checkoutUrl: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to pay the refundable security bond.");
  }
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    throw new Error("Enter a valid bond amount.");
  }
  return createKorapayCheckout({
    accountId: caller.account.id,
    amountPesewas,
    customerEmail: caller.account.email ?? "",
    customerName: caller.account.fullName || "ChopGate Courier",
    purpose: "courier_bond",
    returnPath: "/courier",
  });
}

export async function beginCourierCreditTopup(
  token: string | null | undefined,
  input: { amountPesewas: number },
): Promise<{ reference: string; checkoutUrl: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to top up Courier Credit.");
  }
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas < 1000) {
    throw new Error("Courier Credit top-ups start at GH¢10.00.");
  }
  return createKorapayCheckout({
    accountId: caller.account.id,
    amountPesewas,
    customerEmail: caller.account.email ?? "",
    customerName: caller.account.fullName || "ChopGate Courier",
    purpose: "courier_credit_topup",
    returnPath: "/courier",
  });
}

export async function submitCourierBondDeposit(
  token: string | null | undefined,
  input: { reference: string; amountPesewas: number },
): Promise<{
  ok: true;
  securityBondStatus: CourierSecurityBondStatus;
  securityBondPesewas: number;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to submit a Security Bond deposit.");
  }

  const reference = input.reference.trim();
  if (reference.length < 4) {
    throw new Error("Enter a valid MoMo transaction ID or deposit reference.");
  }

  const db = readOpsDb();
  await syncCourierStateFromSupabase(db, [caller.account], [caller.account.id]);
  const amountPesewas = Math.round(Number(input.amountPesewas));
  const required = db.settings.courierRequiredBondPesewas;
  if (!Number.isFinite(amountPesewas) || amountPesewas < required) {
    throw new Error(
      `Minimum refundable Security Bond deposit is GH¢${(required / 100).toFixed(2)}.`,
    );
  }

  const sec = getCourierSecurityRecord(db, caller.account.id);
  db.courierSecurity[caller.account.id] = {
    ...sec,
    securityBondStatus: "pending_review",
    securityBondReference: reference,
  };
  await persistCourierState(db, caller.account.id, caller.account);

  const entry: CourierBondEntry = {
    id: `bond-${randomUUID().slice(0, 8)}`,
    courierId: caller.account.id,
    kind: "deposit_submitted",
    amountPesewas,
    balanceAfterPesewas: sec.securityBondPesewas,
    reference,
    note: `MoMo bond deposit submitted for Admin confirmation (GH¢${(amountPesewas / 100).toFixed(2)}).`,
    createdAt: new Date().toISOString(),
  };
  db.courierBondLedger.unshift(entry);

  appendAudit(
    db,
    caller.account.fullName || "Courier",
    reference,
    "Courier Security Bond submitted",
    `GH¢${(amountPesewas / 100).toFixed(2)} MoMo ref ${reference} awaiting Admin confirmation.`,
  );

  const adminEmail =
    db.settings.adminNotificationEmail?.trim() ||
    process.env["ADMIN_EMAIL"]?.trim() ||
    "primehaven26@gmail.com";
  if (adminEmail) {
    try {
      await sendTransactionalEmail({
        to: adminEmail,
        subject: `Chopify Bond Review: ${caller.account.fullName} submitted GH¢${(amountPesewas / 100).toFixed(2)}`,
        html: `<p>Courier <strong>${escapeTicketHtml(caller.account.fullName)}</strong> (${escapeTicketHtml(caller.account.phone)}) submitted a refundable Security Bond MoMo deposit reference: <strong>${escapeTicketHtml(reference)}</strong> for <strong>GH¢${(amountPesewas / 100).toFixed(2)}</strong>.</p><p>Verify MoMo receipt and confirm in <strong>/admin &rarr; Approvals / Couriers</strong>.</p>`,
        text: `Courier ${caller.account.fullName} (${caller.account.phone}) submitted Security Bond ref ${reference} for GH¢${(amountPesewas / 100).toFixed(2)}. Confirm in /admin.`,
      });
    } catch {
      // Non-blocking
    }
  }

  const adminPhone = db.settings.adminNotificationPhone?.trim();
  if (adminPhone) {
    await sendNotifySmsBatch({
      recipients: [adminPhone],
      message: `Chopify Admin: Courier ${caller.account.fullName} submitted Security Bond MoMo Ref ${reference} (GH¢${(amountPesewas / 100).toFixed(2)}). Confirm in /admin.`,
      senderId: db.settings.notifySenderId,
    });
  }

  writeOpsDb(db);
  return {
    ok: true,
    securityBondStatus: "pending_review",
    securityBondPesewas: sec.securityBondPesewas,
  };
}

export async function manageCourierSecurity(
  token: string | null | undefined,
  input: {
    courierId: string;
    action:
      | "verify_liveness"
      | "reject_liveness"
      | "confirm_bond"
      | "slash_bond"
      | "refund_bond"
      | "graduate_probation"
      | "reset_probation";
    amountPesewas?: number;
    reference?: string;
    note?: string;
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await Promise.all([
    loadLiveOrders(db),
    syncCourierStateFromSupabase(db, accounts, [input.courierId]),
  ]);
  const courierAcc = accounts.find((a) => a.id === input.courierId && a.role === "courier");
  const extra = db.extraCouriers.find((c) => c.id === input.courierId);
  if (!courierAcc && !extra) {
    throw new Error("Courier record not found.");
  }

  const courierName = courierAcc?.fullName || extra?.fullName || input.courierId;
  const courierPhone = courierAcc?.phone || extra?.phone || "";
  const sec = getCourierSecurityRecord(db, input.courierId, extra);
  const nextSec: CourierSecurityRecord = { ...sec };

  if (input.action === "verify_liveness") {
    nextSec.livenessStatus = "verified";
    appendAudit(
      db,
      "Admin",
      input.courierId,
      "Manual identity check verified",
      `${courierName} physical Ghana Card and live liveness check passed.${input.note ? ` ${input.note}` : ""}`,
    );
  } else if (input.action === "reject_liveness") {
    nextSec.livenessStatus = "rejected";
    db.partnerStatuses[input.courierId] = "pending";
    appendAudit(
      db,
      "Admin",
      input.courierId,
      "Manual identity check rejected",
      input.note?.trim() ||
        `${courierName} must repeat the physical Ghana Card and live liveness check.`,
    );
    if (courierPhone) {
      await sendNotifySmsBatch({
        recipients: [courierPhone],
        message: `Chopify Verification: Please contact Admin to arrange another in-person or live-video identity check. Reason: ${input.note?.trim() || "Identity check incomplete"}.`,
        senderId: db.settings.notifySenderId,
      });
    }
  } else if (input.action === "confirm_bond") {
    const amount = Math.max(
      db.settings.courierRequiredBondPesewas,
      Math.round(Number(input.amountPesewas ?? db.settings.courierRequiredBondPesewas)),
    );
    nextSec.securityBondPesewas = amount;
    nextSec.securityBondStatus = "posted";
    if (input.reference?.trim()) {
      nextSec.securityBondReference = input.reference.trim();
    } else if (!nextSec.securityBondReference) {
      nextSec.securityBondReference = `BOND-${randomUUID().slice(0, 6).toUpperCase()}`;
    }
    db.courierBondLedger.unshift({
      id: `bond-${randomUUID().slice(0, 8)}`,
      courierId: input.courierId,
      kind: "bond_confirmed",
      amountPesewas: amount,
      balanceAfterPesewas: amount,
      reference: nextSec.securityBondReference,
      note: input.note?.trim() || `Refundable bond confirmed by Admin for ${courierName}.`,
      createdAt: new Date().toISOString(),
    });
    ensureLocalCourierCreditSeeded(db, input.courierId, amount);
    if (hasSupabaseAdminConfig()) {
      await syncSupabaseCourierBondToWallet(input.courierId, amount);
    }
    appendAudit(
      db,
      "Admin",
      nextSec.securityBondReference,
      "Courier Security Bond confirmed",
      `${courierName}: GH¢${(amount / 100).toFixed(2)} held & credited as starting courier credit.`,
    );
    if (courierPhone) {
      await sendNotifySmsBatch({
        recipients: [courierPhone],
        message: `Chopify: Your GH¢${(amount / 100).toFixed(2)} refundable Security Bond is confirmed and credited to your working wallet! You can now go online and claim runs.`,
        senderId: db.settings.notifySenderId,
      });
    }
  } else if (input.action === "slash_bond") {
    const slashAmt = Math.max(
      100,
      Math.round(Number(input.amountPesewas ?? sec.securityBondPesewas)),
    );
    const actualSlash = Math.min(sec.securityBondPesewas, slashAmt);
    const remaining = Math.max(0, sec.securityBondPesewas - actualSlash);
    nextSec.securityBondPesewas = remaining;
    nextSec.securityBondStatus =
      remaining >= db.settings.courierRequiredBondPesewas &&
      db.settings.courierRequiredBondPesewas > 0
        ? "posted"
        : "slashed";
    if (nextSec.securityBondStatus === "slashed") {
      db.partnerStatuses[input.courierId] = "suspended";
    }
    db.courierBondLedger.unshift({
      id: `bond-${randomUUID().slice(0, 8)}`,
      courierId: input.courierId,
      kind: "bond_slashed",
      amountPesewas: -actualSlash,
      balanceAfterPesewas: remaining,
      reference: input.reference?.trim() || `SLASH-${randomUUID().slice(0, 6).toUpperCase()}`,
      note: input.note?.trim() || `Bond deduction enforced for ${courierName}.`,
      createdAt: new Date().toISOString(),
    });
    if (actualSlash > 0) {
      db.financialAdjustments.unshift({
        id: `adj-${randomUUID().slice(0, 6)}`,
        kind: "penalty",
        targetName: courierName,
        amountPesewas: actualSlash,
        reason: input.note?.trim() || "Security Bond slashed for unrecovered order/cash",
        createdAt: new Date().toISOString(),
      });
    }
    appendAudit(
      db,
      "Admin",
      input.courierId,
      "Courier Security Bond slashed",
      `${courierName}: Deducted GH¢${(actualSlash / 100).toFixed(2)}, remaining GH¢${(remaining / 100).toFixed(2)}.`,
    );
  } else if (input.action === "refund_bond") {
    const activeRuns = getCourierActiveRunOrders(db, input.courierId);
    if (activeRuns.length > 0) {
      throw new Error("Cannot refund bond while courier has active delivery runs.");
    }
    const refundedAmt = sec.securityBondPesewas;
    nextSec.securityBondPesewas = 0;
    nextSec.securityBondStatus = "refunded";
    db.courierBondLedger.unshift({
      id: `bond-${randomUUID().slice(0, 8)}`,
      courierId: input.courierId,
      kind: "bond_refunded",
      amountPesewas: -refundedAmt,
      balanceAfterPesewas: 0,
      reference: input.reference?.trim() || `REFUND-${randomUUID().slice(0, 6).toUpperCase()}`,
      note: input.note?.trim() || `Refundable bond returned in good standing to ${courierName}.`,
      createdAt: new Date().toISOString(),
    });
    appendAudit(
      db,
      "Admin",
      input.courierId,
      "Courier Security Bond refunded",
      `${courierName}: GH¢${(refundedAmt / 100).toFixed(2)} released.`,
    );
  } else if (input.action === "graduate_probation") {
    nextSec.probationGraduated = true;
    appendAudit(
      db,
      "Admin",
      input.courierId,
      "Courier graduated from probation",
      `${courierName} manually promoted to full batch & COD capacity by Admin.`,
    );
  } else if (input.action === "reset_probation") {
    nextSec.probationGraduated = false;
    nextSec.probationCompletedDrops = 0;
    nextSec.probationLimitDrops = db.settings.courierProbationDropsLimit;
    appendAudit(
      db,
      "Admin",
      input.courierId,
      "Courier probation reset",
      `${courierName} placed on ${db.settings.courierProbationDropsLimit}-drop probation.`,
    );
  }

  db.courierSecurity[input.courierId] = nextSec;
  if (courierAcc) {
    await persistCourierState(db, input.courierId, courierAcc);
  }
  writeOpsDb(db);
  return { ok: true };
}

function appendLocalCourierCreditEntry(
  db: OpsDatabase,
  courierId: string,
  entry: {
    entryType: CourierCreditLedgerEntry["entryType"];
    amountPesewas: number;
    referenceId: string;
    reason: string;
  },
): CourierCreditLedgerEntry {
  const current = db.courierCreditLedgers[courierId] ?? [];
  const currentBalance = Math.max(
    0,
    current.reduce((sum, item) => sum + item.amountPesewas, 0),
  );
  const nextBalance = Math.max(0, currentBalance + entry.amountPesewas);
  const created: CourierCreditLedgerEntry = {
    id: `led-${randomUUID().slice(0, 8)}`,
    entryType: entry.entryType,
    amountPesewas: entry.amountPesewas,
    balanceAfterPesewas: nextBalance,
    referenceId: entry.referenceId,
    reason: entry.reason,
    createdAt: new Date().toISOString(),
  };
  db.courierCreditLedgers[courierId] = [created, ...current];
  return created;
}

function ensureLocalCourierCreditSeeded(
  db: OpsDatabase,
  courierId: string,
  bondAmountPesewas: number,
): boolean {
  const seedRef = `BOND_SEED_${courierId}`;
  const current = db.courierCreditLedgers[courierId] ?? [];
  if (current.some((item) => item.referenceId === seedRef)) {
    return false;
  }
  const seedAmount = Math.max(1500, Math.round(bondAmountPesewas || 1500));
  appendLocalCourierCreditEntry(db, courierId, {
    entryType: "admin_adjustment",
    amountPesewas: seedAmount,
    referenceId: seedRef,
    reason: "Initial GH¢15.00 security deposit credited as starting courier working credit.",
  });
  return true;
}

async function syncSupabaseCourierBondToWallet(
  courierId: string,
  bondAmountPesewas: number,
): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  const seedAmount = Math.max(1500, Math.round(bondAmountPesewas || 1500));
  const seedRef = `BOND_SEED_${courierId}`;

  try {
    const rpcRes = await client.rpc("admin_credit_courier_bond_to_wallet", {
      p_courier_account_id: courierId,
      p_amount_pesewas: seedAmount,
    });
    if (!rpcRes.error) {
      return true;
    }
  } catch {
    // Fall back to direct table update if RPC isn't deployed yet
  }

  try {
    const { data: courierRow } = await client
      .from("couriers")
      .select("id, credit_balance_pesewas")
      .eq("account_id", courierId)
      .maybeSingle();

    if (!courierRow?.id) {
      return false;
    }

    const { data: existingEntry } = await client
      .from("courier_credit_ledger")
      .select("id")
      .eq("courier_id", courierRow.id)
      .eq("reference_id", seedRef)
      .maybeSingle();
    if (existingEntry) return false;

    const currentBalance =
      typeof courierRow.credit_balance_pesewas === "number" ? courierRow.credit_balance_pesewas : 0;
    const nextBalance = currentBalance + seedAmount;

    await client
      .from("couriers")
      .update({
        credit_balance_pesewas: nextBalance,
        security_bond_pesewas: seedAmount,
        security_bond_status: "posted",
        updated_at: new Date().toISOString(),
      })
      .eq("id", courierRow.id);

    await client.from("courier_credit_ledger").insert({
      courier_id: courierRow.id,
      entry_type: "admin_adjustment",
      amount_pesewas: seedAmount,
      balance_after_pesewas: nextBalance,
      reference_id: seedRef,
      reason: "Initial GH¢15.00 security deposit credited as starting courier working credit.",
      created_at: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function hardDeleteOrder(
  token: string | null | undefined,
  orderId: string,
): Promise<{ ok: true; deletedOrderNumber: string }> {
  requireAdmin(token);
  const db = readOpsDb();
  await loadLiveOrders(db);
  const target = db.orders.find((order) => order.id === orderId);
  if (!target) {
    throw new Error("Order not found or already deleted.");
  }

  const client = getPersistentOperationsClient();
  if (client) {
    try {
      await client.rpc("admin_hard_delete_order", {
        p_order_id: target.id,
        p_order_number: target.orderNumber,
      });
    } catch {
      // RPC optional if SQL upgrade isn't applied yet
    }

    const { error } = await client.from("chopgate_live_orders").delete().eq("id", target.id);
    if (error) {
      throw liveOrderPersistenceError(error);
    }
    try {
      await client.from("preview_orders").delete().eq("order_number", target.orderNumber);
    } catch {
      // optional cleanup
    }
  }

  db.orders = db.orders.filter((order) => order.id !== target.id);
  db.smsAlerts = db.smsAlerts.filter((alert) => alert.orderId !== target.id);
  appendAudit(
    db,
    "Admin",
    target.orderNumber,
    "Order permanently deleted",
    `Admin permanently wiped order ${target.orderNumber} (${target.vendorName}) from all portals.`,
  );
  writeOpsDb(db);
  return { ok: true, deletedOrderNumber: target.orderNumber };
}

function mapRowToDeletionRequest(row: Record<string, unknown>): AccountDeletionRequestRecord {
  const createdAt =
    typeof row["created_at"] === "string" && row["created_at"]
      ? row["created_at"]
      : new Date().toISOString();
  const updatedAt =
    typeof row["updated_at"] === "string" && row["updated_at"] ? row["updated_at"] : createdAt;
  const roleRaw = String(row["role"] ?? "customer");
  const role: "customer" | "vendor" | "courier" =
    roleRaw === "vendor" || roleRaw === "courier" ? roleRaw : "customer";
  const statusRaw = String(row["status"] ?? "pending");
  const status: AccountDeletionStatus =
    statusRaw === "approved" || statusRaw === "rejected" ? statusRaw : "pending";

  return {
    id: String(row["id"] ?? randomUUID()),
    accountId: String(row["account_id"] ?? row["user_id"] ?? ""),
    role,
    userFullName:
      typeof row["user_full_name"] === "string" && row["user_full_name"]
        ? row["user_full_name"]
        : "Chopify User",
    userPhone: typeof row["user_phone"] === "string" ? row["user_phone"] : "",
    userEmail: typeof row["user_email"] === "string" ? row["user_email"] : "",
    registeredAt:
      typeof row["registered_at"] === "string" && row["registered_at"]
        ? row["registered_at"]
        : createdAt,
    reason: typeof row["reason"] === "string" ? row["reason"] : "",
    status,
    adminNotes: typeof row["admin_notes"] === "string" ? row["admin_notes"] : "",
    reviewedBy: typeof row["reviewed_by"] === "string" ? row["reviewed_by"] : null,
    reviewedAt: typeof row["reviewed_at"] === "string" ? row["reviewed_at"] : null,
    createdAt,
    updatedAt,
  };
}

async function listAccountDeletionRequests(
  db: OpsDatabase,
): Promise<AccountDeletionRequestRecord[]> {
  const local = [...db.accountDeletionRequests];
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return local.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  try {
    const { data, error } = await supabase
      .from("account_deletion_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error || !data) {
      return local.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const merged = new Map<string, AccountDeletionRequestRecord>();
    for (const row of data) {
      const mapped = mapRowToDeletionRequest(row as Record<string, unknown>);
      merged.set(mapped.id, mapped);
    }
    for (const item of local) {
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
    return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return local.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export async function getMyAccountDeletionRequest(
  token: string | null | undefined,
): Promise<AccountDeletionRequestRecord | null> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role === "admin" || !caller.account) {
    return null;
  }
  const db = readOpsDb();
  const all = await listAccountDeletionRequests(db);
  return all.find((req) => req.accountId === caller.account!.id) ?? null;
}

export async function requestAccountDeletion(
  token: string | null | undefined,
  input: { reason: string },
): Promise<AccountDeletionRequestRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role === "admin" || !caller.account) {
    throw new Error("Sign in to your customer, vendor, or courier account to submit this request.");
  }

  const account = caller.account;
  const role: "customer" | "vendor" | "courier" =
    account.role === "vendor" || account.role === "courier" ? account.role : "customer";
  const reason = input.reason.trim().slice(0, 1000);
  if (reason.length < 5) {
    throw new Error(
      "Please briefly explain why you want your account deleted (at least 5 characters).",
    );
  }

  const db = readOpsDb();
  const existing = (await listAccountDeletionRequests(db)).find(
    (item) => item.accountId === account.id && item.status === "pending",
  );
  if (existing) {
    return existing;
  }

  const nowIso = new Date().toISOString();
  const requestRecord: AccountDeletionRequestRecord = {
    id: randomUUID(),
    accountId: account.id,
    role,
    userFullName: account.fullName || "Registered User",
    userPhone: account.phone || "",
    userEmail: account.email || "",
    registeredAt: account.updatedAt || nowIso,
    reason,
    status: "pending",
    adminNotes: "",
    reviewedBy: null,
    reviewedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    try {
      await supabase.from("account_deletion_requests").insert({
        id: requestRecord.id,
        account_id: requestRecord.accountId,
        user_id: null,
        role: requestRecord.role,
        user_full_name: requestRecord.userFullName,
        user_phone: requestRecord.userPhone,
        user_email: requestRecord.userEmail,
        registered_at: requestRecord.registeredAt,
        reason: requestRecord.reason,
        status: "pending",
        admin_notes: "",
        created_at: nowIso,
        updated_at: nowIso,
      });
    } catch {
      // Safe fallback to local ops db if migration hasn't been applied yet
    }
  }

  db.accountDeletionRequests = [
    requestRecord,
    ...db.accountDeletionRequests.filter((item) => item.id !== requestRecord.id),
  ];
  appendAudit(
    db,
    account.fullName || account.phone || "Account Holder",
    account.id.slice(0, 8).toUpperCase(),
    "Account deletion requested",
    `Role: ${role}. Reason: ${reason}`,
  );
  writeOpsDb(db);

  const adminReviewUrl = `${resolvePublicAppUrl()}/admin?tab=deletions`;
  const subject = `[Action Required] Account Deletion Requested by ${requestRecord.userFullName} (${requestRecord.userPhone || "No phone"})`;
  const safeName = escapeTicketHtml(requestRecord.userFullName);
  const safePhone = escapeTicketHtml(requestRecord.userPhone || "Not provided");
  const safeEmail = escapeTicketHtml(requestRecord.userEmail || "Not provided");
  const safeReason = escapeTicketHtml(requestRecord.reason).replace(/\n/g, "<br />");
  const safeReviewUrl = escapeTicketHtml(adminReviewUrl);

  try {
    await sendTransactionalEmail({
      from: "Chopify Alerts <support@chopify.shop>",
      to: ["chopifygh@gmail.com", "support@chopify.shop"],
      subject,
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #eadfd9;border-radius:12px;">
          <h2 style="color:#9e2a2b;margin-top:0;">Account Deletion Request Submitted</h2>
          <p>A user has requested permanent deletion and de-identification of their Chopify account:</p>
          <ul>
            <li><strong>Account ID:</strong> ${escapeTicketHtml(requestRecord.accountId)}</li>
            <li><strong>Role:</strong> ${escapeTicketHtml(role.toUpperCase())}</li>
            <li><strong>Name:</strong> ${safeName}</li>
            <li><strong>Phone:</strong> ${safePhone}</li>
            <li><strong>Email:</strong> ${safeEmail}</li>
            <li><strong>Requested at:</strong> ${escapeTicketHtml(nowIso)}</li>
          </ul>
          <p><strong>Reason provided:</strong><br />${safeReason}</p>
          <p style="margin-top:20px;">
            <a href="${safeReviewUrl}" style="display:inline-block;padding:10px 18px;background:#9e2a2b;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;">
              Review in Admin Console
            </a>
          </p>
        </div>
      `,
      text: `Account Deletion Requested\nAccount ID: ${requestRecord.accountId}\nRole: ${role}\nName: ${requestRecord.userFullName}\nPhone: ${requestRecord.userPhone || "Not provided"}\nEmail: ${requestRecord.userEmail || "Not provided"}\nReason: ${requestRecord.reason}\nReview link: ${adminReviewUrl}`,
    });
  } catch {
    // Request remains recorded in DB even if Resend isn't configured in preview
  }

  return requestRecord;
}

export async function reviewAccountDeletion(
  token: string | null | undefined,
  input: {
    requestId: string;
    decision: "approved" | "rejected";
    adminNotes?: string | undefined;
  },
): Promise<AccountDeletionRequestRecord> {
  requireAdmin(token);
  const db = readOpsDb();
  const all = await listAccountDeletionRequests(db);
  const target = all.find((item) => item.id === input.requestId);
  if (!target) {
    throw new Error("Account deletion request not found.");
  }

  const nowIso = new Date().toISOString();
  const notes = (input.adminNotes ?? "").trim().slice(0, 1000);
  const updated: AccountDeletionRequestRecord = {
    ...target,
    status: input.decision,
    adminNotes: notes,
    reviewedBy: "admin",
    reviewedAt: nowIso,
    updatedAt: nowIso,
  };

  if (input.decision === "approved") {
    await deidentifyAccountInStore(target.accountId);
    if (target.role === "courier") {
      db.partnerStatuses[target.accountId] = "suspended";
    } else if (target.role === "vendor") {
      db.partnerStatuses[target.accountId] = "paused";
      db.vendorSettlements[target.accountId] = {
        vendorId: target.accountId,
        status: "paused",
        note: "Vendor account deleted and de-identified by Admin.",
        updatedAt: nowIso,
      };
    }
  }

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    try {
      const rpcRes = await supabase.rpc("admin_review_account_deletion", {
        p_request_id: input.requestId,
        p_decision: input.decision,
        p_admin_notes: notes,
      });
      if (rpcRes.error) {
        await supabase
          .from("account_deletion_requests")
          .update({
            status: input.decision,
            admin_notes: notes,
            reviewed_by: "admin",
            reviewed_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", input.requestId);
      }
    } catch {
      // Safe fallback to local ops store
    }
  }

  db.accountDeletionRequests = [
    updated,
    ...db.accountDeletionRequests.filter((item) => item.id !== updated.id),
  ];
  appendAudit(
    db,
    "Admin",
    target.accountId.slice(0, 8).toUpperCase(),
    `Account deletion ${input.decision}`,
    `${target.userFullName} (${target.role}) deletion request ${input.decision}.${notes ? ` Note: ${notes}` : ""}`,
  );
  writeOpsDb(db);
  return updated;
}

export async function updateAdminSupportTicket(
  token: string | null | undefined,
  input: {
    ticketId: string;
    status: SupportTicketStatus;
    adminNotes?: string | undefined;
  },
): Promise<SupportTicketRecord> {
  requireAdmin(token);
  const updated = await updateSupportTicketAdmin(token, input);
  const db = readOpsDb();
  appendAudit(
    db,
    "Admin",
    updated.ticketNumber,
    `Support ticket ${updated.status}`,
    `${updated.category.toUpperCase()} (${updated.targetInbox}) — ${updated.subject}`,
  );
  writeOpsDb(db);
  return updated;
}
