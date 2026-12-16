import { randomInt, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { supabase as publicSupabase } from "@/integrations/supabase/client";
import { SEED_MENU_ITEMS, SEED_VENDORS } from "@/integrations/supabase/mock-client";
import type { Database } from "@/integrations/supabase/types";
import type { AccountProfile } from "./auth-types";
import {
  getAccountFromToken,
  getNotifyConfigStatus,
  listRegisteredAccountsInternal,
  normalizeGhanaPhone,
  sendNotifySmsBatch,
  verifySessionToken,
} from "./auth.server";
import { getSupabaseAdminClient } from "./supabase-admin.server";
import type {
  AdminDashboardData,
  AdminFinanceSummary,
  ConnectedOrder,
  ConnectedOrderStatus,
  CourierPortalData,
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
  VendorBillingSettlement,
  VendorPortalData,
} from "./ops-types";

type VendorRow = Database["public"]["Tables"]["vendors"]["Row"];
type MenuItemRow = Database["public"]["Tables"]["menu_items"]["Row"];
type MenuItemOverride = {
  available?: boolean;
  price_pesewas?: number;
  stock_limit?: number | null;
};

const DEMO_VENDOR_IDS = new Set(SEED_VENDORS.map((v) => v.id));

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
  vendorSettlements: Record<string, VendorBillingSettlement>;
  financialAdjustments: FinancialAdjustment[];
  customMenuItems: MenuItemRow[];
  menuItemOverrides: Record<string, MenuItemOverride>;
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
      deliveryFeePesewas: 400,
      serviceChargePesewas: 150,
      courierMinCreditPesewas: 2000,
      courierCashCapPesewas: 30000,
      maxOrdersPerRun: 20,
      maxOrdersPerSlot: 60,
      notifySenderId:
        process.env["MNOTIFY_SENDER_ID"]?.trim() ||
        process.env["NOTIFY_SENDER_ID"]?.trim() ||
        "Chopify",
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
    orders: [
      {
        id: "seed-order-1042",
        orderNumber: "CH-1042",
        vendorId: "efua",
        vendorName: "Auntie Efua’s Kitchen",
        customerName: "Ama Mensah · Committee Clerk",
        customerPhone: "+233240009001",
        deliveryType: "handover_point",
        handoverPointId: "hp-main-gate",
        dropPoint: "Parliament House · Main gate",
        officeAddress: "",
        deliveryContactPhone: "+233240009001",
        items: [
          { id: "jollof", name: "Jollof & grilled chicken", quantity: 2, price_pesewas: 4000 },
          { id: "plantain", name: "Jollof & plantain", quantity: 1, price_pesewas: 3000 },
        ],
        foodTotalPesewas: 11000,
        deliveryFeePesewas: 400,
        paymentMode: "momo",
        momoConfirmed: false,
        vendorCashSettled: true,
        notes: "Less pepper on one jollof please.",
        handoverCode: "4821",
        status: "awaiting_payment",
        assignedCourierId: "courier-seed-yaw",
        assignedCourierName: "Yaw Mensah",
        assignedCourierPhone: "+233240001011",
        failedHandoverAttempts: 0,
        customerRating: null,
        ratingComment: "",
        commissionBpsSnapshot: 1000,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "seed-order-1044",
        orderNumber: "CH-1044",
        vendorId: "waakye",
        vendorName: "The Waakye Spot",
        customerName: "Esi Kwarteng · Hansard",
        customerPhone: "+233240009002",
        deliveryType: "office",
        handoverPointId: null,
        dropPoint: "Office · Job 600, 4th Floor, Room 412",
        officeAddress: "Job 600, 4th Floor, Room 412",
        deliveryContactPhone: "+233240009002",
        items: [
          { id: "waakye-special", name: "Waakye special", quantity: 2, price_pesewas: 3500 },
          { id: "waakye-egg", name: "Waakye & egg", quantity: 1, price_pesewas: 2500 },
        ],
        foodTotalPesewas: 9500,
        deliveryFeePesewas: 400,
        paymentMode: "cash",
        momoConfirmed: true,
        vendorCashSettled: false,
        notes: "Extra shito on the side. Call on arrival at 4th floor.",
        handoverCode: "7309",
        status: "ready",
        assignedCourierId: null,
        assignedCourierName: null,
        assignedCourierPhone: null,
        failedHandoverAttempts: 0,
        customerRating: null,
        ratingComment: "",
        commissionBpsSnapshot: 1000,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    smsAlerts: [],
    auditLog: [
      {
        id: "aud-seed-1",
        timestamp: "11:30 GMT",
        actor: "System (close-slot)",
        orderNumber: "SLOT-1230",
        event: "Lunch slot opened for Parliament House pilot",
        reason: "3 active handover points + custom office delivery enabled.",
      },
      {
        id: "aud-seed-2",
        timestamp: "11:42 GMT",
        actor: "Auntie Efua’s Kitchen",
        orderNumber: "CH-1042",
        event: "Order logged (Awaiting MoMo)",
        reason: "Customer selected Parliament House · Main gate handover.",
      },
    ],
    incidents: [
      {
        id: "inc-1042",
        ticket: "SUP-1042",
        category: "Missing item",
        summary: "CH-1042 customer reported missing shito sachet in yesterday’s batch.",
        status: "open",
        createdAt: nowIso,
      },
      {
        id: "inc-1044",
        ticket: "SUP-1044",
        category: "Food safety",
        summary: "Routine hygiene certificate expiry check requested for Osu Grill House.",
        status: "investigating",
        createdAt: nowIso,
      },
    ],
    vendorRatesBps: {},
    partnerStatuses: {},
    extraCouriers: [
      {
        id: "courier-seed-yaw",
        fullName: "Yaw Mensah",
        phone: "+233240001011",
        email: "yaw.courier@chopify.gh",
        vehicleType: "motorbike",
        plateNumber: "M-24-GR 4812",
        ghanaCardId: "GHA-712345678-1",
        preferredZone: "Parliament House · Main gate & Job 600",
        status: "active",
        source: "admin",
        updatedAt: nowIso,
      },
      {
        id: "courier-seed-kwesi",
        fullName: "Kwesi Boateng",
        phone: "+233240001022",
        email: "kwesi.courier@chopify.gh",
        vehicleType: "motorbike",
        plateNumber: "M-24-GR 2104",
        ghanaCardId: "GHA-798765432-4",
        preferredZone: "Ministries Enclave · Ridge",
        status: "active",
        source: "admin",
        updatedAt: nowIso,
      },
    ],
    vendorSettlements: {},
    financialAdjustments: [],
    customMenuItems: [],
    menuItemOverrides: {},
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

function getMergedCouriers(
  db: OpsDatabase,
  accounts: AccountProfile[],
): RegisteredDispatchCourier[] {
  const authCouriers = accounts
    .filter((a) => a.role === "courier")
    .map<RegisteredDispatchCourier>((a) => ({
      id: a.id,
      fullName: a.fullName || "Registered Courier",
      phone: a.phone,
      email: a.email,
      vehicleType: a.courierProfile?.vehicleType ?? "motorbike",
      plateNumber: a.courierProfile?.plateNumber ?? "Pending plate",
      ghanaCardId: a.courierProfile?.ghanaCardId ?? "Pending ID",
      preferredZone: a.courierProfile?.preferredZone ?? "Parliament House",
      status: toCourierStatus(db.partnerStatuses[a.id], a.profileCompleted ? "active" : "pending"),
      source: "signup",
      updatedAt: a.updatedAt,
    }));

  const extra = db.extraCouriers.map((c) => ({
    ...c,
    status: toCourierStatus(db.partnerStatuses[c.id], c.status),
  }));

  const seenPhones = new Set(authCouriers.map((c) => c.phone).filter(Boolean));
  return [...authCouriers, ...extra.filter((c) => !c.phone || !seenPhones.has(c.phone))];
}

function getMergedVendors(db: OpsDatabase, accounts: AccountProfile[]): RegisteredVendorSummary[] {
  const seedList = SEED_VENDORS.map<RegisteredVendorSummary>((v) => ({
    id: v.id,
    name: v.name,
    ownerName: v.name,
    phone:
      v.id === "efua"
        ? "+233245550101"
        : v.id === "waakye"
          ? "+233245550102"
          : v.id === "mama"
            ? "+233245550103"
            : "+233245550104",
    momoNumber:
      v.id === "efua"
        ? "024 555 0101"
        : v.id === "waakye"
          ? "024 555 0102"
          : v.id === "mama"
            ? "024 555 0103"
            : "024 555 0104",
    cuisine: v.cuisine,
    shopAddress: "Osu / Parliament Catchment, Accra",
    shopLat: 5.5542,
    shopLng: -0.1932,
    menuMode: v.id === "efua" || v.id === "mama" ? "daily" : "weekly",
    hygieneCertNumber: `FDA-${v.id.toUpperCase()}-2026`,
    hygieneCertExpiry: "2027-06-30",
    commissionBps: db.vendorRatesBps[v.id] ?? v.commission_bps,
    status: (db.partnerStatuses[v.id] as "active" | "paused" | "pending") ?? "active",
    source: "seed",
  }));

  const authVendors = accounts
    .filter((a) => a.role === "vendor")
    .map<RegisteredVendorSummary>((a) => ({
      id: a.id,
      name: a.vendorProfile?.shopName || a.fullName || "New Partner Kitchen",
      ownerName: a.fullName || "Vendor Owner",
      phone: a.phone,
      momoNumber: a.vendorProfile?.momoNumber || a.phone,
      cuisine: a.vendorProfile?.cuisine || "Ghanaian local",
      shopAddress: a.vendorProfile?.shopAddress || "Location pending on Google Maps",
      shopLat: a.vendorProfile?.shopLat ?? null,
      shopLng: a.vendorProfile?.shopLng ?? null,
      menuMode: a.vendorProfile?.menuMode ?? "daily",
      hygieneCertNumber: a.vendorProfile?.hygieneCertNumber || "Pending",
      hygieneCertExpiry: a.vendorProfile?.hygieneCertExpiry || "",
      commissionBps: db.vendorRatesBps[a.id] ?? 1000,
      status:
        (db.partnerStatuses[a.id] as "active" | "paused" | "pending") ??
        (a.profileCompleted ? "active" : "pending"),
      source: "signup",
    }));

  return [...authVendors, ...seedList];
}

function getRegisteredCustomers(
  db: OpsDatabase,
  accounts: AccountProfile[],
): RegisteredCustomerSummary[] {
  return accounts
    .filter((a) => a.role === "customer")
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
    const rate = o.commissionBpsSnapshot ?? db.vendorRatesBps[o.vendorId] ?? 1000;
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

export async function getPublicOpsConfig(): Promise<PublicOpsConfig> {
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const vendors = getMergedVendors(db, accounts);
  return {
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((hp) => hp.active),
    pausedVendorIds: vendors.filter((v) => v.status !== "active").map((v) => v.id),
    extraVendors: vendors.filter((v) => v.source === "signup" && v.status === "active"),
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
    customerName?: string;
    orderNumber?: string;
    handoverCode?: string;
  },
): Promise<{
  order: ConnectedOrder;
  smsAlert: SmsDispatchAlert;
}> {
  const db = readOpsDb();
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
  for (const line of input.items) {
    const qty = Number(line.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new Error("Each item quantity must be between 1 and 20.");
    }
    const seedItem = SEED_MENU_ITEMS.find((m) => m.id === line.id);
    const unitPrice = seedItem
      ? seedItem.price_pesewas
      : Math.max(100, Math.round(Number(line.price_pesewas ?? 0)));
    const itemName = seedItem ? seedItem.name : String(line.name ?? line.id);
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
  const commissionBpsSnapshot = vendorMatch?.commissionBps ?? 1000;
  const orderNumber =
    input.orderNumber?.trim() ||
    `CH-${randomInt(1000, 9999)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  const handoverCode =
    input.handoverCode && /^\d{4}$/.test(input.handoverCode)
      ? input.handoverCode
      : String(randomInt(0, 10000)).padStart(4, "0");

  const nowIso = new Date().toISOString();
  const order: ConnectedOrder = {
    id: `ord-${randomUUID()}`,
    orderNumber,
    vendorId: input.vendorId,
    vendorName,
    customerName,
    customerPhone: normalizedContactPhone,
    deliveryType: input.deliveryType,
    handoverPointId: selectedHandover?.id ?? null,
    dropPoint,
    officeAddress: input.deliveryType === "office" ? (input.officeAddress ?? "").trim() : "",
    deliveryContactPhone: normalizedContactPhone,
    items: resolvedItems,
    foodTotalPesewas,
    deliveryFeePesewas: db.settings.deliveryFeePesewas,
    paymentMode: input.paymentMode,
    momoConfirmed: input.paymentMode === "cash",
    vendorCashSettled: input.paymentMode === "momo",
    notes: input.notes.slice(0, 140),
    handoverCode,
    status: input.paymentMode === "momo" ? "awaiting_payment" : "placed",
    assignedCourierId: null,
    assignedCourierName: null,
    assignedCourierPhone: null,
    failedHandoverAttempts: 0,
    customerRating: null,
    ratingComment: "",
    commissionBpsSnapshot,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.orders.unshift(order);

  // Collect ALL active registered couriers to alert via mNotify BMS SMS
  const activeCouriers = getMergedCouriers(db, registeredAccounts).filter(
    (c) => c.status !== "suspended" && Boolean(c.phone),
  );
  const courierPhones = activeCouriers.map((c) => c.phone);
  const contactPart = order.deliveryContactPhone ? ` Contact: ${order.deliveryContactPhone}.` : "";
  const smsMessage = `Chopify Alert ${order.orderNumber}: Pickup ${order.vendorName} -> ${order.dropPoint}.${contactPart} Fee GH¢${(order.deliveryFeePesewas / 100).toFixed(2)}. Accept in Courier Portal.`;

  const smsRes = await sendNotifySmsBatch({
    recipients: courierPhones,
    message: smsMessage,
    senderId: db.settings.notifySenderId,
  });

  const smsAlert = buildSmsDispatchAlert({
    orderId: order.id,
    orderNumber: order.orderNumber,
    title: `New Delivery · ${order.orderNumber} (${order.deliveryType === "office" ? "Office Drop" : "Handover Point"})`,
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
    `Order placed (${order.deliveryType === "office" ? "Office delivery" : "Handover point"})`,
    `${order.dropPoint} · SMS alert dispatched to ${smsRes.recipientCount} courier(s) via ${smsRes.channel === "notify" ? "mNotify BMS" : "Preview Log"}.`,
  );

  writeOpsDb(db);
  return { order, smsAlert };
}

export async function getMyConnectedOrders(
  token: string | null | undefined,
): Promise<ConnectedOrder[]> {
  const caller = await getAccountFromToken(token);
  if (!caller) return [];
  const db = readOpsDb();
  if (caller.role === "admin") return db.orders;
  const phone = caller.account?.phone;
  const name = caller.account?.fullName;
  return db.orders.filter(
    (o) => (phone && o.customerPhone === phone) || (name && o.customerName === name),
  );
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
  const order = db.orders.find(
    (o) =>
      (input.orderId && o.id === input.orderId) ||
      (input.orderNumber && o.orderNumber === input.orderNumber),
  );
  if (!order) return null;

  const isOwner =
    caller.role === "admin" ||
    (caller.account?.phone && order.customerPhone === caller.account.phone) ||
    (caller.account?.fullName && order.customerName === caller.account.fullName);
  if (!isOwner) {
    throw new Error("You can only cancel your own orders.");
  }
  if (!["placed", "awaiting_payment", "accepted"].includes(order.status)) {
    throw new Error("Orders already cooking or picked up cannot be cancelled here.");
  }

  order.status = "cancelled";
  order.updatedAt = new Date().toISOString();
  appendAudit(
    db,
    caller.account?.fullName || "Customer",
    order.orderNumber,
    "Order cancelled by customer",
    "Cancelled prior to kitchen preparation.",
  );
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
  const order = db.orders.find(
    (o) =>
      (input.orderId && o.id === input.orderId) ||
      (input.orderNumber && o.orderNumber === input.orderNumber),
  );
  if (!order) return null;

  const isOwner =
    caller.role === "admin" ||
    (caller.account?.phone && order.customerPhone === caller.account.phone) ||
    (caller.account?.fullName && order.customerName === caller.account.fullName);
  if (!isOwner) {
    throw new Error("You can only rate your own orders.");
  }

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
  writeOpsDb(db);
  return order;
}

export async function getCourierPortalData(
  token: string | null | undefined,
): Promise<CourierPortalData> {
  const db = readOpsDb();
  const claims = verifySessionToken(token);
  const accounts = await listRegisteredAccountsInternal();
  const isCourierOrAdmin = claims?.role === "courier" || claims?.role === "admin";
  if (!isCourierOrAdmin) {
    return {
      authenticated: false,
      settings: db.settings,
      handoverPoints: db.handoverPoints.filter((h) => h.active),
      vendors: getMergedVendors(db, accounts),
      orders: [],
      smsAlerts: [],
    };
  }
  return {
    authenticated: true,
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((h) => h.active),
    vendors: getMergedVendors(db, accounts),
    orders: db.orders,
    smsAlerts: db.smsAlerts,
  };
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
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Order not found.");
  if (order.assignedCourierId && order.assignedCourierId !== (caller.account?.id ?? "admin")) {
    throw new Error(`Already claimed by ${order.assignedCourierName || "another courier"}.`);
  }

  order.assignedCourierId = caller.account?.id ?? "admin";
  order.assignedCourierName = caller.account?.fullName || "Verified Courier";
  order.assignedCourierPhone = caller.account?.phone || "";
  if (order.status === "ready") {
    order.status = "picked_up";
  }
  order.updatedAt = new Date().toISOString();

  appendAudit(
    db,
    order.assignedCourierName,
    order.orderNumber,
    "Courier accepted delivery run",
    `Assigned to ${order.assignedCourierName} for ${order.dropPoint}.`,
  );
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
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");

  order.status = input.status;
  order.updatedAt = new Date().toISOString();
  if (!order.assignedCourierId) {
    order.assignedCourierId = caller.account?.id ?? "admin";
    order.assignedCourierName = caller.account?.fullName || "Verified Courier";
    order.assignedCourierPhone = caller.account?.phone || "";
  }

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

export async function verifyCourierHandover(
  token: string | null | undefined,
  input: { orderId: string; code: string },
): Promise<{ ok: boolean; locked: boolean; attemptsLeft: number; order: ConnectedOrder }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to verify handovers.");
  }
  const db = readOpsDb();
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (order.status === "locked") {
    return { ok: false, locked: true, attemptsLeft: 0, order };
  }

  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode === order.handoverCode) {
    order.status = "delivered";
    order.updatedAt = new Date().toISOString();
    appendAudit(
      db,
      caller.account?.fullName || "Courier",
      order.orderNumber,
      "Handover verified & delivered",
      `4-digit code verified at ${order.dropPoint}.`,
    );
    writeOpsDb(db);
    return { ok: true, locked: false, attemptsLeft: 3, order };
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
  writeOpsDb(db);
  return {
    ok: false,
    locked,
    attemptsLeft: Math.max(0, 3 - order.failedHandoverAttempts),
    order,
  };
}

export async function getVendorPortalData(
  token: string | null | undefined,
): Promise<VendorPortalData> {
  const db = readOpsDb();
  const claims = verifySessionToken(token);
  const accounts = await listRegisteredAccountsInternal();
  const isVendorOrAdmin = claims?.role === "vendor" || claims?.role === "admin";
  return {
    authenticated: isVendorOrAdmin,
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((h) => h.active),
    vendors: getMergedVendors(db, accounts),
    vendorSettlements: db.vendorSettlements,
    orders: isVendorOrAdmin ? db.orders : [],
  };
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
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");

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
  const notifyStatus = getNotifyConfigStatus();
  return {
    settings: db.settings,
    handoverPoints: db.handoverPoints,
    orders: db.orders,
    smsAlerts: db.smsAlerts,
    auditLog: db.auditLog,
    incidents: db.incidents,
    vendors: getMergedVendors(db, accounts),
    couriers: getMergedCouriers(db, accounts),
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
    maxOrdersPerRun: Math.max(1, Number(patch.maxOrdersPerRun ?? db.settings.maxOrdersPerRun)),
    maxOrdersPerSlot: Math.max(1, Number(patch.maxOrdersPerSlot ?? db.settings.maxOrdersPerSlot)),
    notifySenderId:
      (patch.notifySenderId ?? db.settings.notifySenderId).trim().slice(0, 11) || "Chopify",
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
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");

  if (typeof input.momoConfirmed === "boolean") {
    order.momoConfirmed = input.momoConfirmed;
    if (input.momoConfirmed && order.status === "awaiting_payment") {
      order.status = "placed";
    }
  }
  if (input.status) {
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
    } else {
      const accounts = await listRegisteredAccountsInternal();
      const courier = getMergedCouriers(db, accounts).find((c) => c.id === input.assignedCourierId);
      if (courier) {
        order.assignedCourierId = courier.id;
        order.assignedCourierName = courier.fullName;
        order.assignedCourierPhone = courier.phone;
      }
    }
  }
  order.updatedAt = new Date().toISOString();

  appendAudit(
    db,
    "Admin",
    order.orderNumber,
    `Admin updated order (${order.status})`,
    input.reason?.trim() || `Assigned courier: ${order.assignedCourierName ?? "Unassigned"}`,
  );
  writeOpsDb(db);
  return order;
}

export async function broadcastCourierSms(
  token: string | null | undefined,
  input: { orderId?: string; customMessage?: string },
): Promise<SmsDispatchAlert> {
  requireAdmin(token);
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const activeCouriers = getMergedCouriers(db, accounts).filter(
    (c) => c.status !== "suspended" && Boolean(c.phone),
  );
  const courierPhones = activeCouriers.map((c) => c.phone);

  let orderNumber = "BROADCAST";
  let title = "Coordinator Courier Broadcast";
  let message = input.customMessage?.trim() || "";

  if (input.orderId) {
    const order = db.orders.find((o) => o.id === input.orderId);
    if (!order) throw new Error("Order not found.");
    orderNumber = order.orderNumber;
    title = `Re-broadcast · ${order.orderNumber}`;
    message =
      message ||
      `Chopify Priority Dispatch ${order.orderNumber}: ${order.vendorName} -> ${order.dropPoint}. Contact: ${order.deliveryContactPhone || "At gate"}. Payout GH¢${(order.deliveryFeePesewas / 100).toFixed(2)}.`;
  }

  if (message.length < 5) {
    throw new Error("Enter an SMS message to send to registered couriers.");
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
    `Sent to ${res.recipientCount} registered courier(s) via ${res.channel === "notify" ? "mNotify BMS" : "Preview Log"}.`,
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

export function updatePartnerManagement(
  token: string | null | undefined,
  input: {
    partnerId: string;
    partnerKind: "vendor" | "courier";
    status?: "active" | "paused" | "suspended" | "pending";
    commissionBps?: number;
  },
): { ok: true } {
  requireAdmin(token);
  const db = readOpsDb();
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
  const courier: RegisteredDispatchCourier = {
    id: `courier-${randomUUID().slice(0, 6)}`,
    fullName,
    phone: normalizedPhone,
    email: "",
    vehicleType: input.vehicleType?.trim() || "motorbike",
    plateNumber: "Assigned at briefing",
    ghanaCardId: "Verified by Admin",
    preferredZone: input.preferredZone?.trim() || "Parliament House · All gates",
    status: "active",
    source: "admin",
    updatedAt: new Date().toISOString(),
  };
  db.extraCouriers.unshift(courier);
  appendAudit(
    db,
    "Admin",
    courier.id,
    "Added courier to SMS dispatch roster",
    `${courier.fullName} (${courier.phone}) added for mNotify BMS order alerts.`,
  );
  writeOpsDb(db);
  return courier;
}

export function updateVendorSettlement(
  token: string | null | undefined,
  input: {
    vendorId: string;
    status: VendorBillingSettlement["status"];
    note?: string;
  },
): Record<string, VendorBillingSettlement> {
  requireAdmin(token);
  const db = readOpsDb();
  db.vendorSettlements[input.vendorId] = {
    vendorId: input.vendorId,
    status: input.status,
    note: input.note?.trim() || `Marked ${input.status.toUpperCase()} by coordinator`,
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

export function resetDemoOrders(token: string | null | undefined): { ok: true } {
  requireAdmin(token);
  const db = readOpsDb();
  const fresh = defaultOpsDatabase();
  db.orders = fresh.orders;
  db.smsAlerts = [];
  db.financialAdjustments = [];
  db.vendorSettlements = {};
  appendAudit(
    db,
    "Admin",
    "MAINTENANCE",
    "Test orders & SMS dispatch log reset",
    "Handover points, platform settings, and registered accounts preserved.",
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
    commission_bps: 1000,
    updated_at: account.updatedAt,
  };
}

export async function getSyncedCatalog(): Promise<{
  vendors: VendorRow[];
  items: MenuItemRow[];
}> {
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();

  let baseVendors: VendorRow[] = [...SEED_VENDORS];
  let baseItems: MenuItemRow[] = [...SEED_MENU_ITEMS];

  try {
    const reader = getSupabaseAdminClient() ?? publicSupabase;
    const [vendorsRes, itemsRes] = await Promise.all([
      reader.from("vendors").select("*").order("id").limit(100),
      reader.from("menu_items").select("*").order("id").limit(400),
    ]);
    if (!vendorsRes.error && vendorsRes.data && vendorsRes.data.length > 0) {
      baseVendors = vendorsRes.data;
    }
    if (!itemsRes.error && itemsRes.data) {
      baseItems = itemsRes.data.length > 0 ? itemsRes.data : baseItems;
    }
  } catch (error) {
    console.warn("[Chopify] Catalog DB read failed, using fallback catalog:", error);
  }

  const vendorMap = new Map<string, VendorRow>();
  for (const v of baseVendors) {
    const partnerStatus = db.partnerStatuses[v.id];
    vendorMap.set(v.id, partnerStatus ? { ...v, is_open: partnerStatus === "active" } : v);
  }
  for (const acc of accounts) {
    if (acc.role !== "vendor") continue;
    if (!vendorMap.has(acc.id)) {
      const partnerStatus = db.partnerStatuses[acc.id];
      vendorMap.set(acc.id, buildVendorRowFromAccount(acc, partnerStatus));
    }
  }

  const itemMap = new Map<string, MenuItemRow>();
  for (const item of baseItems) {
    const ov = db.menuItemOverrides[item.id];
    itemMap.set(item.id, ov ? { ...item, ...ov } : item);
  }
  for (const customItem of db.customMenuItems) {
    if (!itemMap.has(customItem.id)) {
      const ov = db.menuItemOverrides[customItem.id];
      itemMap.set(customItem.id, ov ? { ...customItem, ...ov } : customItem);
    }
  }

  return {
    vendors: Array.from(vendorMap.values()),
    items: Array.from(itemMap.values()),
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
  if (vendorId === caller.account?.id || DEMO_VENDOR_IDS.has(vendorId)) {
    return;
  }
  throw new Error("You can only manage menu items for your own kitchen.");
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

  const db = readOpsDb();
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

  if (Object.keys(patch).length === 0) {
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
      const { error: updateError } = await supabaseAdmin
        .from("menu_items")
        .update(patch)
        .eq("id", itemId);
      if (updateError) {
        throw new Error(updateError.message || "Could not update menu item.");
      }
      writeOpsDb(db);
      return { ok: true };
    }
  }

  const customItem = db.customMenuItems.find((i) => i.id === itemId);
  const seedItem = SEED_MENU_ITEMS.find((i) => i.id === itemId);
  const targetVendorId = customItem?.vendor_id ?? seedItem?.vendor_id;
  if (!targetVendorId) {
    throw new Error("Menu item not found.");
  }
  assertVendorCanManage(caller, targetVendorId);

  if (customItem) {
    if (patch.available !== undefined) customItem.available = patch.available;
    if (patch.price_pesewas !== undefined) customItem.price_pesewas = patch.price_pesewas;
    if (patch.stock_limit !== undefined) customItem.stock_limit = patch.stock_limit;
  } else {
    db.menuItemOverrides[itemId] = {
      ...(db.menuItemOverrides[itemId] ?? {}),
      ...(patch.available !== undefined ? { available: patch.available } : {}),
      ...(patch.price_pesewas !== undefined ? { price_pesewas: patch.price_pesewas } : {}),
      ...(patch.stock_limit !== undefined ? { stock_limit: patch.stock_limit } : {}),
    };
  }
  writeOpsDb(db);
  return { ok: true };
}
