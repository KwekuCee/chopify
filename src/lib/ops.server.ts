import { randomBytes, randomInt, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { supabase as publicSupabase } from "@/lib/supabase-client";
import type { Database, Json } from "@/integrations/supabase/types";
import type { AccountProfile } from "./auth-types";
import {
  adminUpdateAccountInStore,
  buildEmailLogoHeaderHtml,
  deidentifyAccountInStore,
  getAccountFromToken,
  getNotifyConfigStatus,
  listRegisteredAccountsInternal,
  normalizeGhanaPhone,
  resolveCustomerEmailForOrder,
  resolvePublicAppUrl,
  sanitizeCourierPhotoUrl,
  sendChopifiedDeliveredEmail,
  sendCustomQuoteCustomerEmail,
  sendNotifySmsBatch,
  sendTransactionalEmail,
  sendVendorSpotlightEmailCampaign,
  setCourierAccountProfilePhoto,
  setCustomerAccountProfilePhoto,
  setCustomerSavedDeliverySpots,
  setVendorAccountDashboardMode,
  setVendorAccountMenuMode,
  setVendorAccountPayoutMode,
  setVendorAccountTechSurvey,
  verifySessionToken,
} from "./auth.server";
import { validateAdminOrderUpdate } from "./admin-order-rules";
import { mergeSavedDeliverySpots, normalizeSavedSpotField } from "./delivery-office";
import {
  deleteSupportTicketAdmin,
  listSupportTicketsForAdmin,
  updateSupportTicketAdmin,
} from "./support.server";
import {
  getAccountPushStatus,
  getWebPushDiagnostics,
  removePushSubscription,
  savePushSubscription,
  sendWebPushToAccount,
  sendWebPushToAccounts,
  sendWebPushToRole,
  sendWebPushToSubscriptions,
  listAllPushSubscriptions,
} from "./web-push.server";
import {
  buildCourierOrderAlertPushPayload,
  buildOrderTrackingPushPayload,
  buildVendorOrderAlertPushPayload,
} from "./web-push";
import {
  listNotificationDeliveryLogs,
  recordNotificationDeliveryLog,
  type NotificationEventType,
} from "./notifications-log.server";
import { getWasenderStatus, sendWasenderWhatsappMessage } from "./whatsapp.server";
import { buildWhatsappActionUrl, formatBrandedWhatsappMessage } from "./whatsapp";
import {
  computeAllVendorWithdrawalBuckets,
  computeVendorAutoPayoutSchedule,
  computeVendorMoolreWithdrawalBreakdown,
  findOrphanedVendorWithdrawalGroups,
  type VendorWithdrawalPeriod,
} from "./vendor-withdrawal";
import {
  COURIER_INCIDENT_TYPES,
  COURIER_PICKUP_CHECKLIST_ITEMS,
  computeCourierWithdrawableSummary,
  MIN_COURIER_PAYOUT_PESEWAS,
} from "./courier-withdrawal";
import {
  calculateDistanceDeliveryFeePesewas,
  computePrepCountdown,
  DEFAULT_DISTANCE_PRICING_PRESET_ID,
  toValidLatLng,
} from "./live-tracking";
import {
  clampCourierCommissionBps,
  computeCourierBondCommissionPesewas,
  computeTwoTierDeliverySplit,
  DEFAULT_COURIER_COMMISSION_BPS,
  DEFAULT_EOD_UNLOCK_HOUR_GHANA,
  DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS,
  DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS,
  DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS,
  DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS,
  DEFAULT_VENDOR_COMMISSION_BPS,
  detectInstitutionFromCoords,
  EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
  getGateById,
  getInstitutionById,
  haversineMeters,
  isBondBelowAlertThreshold,
  isCourierMatchedForGateHandoff,
  isDailyWithdrawalWindowOpenGhana,
  isRiderNearGate,
  resolveCourierTier,
} from "./two-tier-dispatch";
import { filterVendorAuditTrail } from "./portal-modernization";
import {
  BLUE_GATE_BACKUP_MINUTES,
  BLUE_GATE_REALERT_MINUTES,
  computeBlueGateAlertTiming,
  computeDailyOnSiteExpiry,
  evaluateBlueGateEscalation,
  isOnSiteCheckInActive,
  redactBlueGatePickupForCourier,
  redactOrderForCourier,
  withClaimLock,
} from "./blue-gate-dispatch";
import {
  isPushNotificationDelivered,
  shouldSendSmsFallback,
  shouldUsePushFirstWithSmsFallback,
} from "./notification-routing";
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
  aggregateDishRatings,
  aggregateVendorRating,
  BLUE_GATE_PICKUP_FEE_PESEWAS,
  computeKorapayVendorSplit,
  computeNextDaySettlementIso,
  computeWeeklyCommissionOffset,
  customerFoodPayablePesewas,
  deductBondServiceCharge,
  isCourierBondEligible,
  isCourierEligibleForDispatchAlert,
  isCourierFullyVerified,
  isOrderCommissionDeductedAtSource,
  isSafeDeliveryProofUrl,
  isSafePaymentScreenshotUrl,
  isTimeInBreakWindow,
  isVendorApprovedForCatalog,
  MIN_VENDOR_PAYOUT_PESEWAS,
  normalizeMomoNetwork,
  normalizeVendorPayoutMode,
  outsideBreakDeliveryFeePesewas,
  resolveKorapayOrderCharge,
  resolveVendorDashboardMode,
  summarizeVendorWallet,
  validateCourierTipPesewas,
  validateCustomOrderRequest,
  validateDeliveryProof,
} from "./money";
import {
  mapNetworkToMoolreChannel,
  normalizeGhanaMomoForMoolre,
  resolveVendorSettlementPlan,
} from "./moolre";
import {
  getSupabaseAdminClient,
  hasSupabaseAdminConfig,
  isSupabaseMissingTableError,
  formatSupabaseDbError,
  resolveSupabaseAdminEnv,
} from "./supabase-admin.server";
import {
  applyMoolrePaymentEvent,
  chargeMoolreMobileMoneyStk,
  createMoolreCheckout,
  disburseMoolreMobileMoney,
  getCourierBondLedger,
  getCourierCreditWallet,
  getMoolrePaymentStatus,
  getMoolrePayoutHealth,
  getVendorCommissionStatement,
  getVendorOpenCommissionStatement,
  isMoolreAutoPayoutsEnabled,
  isMoolreConfigured,
  requestVendorPayoutRpc,
  resolveVendorPayoutRpc,
  deductCourierBondCommission,
  setVendorSettlementStatus,
  settleCourierDeliveryCharge,
  upsertVendorCommissionStatement,
  verifyMoolreTransaction,
} from "./moolre.server";
import {
  buildVendorSpotlightCopy,
  calculateCustomQuoteBreakdownTotal,
  findOverdueUnacceptedOrders,
  generateReferralCode,
  hasCustomerUsedPromo,
  isReferralCodeFormat,
  normalizePromoCode,
  REFERRAL_REWARD_PESEWAS,
  selectSingleOrderDiscount,
  shouldSendMorningLunchReminder,
  validateAndCalculatePromoDiscount,
  validateCustomQuoteInput,
  type PromoCodeRecord,
  type PromoDiscountType,
  type SavedDeliverySpot,
} from "./growth";
import {
  applyCustomerWalletDebit,
  applyCustomerWalletDeposit,
  applyCustomerWalletRefund,
  summarizeCustomerWallet,
  validateCustomerWalletDeposit,
  validateCustomerWalletWithdrawal,
} from "./customer-wallet";
import type {
  AccountDeletionRequestRecord,
  AccountDeletionStatus,
  AdminDashboardData,
  AdminFinanceSummary,
  AdminVendorWalletOverview,
  BlueGateItemPaymentStatus,
  BlueGatePickupRecord,
  ConnectedOrder,
  ConnectedOrderStatus,
  CourierBondEntry,
  CourierCashSettlementRecord,
  CourierCreditLedgerEntry,
  CourierLivenessStatus,
  CourierPayoutRecord,
  CourierPortalData,
  CourierRatingRecord,
  CourierSecurityBondStatus,
  CourierSecuritySnapshot,
  CourierTipRecord,
  CustomerWalletSummary,
  CustomerWalletTransaction,
  CustomQuoteBreakdownItem,
  DeliveryProofMethod,
  DishRatingRecord,
  DishRatingSummary,
  FinancialAdjustment,
  HandoverPoint,
  MarketingCampaignRecord,
  MomoNetwork,
  OpsAuditEntry,
  OpsIncident,
  OpsSettings,
  OrderPaymentProvider,
  PublicOpsConfig,
  PublicVendorShopMeta,
  PublicVendorReview,
  RegisteredCustomerSummary,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
  SmsDispatchAlert,
  SupportTicketRecord,
  SupportTicketStatus,
  VendorAddonItem,
  VendorBillingSettlement,
  VendorCommissionStatement,
  VendorKitchenControlState,
  VendorMealPeriod,
  VendorPayoutMode,
  VendorPayoutRecord,
  VendorPortalData,
  VendorPromoRule,
  VendorRatingRecord,
  VendorRatingSummary,
  VendorReviewReply,
  VendorStaffMember,
  VendorWalletEntry,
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
const DELIVERY_PROOFS_BUCKET = "delivery-proofs";
const VALID_WEEKDAY_SET = new Set<WeekdayKey>(ALL_WEEKDAYS);

type CourierSecurityRecord = {
  livenessStatus: CourierLivenessStatus;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
  securityBondReference: string;
  lowBondAlertThresholdPesewas?: number;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  probationGraduated: boolean;
  isOnline?: boolean;
  lastOnlineAt?: string;
  onSiteCheckedInAt?: string;
  onSiteExpiresAt?: string;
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
  partnerRejectionReasons: Record<string, string>;
  extraCouriers: RegisteredDispatchCourier[];
  courierSecurity: Record<string, CourierSecurityRecord>;
  courierBondLedger: CourierBondEntry[];
  courierRatings: CourierRatingRecord[];
  vendorRatings: VendorRatingRecord[];
  dishRatings: DishRatingRecord[];
  vendorSettlements: Record<string, VendorBillingSettlement>;
  vendorPayoutModes: Record<string, VendorPayoutMode>;
  vendorWalletEntries: VendorWalletEntry[];
  vendorPayouts: VendorPayoutRecord[];
  financialAdjustments: FinancialAdjustment[];
  customMenuItems: MenuItemRow[];
  menuItemOverrides: Record<string, MenuItemOverride>;
  vendorMenuModes: Record<string, VendorMenuMode>;
  menuItemDays: Record<string, WeekdayKey[]>;
  courierCreditLedgers: Record<string, CourierCreditLedgerEntry[]>;
  accountDeletionRequests: AccountDeletionRequestRecord[];
  courierTips: CourierTipRecord[];
  courierPayouts: CourierPayoutRecord[];
  courierCashSettlements: CourierCashSettlementRecord[];
  vendorKitchenControls: Record<string, VendorKitchenControlState>;
  blueGatePickups: BlueGatePickupRecord[];
  promoCodes: PromoCodeRecord[];
  marketingCampaigns: MarketingCampaignRecord[];
  savedDeliverySpots: Record<string, SavedDeliverySpot[]>;
  referralCreditsPesewas: Record<string, number>;
  redeemedReferrals: Record<string, string>;
  pendingSignUpReferrals: Record<string, { referrerId: string; code: string; boundAt: string }>;
  pendingCourierBondPayments: Record<
    string,
    {
      courierId: string;
      amountPesewas: number;
      provider: "moolre";
      createdAt: string;
    }
  >;
  customerWallets: Record<string, number>;
  customerWalletTransactions: CustomerWalletTransaction[];
  pendingCustomerWalletTopups: Record<
    string,
    {
      accountId: string;
      amountPesewas: number;
      provider: "moolre";
      createdAt: string;
    }
  >;
  vendorTechSurveys: Record<
    string,
    { score: number; dashboardMode: "simple" | "full"; completedAt: string }
  >;
  deletedVendorIds: string[];
  deletedMenuItemIds: string[];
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
      courierCommissionBps: DEFAULT_COURIER_COMMISSION_BPS,
      defaultVendorCommissionBps: DEFAULT_VENDOR_COMMISSION_BPS,
      footCourierBreakFeePesewas: DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS,
      footCourierOffBreakFeePesewas: DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS,
      outsideDeliveryFeePesewas: DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS,
      eodWithdrawalUnlockHourGhana: DEFAULT_EOD_UNLOCK_HOUR_GHANA,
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
      adminNotificationEmail: process.env["ADMIN_EMAIL"]?.trim() || "",
      adminNotificationPhone: rawAdminPhone ? normalizeGhanaPhone(rawAdminPhone) : "",
      morningReminderEnabled: true,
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
    partnerRejectionReasons: {},
    extraCouriers: [],
    courierSecurity: {},
    courierBondLedger: [],
    courierRatings: [],
    vendorRatings: [],
    dishRatings: [],
    vendorSettlements: {},
    vendorPayoutModes: {},
    vendorWalletEntries: [],
    vendorPayouts: [],
    financialAdjustments: [],
    customMenuItems: [],
    menuItemOverrides: {},
    vendorMenuModes: {},
    menuItemDays: {},
    courierCreditLedgers: {},
    accountDeletionRequests: [],
    courierTips: [],
    courierPayouts: [],
    courierCashSettlements: [],
    vendorKitchenControls: {},
    blueGatePickups: [],
    promoCodes: [],
    marketingCampaigns: [],
    savedDeliverySpots: {},
    referralCreditsPesewas: {},
    redeemedReferrals: {},
    pendingSignUpReferrals: {},
    pendingCourierBondPayments: {},
    customerWallets: {},
    customerWalletTransactions: [],
    pendingCustomerWalletTopups: {},
    vendorTechSurveys: {},
    deletedVendorIds: [],
    deletedMenuItemIds: [],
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
        partnerRejectionReasons:
          parsed.partnerRejectionReasons && typeof parsed.partnerRejectionReasons === "object"
            ? parsed.partnerRejectionReasons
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
        vendorRatings: Array.isArray(parsed.vendorRatings) ? parsed.vendorRatings : [],
        dishRatings: Array.isArray(parsed.dishRatings) ? parsed.dishRatings : [],
        vendorSettlements:
          parsed.vendorSettlements && typeof parsed.vendorSettlements === "object"
            ? parsed.vendorSettlements
            : {},
        vendorPayoutModes:
          parsed.vendorPayoutModes && typeof parsed.vendorPayoutModes === "object"
            ? parsed.vendorPayoutModes
            : {},
        vendorWalletEntries: Array.isArray(parsed.vendorWalletEntries)
          ? parsed.vendorWalletEntries
          : [],
        vendorPayouts: Array.isArray(parsed.vendorPayouts) ? parsed.vendorPayouts : [],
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
        courierTips: Array.isArray(parsed.courierTips) ? parsed.courierTips : [],
        courierPayouts: Array.isArray(parsed.courierPayouts) ? parsed.courierPayouts : [],
        courierCashSettlements: Array.isArray(parsed.courierCashSettlements)
          ? parsed.courierCashSettlements
          : [],
        vendorKitchenControls:
          parsed.vendorKitchenControls && typeof parsed.vendorKitchenControls === "object"
            ? parsed.vendorKitchenControls
            : {},
        blueGatePickups: Array.isArray(parsed.blueGatePickups) ? parsed.blueGatePickups : [],
        promoCodes: Array.isArray(parsed.promoCodes) ? parsed.promoCodes : [],
        marketingCampaigns: Array.isArray(parsed.marketingCampaigns)
          ? parsed.marketingCampaigns
          : [],
        savedDeliverySpots:
          parsed.savedDeliverySpots && typeof parsed.savedDeliverySpots === "object"
            ? parsed.savedDeliverySpots
            : {},
        referralCreditsPesewas:
          parsed.referralCreditsPesewas && typeof parsed.referralCreditsPesewas === "object"
            ? parsed.referralCreditsPesewas
            : {},
        redeemedReferrals:
          parsed.redeemedReferrals && typeof parsed.redeemedReferrals === "object"
            ? parsed.redeemedReferrals
            : {},
        pendingSignUpReferrals:
          parsed.pendingSignUpReferrals && typeof parsed.pendingSignUpReferrals === "object"
            ? parsed.pendingSignUpReferrals
            : {},
        pendingCourierBondPayments:
          parsed.pendingCourierBondPayments && typeof parsed.pendingCourierBondPayments === "object"
            ? parsed.pendingCourierBondPayments
            : {},
        customerWallets:
          parsed.customerWallets && typeof parsed.customerWallets === "object"
            ? parsed.customerWallets
            : {},
        customerWalletTransactions: Array.isArray(parsed.customerWalletTransactions)
          ? parsed.customerWalletTransactions
          : [],
        pendingCustomerWalletTopups:
          parsed.pendingCustomerWalletTopups &&
          typeof parsed.pendingCustomerWalletTopups === "object"
            ? parsed.pendingCustomerWalletTopups
            : {},
        vendorTechSurveys:
          parsed.vendorTechSurveys && typeof parsed.vendorTechSurveys === "object"
            ? parsed.vendorTechSurveys
            : {},
        deletedVendorIds: Array.isArray(parsed.deletedVendorIds) ? parsed.deletedVendorIds : [],
        deletedMenuItemIds: Array.isArray(parsed.deletedMenuItemIds)
          ? parsed.deletedMenuItemIds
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

let opsSnapshotHydrated = false;

function buildOpsSnapshotPayload(db: OpsDatabase): Json {
  const { orders: _orders, ...rest } = db;
  return JSON.parse(JSON.stringify(rest)) as Json;
}

async function persistOpsSnapshotSupabaseAsync(db: OpsDatabase): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  const payload = buildOpsSnapshotPayload(db);
  const { error } = await client
    .from("ops_state_snapshots")
    .upsert(
      { key: "primary", payload, updated_at: new Date().toISOString() },
      { onConflict: "key" },
    );
  if (error && !isSupabaseMissingTableError(error)) {
    console.error("[Chopify] Could not sync ops_state_snapshots:", error.message);
  }
}

function persistOpsSnapshotSupabase(db: OpsDatabase): void {
  void persistOpsSnapshotSupabaseAsync(db).catch(() => undefined);
}

async function hydrateOpsSnapshotSupabase(db: OpsDatabase): Promise<void> {
  if (opsSnapshotHydrated) return;
  const client = getSupabaseAdminClient();
  if (!client) return;
  try {
    const { data, error } = await client
      .from("ops_state_snapshots")
      .select("payload")
      .eq("key", "primary")
      .maybeSingle();
    if (error) {
      if (isSupabaseMissingTableError(error)) opsSnapshotHydrated = true;
      return;
    }
    opsSnapshotHydrated = true;
    const raw = data?.payload;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const parsed = raw as Partial<OpsDatabase>;
    if (parsed.settings && typeof parsed.settings === "object") {
      db.settings = { ...db.settings, ...parsed.settings };
    }
    if (Array.isArray(parsed.handoverPoints)) db.handoverPoints = parsed.handoverPoints;
    if (Array.isArray(parsed.smsAlerts)) db.smsAlerts = parsed.smsAlerts;
    if (Array.isArray(parsed.auditLog)) db.auditLog = parsed.auditLog;
    if (Array.isArray(parsed.incidents)) db.incidents = parsed.incidents;
    if (parsed.vendorRatesBps && typeof parsed.vendorRatesBps === "object") {
      db.vendorRatesBps = parsed.vendorRatesBps;
    }
    if (parsed.partnerStatuses && typeof parsed.partnerStatuses === "object") {
      db.partnerStatuses = parsed.partnerStatuses;
    }
    if (parsed.partnerRejectionReasons && typeof parsed.partnerRejectionReasons === "object") {
      db.partnerRejectionReasons = parsed.partnerRejectionReasons;
    }
    if (parsed.customerWallets && typeof parsed.customerWallets === "object") {
      db.customerWallets = parsed.customerWallets;
    }
    if (Array.isArray(parsed.customerWalletTransactions)) {
      db.customerWalletTransactions = parsed.customerWalletTransactions;
    }
    if (
      parsed.pendingCustomerWalletTopups &&
      typeof parsed.pendingCustomerWalletTopups === "object"
    ) {
      db.pendingCustomerWalletTopups = parsed.pendingCustomerWalletTopups;
    }
    if (Array.isArray(parsed.extraCouriers)) db.extraCouriers = parsed.extraCouriers;
    if (parsed.courierSecurity && typeof parsed.courierSecurity === "object") {
      db.courierSecurity = parsed.courierSecurity;
    }
    if (Array.isArray(parsed.courierBondLedger)) db.courierBondLedger = parsed.courierBondLedger;
    if (Array.isArray(parsed.courierRatings)) db.courierRatings = parsed.courierRatings;
    if (Array.isArray(parsed.vendorRatings)) db.vendorRatings = parsed.vendorRatings;
    if (Array.isArray(parsed.dishRatings)) db.dishRatings = parsed.dishRatings;
    if (parsed.vendorSettlements && typeof parsed.vendorSettlements === "object") {
      db.vendorSettlements = parsed.vendorSettlements;
    }
    if (parsed.vendorPayoutModes && typeof parsed.vendorPayoutModes === "object") {
      db.vendorPayoutModes = parsed.vendorPayoutModes;
    }
    if (Array.isArray(parsed.vendorWalletEntries)) {
      db.vendorWalletEntries = parsed.vendorWalletEntries;
    }
    if (Array.isArray(parsed.vendorPayouts)) db.vendorPayouts = parsed.vendorPayouts;
    if (Array.isArray(parsed.financialAdjustments)) {
      db.financialAdjustments = parsed.financialAdjustments;
    }
    if (Array.isArray(parsed.customMenuItems)) db.customMenuItems = parsed.customMenuItems;
    if (parsed.menuItemOverrides && typeof parsed.menuItemOverrides === "object") {
      db.menuItemOverrides = parsed.menuItemOverrides;
    }
    if (parsed.vendorMenuModes && typeof parsed.vendorMenuModes === "object") {
      db.vendorMenuModes = parsed.vendorMenuModes;
    }
    if (parsed.menuItemDays && typeof parsed.menuItemDays === "object") {
      db.menuItemDays = parsed.menuItemDays;
    }
    if (parsed.courierCreditLedgers && typeof parsed.courierCreditLedgers === "object") {
      db.courierCreditLedgers = parsed.courierCreditLedgers;
    }
    if (Array.isArray(parsed.accountDeletionRequests)) {
      db.accountDeletionRequests = parsed.accountDeletionRequests;
    }
    if (Array.isArray(parsed.courierTips)) db.courierTips = parsed.courierTips;
    if (Array.isArray(parsed.courierPayouts)) db.courierPayouts = parsed.courierPayouts;
    if (Array.isArray(parsed.courierCashSettlements)) {
      db.courierCashSettlements = parsed.courierCashSettlements;
    }
    if (parsed.vendorKitchenControls && typeof parsed.vendorKitchenControls === "object") {
      db.vendorKitchenControls = parsed.vendorKitchenControls;
    }
    if (Array.isArray(parsed.blueGatePickups)) db.blueGatePickups = parsed.blueGatePickups;
    if (Array.isArray(parsed.promoCodes)) db.promoCodes = parsed.promoCodes;
    if (Array.isArray(parsed.marketingCampaigns)) db.marketingCampaigns = parsed.marketingCampaigns;
    if (parsed.savedDeliverySpots && typeof parsed.savedDeliverySpots === "object") {
      db.savedDeliverySpots = parsed.savedDeliverySpots;
    }
    if (parsed.referralCreditsPesewas && typeof parsed.referralCreditsPesewas === "object") {
      db.referralCreditsPesewas = parsed.referralCreditsPesewas;
    }
    if (parsed.redeemedReferrals && typeof parsed.redeemedReferrals === "object") {
      db.redeemedReferrals = parsed.redeemedReferrals;
    }
    if (parsed.pendingSignUpReferrals && typeof parsed.pendingSignUpReferrals === "object") {
      db.pendingSignUpReferrals = parsed.pendingSignUpReferrals;
    }
    if (Array.isArray(parsed.deletedVendorIds)) db.deletedVendorIds = parsed.deletedVendorIds;
    if (Array.isArray(parsed.deletedMenuItemIds)) db.deletedMenuItemIds = parsed.deletedMenuItemIds;
  } catch {
    // Non-fatal hydration fallback
  }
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
  persistOpsSnapshotSupabase(db);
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
  await hydrateOpsSnapshotSupabase(db);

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

async function claimLiveOrderAtomically(
  order: ConnectedOrder,
  expectedUpdatedAt: string,
): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;
  const { data, error } = await client
    .from("chopgate_live_orders")
    .update(toLiveOrderRow(order))
    .eq("id", order.id)
    .in("status", ["placed", "accepted", "preparing", "ready"])
    .is("assigned_courier_id", null)
    .eq("updated_at", expectedUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error) throw liveOrderPersistenceError(error);
  if (!data) {
    throw new Error("This order was already claimed by another courier. Refresh to see open runs.");
  }
}

async function persistLiveOrderAfterServerSettlement(
  order: ConnectedOrder,
  expectedUpdatedAt: string,
): Promise<void> {
  const client = getPersistentOperationsClient();
  if (!client) return;
  try {
    await updateLiveOrder(order, expectedUpdatedAt);
  } catch {
    // If the Supabase payment RPC updated updated_at moments earlier, persist the
    // server-verified payment confirmation and vendor payout status cleanly.
    const { error } = await client
      .from("chopgate_live_orders")
      .update(toLiveOrderRow(order))
      .eq("id", order.id);
    if (error) throw liveOrderPersistenceError(error);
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
    const persistedOnSiteAt =
      typeof rawCourier["on_site_checked_in_at"] === "string"
        ? rawCourier["on_site_checked_in_at"]
        : undefined;
    const persistedOnSiteExpires =
      typeof rawCourier["on_site_expires_at"] === "string"
        ? rawCourier["on_site_expires_at"]
        : undefined;
    const onSiteCheckedInAt = persistedOnSiteAt ?? existing?.onSiteCheckedInAt;
    const onSiteExpiresAt = persistedOnSiteExpires ?? existing?.onSiteExpiresAt;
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
      ...(onSiteCheckedInAt ? { onSiteCheckedInAt } : {}),
      ...(onSiteExpiresAt ? { onSiteExpiresAt } : {}),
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

async function loadVendorAndDishRatings(db: OpsDatabase): Promise<void> {
  if (!hasSupabaseAdminConfig()) return;
  const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
  if (!url || !serviceRoleKey) return;
  const headers = new Headers({
    apikey: serviceRoleKey,
    Accept: "application/json",
  });
  if (!serviceRoleKey.startsWith("sb_secret_")) {
    headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  }
  try {
    const [vRes, dRes] = await Promise.all([
      fetch(
        `${url}/rest/v1/vendor_ratings?select=id,order_id,order_number,vendor_id,customer_account_id,customer_name,rating,comment,created_at&order=created_at.desc&limit=1000`,
        { headers },
      ),
      fetch(
        `${url}/rest/v1/dish_ratings?select=id,order_id,vendor_id,menu_item_id,menu_item_name,rating,created_at&order=created_at.desc&limit=2000`,
        { headers },
      ),
    ]);
    if (vRes.ok) {
      const rows = (await vRes.json()) as unknown;
      if (Array.isArray(rows)) {
        const byOrder = new Map<string, VendorRatingRecord>();
        for (const row of rows) {
          if (!isRecord(row)) continue;
          const rNum = Number(row["rating"]);
          if (!Number.isFinite(rNum) || rNum < 1 || rNum > 5) continue;
          const orderId = String(row["order_id"] ?? "");
          if (!orderId) continue;
          byOrder.set(orderId, {
            id: String(row["id"] ?? ""),
            orderId,
            orderNumber: String(row["order_number"] ?? ""),
            vendorId: String(row["vendor_id"] ?? ""),
            customerAccountId:
              typeof row["customer_account_id"] === "string" ? row["customer_account_id"] : null,
            customerName: String(row["customer_name"] ?? ""),
            rating: Math.round(rNum),
            comment: String(row["comment"] ?? ""),
            createdAt: String(row["created_at"] ?? new Date().toISOString()),
          });
        }
        for (const local of db.vendorRatings) {
          if (local.orderId && !byOrder.has(local.orderId)) {
            byOrder.set(local.orderId, local);
          }
        }
        db.vendorRatings = Array.from(byOrder.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
      }
    }
    if (dRes.ok) {
      const rows = (await dRes.json()) as unknown;
      if (Array.isArray(rows)) {
        const byKey = new Map<string, DishRatingRecord>();
        for (const row of rows) {
          if (!isRecord(row)) continue;
          const rNum = Number(row["rating"]);
          if (!Number.isFinite(rNum) || rNum < 1 || rNum > 5) continue;
          const orderId = String(row["order_id"] ?? "");
          const menuItemId = String(row["menu_item_id"] ?? "");
          if (!orderId || !menuItemId) continue;
          byKey.set(`${orderId}:${menuItemId}`, {
            id: String(row["id"] ?? ""),
            orderId,
            vendorId: String(row["vendor_id"] ?? ""),
            menuItemId,
            menuItemName: String(row["menu_item_name"] ?? ""),
            rating: Math.round(rNum),
            createdAt: String(row["created_at"] ?? new Date().toISOString()),
          });
        }
        for (const local of db.dishRatings) {
          const key = `${local.orderId}:${local.menuItemId}`;
          if (local.orderId && local.menuItemId && !byKey.has(key)) {
            byKey.set(key, local);
          }
        }
        db.dishRatings = Array.from(byKey.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
      }
    }
  } catch {
    // Gracefully fall back to local cache before v5 SQL migration is applied
  }
}

async function loadVendorWalletAndPayouts(db: OpsDatabase, vendorId?: string): Promise<void> {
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
    const vendorFilter = vendorId ? `&vendor_id=eq.${encodeURIComponent(vendorId)}` : "";
    const [eRes, pRes] = await Promise.all([
      fetch(
        `${url}/rest/v1/vendor_wallet_entries?select=id,vendor_id,order_id,order_number,payout_id,entry_type,gross_food_pesewas,commission_bps,commission_pesewas,net_amount_pesewas,platform_fee_pesewas,settles_at,reference,note,created_at${vendorFilter}&order=created_at.desc&limit=1000`,
        { headers },
      ),
      fetch(
        `${url}/rest/v1/vendor_payouts?select=id,vendor_id,reference,provider_reference,amount_pesewas,platform_transfer_fee_pesewas,fee_borne_by,destination_momo_number,destination_momo_name,destination_network,status,failure_reason,requested_at,processed_at,updated_at${vendorFilter}&order=requested_at.desc&limit=500`,
        { headers },
      ),
    ]);
    if (eRes.ok) {
      const rows = (await eRes.json()) as unknown;
      if (Array.isArray(rows)) {
        const mapped = new Map<string, VendorWalletEntry>();
        for (const row of rows) {
          if (!isRecord(row)) continue;
          const id = String(row["id"] ?? "");
          const entryVendorId = String(row["vendor_id"] ?? "");
          const entryType = String(row["entry_type"] ?? "");
          if (
            !id ||
            !entryVendorId ||
            (entryType !== "order_credit" &&
              entryType !== "payout_debit" &&
              entryType !== "payout_refund")
          ) {
            continue;
          }
          mapped.set(id, {
            id,
            vendorId: entryVendorId,
            orderId: typeof row["order_id"] === "string" ? row["order_id"] : null,
            orderNumber: String(row["order_number"] ?? ""),
            payoutId: typeof row["payout_id"] === "string" ? row["payout_id"] : null,
            entryType,
            grossFoodPesewas: Math.round(Number(row["gross_food_pesewas"] ?? 0)),
            commissionBps: Math.round(Number(row["commission_bps"] ?? 0)),
            commissionPesewas: Math.round(Number(row["commission_pesewas"] ?? 0)),
            netAmountPesewas: Math.round(Number(row["net_amount_pesewas"] ?? 0)),
            platformFeePesewas: Math.round(Number(row["platform_fee_pesewas"] ?? 0)),
            settlesAt: String(row["settles_at"] ?? new Date().toISOString()),
            reference: String(row["reference"] ?? ""),
            note: String(row["note"] ?? ""),
            createdAt: String(row["created_at"] ?? new Date().toISOString()),
          });
        }
        for (const local of db.vendorWalletEntries) {
          if ((!vendorId || local.vendorId !== vendorId) && !mapped.has(local.id)) {
            mapped.set(local.id, local);
          }
        }
        db.vendorWalletEntries = Array.from(mapped.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
      }
    }
    if (pRes.ok) {
      const rows = (await pRes.json()) as unknown;
      if (Array.isArray(rows)) {
        const mapped = new Map<string, VendorPayoutRecord>();
        for (const row of rows) {
          if (!isRecord(row)) continue;
          const id = String(row["id"] ?? "");
          const pVendorId = String(row["vendor_id"] ?? "");
          const status = String(row["status"] ?? "requested");
          if (
            !id ||
            !pVendorId ||
            !["requested", "processing", "paid", "failed", "cancelled"].includes(status)
          ) {
            continue;
          }
          mapped.set(id, {
            id,
            vendorId: pVendorId,
            reference: String(row["reference"] ?? ""),
            providerReference: String(row["provider_reference"] ?? ""),
            amountPesewas: Math.round(Number(row["amount_pesewas"] ?? 0)),
            platformTransferFeePesewas: Math.round(
              Number(row["platform_transfer_fee_pesewas"] ?? 0),
            ),
            feeBorneBy: "platform",
            destinationMomoNumber: String(row["destination_momo_number"] ?? ""),
            destinationMomoName: String(row["destination_momo_name"] ?? ""),
            destinationNetwork: normalizeMomoNetwork(row["destination_network"]),
            status: status as VendorPayoutRecord["status"],
            failureReason: String(row["failure_reason"] ?? ""),
            requestedAt: String(row["requested_at"] ?? new Date().toISOString()),
            processedAt: typeof row["processed_at"] === "string" ? row["processed_at"] : null,
            updatedAt: String(row["updated_at"] ?? new Date().toISOString()),
          });
        }
        for (const local of db.vendorPayouts) {
          if ((!vendorId || local.vendorId !== vendorId) && !mapped.has(local.id)) {
            mapped.set(local.id, local);
          }
        }
        db.vendorPayouts = Array.from(mapped.values()).sort((a, b) =>
          b.requestedAt.localeCompare(a.requestedAt),
        );
      }
    }
  } catch {
    // Gracefully fall back to local cache before v5 SQL wallet tables are applied
  }
}

function buildSupabaseRestAdminHeaders(extra?: Record<string, string>): Headers | null {
  const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
  if (!url || !serviceRoleKey) return null;
  const headers = new Headers({
    apikey: serviceRoleKey,
    Accept: "application/json",
    "Content-Type": "application/json",
    ...(extra ?? {}),
  });
  if (!serviceRoleKey.startsWith("sb_secret_")) {
    headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  }
  return headers;
}

async function persistVendorPayoutRowSupabase(payout: VendorPayoutRecord): Promise<boolean> {
  if (!hasSupabaseAdminConfig()) return false;
  const { url } = resolveSupabaseAdminEnv();
  const headers = buildSupabaseRestAdminHeaders({
    Prefer: "resolution=merge-duplicates,return=minimal",
  });
  if (!url || !headers) return false;
  try {
    const res = await fetch(`${url}/rest/v1/vendor_payouts?on_conflict=id`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: payout.id,
        vendor_id: payout.vendorId,
        reference: payout.reference,
        provider_reference: payout.providerReference || "",
        amount_pesewas: Math.round(payout.amountPesewas),
        platform_transfer_fee_pesewas: Math.round(payout.platformTransferFeePesewas || 0),
        fee_borne_by: "platform",
        destination_momo_number: payout.destinationMomoNumber,
        destination_momo_name: payout.destinationMomoName || "",
        destination_network: payout.destinationNetwork || "",
        status: payout.status,
        failure_reason: payout.failureReason || "",
        requested_at: payout.requestedAt,
        processed_at: payout.processedAt,
        updated_at: payout.updatedAt,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`[Chopify] vendor_payouts upsert failed (${res.status}): ${text}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[Chopify] vendor_payouts upsert error:", err);
    return false;
  }
}

async function updateVendorPayoutRowSupabase(payout: VendorPayoutRecord): Promise<boolean> {
  if (!hasSupabaseAdminConfig()) return false;
  const { url } = resolveSupabaseAdminEnv();
  const headers = buildSupabaseRestAdminHeaders({
    Prefer: "return=minimal",
  });
  if (!url || !headers) return false;
  try {
    const res = await fetch(
      `${url}/rest/v1/vendor_payouts?id=eq.${encodeURIComponent(payout.id)}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          status: payout.status,
          provider_reference: payout.providerReference || "",
          failure_reason: payout.failureReason || "",
          processed_at: payout.processedAt,
          updated_at: payout.updatedAt,
        }),
      },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`[Chopify] vendor_payouts patch failed (${res.status}): ${text}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[Chopify] vendor_payouts patch error:", err);
    return false;
  }
}

async function persistVendorWalletEntrySupabase(entry: VendorWalletEntry): Promise<boolean> {
  if (!hasSupabaseAdminConfig()) return false;
  const { url } = resolveSupabaseAdminEnv();
  const headers = buildSupabaseRestAdminHeaders({
    Prefer: "resolution=ignore-duplicates,return=minimal",
  });
  if (!url || !headers) return false;
  try {
    const res = await fetch(`${url}/rest/v1/vendor_wallet_entries`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: entry.id,
        vendor_id: entry.vendorId,
        order_id: entry.orderId,
        order_number: entry.orderNumber || "",
        payout_id: entry.payoutId,
        entry_type: entry.entryType,
        gross_food_pesewas: Math.round(entry.grossFoodPesewas || 0),
        commission_bps: Math.round(entry.commissionBps || 0),
        commission_pesewas: Math.round(entry.commissionPesewas || 0),
        net_amount_pesewas: Math.round(entry.netAmountPesewas),
        platform_fee_pesewas: Math.round(entry.platformFeePesewas || 0),
        settles_at: entry.settlesAt,
        reference: entry.reference || "",
        note: entry.note || "",
        created_at: entry.createdAt,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`[Chopify] vendor_wallet_entries insert failed (${res.status}): ${text}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[Chopify] vendor_wallet_entries insert error:", err);
    return false;
  }
}

async function reconcileVendorPayoutsAndOrphans(
  db: OpsDatabase,
  vendorId: string,
  vendorAccount?: AccountProfile,
): Promise<void> {
  const knownRefs = new Set<string>();
  for (const p of db.vendorPayouts) {
    if (p.vendorId !== vendorId) continue;
    if (p.reference) knownRefs.add(p.reference.trim());
    if (p.providerReference) knownRefs.add(p.providerReference.trim());
  }

  let mutated = false;
  const vendorRateBps = db.vendorRatesBps[vendorId] ?? 800;

  // 1) Recover orphaned orders stuck in vendorPayoutStatus="processing" with no vendor_payouts row
  const orphanedGroups = findOrphanedVendorWithdrawalGroups(
    db.orders,
    knownRefs,
    vendorId,
    Date.now(),
    60_000,
  ).slice(0, 3);

  for (const group of orphanedGroups) {
    let moolreStatus: "success" | "failed" | "pending" | "not_found" | "unverified" = "unverified";
    let providerRef = group.reference;
    if (isMoolreConfigured()) {
      try {
        const verified = await verifyMoolreTransaction(group.reference);
        moolreStatus = verified.status;
        if (verified.providerReference) providerRef = verified.providerReference;
      } catch {
        moolreStatus = "unverified";
      }
    } else {
      moolreStatus = "not_found";
    }

    if (moolreStatus === "unverified") {
      continue;
    }

    if (moolreStatus === "not_found" || moolreStatus === "failed") {
      // No transfer exists on Moolre (or Moolre confirmed failure): unlock orders immediately.
      for (const order of group.orders) {
        const prevUpdatedAt = order.updatedAt ?? order.createdAt;
        const revertIso = new Date().toISOString();
        order.vendorPayoutStatus = "failed";
        order.updatedAt = revertIso;
        mutated = true;
        if (hasSupabaseAdminConfig()) {
          await updateLiveOrder(order, prevUpdatedAt).catch(() => {});
        }
      }
      continue;
    }

    // Transfer actually succeeded or is pending on Moolre: restore its visible vendor_payouts record.
    let netTotal = 0;
    for (const order of group.orders) {
      const rate = order.commissionBpsSnapshot ?? vendorRateBps;
      netTotal += computeKorapayVendorSplit(order.foodTotalPesewas, rate).vendorNetPesewas;
    }
    const nowIso = new Date().toISOString();
    const mappedStatus: "paid" | "processing" = moolreStatus === "success" ? "paid" : "processing";
    const destPhone =
      group.orders[0]?.vendorPayoutDestination ||
      normalizeGhanaPhone(vendorAccount?.vendorProfile?.momoNumber || vendorAccount?.phone || "") ||
      "";
    const recoveredPayout: VendorPayoutRecord = {
      id: `vpay-${randomUUID()}`,
      vendorId,
      vendorName: vendorAccount?.vendorProfile?.shopName || vendorAccount?.fullName || "Vendor",
      reference: group.reference,
      providerReference: providerRef,
      amountPesewas: Math.max(100, netTotal),
      platformTransferFeePesewas: 0,
      feeBorneBy: "platform",
      destinationMomoNumber: destPhone,
      destinationMomoName:
        vendorAccount?.vendorProfile?.momoAccountName || vendorAccount?.fullName || "Vendor",
      destinationNetwork: normalizeMomoNetwork(vendorAccount?.vendorProfile?.momoNetwork),
      status: mappedStatus,
      failureReason: mappedStatus === "processing" ? "Waiting for Moolre final confirmation." : "",
      requestedAt: group.orders[0]?.updatedAt || nowIso,
      processedAt: mappedStatus === "paid" ? nowIso : null,
      updatedAt: nowIso,
    };
    db.vendorPayouts.unshift(recoveredPayout);
    knownRefs.add(group.reference);
    mutated = true;
    if (hasSupabaseAdminConfig()) {
      await persistVendorPayoutRowSupabase(recoveredPayout);
    }
    for (const order of group.orders) {
      const prevUpdatedAt = order.updatedAt ?? order.createdAt;
      order.vendorPayoutStatus = mappedStatus;
      order.vendorPayoutReference = providerRef || group.reference;
      order.updatedAt = nowIso;
      if (hasSupabaseAdminConfig()) {
        await updateLiveOrder(order, prevUpdatedAt).catch(() => {});
      }
    }
  }

  // 2) Refresh up to 3 processing vendor_payouts rows against Moolre status
  if (isMoolreConfigured()) {
    const pendingPayouts = db.vendorPayouts
      .filter((p) => p.vendorId === vendorId && p.status === "processing" && p.reference)
      .slice(0, 3);
    for (const p of pendingPayouts) {
      try {
        const verified = await verifyMoolreTransaction(p.reference);
        if (verified.status === "success" || verified.status === "failed") {
          const nextStatus: "paid" | "failed" = verified.status === "success" ? "paid" : "failed";
          const failureReason =
            nextStatus === "failed" ? "Transfer was declined or failed on Moolre." : "";
          applyVendorPayoutResolutionLocal(db, p, nextStatus, {
            providerReference: verified.providerReference || p.providerReference,
            reason: failureReason,
          });
          mutated = true;
          if (hasSupabaseAdminConfig()) {
            const rpcOk = await resolveVendorPayoutRpc({
              payoutId: p.id,
              nextStatus,
              providerReference: p.providerReference,
              reason: failureReason,
            })
              .then(() => true)
              .catch(() => false);
            if (!rpcOk) {
              await updateVendorPayoutRowSupabase(p);
            }
          }
          for (const order of db.orders) {
            if (
              order.vendorId === vendorId &&
              (order.vendorPayoutReference === p.reference ||
                (p.providerReference && order.vendorPayoutReference === p.providerReference))
            ) {
              const prevUpdatedAt = order.updatedAt ?? order.createdAt;
              order.vendorPayoutStatus = nextStatus;
              order.updatedAt = new Date().toISOString();
              if (hasSupabaseAdminConfig()) {
                await updateLiveOrder(order, prevUpdatedAt).catch(() => {});
              }
            }
          }
        }
      } catch {
        // Ignore transient status-check errors during dashboard load
      }
    }
  }

  if (mutated) {
    writeOpsDb(db);
  }
}

function creditVendorWalletForKorapayOrderLocal(
  db: OpsDatabase,
  order: ConnectedOrder,
  paidAtIso: string,
  rateBps: number,
  reference: string,
  settlesAtOverride?: string,
): { commissionPesewas: number; vendorNetPesewas: number; settlesAt: string } {
  const split = computeKorapayVendorSplit(order.foodTotalPesewas, rateBps);
  const settlesAt = settlesAtOverride || order.settlesAt || computeNextDaySettlementIso(paidAtIso);
  const alreadyCredited = db.vendorWalletEntries.some(
    (entry) =>
      entry.vendorId === order.vendorId &&
      entry.orderId === order.id &&
      entry.entryType === "order_credit",
  );
  if (!alreadyCredited) {
    db.vendorWalletEntries.unshift({
      id: `vw-${randomUUID().replace(/-/g, "")}`,
      vendorId: order.vendorId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      payoutId: null,
      entryType: "order_credit",
      grossFoodPesewas: split.grossFoodPesewas,
      commissionBps: split.commissionBps,
      commissionPesewas: split.commissionPesewas,
      netAmountPesewas: split.vendorNetPesewas,
      platformFeePesewas: 0,
      settlesAt,
      reference,
      note: `Paid food order ${order.orderNumber} (${(split.commissionBps / 100).toFixed(0)}% commission retained; transfer fees covered by platform)`,
      createdAt: paidAtIso,
    });
  }
  return {
    commissionPesewas: split.commissionPesewas,
    vendorNetPesewas: split.vendorNetPesewas,
    settlesAt,
  };
}

function computeAdminVendorWalletOverview(db: OpsDatabase): AdminVendorWalletOverview {
  let totalRetainedCommissionPesewas = 0;
  let totalVendorNetCreditedPesewas = 0;
  for (const entry of db.vendorWalletEntries) {
    if (entry.entryType === "order_credit") {
      totalRetainedCommissionPesewas += Math.max(0, entry.commissionPesewas);
      totalVendorNetCreditedPesewas += Math.max(0, entry.netAmountPesewas);
    }
  }
  let totalPlatformTransferFeesPesewas = 0;
  let totalPaidOutPesewas = 0;
  let pendingPayoutsCount = 0;
  let pendingPayoutsPesewas = 0;
  for (const payout of db.vendorPayouts) {
    if (payout.status === "paid") {
      totalPaidOutPesewas += Math.max(0, payout.amountPesewas);
      totalPlatformTransferFeesPesewas += Math.max(0, payout.platformTransferFeePesewas);
    } else if (payout.status === "requested" || payout.status === "processing") {
      pendingPayoutsCount += 1;
      pendingPayoutsPesewas += Math.max(0, payout.amountPesewas);
    }
  }
  return {
    totalRetainedCommissionPesewas,
    totalVendorNetCreditedPesewas,
    totalPlatformTransferFeesPesewas,
    netPlatformCommissionAfterFeesPesewas:
      totalRetainedCommissionPesewas - totalPlatformTransferFeesPesewas,
    totalPaidOutPesewas,
    pendingPayoutsCount,
    pendingPayoutsPesewas,
  };
}

async function persistVendorAndDishRatingsToSupabase(
  vendorRecord: VendorRatingRecord,
  dishRecords: DishRatingRecord[],
): Promise<void> {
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
  const vRes = await fetch(`${url}/rest/v1/vendor_ratings`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      order_id: vendorRecord.orderId,
      order_number: vendorRecord.orderNumber,
      vendor_id: vendorRecord.vendorId,
      customer_account_id: vendorRecord.customerAccountId,
      customer_name: vendorRecord.customerName,
      rating: vendorRecord.rating,
      comment: vendorRecord.comment,
      created_at: vendorRecord.createdAt,
    }),
  });
  if (!vRes.ok && vRes.status !== 404) {
    const text = await vRes.text();
    if (vRes.status === 409 || text.includes("23505")) {
      throw new Error("You have already rated this kitchen for this order.");
    }
    if (text.includes("PGRST205") || text.includes("42P01") || text.includes("vendor_ratings")) {
      return;
    }
  }
  if (dishRecords.length > 0) {
    const dRes = await fetch(`${url}/rest/v1/dish_ratings`, {
      method: "POST",
      headers,
      body: JSON.stringify(
        dishRecords.map((d) => ({
          order_id: d.orderId,
          vendor_id: d.vendorId,
          menu_item_id: d.menuItemId,
          menu_item_name: d.menuItemName,
          rating: d.rating,
          created_at: d.createdAt,
        })),
      ),
    });
    if (!dRes.ok && dRes.status !== 404 && dRes.status !== 409) {
      const text = await dRes.text();
      if (text.includes("PGRST205") || text.includes("42P01") || text.includes("dish_ratings")) {
        return;
      }
    }
  }
}

function formatReviewerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Customer";
  if (parts.length === 1) return parts[0]!;
  return `${parts[0]!} ${parts[parts.length - 1]!.charAt(0).toUpperCase()}.`;
}

function buildPublicRatingSummaries(db: OpsDatabase): {
  vendorRatings: Record<string, VendorRatingSummary>;
  dishRatings: Record<string, DishRatingSummary>;
} {
  const byVendor = new Map<string, VendorRatingRecord[]>();
  for (const rec of db.vendorRatings) {
    if (!rec.vendorId) continue;
    const list = byVendor.get(rec.vendorId);
    if (list) list.push(rec);
    else byVendor.set(rec.vendorId, [rec]);
  }
  const vendorRatings: Record<string, VendorRatingSummary> = {};
  for (const [vendorId, list] of byVendor.entries()) {
    const stats = aggregateVendorRating(list, vendorId);
    if (stats.average == null || stats.count === 0) continue;
    const sorted = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const recentReviews: PublicVendorReview[] = sorted.slice(0, 8).map((r) => ({
      id: r.id,
      customerName: formatReviewerName(r.customerName),
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt,
    }));
    vendorRatings[vendorId] = {
      average: stats.average,
      count: stats.count,
      recentReviews,
    };
  }
  return {
    vendorRatings,
    dishRatings: aggregateDishRatings(db.dishRatings),
  };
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
    on_site_checked_in_at: security.onSiteCheckedInAt ?? null,
    on_site_expires_at: security.onSiteExpiresAt ?? null,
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
  if (db.auditLog.length > 1000) {
    db.auditLog = db.auditLog.slice(0, 1000);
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
    lowBondAlertThresholdPesewas:
      existing?.lowBondAlertThresholdPesewas ?? DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS,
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
  if (!isCourierFullyVerified({ status: courier.status, livenessStatus: sec.livenessStatus })) {
    return false;
  }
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
        courierTier: resolveCourierTier(a.courierProfile),
        ...(a.courierProfile?.assignedInstitutionId
          ? { assignedInstitutionId: a.courierProfile.assignedInstitutionId }
          : {}),
        ...(a.courierProfile?.assignedInstitutionName
          ? { assignedInstitutionName: a.courierProfile.assignedInstitutionName }
          : {}),
        ...(a.courierProfile?.assignedGateIds?.length
          ? { assignedGateIds: a.courierProfile.assignedGateIds }
          : {}),
        ...(a.courierProfile?.institutionAccessNote
          ? { institutionAccessNote: a.courierProfile.institutionAccessNote }
          : {}),
        ...(a.courierProfile?.operatingZones?.length
          ? { operatingZones: a.courierProfile.operatingZones }
          : {}),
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
        ...(sec.onSiteCheckedInAt ? { onSiteCheckedInAt: sec.onSiteCheckedInAt } : {}),
        ...(sec.onSiteExpiresAt ? { onSiteExpiresAt: sec.onSiteExpiresAt } : {}),
        isOnSiteToday: isOnSiteCheckInActive(sec.onSiteExpiresAt),
        ratingAverage: ratingStats.average,
        ratingCount: ratingStats.count,
        status: toCourierStatus(db.partnerStatuses[a.id], "pending"),
        ...(db.partnerRejectionReasons?.[a.id]
          ? { rejectionReason: db.partnerRejectionReasons[a.id] }
          : {}),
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
      ...(sec.onSiteCheckedInAt ? { onSiteCheckedInAt: sec.onSiteCheckedInAt } : {}),
      ...(sec.onSiteExpiresAt ? { onSiteExpiresAt: sec.onSiteExpiresAt } : {}),
      isOnSiteToday: isOnSiteCheckInActive(sec.onSiteExpiresAt),
      ratingAverage: ratingStats.average,
      ratingCount: ratingStats.count,
      status: toCourierStatus(db.partnerStatuses[c.id], c.status),
      ...(db.partnerRejectionReasons?.[c.id]
        ? { rejectionReason: db.partnerRejectionReasons[c.id] }
        : {}),
    };
  });

  const seenPhones = new Set(authCouriers.map((c) => c.phone).filter(Boolean));
  return [...authCouriers, ...extra.filter((c) => !c.phone || !seenPhones.has(c.phone))];
}

function getMergedVendors(
  db: OpsDatabase,
  accounts: AccountProfile[],
  options?: { includeCourierFields?: boolean; includeAdminFields?: boolean },
): RegisteredVendorSummary[] {
  const deletedSet = new Set(db.deletedVendorIds);
  const controlsMap = db.vendorKitchenControls ?? {};
  return accounts
    .filter(
      (a) =>
        a.role === "vendor" &&
        !a.phone.startsWith("DEL_") &&
        a.fullName !== "Deleted Account" &&
        !deletedSet.has(a.id),
    )
    .map<RegisteredVendorSummary>((a) => {
      const ratingStats = aggregateVendorRating(db.vendorRatings, a.id);
      const ctrl = controlsMap[a.id];
      return {
        id: a.id,
        name: a.vendorProfile?.shopName || a.fullName || "New Partner Kitchen",
        ownerName: a.fullName || "Vendor Owner",
        phone: a.phone,
        momoNumber: a.vendorProfile?.momoNumber || a.phone,
        momoAccountName: a.vendorProfile?.momoAccountName || a.fullName || "",
        momoNetwork: normalizeMomoNetwork(a.vendorProfile?.momoNetwork),
        payoutMode: normalizeVendorPayoutMode(
          db.vendorPayoutModes[a.id] ?? a.vendorProfile?.payoutMode,
        ),
        cuisine: a.vendorProfile?.cuisine || "Ghanaian local",
        shopAddress: a.vendorProfile?.shopAddress || "Location pending",
        shopLat: a.vendorProfile?.shopLat ?? null,
        shopLng: a.vendorProfile?.shopLng ?? null,
        menuMode: a.vendorProfile?.menuMode ?? "daily",
        hygieneCertNumber: a.vendorProfile?.hygieneCertNumber || "Pending",
        hygieneCertExpiry: a.vendorProfile?.hygieneCertExpiry || "",
        commissionBps:
          db.vendorRatesBps[a.id] ??
          db.settings.defaultVendorCommissionBps ??
          DEFAULT_VENDOR_COMMISSION_BPS,
        ratingAverage: ratingStats.average,
        ratingCount: ratingStats.count,
        status:
          (db.partnerStatuses[a.id] as "active" | "paused" | "pending") ??
          (a.profileCompleted ? "active" : "pending"),
        ...(db.partnerRejectionReasons?.[a.id]
          ? { rejectionReason: db.partnerRejectionReasons[a.id] }
          : {}),
        source: "signup",
        prepMinutes: ctrl?.prepMinutes ?? 25,
        busyMode: Boolean(ctrl?.busyMode),
        ordersPaused: Boolean(ctrl?.ordersPaused),
        holidayMode: Boolean(ctrl?.holidayMode),
        ...(ctrl?.holidayUntil ? { holidayUntil: ctrl.holidayUntil } : {}),
        ...(options?.includeCourierFields || options?.includeAdminFields
          ? {
              ...(ctrl?.landmarkNote ? { landmarkNote: ctrl.landmarkNote } : {}),
              ...(ctrl?.handoverInstructions
                ? { handoverInstructions: ctrl.handoverInstructions }
                : {}),
            }
          : {}),
        ...(options?.includeAdminFields
          ? {
              minOrderPesewas: ctrl?.minOrderPesewas ?? 0,
              defaultPackagingFeePesewas: ctrl?.defaultPackagingFeePesewas ?? 0,
              maxActiveOrders: ctrl?.maxActiveOrders ?? null,
              maxPlatesPerBatch: ctrl?.maxPlatesPerBatch ?? null,
              activePromosCount: (ctrl?.promos ?? []).filter((p) => p.active).length,
              activeAddonsCount: (ctrl?.addons ?? []).filter((x) => x.active).length,
              staffCount: (ctrl?.staffMembers ?? []).length,
              autoPauseMinutes: ctrl?.autoPauseMinutes ?? null,
              compactReceiptMode: ctrl?.compactReceiptMode ?? "a6",
              ...(ctrl?.hygieneCertUrl && isSafeVendorMediaUrl(ctrl.hygieneCertUrl)
                ? { hygieneCertUrl: ctrl.hygieneCertUrl }
                : {}),
            }
          : {}),
      };
    });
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
  const promoAndReferralSubsidyPesewas = activeOrders.reduce(
    (sum, o) => sum + (o.discountPesewas ?? 0) + (o.referralCreditUsedPesewas ?? 0),
    0,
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
    promoAndReferralSubsidyPesewas,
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

function buildPublicVendorShopMeta(
  db: OpsDatabase,
  vendors: RegisteredVendorSummary[],
): Record<string, PublicVendorShopMeta> {
  const controlsMap = db.vendorKitchenControls ?? {};
  const result: Record<string, PublicVendorShopMeta> = {};
  for (const v of vendors) {
    const ctrl = controlsMap[v.id];
    if (v.status !== "active" && !ctrl?.bannerUrl && !ctrl?.logoUrl) continue;
    result[v.id] = {
      ...(ctrl?.bannerUrl && isSafeVendorMediaUrl(ctrl.bannerUrl)
        ? { bannerUrl: ctrl.bannerUrl }
        : {}),
      ...(ctrl?.logoUrl && isSafeVendorMediaUrl(ctrl.logoUrl) ? { logoUrl: ctrl.logoUrl } : {}),
      prepMinutes: ctrl?.prepMinutes ?? 25,
      busyMode: Boolean(ctrl?.busyMode),
      ordersPaused: Boolean(ctrl?.ordersPaused),
      holidayMode: Boolean(ctrl?.holidayMode),
      ...(ctrl?.holidayUntil ? { holidayUntil: ctrl.holidayUntil } : {}),
      operatingDays: ctrl?.operatingDays ?? ["mon", "tue", "wed", "thu", "fri", "sat"],
      ...(ctrl?.breakHours ? { breakHours: ctrl.breakHours } : {}),
      featuredItemIds: ctrl?.featuredItemIds ?? [],
      mealPeriods: ctrl?.mealPeriods ?? {},
      addons: (ctrl?.addons ?? []).filter((a) => a.active),
      promos: (ctrl?.promos ?? []).filter((p) => p.active),
      reviewReplies: ctrl?.reviewReplies ?? {},
      defaultPackagingFeePesewas: ctrl?.defaultPackagingFeePesewas ?? 0,
      minOrderPesewas: ctrl?.minOrderPesewas ?? 0,
    };
  }
  return result;
}

export async function getPublicOpsConfig(): Promise<PublicOpsConfig> {
  const db = readOpsDb();
  await Promise.all([loadLiveOrders(db), loadVendorAndDishRatings(db)]);
  const accounts = await listRegisteredAccountsInternal();
  const vendors = getMergedVendors(db, accounts);
  const outsideBreakOrdersToday = getTodayOutsideBreakOrders(db).length;
  const { vendorRatings, dishRatings } = buildPublicRatingSummaries(db);
  return {
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((hp) => hp.active),
    pausedVendorIds: vendors
      .filter((v) => v.status !== "active" || v.ordersPaused || v.holidayMode)
      .map((v) => v.id),
    extraVendors: vendors.filter((v) => v.source === "signup" && v.status === "active"),
    vendorShopMeta: buildPublicVendorShopMeta(db, vendors),
    vendorRatings,
    dishRatings,
    korapayConfigured: isMoolreConfigured(),
    outsideBreakOrdersToday,
    outsideBreakFeePesewas: outsideBreakDeliveryFeePesewas(outsideBreakOrdersToday + 1),
  };
}

export async function placeConnectedOrderAndNotify(
  token: string | null | undefined,
  input: {
    vendorId: string;
    items: Array<{
      id: string;
      name?: string;
      quantity: number;
      price_pesewas?: number;
      isCustom?: boolean;
    }>;
    paymentMode: "momo" | "cash";
    paymentProvider?: OrderPaymentProvider;
    deliveryFeePaymentMode?: "moolre" | "cash_on_delivery";
    paymentScreenshotUrl?: string;
    momoPaymentReference?: string;
    notes: string;
    deliveryType: "handover_point" | "office";
    dispatchTier?: "institutional_two_tier" | "direct_outside" | "direct_one_tier";
    institutionId?: string | null;
    institutionName?: string;
    gateId?: string | null;
    gateName?: string;
    customerLat?: number | null;
    customerLng?: number | null;
    customerPlaceId?: string;
    handoverPointId?: string | null;
    officeAddress?: string;
    deliveryContactPhone?: string;
    deliveryWindow?: "break" | "outside_break";
    requestedDeliveryTime?: string;
    customerName?: string;
    orderNumber?: string;
    handoverCode?: string;
    promoCode?: string;
    applyReferralCredit?: boolean;
  },
): Promise<{
  order: ConnectedOrder;
  smsAlert: SmsDispatchAlert;
}> {
  const db = readOpsDb();
  if (input.paymentProvider === "wallet") {
    await hydrateOpsSnapshotSupabase(db);
  }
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
  if (!caller || !caller.account) {
    throw new Error("Sign in to place an order.");
  }
  const customerName = caller.account.fullName?.trim() || "Customer";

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

  let hasCustomOrderItem = false;
  let customOrderBudgetPesewas = 0;

  for (const line of input.items) {
    if (line.isCustom === true || line.id.startsWith("custom-")) {
      const checked = validateCustomOrderRequest({
        description: line.name ?? "",
        quantity: Number(line.quantity),
        estimatedBudgetPesewas: Number(line.price_pesewas ?? 0),
      });
      if (!checked.ok) {
        throw new Error(checked.reason);
      }
      hasCustomOrderItem = true;
      customOrderBudgetPesewas += checked.estimatedBudgetPesewas * checked.quantity;
      foodTotalPesewas += checked.estimatedBudgetPesewas * checked.quantity;
      resolvedItems.push({
        id: `custom-${randomUUID().slice(0, 8)}`,
        name: `Custom: ${checked.description}`,
        quantity: checked.quantity,
        price_pesewas: checked.estimatedBudgetPesewas,
        isCustom: true,
      });
      continue;
    }

    const qty = Number(line.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new Error("Each item quantity must be between 1 and 20.");
    }
    const customItem = db.customMenuItems.find(
      (m) => m.id === line.id && m.vendor_id === input.vendorId,
    );
    const dbItem = supabaseMenuItems.find(
      (m) => m.id === line.id && m.vendor_id === input.vendorId,
    );
    const knownItem = customItem ?? dbItem;
    if (!knownItem) {
      throw new Error("One of the selected menu items is unavailable from this vendor.");
    }
    const override = db.menuItemOverrides[line.id];
    const vendorControls = db.vendorKitchenControls[input.vendorId];
    const isSoldOutToday = vendorControls?.soldOutItemIds?.includes(line.id) ?? false;
    const isAvailable = (override?.available ?? knownItem.available) && !isSoldOutToday;
    if (!isAvailable) {
      throw new Error(`${knownItem.name} is currently sold out.`);
    }
    const itemName = knownItem.name;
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
    const unitPrice = override?.price_pesewas ?? knownItem.price_pesewas;
    if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
      throw new Error(`Invalid server price configured for ${itemName}.`);
    }
    foodTotalPesewas += unitPrice * qty;
    resolvedItems.push({
      id: knownItem.id,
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
    if (vendorMatch.status === "pending") {
      throw new Error(`${vendorMatch.name} is awaiting Admin approval before accepting orders.`);
    }
    throw new Error(`${vendorMatch.name} is currently paused for this lunch slot.`);
  }
  const activeVendorControls = db.vendorKitchenControls[input.vendorId];
  if (activeVendorControls?.ordersPaused) {
    throw new Error(
      `${vendorMatch?.name ?? "This kitchen"} has temporarily paused new orders. Please try again shortly.`,
    );
  }
  if (activeVendorControls?.maxPlatesPerBatch && activeVendorControls.maxPlatesPerBatch > 0) {
    const todayKeyPrefix = new Date().toISOString().slice(0, 10);
    const activePlatesToday = db.orders
      .filter(
        (o) =>
          o.vendorId === input.vendorId &&
          o.status !== "cancelled" &&
          (o.createdAt || "").startsWith(todayKeyPrefix),
      )
      .reduce(
        (sum, o) => sum + (o.items ?? []).reduce((s, it) => s + Math.max(1, it.quantity), 0),
        0,
      );
    const orderPlates = resolvedItems.reduce((s, it) => s + Math.max(1, it.quantity), 0);
    if (activePlatesToday + orderPlates > activeVendorControls.maxPlatesPerBatch) {
      throw new Error(
        `${vendorMatch?.name ?? "This kitchen"} has reached its lunch batch cap of ${activeVendorControls.maxPlatesPerBatch} plates.`,
      );
    }
  }
  const vendorName = vendorMatch?.name ?? input.vendorId;
  const commissionBpsSnapshot =
    vendorMatch?.commissionBps ??
    db.settings.defaultVendorCommissionBps ??
    DEFAULT_VENDOR_COMMISSION_BPS;
  const orderNumber = `CH-${randomInt(1000, 9999)}-${randomBytes(1).toString("hex").toUpperCase()}`;
  const handoverCode = String(randomInt(0, 10000)).padStart(4, "0");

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

  // Resolve institutional 2-tier vs direct outside 1-tier dispatch.
  const coordsMatch =
    typeof input.customerLat === "number" &&
    typeof input.customerLng === "number" &&
    Number.isFinite(input.customerLat) &&
    Number.isFinite(input.customerLng)
      ? detectInstitutionFromCoords(input.customerLat, input.customerLng)
      : null;
  const matchedInside = coordsMatch?.inside ? coordsMatch : null;
  const explicitInstitution = getInstitutionById(input.institutionId);
  const resolvedDispatchTier: "institutional_two_tier" | "direct_outside" =
    input.dispatchTier === "direct_outside"
      ? "direct_outside"
      : input.dispatchTier === "institutional_two_tier" || explicitInstitution || matchedInside
        ? "institutional_two_tier"
        : coordsMatch && !coordsMatch.inside
          ? "direct_outside"
          : "institutional_two_tier";
  const resolvedInstitution =
    resolvedDispatchTier === "institutional_two_tier"
      ? (explicitInstitution ?? matchedInside?.institution ?? null)
      : null;
  const resolvedGate = resolvedInstitution
    ? (getGateById(resolvedInstitution.id, input.gateId) ??
      matchedInside?.nearestGate ??
      resolvedInstitution.gates[0] ??
      null)
    : null;

  const outsideBreakPoolAfterAdd =
    deliveryWindow === "outside_break" ? getTodayOutsideBreakOrders(db).length + 1 : 0;
  const configuredOutsideFee =
    db.settings.outsideDeliveryFeePesewas ?? DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS;
  const vendorOriginCoords = toValidLatLng(vendorMatch?.shopLat, vendorMatch?.shopLng) ?? {
    lat: 5.5602,
    lng: -0.1818,
  };
  const customerDropCoords = toValidLatLng(input.customerLat, input.customerLng);
  const distancePricedOutsideFee =
    resolvedDispatchTier === "direct_outside" && customerDropCoords
      ? calculateDistanceDeliveryFeePesewas({
          origin: vendorOriginCoords,
          destination: customerDropCoords,
          presetId: DEFAULT_DISTANCE_PRICING_PRESET_ID,
        }).feePesewas
      : configuredOutsideFee;
  const orderDeliveryFeePesewas =
    resolvedDispatchTier === "direct_outside"
      ? distancePricedOutsideFee
      : resolvedInstitution && input.deliveryType === "office"
        ? configuredOutsideFee
        : deliveryWindow === "outside_break"
          ? outsideBreakDeliveryFeePesewas(outsideBreakPoolAfterAdd)
          : db.settings.deliveryFeePesewas;

  const courierCommissionBpsSnapshot = clampCourierCommissionBps(
    db.settings.courierCommissionBps ?? DEFAULT_COURIER_COMMISSION_BPS,
  );
  const deliverySplit = computeTwoTierDeliverySplit({
    dispatchTier:
      resolvedDispatchTier === "direct_outside" ? "direct_one_tier" : "institutional_two_tier",
    totalDeliveryFeePesewas: orderDeliveryFeePesewas,
    deliveryWindow,
    courierCommissionBps: courierCommissionBpsSnapshot,
    footBreakFeePesewas:
      db.settings.footCourierBreakFeePesewas ?? DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS,
    footOffBreakFeePesewas:
      db.settings.footCourierOffBreakFeePesewas ?? DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS,
  });

  const cleanedScreenshot = input.paymentScreenshotUrl?.trim() || "";
  if (cleanedScreenshot && !isSafePaymentScreenshotUrl(cleanedScreenshot)) {
    throw new Error(
      "Payment screenshot must be a valid HTTPS image or compressed JPG/PNG/WebP photo.",
    );
  }
  const cleanedMomoRef = (input.momoPaymentReference ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);

  const customerAccountId = caller?.account?.id ?? "";
  let appliedPromoCode = "";
  let promoDiscountPesewas = 0;
  let referralCreditUsedPesewas = 0;
  let awardedReferrerId = "";
  const rawPromoInput = normalizePromoCode(input.promoCode ?? "");

  const alreadyReferred = Boolean(customerAccountId && db.redeemedReferrals[customerAccountId]);
  const previousOrderCount = customerAccountId
    ? db.orders.filter((o) => o.customerAccountId === customerAccountId && o.status !== "cancelled")
        .length
    : 0;
  const pendingRef = customerAccountId ? db.pendingSignUpReferrals[customerAccountId] : undefined;

  let validatedPromo: { record: PromoCodeRecord; discountPesewas: number } | null = null;
  if (rawPromoInput) {
    const matchedPromo = db.promoCodes.find((p) => p.code === rawPromoInput);
    if (!matchedPromo) {
      if (isReferralCodeFormat(rawPromoInput)) {
        throw new Error(
          "Colleague referral codes are entered during sign-up, not at checkout. Enter a promo code here instead.",
        );
      }
      throw new Error("Promo code not found.");
    }
    if (
      hasCustomerUsedPromo({
        promo: matchedPromo,
        customerAccountId,
        customerPhone: normalizedContactPhone,
        orders: db.orders,
      })
    ) {
      throw new Error("You have already used this promo code.");
    }
    const checked = validateAndCalculatePromoDiscount({
      promo: matchedPromo,
      foodTotalPesewas,
    });
    if (!checked.ok) {
      throw new Error(checked.message);
    }
    validatedPromo = { record: matchedPromo, discountPesewas: checked.discountPesewas };
  }

  const availableCredit = customerAccountId
    ? Math.max(0, Math.round(db.referralCreditsPesewas[customerAccountId] ?? 0))
    : 0;

  const welcomeEligible =
    pendingRef && !alreadyReferred && previousOrderCount === 0
      ? { code: pendingRef.code, rewardPesewas: REFERRAL_REWARD_PESEWAS }
      : null;

  const chosenDiscount = selectSingleOrderDiscount({
    foodTotalPesewas,
    promo: validatedPromo
      ? { code: validatedPromo.record.code, discountPesewas: validatedPromo.discountPesewas }
      : null,
    useReferralCredit: Boolean(input.applyReferralCredit),
    availableCreditPesewas: availableCredit,
    welcomeReferral: welcomeEligible,
  });

  if (chosenDiscount.kind === "promo" && validatedPromo) {
    appliedPromoCode = chosenDiscount.code;
    promoDiscountPesewas = chosenDiscount.discountPesewas;
    validatedPromo.record.usesCount += 1;
    if (customerAccountId) {
      const ids = Array.isArray(validatedPromo.record.redeemedByAccountIds)
        ? validatedPromo.record.redeemedByAccountIds
        : [];
      if (!ids.includes(customerAccountId)) {
        validatedPromo.record.redeemedByAccountIds = [...ids, customerAccountId];
      }
    }
    if (normalizedContactPhone) {
      const phones = Array.isArray(validatedPromo.record.redeemedByPhones)
        ? validatedPromo.record.redeemedByPhones
        : [];
      if (!phones.includes(normalizedContactPhone)) {
        validatedPromo.record.redeemedByPhones = [...phones, normalizedContactPhone];
      }
    }
  } else if (chosenDiscount.kind === "welcome_referral" && pendingRef) {
    appliedPromoCode = chosenDiscount.code;
    promoDiscountPesewas = chosenDiscount.discountPesewas;
    awardedReferrerId = pendingRef.referrerId;
    db.redeemedReferrals[customerAccountId] = pendingRef.referrerId;
    delete db.pendingSignUpReferrals[customerAccountId];
    db.referralCreditsPesewas[pendingRef.referrerId] =
      (db.referralCreditsPesewas[pendingRef.referrerId] ?? 0) + REFERRAL_REWARD_PESEWAS;
  } else if (chosenDiscount.kind === "referral_credit" && customerAccountId) {
    referralCreditUsedPesewas = chosenDiscount.referralCreditUsedPesewas;
    db.referralCreditsPesewas[customerAccountId] = Math.max(
      0,
      availableCredit - referralCreditUsedPesewas,
    );
  }

  const nowIso = new Date().toISOString();
  const isCustomerWalletPayment = !hasCustomOrderItem && input.paymentProvider === "wallet";
  let customerWalletDebitRef: string | null = null;
  if (isCustomerWalletPayment) {
    if (!customerAccountId) {
      throw new Error("Sign in to pay with your Chopify Wallet.");
    }
    const walletFoodPayablePesewas = Math.max(
      0,
      foodTotalPesewas - promoDiscountPesewas - referralCreditUsedPesewas,
    );
    const walletTotalChargePesewas = walletFoodPayablePesewas + orderDeliveryFeePesewas;
    const debitRes = applyCustomerWalletDebit({
      currentBalancePesewas: db.customerWallets[customerAccountId] ?? 0,
      existingTransactions: db.customerWalletTransactions,
      accountId: customerAccountId,
      amountPesewas: walletTotalChargePesewas,
      reference: orderNumber,
      type: "order_payment",
      description: `Order ${orderNumber} · ${vendorName} (food + delivery)`,
      nowIso,
      idFactory: () => `cwtx-${randomUUID()}`,
    });
    if (!debitRes.ok) {
      throw new Error(debitRes.reason);
    }
    db.customerWallets[customerAccountId] = debitRes.nextBalancePesewas;
    if (debitRes.transaction) {
      db.customerWalletTransactions.unshift(debitRes.transaction);
      if (db.customerWalletTransactions.length > 2000) {
        db.customerWalletTransactions = db.customerWalletTransactions.slice(0, 2000);
      }
    }
    customerWalletDebitRef = `WALLET-${orderNumber}`;
  }

  const order: ConnectedOrder = {
    id: `ord-${randomUUID()}`,
    orderNumber,
    vendorId: input.vendorId,
    vendorName,
    customerAccountId: caller?.account?.id ?? null,
    customerName,
    customerPhone: normalizedContactPhone,
    deliveryType: input.deliveryType,
    dispatchTier: resolvedDispatchTier,
    institutionId: resolvedInstitution?.id ?? null,
    ...(resolvedInstitution ? { institutionName: resolvedInstitution.name } : {}),
    gateId: resolvedGate?.id ?? null,
    ...(resolvedGate ? { gateName: resolvedGate.name } : {}),
    ...(resolvedDispatchTier === "institutional_two_tier"
      ? { handoffStage: "vendor_to_gate" as const }
      : {}),
    outsideRiderGrossPesewas: deliverySplit.outsideRiderGrossPesewas,
    footCourierGrossPesewas: deliverySplit.footCourierGrossPesewas,
    courierCommissionBpsSnapshot,
    ...(typeof vendorMatch?.shopLat === "number" && Number.isFinite(vendorMatch.shopLat)
      ? { vendorLat: vendorMatch.shopLat }
      : {}),
    ...(typeof vendorMatch?.shopLng === "number" && Number.isFinite(vendorMatch.shopLng)
      ? { vendorLng: vendorMatch.shopLng }
      : {}),
    ...(typeof input.customerLat === "number" && Number.isFinite(input.customerLat)
      ? { customerLat: input.customerLat }
      : resolvedGate
        ? { customerLat: resolvedGate.lat }
        : {}),
    ...(typeof input.customerLng === "number" && Number.isFinite(input.customerLng)
      ? { customerLng: input.customerLng }
      : resolvedGate
        ? { customerLng: resolvedGate.lng }
        : {}),
    ...(input.customerPlaceId?.trim() ? { customerPlaceId: input.customerPlaceId.trim() } : {}),
    handoverPointId: selectedHandover?.id ?? null,
    dropPoint:
      resolvedDispatchTier === "institutional_two_tier" &&
      resolvedInstitution &&
      input.deliveryType === "office"
        ? `${resolvedInstitution.shortName} · ${input.officeAddress!.trim()}`
        : dropPoint,
    officeAddress: input.deliveryType === "office" ? (input.officeAddress ?? "").trim() : "",
    deliveryContactPhone: normalizedContactPhone,
    deliveryWindow,
    requestedDeliveryTime,
    items: resolvedItems,
    foodTotalPesewas,
    deliveryFeePesewas: orderDeliveryFeePesewas,
    paymentMode: isCustomerWalletPayment ? "momo" : input.paymentMode,
    paymentProvider: isCustomerWalletPayment
      ? "wallet"
      : input.paymentMode === "cash"
        ? "cash"
        : (vendorMatch?.payoutMode ?? "korapay_next_day") === "instant_momo"
          ? "manual_momo"
          : "korapay",
    // Unified payment escrow: online & Chopify Wallet orders collect food + delivery upfront
    // and hold courier earnings in escrow until delivered (unlocked daily at 6:00 PM GMT).
    ...(isCustomerWalletPayment ||
    (input.paymentMode === "momo" &&
      (vendorMatch?.payoutMode ?? "korapay_next_day") !== "instant_momo" &&
      input.deliveryFeePaymentMode !== "cash_on_delivery")
      ? {
          deliveryFeePrepaid: true,
          deliveryFeePaymentMode: "moolre" as const,
          deliveryFeePayoutStatus: "unpaid" as const,
          ...(deliverySplit.footCourierGrossPesewas > 0
            ? { footCourierPayoutStatus: "unpaid" as const }
            : {}),
        }
      : {
          deliveryFeePrepaid: false,
          deliveryFeePaymentMode: "cash_on_delivery" as const,
        }),
    momoConfirmed: hasCustomOrderItem
      ? false
      : isCustomerWalletPayment
        ? true
        : input.paymentMode === "cash",
    ...(isCustomerWalletPayment && customerWalletDebitRef
      ? {
          korapayPaidAt: nowIso,
          korapayReference: customerWalletDebitRef,
          commissionDeductedAtSource: true,
        }
      : {}),
    ...(cleanedMomoRef ? { momoPaymentReference: cleanedMomoRef } : {}),
    ...(cleanedScreenshot
      ? { paymentScreenshotUrl: cleanedScreenshot, paymentScreenshotUploadedAt: nowIso }
      : {}),
    ...(cleanedMomoRef || cleanedScreenshot ? { customerMarkedPaidAt: nowIso } : {}),
    ...(hasCustomOrderItem
      ? { isCustomOrder: true, customOrderBudgetPesewas, customQuoteStatus: "pending_vendor" }
      : {}),
    ...(appliedPromoCode ? { promoCode: appliedPromoCode } : {}),
    ...(promoDiscountPesewas > 0 ? { discountPesewas: promoDiscountPesewas } : {}),
    ...(referralCreditUsedPesewas > 0 ? { referralCreditUsedPesewas } : {}),
    vendorCashSettled: isCustomerWalletPayment || input.paymentMode === "momo",
    notes: input.notes.slice(0, 180),
    handoverCode,
    status:
      hasCustomOrderItem || (!isCustomerWalletPayment && input.paymentMode === "momo")
        ? "awaiting_payment"
        : "placed",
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

  if (isCustomerWalletPayment) {
    const walletCredit = creditVendorWalletForKorapayOrderLocal(
      db,
      order,
      nowIso,
      commissionBpsSnapshot,
      customerWalletDebitRef || `WALLET-${order.orderNumber}`,
      computeNextDaySettlementIso(nowIso),
    );
    order.commissionPesewas = walletCredit.commissionPesewas;
    order.vendorNetPesewas = walletCredit.vendorNetPesewas;
    order.settlesAt = walletCredit.settlesAt;
  }

  if (awardedReferrerId) {
    void sendWebPushToAccount(awardedReferrerId, {
      title: "You earned GH¢5.00 referral credit!",
      body: `${customerName} placed their first Chopify order using your referral code.`,
      url: "/account",
      tag: `referral-${order.orderNumber}`,
    });
  }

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
  const smsMessage = hasCustomOrderItem
    ? `Chopify: Custom order ${order.orderNumber} for ${order.vendorName}: ${itemsSummary}.${windowPart} Open the Vendor Portal to set item prices & send quote so customer can pay.`
    : `Chopify: New order ${order.orderNumber} for ${order.vendorName}. ${itemsSummary}. Total GH¢${(order.foodTotalPesewas / 100).toFixed(2)}.${windowPart} Open the Vendor Portal to accept and prepare.`;

  const vendorOrderUrl = buildWhatsappActionUrl(
    resolvePublicAppUrl(),
    `/vendor?order=${encodeURIComponent(order.orderNumber)}`,
  );
  const windowLabel =
    deliveryWindow === "outside_break" ? requestedDeliveryTime : "Lunch break (12:30 PM)";
  const paymentLabel =
    order.paymentProvider === "wallet"
      ? "Paid via Chopify Wallet"
      : order.paymentMode === "momo"
        ? order.momoConfirmed
          ? "Paid via MoMo"
          : "Awaiting MoMo verification"
        : "Cash on delivery";

  let smsAlert: SmsDispatchAlert;
  if (hasCustomOrderItem) {
    const whatsappMessage = formatBrandedWhatsappMessage({
      recipientName: order.vendorName,
      body: `${order.customerName} sent a custom order (${order.orderNumber}) for your kitchen.`,
      secondaryBody:
        "Set item prices and send the quote so the customer can pay and lock in preparation.",
      fields: [
        { label: "Items", value: itemsSummary },
        { label: "Delivery", value: windowLabel },
      ],
      actionLabel: "Set prices in Vendor Portal",
      actionUrl: vendorOrderUrl,
    });
    const smsRes = await sendNotifySmsBatch({
      recipients: vendor?.phone ? [vendor.phone] : [],
      message: smsMessage,
      whatsappMessage,
      preferWhatsapp: true,
      senderId: db.settings.notifySenderId,
    });
    smsAlert = buildSmsDispatchAlert({
      orderId: order.id,
      orderNumber: order.orderNumber,
      title: `Custom Order (Quote Needed) · ${order.orderNumber}`,
      message: smsMessage,
      res: smsRes,
      createdAt: order.createdAt,
    });
    db.smsAlerts.unshift(smsAlert);
    if (db.smsAlerts.length > 150) {
      db.smsAlerts = db.smsAlerts.slice(0, 150);
    }
    if (vendor?.id) {
      void sendWebPushToAccount(
        vendor.id,
        buildVendorOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "new",
          itemsSummary,
          foodTotalPesewas: order.foodTotalPesewas,
          customerName: order.customerName,
          paidLabel: "Set Custom Price",
        }),
      );
    }
  } else if (order.paymentProvider === "korapay" && !order.momoConfirmed) {
    smsAlert = {
      id: `sms-${randomUUID().slice(0, 8)}`,
      orderId: order.id,
      orderNumber: order.orderNumber,
      title: `Awaiting payment · ${order.orderNumber}`,
      message: "Kitchen alert will be sent automatically as soon as payment is confirmed.",
      recipientCount: 0,
      recipientsMasked: [],
      channel: "preview",
      providerMessage: "Waiting for verified payment before alerting kitchen.",
      createdAt: order.createdAt,
    };
  } else {
    const whatsappMessage = formatBrandedWhatsappMessage({
      recipientName: order.vendorName,
      body: `you have a new lunch order (${order.orderNumber}) waiting in your kitchen queue.`,
      fields: [
        { label: "Customer", value: order.customerName },
        { label: "Items", value: itemsSummary },
        { label: "Food Total", value: `GH¢${(order.foodTotalPesewas / 100).toFixed(2)}` },
        { label: "Payment", value: paymentLabel },
        { label: "Delivery", value: `${order.dropPoint} · ${windowLabel}` },
      ],
      actionLabel: "Accept order",
      actionUrl: vendorOrderUrl,
    });
    const smsRes = await sendNotifySmsBatch({
      recipients: vendor?.phone ? [vendor.phone] : [],
      message: smsMessage,
      whatsappMessage,
      preferWhatsapp: true,
      senderId: db.settings.notifySenderId,
    });
    smsAlert = buildSmsDispatchAlert({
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
    if (vendor?.id) {
      void sendWebPushToAccount(
        vendor.id,
        buildVendorOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "new",
          itemsSummary,
          foodTotalPesewas: order.foodTotalPesewas,
          customerName: order.customerName,
          paidLabel:
            order.paymentMode === "momo"
              ? order.momoConfirmed
                ? "Paid"
                : "Verify MoMo"
              : "Cash on delivery",
        }),
      );
    }
    if (order.customerAccountId) {
      void sendWebPushToAccount(
        order.customerAccountId,
        buildOrderTrackingPushPayload({
          orderNumber: order.orderNumber,
          stage: "placed",
          vendorName: order.vendorName,
          dropPoint: order.dropPoint,
          handoverCode: order.handoverCode,
        }),
      );
    }
  }

  const smsAuditNote =
    order.paymentProvider === "korapay" && !order.momoConfirmed
      ? "vendor SMS held awaiting online payment"
      : `vendor SMS ${smsAlert.channel === "notify" ? "sent" : "not confirmed"} (${smsAlert.recipientCount} recipient(s))`;

  appendAudit(
    db,
    customerName,
    order.orderNumber,
    `Order placed (${order.deliveryType === "office" ? "Office delivery" : "Handover point"}${deliveryWindow === "outside_break" ? " · Outside break" : ""})`,
    `${order.dropPoint} · Fee GH¢${(order.deliveryFeePesewas / 100).toFixed(2)} · ${smsAuditNote}.`,
  );

  writeOpsDb(db);
  if (isCustomerWalletPayment) {
    await persistOpsSnapshotSupabaseAsync(db);
  }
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
  vendorRatings: VendorRatingRecord[] = [],
  dishRatings: DishRatingRecord[] = [],
  db?: OpsDatabase,
): ConnectedOrder[] {
  const activeDb = db ?? readOpsDb();
  const mergedCouriersById = new Map(getMergedCouriers(activeDb, accounts).map((c) => [c.id, c]));
  const mergedVendorsById = new Map(getMergedVendors(activeDb, accounts).map((v) => [v.id, v]));
  const ratingByOrder = new Map(ratings.map((r) => [r.orderId, r]));
  const vendorRatingByOrder = new Map(vendorRatings.map((r) => [r.orderId, r]));
  const dishRatingsByOrder = new Map<string, Record<string, number>>();
  for (const dr of dishRatings) {
    const existing = dishRatingsByOrder.get(dr.orderId) ?? {};
    existing[dr.menuItemId] = dr.rating;
    dishRatingsByOrder.set(dr.orderId, existing);
  }
  return orders.map((order) => {
    const matchedVendor = mergedVendorsById.get(order.vendorId);
    const resolvedVendorAddress =
      order.vendorAddress?.trim() || matchedVendor?.shopAddress?.trim() || null;
    const resolvedVendorPrepMinutes =
      typeof order.vendorPrepMinutes === "number" && Number.isFinite(order.vendorPrepMinutes)
        ? order.vendorPrepMinutes
        : (activeDb.vendorKitchenControls[order.vendorId]?.prepMinutes ??
          matchedVendor?.prepMinutes ??
          25);
    const resolvedVendorLat =
      typeof order.vendorLat === "number" && Number.isFinite(order.vendorLat)
        ? order.vendorLat
        : typeof matchedVendor?.shopLat === "number" && Number.isFinite(matchedVendor.shopLat)
          ? matchedVendor.shopLat
          : null;
    const resolvedVendorLng =
      typeof order.vendorLng === "number" && Number.isFinite(order.vendorLng)
        ? order.vendorLng
        : typeof matchedVendor?.shopLng === "number" && Number.isFinite(matchedVendor.shopLng)
          ? matchedVendor.shopLng
          : null;
    const resolved =
      getCourierPhotoUrlForId(accounts, order.assignedCourierId) ??
      sanitizeCourierPhotoUrl(order.assignedCourierPhotoUrl) ??
      null;
    const assignedCourier = order.assignedCourierId
      ? mergedCouriersById.get(order.assignedCourierId)
      : undefined;
    const assignedCourierVerified = Boolean(
      assignedCourier &&
      isCourierFullyVerified({
        status: assignedCourier.status,
        livenessStatus: assignedCourier.livenessStatus,
      }),
    );
    const stats = aggregateCourierRating(ratings, order.assignedCourierId);
    const orderCourierRating = ratingByOrder.get(order.id);
    const courierRating = order.courierRating ?? orderCourierRating?.rating ?? null;
    const courierRatingComment = order.courierRatingComment ?? orderCourierRating?.comment ?? "";
    const courierRatedAt = order.courierRatedAt ?? orderCourierRating?.createdAt;
    const orderVendorRating = vendorRatingByOrder.get(order.id);
    const vendorRating = order.vendorRating ?? orderVendorRating?.rating ?? null;
    const vendorRatingComment = order.vendorRatingComment ?? orderVendorRating?.comment ?? "";
    const vendorRatedAt = order.vendorRatedAt ?? orderVendorRating?.createdAt;
    const orderDishRatings = order.dishRatings ?? dishRatingsByOrder.get(order.id);
    const safeProofPhoto = isSafeDeliveryProofUrl(order.deliveryProofPhotoUrl)
      ? order.deliveryProofPhotoUrl!.trim()
      : null;
    return {
      ...order,
      ...(resolvedVendorAddress ? { vendorAddress: resolvedVendorAddress } : {}),
      vendorPrepMinutes: resolvedVendorPrepMinutes,
      ...(resolvedVendorLat !== null ? { vendorLat: resolvedVendorLat } : {}),
      ...(resolvedVendorLng !== null ? { vendorLng: resolvedVendorLng } : {}),
      assignedCourierPhotoUrl: resolved,
      assignedCourierVerified,
      assignedCourierRating: stats.average,
      assignedCourierRatingCount: stats.count,
      courierRating,
      ...(courierRatingComment ? { courierRatingComment } : {}),
      ...(courierRatedAt ? { courierRatedAt } : {}),
      vendorRating,
      ...(vendorRatingComment ? { vendorRatingComment } : {}),
      ...(vendorRatedAt ? { vendorRatedAt } : {}),
      ...(orderDishRatings && Object.keys(orderDishRatings).length > 0
        ? { dishRatings: orderDishRatings }
        : {}),
      ...(safeProofPhoto
        ? { deliveryProofPhotoUrl: safeProofPhoto }
        : { deliveryProofPhotoUrl: null }),
    };
  });
}

async function autoPromoteExpiredPreparingOrders(
  db: OpsDatabase,
  accounts: AccountProfile[],
): Promise<boolean> {
  const nowMs = Date.now();
  let promotedAny = false;
  for (const order of db.orders) {
    if (order.status !== "preparing") continue;
    const configuredPrep =
      order.vendorPrepMinutes ?? db.vendorKitchenControls?.[order.vendorId]?.prepMinutes ?? 25;
    order.vendorPrepMinutes = configuredPrep;
    const timer = computePrepCountdown({
      status: order.status,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      prepMinutes: configuredPrep,
      nowMs,
    });
    if (!timer.active || !timer.isReadyDue) continue;
    const prevUpdatedAt = order.updatedAt ?? order.createdAt;
    order.status = "ready";
    order.updatedAt = new Date(nowMs).toISOString();
    appendAudit(
      db,
      "Kitchen Timer",
      order.orderNumber,
      "Order auto-marked ready",
      `Prep countdown (${configuredPrep} min) reached 00:00 — couriers alerted for pickup.`,
    );
    await updateLiveOrder(order, prevUpdatedAt).catch(() => {});
    await notifyCustomerOrderStatus(db, accounts, order, "ready").catch(() => {});
    await syncCourierStateFromSupabase(db, accounts).catch(() => {});
    await dispatchReadyForDeliverySmsToCouriers(db, accounts, order).catch(() => {});
    promotedAny = true;
  }
  if (promotedAny) {
    writeOpsDb(db);
  }
  return promotedAny;
}

async function recalculateVendorUnpaidOrdersCommission(
  db: OpsDatabase,
  vendorId: string,
  newCommissionBps: number,
): Promise<void> {
  await loadLiveOrders(db).catch(() => {});
  await loadVendorWalletAndPayouts(db, vendorId).catch(() => {});
  const unpaidOrderIds = new Set<string>();
  for (const order of db.orders) {
    if (order.vendorId !== vendorId) continue;
    if (order.status === "cancelled") continue;
    if (order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing") continue;
    const prevUpdatedAt = order.updatedAt ?? order.createdAt;
    order.commissionBpsSnapshot = newCommissionBps;
    unpaidOrderIds.add(order.id);
    if (hasSupabaseAdminConfig()) {
      await updateLiveOrder(order, prevUpdatedAt).catch(() => {});
    }
  }
  // Recalculate unsettled order_credit wallet entries so wallet summary reflects the updated tier immediately
  for (const entry of db.vendorWalletEntries) {
    if (entry.vendorId !== vendorId || entry.entryType !== "order_credit") continue;
    if (entry.orderId && !unpaidOrderIds.has(entry.orderId)) continue;
    const split = computeKorapayVendorSplit(entry.grossFoodPesewas, newCommissionBps);
    entry.commissionBps = newCommissionBps;
    entry.commissionPesewas = split.commissionPesewas;
    entry.netAmountPesewas = split.vendorNetPesewas;
  }
}

export async function getMyConnectedOrders(
  token: string | null | undefined,
): Promise<ConnectedOrder[]> {
  const caller = await getAccountFromToken(token);
  if (!caller) return [];
  const db = readOpsDb();
  await Promise.all([loadLiveOrders(db), loadCourierRatings(db), loadVendorAndDishRatings(db)]);
  const accounts = await listRegisteredAccountsInternal();
  await autoPromoteExpiredPreparingOrders(db, accounts).catch(() => {});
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
  const enriched = matching.map((o) => ({
    ...o,
    vendorPrepMinutes:
      o.vendorPrepMinutes ?? db.vendorKitchenControls?.[o.vendorId]?.prepMinutes ?? 25,
  }));
  return attachCourierPhotos(
    enriched,
    accounts,
    db.courierRatings,
    db.vendorRatings,
    db.dishRatings,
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
  if (order.customerAccountId) {
    void sendWebPushToAccount(
      order.customerAccountId,
      buildOrderTrackingPushPayload({
        orderNumber: order.orderNumber,
        stage: "cancelled",
        vendorName: order.vendorName,
        dropPoint: order.dropPoint,
        handoverCode: order.handoverCode,
      }),
    );
  }
  if (order.vendorId) {
    void sendWebPushToAccount(
      order.vendorId,
      buildVendorOrderAlertPushPayload({
        orderNumber: order.orderNumber,
        stage: "cancelled",
      }),
    );
  }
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

export async function rateOrderVendor(
  token: string | null | undefined,
  input: {
    orderId?: string;
    orderNumber?: string;
    rating: number;
    comment?: string;
    dishRatings?: Array<{ menuItemId: string; rating: number }>;
  },
): Promise<{
  order: ConnectedOrder;
  ratingRecord: VendorRatingRecord;
  dishRecords: DishRatingRecord[];
  ratingAverage: number | null;
  ratingCount: number;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller) {
    throw new Error("Sign in to rate this kitchen.");
  }
  const stars = Math.round(Number(input.rating));
  if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
    throw new Error("Select a kitchen rating between 1 and 5 stars.");
  }
  const db = readOpsDb();
  await Promise.all([loadLiveOrders(db), loadVendorAndDishRatings(db)]);
  const order = db.orders.find(
    (o) =>
      (input.orderId && o.id === input.orderId) ||
      (input.orderNumber && o.orderNumber === input.orderNumber),
  );
  if (!order) throw new Error("Order not found.");
  const isOwner =
    caller.role === "admin" ||
    (caller.account?.id && order.customerAccountId === caller.account.id) ||
    (!order.customerAccountId &&
      caller.account?.phone &&
      order.customerPhone === caller.account.phone);
  if (!isOwner) {
    throw new Error("You can only rate kitchens on your own orders.");
  }
  if (order.status !== "delivered") {
    throw new Error("You can rate the kitchen and dishes after your delivery is completed.");
  }
  if (
    order.vendorRating != null ||
    db.vendorRatings.some((existing) => existing.orderId === order.id)
  ) {
    throw new Error("You have already rated this kitchen for this order.");
  }

  const nowIso = new Date().toISOString();
  const comment = (input.comment ?? "").trim().slice(0, 280);
  const ratingRecord: VendorRatingRecord = {
    id: `vrat-${randomUUID().slice(0, 10)}`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    vendorId: order.vendorId,
    customerAccountId: caller.account?.id ?? order.customerAccountId ?? null,
    customerName: caller.account?.fullName || order.customerName || "Customer",
    rating: stars,
    comment,
    createdAt: nowIso,
  };

  const orderedItemsById = new Map(order.items.map((item) => [item.id, item]));
  const dishMap: Record<string, number> = {};
  const dishRecords: DishRatingRecord[] = [];
  for (const entry of input.dishRatings ?? []) {
    const item = orderedItemsById.get(entry.menuItemId);
    if (!item) {
      throw new Error("You can only rate dishes that were part of this order.");
    }
    if (dishMap[item.id] !== undefined) continue;
    const dStars = Math.round(Number(entry.rating));
    if (!Number.isFinite(dStars) || dStars < 1 || dStars > 5) {
      throw new Error("Dish ratings must be between 1 and 5 stars.");
    }
    dishMap[item.id] = dStars;
    dishRecords.push({
      id: `drat-${randomUUID().slice(0, 10)}`,
      orderId: order.id,
      vendorId: order.vendorId,
      menuItemId: item.id,
      menuItemName: item.name,
      rating: dStars,
      createdAt: nowIso,
    });
  }

  await persistVendorAndDishRatingsToSupabase(ratingRecord, dishRecords);
  db.vendorRatings.unshift(ratingRecord);
  if (dishRecords.length > 0) {
    db.dishRatings.unshift(...dishRecords);
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.vendorRating = stars;
  order.vendorRatingComment = comment;
  order.vendorRatedAt = nowIso;
  order.customerRating = stars;
  if (comment) order.ratingComment = comment.slice(0, 200);
  if (Object.keys(dishMap).length > 0) {
    order.dishRatings = dishMap;
  }
  order.updatedAt = nowIso;

  const stats = aggregateVendorRating(db.vendorRatings, order.vendorId);
  appendAudit(
    db,
    caller.account?.fullName || "Customer",
    order.orderNumber,
    `Kitchen rated ${stars}/5`,
    `${order.vendorName}${dishRecords.length > 0 ? ` · ${dishRecords.length} dish rating(s)` : ""}${comment ? ` · ${comment}` : ""} (Avg ${stats.average ?? stars}/5 from ${stats.count}).`,
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return {
    order,
    ratingRecord,
    dishRecords,
    ratingAverage: stats.average,
    ratingCount: stats.count,
  };
}

function appendOrderKorapayReference(order: ConnectedOrder, ref: string): void {
  const clean = ref.trim();
  if (!clean) return;
  order.korapayReference = clean;
  const existing = Array.isArray(order.korapayReferences) ? order.korapayReferences : [];
  const next = [clean, ...existing.filter((r) => r && r !== clean)].slice(0, 5);
  order.korapayReferences = next;
}

function getOrderCandidateKorapayReferences(order: ConnectedOrder, extraRef?: string): string[] {
  const refs: string[] = [];
  const push = (val?: string | null) => {
    const clean = (val ?? "").trim();
    if (clean && !refs.includes(clean)) refs.push(clean);
  };
  push(extraRef);
  push(order.korapayReference);
  if (Array.isArray(order.korapayReferences)) {
    for (const r of order.korapayReferences) push(r);
  }
  return refs;
}

function isUnpaidMoolreOrderHiddenFromVendor(order: ConnectedOrder): boolean {
  return (
    order.paymentMode === "momo" &&
    order.paymentProvider === "korapay" &&
    !order.momoConfirmed &&
    !(order.isCustomOrder && order.customQuoteStatus === "pending_vendor")
  );
}

function matchesMoolreAmountWithFeeTolerance(
  paidPesewas: number,
  expectedPesewas: number,
): boolean {
  if (paidPesewas <= 0 || expectedPesewas <= 0) return false;
  // Moolre may deduct or add a 1–5% mobile money processing fee between `value` and `amount`.
  const minAcceptable = Math.max(1, Math.floor(expectedPesewas * 0.94));
  return paidPesewas >= minAcceptable;
}

export async function beginCustomerOrderKorapay(
  token: string | null | undefined,
  input: { orderId: string; customerEmail?: string },
): Promise<{
  reference: string;
  checkoutUrl: string;
  chargePesewas: number;
  cashDueToCourierPesewas: number;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "customer" || !caller.account) {
    throw new Error("Sign in as the customer who placed this order to pay via Moolre.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  const isOwner =
    order.customerAccountId === caller.account.id ||
    (!order.customerAccountId && order.customerPhone === caller.account.phone);
  if (!isOwner) {
    throw new Error("You can only pay for your own order.");
  }

  const charge = resolveKorapayOrderCharge(order);
  if (!charge.payable) {
    throw new Error(charge.reason);
  }

  const resolvedEmail = (input.customerEmail?.trim() || caller.account.email || "").toLowerCase();
  if (!resolvedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
    throw new Error("Enter a valid email address before starting Moolre checkout.");
  }

  const checkout = await createMoolreCheckout({
    accountId: caller.account.id,
    amountPesewas: charge.chargePesewas,
    customerEmail: resolvedEmail,
    customerName: caller.account.fullName || order.customerName || "Chopify Customer",
    purpose: "customer_order",
    orderId: order.id,
    vendorId: order.vendorId,
    returnPath: `/orders?order=${encodeURIComponent(order.orderNumber)}`,
    narration: `Chopify food order ${order.orderNumber} (${order.vendorName})`,
    channels: ["mobile_money", "card"],
  });

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  if (
    order.isCustomOrder &&
    order.customQuoteStatus === "quoted" &&
    typeof order.customQuotePesewas === "number" &&
    order.customQuotePesewas > 0
  ) {
    order.foodTotalPesewas = Math.round(order.customQuotePesewas);
    order.customQuoteStatus = "approved";
    order.customQuoteUpdatedAt = new Date().toISOString();
  }
  if (order.paymentProvider !== "manual_momo") {
    order.paymentProvider = "korapay";
  }
  appendOrderKorapayReference(order, checkout.reference);
  order.updatedAt = new Date().toISOString();
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);

  return {
    reference: checkout.reference,
    checkoutUrl: checkout.checkoutUrl,
    chargePesewas: charge.chargePesewas,
    cashDueToCourierPesewas: charge.cashDueToCourierPesewas,
  };
}

export async function notifyVendorAfterKorapayOrderPaid(
  orderId: string,
  reference?: string,
): Promise<{
  notified: boolean;
  vendorPayoutStatus?: "paid" | "processing" | "queued" | "failed";
  vendorPayoutDestination?: string;
}> {
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === orderId);
  if (!order) return { notified: false };

  const nowIso = new Date().toISOString();
  let currentUpdatedAt = order.updatedAt ?? order.createdAt;
  const wasAlreadyConfirmed = Boolean(order.momoConfirmed);
  const resolvedRef = reference || order.korapayReference || "ref";
  const rateBps = order.commissionBpsSnapshot ?? db.vendorRatesBps[order.vendorId] ?? 800;
  const paidAtIso = order.korapayPaidAt ?? nowIso;
  let mutated = false;
  if (!order.momoConfirmed) {
    if (
      order.isCustomOrder &&
      order.customQuoteStatus === "quoted" &&
      typeof order.customQuotePesewas === "number" &&
      order.customQuotePesewas > 0
    ) {
      order.foodTotalPesewas = Math.round(order.customQuotePesewas);
      order.customQuoteStatus = "approved";
      order.customQuoteUpdatedAt = paidAtIso;
    }
    order.momoConfirmed = true;
    order.vendorCashSettled = true;
    order.paymentProvider = "korapay";
    order.korapayPaidAt = paidAtIso;
    if (reference) appendOrderKorapayReference(order, reference);
    if (order.status === "awaiting_payment") {
      order.status = "placed";
    }
    order.updatedAt = nowIso;
    mutated = true;
  } else if (order.status === "awaiting_payment") {
    order.status = "placed";
    order.updatedAt = nowIso;
    mutated = true;
  }

  const accounts = await listRegisteredAccountsInternal();
  const vendor = getMergedVendors(db, accounts).find((v) => v.id === order.vendorId);
  const vendorAccount = accounts.find((a) => a.id === order.vendorId);
  const vendorPayoutMode = normalizeVendorPayoutMode(
    db.vendorPayoutModes[order.vendorId] ?? vendor?.payoutMode,
  );
  const vendorMomoNumber =
    vendor?.momoNumber || vendorAccount?.vendorProfile?.momoNumber || vendorAccount?.phone || "";
  const vendorMomoNetwork =
    normalizeMomoNetwork(vendorAccount?.vendorProfile?.momoNetwork) || "mtn";
  // Credit vendor proceeds into their Kitchen Wallet without unsolicited automatic withdrawal;
  // vendors explicitly withdraw on their own schedule from the Payouts tab.
  const settlementPlan = resolveVendorSettlementPlan({
    payoutMode: vendorPayoutMode,
    paidAtIso,
    vendorMomoNumber,
    vendorMomoNetwork,
    autoPayoutsEnabled: false,
    directToVendorOnMoolre: false,
  });

  const walletCredit = creditVendorWalletForKorapayOrderLocal(
    db,
    order,
    paidAtIso,
    rateBps,
    resolvedRef,
    settlementPlan.settlesAt,
  );
  if (
    order.commissionDeductedAtSource !== true ||
    order.commissionPesewas !== walletCredit.commissionPesewas ||
    order.vendorNetPesewas !== walletCredit.vendorNetPesewas ||
    order.settlesAt !== walletCredit.settlesAt
  ) {
    order.commissionBpsSnapshot = rateBps;
    order.commissionPesewas = walletCredit.commissionPesewas;
    order.vendorNetPesewas = walletCredit.vendorNetPesewas;
    order.commissionDeductedAtSource = true;
    order.settlesAt = walletCredit.settlesAt;
    order.updatedAt = nowIso;
    mutated = true;
  }

  let instantDisbursementStatus: "none" | "queued" | "processing" | "paid" | "refunded" =
    order.vendorPayoutStatus === "paid"
      ? "paid"
      : order.vendorPayoutStatus === "processing"
        ? "processing"
        : "none";
  if (
    settlementPlan.settlesImmediately &&
    walletCredit.vendorNetPesewas >= MIN_VENDOR_PAYOUT_PESEWAS &&
    settlementPlan.destinationLocalNumber
  ) {
    const instantRef = `VINST${order.id
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 18)
      .toUpperCase()}`;
    const existingPayout = db.vendorPayouts.find(
      (p) => p.reference === instantRef && p.status !== "failed",
    );
    const alreadyDisbursed =
      Boolean(existingPayout) ||
      order.vendorPayoutStatus === "paid" ||
      order.vendorPayoutStatus === "processing";

    if (!alreadyDisbursed) {
      const destinationName =
        vendor?.momoAccountName ||
        vendorAccount?.vendorProfile?.momoAccountName ||
        vendor?.name ||
        order.vendorName ||
        "Vendor";
      const payoutId = `vp-inst-${randomUUID().replace(/-/g, "").slice(0, 18)}`;
      const instantPayout: VendorPayoutRecord = {
        id: payoutId,
        vendorId: order.vendorId,
        vendorName: vendor?.name || order.vendorName || "Vendor",
        reference: instantRef,
        providerReference: "",
        amountPesewas: walletCredit.vendorNetPesewas,
        platformTransferFeePesewas: 0,
        feeBorneBy: "platform",
        destinationMomoNumber: settlementPlan.destinationLocalNumber,
        destinationMomoName: destinationName,
        destinationNetwork: settlementPlan.destinationNetwork,
        status: "requested",
        failureReason: "",
        requestedAt: nowIso,
        processedAt: null,
        updatedAt: nowIso,
      };
      if (settlementPlan.shouldAutoDisburse) {
        // Optimistically lock payout claim in Supabase across serverless invocations before calling Moolre transfer.
        let payoutClaimed = true;
        if (hasSupabaseAdminConfig()) {
          const claimIso = new Date().toISOString();
          order.vendorPayoutStatus = "processing";
          order.vendorPayoutReference = instantRef;
          order.vendorPayoutDestination = settlementPlan.destinationLocalNumber;
          order.updatedAt = claimIso;
          mutated = true;
          try {
            await updateLiveOrder(order, currentUpdatedAt);
            currentUpdatedAt = claimIso;
          } catch {
            // Re-read the live row to confirm whether a concurrent webhook/poll already claimed disbursement.
            const latestDb = readOpsDb();
            await loadLiveOrders(latestDb);
            const latestOrder = latestDb.orders.find((c) => c.id === order.id);
            if (
              latestOrder?.vendorPayoutStatus === "paid" ||
              latestOrder?.vendorPayoutStatus === "processing"
            ) {
              payoutClaimed = false;
              instantDisbursementStatus = latestOrder.vendorPayoutStatus;
              order.vendorPayoutStatus = latestOrder.vendorPayoutStatus;
              if (latestOrder.vendorPayoutReference) {
                order.vendorPayoutReference = latestOrder.vendorPayoutReference;
              }
              if (latestOrder.vendorPayoutDestination) {
                order.vendorPayoutDestination = latestOrder.vendorPayoutDestination;
              }
            } else if (latestOrder) {
              currentUpdatedAt = latestOrder.updatedAt ?? latestOrder.createdAt;
              try {
                await updateLiveOrder(order, currentUpdatedAt);
                currentUpdatedAt = claimIso;
              } catch {
                payoutClaimed = false;
              }
            }
          }
        }

        if (payoutClaimed) {
          let rpcCreated = false;
          if (hasSupabaseAdminConfig()) {
            try {
              await requestVendorPayoutRpc({
                payoutId,
                vendorId: order.vendorId,
                reference: instantRef,
                amountPesewas: walletCredit.vendorNetPesewas,
                momoNumber: settlementPlan.destinationLocalNumber,
                momoName: destinationName,
                network: settlementPlan.destinationNetwork,
              });
              rpcCreated = true;
            } catch {
              await persistVendorPayoutRowSupabase(instantPayout);
            }
          }
          db.vendorPayouts.unshift(instantPayout);
          const instantDebitEntry: VendorWalletEntry = {
            id: `vw-${randomUUID().replace(/-/g, "")}`,
            vendorId: order.vendorId,
            orderId: order.id,
            orderNumber: order.orderNumber,
            payoutId,
            entryType: "payout_debit",
            grossFoodPesewas: 0,
            commissionBps: 0,
            commissionPesewas: 0,
            netAmountPesewas: -walletCredit.vendorNetPesewas,
            platformFeePesewas: 0,
            settlesAt: nowIso,
            reference: instantRef,
            note: `Instant Moolre payout to ${settlementPlan.destinationLocalNumber} (${settlementPlan.destinationNetwork.toUpperCase()}) for ${order.orderNumber} — fees borne by Chopify`,
            createdAt: nowIso,
          };
          db.vendorWalletEntries.unshift(instantDebitEntry);
          if (hasSupabaseAdminConfig() && !rpcCreated) {
            await persistVendorWalletEntrySupabase(instantDebitEntry);
          }

          const disburseRes = await disburseMoolreMobileMoney({
            reference: instantRef,
            amountPesewas: walletCredit.vendorNetPesewas,
            mobileNumber: settlementPlan.destinationLocalNumber,
            network: settlementPlan.destinationNetwork,
            customerName: destinationName,
            customerEmail: vendorAccount?.email || "payouts@chopify.shop",
            narration: `Chopify instant payout ${order.orderNumber} (${instantPayout.vendorName})`,
          });
          if (disburseRes.ok) {
            const nextStatus = disburseRes.status === "success" ? "paid" : "processing";
            applyVendorPayoutResolutionLocal(db, instantPayout, nextStatus, {
              providerReference: disburseRes.providerReference,
            });
            if (hasSupabaseAdminConfig()) {
              try {
                await resolveVendorPayoutRpc({
                  payoutId,
                  nextStatus,
                  providerReference: disburseRes.providerReference,
                });
              } catch {
                await updateVendorPayoutRowSupabase(instantPayout);
              }
            }
            order.vendorPayoutStatus = nextStatus;
            order.vendorPayoutReference = disburseRes.providerReference || instantRef;
            order.vendorPayoutDestination = settlementPlan.destinationLocalNumber;
            order.updatedAt = new Date().toISOString();
            mutated = true;
            instantDisbursementStatus = nextStatus;
          } else if (disburseRes.permanentFailure) {
            applyVendorPayoutResolutionLocal(db, instantPayout, "failed", {
              reason: disburseRes.message,
            });
            if (hasSupabaseAdminConfig()) {
              try {
                await resolveVendorPayoutRpc({
                  payoutId,
                  nextStatus: "failed",
                  reason: disburseRes.message,
                });
              } catch {
                await updateVendorPayoutRowSupabase(instantPayout);
              }
            }
            order.vendorPayoutStatus = "failed";
            order.vendorPayoutReference = instantRef;
            order.vendorPayoutDestination = settlementPlan.destinationLocalNumber;
            order.updatedAt = new Date().toISOString();
            mutated = true;
            instantDisbursementStatus = "refunded";
            appendAudit(
              db,
              "Moolre Disbursement",
              instantRef,
              "Instant vendor MoMo payout failed — unlocked in vendor wallet",
              `${disburseRes.message}. Net GH¢${(walletCredit.vendorNetPesewas / 100).toFixed(2)} remains immediately withdrawable in wallet.`,
            );
          } else {
            order.vendorPayoutStatus = "queued";
            order.vendorPayoutReference = instantRef;
            order.vendorPayoutDestination = settlementPlan.destinationLocalNumber;
            order.updatedAt = new Date().toISOString();
            mutated = true;
            instantDisbursementStatus = "queued";
          }
        }
      } else {
        // Auto-disbursements disabled: leave net share unlocked immediately in wallet for 1-tap withdrawal
        instantDisbursementStatus = "queued";
      }
    }
  }

  const itemsSummary = order.items.map((item) => `${item.quantity}x ${item.name}`).join(", ");
  const payoutSmsFragment =
    instantDisbursementStatus === "paid" || instantDisbursementStatus === "processing"
      ? `Net GH¢${(walletCredit.vendorNetPesewas / 100).toFixed(2)} sent straight to your MoMo (${settlementPlan.destinationLocalNumber}).`
      : settlementPlan.settlesImmediately
        ? `Net GH¢${(walletCredit.vendorNetPesewas / 100).toFixed(2)} is available instantly in your wallet.`
        : `Net GH¢${(walletCredit.vendorNetPesewas / 100).toFixed(2)} settles tomorrow.`;

  if (mutated) {
    await persistLiveOrderAfterServerSettlement(order, currentUpdatedAt);
  }

  if (!wasAlreadyConfirmed) {
    const smsMessage = `Chopify: PAID order ${order.orderNumber} for ${order.vendorName}. ${itemsSummary}. Food GH¢${(order.foodTotalPesewas / 100).toFixed(2)} verified via Moolre. ${payoutSmsFragment} Open the Vendor Portal to accept and prepare.`;
    const vendorOrderUrl = buildWhatsappActionUrl(
      resolvePublicAppUrl(),
      `/vendor?order=${encodeURIComponent(order.orderNumber)}`,
    );
    const whatsappMessage = formatBrandedWhatsappMessage({
      recipientName: order.vendorName,
      body: `payment for order ${order.orderNumber} is verified via Moolre and ready for you to start cooking.`,
      fields: [
        { label: "Customer", value: order.customerName },
        { label: "Items", value: itemsSummary },
        { label: "Food Total", value: `GH¢${(order.foodTotalPesewas / 100).toFixed(2)} (Paid)` },
        { label: "Settlement", value: payoutSmsFragment },
        { label: "Drop Point", value: order.dropPoint },
      ],
      actionLabel: "Accept & prepare order",
      actionUrl: vendorOrderUrl,
    });
    const smsRes = await sendNotifySmsBatch({
      recipients: vendor?.phone ? [vendor.phone] : [],
      message: smsMessage,
      whatsappMessage,
      preferWhatsapp: true,
      senderId: db.settings.notifySenderId,
    });
    const smsAlert = buildSmsDispatchAlert({
      orderId: order.id,
      orderNumber: order.orderNumber,
      title: `Paid Order · ${order.orderNumber} (Moolre Verified)`,
      message: smsMessage,
      res: smsRes,
      createdAt: nowIso,
    });
    db.smsAlerts.unshift(smsAlert);
    if (db.smsAlerts.length > 150) db.smsAlerts = db.smsAlerts.slice(0, 150);

    appendAudit(
      db,
      "Moolre Webhook",
      order.orderNumber,
      "Moolre food payment verified",
      `GH¢${(order.foodTotalPesewas / 100).toFixed(2)} verified (${resolvedRef}). Commission GH¢${(walletCredit.commissionPesewas / 100).toFixed(2)} (${(rateBps / 100).toFixed(0)}%) retained; ${payoutSmsFragment}`,
    );
  }

  writeOpsDb(db);

  if (!wasAlreadyConfirmed) {
    if (order.customerAccountId) {
      void sendWebPushToAccount(
        order.customerAccountId,
        buildOrderTrackingPushPayload({
          orderNumber: order.orderNumber,
          stage: "placed",
          vendorName: order.vendorName,
          dropPoint: order.dropPoint,
          handoverCode: order.handoverCode,
        }),
      );
    }
    if (order.vendorId) {
      void sendWebPushToAccount(
        order.vendorId,
        buildVendorOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "new",
          itemsSummary,
          foodTotalPesewas: order.foodTotalPesewas,
          customerName: order.customerName,
          paidLabel:
            instantDisbursementStatus === "paid" || instantDisbursementStatus === "processing"
              ? "Moolre Paid · Sent to MoMo"
              : "Moolre Paid",
        }),
      );
    }
  }
  return {
    notified: true,
    ...(order.vendorPayoutStatus ? { vendorPayoutStatus: order.vendorPayoutStatus } : {}),
    ...(order.vendorPayoutDestination
      ? { vendorPayoutDestination: order.vendorPayoutDestination }
      : {}),
  };
}

export async function reconcileVerifiedMoolreOrderFallback(input: {
  reference: string;
  amountPesewas: number;
  currency: string;
  orderIdHint?: string;
}): Promise<{
  settled: boolean;
  orderId?: string;
  vendorPayoutStatus?: "paid" | "processing" | "queued" | "failed";
  vendorPayoutDestination?: string;
}> {
  const cleanRef = input.reference.trim();
  if (!cleanRef || input.currency.toUpperCase() !== "GHS" || input.amountPesewas <= 0) {
    return { settled: false };
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const targetOrder =
    (input.orderIdHint ? db.orders.find((o) => o.id === input.orderIdHint) : undefined) ??
    db.orders.find(
      (o) =>
        o.korapayReference === cleanRef ||
        (Array.isArray(o.korapayReferences) && o.korapayReferences.includes(cleanRef)),
    );
  if (!targetOrder) {
    return { settled: false };
  }
  const charge = resolveKorapayOrderCharge(targetOrder);
  const expectedPayablePesewas = charge.payable
    ? charge.chargePesewas
    : customerFoodPayablePesewas(targetOrder);
  if (!matchesMoolreAmountWithFeeTolerance(input.amountPesewas, expectedPayablePesewas)) {
    return { settled: false };
  }
  const res = await notifyVendorAfterKorapayOrderPaid(targetOrder.id, cleanRef);
  return {
    settled: res.notified,
    orderId: targetOrder.id,
    ...(res.vendorPayoutStatus ? { vendorPayoutStatus: res.vendorPayoutStatus } : {}),
    ...(res.vendorPayoutDestination
      ? { vendorPayoutDestination: res.vendorPayoutDestination }
      : {}),
  };
}

export async function submitCustomerMomoReference(
  token: string | null | undefined,
  input: { orderId: string; reference?: string },
): Promise<{ orderId: string; reference: string; customerMarkedPaidAt: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "customer" || !caller.account) {
    throw new Error("Sign in as the customer who placed this order.");
  }
  const reference = (input.reference ?? "").trim().replace(/\s+/g, " ");
  if (reference.length > 0 && (reference.length < 2 || reference.length > 80)) {
    throw new Error(
      "Enter a valid MoMo transaction reference (2–80 characters), or leave it blank.",
    );
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  const isOwner =
    order.customerAccountId === caller.account.id ||
    (!order.customerAccountId &&
      Boolean(caller.account.phone && order.customerPhone === caller.account.phone));
  if (!isOwner) throw new Error("You can only mark your own order as paid.");
  if (order.paymentMode !== "momo") {
    throw new Error("This order is not using direct MoMo payment.");
  }
  if (order.paymentProvider === "korapay") {
    throw new Error("This order uses verified Moolre checkout. Tap Pay now with Moolre instead.");
  }
  if (order.status === "cancelled" || order.status === "delivered") {
    throw new Error("This order can no longer accept a payment update.");
  }
  if (order.momoConfirmed) {
    throw new Error("The vendor has already confirmed payment for this order.");
  }
  if (order.isCustomOrder && order.customQuoteStatus === "pending_vendor") {
    throw new Error("Wait for the kitchen to send your custom order price before paying.");
  }
  if (
    order.isCustomOrder &&
    order.customQuoteStatus === "quoted" &&
    typeof order.customQuotePesewas === "number" &&
    order.customQuotePesewas > 0
  ) {
    order.foodTotalPesewas = Math.round(order.customQuotePesewas);
    order.customQuoteStatus = "approved";
    order.customQuoteUpdatedAt = new Date().toISOString();
  }

  const nowIso = new Date().toISOString();
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  if (reference) {
    order.momoPaymentReference = reference;
  }
  order.customerMarkedPaidAt = order.customerMarkedPaidAt ?? nowIso;
  order.updatedAt = nowIso;
  appendAudit(
    db,
    caller.account.fullName || order.customerName,
    order.orderNumber,
    "Customer marked direct MoMo paid",
    reference
      ? `Submitted MoMo reference: ${reference}. Awaiting vendor confirmation.`
      : "Marked paid without transaction reference. Awaiting vendor confirmation.",
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);
  return {
    orderId: order.id,
    reference: order.momoPaymentReference ?? "",
    customerMarkedPaidAt: order.customerMarkedPaidAt,
  };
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
  const sec = getCourierSecurityRecord(db, caller.account.id, match);
  if (status === "suspended") {
    throw new Error("Your courier account is suspended. Contact the operations coordinator.");
  }
  if (!isCourierFullyVerified({ status, livenessStatus: sec.livenessStatus })) {
    throw new Error(
      "Your courier account is awaiting Ghana Card verification and Admin approval. Runs and SMS alerts unlock after verification.",
    );
  }
  return status;
}

export async function ensureNewVendorPendingAndNotify(account: AccountProfile): Promise<{
  pending: boolean;
}> {
  if (account.role !== "vendor") return { pending: false };
  const db = readOpsDb();
  const currentStatus = db.partnerStatuses[account.id];
  if (currentStatus === "active" || currentStatus === "paused") {
    return { pending: false };
  }
  const alreadyNotified = currentStatus === "pending";
  db.partnerStatuses[account.id] = "pending";
  if (!db.vendorRatesBps[account.id]) {
    db.vendorRatesBps[account.id] = 800;
  }
  const shopName =
    account.vendorProfile?.shopName?.trim() || account.fullName || "New Partner Kitchen";
  const shopAddress = account.vendorProfile?.shopAddress?.trim() || "Location pending";
  const phoneDisplay = account.phone || "No phone";
  if (!alreadyNotified) {
    appendAudit(
      db,
      account.fullName || shopName,
      account.id,
      "New vendor awaiting admin approval",
      `${shopName} (${phoneDisplay}) registered at ${shopAddress}. Needs admin approval before appearing to customers.`,
    );
  }
  writeOpsDb(db);

  if (!alreadyNotified) {
    const adminUrl = `${resolvePublicAppUrl()}/admin`;
    const msg = `Chopify: New vendor "${shopName}" (${phoneDisplay}) completed setup and is waiting for your approval in Admin -> Approvals before appearing in the customer menu.`;
    if (db.settings.adminNotificationPhone) {
      await sendNotifySmsBatch({
        recipients: [db.settings.adminNotificationPhone],
        message: msg,
        senderId: db.settings.notifySenderId,
      }).catch(() => undefined);
    }
    if (db.settings.adminNotificationEmail) {
      await sendTransactionalEmail({
        to: db.settings.adminNotificationEmail,
        subject: `Chopify: Approve new vendor "${shopName}"`,
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("New Vendor Awaiting Approval", true)}</div><div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;"><p><strong>${escapeTicketHtml(shopName)}</strong> (${escapeTicketHtml(account.fullName || "Owner")}) just registered as a vendor on Chopify.</p><p><strong>Phone:</strong> ${escapeTicketHtml(phoneDisplay)}<br/><strong>Location:</strong> ${escapeTicketHtml(shopAddress)}</p><p>This kitchen is <strong>hidden from customers</strong> until you inspect and approve it in Admin.</p><p><a href="${escapeTicketHtml(adminUrl)}" style="display:inline-block;background:#9e2a2b;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:8px;">Review in Admin Portal</a></p></div></div>`,
        text: `${msg} Review: ${adminUrl}`,
      }).catch(() => undefined);
    }
    void sendWebPushToRole("admin", {
      title: `New vendor pending · ${shopName}`,
      body: "Review & approve in Admin before customers can browse their menu.",
      url: "/admin",
      tag: `pending-vendor-${account.id}`,
    });
  }
  return { pending: true };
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
    db.settings.adminNotificationEmail?.trim() || process.env["ADMIN_EMAIL"]?.trim() || "";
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
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;">
          <div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">
            ${buildEmailLogoHeaderHtml("Admin Action · Courier Verification", true)}
          </div>
          <div style="padding:24px;">
            <h2 style="margin:0 0 12px;color:#9e2a2b;font-size:18px;">New Courier Registration Pending Verification</h2>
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
  void sendWebPushToRole("admin", {
    title: `Pending Courier · ${name}`,
    body: `${name} (${phone}) awaits verification. Open Admin Dashboard to review.`,
    url: "/admin",
    tag: `admin-courier-${account.id}`,
  });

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
  const courierOrderUrl = buildWhatsappActionUrl(
    resolvePublicAppUrl(),
    `/courier?order=${encodeURIComponent(order.orderNumber)}`,
  );
  const whatsappMessage = formatBrandedWhatsappMessage({
    body: `Hi Courier, order ${order.orderNumber} is packed and ready for pickup at ${order.vendorName}${vendorLocation}.`,
    secondaryBody: "Tap below to accept this delivery run before another courier claims it.",
    fields: [
      { label: "Drop Type", value: dropType },
      { label: "Drop Point", value: order.dropPoint },
      { label: "Delivery Fee", value: `GH¢${(order.deliveryFeePesewas / 100).toFixed(2)}` },
    ],
    actionLabel: "Accept delivery run",
    actionUrl: courierOrderUrl,
  });

  // Always attempt WhatsApp for ready-to-deliver dispatch even with >5 active couriers.
  const smsRes = await sendNotifySmsBatch({
    recipients: courierPhones,
    message: smsMessage,
    whatsappMessage,
    preferWhatsapp: true,
    senderId: db.settings.notifySenderId,
  });

  if (activeCouriers.length > 0) {
    void sendWebPushToAccounts(
      activeCouriers.map((c) => c.id),
      buildCourierOrderAlertPushPayload({
        orderNumber: order.orderNumber,
        stage: "ready",
        vendorName: order.vendorName,
        vendorLocation:
          vendor?.shopAddress && vendor.shopAddress !== "Location pending"
            ? vendor.shopAddress
            : undefined,
        dropTypeLabel: dropType,
        deliveryFeePesewas: order.deliveryFeePesewas,
      }),
    );
  }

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
  await autoPromoteExpiredPreparingOrders(db, accounts).catch(() => {});
  const isCourierOrAdmin = claims?.role === "courier" || claims?.role === "admin";
  const vendors = getMergedVendors(db, accounts, {
    includeCourierFields: isCourierOrAdmin,
    includeAdminFields: claims?.role === "admin",
  });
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
  let isOnSiteToday = false;
  let onSiteCheckedInAt: string | undefined;
  let onSiteExpiresAt: string | undefined;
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
    onSiteCheckedInAt = sec.onSiteCheckedInAt;
    onSiteExpiresAt = sec.onSiteExpiresAt;
    isOnSiteToday = isOnSiteCheckInActive(sec.onSiteExpiresAt);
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
      lowBondAlertThresholdPesewas:
        sec.lowBondAlertThresholdPesewas ?? DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS,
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
      ...(onSiteCheckedInAt ? { onSiteCheckedInAt } : {}),
      ...(onSiteExpiresAt ? { onSiteExpiresAt } : {}),
      isOnSiteToday,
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
  const courierFullyVerified =
    claims.role === "admin" ||
    isCourierFullyVerified({
      status: courierStatus,
      livenessStatus: courierSecurity?.livenessStatus,
    });

  const pendingBondReference =
    claims.role === "courier"
      ? (Object.entries(db.pendingCourierBondPayments)
          .filter(([, entry]) => entry.courierId === claims.sub)
          .sort((a, b) => b[1].createdAt.localeCompare(a[1].createdAt))[0]?.[0] ?? null)
      : null;

  if (!courierFullyVerified || !bondSatisfied) {
    return {
      authenticated: true,
      courierStatus,
      isOnline,
      isOnSiteToday,
      ...(onSiteCheckedInAt ? { onSiteCheckedInAt } : {}),
      ...(onSiteExpiresAt ? { onSiteExpiresAt } : {}),
      ratingAverage,
      ratingCount,
      ...(courierSecurity ? { courierSecurity } : {}),
      ...paymentData,
      settings: db.settings,
      handoverPoints: db.handoverPoints.filter((h) => h.active),
      vendors,
      orders: [],
      smsAlerts: [],
      blueGatePickups: [],
      pendingBondReference,
    };
  }

  // Run idempotent Blue Gate ETA window & 3/7-min escalation checks.
  await processBlueGateEscalations(db, accounts);

  const activeCourierAccount =
    claims.role === "courier" ? accounts.find((a) => a.id === claims.sub) : undefined;
  const activeCourierTier = resolveCourierTier(activeCourierAccount?.courierProfile);

  // Never expose customer 4-digit handover PINs to couriers (even after claiming).
  const courierOrders =
    claims.role === "admin"
      ? db.orders
      : db.orders
          .filter((order) => {
            if (order.assignedCourierId === claims.sub || order.footCourierId === claims.sub) {
              return true;
            }
            if (
              activeCourierTier === "institutional_foot" &&
              order.dispatchTier === "institutional_two_tier" &&
              order.handoffStage === "arrived_at_gate" &&
              !order.footCourierId &&
              Boolean(order.institutionId) &&
              isCourierMatchedForGateHandoff({
                status: courierStatus,
                isOnline: true,
                bondEligible: bondSatisfied,
                courierTier: activeCourierAccount?.courierProfile?.courierTier ?? null,
                vehicleType: activeCourierAccount?.courierProfile?.vehicleType ?? null,
                assignedInstitutionId:
                  activeCourierAccount?.courierProfile?.assignedInstitutionId ?? null,
                assignedGateIds: activeCourierAccount?.courierProfile?.assignedGateIds ?? null,
                preferredZone: activeCourierAccount?.courierProfile?.preferredZone ?? null,
                targetInstitutionId: order.institutionId ?? "",
                targetGateId: order.gateId ?? null,
              })
            ) {
              return true;
            }
            const claimableStatuses = new Set(["placed", "accepted", "preparing", "ready"]);
            return (
              activeCourierTier !== "institutional_foot" &&
              claimableStatuses.has(order.status) &&
              !order.assignedCourierId
            );
          })
          .map((order) =>
            order.assignedCourierId === claims.sub || order.footCourierId === claims.sub
              ? redactOrderForCourier(order)
              : {
                  ...order,
                  customerAccountId: null,
                  customerName: "Customer",
                  customerPhone: "",
                  deliveryContactPhone: "",
                  dropPoint:
                    order.handoffStage === "arrived_at_gate" && order.gateName
                      ? `${order.institutionName ?? "Institution"} · ${order.gateName}`
                      : order.deliveryType === "office"
                        ? "Office drop"
                        : "Gate handover",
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

  // Never expose customer 4-digit Blue Gate PINs to couriers (even after claiming).
  const courierBlueGatePickups =
    claims.role === "admin"
      ? db.blueGatePickups
      : db.blueGatePickups
          .filter(
            (pickup) =>
              pickup.assignedCourierId === claims.sub ||
              (pickup.status === "open" && !pickup.assignedCourierId),
          )
          .map((pickup) =>
            pickup.assignedCourierId === claims.sub
              ? redactBlueGatePickupForCourier(pickup)
              : {
                  ...pickup,
                  customerPhone: "",
                  outsideRiderPhone: "",
                  handoverCode: "",
                },
          );
  const myTips =
    claims.role === "admin"
      ? db.courierTips
      : db.courierTips.filter((tip) => tip.courierAccountId === claims.sub);
  const tipsTotalPesewas = myTips
    .filter((tip) => tip.status === "paid_pending_payout" || tip.status === "disbursed")
    .reduce((sum, tip) => sum + tip.amountPesewas, 0);
  const courierAccount =
    claims.role === "courier" ? accounts.find((a) => a.id === claims.sub) : undefined;

  return {
    authenticated: true,
    courierStatus,
    ...(claims.role === "courier" && db.partnerRejectionReasons?.[claims.sub]
      ? { rejectionReason: db.partnerRejectionReasons[claims.sub] }
      : {}),
    isOnline,
    isOnSiteToday,
    ...(onSiteCheckedInAt ? { onSiteCheckedInAt } : {}),
    ...(onSiteExpiresAt ? { onSiteExpiresAt } : {}),
    ratingAverage,
    ratingCount,
    ...(courierSecurity ? { courierSecurity } : {}),
    ...paymentData,
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((h) => h.active),
    vendors,
    orders: attachCourierPhotos(courierOrders, accounts, db.courierRatings),
    smsAlerts: courierSmsAlerts,
    blueGatePickups: courierBlueGatePickups,
    pendingBondReference,
    courierTips: myTips,
    courierTipsTotalPesewas: tipsTotalPesewas,
    courierPayouts:
      claims.role === "admin"
        ? db.courierPayouts
        : db.courierPayouts.filter((p) => p.courierAccountId === claims.sub),
    cashSettlements:
      claims.role === "admin"
        ? db.courierCashSettlements
        : db.courierCashSettlements.filter((s) => s.courierAccountId === claims.sub),
    momoNetwork: normalizeMomoNetwork(courierAccount?.courierProfile?.momoNetwork),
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

export async function setCourierOnSiteCheckIn(
  token: string | null | undefined,
  input: { onSite: boolean },
): Promise<{ isOnSiteToday: boolean; onSiteCheckedInAt?: string; onSiteExpiresAt?: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to update your on-site check-in.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(db, accounts, [caller.account.id]);
  const sec = getCourierSecurityRecord(db, caller.account.id);
  const nextOnSite = Boolean(input.onSite);
  if (nextOnSite) {
    assertCourierApproved(db, accounts, caller);
    if (!hasValidCourierBond(db, sec)) {
      throw new Error(
        `Top up your refundable Security Bond (min GH¢${((db.settings.serviceChargePesewas || COURIER_DELIVERY_SERVICE_CHARGE_PESEWAS) / 100).toFixed(2)}) before checking in on site.`,
      );
    }
  }
  const now = new Date();
  const onSiteCheckedInAt = nextOnSite ? now.toISOString() : undefined;
  const onSiteExpiresAt = nextOnSite ? computeDailyOnSiteExpiry(now) : undefined;
  const updatedSec: CourierSecurityRecord = {
    ...sec,
    ...(nextOnSite ? { isOnline: true, lastOnlineAt: now.toISOString() } : {}),
  };
  if (onSiteCheckedInAt && onSiteExpiresAt) {
    updatedSec.onSiteCheckedInAt = onSiteCheckedInAt;
    updatedSec.onSiteExpiresAt = onSiteExpiresAt;
  } else {
    delete updatedSec.onSiteCheckedInAt;
    delete updatedSec.onSiteExpiresAt;
  }
  db.courierSecurity[caller.account.id] = updatedSec;
  await persistCourierState(db, caller.account.id, caller.account);
  appendAudit(
    db,
    caller.account.fullName || "Courier",
    caller.account.id,
    nextOnSite ? "Courier checked in on site" : "Courier cleared on-site check-in",
    nextOnSite
      ? `Confirmed inside Parliament until ${onSiteExpiresAt}.`
      : "No longer marked on site for Blue Gate pickups.",
  );
  writeOpsDb(db);
  return {
    isOnSiteToday: nextOnSite,
    ...(onSiteCheckedInAt ? { onSiteCheckedInAt } : {}),
    ...(onSiteExpiresAt ? { onSiteExpiresAt } : {}),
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
  return withClaimLock(`order:${orderId}`, async () => {
    const db = readOpsDb();
    const accounts = await listRegisteredAccountsInternal();
    await loadLiveOrders(db);
    await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
    assertCourierApproved(db, accounts, caller);

    const sec =
      caller.role === "courier" && caller.account
        ? getCourierSecurityRecord(db, caller.account.id)
        : null;
    if (sec && !hasValidCourierBond(db, sec)) {
      throw new Error(
        `Security Bond required: Deposit your GH¢${(db.settings.courierRequiredBondPesewas / 100).toFixed(2)} refundable bond in Credits & Bond before accepting delivery runs.`,
      );
    }

    const order = db.orders.find((o) => o.id === orderId);
    if (!order) throw new Error("Order not found.");
    if (!["placed", "accepted", "preparing", "ready"].includes(order.status)) {
      throw new Error("This order is no longer open for claiming.");
    }
    if (order.assignedCourierId) {
      throw new Error(`Already claimed by ${order.assignedCourierName || "another courier"}.`);
    }

    if (caller.role === "courier" && caller.account && sec) {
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
    await claimLiveOrderAtomically(order, previousUpdatedAt);

    // Immediately alert the customer on WhatsApp, SMS & Web Push so they see who accepted their order.
    try {
      await notifyCustomerCourierAssigned(db, accounts, order);
    } catch (err) {
      console.warn("[Chopify] Could not notify customer of courier assignment:", err);
    }

    // Silence urgent ready-for-delivery alarms on other couriers' devices.
    const allCouriers = getMergedCouriers(db, accounts);
    const otherCourierIds = allCouriers
      .filter((c) => c.id !== order.assignedCourierId)
      .map((c) => c.id);
    if (otherCourierIds.length > 0) {
      void sendWebPushToAccounts(
        otherCourierIds,
        buildCourierOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "claimed",
        }),
      );
    }

    writeOpsDb(db);
    return caller.role === "admin" ? order : redactOrderForCourier(order);
  });
}

export async function releaseCourierOrder(
  token: string | null | undefined,
  input: { orderId: string; reason?: string },
): Promise<ConnectedOrder> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to release a delivery run.");
  }
  return withClaimLock(`order:${input.orderId}`, async () => {
    const db = readOpsDb();
    const accounts = await listRegisteredAccountsInternal();
    await loadLiveOrders(db);
    const order = db.orders.find((o) => o.id === input.orderId);
    if (!order) throw new Error("Order not found.");
    if (caller.role !== "admin" && order.assignedCourierId !== caller.account?.id) {
      throw new Error("You can only release delivery runs assigned to you.");
    }
    if (order.status !== "ready") {
      throw new Error("Only orders not yet picked up can be handed back.");
    }
    const previousUpdatedAt = order.updatedAt ?? order.createdAt;
    const formerCourierName = order.assignedCourierName || caller.account?.fullName || "Courier";
    const formerCourierId = order.assignedCourierId;
    const cleanReason = (input.reason ?? "").trim().slice(0, 160);
    order.assignedCourierId = null;
    order.assignedCourierName = null;
    order.assignedCourierPhone = null;
    order.assignedCourierPhotoUrl = null;
    order.updatedAt = new Date().toISOString();

    await updateLiveOrder(order, previousUpdatedAt);
    appendAudit(
      db,
      formerCourierName,
      order.orderNumber,
      "Courier handed back delivery run",
      cleanReason
        ? `${formerCourierName} released job: ${cleanReason}`
        : `${formerCourierName} returned order to available runs.`,
    );
    writeOpsDb(db);

    const eligibleIds = getMergedCouriers(db, accounts)
      .filter((c) => {
        if (c.status !== "active" || c.id === formerCourierId) return false;
        const sec = getCourierSecurityRecord(db, c.id, c);
        return Boolean(sec.isOnline) || isOnSiteCheckInActive(sec.onSiteExpiresAt);
      })
      .map((c) => c.id);
    if (eligibleIds.length > 0) {
      void sendWebPushToAccounts(
        eligibleIds,
        buildCourierOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "ready",
        }),
      );
    }

    return caller.role === "admin" ? order : redactOrderForCourier(order);
  });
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
  if (input.status === "picked_up" || input.status === "at_gate") {
    const accountsForNotice = await listRegisteredAccountsInternal();
    customerSmsSent = await notifyCustomerOrderStatus(db, accountsForNotice, order, input.status);
  }

  appendAudit(
    db,
    order.assignedCourierName || "Courier",
    order.orderNumber,
    input.status === "picked_up" ? "Order picked up from kitchen" : "Courier arrived at drop point",
    input.status === "at_gate"
      ? `Customer notified at ${order.dropPoint}.`
      : `Picked up from ${order.vendorName}. Customer notified via SMS & Web Push.`,
  );
  writeOpsDb(db);
  return {
    order: caller.role === "admin" ? order : redactOrderForCourier(order),
    customerSmsSent,
  };
}

async function notifyCustomerCourierAssigned(
  db: OpsDatabase,
  accounts: AccountProfile[],
  order: ConnectedOrder,
): Promise<boolean> {
  const targetPhone = order.deliveryContactPhone || order.customerPhone;
  const courierName = order.assignedCourierName || "Chopify Courier";
  const courierPhone = order.assignedCourierPhone?.trim() || "";
  const trackUrl = buildWhatsappActionUrl(
    resolvePublicAppUrl(),
    `/orders?order=${encodeURIComponent(order.orderNumber)}`,
  );
  const smsMsg = `Chopify: Courier ${courierName}${courierPhone ? ` (${courierPhone})` : ""} has accepted your order ${order.orderNumber} from ${order.vendorName} and is heading to pick it up. Handover PIN: ${order.handoverCode}.`;
  const whatsappMsg = formatBrandedWhatsappMessage({
    recipientName: order.customerName,
    body: `courier ${courierName} has accepted your order ${order.orderNumber} and is heading to ${order.vendorName} to pick up your meal.`,
    fields: [
      { label: "Courier", value: courierName },
      ...(courierPhone ? [{ label: "Contact", value: courierPhone }] : []),
      { label: "Drop Point", value: order.dropPoint },
      { label: "Handover PIN", value: order.handoverCode },
    ],
    actionLabel: "Track your order",
    actionUrl: trackUrl,
  });

  let notified = false;
  if (targetPhone) {
    const res = await sendNotifySmsBatch({
      recipients: [targetPhone],
      message: smsMsg,
      whatsappMessage: whatsappMsg,
      preferWhatsapp: true,
      senderId: db.settings.notifySenderId,
      contactNames: { [targetPhone]: order.customerName },
    });
    notified = res.recipientCount > 0;
    db.smsAlerts.unshift(
      buildSmsDispatchAlert({
        orderId: order.id,
        orderNumber: order.orderNumber,
        title: `Courier Assigned · ${order.orderNumber}`,
        message: smsMsg,
        res,
      }),
    );
    if (db.smsAlerts.length > 150) {
      db.smsAlerts = db.smsAlerts.slice(0, 150);
    }
    const channels: Array<"sms" | "whatsapp"> =
      res.deliveryChannel === "both"
        ? ["sms", "whatsapp"]
        : [res.deliveryChannel === "whatsapp" ? "whatsapp" : "sms"];
    for (const channel of channels) {
      void recordNotificationDeliveryLog({
        accountId: order.customerAccountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        eventType: "order_ready",
        channel,
        recipient: targetPhone,
        status: res.channel === "notify" ? "sent" : "preview",
        providerMessage: res.providerMessage,
      });
    }
  }

  if (order.customerAccountId) {
    const pushRes = await sendWebPushToAccount(
      order.customerAccountId,
      buildOrderTrackingPushPayload({
        orderNumber: order.orderNumber,
        stage: "ready",
        vendorName: order.vendorName,
        dropPoint: order.dropPoint,
        handoverCode: order.handoverCode,
        courierName,
      }),
    );
    if (pushRes.channel === "web_push" && pushRes.sentCount > 0) {
      notified = true;
    }
  }
  return notified;
}

async function notifyCustomerOrderStatus(
  db: OpsDatabase,
  accounts: AccountProfile[],
  order: ConnectedOrder,
  status: "preparing" | "ready" | "picked_up" | "at_gate" | "delivered",
): Promise<boolean> {
  const targetPhone = order.deliveryContactPhone || order.customerPhone;
  const customerAccount = findCustomerAccountForOrder(order, accounts);
  let customerEmail = customerAccount?.email?.trim().toLowerCase() || "";
  if (!customerEmail && status === "delivered") {
    customerEmail = await resolveCustomerEmailForOrder({
      accountId: order.customerAccountId,
      phone: order.deliveryContactPhone || order.customerPhone,
    });
  }

  const stageTitle =
    status === "preparing"
      ? `Kitchen Cooking · ${order.orderNumber}`
      : status === "ready"
        ? `Order Ready · ${order.orderNumber}`
        : status === "picked_up"
          ? `Order Picked Up · ${order.orderNumber}`
          : status === "at_gate"
            ? `Customer Arrival Alert · ${order.orderNumber}`
            : `Order Delivered · ${order.orderNumber}`;

  const courierName = order.assignedCourierName || "Chopify Courier";
  const courierPhone = order.assignedCourierPhone?.trim() || "";
  const trackUrl = buildWhatsappActionUrl(
    resolvePublicAppUrl(),
    `/orders?order=${encodeURIComponent(order.orderNumber)}`,
  );
  const msg =
    status === "preparing"
      ? `Chopify: Great news! ${order.vendorName} is now cooking your order ${order.orderNumber}. We'll let you know once it's ready!`
      : status === "ready"
        ? `Chopify: Your order ${order.orderNumber} from ${order.vendorName} is ready for courier pickup! Handover PIN: ${order.handoverCode}.`
        : status === "picked_up"
          ? `Chopify: Courier ${courierName}${courierPhone ? ` (${courierPhone})` : ""} has picked up your order ${order.orderNumber} and is heading to ${order.dropPoint}. Handover PIN: ${order.handoverCode}.`
          : status === "at_gate"
            ? `Chopify: Courier ${courierName}${courierPhone ? ` (${courierPhone})` : ""} has arrived at ${order.dropPoint} with order ${order.orderNumber}. Handover code: ${order.handoverCode}.`
            : `Chopify: Order ${order.orderNumber} delivered — you have been Chopified! Thanks for eating with Chopify. Enjoy your meal!`;

  const whatsappMsg =
    status === "preparing"
      ? formatBrandedWhatsappMessage({
          recipientName: order.customerName,
          body: `${order.vendorName} is now preparing your order ${order.orderNumber} fresh.`,
          secondaryBody:
            "We will message you as soon as your meal is packed and ready for dispatch.",
          fields: [
            { label: "Kitchen", value: order.vendorName },
            { label: "Drop Point", value: order.dropPoint },
          ],
          actionLabel: "Track your order",
          actionUrl: trackUrl,
        })
      : status === "ready"
        ? formatBrandedWhatsappMessage({
            recipientName: order.customerName,
            body: `your order ${order.orderNumber} from ${order.vendorName} is packed and ready for courier pickup.`,
            fields: [
              { label: "Kitchen", value: order.vendorName },
              { label: "Drop Point", value: order.dropPoint },
              { label: "Handover PIN", value: order.handoverCode },
            ],
            actionLabel: "Track your order",
            actionUrl: trackUrl,
          })
        : status === "picked_up"
          ? formatBrandedWhatsappMessage({
              recipientName: order.customerName,
              body: `${courierName} has picked up your order ${order.orderNumber} and is on the way to ${order.dropPoint}.`,
              fields: [
                { label: "Courier", value: courierName },
                ...(courierPhone ? [{ label: "Contact", value: courierPhone }] : []),
                { label: "Handover PIN", value: order.handoverCode },
              ],
              actionLabel: "Track delivery live",
              actionUrl: trackUrl,
            })
          : status === "at_gate"
            ? formatBrandedWhatsappMessage({
                recipientName: order.customerName,
                body: `${courierName} has arrived at ${order.dropPoint} with your order ${order.orderNumber}.`,
                secondaryBody: `Share your 4-digit handover PIN (${order.handoverCode}) at the gate to collect your meal.`,
                fields: [
                  { label: "Courier", value: courierName },
                  ...(courierPhone ? [{ label: "Contact", value: courierPhone }] : []),
                  { label: "Handover PIN", value: order.handoverCode },
                ],
                actionLabel: "Open handover PIN",
                actionUrl: trackUrl,
              })
            : formatBrandedWhatsappMessage({
                recipientName: order.customerName,
                body: `your order ${order.orderNumber} from ${order.vendorName} has been delivered — enjoy your meal!`,
                secondaryBody:
                  "Thank you for ordering with Chopify. You can view your receipt or rate your courier below.",
                fields: [
                  { label: "Order", value: order.orderNumber },
                  { label: "Drop Point", value: order.dropPoint },
                ],
                actionLabel: "View receipt & rate",
                actionUrl: trackUrl,
              });

  const smsEventMap: Record<typeof status, NotificationEventType> = {
    preparing: "order_cooking",
    ready: "order_ready",
    picked_up: "order_picked_up",
    at_gate: "order_at_gate",
    delivered: "order_delivered",
  };
  const pushFirst = shouldUsePushFirstWithSmsFallback(status);
  let pushDelivered = false;
  let notified = false;

  const trySendWebPush = async () => {
    if (!order.customerAccountId) return;
    const pushRes = await sendWebPushToAccount(
      order.customerAccountId,
      buildOrderTrackingPushPayload({
        orderNumber: order.orderNumber,
        stage: status,
        vendorName: order.vendorName,
        dropPoint: order.dropPoint,
        handoverCode: order.handoverCode,
        courierName: order.assignedCourierName,
      }),
    );
    if (isPushNotificationDelivered(pushRes)) {
      pushDelivered = true;
      notified = true;
    }
    void recordNotificationDeliveryLog({
      accountId: order.customerAccountId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      eventType: smsEventMap[status],
      channel: "web_push",
      recipient: targetPhone || order.customerName,
      status:
        pushRes.channel === "web_push" ? "sent" : pushRes.failedCount > 0 ? "failed" : "preview",
      providerMessage: pushRes.message,
    });
  };

  if (pushFirst) {
    await trySendWebPush();
  }

  if (
    shouldSendSmsFallback({
      pushFirst,
      pushDelivered,
      hasTargetPhone: Boolean(targetPhone),
    })
  ) {
    const res = await sendNotifySmsBatch({
      recipients: [targetPhone],
      message: msg,
      whatsappMessage: whatsappMsg,
      preferWhatsapp: true,
      senderId: db.settings.notifySenderId,
      contactNames: { [targetPhone]: order.customerName },
    });
    if (res.recipientCount > 0) {
      notified = true;
    }
    db.smsAlerts.unshift(
      buildSmsDispatchAlert({
        orderId: order.id,
        orderNumber: order.orderNumber,
        title: pushFirst ? `${stageTitle} (SMS fallback)` : stageTitle,
        message: msg,
        res,
      }),
    );
    if (db.smsAlerts.length > 150) {
      db.smsAlerts = db.smsAlerts.slice(0, 150);
    }
    if (res.deliveryChannel === "both") {
      void recordNotificationDeliveryLog({
        accountId: order.customerAccountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        eventType: smsEventMap[status],
        channel: "sms",
        recipient: targetPhone,
        status: "sent",
        providerMessage: res.providerMessage,
      });
      void recordNotificationDeliveryLog({
        accountId: order.customerAccountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        eventType: smsEventMap[status],
        channel: "whatsapp",
        recipient: targetPhone,
        status: "sent",
        providerMessage: res.providerMessage,
      });
    } else {
      void recordNotificationDeliveryLog({
        accountId: order.customerAccountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        eventType: smsEventMap[status],
        channel: res.deliveryChannel === "whatsapp" ? "whatsapp" : "sms",
        recipient: targetPhone,
        status: res.channel === "notify" ? "sent" : "preview",
        providerMessage: res.providerMessage,
      });
    }
  }

  if (!pushFirst) {
    await trySendWebPush();
  }

  // Send the "You have been Chopified!" congratulatory delivery email & receipt via Resend
  if (status === "delivered" && !order.chopifiedEmailSentAt) {
    if (!customerEmail) {
      console.warn(
        `[Chopify] Skipped Chopified receipt email for ${order.orderNumber}: no customer email found.`,
      );
      void recordNotificationDeliveryLog({
        accountId: order.customerAccountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        eventType: "chopified_email",
        channel: "email",
        recipient: targetPhone || order.customerName,
        status: "failed",
        providerMessage: "No registered email address found on customer account.",
      });
      appendAudit(
        db,
        "System (Email)",
        order.orderNumber,
        "Chopified delivery email skipped",
        "No registered email address found on customer account.",
      );
    } else {
      const paymentLabel =
        order.paymentProvider === "korapay"
          ? "Moolre (food paid online)"
          : order.paymentMode === "momo"
            ? "Mobile Money"
            : "Cash on delivery";
      const paymentStatusLabel =
        order.paymentMode === "cash"
          ? "Paid on delivery"
          : order.momoConfirmed
            ? "Paid"
            : "Pending verification";
      const proofLabel =
        order.deliveryProofMethod === "pin"
          ? "4-digit handover PIN verified"
          : order.deliveryProofMethod === "photo"
            ? "Delivery photo verified"
            : "Completed by Operations";
      const emailRes = await sendChopifiedDeliveredEmail({
        to: customerEmail,
        customerName: order.customerName,
        orderNumber: order.orderNumber,
        vendorName: order.vendorName,
        dropPoint: order.dropPoint,
        items: order.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          pricePesewas: item.price_pesewas,
        })),
        foodTotalPesewas: order.foodTotalPesewas,
        deliveryFeePesewas: order.deliveryFeePesewas,
        paymentLabel,
        paymentStatusLabel,
        deliveredAt: order.deliveredAt ?? new Date().toISOString(),
        courierName: order.assignedCourierName,
        proofLabel,
      });
      if (emailRes.sent) {
        order.chopifiedEmailSentAt = new Date().toISOString();
      }
      void recordNotificationDeliveryLog({
        accountId: order.customerAccountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        eventType: "chopified_email",
        channel: "email",
        recipient: customerEmail,
        status: emailRes.sent ? "sent" : emailRes.channel === "preview" ? "preview" : "failed",
        providerMessage: emailRes.message,
      });
      appendAudit(
        db,
        "System (Email)",
        order.orderNumber,
        "Chopified delivery email",
        emailRes.sent
          ? `Sent receipt to ${customerEmail} via Resend.`
          : `Not sent (${emailRes.channel}): ${emailRes.message}`,
      );
    }
  }

  return notified;
}

async function completeDeliveredOrderForCourier(
  db: OpsDatabase,
  accounts: AccountProfile[],
  order: ConnectedOrder,
  caller: NonNullable<Awaited<ReturnType<typeof getAccountFromToken>>>,
  auditTitle: string,
  auditDetail: string,
  proof?: { method: DeliveryProofMethod; photoUrl?: string | null; note?: string },
): Promise<boolean> {
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const wasDelivered = order.status === "delivered";
  const completedAt = new Date().toISOString();
  const safeProofPhoto =
    proof?.method === "photo" && isSafeDeliveryProofUrl(proof.photoUrl)
      ? proof.photoUrl!.trim()
      : null;
  const updatedOrder: ConnectedOrder = {
    ...order,
    status: "delivered",
    deliveredAt: order.deliveredAt ?? (wasDelivered ? previousUpdatedAt : completedAt),
    updatedAt: completedAt,
    ...(proof
      ? {
          deliveryProofMethod: proof.method,
          deliveryProofPhotoUrl: safeProofPhoto ?? order.deliveryProofPhotoUrl ?? null,
          deliveryProofNote: (proof.note ?? "").trim().slice(0, 180),
        }
      : {}),
    ...(order.dispatchTier === "institutional_two_tier"
      ? { handoffStage: "delivered" as const }
      : {}),
    ...(!order.assignedCourierId
      ? {
          assignedCourierId: caller.account?.id ?? "admin",
          assignedCourierName: caller.account?.fullName || "Verified Courier",
          assignedCourierPhone: caller.account?.phone || "",
        }
      : {}),
  };
  const courierId =
    updatedOrder.footCourierId || updatedOrder.assignedCourierId || caller.account?.id;
  const isRegisteredCourier = accounts.some(
    (account) => account.id === courierId && account.role === "courier",
  );
  updatedOrder.assignedCourierPhotoUrl =
    getCourierPhotoUrlForId(accounts, updatedOrder.assignedCourierId) ??
    sanitizeCourierPhotoUrl(caller.account?.courierProfile?.profilePhotoUrl) ??
    updatedOrder.assignedCourierPhotoUrl ??
    null;
  // Deduct configurable % courier platform commission (default 20%) directly from each participating
  // courier's Security Bond upon delivery completion (e.g. 20% of GH¢20 = GH¢4 deducted from bond).
  const commissionBps = clampCourierCommissionBps(
    updatedOrder.courierCommissionBpsSnapshot ??
      db.settings.courierCommissionBps ??
      DEFAULT_COURIER_COMMISSION_BPS,
  );
  const commissionPctText = `${(commissionBps / 100).toFixed(commissionBps % 100 === 0 ? 0 : 1)}%`;

  const bondCharges: Array<{
    targetCourierId: string;
    grossPesewas: number;
    chargePesewas: number;
  }> = [];
  const hasDistinctFootCourier =
    Boolean(updatedOrder.footCourierId) &&
    updatedOrder.footCourierId !== updatedOrder.assignedCourierId;

  if (hasDistinctFootCourier) {
    if (updatedOrder.assignedCourierId && updatedOrder.assignedCourierId !== "admin") {
      const riderGross =
        typeof updatedOrder.outsideRiderGrossPesewas === "number"
          ? updatedOrder.outsideRiderGrossPesewas
          : updatedOrder.deliveryFeePesewas;
      bondCharges.push({
        targetCourierId: updatedOrder.assignedCourierId,
        grossPesewas: riderGross,
        chargePesewas: computeCourierBondCommissionPesewas(riderGross, commissionBps),
      });
    }
    if (updatedOrder.footCourierId && updatedOrder.footCourierId !== "admin") {
      const footGross =
        typeof updatedOrder.footCourierGrossPesewas === "number"
          ? updatedOrder.footCourierGrossPesewas
          : updatedOrder.deliveryWindow === "outside_break"
            ? (db.settings.footCourierOffBreakFeePesewas ??
              DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS)
            : (db.settings.footCourierBreakFeePesewas ?? DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS);
      bondCharges.push({
        targetCourierId: updatedOrder.footCourierId,
        grossPesewas: footGross,
        chargePesewas: computeCourierBondCommissionPesewas(footGross, commissionBps),
      });
    }
  } else if (courierId && courierId !== "admin") {
    const gross = updatedOrder.deliveryFeePesewas;
    bondCharges.push({
      targetCourierId: courierId,
      grossPesewas: gross,
      chargePesewas: computeCourierBondCommissionPesewas(gross, commissionBps),
    });
  }

  let supabaseHandledOrderUpdate = false;
  let serviceChargeRecorded = false;
  if (!wasDelivered && bondCharges.length > 0) {
    for (let idx = 0; idx < bondCharges.length; idx++) {
      const { targetCourierId, chargePesewas } = bondCharges[idx]!;
      const isTargetRegistered = accounts.some(
        (account) => account.id === targetCourierId && account.role === "courier",
      );
      if (!isTargetRegistered) continue;
      const sec = getCourierSecurityRecord(db, targetCourierId);
      if (hasSupabaseAdminConfig() && idx === 0) {
        const rpcRes = await settleCourierDeliveryCharge({
          orderId: updatedOrder.id,
          expectedUpdatedAt: previousUpdatedAt,
          orderData: serializeOrder(updatedOrder),
          courierAccountId: targetCourierId,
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
            : nextBond <= 0
              ? "unpaid"
              : sec.securityBondStatus;
          db.courierSecurity[targetCourierId] = {
            ...sec,
            securityBondPesewas: nextBond,
            securityBondStatus: nextStatus,
          };
        }
      } else if (hasSupabaseAdminConfig() && idx > 0 && chargePesewas > 0) {
        const bondRef = `delivery:${updatedOrder.orderNumber}:${targetCourierId.slice(0, 6)}`;
        let secondLegHandled = false;
        try {
          const rpcRes = await deductCourierBondCommission({
            courierAccountId: targetCourierId,
            chargePesewas,
            reference: bondRef,
            note: `${commissionPctText} platform fee (GH¢${(chargePesewas / 100).toFixed(2)}) deducted from Security Bond for ${updatedOrder.orderNumber} (gate handoff leg).`,
          });
          secondLegHandled = true;
          if (isRecord(rpcRes)) {
            const nextBond =
              typeof rpcRes["bondBalancePesewas"] === "number"
                ? rpcRes["bondBalancePesewas"]
                : sec.securityBondPesewas;
            const nextStatusRaw = rpcRes["bondStatus"];
            const nextStatus = courierBondStatuses.has(nextStatusRaw as CourierSecurityBondStatus)
              ? (nextStatusRaw as CourierSecurityBondStatus)
              : nextBond <= 0
                ? "unpaid"
                : sec.securityBondStatus;
            db.courierSecurity[targetCourierId] = {
              ...sec,
              securityBondPesewas: nextBond,
              securityBondStatus: nextStatus,
            };
            if (rpcRes["alreadyDeducted"] !== true) {
              serviceChargeRecorded = true;
            }
          }
        } catch (rpcErr) {
          const msg = rpcErr instanceof Error ? rpcErr.message : String(rpcErr);
          if (!/does not exist|could not find the function|schema cache/i.test(msg)) {
            throw rpcErr;
          }
        }
        if (!secondLegHandled) {
          const alreadyDeducted = db.courierBondLedger.some(
            (entry) =>
              entry.courierId === targetCourierId &&
              entry.kind === "service_charge_deducted" &&
              entry.reference === bondRef,
          );
          if (!alreadyDeducted) {
            const { deductedPesewas, nextBalancePesewas } = deductBondServiceCharge(
              sec.securityBondPesewas,
              chargePesewas,
            );
            db.courierSecurity[targetCourierId] = {
              ...sec,
              securityBondPesewas: nextBalancePesewas,
              securityBondStatus: nextBalancePesewas <= 0 ? "unpaid" : sec.securityBondStatus,
            };
            if (deductedPesewas > 0) {
              db.courierBondLedger.unshift({
                id: `bond-${randomUUID().slice(0, 8)}`,
                courierId: targetCourierId,
                kind: "service_charge_deducted",
                amountPesewas: -deductedPesewas,
                balanceAfterPesewas: nextBalancePesewas,
                reference: bondRef,
                note: `${commissionPctText} platform fee (GH¢${(deductedPesewas / 100).toFixed(2)}) deducted from Security Bond for ${updatedOrder.orderNumber} (gate handoff leg).`,
                createdAt: completedAt,
              });
              serviceChargeRecorded = true;
            }
          }
        }
      } else if (chargePesewas > 0) {
        const bondRef = `delivery:${updatedOrder.orderNumber}:${targetCourierId.slice(0, 6)}`;
        const alreadyDeducted = db.courierBondLedger.some(
          (entry) =>
            entry.courierId === targetCourierId &&
            entry.kind === "service_charge_deducted" &&
            (entry.reference === bondRef ||
              entry.reference === `delivery:${updatedOrder.orderNumber}` ||
              entry.reference === `delivery:${updatedOrder.id}`),
        );
        if (!alreadyDeducted) {
          const { deductedPesewas, nextBalancePesewas } = deductBondServiceCharge(
            sec.securityBondPesewas,
            chargePesewas,
          );
          db.courierSecurity[targetCourierId] = {
            ...sec,
            securityBondPesewas: nextBalancePesewas,
            securityBondStatus: nextBalancePesewas <= 0 ? "unpaid" : sec.securityBondStatus,
          };
          if (deductedPesewas > 0) {
            db.courierBondLedger.unshift({
              id: `bond-${randomUUID().slice(0, 8)}`,
              courierId: targetCourierId,
              kind: "service_charge_deducted",
              amountPesewas: -deductedPesewas,
              balanceAfterPesewas: nextBalancePesewas,
              reference: bondRef,
              note: `${commissionPctText} platform fee (GH¢${(deductedPesewas / 100).toFixed(2)}) deducted from Security Bond for ${updatedOrder.orderNumber}.`,
              createdAt: completedAt,
            });
            serviceChargeRecorded = true;
          }
          const alertThreshold =
            sec.lowBondAlertThresholdPesewas ?? DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS;
          if (isBondBelowAlertThreshold(nextBalancePesewas, alertThreshold)) {
            const courierAcc = accounts.find((a) => a.id === targetCourierId);
            db.smsAlerts.unshift({
              id: `sms-${randomUUID().slice(0, 8)}`,
              orderId: updatedOrder.id,
              orderNumber: updatedOrder.orderNumber,
              title: "Low security bond",
              recipientCount: courierAcc?.phone ? 1 : 0,
              recipientsMasked: courierAcc?.phone
                ? [`${courierAcc.phone.slice(0, 6)}•••${courierAcc.phone.slice(-3)}`]
                : [],
              channel: "preview",
              message: `Low Security Bond alert: GH¢${(nextBalancePesewas / 100).toFixed(2)} left (threshold GH¢${(alertThreshold / 100).toFixed(2)}). Top up via Moolre to keep taking drops.`,
              createdAt: completedAt,
            });
          }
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

  const beforeEmailSentAt = order.chopifiedEmailSentAt;
  if (!wasDelivered) {
    try {
      await notifyCustomerOrderStatus(db, accounts, order, "delivered");
    } catch (err) {
      console.warn("[Chopify] Could not send delivered notification:", err);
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
  } else if (!beforeEmailSentAt && order.chopifiedEmailSentAt) {
    // Persist chopifiedEmailSentAt set after the Supabase delivery RPC completed.
    await updateLiveOrder(order, order.updatedAt ?? completedAt);
  }
  writeOpsDb(db);
  return serviceChargeRecorded;
}

export async function markCourierOrderDelivered(
  token: string | null | undefined,
  input: {
    orderId: string;
    code?: string;
    deliveryProofPhotoUrl?: string;
    deliveryProofNote?: string;
  },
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
    order.assignedCourierId !== caller.account?.id &&
    order.footCourierId !== caller.account?.id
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

  let proof: { method: DeliveryProofMethod; photoUrl?: string | null; note?: string } | undefined;
  let auditTitle = "Order marked delivered";
  let auditDetail = `Delivered at ${order.dropPoint}.`;

  if (order.status !== "delivered") {
    const validation = validateDeliveryProof({
      expectedCode: order.handoverCode,
      code: input.code ?? null,
      photoUrl: input.deliveryProofPhotoUrl ?? null,
    });
    if (!validation.ok) {
      if (validation.reason === "wrong_pin") {
        const previousUpdatedAt = order.updatedAt ?? order.createdAt;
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
        const attemptsLeft = Math.max(0, 3 - order.failedHandoverAttempts);
        throw new Error(
          locked
            ? "3 wrong handover PIN attempts. Delivery is now locked for coordinator review."
            : `Wrong 4-digit handover PIN. ${attemptsLeft} attempt(s) left before lockout.`,
        );
      }
      if (caller.role === "courier") {
        if (validation.reason === "invalid_pin_format") {
          throw new Error("Enter all 4 digits of the customer's handover PIN.");
        }
        if (validation.reason === "invalid_photo") {
          throw new Error(
            "Upload a valid delivery photo (JPG, PNG, or WebP) as proof of delivery.",
          );
        }
        throw new Error(
          "Proof of delivery required: enter the customer's 4-digit handover PIN or upload a delivery photo.",
        );
      }
    } else if (validation.method === "pin") {
      proof = { method: "pin" };
      auditTitle = "Handover verified & delivered (PIN)";
      auditDetail = `4-digit PIN verified at ${order.dropPoint}.`;
    } else {
      const note = (input.deliveryProofNote ?? "").trim().slice(0, 180);
      proof = { method: "photo", photoUrl: validation.photoUrl, note };
      auditTitle = "Delivered with photo proof";
      auditDetail = `Delivery photo uploaded at ${order.dropPoint}${note ? ` · ${note}` : ""}.`;
    }
  }

  const serviceChargeRecorded = await completeDeliveredOrderForCourier(
    db,
    accounts,
    order,
    caller,
    auditTitle,
    auditDetail,
    proof,
  );
  return {
    order: caller.role === "admin" ? order : redactOrderForCourier(order),
    serviceChargeRecorded,
  };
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
    order.assignedCourierId !== caller.account?.id &&
    order.footCourierId !== caller.account?.id
  ) {
    throw new Error("This delivery run is assigned to another courier.");
  }
  if (order.status === "locked") {
    return {
      ok: false,
      locked: true,
      attemptsLeft: 0,
      order: caller.role === "admin" ? order : redactOrderForCourier(order),
    };
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode === order.handoverCode) {
    const serviceChargeRecorded = await completeDeliveredOrderForCourier(
      db,
      accounts,
      order,
      caller,
      "Handover verified & delivered (PIN)",
      `4-digit code verified at ${order.dropPoint}.`,
      { method: "pin" },
    );
    return {
      ok: true,
      locked: false,
      attemptsLeft: 3,
      order: caller.role === "admin" ? order : redactOrderForCourier(order),
      serviceChargeRecorded,
    };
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
    order: caller.role === "admin" ? order : redactOrderForCourier(order),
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
    throw new Error(`Payment ledger returned an invalid ${label}.`);
  }
  return parsed;
}

function signedIntegerField(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Payment ledger returned an invalid ${label}.`);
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
    throw new Error("Payment ledger returned an invalid vendor commission status.");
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
  vendorRateBps = 800,
): VendorCommissionStatement {
  const window = getVendorStatementWindow(now);
  const periodStartMs = Date.parse(`${window.periodStart}T00:00:00.000Z`);
  const periodEndMs = Date.parse(window.issuedAt);
  // Exclude KoraPay-settled orders whose commission was already retained automatically at source
  const deliveredOrders = orders.filter((order) => {
    if (order.vendorId !== vendorId || order.status !== "delivered") return false;
    if (isOrderCommissionDeductedAtSource(order)) return false;
    const deliveredAt = Date.parse(order.deliveredAt || order.updatedAt || order.createdAt);
    return deliveredAt >= periodStartMs && deliveredAt <= periodEndMs;
  });
  const computed = computeWeeklyCommissionOffset(deliveredOrders, vendorRateBps);
  return {
    periodStart: window.periodStart,
    periodEnd: window.periodEnd,
    orderCount: computed.orderCount,
    foodSubtotalPesewas: computed.foodSubtotalPesewas,
    commissionBps: vendorRateBps,
    grossCommissionPesewas: computed.grossCommissionPesewas,
    discountReimbursementPesewas: computed.discountReimbursementPesewas,
    vendorCreditSurplusPesewas: computed.vendorCreditSurplusPesewas,
    amountDuePesewas: computed.amountDuePesewas,
    status:
      computed.amountDuePesewas === 0 && window.status === "overdue" ? "issued" : window.status,
    issuedAt: window.issuedAt,
    dueAt: window.dueAt,
    graceUntil: window.graceUntil,
  };
}

async function getCurrentVendorCommissionStatement(
  orders: ConnectedOrder[],
  vendorId: string,
  vendorRateBps = 800,
): Promise<VendorCommissionStatement> {
  const statement = buildVendorCommissionStatement(orders, vendorId, new Date(), vendorRateBps);
  if (!hasSupabaseAdminConfig()) return statement;
  try {
    const persisted = await upsertVendorCommissionStatement({ vendorId, ...statement });
    const openStatement = await getVendorOpenCommissionStatement(vendorId);
    const normalized = openStatement
      ? normalizeVendorCommissionStatement(openStatement)
      : normalizeVendorCommissionStatement(persisted);
    return {
      ...normalized,
      grossCommissionPesewas: statement.grossCommissionPesewas ?? normalized.amountDuePesewas,
      discountReimbursementPesewas: statement.discountReimbursementPesewas ?? 0,
      vendorCreditSurplusPesewas: statement.vendorCreditSurplusPesewas ?? 0,
      amountDuePesewas:
        normalized.status === "paid" ? normalized.amountDuePesewas : statement.amountDuePesewas,
    };
  } catch (err) {
    console.warn(
      "[Chopify] Vendor commission statement RPC unavailable; using computed statement:",
      err instanceof Error ? err.message : err,
    );
    return statement;
  }
}

const VENDOR_PORTAL_RECONCILE_COOLDOWN_MS = 45_000;
const vendorPortalReconcileAtMap = new Map<string, number>();

export async function getVendorPortalData(
  token: string | null | undefined,
): Promise<VendorPortalData> {
  const db = readOpsDb();
  const claims = verifySessionToken(token);
  const accounts = await listRegisteredAccountsInternal().catch(() => []);
  await Promise.all([
    loadLiveOrders(db).catch((err) => {
      console.warn(
        "[Chopify] loadLiveOrders fallback in getVendorPortalData:",
        err instanceof Error ? err.message : err,
      );
    }),
    loadCourierRatings(db).catch(() => {}),
    loadVendorAndDishRatings(db).catch(() => {}),
    claims?.role === "vendor"
      ? loadVendorWalletAndPayouts(db, claims.sub).catch(() => {})
      : Promise.resolve(),
  ]);
  if (claims?.role === "vendor") {
    const nowMs = Date.now();
    const lastReconcileAt = vendorPortalReconcileAtMap.get(claims.sub) ?? 0;
    if (nowMs - lastReconcileAt >= VENDOR_PORTAL_RECONCILE_COOLDOWN_MS) {
      vendorPortalReconcileAtMap.set(claims.sub, nowMs);
      const vendorAcct = accounts.find((a) => a.id === claims.sub);
      await reconcileVendorPayoutsAndOrphans(db, claims.sub, vendorAcct).catch(() => {});
      // Quietly verify up to 3 recent unpaid Moolre orders for this vendor so any customer payment
      // already confirmed by Moolre immediately flips to paid & appears on the kitchen board.
      if (isMoolreConfigured()) {
        const sixHoursAgoMs = nowMs - 6 * 60 * 60 * 1000;
        const pendingMoolre = db.orders
          .filter(
            (o) =>
              o.vendorId === claims.sub &&
              isUnpaidMoolreOrderHiddenFromVendor(o) &&
              !["cancelled", "delivered"].includes(o.status) &&
              getOrderCandidateKorapayReferences(o).length > 0 &&
              new Date(o.updatedAt || o.createdAt).getTime() >= sixHoursAgoMs,
          )
          .slice(0, 3);
        let reconciledAny = false;
        for (const candidate of pendingMoolre) {
          const refs = getOrderCandidateKorapayReferences(candidate);
          const charge = resolveKorapayOrderCharge(candidate);
          const expectedPayable = charge.payable
            ? charge.chargePesewas
            : customerFoodPayablePesewas(candidate);
          for (const ref of refs) {
            try {
              const verified = await verifyMoolreTransaction(ref);
              if (
                verified.status === "success" &&
                verified.currency === "GHS" &&
                matchesMoolreAmountWithFeeTolerance(verified.amountPesewas, expectedPayable)
              ) {
                await notifyVendorAfterKorapayOrderPaid(candidate.id, ref);
                reconciledAny = true;
                break;
              }
            } catch {
              // Non-fatal background check; order remains hidden until Moolre confirms.
            }
          }
        }
        if (reconciledAny) {
          const freshDb = readOpsDb();
          await loadLiveOrders(freshDb);
          db.orders = freshDb.orders;
        }
      }
    }
  }

  await autoPromoteExpiredPreparingOrders(db, accounts).catch(() => {});

  const isVendorOrAdmin = claims?.role === "vendor" || claims?.role === "admin";
  const mergedVendors = getMergedVendors(db, accounts);
  const myVendor =
    claims?.role === "vendor" ? mergedVendors.find((v) => v.id === claims.sub) : undefined;
  const orders = isVendorOrAdmin
    ? attachCourierPhotos(
        db.orders.filter((o) => {
          if (claims?.role === "admin") return true;
          if (o.vendorId !== claims?.sub) return false;
          // Never show unpaid Moolre orders on the vendor dashboard until payment is verified.
          if (isUnpaidMoolreOrderHiddenFromVendor(o)) return false;
          return true;
        }),
        accounts,
        db.courierRatings,
        db.vendorRatings,
        db.dishRatings,
      ).map((o) => ({
        ...o,
        vendorPrepMinutes:
          o.vendorPrepMinutes ?? db.vendorKitchenControls?.[o.vendorId]?.prepMinutes ?? 25,
        customerEmailRegistered: Boolean(findCustomerAccountForOrder(o, accounts)?.email),
      }))
    : [];
  const commissionStatement =
    claims?.role === "vendor"
      ? await getCurrentVendorCommissionStatement(
          db.orders,
          claims.sub,
          myVendor?.commissionBps ?? db.vendorRatesBps[claims.sub] ?? 800,
        )
      : undefined;
  const ratingSummaries = buildPublicRatingSummaries(db);
  const myRatingSummary =
    claims?.role === "vendor" ? ratingSummaries.vendorRatings[claims.sub] : undefined;
  const myWalletEntries =
    claims?.role === "vendor"
      ? db.vendorWalletEntries
          .filter((entry) => entry.vendorId === claims.sub)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];
  const myPayouts =
    claims?.role === "vendor"
      ? db.vendorPayouts
          .filter((payout) => payout.vendorId === claims.sub)
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      : [];
  const walletSummary =
    claims?.role === "vendor" ? summarizeVendorWallet(myWalletEntries) : undefined;
  const vendorCommissionBps =
    claims?.role === "vendor"
      ? (myVendor?.commissionBps ??
        db.vendorRatesBps[claims.sub] ??
        db.settings.defaultVendorCommissionBps ??
        DEFAULT_VENDOR_COMMISSION_BPS)
      : (db.settings.defaultVendorCommissionBps ?? DEFAULT_VENDOR_COMMISSION_BPS);
  const nowPortalIso = new Date().toISOString();
  const unlockHourGhana = db.settings.eodWithdrawalUnlockHourGhana ?? DEFAULT_EOD_UNLOCK_HOUR_GHANA;
  const myControls = claims?.role === "vendor" ? db.vendorKitchenControls?.[claims.sub] : undefined;
  let autoPayoutSchedule =
    claims?.role === "vendor"
      ? computeVendorAutoPayoutSchedule({
          frequency: myControls?.payoutFrequency ?? "daily",
          nowIso: nowPortalIso,
          cycleAnchorIso: myControls?.payoutCycleAnchorIso ?? null,
          lastAutoPayoutPeriodKey: myControls?.lastAutoPayoutPeriodKey ?? null,
          unlockHourGhana,
          closeHourGhana: EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
        })
      : undefined;

  // Automatic scheduled disbursement: when Daily 6:00 PM GMT or Weekly Day 7 12:00 PM GMT is due,
  // auto-disburse eligible verified delivered orders once per cycle period (idempotent).
  if (
    claims?.role === "vendor" &&
    token &&
    autoPayoutSchedule?.isAutoPayoutDueNow &&
    isMoolreConfigured()
  ) {
    const preBuckets = computeAllVendorWithdrawalBuckets(
      db.orders,
      vendorCommissionBps,
      nowPortalIso,
      claims.sub,
      { enforceEodEscrow: autoPayoutSchedule.frequency === "daily", unlockHourGhana },
    );
    const dueBucket =
      autoPayoutSchedule.frequency === "weekly" ? preBuckets.weekly : preBuckets.all;
    if (dueBucket.netWithdrawablePesewas >= MIN_VENDOR_PAYOUT_PESEWAS && dueBucket.orderCount > 0) {
      try {
        const nextControls: VendorKitchenControlState = {
          prepMinutes: 25,
          ordersPaused: false,
          maxPlatesPerBatch: null,
          soldOutItemIds: [],
          cutoffReminderMinutes: 15,
          ...myControls,
          lastAutoPayoutPeriodKey: autoPayoutSchedule.periodKey,
          updatedAt: nowPortalIso,
        };
        db.vendorKitchenControls[claims.sub] = nextControls;
        writeOpsDb(db);
        const vendorAccount = accounts.find((a) => a.id === claims.sub);
        const resolvedNetwork = normalizeMomoNetwork(
          vendorAccount?.vendorProfile?.momoNetwork || "mtn",
        );
        if (resolvedNetwork) {
          const autoPayout = await requestVendorPayout(token, {
            vendorId: claims.sub,
            momoNetwork: resolvedNetwork,
            period: autoPayoutSchedule.frequency === "weekly" ? "weekly" : "all",
            withdrawAll: true,
            bypassWindowForScheduledWeekly: autoPayoutSchedule.frequency === "weekly",
          });
          if (autoPayout) {
            myPayouts.unshift(autoPayout);
          }
        }
        autoPayoutSchedule = computeVendorAutoPayoutSchedule({
          frequency: nextControls.payoutFrequency ?? "daily",
          nowIso: nowPortalIso,
          cycleAnchorIso: nextControls.payoutCycleAnchorIso ?? null,
          lastAutoPayoutPeriodKey: nextControls.lastAutoPayoutPeriodKey ?? null,
          unlockHourGhana,
          closeHourGhana: EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
        });
      } catch {
        // Non-fatal: vendor can still manually withdraw during the 6:00 PM – 10:00 PM GMT window.
      }
    }
  }

  const moolreWithdrawalBuckets =
    claims?.role === "vendor"
      ? computeAllVendorWithdrawalBuckets(
          db.orders,
          vendorCommissionBps,
          nowPortalIso,
          claims.sub,
          {
            enforceEodEscrow: true,
            unlockHourGhana,
          },
        )
      : undefined;
  const myVendorAccount =
    claims?.role === "vendor" ? accounts.find((a) => a.id === claims.sub) : undefined;
  const savedSurveyFallback =
    claims?.role === "vendor" ? db.vendorTechSurveys?.[claims.sub] : undefined;
  const techExperienceScore =
    myVendorAccount?.vendorProfile?.techExperienceScore ?? savedSurveyFallback?.score ?? null;
  const techSurveyCompletedAt =
    myVendorAccount?.vendorProfile?.techSurveyCompletedAt ??
    savedSurveyFallback?.completedAt ??
    null;
  const dashboardMode: "simple" | "full" =
    myVendorAccount?.vendorProfile?.dashboardMode ??
    savedSurveyFallback?.dashboardMode ??
    resolveVendorDashboardMode(techExperienceScore);

  const vendorAuditTrail =
    claims?.role === "vendor"
      ? filterVendorAuditTrail(Array.isArray(db.auditLog) ? db.auditLog : [], {
          vendorId: claims.sub,
          vendorName: myVendor?.name || myVendorAccount?.vendorProfile?.shopName || "",
          ownerName: myVendorAccount?.fullName || "",
          orderNumbers: orders.map((o) => o.orderNumber),
          payoutReferences: myPayouts.map((p) => p.reference),
        })
      : [];

  let myMenuItems: MenuItemRow[] | undefined;
  if (claims?.role === "vendor") {
    const deletedItemsSet = new Set(
      Array.isArray(db.deletedMenuItemIds) ? db.deletedMenuItemIds : [],
    );
    const overrides = db.menuItemOverrides ?? {};
    const vendorItemMap = new Map<string, MenuItemRow>();
    try {
      const reader = getSupabaseAdminClient() ?? publicSupabase;
      const { data } = await reader
        .from("menu_items")
        .select("*")
        .eq("vendor_id", claims.sub)
        .order("id")
        .limit(200);
      for (const row of data ?? []) {
        if (deletedItemsSet.has(row.id)) continue;
        const ov = overrides[row.id];
        vendorItemMap.set(row.id, ov ? { ...row, ...ov } : row);
      }
    } catch {
      // Fall back to local custom items
    }
    for (const custom of Array.isArray(db.customMenuItems) ? db.customMenuItems : []) {
      if (custom.vendor_id !== claims.sub || deletedItemsSet.has(custom.id)) continue;
      if (!vendorItemMap.has(custom.id)) {
        const ov = overrides[custom.id];
        vendorItemMap.set(custom.id, ov ? { ...custom, ...ov } : custom);
      }
    }
    myMenuItems = Array.from(vendorItemMap.values());
  }

  return {
    authenticated: isVendorOrAdmin,
    viewerRole: claims?.role === "vendor" || claims?.role === "admin" ? claims.role : null,
    settings: db.settings,
    handoverPoints: db.handoverPoints.filter((h) => h.active),
    vendors: mergedVendors,
    vendorSettlements: db.vendorSettlements,
    ...(commissionStatement ? { commissionStatement } : {}),
    ...(myVendor ? { payoutMode: myVendor.payoutMode } : {}),
    ...(claims?.role === "vendor"
      ? {
          techExperienceScore,
          dashboardMode,
          techSurveyCompletedAt,
          auditTrail: vendorAuditTrail,
          ...(myMenuItems ? { myMenuItems } : {}),
        }
      : {}),
    ...(walletSummary ? { walletSummary } : {}),
    ...(moolreWithdrawalBuckets ? { moolreWithdrawalBuckets } : {}),
    ...(autoPayoutSchedule ? { autoPayoutSchedule } : {}),
    ...(claims?.role === "vendor"
      ? { walletEntries: myWalletEntries.slice(0, 50), payouts: myPayouts.slice(0, 50) }
      : {}),
    korapayConfigured: isMoolreConfigured(),
    ratingAverage: myRatingSummary?.average ?? null,
    ratingCount: myRatingSummary?.count ?? 0,
    recentReviews: myRatingSummary?.recentReviews ?? [],
    ...(claims?.role === "vendor"
      ? {
          dishRatings: db.dishRatings
            .filter((r) => r.vendorId === claims.sub)
            .map((r) => ({ menuItemId: r.menuItemId, rating: r.rating })),
          kitchenControls: db.vendorKitchenControls?.[claims.sub] ?? {
            prepMinutes: 25,
            ordersPaused: false,
            maxPlatesPerBatch: null,
            soldOutItemIds: [],
            cutoffReminderMinutes: 15,
          },
          ...(db.partnerRejectionReasons?.[claims.sub]
            ? { rejectionReason: db.partnerRejectionReasons[claims.sub] }
            : {}),
        }
      : {}),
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
  const statement = await getCurrentVendorCommissionStatement(
    db.orders,
    caller.account.id,
    db.vendorRatesBps[caller.account.id] ?? 800,
  );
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
      const pending = await getMoolrePaymentStatus(
        caller.account.id,
        rawStatement["payment_reference"],
      );
      if (isRecord(pending) && pending["status"] === "pending") {
        if (typeof pending["checkout_url"] !== "string" || !pending["checkout_url"]) {
          throw new Error("A Moolre checkout is already being prepared. Try again shortly.");
        }
        return {
          reference: rawStatement["payment_reference"],
          checkoutUrl: pending["checkout_url"],
        };
      }
    }
  }

  return createMoolreCheckout({
    accountId: caller.account.id,
    amountPesewas: statement.amountDuePesewas,
    customerEmail: caller.account.email ?? "",
    customerName: caller.account.fullName || "Chopify Vendor",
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

  if (
    order.paymentProvider === "korapay" &&
    caller.role === "vendor" &&
    input.momoConfirmed === true &&
    !order.momoConfirmed
  ) {
    throw new Error(
      "Moolre food payments are verified automatically by Moolre — manual confirmation is disabled.",
    );
  }
  if (
    order.paymentProvider === "korapay" &&
    !order.momoConfirmed &&
    input.status &&
    ["accepted", "preparing", "ready"].includes(input.status)
  ) {
    throw new Error("Wait for verified Moolre payment confirmation before preparing this order.");
  }
  if (
    order.isCustomOrder &&
    order.customQuoteStatus !== "approved" &&
    input.status &&
    ["accepted", "preparing", "ready"].includes(input.status)
  ) {
    throw new Error(
      "Send your price quote and wait for the customer to pay or approve before preparing this custom order.",
    );
  }
  if (
    order.paymentMode === "momo" &&
    order.paymentProvider === "manual_momo" &&
    !order.momoConfirmed &&
    input.momoConfirmed !== true &&
    input.status &&
    ["accepted", "preparing", "ready"].includes(input.status)
  ) {
    throw new Error(
      "Confirm that you received the customer's MoMo payment before processing this order.",
    );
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

  if (
    previousStatus !== order.status &&
    (order.status === "preparing" || order.status === "ready")
  ) {
    const accounts = await listRegisteredAccountsInternal();
    await notifyCustomerOrderStatus(db, accounts, order, order.status);
    if (order.status === "ready") {
      await syncCourierStateFromSupabase(db, accounts);
      await dispatchReadyForDeliverySmsToCouriers(db, accounts, order);
    }
  }

  const wasUnaccepted = previousStatus === "placed" || previousStatus === "awaiting_payment";
  if (
    wasUnaccepted &&
    previousStatus !== order.status &&
    ["accepted", "preparing", "ready", "cancelled"].includes(order.status) &&
    order.vendorId
  ) {
    void sendWebPushToAccount(
      order.vendorId,
      buildVendorOrderAlertPushPayload({
        orderNumber: order.orderNumber,
        stage: order.status === "cancelled" ? "cancelled" : "accepted",
      }),
    );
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
  if (caller.role !== "admin" && db.partnerStatuses[input.vendorId] === "pending" && input.active) {
    throw new Error("Your kitchen is awaiting Admin verification before it can open to customers.");
  }
  const nextStatus = input.active ? "active" : "paused";
  db.partnerStatuses[input.vendorId] = nextStatus;
  if (hasSupabaseAdminConfig()) {
    const supabase = getSupabaseAdminClient();
    if (supabase) {
      await supabase
        .from("vendors")
        .update({ is_open: nextStatus === "active" })
        .eq("id", input.vendorId);
    }
  }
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

export async function updateVendorPayoutMode(
  token: string | null | undefined,
  input: { vendorId: string; payoutMode: VendorPayoutMode; momoNetwork?: MomoNetwork | "" },
): Promise<{ payoutMode: VendorPayoutMode; momoNetwork: MomoNetwork | "" }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to change your payout method.");
  }
  if (caller.role === "vendor" && caller.account?.id !== input.vendorId) {
    throw new Error("You can only change payout settings for your own kitchen.");
  }
  const payoutMode = normalizeVendorPayoutMode(input.payoutMode);
  const momoNetwork =
    input.momoNetwork !== undefined ? normalizeMomoNetwork(input.momoNetwork) : undefined;
  const db = readOpsDb();
  db.vendorPayoutModes[input.vendorId] = payoutMode;
  const updatedAccount = await setVendorAccountPayoutMode(input.vendorId, payoutMode, momoNetwork);
  appendAudit(
    db,
    caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Admin",
    input.vendorId,
    "Updated vendor payout mode",
    payoutMode === "instant_momo"
      ? "Switched to Instant MoMo (customer pays directly to vendor MoMo and marks paid)."
      : "Switched to Moolre Next-Day Settlement (commission deducted automatically at source).",
  );
  writeOpsDb(db);
  return {
    payoutMode,
    momoNetwork: normalizeMomoNetwork(
      momoNetwork ?? updatedAccount?.vendorProfile?.momoNetwork ?? "",
    ),
  };
}

function applyVendorPayoutResolutionLocal(
  db: OpsDatabase,
  payout: VendorPayoutRecord,
  nextStatus: "processing" | "paid" | "failed" | "cancelled",
  opts: { providerReference?: string; transferFeePesewas?: number; reason?: string },
): { duplicate: boolean; payout: VendorPayoutRecord } {
  if (payout.status === "paid" || payout.status === "failed" || payout.status === "cancelled") {
    return { duplicate: true, payout };
  }
  const nowIso = new Date().toISOString();
  const feePesewas = Math.max(0, Math.round(opts.transferFeePesewas ?? 0));
  payout.status = nextStatus;
  if (opts.providerReference?.trim()) {
    payout.providerReference = opts.providerReference.trim().slice(0, 120);
  }
  if (nextStatus === "paid") {
    payout.platformTransferFeePesewas = feePesewas;
    payout.processedAt = nowIso;
    if (feePesewas > 0) {
      const debitEntry = db.vendorWalletEntries.find(
        (entry) => entry.payoutId === payout.id && entry.entryType === "payout_debit",
      );
      if (debitEntry) {
        debitEntry.platformFeePesewas = feePesewas;
      }
    }
  } else if (nextStatus === "failed" || nextStatus === "cancelled") {
    payout.failureReason = (opts.reason ?? "Payout rejected — funds returned to wallet").slice(
      0,
      240,
    );
    payout.processedAt = nowIso;
    const alreadyRefunded = db.vendorWalletEntries.some(
      (entry) => entry.payoutId === payout.id && entry.entryType === "payout_refund",
    );
    if (!alreadyRefunded) {
      db.vendorWalletEntries.unshift({
        id: `vw-${randomUUID().replace(/-/g, "")}`,
        vendorId: payout.vendorId,
        orderId: null,
        orderNumber: "",
        payoutId: payout.id,
        entryType: "payout_refund",
        grossFoodPesewas: 0,
        commissionBps: 0,
        commissionPesewas: 0,
        netAmountPesewas: payout.amountPesewas,
        platformFeePesewas: 0,
        settlesAt: nowIso,
        reference: payout.reference,
        note: payout.failureReason,
        createdAt: nowIso,
      });
    }
  }
  payout.updatedAt = nowIso;
  return { duplicate: false, payout };
}

export async function requestVendorPayout(
  token: string | null | undefined,
  input: {
    vendorId: string;
    amountPesewas?: number;
    momoNetwork: MomoNetwork;
    period?: VendorWithdrawalPeriod;
    withdrawAll?: boolean;
    bypassWindowForScheduledWeekly?: boolean;
  },
): Promise<VendorPayoutRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "vendor" || !caller.account) {
    throw new Error("Sign in as a Vendor to withdraw from your Moolre wallet.");
  }
  if (caller.account.id !== input.vendorId) {
    throw new Error("You can only withdraw from your own kitchen wallet.");
  }
  const network = normalizeMomoNetwork(input.momoNetwork);
  if (!network) {
    throw new Error("Select your Mobile Money network (MTN MoMo, Telecel Cash, or AT Money).");
  }

  // Always fetch the receiver strictly from the authenticated vendor's registered MoMo number.
  let rawMomo = (caller.account.vendorProfile?.momoNumber || "").trim();
  if (hasSupabaseAdminConfig() && (!rawMomo || !normalizeGhanaMomoForMoolre(rawMomo))) {
    const { url } = resolveSupabaseAdminEnv();
    const restHeaders = buildSupabaseRestAdminHeaders();
    if (url && restHeaders) {
      try {
        const vRes = await fetch(
          `${url}/rest/v1/vendors?select=momo_number&id=eq.${encodeURIComponent(caller.account.id)}&limit=1`,
          { headers: restHeaders },
        );
        if (vRes.ok) {
          const rows = (await vRes.json()) as unknown;
          if (Array.isArray(rows) && isRecord(rows[0])) {
            const dbMomo = String(rows[0]["momo_number"] ?? "").trim();
            if (dbMomo) rawMomo = dbMomo;
          }
        }
      } catch {
        // Fall through to account phone fallback below
      }
    }
  }
  if (!rawMomo) {
    rawMomo = (caller.account.phone || "").trim();
  }
  const receiverLocalMomo = normalizeGhanaMomoForMoolre(rawMomo);
  const normalizedMomo = normalizeGhanaPhone(rawMomo);
  if (!receiverLocalMomo || !normalizedMomo || normalizedMomo.length < 13) {
    throw new Error("Save a valid Ghana MoMo number in your Shop profile before withdrawing.");
  }
  const destinationName = (
    caller.account.vendorProfile?.momoAccountName ||
    caller.account.fullName ||
    "Vendor"
  ).trim();

  const db = readOpsDb();
  await Promise.all([loadLiveOrders(db), loadVendorWalletAndPayouts(db, caller.account.id)]);
  await reconcileVendorPayoutsAndOrphans(db, caller.account.id, caller.account).catch(() => {});
  const vendorEntries = db.vendorWalletEntries.filter(
    (entry) => entry.vendorId === caller.account!.id,
  );
  const summary = summarizeVendorWallet(vendorEntries);
  const currentMode = normalizeVendorPayoutMode(
    db.vendorPayoutModes[caller.account.id] ?? caller.account.vendorProfile?.payoutMode,
  );
  const vendorRateBps =
    db.vendorRatesBps[caller.account.id] ??
    db.settings.defaultVendorCommissionBps ??
    DEFAULT_VENDOR_COMMISSION_BPS;
  const nowIso = new Date().toISOString();
  const unlockHourGhana = db.settings.eodWithdrawalUnlockHourGhana ?? DEFAULT_EOD_UNLOCK_HOUR_GHANA;

  // Daily manual withdrawal window: strictly 6:00 PM – 10:00 PM Ghana time (UTC+0).
  const allowWeeklyNoonBypass = Boolean(
    (input as { bypassWindowForScheduledWeekly?: boolean }).bypassWindowForScheduledWeekly,
  );
  if (
    !allowWeeklyNoonBypass &&
    !isDailyWithdrawalWindowOpenGhana(nowIso, unlockHourGhana, EOD_WITHDRAWAL_CLOSE_HOUR_GHANA)
  ) {
    const h12 = unlockHourGhana > 12 ? unlockHourGhana - 12 : unlockHourGhana;
    const ampm = unlockHourGhana >= 12 ? "PM" : "AM";
    throw new Error(`Withdrawals open daily from ${h12}:00 ${ampm} to 10:00 PM Ghana time.`);
  }

  const usePeriodFlow = Boolean(input.period || input.withdrawAll);
  const resolvedPeriod: VendorWithdrawalPeriod = input.period ?? "all";
  const breakdown = computeVendorMoolreWithdrawalBreakdown(
    db.orders,
    resolvedPeriod,
    vendorRateBps,
    nowIso,
    caller.account.id,
    { enforceEodEscrow: !allowWeeklyNoonBypass, unlockHourGhana },
  );

  let requestedAmount = 0;
  const claimedOrders: Array<{
    order: ConnectedOrder;
    prevUpdatedAt: string;
    prevStatus: ConnectedOrder["vendorPayoutStatus"] | undefined;
  }> = [];

  if (usePeriodFlow) {
    if (breakdown.orderCount === 0 || breakdown.netWithdrawablePesewas <= 0) {
      if (breakdown.earnedTodayLockedUntilEodPesewas > 0) {
        throw new Error(
          `Withdrawals open daily at ${unlockHourGhana > 12 ? unlockHourGhana - 12 : unlockHourGhana}:00 ${unlockHourGhana >= 12 ? "PM" : "AM"} Ghana time.`,
        );
      }
      if (breakdown.escrowInProgressPesewas > 0) {
        throw new Error(
          `GH¢${(breakdown.escrowInProgressPesewas / 100).toFixed(2)} is still in Moolre escrow awaiting delivery completion.`,
        );
      }
      const label =
        resolvedPeriod === "daily"
          ? "today"
          : resolvedPeriod === "weekly"
            ? "the past 7 days"
            : "your Moolre orders";
      throw new Error(`No unlocked delivered Moolre orders available to withdraw for ${label}.`);
    }
    requestedAmount = breakdown.netWithdrawablePesewas;
    if (!Number.isSafeInteger(requestedAmount) || requestedAmount < MIN_VENDOR_PAYOUT_PESEWAS) {
      throw new Error(
        `Minimum withdrawal amount is GH¢${(MIN_VENDOR_PAYOUT_PESEWAS / 100).toFixed(2)}.`,
      );
    }
  } else {
    if (currentMode !== "korapay_next_day" && summary.availablePesewas <= 0) {
      throw new Error("Switch your payout mode to Moolre to receive and withdraw Moolre payouts.");
    }
    if (summary.availablePesewas <= 0) {
      throw new Error(
        summary.pendingPesewas > 0
          ? `No settled balance available yet. GH¢${(summary.pendingPesewas / 100).toFixed(2)} from today's orders settles tomorrow.`
          : "Your available Moolre wallet balance is GH¢0.00.",
      );
    }
    requestedAmount =
      input.amountPesewas !== undefined
        ? Math.round(Number(input.amountPesewas))
        : summary.availablePesewas;
    if (!Number.isSafeInteger(requestedAmount) || requestedAmount < MIN_VENDOR_PAYOUT_PESEWAS) {
      throw new Error(
        `Minimum withdrawal amount is GH¢${(MIN_VENDOR_PAYOUT_PESEWAS / 100).toFixed(2)}.`,
      );
    }
    if (requestedAmount > summary.availablePesewas) {
      throw new Error(
        `Requested amount exceeds your settled available balance of GH¢${(summary.availablePesewas / 100).toFixed(2)}.`,
      );
    }
  }

  const payoutId = `vpay-${randomUUID()}`;
  const reference = `CHOPPAY${randomUUID().replace(/-/g, "").slice(0, 18).toUpperCase()}`;

  if (usePeriodFlow) {
    // Optimistically claim every included Moolre order before initiating payout to prevent double withdrawal.
    const includedIds = new Set(breakdown.orderIds);
    for (const order of db.orders) {
      if (!includedIds.has(order.id)) continue;
      if (order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing") {
        continue;
      }
      const prevUpdatedAt = order.updatedAt ?? order.createdAt;
      const prevStatus = order.vendorPayoutStatus;
      const claimIso = new Date().toISOString();
      order.vendorPayoutStatus = "processing";
      order.vendorPayoutReference = reference;
      order.vendorPayoutDestination = normalizedMomo;
      order.updatedAt = claimIso;
      if (hasSupabaseAdminConfig()) {
        try {
          await updateLiveOrder(order, prevUpdatedAt);
          claimedOrders.push({ order, prevUpdatedAt: claimIso, prevStatus });
        } catch {
          // Order was claimed concurrently — skip it safely.
          if (prevStatus !== undefined) {
            order.vendorPayoutStatus = prevStatus;
          } else {
            delete order.vendorPayoutStatus;
          }
          order.updatedAt = prevUpdatedAt;
        }
      } else {
        claimedOrders.push({ order, prevUpdatedAt: claimIso, prevStatus });
      }
    }

    if (claimedOrders.length === 0) {
      throw new Error("Those orders are already being processed in another withdrawal.");
    }

    // Recompute exact amount strictly from the orders we successfully claimed.
    let claimedNet = 0;
    for (const item of claimedOrders) {
      const rate = item.order.commissionBpsSnapshot ?? vendorRateBps;
      const split = computeKorapayVendorSplit(item.order.foodTotalPesewas, rate);
      claimedNet += split.vendorNetPesewas;
      creditVendorWalletForKorapayOrderLocal(
        db,
        item.order,
        item.order.createdAt || nowIso,
        rate,
        item.order.korapayReference || reference,
        nowIso,
      );
    }
    requestedAmount = claimedNet;
    if (requestedAmount < MIN_VENDOR_PAYOUT_PESEWAS) {
      // Revert optimistic locks if remaining claimed total is below minimum.
      for (const item of claimedOrders) {
        const revertIso = new Date().toISOString();
        if (item.prevStatus !== undefined) {
          item.order.vendorPayoutStatus = item.prevStatus;
        } else {
          delete item.order.vendorPayoutStatus;
        }
        item.order.updatedAt = revertIso;
        if (hasSupabaseAdminConfig()) {
          await updateLiveOrder(item.order, item.prevUpdatedAt).catch(() => {});
        }
      }
      throw new Error(
        `Minimum withdrawal amount is GH¢${(MIN_VENDOR_PAYOUT_PESEWAS / 100).toFixed(2)}.`,
      );
    }
  }

  const periodNote = usePeriodFlow
    ? ` (${resolvedPeriod} · ${claimedOrders.length} verified Moolre order(s), ${((10000 - vendorRateBps) / 100).toFixed(0)}% net)`
    : "";

  const payout: VendorPayoutRecord = {
    id: payoutId,
    vendorId: caller.account.id,
    vendorName: caller.account.vendorProfile?.shopName || caller.account.fullName || "Vendor",
    reference,
    providerReference: "",
    amountPesewas: requestedAmount,
    platformTransferFeePesewas: 0,
    feeBorneBy: "platform",
    destinationMomoNumber: normalizedMomo,
    destinationMomoName: destinationName,
    destinationNetwork: network,
    status: "requested",
    failureReason: "",
    requestedAt: nowIso,
    processedAt: null,
    updatedAt: nowIso,
  };

  let rpcPayoutCreated = false;
  if (hasSupabaseAdminConfig()) {
    try {
      await requestVendorPayoutRpc({
        payoutId,
        vendorId: caller.account.id,
        reference,
        amountPesewas: requestedAmount,
        momoNumber: normalizedMomo,
        momoName: destinationName,
        network,
      });
      rpcPayoutCreated = true;
    } catch (err) {
      if (!usePeriodFlow) {
        throw err;
      }
      // Older SQL RPC rejects order_credit rows whose settles_at is still in the future.
      // Persist the payout & debit directly via Supabase REST so it ALWAYS appears in Withdrawal history.
      await persistVendorPayoutRowSupabase(payout);
    }
  }

  db.vendorPayouts.unshift(payout);
  const debitEntry: VendorWalletEntry = {
    id: `vw-${randomUUID().replace(/-/g, "")}`,
    vendorId: caller.account.id,
    orderId: null,
    orderNumber: usePeriodFlow ? claimedOrders.map((c) => c.order.orderNumber).join(", ") : "",
    payoutId,
    entryType: "payout_debit",
    grossFoodPesewas: 0,
    commissionBps: 0,
    commissionPesewas: 0,
    netAmountPesewas: -requestedAmount,
    platformFeePesewas: 0,
    settlesAt: nowIso,
    reference,
    note: `Withdrawal requested to ${normalizedMomo} (${network.toUpperCase()})${periodNote} — transfer fees borne by Chopify`,
    createdAt: nowIso,
  };
  db.vendorWalletEntries.unshift(debitEntry);
  if (hasSupabaseAdminConfig() && !rpcPayoutCreated) {
    await persistVendorWalletEntrySupabase(debitEntry);
  }

  // Persist chosen network to vendor profile for convenience next time
  if (caller.account.vendorProfile?.momoNetwork !== network) {
    await setVendorAccountPayoutMode(caller.account.id, currentMode, network);
  }

  // If automated Moolre payouts are enabled, push funds straight into the vendor's MoMo wallet now.
  if (isMoolreAutoPayoutsEnabled()) {
    const disburseRes = await disburseMoolreMobileMoney({
      reference,
      amountPesewas: requestedAmount,
      mobileNumber: receiverLocalMomo,
      network,
      customerName: destinationName,
      customerEmail: caller.account.email || "payouts@chopify.shop",
      narration: `Chopify ${resolvedPeriod} payout`,
    });
    if (disburseRes.ok) {
      const nextStatus: "paid" | "processing" =
        disburseRes.status === "success" ? "paid" : "processing";
      applyVendorPayoutResolutionLocal(db, payout, nextStatus, {
        providerReference: disburseRes.providerReference,
      });
      if (usePeriodFlow) {
        for (const item of claimedOrders) {
          const updateIso = new Date().toISOString();
          item.order.vendorPayoutStatus = nextStatus;
          item.order.vendorPayoutReference = reference;
          item.order.updatedAt = updateIso;
          if (hasSupabaseAdminConfig()) {
            await updateLiveOrder(item.order, item.prevUpdatedAt).catch(() => {});
          }
        }
      }
      if (hasSupabaseAdminConfig()) {
        const rpcOk = await resolveVendorPayoutRpc({
          payoutId,
          nextStatus,
          providerReference: disburseRes.providerReference,
        })
          .then(() => true)
          .catch(() => false);
        if (!rpcOk) {
          await updateVendorPayoutRowSupabase(payout);
        }
      }
    } else if (disburseRes.permanentFailure) {
      applyVendorPayoutResolutionLocal(db, payout, "failed", {
        reason: disburseRes.message,
      });
      if (usePeriodFlow) {
        for (const item of claimedOrders) {
          const revertIso = new Date().toISOString();
          item.order.vendorPayoutStatus = "failed";
          item.order.updatedAt = revertIso;
          if (hasSupabaseAdminConfig()) {
            await updateLiveOrder(item.order, item.prevUpdatedAt).catch(() => {});
          }
        }
      }
      if (hasSupabaseAdminConfig()) {
        const rpcOk = await resolveVendorPayoutRpc({
          payoutId,
          nextStatus: "failed",
          reason: disburseRes.message,
        })
          .then(() => true)
          .catch(() => false);
        if (!rpcOk) {
          await updateVendorPayoutRowSupabase(payout);
        }
      }
      appendAudit(
        db,
        "Moolre Disbursement",
        reference,
        "Vendor payout rejected by Moolre — unlocked in wallet",
        disburseRes.message,
      );
      writeOpsDb(db);
      throw new Error(
        `Moolre could not send GH¢${(requestedAmount / 100).toFixed(2)} to ${normalizedMomo} (${disburseRes.message}). Your funds remain unlocked and available to withdraw.`,
      );
    } else {
      // Transient / ambiguous outcome: keep visible as "processing" in Withdrawal history with reason.
      applyVendorPayoutResolutionLocal(db, payout, "processing", {
        reason: disburseRes.message,
      });
      if (hasSupabaseAdminConfig()) {
        const rpcOk = await resolveVendorPayoutRpc({
          payoutId,
          nextStatus: "processing",
          reason: disburseRes.message,
        })
          .then(() => true)
          .catch(() => false);
        if (!rpcOk) {
          await updateVendorPayoutRowSupabase(payout);
        }
      }
      appendAudit(
        db,
        "Moolre Disbursement",
        reference,
        "Vendor payout pending verification with Moolre",
        disburseRes.message,
      );
    }
  } else {
    // Auto-payouts are disabled on the server (missing MOOLRE_API_KEY or MOOLRE_PAYOUTS_ENABLED=false).
    // Keep the payout visibly recorded as "requested" with a clear reason so it never vanishes.
    payout.failureReason =
      "Automatic Moolre transfers are not enabled on the server yet — queued for manual release.";
    payout.updatedAt = new Date().toISOString();
    if (hasSupabaseAdminConfig()) {
      await updateVendorPayoutRowSupabase(payout);
    }
  }

  appendAudit(
    db,
    payout.vendorName || "Vendor",
    reference,
    `Vendor payout ${payout.status}`,
    `GH¢${(requestedAmount / 100).toFixed(2)} to ${normalizedMomo} (${network.toUpperCase()})${periodNote}. All transfer fees borne by platform.`,
  );
  writeOpsDb(db);
  return payout;
}

export async function resolveAdminVendorPayout(
  token: string | null | undefined,
  input: {
    payoutId: string;
    action: "mark_paid" | "reject";
    providerReference?: string;
    transferFeePesewas?: number;
    reason?: string;
  },
): Promise<VendorPayoutRecord> {
  requireAdmin(token);
  const db = readOpsDb();
  await loadVendorWalletAndPayouts(db);
  const payout = db.vendorPayouts.find((p) => p.id === input.payoutId);
  if (!payout) throw new Error("Vendor payout request not found.");
  if (payout.status !== "requested" && payout.status !== "processing") {
    throw new Error(`This payout is already ${payout.status}.`);
  }
  const nextStatus = input.action === "mark_paid" ? "paid" : "cancelled";
  const transferFeePesewas =
    nextStatus === "paid" ? Math.max(0, Math.round(Number(input.transferFeePesewas ?? 0))) : 0;
  if (!Number.isSafeInteger(transferFeePesewas)) {
    throw new Error("Enter a valid transfer fee amount.");
  }
  const providerReference = (input.providerReference ?? "").trim().slice(0, 120);
  const reason = (input.reason ?? "").trim().slice(0, 240);

  applyVendorPayoutResolutionLocal(db, payout, nextStatus, {
    providerReference,
    transferFeePesewas,
    reason: reason || "Rejected by coordinator — returned to vendor wallet",
  });
  if (hasSupabaseAdminConfig()) {
    const rpcOk = await resolveVendorPayoutRpc({
      payoutId: payout.id,
      nextStatus,
      providerReference,
      transferFeePesewas,
      reason,
    })
      .then(() => true)
      .catch(() => false);
    if (!rpcOk) {
      await updateVendorPayoutRowSupabase(payout);
    }
  }
  // Keep linked order payout statuses synchronized so rejected payouts unlock immediately for retry.
  const orderPayoutStatus: "paid" | "failed" = nextStatus === "paid" ? "paid" : "failed";
  for (const order of db.orders) {
    if (
      order.vendorId === payout.vendorId &&
      (order.vendorPayoutReference === payout.reference ||
        (payout.providerReference && order.vendorPayoutReference === payout.providerReference))
    ) {
      const prevUpdatedAt = order.updatedAt ?? order.createdAt;
      order.vendorPayoutStatus = orderPayoutStatus;
      order.updatedAt = new Date().toISOString();
      if (hasSupabaseAdminConfig()) {
        await updateLiveOrder(order, prevUpdatedAt).catch(() => {});
      }
    }
  }
  appendAudit(
    db,
    "Admin",
    payout.reference,
    nextStatus === "paid" ? "Vendor payout marked paid" : "Vendor payout rejected & refunded",
    nextStatus === "paid"
      ? `Vendor received full GH¢${(payout.amountPesewas / 100).toFixed(2)}. Ref: ${providerReference || "manual"}. Platform-borne transfer fee: GH¢${(transferFeePesewas / 100).toFixed(2)}.`
      : reason ||
          `GH¢${(payout.amountPesewas / 100).toFixed(2)} returned to vendor available wallet.`,
  );
  writeOpsDb(db);
  return payout;
}

export function syncVendorPayoutWebhookLocal(input: {
  reference: string;
  providerReference: string;
  nextStatus: "paid" | "failed";
  transferFeePesewas: number;
  reason: string;
}): void {
  const db = readOpsDb();
  const payout = db.vendorPayouts.find(
    (p) =>
      p.reference === input.reference ||
      (Boolean(input.providerReference) && p.providerReference === input.providerReference),
  );
  if (!payout) return;
  const resolved = applyVendorPayoutResolutionLocal(db, payout, input.nextStatus, {
    providerReference: input.providerReference,
    transferFeePesewas: input.transferFeePesewas,
    reason: input.reason || "Moolre transfer failed",
  });
  if (!resolved.duplicate) {
    appendAudit(
      db,
      "Moolre Webhook",
      payout.reference,
      input.nextStatus === "paid"
        ? "Vendor payout transfer succeeded"
        : "Vendor payout transfer failed — refunded",
      input.nextStatus === "paid"
        ? `Vendor paid GH¢${(payout.amountPesewas / 100).toFixed(2)}. Platform transfer fee: GH¢${(input.transferFeePesewas / 100).toFixed(2)}.`
        : input.reason || "Transfer failed; funds returned to vendor wallet.",
    );
    writeOpsDb(db);
  }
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
    loadVendorAndDishRatings(db),
    loadVendorWalletAndPayouts(db),
    syncCourierStateFromSupabase(db, accounts),
  ]).then(([tickets, deletions]) => [tickets, deletions] as const);
  await processBlueGateEscalations(db, accounts);
  const notifyStatus = getNotifyConfigStatus();
  const waStatus = getWasenderStatus();
  const mergedVendors = getMergedVendors(db, accounts, {
    includeCourierFields: true,
    includeAdminFields: true,
  });
  const vendorNameById = new Map(mergedVendors.map((v) => [v.id, v.name]));
  const enrichedPayouts: VendorPayoutRecord[] = db.vendorPayouts.map((p) => ({
    ...p,
    vendorName: p.vendorName || vendorNameById.get(p.vendorId) || p.vendorId,
  }));
  return {
    settings: db.settings,
    handoverPoints: db.handoverPoints,
    orders: attachCourierPhotos(
      db.orders,
      accounts,
      db.courierRatings,
      db.vendorRatings,
      db.dishRatings,
    ),
    smsAlerts: db.smsAlerts,
    auditLog: db.auditLog,
    incidents: db.incidents,
    supportTickets,
    accountDeletionRequests,
    vendors: mergedVendors,
    couriers: getMergedCouriers(db, accounts),
    courierBondLedger: db.courierBondLedger,
    customers: getRegisteredCustomers(db, accounts),
    vendorSettlements: db.vendorSettlements,
    vendorPayouts: enrichedPayouts,
    vendorWalletOverview: computeAdminVendorWalletOverview(db),
    moolrePayoutHealth: getMoolrePayoutHealth(),
    blueGatePickups: db.blueGatePickups,
    courierTips: db.courierTips,
    promoCodes: db.promoCodes,
    marketingCampaigns: db.marketingCampaigns,
    financialAdjustments: db.financialAdjustments,
    finances: computeAdminFinances(db),
    notifyConfigured: notifyStatus.configured,
    notifyEndpoint: notifyStatus.endpoint,
    whatsappConfigured: waStatus.configured,
    whatsappEndpoint: waStatus.endpoint,
    whatsappWebhookConfigured: waStatus.webhookConfigured,
    whatsappWebhookUrl: `${resolvePublicAppUrl()}/api/wasender/webhook`,
    ...(waStatus.sessionState?.status
      ? { whatsappSessionStatus: waStatus.sessionState.status }
      : {}),
    ...(waStatus.sessionState?.updatedAt
      ? { whatsappSessionUpdatedAt: waStatus.sessionState.updatedAt }
      : {}),
    webPush: await getWebPushDiagnostics(),
    notificationLogs: await listNotificationDeliveryLogs(40),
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
    courierCommissionBps: clampCourierCommissionBps(
      Number(
        patch.courierCommissionBps ??
          db.settings.courierCommissionBps ??
          DEFAULT_COURIER_COMMISSION_BPS,
      ),
    ),
    defaultVendorCommissionBps: Math.max(
      0,
      Math.min(
        3000,
        Math.round(
          Number(
            patch.defaultVendorCommissionBps ??
              db.settings.defaultVendorCommissionBps ??
              DEFAULT_VENDOR_COMMISSION_BPS,
          ),
        ),
      ),
    ),
    footCourierBreakFeePesewas: Math.max(
      0,
      Math.round(
        Number(
          patch.footCourierBreakFeePesewas ??
            db.settings.footCourierBreakFeePesewas ??
            DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS,
        ),
      ),
    ),
    footCourierOffBreakFeePesewas: Math.max(
      0,
      Math.round(
        Number(
          patch.footCourierOffBreakFeePesewas ??
            db.settings.footCourierOffBreakFeePesewas ??
            DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS,
        ),
      ),
    ),
    outsideDeliveryFeePesewas: Math.max(
      0,
      Math.round(
        Number(
          patch.outsideDeliveryFeePesewas ??
            db.settings.outsideDeliveryFeePesewas ??
            DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS,
        ),
      ),
    ),
    eodWithdrawalUnlockHourGhana: Math.max(
      0,
      Math.min(
        23,
        Math.round(
          Number(
            patch.eodWithdrawalUnlockHourGhana ??
              db.settings.eodWithdrawalUnlockHourGhana ??
              DEFAULT_EOD_UNLOCK_HOUR_GHANA,
          ),
        ),
      ),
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
    ...(patch.backupCourierId !== undefined
      ? { backupCourierId: patch.backupCourierId.trim() }
      : {}),
    ...(patch.backupCourierName !== undefined
      ? { backupCourierName: patch.backupCourierName.trim().slice(0, 100) }
      : {}),
    ...(patch.backupCourierPhone !== undefined
      ? {
          backupCourierPhone: patch.backupCourierPhone.trim()
            ? normalizeGhanaPhone(patch.backupCourierPhone.trim())
            : "",
        }
      : {}),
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
    dropPoint?: string;
    deliveryContactPhone?: string;
    notes?: string;
    reason?: string;
  },
): Promise<ConnectedOrder> {
  requireAdmin(token);
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");

  const guard = validateAdminOrderUpdate(order.status, {
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.momoConfirmed !== undefined ? { momoConfirmed: input.momoConfirmed } : {}),
  });
  if (!guard.ok) {
    throw new Error(guard.reason);
  }
  if (order.status === "cancelled") {
    throw new Error("Cancelled orders are final and cannot be edited.");
  }

  const previousStatus = order.status;
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const markDelivered = input.status === "delivered" && previousStatus !== "delivered";
  const accounts = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(db, accounts);

  if (typeof input.dropPoint === "string" && input.dropPoint.trim().length >= 2) {
    order.dropPoint = input.dropPoint.trim().slice(0, 180);
  }
  if (typeof input.deliveryContactPhone === "string") {
    order.deliveryContactPhone = input.deliveryContactPhone.trim().slice(0, 32);
  }
  if (typeof input.notes === "string") {
    order.notes = input.notes.trim().slice(0, 400);
  }

  if (typeof input.momoConfirmed === "boolean") {
    if (
      input.momoConfirmed === true &&
      (order.paymentProvider === "korapay" || order.paymentProvider === "moolre") &&
      !order.momoConfirmed
    ) {
      throw new Error("Moolre customer orders are verified automatically via signed webhook only.");
    }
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

  if (
    previousStatus !== order.status &&
    (order.status === "preparing" || order.status === "ready" || order.status === "picked_up")
  ) {
    await notifyCustomerOrderStatus(db, accounts, order, order.status);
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

export async function testWasenderWhatsapp(
  token: string | null | undefined,
  input: { phone: string; message?: string },
): Promise<{
  channel: "whatsapp" | "preview";
  recipientMasked: string;
  messageId?: string;
  providerMessage: string;
}> {
  requireAdmin(token);
  const normalizedPhone = normalizeGhanaPhone(input.phone);
  if (!normalizedPhone || normalizedPhone.length < 13) {
    throw new Error("Enter a valid 9-digit Ghana phone number to test WasenderAPI WhatsApp.");
  }
  const recipientMasked =
    normalizedPhone.length >= 8
      ? `${normalizedPhone.slice(0, 6)}•••${normalizedPhone.slice(-3)}`
      : normalizedPhone;

  const text =
    input.message?.trim() ||
    formatBrandedWhatsappMessage({
      recipientName: "Chopify",
      body: `your WhatsApp connection is live as of ${formatGmtNow()}.`,
      secondaryBody: "Order updates and OTP verification codes are ready to go out automatically.",
      actionLabel: "Open Chopify",
      actionUrl: buildWhatsappActionUrl(resolvePublicAppUrl(), "/orders"),
    });

  const waStatus = getWasenderStatus();
  if (!waStatus.configured) {
    void recordNotificationDeliveryLog({
      eventType: "admin_test",
      channel: "whatsapp",
      recipient: normalizedPhone,
      status: "preview",
      providerMessage: "Preview mode (set WASSENDER_API_KEY in Environment Secrets)",
    });
    return {
      channel: "preview",
      recipientMasked,
      providerMessage: "Preview mode (set WASSENDER_API_KEY in Environment Secrets)",
    };
  }

  const res = await sendWasenderWhatsappMessage({
    to: normalizedPhone,
    text,
    forceAttempt: true,
  });

  const db = readOpsDb();
  if (res.ok) {
    const providerMessage = res.messageId
      ? `Sent live via WasenderAPI · Message ID: ${res.messageId}`
      : "Sent live via WasenderAPI WhatsApp.";
    void recordNotificationDeliveryLog({
      eventType: "admin_test",
      channel: "whatsapp",
      recipient: normalizedPhone,
      status: "sent",
      providerMessage,
    });
    appendAudit(db, "Admin", "WA-TEST", "WasenderAPI test WhatsApp sent", providerMessage);
    writeOpsDb(db);
    return {
      channel: "whatsapp",
      recipientMasked,
      ...(res.messageId ? { messageId: res.messageId } : {}),
      providerMessage,
    };
  }

  const providerMessage = (res.error || "WasenderAPI delivery failed.").slice(0, 180);
  void recordNotificationDeliveryLog({
    eventType: "admin_test",
    channel: "whatsapp",
    recipient: normalizedPhone,
    status: "failed",
    providerMessage,
  });
  appendAudit(db, "Admin", "WA-TEST", "WasenderAPI test WhatsApp failed", providerMessage);
  writeOpsDb(db);
  throw new Error(providerMessage);
}

export async function getMyWebPushStatus(token: string | null | undefined, endpoint?: string) {
  const caller = await getAccountFromToken(token);
  const actorId = caller?.role === "admin" ? "admin" : caller?.account?.id;
  if (!caller || !actorId) {
    throw new Error("Sign in to manage push notifications.");
  }
  return getAccountPushStatus(actorId, endpoint);
}

export async function subscribeMyWebPush(
  token: string | null | undefined,
  input: { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string },
) {
  const caller = await getAccountFromToken(token);
  const actorId = caller?.role === "admin" ? "admin" : caller?.account?.id;
  if (!caller || !actorId) {
    throw new Error("Sign in first to enable push notifications.");
  }
  return savePushSubscription({ id: actorId, role: caller.role }, input);
}

export async function unsubscribeMyWebPush(token: string | null | undefined, endpoint: string) {
  const caller = await getAccountFromToken(token);
  const actorId = caller?.role === "admin" ? "admin" : caller?.account?.id;
  if (!caller || !actorId) {
    throw new Error("Sign in to update push notification settings.");
  }
  return removePushSubscription({ id: actorId, role: caller.role }, endpoint);
}

export async function testWebPushAdmin(
  token: string | null | undefined,
  input: {
    audience: "self" | "all" | "customer" | "vendor" | "courier" | "admin";
    title?: string;
    message?: string;
  },
) {
  requireAdmin(token);
  const title = input.title?.trim() || "Chopify Push Test";
  const body =
    input.message?.trim() ||
    `Web Push notifications are live (${formatGmtNow()}). Order alerts will arrive here.`;

  let res;
  if (input.audience === "self") {
    res = await sendWebPushToAccount("admin", {
      title,
      body,
      url: "/admin",
      tag: "chopify-admin-test",
    });
  } else if (input.audience === "all") {
    const allSubs = await listAllPushSubscriptions();
    res = await sendWebPushToSubscriptions(allSubs, {
      title,
      body,
      url: "/orders",
      tag: "chopify-admin-test",
    });
  } else {
    const role = input.audience;
    res = await sendWebPushToRole(role, {
      title,
      body,
      url:
        role === "vendor"
          ? "/vendor"
          : role === "courier"
            ? "/courier"
            : role === "admin"
              ? "/admin"
              : "/orders",
      tag: "chopify-admin-test",
    });
  }

  const db = readOpsDb();
  appendAudit(db, "Admin", "PUSH-TEST", `Web Push test (${input.audience})`, res.message);
  writeOpsDb(db);
  void recordNotificationDeliveryLog({
    accountId: "admin",
    orderNumber: "PUSH-TEST",
    eventType: "admin_test",
    channel: "web_push",
    recipient: input.audience,
    status: res.channel === "web_push" ? "sent" : res.failedCount > 0 ? "failed" : "preview",
    providerMessage: res.message,
  });
  return res;
}

export async function updatePartnerManagement(
  token: string | null | undefined,
  input: {
    partnerId: string;
    partnerKind: "vendor" | "courier";
    status?: "active" | "paused" | "suspended" | "pending";
    commissionBps?: number;
    rejectionReason?: string;
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const accounts = await listRegisteredAccountsInternal();
  if (input.partnerKind === "courier") {
    await syncCourierStateFromSupabase(db, accounts);
  }
  const previousStatus = db.partnerStatuses[input.partnerId];
  const cleanRejectionReason = (input.rejectionReason ?? "").trim().slice(0, 240);
  const courierAcc = accounts.find((a) => a.id === input.partnerId && a.role === "courier");
  const vendorAcc = accounts.find((a) => a.id === input.partnerId && a.role === "vendor");
  if (input.partnerKind === "courier" && input.status === "active") {
    if (!courierAcc) throw new Error("Courier account was not found.");
    const security = getCourierSecurityRecord(db, input.partnerId);
    if (security.livenessStatus !== "verified") {
      throw new Error("Verify the courier's Ghana Card (NIA check) before approving this account.");
    }
  }
  if (input.status) {
    db.partnerStatuses[input.partnerId] = input.status;
    if (input.status === "active") {
      delete db.partnerRejectionReasons[input.partnerId];
    } else if (cleanRejectionReason) {
      db.partnerRejectionReasons[input.partnerId] = cleanRejectionReason;
    }
  } else if (cleanRejectionReason) {
    db.partnerRejectionReasons[input.partnerId] = cleanRejectionReason;
  }
  if (
    input.partnerKind === "vendor" &&
    typeof input.commissionBps === "number" &&
    Number.isFinite(input.commissionBps) &&
    input.commissionBps >= 0 &&
    input.commissionBps <= 5000
  ) {
    const cleanBps = Math.round(input.commissionBps);
    db.vendorRatesBps[input.partnerId] = cleanBps;
    await recalculateVendorUnpaidOrdersCommission(db, input.partnerId, cleanBps);
    if (hasSupabaseAdminConfig()) {
      const supabase = getSupabaseAdminClient();
      if (supabase) {
        await supabase
          .from("vendors")
          .update({ commission_bps: cleanBps })
          .eq("id", input.partnerId);
      }
    }
  }

  if (input.partnerKind === "vendor") {
    if (input.status && hasSupabaseAdminConfig()) {
      const supabase = getSupabaseAdminClient();
      if (supabase) {
        await supabase
          .from("vendors")
          .update({ is_open: input.status === "active" })
          .eq("id", input.partnerId);
      }
    }
    const shopName = vendorAcc?.vendorProfile?.shopName || vendorAcc?.fullName || "Partner Kitchen";
    if (input.status === "active" && previousStatus !== "active") {
      if (vendorAcc?.phone) {
        await sendNotifySmsBatch({
          recipients: [vendorAcc.phone],
          message: `Chopify: Congratulations ${shopName}! Your kitchen is now approved and live on Chopify for lunch orders.`,
          senderId: db.settings.notifySenderId,
        }).catch(() => undefined);
      }
      if (vendorAcc?.email) {
        await sendTransactionalEmail({
          to: vendorAcc.email,
          subject: `${shopName} Approved & Live on Chopify`,
          html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("Kitchen Approved & Live", true)}</div><div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;"><p>Hello ${escapeTicketHtml(vendorAcc.fullName || shopName)},</p><p>Your kitchen <strong>${escapeTicketHtml(shopName)}</strong> has been verified by Chopify Admin and is now live to customers.</p></div></div>`,
          text: `Hello ${vendorAcc.fullName || shopName}, your kitchen ${shopName} is now approved and live on Chopify.`,
        }).catch(() => undefined);
      }
      if (vendorAcc?.id) {
        void sendWebPushToAccount(vendorAcc.id, {
          title: `${shopName} is now live!`,
          body: "Your kitchen has been approved by Admin and is visible to customers.",
          url: "/vendor",
          tag: `vendor-approved-${vendorAcc.id}`,
        });
      }
    } else if (input.status === "suspended" && cleanRejectionReason) {
      if (vendorAcc?.phone) {
        await sendNotifySmsBatch({
          recipients: [vendorAcc.phone],
          message: `Chopify: Your kitchen registration for ${shopName} needs attention. Reason: ${cleanRejectionReason}. Sign in to your Vendor portal to update and contact support.`,
          senderId: db.settings.notifySenderId,
        }).catch(() => undefined);
      }
      if (vendorAcc?.email) {
        await sendTransactionalEmail({
          to: vendorAcc.email,
          subject: `Action Required: ${shopName} Registration Update`,
          html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("Kitchen Registration Update", true)}</div><div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;"><p>Hello ${escapeTicketHtml(vendorAcc.fullName || shopName)},</p><p>Your kitchen registration for <strong>${escapeTicketHtml(shopName)}</strong> could not be approved at this time.</p><div style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;"><strong>Reason from Admin:</strong> ${escapeTicketHtml(cleanRejectionReason)}</div><p>Please sign in to your Vendor portal to update your details or contact Chopify Support.</p></div></div>`,
          text: `Hello ${vendorAcc.fullName || shopName}, your kitchen registration could not be approved. Reason: ${cleanRejectionReason}.`,
        }).catch(() => undefined);
      }
    }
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
            html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("Courier Account Approved", true)}</div><div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;"><p>Hello ${escapeTicketHtml(courierAcc.fullName || "Courier")},</p><p>Your Chopify courier account has passed verification and is now <strong>Active</strong>.${escapeTicketHtml(bondSuffix)}</p></div></div>`,
            text: `Hello ${courierAcc.fullName || "Courier"}, your Chopify courier account is verified and Active.${bondSuffix}`,
          });
        }
      }
    } else if (courierAcc) {
      await persistCourierState(db, input.partnerId, courierAcc);
      if (input.status === "suspended" && cleanRejectionReason) {
        if (courierAcc.phone) {
          await sendNotifySmsBatch({
            recipients: [courierAcc.phone],
            message: `Chopify: Your courier registration was not approved. Reason: ${cleanRejectionReason}. Sign in to Courier Portal to check details or contact support.`,
            senderId: db.settings.notifySenderId,
          }).catch(() => undefined);
        }
        if (courierAcc.email) {
          await sendTransactionalEmail({
            to: courierAcc.email,
            subject: "Action Required: Chopify Courier Registration Update",
            html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("Courier Registration Update", true)}</div><div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;"><p>Hello ${escapeTicketHtml(courierAcc.fullName || "Courier")},</p><p>Your Chopify courier registration could not be approved at this time.</p><div style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;"><strong>Reason from Admin:</strong> ${escapeTicketHtml(cleanRejectionReason)}</div><p>Please sign in to your Courier Portal to update your details or contact Chopify Support.</p></div></div>`,
            text: `Hello ${courierAcc.fullName || "Courier"}, your courier registration could not be approved. Reason: ${cleanRejectionReason}.`,
          }).catch(() => undefined);
        }
      }
    }
  }

  appendAudit(
    db,
    "Admin",
    input.partnerId,
    `Updated ${input.partnerKind} partner status`,
    `Status: ${input.status ?? "unchanged"}${input.commissionBps ? ` · Rate: ${input.commissionBps / 100}%` : ""}${cleanRejectionReason ? ` · Reason: ${cleanRejectionReason}` : ""}`,
  );
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);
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
  db.vendorWalletEntries = [];
  db.vendorPayouts = [];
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
    is_open: status === "active",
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
  const [accounts] = await Promise.all([
    listRegisteredAccountsInternal(),
    loadVendorAndDishRatings(db),
  ]);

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

  const deletedVendorSet = new Set(db.deletedVendorIds);
  const deletedItemSet = new Set(db.deletedMenuItemIds);
  const vendorMap = new Map<string, VendorRow>();
  const vendorSchedules: Record<string, VendorMenuMode> = {};
  for (const v of baseVendors) {
    const partnerStatus = db.partnerStatuses[v.id];
    const effectiveStatus = partnerStatus ?? (v.is_open ? "active" : "pending");
    if (
      !isVendorApprovedForCatalog({
        status: effectiveStatus,
        deleted: deletedVendorSet.has(v.id),
      })
    ) {
      continue;
    }
    const modeOverride = db.vendorMenuModes[v.id];
    const resolvedMode: VendorMenuMode =
      modeOverride ?? (v.menu_mode === "weekly" ? "weekly" : "daily");
    vendorSchedules[v.id] = resolvedMode;
    vendorMap.set(v.id, {
      ...v,
      menu_mode: resolvedMode,
      is_open: effectiveStatus === "active",
    });
  }
  for (const acc of accounts) {
    if (acc.role !== "vendor") continue;
    if (acc.phone.startsWith("DEL_") || acc.fullName === "Deleted Account") continue;
    const partnerStatus =
      db.partnerStatuses[acc.id] ?? (acc.profileCompleted ? "active" : "pending");
    if (
      !isVendorApprovedForCatalog({
        status: partnerStatus,
        deleted: deletedVendorSet.has(acc.id),
      })
    ) {
      continue;
    }
    const modeOverride = db.vendorMenuModes[acc.id];
    const resolvedMode: VendorMenuMode =
      modeOverride ?? (acc.vendorProfile?.menuMode === "weekly" ? "weekly" : "daily");
    vendorSchedules[acc.id] = resolvedMode;
    if (!vendorMap.has(acc.id)) {
      const built = buildVendorRowFromAccount(acc, partnerStatus);
      vendorMap.set(acc.id, { ...built, menu_mode: resolvedMode });
    }
  }

  const itemMap = new Map<string, MenuItemRow>();
  const itemDays: Record<string, WeekdayKey[]> = {};
  for (const item of baseItems) {
    if (deletedItemSet.has(item.id) || !vendorMap.has(item.vendor_id)) continue;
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
    if (deletedItemSet.has(customItem.id) || !vendorMap.has(customItem.vendor_id)) continue;
    if (!itemMap.has(customItem.id)) {
      const ov = db.menuItemOverrides[customItem.id];
      itemMap.set(customItem.id, ov ? { ...customItem, ...ov } : customItem);
    }
    if (db.menuItemDays[customItem.id]) {
      itemDays[customItem.id] = db.menuItemDays[customItem.id]!;
    }
  }

  const liveVendorRatings = buildPublicRatingSummaries(db).vendorRatings;
  const enrichedVendors = Array.from(vendorMap.values()).map((vendor) => {
    const live = liveVendorRatings[vendor.id];
    if (!live || live.count === 0) return vendor;
    return {
      ...vendor,
      rating: live.average,
      review_count: live.count,
    };
  });

  return {
    vendors: enrichedVendors,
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

export async function uploadDeliveryProofPhoto(
  token: string | null | undefined,
  input: {
    orderId: string;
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
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to upload a delivery proof photo.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (
    caller.role === "courier" &&
    (!order.assignedCourierId || order.assignedCourierId !== caller.account?.id)
  ) {
    throw new Error("Claim this delivery run before uploading a delivery proof photo.");
  }

  const allowedTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
  const mime = input.contentType.trim().toLowerCase();
  if (!allowedTypes.has(mime)) {
    throw new Error("Upload a JPG, PNG, or WebP delivery photo.");
  }
  const stripped = input.base64Data.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new Error("Invalid delivery photo payload.");
  }
  const rawBuffer = Buffer.from(stripped, "base64");
  const webpBuffer = await convertImageBufferToLowDataWebp(rawBuffer, mime, {
    maxDimension: 720,
    quality: 72,
    label: "Delivery proof photo",
  });

  let photoUrl = `data:image/webp;base64,${webpBuffer.toString("base64")}`;
  let storage: "supabase" | "inline" = "inline";

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    const bucketCheck = await supabaseAdmin.storage.getBucket(DELIVERY_PROOFS_BUCKET);
    if (bucketCheck.error) {
      const createdBucket = await supabaseAdmin.storage.createBucket(DELIVERY_PROOFS_BUCKET, {
        public: true,
        fileSizeLimit: 3 * 1024 * 1024,
        allowedMimeTypes: ["image/webp", "image/jpeg", "image/png"],
      });
      if (
        createdBucket.error &&
        !createdBucket.error.message.toLowerCase().includes("already exists")
      ) {
        throw new Error(createdBucket.error.message || "Could not prepare delivery proofs bucket.");
      }
    }
    const safeOrder = order.orderNumber.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "order";
    const objectPath = `${safeOrder}/${Date.now()}-${randomUUID().slice(0, 8)}.webp`;
    const uploadRes = await supabaseAdmin.storage
      .from(DELIVERY_PROOFS_BUCKET)
      .upload(objectPath, webpBuffer, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: false,
      });
    if (uploadRes.error) {
      throw new Error(uploadRes.error.message || "Could not upload delivery proof photo.");
    }
    photoUrl = supabaseAdmin.storage.from(DELIVERY_PROOFS_BUCKET).getPublicUrl(objectPath)
      .data.publicUrl;
    storage = "supabase";
  }

  return {
    photoUrl,
    bucket: DELIVERY_PROOFS_BUCKET,
    storage,
    contentType: "image/webp",
    byteLength: webpBuffer.byteLength,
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

export async function deleteVendorMenuItem(
  token: string | null | undefined,
  itemId: string,
): Promise<{ ok: true; deletedItemId: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "vendor" && caller.role !== "admin")) {
    throw new Error("Sign in as a Vendor to remove dishes from your menu.");
  }
  const cleanId = itemId.trim();
  if (!cleanId) {
    throw new Error("Menu item ID is required.");
  }

  const db = readOpsDb();
  let targetVendorId: string | undefined;
  let itemName = cleanId;

  const supabaseAdmin = getSupabaseAdminClient();
  if (supabaseAdmin) {
    const { data: existing, error: fetchError } = await supabaseAdmin
      .from("menu_items")
      .select("id, vendor_id, name")
      .eq("id", cleanId)
      .maybeSingle();
    if (fetchError) {
      throw new Error(fetchError.message || "Could not locate dish.");
    }
    if (existing) {
      targetVendorId = existing.vendor_id;
      itemName = existing.name;
      assertVendorCanManage(caller, existing.vendor_id);
      const { error: deleteError } = await supabaseAdmin
        .from("menu_items")
        .delete()
        .eq("id", cleanId);
      if (deleteError) {
        throw new Error(deleteError.message || "Could not remove dish from menu.");
      }
    }
  }

  const customIndex = db.customMenuItems.findIndex((i) => i.id === cleanId);
  if (customIndex >= 0) {
    const customItem = db.customMenuItems[customIndex]!;
    assertVendorCanManage(caller, customItem.vendor_id);
    targetVendorId = targetVendorId ?? customItem.vendor_id;
    itemName = customItem.name;
    db.customMenuItems.splice(customIndex, 1);
  }

  if (!targetVendorId) {
    throw new Error("Menu dish not found.");
  }

  if (!db.deletedMenuItemIds.includes(cleanId)) {
    db.deletedMenuItemIds.push(cleanId);
  }
  delete db.menuItemOverrides[cleanId];
  delete db.menuItemDays[cleanId];

  appendAudit(
    db,
    caller.account?.vendorProfile?.shopName || caller.account?.fullName || "Vendor",
    targetVendorId,
    "Menu dish deleted",
    `Removed "${itemName}" (${cleanId}) from menu.`,
  );
  writeOpsDb(db);
  return { ok: true, deletedItemId: cleanId };
}

export async function deleteVendorAdmin(
  token: string | null | undefined,
  vendorId: string,
): Promise<{ ok: true; deletedVendorId: string }> {
  requireAdmin(token);
  const cleanId = vendorId.trim();
  if (!cleanId) {
    throw new Error("Vendor ID is required.");
  }

  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const vendorAcc = accounts.find((a) => a.id === cleanId && a.role === "vendor");
  const vendorName = vendorAcc?.vendorProfile?.shopName || vendorAcc?.fullName || cleanId;

  if (!db.deletedVendorIds.includes(cleanId)) {
    db.deletedVendorIds.push(cleanId);
  }
  db.partnerStatuses[cleanId] = "suspended";
  db.customMenuItems = db.customMenuItems.filter((item) => {
    if (item.vendor_id === cleanId) {
      if (!db.deletedMenuItemIds.includes(item.id)) {
        db.deletedMenuItemIds.push(item.id);
      }
      return false;
    }
    return true;
  });

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    await supabase.from("menu_items").delete().eq("vendor_id", cleanId);
    const { error: deleteVendorError } = await supabase.from("vendors").delete().eq("id", cleanId);
    if (deleteVendorError) {
      await supabase
        .from("vendors")
        .update({ is_open: false, billing_status: "suspended" })
        .eq("id", cleanId);
    }
  }

  if (vendorAcc) {
    await deidentifyAccountInStore(vendorAcc.id);
  }

  appendAudit(
    db,
    "Admin",
    cleanId,
    "Vendor removed from platform",
    `Deleted "${vendorName}" and cleared its menu items while preserving historical receipts.`,
  );
  writeOpsDb(db);
  return { ok: true, deletedVendorId: cleanId };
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
      <div style="border-bottom:2px solid #9e2a2b;padding-bottom:10px;margin-bottom:10px;">
        <div style="margin-bottom:6px;">
          <img src="${escapeTicketHtml(`${resolvePublicAppUrl()}/images/chopify-logo.png`)}" alt="Chopify" width="110" style="display:block;width:110px;max-width:100%;height:auto;border:0;" />
        </div>
        <div style="font-size:11px;font-weight:700;letter-spacing:1px;color:#9e2a2b;text-transform:uppercase;">A6 Lunch Ticket</div>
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

async function creditVerifiedCourierBondDeposit(
  db: OpsDatabase,
  accounts: AccountProfile[],
  input: {
    courierId: string;
    amountPesewas: number;
    reference: string;
    providerLabel: string;
  },
): Promise<{
  credited: boolean;
  duplicate: boolean;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
}> {
  const cleanRef = input.reference.trim();
  const amountPesewas = Math.round(input.amountPesewas);
  const courierAccount = accounts.find((a) => a.id === input.courierId);
  await syncCourierStateFromSupabase(db, courierAccount ? [courierAccount] : accounts, [
    input.courierId,
  ]);
  const sec = getCourierSecurityRecord(db, input.courierId);

  const alreadyCredited = db.courierBondLedger.some(
    (entry) =>
      entry.courierId === input.courierId &&
      entry.reference === cleanRef &&
      entry.kind === "bond_confirmed",
  );
  if (alreadyCredited) {
    delete db.pendingCourierBondPayments[cleanRef];
    writeOpsDb(db);
    return {
      credited: false,
      duplicate: true,
      securityBondPesewas: sec.securityBondPesewas,
      securityBondStatus: sec.securityBondStatus,
    };
  }

  const nextBalance = Math.max(0, sec.securityBondPesewas + amountPesewas);
  const serviceChargePerDrop = db.settings.serviceChargePesewas || 150;
  const nextStatus: CourierSecurityBondStatus =
    nextBalance >= serviceChargePerDrop ? "posted" : sec.securityBondStatus;

  db.courierSecurity[input.courierId] = {
    ...sec,
    securityBondPesewas: nextBalance,
    securityBondStatus: nextStatus,
    securityBondReference: cleanRef,
  };

  const ledgerEntry: CourierBondEntry = {
    id: `bond-${randomUUID().slice(0, 8)}`,
    courierId: input.courierId,
    kind: "bond_confirmed",
    amountPesewas,
    balanceAfterPesewas: nextBalance,
    reference: cleanRef,
    note: `${input.providerLabel} bond deposit verified (+GH¢${(amountPesewas / 100).toFixed(2)}).`,
    createdAt: new Date().toISOString(),
  };
  db.courierBondLedger.unshift(ledgerEntry);
  if (!hasSupabaseAdminConfig()) {
    const existingCredits = db.courierCreditLedgers[input.courierId] ?? [];
    const currentCredit = Math.max(
      0,
      existingCredits.reduce((sum, entry) => sum + entry.amountPesewas, 0),
    );
    const nextCredit = Math.min(30000, Math.max(currentCredit + amountPesewas, nextBalance));
    const creditDelta = Math.max(0, nextCredit - currentCredit);
    if (creditDelta > 0) {
      db.courierCreditLedgers[input.courierId] = [
        {
          id: `ccr-${randomUUID().slice(0, 8)}`,
          entryType: "topup",
          amountPesewas: creditDelta,
          balanceAfterPesewas: nextCredit,
          referenceId: cleanRef,
          reason: `${input.providerLabel}-verified refundable security bond deposit`,
          createdAt: new Date().toISOString(),
        },
        ...existingCredits,
      ];
    }
  }
  delete db.pendingCourierBondPayments[cleanRef];

  if (courierAccount) {
    await persistCourierState(db, input.courierId, courierAccount);
  }

  appendAudit(
    db,
    courierAccount?.fullName || "Courier",
    cleanRef,
    `Courier Security Bond deposited (${input.providerLabel})`,
    `+GH¢${(amountPesewas / 100).toFixed(2)} verified via ${input.providerLabel}. New bond balance: GH¢${(nextBalance / 100).toFixed(2)}.`,
  );
  writeOpsDb(db);

  return {
    credited: true,
    duplicate: false,
    securityBondPesewas: nextBalance,
    securityBondStatus: nextStatus,
  };
}

export async function beginCourierBondPayment(
  token: string | null | undefined,
  input: { amountPesewas: number },
): Promise<{ reference: string; checkoutUrl: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to pay the refundable security bond.");
  }
  const dbCheck = readOpsDb();
  const accountsCheck = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(dbCheck, accountsCheck, [caller.account.id]);
  const courierMatch = getMergedCouriers(dbCheck, accountsCheck).find(
    (c) => c.id === caller.account?.id,
  );
  if ((courierMatch?.status ?? "pending") !== "active") {
    throw new Error("Wait for Admin approval before depositing your refundable Security Bond.");
  }
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas < 100) {
    throw new Error("Enter a valid bond amount of at least GH¢1.00.");
  }

  const checkout = await createMoolreCheckout({
    accountId: caller.account.id,
    amountPesewas,
    customerEmail: caller.account.email ?? "",
    customerName: caller.account.fullName || "Chopify Courier",
    purpose: "courier_bond",
    returnPath: "/courier",
  });
  const db = readOpsDb();
  db.pendingCourierBondPayments[checkout.reference] = {
    courierId: caller.account.id,
    amountPesewas,
    provider: "moolre",
    createdAt: new Date().toISOString(),
  };
  writeOpsDb(db);
  return checkout;
}

export async function verifyCourierBondPayment(
  token: string | null | undefined,
  input: { reference: string },
): Promise<{
  ok: boolean;
  status: "success" | "pending" | "failed";
  credited: boolean;
  amountPesewas: number;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
  reference: string;
  message: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to verify your security bond deposit.");
  }

  const txRef = input.reference.trim();
  if (!txRef) {
    throw new Error("Missing Moolre security bond payment reference.");
  }

  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const pending = db.pendingCourierBondPayments[txRef];
  const targetCourierId =
    pending?.courierId || (caller.role === "courier" ? caller.account?.id : undefined);
  if (!targetCourierId) {
    throw new Error("Could not match this bond deposit to a courier account.");
  }
  if (caller.role === "courier" && caller.account?.id !== targetCourierId) {
    throw new Error("This security bond reference belongs to a different courier account.");
  }

  const moolreVerified = await verifyMoolreTransaction(txRef);
  if (moolreVerified.status !== "success" || moolreVerified.amountPesewas <= 0) {
    const sec = getCourierSecurityRecord(db, targetCourierId);
    const mappedStatus: "pending" | "failed" =
      moolreVerified.status === "pending" ? "pending" : "failed";
    return {
      ok: false,
      status: mappedStatus,
      credited: false,
      amountPesewas: moolreVerified.amountPesewas,
      securityBondPesewas: sec.securityBondPesewas,
      securityBondStatus: sec.securityBondStatus,
      reference: txRef,
      message:
        mappedStatus === "pending"
          ? "Your Moolre bond deposit is still confirming. Tap check again in a moment."
          : "Moolre did not confirm this security bond payment.",
    };
  }

  if (moolreVerified.currency !== "GHS") {
    throw new Error("Verified Moolre bond transaction must be in GHS.");
  }

  const courierAccount = accounts.find((a) => a.id === targetCourierId);

  if (hasSupabaseAdminConfig()) {
    try {
      const rpcRaw = await applyMoolrePaymentEvent({
        kind: "payment",
        status: "success",
        reference: txRef,
        providerReference: moolreVerified.providerReference,
        amountPesewas: moolreVerified.amountPesewas,
        feePesewas: 0,
        currency: moolreVerified.currency,
        eventName: "payment.succeeded",
        message: "Verified via Moolre courier bond status check",
      });
      const rec = isRecord(rpcRaw) ? rpcRaw : null;
      if (rec && rec["ok"] === true && rec["status"] === "succeeded") {
        const duplicate = rec["duplicate"] === true;
        await syncCourierStateFromSupabase(db, courierAccount ? [courierAccount] : accounts, [
          targetCourierId,
        ]);
        delete db.pendingCourierBondPayments[txRef];
        const refreshedSec = getCourierSecurityRecord(db, targetCourierId);
        if (!duplicate) {
          appendAudit(
            db,
            courierAccount?.fullName || "Courier",
            txRef,
            "Courier Security Bond deposited (Moolre)",
            `+GH¢${(moolreVerified.amountPesewas / 100).toFixed(2)} verified via Moolre. New bond balance: GH¢${(refreshedSec.securityBondPesewas / 100).toFixed(2)}.`,
          );
        }
        writeOpsDb(db);
        return {
          ok: true,
          status: "success",
          credited: !duplicate,
          amountPesewas: moolreVerified.amountPesewas,
          securityBondPesewas: refreshedSec.securityBondPesewas,
          securityBondStatus: refreshedSec.securityBondStatus,
          reference: txRef,
          message: duplicate
            ? `Security Bond deposit of GH¢${(moolreVerified.amountPesewas / 100).toFixed(2)} is already reflected on your account.`
            : `Security Bond topped up by GH¢${(moolreVerified.amountPesewas / 100).toFixed(2)}.`,
        };
      }
    } catch (rpcError) {
      console.error("[Moolre] Courier bond RPC verification fallback triggered:", rpcError);
    }
  }

  const creditRes = await creditVerifiedCourierBondDeposit(db, accounts, {
    courierId: targetCourierId,
    amountPesewas: moolreVerified.amountPesewas,
    reference: txRef,
    providerLabel: "Moolre",
  });
  return {
    ok: true,
    status: "success",
    credited: creditRes.credited,
    amountPesewas: moolreVerified.amountPesewas,
    securityBondPesewas: creditRes.securityBondPesewas,
    securityBondStatus: creditRes.securityBondStatus,
    reference: txRef,
    message: creditRes.duplicate
      ? `Security Bond deposit of GH¢${(moolreVerified.amountPesewas / 100).toFixed(2)} is already reflected on your account.`
      : `Security Bond topped up by GH¢${(moolreVerified.amountPesewas / 100).toFixed(2)}.`,
  };
}

export async function syncCourierBondAfterMoolreWebhook(input: {
  reference: string;
  amountPesewas: number;
  courierId?: string;
}): Promise<void> {
  const cleanRef = input.reference.trim();
  if (!cleanRef) return;
  const db = readOpsDb();
  const pending = db.pendingCourierBondPayments[cleanRef];
  const targetCourierId = input.courierId?.trim() || pending?.courierId;
  const accounts = await listRegisteredAccountsInternal();

  if (targetCourierId && hasSupabaseAdminConfig()) {
    const courierAccount = accounts.find((a) => a.id === targetCourierId);
    await syncCourierStateFromSupabase(db, courierAccount ? [courierAccount] : accounts, [
      targetCourierId,
    ]);
    delete db.pendingCourierBondPayments[cleanRef];
    const refreshedSec = getCourierSecurityRecord(db, targetCourierId);
    appendAudit(
      db,
      courierAccount?.fullName || "Courier",
      cleanRef,
      "Courier Security Bond deposited (Moolre)",
      `+GH¢${(Math.round(input.amountPesewas) / 100).toFixed(2)} confirmed via Moolre webhook. New bond balance: GH¢${(refreshedSec.securityBondPesewas / 100).toFixed(2)}.`,
    );
    writeOpsDb(db);
    return;
  }

  if (targetCourierId && input.amountPesewas > 0) {
    await creditVerifiedCourierBondDeposit(db, accounts, {
      courierId: targetCourierId,
      amountPesewas: input.amountPesewas,
      reference: cleanRef,
      providerLabel: "Moolre",
    });
  }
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
  return createMoolreCheckout({
    accountId: caller.account.id,
    amountPesewas,
    customerEmail: caller.account.email ?? "",
    customerName: caller.account.fullName || "Chopify Courier",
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
    db.settings.adminNotificationEmail?.trim() || process.env["ADMIN_EMAIL"]?.trim() || "";
  if (adminEmail) {
    try {
      await sendTransactionalEmail({
        to: adminEmail,
        subject: `Chopify Bond Review: ${caller.account.fullName} submitted GH¢${(amountPesewas / 100).toFixed(2)}`,
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("Security Bond Review", true)}</div><div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;"><p>Courier <strong>${escapeTicketHtml(caller.account.fullName)}</strong> (${escapeTicketHtml(caller.account.phone)}) submitted a refundable Security Bond MoMo deposit reference: <strong>${escapeTicketHtml(reference)}</strong> for <strong>GH¢${(amountPesewas / 100).toFixed(2)}</strong>.</p><p>Verify MoMo receipt and confirm in <strong>/admin &rarr; Approvals / Couriers</strong>.</p></div></div>`,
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
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;">
          <div style="background:#9e2a2b;padding:22px 24px;color:#ffffff;">
            ${buildEmailLogoHeaderHtml("Account Deletion Request", true)}
          </div>
          <div style="padding:24px;font-size:14px;line-height:1.65;color:#1f1614;">
            <h2 style="color:#9e2a2b;margin-top:0;font-size:18px;">Account Deletion Request Submitted</h2>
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

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const rpcRes = await supabase.rpc("admin_review_account_deletion", {
      p_request_id: input.requestId,
      p_decision: input.decision,
      p_admin_notes: notes,
    });
    if (rpcRes.error) {
      const rpcMsg = (rpcRes.error.message || "").toLowerCase();
      const isMissingFn =
        rpcRes.error.code === "PGRST202" ||
        rpcRes.error.code === "42883" ||
        rpcMsg.includes("could not find the function") ||
        rpcMsg.includes("does not exist");
      if (!isMissingFn) {
        throw new Error(rpcRes.error.message || "Failed to review account deletion request.");
      }
      const updateRes = await supabase
        .from("account_deletion_requests")
        .update({
          status: input.decision,
          admin_notes: notes,
          reviewed_by: "admin",
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", input.requestId);
      if (updateRes.error && !isSupabaseMissingTableError(updateRes.error)) {
        throw formatSupabaseDbError("account_deletion_requests", updateRes.error);
      }
    }
  }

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

// ============================================================================
// Upgrade v6: Payment Screenshots, Courier Tips (KoraPay), Blue Gate Pickups,
// and Vendor Tech-Comfort Survey / Simple Mode
// ============================================================================

export async function uploadOrderPaymentScreenshot(
  token: string | null | undefined,
  input: { orderId: string; screenshotUrl: string; reference?: string },
): Promise<{
  orderId: string;
  paymentScreenshotUrl: string;
  paymentScreenshotUploadedAt: string;
  momoPaymentReference: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account || caller.role !== "customer") {
    throw new Error("Sign in as the customer who placed this order to upload a receipt.");
  }
  const url = (input.screenshotUrl ?? "").trim();
  if (!isSafePaymentScreenshotUrl(url)) {
    throw new Error(
      "Upload a valid JPG, PNG, or WebP payment screenshot under 350 KB (after compression).",
    );
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  const isOwner =
    order.customerAccountId === caller.account.id ||
    (!order.customerAccountId &&
      Boolean(caller.account.phone && order.customerPhone === caller.account.phone));
  if (!isOwner) throw new Error("You can only upload receipts for your own orders.");
  if (order.paymentMode !== "momo") {
    throw new Error("Payment screenshots apply to MoMo orders only.");
  }
  if (order.status === "cancelled" || order.status === "delivered") {
    throw new Error("This order can no longer accept a payment screenshot.");
  }

  const nowIso = new Date().toISOString();
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  order.paymentScreenshotUrl = url;
  order.paymentScreenshotUploadedAt = nowIso;
  order.customerMarkedPaidAt = order.customerMarkedPaidAt ?? nowIso;
  const cleanRef = (input.reference ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (cleanRef) {
    order.momoPaymentReference = cleanRef;
  }
  order.updatedAt = nowIso;

  appendAudit(
    db,
    caller.account.fullName || order.customerName,
    order.orderNumber,
    "Payment screenshot uploaded",
    cleanRef
      ? `Uploaded MoMo receipt screenshot (ref: ${cleanRef}). Awaiting vendor check.`
      : "Uploaded MoMo receipt screenshot. Awaiting vendor check.",
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);

  void sendWebPushToAccount(
    order.vendorId,
    buildVendorOrderAlertPushPayload({
      orderNumber: order.orderNumber,
      stage: "receipt_uploaded",
      foodTotalPesewas: order.foodTotalPesewas,
      customerName: order.customerName,
    }),
  );

  return {
    orderId: order.id,
    paymentScreenshotUrl: url,
    paymentScreenshotUploadedAt: nowIso,
    momoPaymentReference: order.momoPaymentReference ?? "",
  };
}

export async function beginCourierTipKorapay(
  token: string | null | undefined,
  input: { orderId: string; amountPesewas: number; customerEmail?: string },
): Promise<{
  tip: CourierTipRecord;
  checkoutUrl: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "customer" || !caller.account) {
    throw new Error("Sign in as the customer who received this order to send a courier tip.");
  }
  const validated = validateCourierTipPesewas(input.amountPesewas);
  if (!validated.ok) {
    throw new Error(validated.reason);
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  const isOwner =
    order.customerAccountId === caller.account.id ||
    (!order.customerAccountId && order.customerPhone === caller.account.phone);
  if (!isOwner) throw new Error("You can only tip the courier for your own order.");
  if (order.status !== "delivered") {
    throw new Error("Tips open once your order has been marked delivered.");
  }
  if (!order.assignedCourierId) {
    throw new Error("No courier is assigned to this order.");
  }

  const resolvedEmail = (input.customerEmail?.trim() || caller.account.email || "").toLowerCase();
  if (!resolvedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
    throw new Error("Add a valid email address to your account before sending a tip.");
  }

  const accounts = await listRegisteredAccountsInternal();
  const courierAccount = accounts.find((a) => a.id === order.assignedCourierId);
  const courierPhone = normalizeGhanaPhone(
    courierAccount?.courierProfile?.momoNumber ||
      courierAccount?.phone ||
      order.assignedCourierPhone ||
      "",
  );
  if (!courierPhone || courierPhone.length < 13) {
    throw new Error("This courier does not have a valid Mobile Money number saved yet.");
  }
  const courierNetwork: MomoNetwork =
    normalizeMomoNetwork(courierAccount?.courierProfile?.momoNetwork) || "mtn";

  const checkout = await createMoolreCheckout({
    accountId: caller.account.id,
    amountPesewas: validated.amountPesewas,
    customerEmail: resolvedEmail,
    customerName: caller.account.fullName || order.customerName || "Chopify Customer",
    purpose: "courier_tip",
    orderId: order.id,
    returnPath: `/orders?order=${encodeURIComponent(order.orderNumber)}`,
    narration: `Courier tip for ${order.orderNumber}`,
    channels: ["mobile_money", "card"],
  });

  const nowIso = new Date().toISOString();
  const tip: CourierTipRecord = {
    id: `tip-${randomUUID()}`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerAccountId: caller.account.id,
    courierAccountId: order.assignedCourierId,
    courierName: order.assignedCourierName || courierAccount?.fullName || "Courier",
    courierPhone,
    courierNetwork,
    amountPesewas: validated.amountPesewas,
    korapayReference: checkout.reference,
    payoutReference: `CHOPTIP${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`,
    providerReference: "",
    status: "pending_payment",
    failureReason: "",
    paidAt: null,
    disbursedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.courierTips.unshift(tip);
  order.courierTipPesewas = validated.amountPesewas;
  order.courierTipStatus = "pending_payment";
  order.updatedAt = nowIso;
  appendAudit(
    db,
    caller.account.fullName || order.customerName,
    order.orderNumber,
    "Courier tip checkout started",
    `GH¢${(validated.amountPesewas / 100).toFixed(2)} tip via Moolre for ${tip.courierName} (${checkout.reference}).`,
  );
  writeOpsDb(db);
  return { tip, checkoutUrl: checkout.checkoutUrl };
}

export async function settleCourierTipAfterKorapayPaid(input: {
  orderId: string;
  reference: string;
}): Promise<{ settled: boolean; disbursed: boolean }> {
  const db = readOpsDb();
  const tip = db.courierTips.find(
    (entry) =>
      entry.korapayReference === input.reference ||
      (entry.orderId === input.orderId && entry.status === "pending_payment"),
  );
  if (!tip) return { settled: false, disbursed: false };
  if (tip.status === "disbursed" || tip.status === "paid_pending_payout") {
    return { settled: true, disbursed: tip.status === "disbursed" };
  }

  const nowIso = new Date().toISOString();
  tip.status = "paid_pending_payout";
  tip.paidAt = nowIso;
  tip.updatedAt = nowIso;

  const order = db.orders.find((o) => o.id === tip.orderId);
  if (order) {
    order.courierTipPesewas = tip.amountPesewas;
    order.courierTipStatus = "paid_pending_payout";
    order.updatedAt = nowIso;
  }

  let disbursed = false;
  if (isMoolreAutoPayoutsEnabled()) {
    const res = await disburseMoolreMobileMoney({
      reference: tip.payoutReference,
      amountPesewas: tip.amountPesewas,
      mobileNumber: tip.courierPhone,
      network: tip.courierNetwork,
      customerName: tip.courierName,
      customerEmail: "payouts@chopify.shop",
      narration: `Chopify customer tip (${tip.orderNumber})`,
    });
    if (res.ok) {
      tip.providerReference = res.providerReference;
      if (res.status === "success" || res.status === "paid") {
        tip.status = "disbursed";
        tip.disbursedAt = new Date().toISOString();
        disbursed = true;
      }
      if (order) {
        order.courierTipStatus = tip.status;
      }
      appendAudit(
        db,
        "Moolre Tip Payout",
        tip.orderNumber,
        "Courier tip auto-disbursement initiated",
        `GH¢${(tip.amountPesewas / 100).toFixed(2)} sent to ${tip.courierName} (${tip.courierPhone} · ${tip.courierNetwork.toUpperCase()}).`,
      );
    } else {
      tip.failureReason = res.message.slice(0, 240);
      if (res.permanentFailure) {
        tip.status = "failed";
        if (order) order.courierTipStatus = "failed";
      }
      appendAudit(
        db,
        "Moolre Tip Payout",
        tip.orderNumber,
        "Courier tip auto-disbursement held",
        res.message,
      );
    }
  } else {
    appendAudit(
      db,
      "Moolre Webhook",
      tip.orderNumber,
      "Courier tip paid (awaiting MoMo payout)",
      `GH¢${(tip.amountPesewas / 100).toFixed(2)} collected for ${tip.courierName}. Enable MOOLRE_PAYOUTS_ENABLED=true for automatic MoMo release.`,
    );
  }

  writeOpsDb(db);
  void sendWebPushToAccount(tip.courierAccountId, {
    title: `You received a GH¢${(tip.amountPesewas / 100).toFixed(2)} tip!`,
    body: `Order ${tip.orderNumber} customer tipped you${disbursed ? " — sent to your MoMo!" : " — queued for MoMo release."}`,
    url: "/courier",
    tag: `courier-tip-${tip.orderNumber}`,
  });
  return { settled: true, disbursed };
}

export function syncCourierTipTransferWebhookLocal(input: {
  reference: string;
  providerReference: string;
  nextStatus: "paid" | "failed";
  reason: string;
}): boolean {
  const db = readOpsDb();
  const tip = db.courierTips.find(
    (entry) =>
      entry.payoutReference === input.reference ||
      (Boolean(input.providerReference) && entry.providerReference === input.providerReference),
  );
  if (!tip) return false;
  if (tip.status === "disbursed" || tip.status === "failed") return true;

  const nowIso = new Date().toISOString();
  tip.status = input.nextStatus === "paid" ? "disbursed" : "failed";
  if (input.providerReference) tip.providerReference = input.providerReference;
  if (input.nextStatus === "paid") {
    tip.disbursedAt = nowIso;
  } else {
    tip.failureReason = input.reason.slice(0, 240) || "Transfer failed";
  }
  tip.updatedAt = nowIso;
  const order = db.orders.find((o) => o.id === tip.orderId);
  if (order) {
    order.courierTipStatus = tip.status;
    order.updatedAt = nowIso;
  }
  appendAudit(
    db,
    "Moolre Webhook",
    tip.orderNumber,
    input.nextStatus === "paid" ? "Courier tip MoMo disbursed" : "Courier tip MoMo failed",
    input.nextStatus === "paid"
      ? `GH¢${(tip.amountPesewas / 100).toFixed(2)} delivered to ${tip.courierName}'s MoMo.`
      : tip.failureReason,
  );
  writeOpsDb(db);
  return true;
}

export async function createBlueGatePickup(
  token: string | null | undefined,
  input: {
    outsideVendorName?: string;
    outsideRiderName: string;
    outsideRiderPhone: string;
    itemDescription: string;
    itemCostPesewas?: number;
    itemPaymentStatus: BlueGateItemPaymentStatus;
    deliveryDestination: string;
    customerPhone?: string;
    notes?: string;
    feePaymentMode?: "cash_on_delivery" | "korapay" | "wallet";
    outsideRiderEtaMinutes?: number;
  },
): Promise<BlueGatePickupRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account || caller.role !== "customer") {
    throw new Error("Sign in as a customer to book a Blue Gate courier pickup.");
  }
  const outsideRiderName = (input.outsideRiderName ?? "").trim().slice(0, 80);
  if (outsideRiderName.length < 2) {
    throw new Error("Enter the outside rider's name so our courier can identify the package.");
  }
  const outsideRiderPhone = normalizeGhanaPhone(input.outsideRiderPhone ?? "");
  if (!outsideRiderPhone || outsideRiderPhone.length < 13) {
    throw new Error("Enter a valid 9-digit Ghana phone number for the outside rider.");
  }
  const itemDescription = (input.itemDescription ?? "").trim().slice(0, 200);
  if (itemDescription.length < 3) {
    throw new Error("Describe the item waiting at Blue Gate (e.g. 2 packs Waakye, parcel).");
  }
  const deliveryDestination = (input.deliveryDestination ?? "").trim().slice(0, 160);
  if (deliveryDestination.length < 3) {
    throw new Error("Enter your office building, floor, and room for final handover.");
  }
  const customerPhone = normalizeGhanaPhone(
    input.customerPhone?.trim() || caller.account.phone || "",
  );
  if (!customerPhone || customerPhone.length < 13) {
    throw new Error("Enter a valid Ghana contact phone number.");
  }
  const itemCostPesewas = Math.max(0, Math.round(Number(input.itemCostPesewas ?? 0)));
  if (!Number.isSafeInteger(itemCostPesewas) || itemCostPesewas > 500_000) {
    throw new Error("Enter a valid item cost (up to GH¢5,000.00).");
  }
  const paymentStatus: BlueGateItemPaymentStatus =
    input.itemPaymentStatus === "cod_paid_by_courier" ||
    input.itemPaymentStatus === "pay_on_arrival"
      ? input.itemPaymentStatus
      : "prepaid";

  const db = readOpsDb();
  if (input.feePaymentMode === "wallet") {
    await hydrateOpsSnapshotSupabase(db);
  }
  const nowIso = new Date().toISOString();
  const alertTiming = computeBlueGateAlertTiming(input.outsideRiderEtaMinutes, nowIso);
  const bookingNumber = `BG-${randomInt(1000, 9999)}-${randomBytes(1).toString("hex").toUpperCase()}`;

  let feePaymentMode: "cash_on_delivery" | "korapay" | "wallet" = "cash_on_delivery";
  let feePaymentStatus: BlueGatePickupRecord["feePaymentStatus"] = "unpaid";
  let feePaymentReference: string | undefined;

  if (input.feePaymentMode === "wallet") {
    const debitRes = applyCustomerWalletDebit({
      currentBalancePesewas: db.customerWallets[caller.account.id] ?? 0,
      existingTransactions: db.customerWalletTransactions,
      accountId: caller.account.id,
      amountPesewas: BLUE_GATE_PICKUP_FEE_PESEWAS,
      reference: bookingNumber,
      type: "dispatch_payment",
      description: `Blue Gate courier pickup ${bookingNumber}`,
      nowIso,
      idFactory: () => `cwtx-${randomUUID()}`,
    });
    if (!debitRes.ok) {
      throw new Error(debitRes.reason);
    }
    db.customerWallets[caller.account.id] = debitRes.nextBalancePesewas;
    if (debitRes.transaction) {
      db.customerWalletTransactions.unshift(debitRes.transaction);
      if (db.customerWalletTransactions.length > 2000) {
        db.customerWalletTransactions = db.customerWalletTransactions.slice(0, 2000);
      }
    }
    feePaymentMode = "wallet";
    feePaymentStatus = "paid";
    feePaymentReference = `WALLET-${bookingNumber}`;
  } else if (input.feePaymentMode === "korapay") {
    feePaymentMode = "korapay";
    feePaymentStatus = "awaiting_korapay";
  }

  const booking: BlueGatePickupRecord = {
    id: `bg-${randomUUID()}`,
    bookingNumber,
    customerAccountId: caller.account.id,
    customerName: caller.account.fullName || "Customer",
    customerPhone,
    outsideVendorName: (input.outsideVendorName ?? "").trim().slice(0, 100),
    outsideRiderName,
    outsideRiderPhone,
    itemDescription,
    itemCostPesewas,
    itemPaymentStatus: paymentStatus,
    pickupGate: "Blue Gate",
    deliveryDestination,
    // Strictly server-enforced flat fee: GH¢7.00 (700 pesewas)
    deliveryFeePesewas: BLUE_GATE_PICKUP_FEE_PESEWAS,
    feePaymentMode,
    feePaymentStatus,
    ...(feePaymentReference ? { feePaymentReference } : {}),
    pickupProofPhotoUrl: null,
    pickupProofUploadedAt: null,
    handoverCode: String(randomInt(0, 10000)).padStart(4, "0"),
    assignedCourierId: null,
    assignedCourierName: null,
    assignedCourierPhone: null,
    status: "open",
    notes: (input.notes ?? "").trim().slice(0, 200),
    outsideRiderEtaMinutes: alertTiming.clampedEtaMinutes,
    alertScheduledAt: alertTiming.alertScheduledAt,
    initialAlertSentAt: alertTiming.shouldAlertNow ? nowIso : null,
    realertSentAt: null,
    backupAlertSentAt: null,
    backupEscalatedToCourierId: null,
    backupEscalatedToCourierName: null,
    releaseCount: 0,
    lastReleasedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.blueGatePickups.unshift(booking);
  appendAudit(
    db,
    booking.customerName,
    booking.bookingNumber,
    feePaymentMode === "wallet"
      ? "Blue Gate pickup booked (Chopify Wallet)"
      : "Blue Gate pickup booked",
    alertTiming.shouldAlertNow
      ? `${itemDescription} from ${outsideRiderName} -> ${deliveryDestination} (ETA ${alertTiming.clampedEtaMinutes}m, couriers alerted now).`
      : `${itemDescription} from ${outsideRiderName} -> ${deliveryDestination} (ETA ${alertTiming.clampedEtaMinutes}m, alert scheduled at ${alertTiming.alertScheduledAt}).`,
  );
  writeOpsDb(db);
  if (feePaymentMode === "wallet") {
    await persistOpsSnapshotSupabaseAsync(db);
  }

  if (alertTiming.shouldAlertNow) {
    const accounts = await listRegisteredAccountsInternal();
    const targetCourierIds = getBlueGateTargetCourierIds(db, accounts, false);
    if (targetCourierIds.length > 0) {
      void sendWebPushToAccounts(targetCourierIds, {
        title: `Blue Gate Pickup · ${booking.bookingNumber}`,
        body: `ETA ~${alertTiming.clampedEtaMinutes}m · GH¢7.00 fee · "${itemDescription}". Claim now if on site.`,
        url: "/courier",
        tag: `blue-gate-${booking.bookingNumber}`,
      });
    }
  }
  return booking;
}

function getBlueGateTargetCourierIds(
  db: OpsDatabase,
  accounts: AccountProfile[],
  includeOnlineFallback: boolean,
): string[] {
  const activeCouriers = getMergedCouriers(db, accounts).filter((c) => c.status === "active");
  const onSiteIds = activeCouriers
    .filter((c) => {
      const sec = getCourierSecurityRecord(db, c.id, c);
      return isOnSiteCheckInActive(sec.onSiteExpiresAt);
    })
    .map((c) => c.id);
  if (onSiteIds.length > 0 || !includeOnlineFallback) {
    return onSiteIds;
  }
  return activeCouriers
    .filter((c) => {
      const sec = getCourierSecurityRecord(db, c.id, c);
      return Boolean(sec.isOnline);
    })
    .map((c) => c.id);
}

async function processBlueGateEscalations(
  db: OpsDatabase,
  accounts: AccountProfile[],
  nowMs: number = Date.now(),
): Promise<{ initialAlerts: number; realerts: number; backupEscalations: number }> {
  let initialAlerts = 0;
  let realerts = 0;
  let backupEscalations = 0;
  let dirty = false;
  const nowIso = new Date(nowMs).toISOString();
  const backupId = db.settings.backupCourierId?.trim() || "";
  const backupCourier = backupId
    ? getMergedCouriers(db, accounts).find((c) => c.id === backupId)
    : undefined;
  const backupName = db.settings.backupCourierName?.trim() || backupCourier?.fullName || "";
  const backupPhone = db.settings.backupCourierPhone?.trim() || backupCourier?.phone || "";

  for (const pickup of db.blueGatePickups) {
    const action = evaluateBlueGateEscalation(pickup, nowMs);
    if (action === "none") continue;

    if (action === "initial_alert") {
      pickup.initialAlertSentAt = nowIso;
      pickup.updatedAt = nowIso;
      initialAlerts += 1;
      dirty = true;
      const targets = getBlueGateTargetCourierIds(db, accounts, false);
      if (targets.length > 0) {
        void sendWebPushToAccounts(targets, {
          title: `Blue Gate Pickup · ${pickup.bookingNumber}`,
          body: `Outside rider ~15 min out · GH¢7.00 fee · "${pickup.itemDescription}". Claim now if on site.`,
          url: "/courier",
          tag: `blue-gate-${pickup.bookingNumber}`,
        });
      }
      appendAudit(
        db,
        "System",
        pickup.bookingNumber,
        "Blue Gate 15-min alert sent",
        `Alerted ${targets.length} on-site courier(s) ahead of rider arrival.`,
      );
      continue;
    }

    if (action === "realert") {
      pickup.realertSentAt = nowIso;
      pickup.updatedAt = nowIso;
      realerts += 1;
      dirty = true;
      const targets = getBlueGateTargetCourierIds(db, accounts, true);
      if (targets.length > 0) {
        void sendWebPushToAccounts(targets, {
          title: `REMINDER (${BLUE_GATE_REALERT_MINUTES}m unclaimed) · ${pickup.bookingNumber}`,
          body: `Still needs a courier at Blue Gate! GH¢7.00 fee · "${pickup.itemDescription}".`,
          url: "/courier",
          tag: `blue-gate-realert-${pickup.bookingNumber}`,
        });
      }
      appendAudit(
        db,
        "System",
        pickup.bookingNumber,
        "Blue Gate 3-min re-alert sent",
        `Unclaimed after ${BLUE_GATE_REALERT_MINUTES} min; re-alerted ${targets.length} courier(s).`,
      );
      continue;
    }

    if (action === "backup") {
      pickup.backupAlertSentAt = nowIso;
      pickup.backupEscalatedToCourierId = backupId || null;
      pickup.backupEscalatedToCourierName = backupName || "Coordinator";
      pickup.updatedAt = nowIso;
      backupEscalations += 1;
      dirty = true;
      if (backupId) {
        void sendWebPushToAccount(backupId, {
          title: `BACKUP CALL (${BLUE_GATE_BACKUP_MINUTES}m unclaimed) · ${pickup.bookingNumber}`,
          body: `You are the named backup courier. Please claim "${pickup.itemDescription}" at Blue Gate (GH¢7.00).`,
          url: "/courier",
          tag: `blue-gate-backup-${pickup.bookingNumber}`,
        });
      }
      if (backupPhone) {
        void sendNotifySmsBatch({
          recipients: [backupPhone],
          message: `Chopify BACKUP: Blue Gate pickup ${pickup.bookingNumber} (${pickup.itemDescription}) is unclaimed after ${BLUE_GATE_BACKUP_MINUTES} min. Open Courier Portal to claim.`,
          senderId: db.settings.notifySenderId || "Chopify",
        }).catch(() => {});
      }
      appendAudit(
        db,
        "System",
        pickup.bookingNumber,
        "Blue Gate 7-min backup escalation",
        backupName
          ? `Unclaimed after ${BLUE_GATE_BACKUP_MINUTES} min; called named backup courier ${backupName}${backupPhone ? ` (${backupPhone})` : ""}.`
          : `Unclaimed after ${BLUE_GATE_BACKUP_MINUTES} min; no named backup courier set yet.`,
      );
    }
  }

  if (dirty) {
    writeOpsDb(db);
  }
  return { initialAlerts, realerts, backupEscalations };
}

export async function runBlueGateEscalationSweepAdmin(
  token: string | null | undefined,
): Promise<{ initialAlerts: number; realerts: number; backupEscalations: number }> {
  requireAdmin(token);
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await syncCourierStateFromSupabase(db, accounts);
  return processBlueGateEscalations(db, accounts);
}

export async function listMyBlueGatePickups(
  token: string | null | undefined,
): Promise<BlueGatePickupRecord[]> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) return [];
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await processBlueGateEscalations(db, accounts);
  return db.blueGatePickups
    .filter((b) => b.customerAccountId === caller.account!.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function claimBlueGatePickup(
  token: string | null | undefined,
  pickupId: string,
): Promise<BlueGatePickupRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller) throw new Error("Sign in as an approved Courier to claim a Blue Gate pickup.");
  return withClaimLock(`bluegate:${pickupId}`, async () => {
    const db = readOpsDb();
    const accounts = await listRegisteredAccountsInternal();
    await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
    assertCourierApproved(db, accounts, caller);

    if (caller.role === "courier" && caller.account) {
      const sec = getCourierSecurityRecord(db, caller.account.id);
      if (!isOnSiteCheckInActive(sec.onSiteExpiresAt)) {
        throw new Error(
          'Tap "I\'m on site" first to confirm you are inside Parliament today before claiming Blue Gate pickups.',
        );
      }
    }

    const pickup = db.blueGatePickups.find((p) => p.id === pickupId);
    if (!pickup) throw new Error("Blue Gate booking not found.");
    if (pickup.status !== "open" || pickup.assignedCourierId) {
      throw new Error("This Blue Gate pickup has already been claimed.");
    }
    pickup.assignedCourierId = caller.account?.id ?? "admin";
    pickup.assignedCourierName = caller.account?.fullName || "Chopify Courier";
    pickup.assignedCourierPhone = caller.account?.phone || "";
    pickup.status = "accepted";
    pickup.updatedAt = new Date().toISOString();
    appendAudit(
      db,
      pickup.assignedCourierName,
      pickup.bookingNumber,
      "Blue Gate pickup claimed",
      `Courier heading to Blue Gate for ${pickup.itemDescription}.`,
    );
    writeOpsDb(db);
    void sendWebPushToAccount(pickup.customerAccountId, {
      title: `Courier assigned · ${pickup.bookingNumber}`,
      body: `${pickup.assignedCourierName} is heading to Blue Gate to collect your delivery.`,
      url: "/account",
      tag: `blue-gate-${pickup.bookingNumber}`,
    });
    return caller.role === "admin" ? pickup : redactBlueGatePickupForCourier(pickup);
  });
}

export async function releaseBlueGatePickup(
  token: string | null | undefined,
  input: { pickupId: string; reason?: string },
): Promise<BlueGatePickupRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller) throw new Error("Sign in as an approved Courier.");
  return withClaimLock(`bluegate:${input.pickupId}`, async () => {
    const db = readOpsDb();
    const accounts = await listRegisteredAccountsInternal();
    const pickup = db.blueGatePickups.find((p) => p.id === input.pickupId);
    if (!pickup) throw new Error("Blue Gate booking not found.");
    if (caller.role !== "admin" && pickup.assignedCourierId !== caller.account?.id) {
      throw new Error("You can only release Blue Gate pickups you claimed.");
    }
    if (pickup.status !== "accepted") {
      throw new Error("Only accepted pickups not yet collected can be handed back.");
    }
    const nowIso = new Date().toISOString();
    const formerCourierName = pickup.assignedCourierName || caller.account?.fullName || "Courier";
    const formerCourierId = pickup.assignedCourierId;
    const cleanReason = (input.reason ?? "").trim().slice(0, 160);
    pickup.assignedCourierId = null;
    pickup.assignedCourierName = null;
    pickup.assignedCourierPhone = null;
    pickup.status = "open";
    pickup.releaseCount = (pickup.releaseCount ?? 0) + 1;
    pickup.lastReleasedAt = nowIso;
    pickup.lastReleaseReason = cleanReason;
    // Restart the 3-min / 7-min escalation deadline cleanly for the open pickup.
    pickup.initialAlertSentAt = nowIso;
    pickup.realertSentAt = null;
    pickup.backupAlertSentAt = null;
    pickup.updatedAt = nowIso;
    appendAudit(
      db,
      formerCourierName,
      pickup.bookingNumber,
      "Blue Gate pickup released",
      cleanReason
        ? `${formerCourierName} handed back pickup: ${cleanReason}`
        : `${formerCourierName} handed back pickup for reassignment.`,
    );
    writeOpsDb(db);

    const targets = getBlueGateTargetCourierIds(db, accounts, true).filter(
      (id) => id !== formerCourierId,
    );
    if (targets.length > 0) {
      void sendWebPushToAccounts(targets, {
        title: `Pickup released · ${pickup.bookingNumber}`,
        body: `Re-opened for claim! "${pickup.itemDescription}" at Blue Gate (GH¢7.00).`,
        url: "/courier",
        tag: `blue-gate-release-${pickup.bookingNumber}`,
      });
    }
    return caller.role === "admin" ? pickup : redactBlueGatePickupForCourier(pickup);
  });
}

export async function updateBlueGatePickupStatus(
  token: string | null | undefined,
  input: {
    pickupId: string;
    status: "picked_up" | "delivered";
    handoverCode?: string;
    pickupProofPhotoUrl?: string;
  },
): Promise<BlueGatePickupRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller) throw new Error("Sign in as an approved Courier.");
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  if (caller.role !== "admin") {
    assertCourierApproved(db, accounts, caller);
  }
  const pickup = db.blueGatePickups.find((p) => p.id === input.pickupId);
  if (!pickup) throw new Error("Blue Gate booking not found.");
  if (caller.role !== "admin" && pickup.assignedCourierId !== caller.account?.id) {
    throw new Error("You can only update Blue Gate pickups you claimed.");
  }
  if (pickup.status === "cancelled" || pickup.status === "delivered") {
    throw new Error(`This pickup is already ${pickup.status}.`);
  }
  if (input.status === "delivered") {
    const clean = (input.handoverCode ?? "").replace(/\D/g, "");
    if (clean !== pickup.handoverCode) {
      throw new Error("Enter the customer's exact 4-digit handover PIN to complete delivery.");
    }
  }
  const cleanedPhoto = input.pickupProofPhotoUrl?.trim() ?? "";
  if (cleanedPhoto) {
    if (!isSafePaymentScreenshotUrl(cleanedPhoto)) {
      throw new Error(
        "Pickup photo proof must be a valid HTTPS image or compressed JPG/PNG/WebP photo.",
      );
    }
    pickup.pickupProofPhotoUrl = cleanedPhoto;
    pickup.pickupProofUploadedAt = new Date().toISOString();
  }
  pickup.status = input.status;
  pickup.updatedAt = new Date().toISOString();
  if (input.status === "delivered" && pickup.feePaymentMode !== "korapay") {
    pickup.feePaymentStatus = "paid";
  }
  appendAudit(
    db,
    caller.account?.fullName || "Courier",
    pickup.bookingNumber,
    `Blue Gate pickup ${input.status}`,
    input.status === "delivered"
      ? pickup.feePaymentMode === "korapay" && pickup.feePaymentStatus === "paid"
        ? "Handover PIN verified. GH¢7.00 fee was prepaid via Moolre."
        : "Handover PIN verified. Flat GH¢7.00 fee collected."
      : cleanedPhoto
        ? "Picked up package from outside rider at Blue Gate with photo proof."
        : "Picked up package from outside rider at Blue Gate.",
  );
  writeOpsDb(db);
  void sendWebPushToAccount(pickup.customerAccountId, {
    title:
      input.status === "picked_up"
        ? `Picked up from Blue Gate · ${pickup.bookingNumber}`
        : `Delivered · ${pickup.bookingNumber}`,
    body:
      input.status === "picked_up"
        ? `Your courier has your item and is heading to ${pickup.deliveryDestination}. Share PIN ${pickup.handoverCode}.`
        : "Your Blue Gate delivery has been completed. Thank you for using Chopify!",
    url: "/account",
    tag: `blue-gate-${pickup.bookingNumber}`,
  });
  return caller.role === "admin" ? pickup : redactBlueGatePickupForCourier(pickup);
}

export async function cancelBlueGatePickup(
  token: string | null | undefined,
  pickupId: string,
): Promise<BlueGatePickupRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller) throw new Error("Sign in to cancel a pickup booking.");
  const db = readOpsDb();
  const pickup = db.blueGatePickups.find((p) => p.id === pickupId);
  if (!pickup) throw new Error("Blue Gate booking not found.");
  const isOwner = caller.account?.id === pickup.customerAccountId;
  if (caller.role !== "admin" && !isOwner) {
    throw new Error("You can only cancel your own Blue Gate pickup booking.");
  }
  if (caller.role !== "admin" && pickup.status !== "open") {
    throw new Error(
      "Only open bookings can be cancelled. Contact support if a courier is on the way.",
    );
  }
  pickup.status = "cancelled";
  pickup.updatedAt = new Date().toISOString();
  appendAudit(
    db,
    caller.account?.fullName || "Admin",
    pickup.bookingNumber,
    "Blue Gate pickup cancelled",
    "Cancelled before completion.",
  );
  writeOpsDb(db);
  return pickup;
}

export async function saveVendorTechSurvey(
  token: string | null | undefined,
  input: { score: number; vendorId?: string },
): Promise<{
  techExperienceScore: number;
  dashboardMode: "simple" | "full";
  techSurveyCompletedAt: string;
  account?: AccountProfile | null;
}> {
  const caller = await getAccountFromToken(token);
  const claims = verifySessionToken(token);
  const targetVendorId =
    caller?.role === "vendor" && caller.account
      ? caller.account.id
      : claims?.role === "vendor" && claims.sub
        ? claims.sub
        : caller?.role === "admin" && input.vendorId?.trim()
          ? input.vendorId.trim()
          : null;

  if (!targetVendorId) {
    throw new Error("Sign in as a Vendor to complete the dashboard setup survey.");
  }

  const rawScore = Number(input.score);
  if (!Number.isFinite(rawScore) || rawScore < 1 || rawScore > 10) {
    throw new Error("Choose a score between 1 and 10.");
  }
  const score = Math.round(rawScore);
  const dashboardMode = resolveVendorDashboardMode(score);
  const updated = await setVendorAccountTechSurvey(targetVendorId, score, dashboardMode);
  const completedAt = updated?.vendorProfile?.techSurveyCompletedAt ?? new Date().toISOString();

  const db = readOpsDb();
  db.vendorTechSurveys[targetVendorId] = {
    score,
    dashboardMode,
    completedAt,
  };
  writeOpsDb(db);

  return {
    techExperienceScore: score,
    dashboardMode,
    techSurveyCompletedAt: completedAt,
    account: updated,
  };
}

export async function setVendorDashboardMode(
  token: string | null | undefined,
  input: { mode: "simple" | "full"; vendorId?: string },
): Promise<{ dashboardMode: "simple" | "full"; account?: AccountProfile | null }> {
  const caller = await getAccountFromToken(token);
  const claims = verifySessionToken(token);
  const targetVendorId =
    caller?.role === "vendor" && caller.account
      ? caller.account.id
      : claims?.role === "vendor" && claims.sub
        ? claims.sub
        : caller?.role === "admin" && input.vendorId?.trim()
          ? input.vendorId.trim()
          : null;

  if (!targetVendorId) {
    throw new Error("Sign in as a Vendor to change dashboard view.");
  }
  const mode: "simple" | "full" = input.mode === "simple" ? "simple" : "full";
  const updated = await setVendorAccountDashboardMode(targetVendorId, mode);
  const db = readOpsDb();
  const prev = db.vendorTechSurveys[targetVendorId];
  db.vendorTechSurveys[targetVendorId] = {
    score: prev?.score ?? (mode === "simple" ? 3 : 8),
    dashboardMode: mode,
    completedAt:
      prev?.completedAt ??
      updated?.vendorProfile?.techSurveyCompletedAt ??
      new Date().toISOString(),
  };
  writeOpsDb(db);
  return { dashboardMode: mode, account: updated };
}

// ============================================================================
// Upgrade v7: SLA Escalation, Morning Reminders, Custom Quotes,
// Blue Gate KoraPay Prepayment, Saved Offices, Promo Codes & Referrals
// ============================================================================

export async function escalateOverdueVendorOrders(nowIso = new Date().toISOString()): Promise<{
  escalatedCount: number;
  orderNumbers: string[];
}> {
  const db = readOpsDb();
  await loadLiveOrders(db);
  const nowMs = Date.parse(nowIso) || Date.now();
  const overdue = findOverdueUnacceptedOrders(db.orders, nowMs);
  if (overdue.length === 0) {
    return { escalatedCount: 0, orderNumbers: [] };
  }
  const escalatedNumbers: string[] = [];
  for (const order of overdue) {
    const previousUpdatedAt = order.updatedAt ?? order.createdAt;
    order.vendorSlaEscalatedAt = nowIso;
    order.updatedAt = nowIso;
    escalatedNumbers.push(order.orderNumber);
    await updateLiveOrder(order, previousUpdatedAt);
    appendAudit(
      db,
      "SLA Monitor",
      order.orderNumber,
      "Escalated overdue unaccepted order (>3 min)",
      `${order.vendorName} has not accepted ${order.orderNumber} after 3 minutes.`,
    );
  }
  writeOpsDb(db);

  const summary = escalatedNumbers.slice(0, 5).join(", ");
  const moreSuffix = escalatedNumbers.length > 5 ? ` (+${escalatedNumbers.length - 5} more)` : "";
  const alertText = `Chopify SLA Alert: ${escalatedNumbers.length} order(s) waiting >3 min for kitchen acceptance: ${summary}${moreSuffix}. Open Admin -> Live Orders.`;

  const adminPhone = db.settings.adminNotificationPhone?.trim();
  if (adminPhone) {
    const smsRes = await sendNotifySmsBatch({
      recipients: [adminPhone],
      message: alertText,
      senderId: db.settings.notifySenderId,
    });
    db.smsAlerts.unshift(
      buildSmsDispatchAlert({
        orderId: overdue[0]?.id ?? "sla-alert",
        orderNumber: escalatedNumbers[0] ?? "SLA",
        title: `SLA Escalation · ${escalatedNumbers.length} overdue order(s)`,
        message: alertText,
        res: smsRes,
        createdAt: nowIso,
      }),
    );
    writeOpsDb(db);
  }

  void sendWebPushToRole("admin", {
    title: `SLA Alert: ${escalatedNumbers.length} order(s) unaccepted >3m`,
    body: `${summary}${moreSuffix}. Follow up with the kitchen now.`,
    url: "/admin",
    tag: `sla-${escalatedNumbers[0] ?? "alert"}`,
  });

  const adminEmail =
    db.settings.adminNotificationEmail?.trim() || process.env["ADMIN_EMAIL"]?.trim() || "";
  if (adminEmail) {
    const logoHeader = buildEmailLogoHeaderHtml();
    void sendTransactionalEmail({
      to: adminEmail,
      subject: `[Chopify SLA] ${escalatedNumbers.length} order(s) waiting >3 min`,
      text: alertText,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;">${logoHeader}<h2 style="color:#9e2a2b;margin:0 0 12px;">Kitchen SLA Alert</h2><p style="font-size:14px;line-height:1.6;color:#222;">${alertText}</p><p style="margin-top:20px;"><a href="https://chopify.shop/admin" style="display:inline-block;background:#9e2a2b;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Open Admin Console</a></p></div>`,
    });
  }

  return { escalatedCount: escalatedNumbers.length, orderNumbers: escalatedNumbers };
}

export async function checkVendorOrderSlaAdmin(
  token: string | null | undefined,
): Promise<{ escalatedCount: number; orderNumbers: string[] }> {
  requireAdmin(token);
  return escalateOverdueVendorOrders();
}

export async function maybeSendMorningLunchReminder(opts?: {
  force?: boolean;
  now?: Date;
}): Promise<{ sent: boolean; reason?: string; dateKey: string; sentCount?: number }> {
  const db = readOpsDb();
  const now = opts?.now ?? new Date();
  const check = shouldSendMorningLunchReminder({
    now,
    enabled: Boolean(db.settings.morningReminderEnabled ?? true),
    lastSentDate: db.settings.lastMorningReminderDate,
  });
  if (!opts?.force && !check.shouldSend) {
    return {
      sent: false,
      dateKey: check.dateKey,
      ...(check.reason ? { reason: check.reason } : {}),
    };
  }
  const pushResult = await sendWebPushToRole("customer", {
    title: "Lunch orders close at 11:30 AM",
    body: "Pre-order from Parliament-area kitchens now for smooth 12:30 PM handover.",
    url: "/",
    tag: `morning-lunch-${check.dateKey}`,
  });
  db.settings.lastMorningReminderDate = check.dateKey;
  appendAudit(
    db,
    opts?.force ? "Admin" : "Scheduler",
    "MORNING-REMINDER",
    "Sent daily lunch reminder push alert",
    `Date ${check.dateKey} · ${pushResult.sentCount} device(s) notified.`,
  );
  writeOpsDb(db);
  return { sent: true, dateKey: check.dateKey, sentCount: pushResult.sentCount };
}

export async function sendMorningLunchReminderAdmin(
  token: string | null | undefined,
): Promise<{ sent: boolean; reason?: string; dateKey: string; sentCount?: number }> {
  requireAdmin(token);
  return maybeSendMorningLunchReminder({ force: true });
}

export function updateMorningReminderSettingAdmin(
  token: string | null | undefined,
  enabled: boolean,
): OpsSettings {
  requireAdmin(token);
  const db = readOpsDb();
  db.settings.morningReminderEnabled = Boolean(enabled);
  appendAudit(
    db,
    "Admin",
    "SETTINGS",
    "Updated morning lunch reminder",
    enabled ? "Enabled daily weekday push alerts." : "Paused daily weekday push alerts.",
  );
  writeOpsDb(db);
  return db.settings;
}

export async function submitVendorCustomOrderQuote(
  token: string | null | undefined,
  input: {
    orderId: string;
    quotePesewas: number;
    note?: string;
    breakdown?: CustomQuoteBreakdownItem[];
  },
): Promise<ConnectedOrder> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account || caller.role !== "vendor") {
    throw new Error("Sign in as the Vendor to send a custom order quote.");
  }

  let resolvedTotalPesewas = input.quotePesewas;
  let cleanedBreakdown: CustomQuoteBreakdownItem[] | undefined;
  if (Array.isArray(input.breakdown) && input.breakdown.length > 0) {
    const breakdownCheck = calculateCustomQuoteBreakdownTotal(input.breakdown);
    if (!breakdownCheck.ok) {
      throw new Error(breakdownCheck.message);
    }
    resolvedTotalPesewas = breakdownCheck.totalPesewas;
    cleanedBreakdown = breakdownCheck.items;
  }

  const validated = validateCustomQuoteInput(resolvedTotalPesewas, input.note);
  if (!validated.ok) {
    throw new Error(validated.message);
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (order.vendorId !== caller.account.id) {
    throw new Error("You can only quote custom orders sent to your kitchen.");
  }
  if (!order.isCustomOrder) {
    throw new Error("Counter-quotes are only available for custom off-menu orders.");
  }
  if (order.status === "cancelled" || order.status === "delivered" || order.status === "locked") {
    throw new Error(`Cannot quote an order that is already ${order.status}.`);
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  order.customQuotePesewas = validated.foodTotalPesewas;
  if (cleanedBreakdown) {
    order.customQuoteBreakdown = cleanedBreakdown;
  } else {
    delete order.customQuoteBreakdown;
  }
  if (validated.note) {
    order.customQuoteNote = validated.note;
  }
  order.customQuoteStatus = "quoted";
  order.customQuoteUpdatedAt = nowIso;
  order.updatedAt = nowIso;
  await updateLiveOrder(order, previousUpdatedAt);
  appendAudit(
    db,
    caller.account.fullName || order.vendorName,
    order.orderNumber,
    "Custom order price sent",
    `Quoted GH¢${(validated.foodTotalPesewas / 100).toFixed(2)}${
      cleanedBreakdown
        ? ` (${cleanedBreakdown.map((b) => `${b.name}: GH¢${(b.pricePesewas / 100).toFixed(2)}`).join(", ")})`
        : ""
    }${validated.note ? ` · ${validated.note}` : ""}`,
  );
  writeOpsDb(db);

  const ordersUrl = `${resolvePublicAppUrl()}/orders?order=${encodeURIComponent(order.orderNumber)}`;
  if (order.customerAccountId) {
    void sendWebPushToAccount(order.customerAccountId, {
      title: `Price quote for ${order.orderNumber}`,
      body: `${order.vendorName} priced your custom order at GH¢${(validated.foodTotalPesewas / 100).toFixed(2)}. Tap to pay and start cooking.`,
      url: `/orders?order=${encodeURIComponent(order.orderNumber)}`,
      tag: `quote-${order.orderNumber}`,
    });
  }
  if (order.customerPhone) {
    void sendNotifySmsBatch({
      recipients: [order.customerPhone],
      message: `Chopify: ${order.vendorName} priced your custom order ${order.orderNumber} at GH¢${(validated.foodTotalPesewas / 100).toFixed(2)}. View & pay to process: ${ordersUrl}`,
      senderId: db.settings.notifySenderId,
    }).catch(() => undefined);
  }
  void resolveCustomerEmailForOrder({
    accountId: order.customerAccountId,
    phone: order.customerPhone,
  })
    .then((email) => {
      if (!email) return;
      return sendCustomQuoteCustomerEmail({
        toEmail: email,
        customerName: order.customerName,
        orderNumber: order.orderNumber,
        vendorName: order.vendorName,
        quotePesewas: validated.foodTotalPesewas,
        ...(validated.note ? { note: validated.note } : {}),
        ...(cleanedBreakdown ? { breakdown: cleanedBreakdown } : {}),
      });
    })
    .catch(() => undefined);

  return order;
}

export async function respondToCustomOrderQuote(
  token: string | null | undefined,
  input: { orderId: string; action: "approve" | "decline" },
): Promise<ConnectedOrder> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account || caller.role !== "customer") {
    throw new Error("Sign in as the Customer to respond to a price quote.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (order.customerAccountId !== caller.account.id) {
    throw new Error("You can only respond to quotes on your own order.");
  }
  if (order.customQuoteStatus !== "quoted" || !order.customQuotePesewas) {
    throw new Error("There is no pending kitchen price quote to respond to.");
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  if (input.action === "approve") {
    order.foodTotalPesewas = Math.round(order.customQuotePesewas);
    order.customQuoteStatus = "approved";
    order.customQuoteUpdatedAt = nowIso;
    if (order.paymentMode === "cash") {
      order.momoConfirmed = true;
      if (order.status === "awaiting_payment") {
        order.status = "placed";
      }
    }
    order.updatedAt = nowIso;
    await updateLiveOrder(order, previousUpdatedAt);
    appendAudit(
      db,
      caller.account.fullName || order.customerName,
      order.orderNumber,
      "Custom order quote approved",
      `Customer approved GH¢${(order.foodTotalPesewas / 100).toFixed(2)}.`,
    );
    writeOpsDb(db);
    if (order.paymentMode === "cash") {
      const accounts = await listRegisteredAccountsInternal();
      const vendor = getMergedVendors(db, accounts).find((v) => v.id === order.vendorId);
      if (vendor?.phone) {
        void sendNotifySmsBatch({
          recipients: [vendor.phone],
          message: `Chopify: Custom order ${order.orderNumber} quote GH¢${(order.foodTotalPesewas / 100).toFixed(2)} APPROVED (Cash on delivery). Accept & start preparing in Vendor Portal.`,
          senderId: db.settings.notifySenderId,
        }).catch(() => undefined);
      }
    }
    void sendWebPushToAccount(
      order.vendorId,
      buildVendorOrderAlertPushPayload({
        orderNumber: order.orderNumber,
        stage: "new",
        itemsSummary: order.items.map((i) => `${i.quantity}x ${i.name}`).join(", "),
        foodTotalPesewas: order.foodTotalPesewas,
        customerName: order.customerName,
        paidLabel: order.paymentMode === "cash" ? "Quote Approved · Cash" : "Quote Approved",
      }),
    );
  } else {
    order.customQuoteStatus = "declined";
    order.customQuoteUpdatedAt = nowIso;
    order.status = "cancelled";
    order.updatedAt = nowIso;
    await updateLiveOrder(order, previousUpdatedAt);
    appendAudit(
      db,
      caller.account.fullName || order.customerName,
      order.orderNumber,
      "Custom order quote declined",
      "Customer declined the kitchen counter-quote and cancelled the order.",
    );
    writeOpsDb(db);
    void sendWebPushToAccount(order.vendorId, {
      title: `Order cancelled · ${order.orderNumber}`,
      body: "Customer declined the custom price quote.",
      url: "/vendor",
      tag: `order-${order.orderNumber}`,
    });
  }
  return order;
}

export async function beginBlueGateFeeKorapay(
  token: string | null | undefined,
  pickupId: string,
): Promise<{ checkoutUrl: string; reference: string }> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account || caller.role !== "customer") {
    throw new Error("Sign in as a Customer to prepay the Blue Gate pickup fee.");
  }
  if (!isMoolreConfigured()) {
    throw new Error("Online payment is not enabled yet. Pay GH¢7.00 on delivery instead.");
  }
  const db = readOpsDb();
  const pickup = db.blueGatePickups.find((p) => p.id === pickupId);
  if (!pickup) throw new Error("Blue Gate booking not found.");
  if (pickup.customerAccountId !== caller.account.id) {
    throw new Error("You can only pay for your own Blue Gate pickup booking.");
  }
  if (pickup.status === "cancelled" || pickup.status === "delivered") {
    throw new Error(`This booking is already ${pickup.status}.`);
  }
  if (pickup.feePaymentStatus === "paid") {
    throw new Error("The GH¢7.00 Blue Gate pickup fee is already paid.");
  }
  const customerEmail = (caller.account.email ?? "").trim().toLowerCase();
  if (!customerEmail) {
    throw new Error("Add an email address to your account before paying online.");
  }

  const checkout = await createMoolreCheckout({
    accountId: caller.account.id,
    amountPesewas: BLUE_GATE_PICKUP_FEE_PESEWAS,
    customerEmail,
    customerName: caller.account.fullName || pickup.customerName,
    purpose: "blue_gate_fee",
    orderId: pickup.id,
    returnPath: "/account",
    narration: `Chopify Blue Gate pickup fee (${pickup.bookingNumber})`,
    channels: ["mobile_money", "card"],
  });
  pickup.feePaymentMode = "korapay";
  pickup.feePaymentStatus = "awaiting_korapay";
  pickup.feePaymentReference = checkout.reference;
  pickup.updatedAt = new Date().toISOString();
  writeOpsDb(db);
  return { checkoutUrl: checkout.checkoutUrl, reference: checkout.reference };
}

export async function settleBlueGateFeeAfterKorapayPaid(input: {
  pickupId: string;
  reference: string;
}): Promise<boolean> {
  const db = readOpsDb();
  const pickup = db.blueGatePickups.find(
    (p) => p.feePaymentReference === input.reference || p.id === input.pickupId,
  );
  if (!pickup) return false;
  if (pickup.feePaymentStatus === "paid") return true;
  pickup.feePaymentMode = "korapay";
  pickup.feePaymentStatus = "paid";
  pickup.feePaymentReference = input.reference;
  pickup.updatedAt = new Date().toISOString();
  appendAudit(
    db,
    "Moolre",
    pickup.bookingNumber,
    "Blue Gate pickup fee paid online",
    `GH¢7.00 settled via Moolre (${input.reference}).`,
  );
  writeOpsDb(db);
  void sendWebPushToAccount(pickup.customerAccountId, {
    title: `GH¢7.00 Blue Gate fee paid · ${pickup.bookingNumber}`,
    body: "Your courier fee is confirmed. No fee is due on handover.",
    url: "/account",
    tag: `blue-gate-${pickup.bookingNumber}`,
  });
  return true;
}

export async function getMySavedDeliverySpots(
  token: string | null | undefined,
): Promise<SavedDeliverySpot[]> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) return [];
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const accountSpots = caller.account.customerPreferences?.savedDeliverySpots ?? [];
  const legacySpots = db.savedDeliverySpots[caller.account.id] ?? [];
  const merged = mergeSavedDeliverySpots(accountSpots, legacySpots);
  if (merged.length > accountSpots.length) {
    await setCustomerSavedDeliverySpots(
      caller.account.id,
      merged,
      caller.account.customerPreferences?.primaryDeliverySpotId ?? merged[0]?.id ?? null,
    );
  }
  return merged;
}

export async function saveMyDeliverySpot(
  token: string | null | undefined,
  input: {
    label: string;
    deliveryType: "handover_point" | "office";
    dropPoint: string;
    department?: string;
    officeFloor?: string;
    officeRoom?: string;
    notes?: string;
  },
): Promise<SavedDeliverySpot[]> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to save delivery offices.");
  }
  const label = normalizeSavedSpotField(input.label, 40);
  const dropPoint = normalizeSavedSpotField(input.dropPoint, 120);
  const department = normalizeSavedSpotField(input.department, 60);
  const officeFloor = normalizeSavedSpotField(input.officeFloor, 30);
  const officeRoom = normalizeSavedSpotField(input.officeRoom, 30);
  const notes = normalizeSavedSpotField(input.notes, 120);
  if (label.length < 2) throw new Error("Enter a short label (e.g. Main Office, Job 600).");
  if (dropPoint.length < 3) throw new Error("Enter a valid drop point or office building.");

  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const existing = mergeSavedDeliverySpots(
    caller.account.customerPreferences?.savedDeliverySpots,
    db.savedDeliverySpots[caller.account.id],
  );
  if (existing.length >= 8) {
    throw new Error("You can save up to 8 delivery offices. Remove one to add another.");
  }
  const spot: SavedDeliverySpot = {
    id: `spot-${randomUUID().slice(0, 8)}`,
    label,
    deliveryType: input.deliveryType === "office" ? "office" : "handover_point",
    dropPoint,
    ...(department ? { department } : {}),
    ...(officeFloor ? { officeFloor } : {}),
    ...(officeRoom ? { officeRoom } : {}),
    ...(notes ? { notes } : {}),
    createdAt: new Date().toISOString(),
  };
  const list = [spot, ...existing].slice(0, 8);
  await setCustomerSavedDeliverySpots(caller.account.id, list, spot.id);
  db.savedDeliverySpots[caller.account.id] = list;
  writeOpsDb(db);
  return list;
}

export async function setPrimaryMyDeliverySpot(
  token: string | null | undefined,
  spotId: string,
): Promise<SavedDeliverySpot[]> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to select your delivery office.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const existing = mergeSavedDeliverySpots(
    caller.account.customerPreferences?.savedDeliverySpots,
    db.savedDeliverySpots[caller.account.id],
  );
  const target = existing.find((s) => s.id === spotId);
  if (!target) {
    throw new Error("Saved delivery office not found.");
  }
  const reordered = [target, ...existing.filter((s) => s.id !== spotId)];
  await setCustomerSavedDeliverySpots(caller.account.id, reordered, target.id);
  db.savedDeliverySpots[caller.account.id] = reordered;
  writeOpsDb(db);
  return reordered;
}

export async function deleteMyDeliverySpot(
  token: string | null | undefined,
  spotId: string,
): Promise<SavedDeliverySpot[]> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to manage saved delivery offices.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const existing = mergeSavedDeliverySpots(
    caller.account.customerPreferences?.savedDeliverySpots,
    db.savedDeliverySpots[caller.account.id],
  );
  const next = existing.filter((s) => s.id !== spotId);
  const currentPrimaryId = caller.account.customerPreferences?.primaryDeliverySpotId;
  const nextPrimaryId =
    currentPrimaryId && next.some((s) => s.id === currentPrimaryId)
      ? currentPrimaryId
      : (next[0]?.id ?? null);
  await setCustomerSavedDeliverySpots(caller.account.id, next, nextPrimaryId);
  db.savedDeliverySpots[caller.account.id] = next;
  writeOpsDb(db);
  return next;
}

export function listPromoCodesAdmin(token: string | null | undefined): PromoCodeRecord[] {
  requireAdmin(token);
  return readOpsDb().promoCodes;
}

export function createPromoCodeAdmin(
  token: string | null | undefined,
  input: {
    code: string;
    discountType: PromoDiscountType;
    value: number;
    minOrderPesewas?: number;
    maxDiscountPesewas?: number;
    maxUses?: number;
    expiresAt?: string;
    description?: string;
  },
): PromoCodeRecord[] {
  requireAdmin(token);
  const code = normalizePromoCode(input.code);
  if (code.length < 3) {
    throw new Error("Promo code must be at least 3 characters.");
  }
  const discountType: PromoDiscountType = input.discountType === "percent" ? "percent" : "flat";
  const value = Math.round(Number(input.value));
  if (discountType === "percent" && (value < 1 || value > 50)) {
    throw new Error("Percent discount must be between 1% and 50%.");
  }
  if (discountType === "flat" && (value < 100 || value > 20_000)) {
    throw new Error("Flat discount must be between GH¢1.00 and GH¢200.00.");
  }

  const db = readOpsDb();
  if (db.promoCodes.some((p) => p.code === code)) {
    throw new Error(`Promo code ${code} already exists.`);
  }
  const promo: PromoCodeRecord = {
    id: `promo-${randomUUID().slice(0, 8)}`,
    code,
    discountType,
    value,
    minOrderPesewas: Math.max(0, Math.round(Number(input.minOrderPesewas ?? 0))),
    maxDiscountPesewas: Math.max(0, Math.round(Number(input.maxDiscountPesewas ?? 0))),
    maxUses: Math.max(0, Math.round(Number(input.maxUses ?? 0))),
    usesCount: 0,
    active: true,
    ...(input.expiresAt?.trim() ? { expiresAt: input.expiresAt.trim() } : {}),
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 120) } : {}),
    createdAt: new Date().toISOString(),
  };
  db.promoCodes.unshift(promo);
  appendAudit(db, "Admin", promo.code, "Created promo code", `${discountType} ${value}`);
  writeOpsDb(db);
  return db.promoCodes;
}

export function togglePromoCodeAdmin(
  token: string | null | undefined,
  input: { id: string; active: boolean },
): PromoCodeRecord[] {
  requireAdmin(token);
  const db = readOpsDb();
  const target = db.promoCodes.find((p) => p.id === input.id);
  if (!target) throw new Error("Promo code not found.");
  target.active = Boolean(input.active);
  appendAudit(
    db,
    "Admin",
    target.code,
    target.active ? "Activated promo code" : "Paused promo code",
    "Updated via Admin Console.",
  );
  writeOpsDb(db);
  return db.promoCodes;
}

export async function validateSignupReferralCode(
  rawCode: string,
): Promise<{ referrerId: string; code: string }> {
  const cleanCode = normalizePromoCode(rawCode);
  if (!cleanCode || !isReferralCodeFormat(cleanCode)) {
    throw new Error(
      "Enter a valid colleague referral code (format: CHOP-XXXX-1234) or leave it blank.",
    );
  }
  const accounts = await listRegisteredAccountsInternal();
  const referrer = accounts.find(
    (acc) => acc.role === "customer" && generateReferralCode(acc.id, acc.fullName) === cleanCode,
  );
  if (!referrer) {
    throw new Error("That referral code was not found. Double-check the code or leave it blank.");
  }
  return { referrerId: referrer.id, code: cleanCode };
}

export function bindSignupReferral(
  customerAccountId: string,
  referrerId: string,
  code: string,
): void {
  if (!customerAccountId || !referrerId || customerAccountId === referrerId) return;
  const db = readOpsDb();
  if (db.redeemedReferrals[customerAccountId] || db.pendingSignUpReferrals[customerAccountId]) {
    return;
  }
  db.pendingSignUpReferrals[customerAccountId] = {
    referrerId,
    code: normalizePromoCode(code),
    boundAt: new Date().toISOString(),
  };
  writeOpsDb(db);
}

export async function getMyReferralSummary(token: string | null | undefined): Promise<{
  referralCode: string;
  creditBalancePesewas: number;
  referredCount: number;
  rewardPerReferralPesewas: number;
  pendingWelcomeDiscountPesewas: number;
  pendingReferralCode: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    return {
      referralCode: "",
      creditBalancePesewas: 0,
      referredCount: 0,
      rewardPerReferralPesewas: REFERRAL_REWARD_PESEWAS,
      pendingWelcomeDiscountPesewas: 0,
      pendingReferralCode: "",
    };
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const referredCount = Object.values(db.redeemedReferrals).filter(
    (referrerId) => referrerId === caller.account!.id,
  ).length;
  const alreadyReferred = Boolean(db.redeemedReferrals[caller.account.id]);
  const priorOrders = db.orders.filter(
    (o) => o.customerAccountId === caller.account!.id && o.status !== "cancelled",
  ).length;
  const pendingRef = db.pendingSignUpReferrals[caller.account.id];
  const hasWelcomeDiscount = Boolean(pendingRef && !alreadyReferred && priorOrders === 0);
  return {
    referralCode: generateReferralCode(caller.account.id, caller.account.fullName),
    creditBalancePesewas: Math.max(0, db.referralCreditsPesewas[caller.account.id] ?? 0),
    referredCount,
    rewardPerReferralPesewas: REFERRAL_REWARD_PESEWAS,
    pendingWelcomeDiscountPesewas: hasWelcomeDiscount ? REFERRAL_REWARD_PESEWAS : 0,
    pendingReferralCode: hasWelcomeDiscount && pendingRef ? pendingRef.code : "",
  };
}

export async function previewPromoOrReferral(
  token: string | null | undefined,
  input: { code: string; foodTotalPesewas: number },
): Promise<{
  ok: boolean;
  discountPesewas: number;
  code: string;
  label: string;
  message?: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    return {
      ok: false,
      discountPesewas: 0,
      code: "",
      label: "",
      message: "Sign in to apply a promo code.",
    };
  }
  const cleanCode = normalizePromoCode(input.code);
  if (!cleanCode) {
    return {
      ok: false,
      discountPesewas: 0,
      code: "",
      label: "",
      message: "Enter a promo code.",
    };
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const promo = db.promoCodes.find((p) => p.code === cleanCode);
  if (!promo) {
    if (isReferralCodeFormat(cleanCode)) {
      return {
        ok: false,
        discountPesewas: 0,
        code: cleanCode,
        label: "",
        message:
          "Colleague referral codes are entered during sign-up, not at checkout. Eligible new accounts get GH¢5.00 off automatically on order #1.",
      };
    }
    return {
      ok: false,
      discountPesewas: 0,
      code: cleanCode,
      label: "",
      message: "Promo code not found.",
    };
  }
  if (
    hasCustomerUsedPromo({
      promo,
      customerAccountId: caller.account.id,
      customerPhone: caller.account.phone,
      orders: db.orders,
    })
  ) {
    return {
      ok: false,
      discountPesewas: 0,
      code: cleanCode,
      label: "",
      message: "You have already used this promo code.",
    };
  }
  const res = validateAndCalculatePromoDiscount({
    promo,
    foodTotalPesewas: input.foodTotalPesewas,
  });
  if (!res.ok) {
    return { ok: false, discountPesewas: 0, code: cleanCode, label: "", message: res.message };
  }
  return {
    ok: true,
    discountPesewas: Math.min(
      res.discountPesewas,
      Math.max(0, Math.round(input.foodTotalPesewas) - 100),
    ),
    code: promo.code,
    label: res.label,
  };
}

export async function broadcastVendorMarketingCampaign(
  token: string | null | undefined,
  input: { vendorId: string; headline?: string; description?: string },
): Promise<{ campaign: MarketingCampaignRecord; smsAlert: SmsDispatchAlert }> {
  requireAdmin(token);
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  const vendor = getMergedVendors(db, accounts).find((v) => v.id === input.vendorId);
  if (!vendor) {
    throw new Error("Selected kitchen was not found.");
  }

  const copy = buildVendorSpotlightCopy({
    vendorId: vendor.id,
    vendorName: vendor.name,
    cuisine: vendor.cuisine,
    ...(input.headline ? { headline: input.headline } : {}),
    ...(input.description ? { description: input.description } : {}),
    siteUrl: resolvePublicAppUrl(),
  });

  const customers = getRegisteredCustomers(db, accounts);
  const customerPhones = customers.map((c) => c.phone).filter(Boolean);
  const customerEmails = customers.map((c) => c.email).filter(Boolean);

  const [smsRes, emailRes] = await Promise.all([
    sendNotifySmsBatch({
      recipients: customerPhones,
      message: copy.smsMessage,
      senderId: db.settings.notifySenderId,
    }),
    sendVendorSpotlightEmailCampaign({
      emails: customerEmails,
      vendorId: vendor.id,
      vendorName: vendor.name,
      cuisine: vendor.cuisine,
      headline: copy.headline,
      description: copy.description,
      subject: copy.emailSubject,
      menuUrl: copy.menuUrl,
    }),
  ]);

  const nowIso = new Date().toISOString();
  const campaign: MarketingCampaignRecord = {
    id: `mkt-${randomUUID().slice(0, 8)}`,
    vendorId: vendor.id,
    vendorName: vendor.name,
    headline: copy.headline,
    description: copy.description,
    smsRecipientCount: smsRes.recipientCount,
    smsChannel: smsRes.channel,
    emailRecipientCount: emailRes.totalRecipients,
    emailSentCount: emailRes.sentCount,
    emailChannel: emailRes.channel,
    sentBy: "Admin",
    createdAt: nowIso,
  };

  const smsAlert = buildSmsDispatchAlert({
    orderId: campaign.id,
    orderNumber: `MKT-${vendor.id.slice(0, 8).toUpperCase()}`,
    title: `Marketing Spotlight · ${vendor.name}`,
    message: copy.smsMessage,
    res: smsRes,
    createdAt: nowIso,
  });

  db.marketingCampaigns.unshift(campaign);
  if (db.marketingCampaigns.length > 100) {
    db.marketingCampaigns = db.marketingCampaigns.slice(0, 100);
  }
  db.smsAlerts.unshift(smsAlert);
  if (db.smsAlerts.length > 150) {
    db.smsAlerts = db.smsAlerts.slice(0, 150);
  }

  appendAudit(
    db,
    "Admin",
    vendor.name,
    "Sent vendor marketing spotlight",
    `Email (${emailRes.sentCount}/${emailRes.totalRecipients}) & SMS (${smsRes.recipientCount} ${smsRes.channel}) sent to customers.`,
  );
  writeOpsDb(db);

  return { campaign, smsAlert };
}

export async function initiateDirectMomoStkCharge(
  token: string | null | undefined,
  input: {
    purpose: "customer_order" | "courier_tip" | "blue_gate_fee";
    targetId: string;
    customerName: string;
    momoPhone: string;
    momoNetwork: MomoNetwork;
    customerEmail?: string;
    tipAmountPesewas?: number;
    otpCode?: string;
    existingReference?: string;
    sessionId?: string;
  },
): Promise<{
  reference: string;
  providerReference: string;
  status: string;
  requiresOtp?: boolean;
  sessionId?: string;
  message: string;
  amountPesewas: number;
  settled: boolean;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account || caller.role !== "customer") {
    throw new Error("Sign in as a Customer to send a Mobile Money PIN prompt.");
  }
  if (!isMoolreConfigured()) {
    throw new Error("Online Mobile Money payment is not configured on the server yet.");
  }

  const moolreChannel = mapNetworkToMoolreChannel(input.momoNetwork);
  if (!moolreChannel) {
    throw new Error("Choose MTN MoMo, Telecel Cash, or AirtelTigo Money.");
  }
  const mobileNumberLocal = normalizeGhanaMomoForMoolre(input.momoPhone);
  if (!mobileNumberLocal) {
    throw new Error("Enter a valid 10-digit Ghana MoMo number (e.g. 024 000 0000).");
  }
  const payerName = input.customerName.trim() || caller.account.fullName || "Chopify Customer";
  const rawEmail = (input.customerEmail?.trim() || caller.account.email || "").toLowerCase();
  const resolvedEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
    ? rawEmail
    : "receipts@chopify.shop";

  const db = readOpsDb();
  let amountPesewas = 0;
  let vendorId: string | undefined;
  let returnPath = "/orders";
  let narration = "Chopify Mobile Money";
  let tipOrder: ConnectedOrder | undefined;
  let targetOrder: ConnectedOrder | undefined;
  let targetPickup: BlueGatePickupRecord | undefined;

  if (input.purpose === "customer_order") {
    await loadLiveOrders(db);
    targetOrder = db.orders.find((o) => o.id === input.targetId);
    if (!targetOrder) throw new Error("Order not found.");
    const isOwner =
      targetOrder.customerAccountId === caller.account.id ||
      (!targetOrder.customerAccountId && targetOrder.customerPhone === caller.account.phone);
    if (!isOwner) throw new Error("You can only pay for your own order.");
    const charge = resolveKorapayOrderCharge(targetOrder);
    if (!charge.payable) throw new Error(charge.reason);
    amountPesewas = charge.chargePesewas;
    vendorId = targetOrder.vendorId;
    returnPath = `/orders?order=${encodeURIComponent(targetOrder.orderNumber)}`;
    narration = `Chopify food order ${targetOrder.orderNumber} (${targetOrder.vendorName})`;
  } else if (input.purpose === "courier_tip") {
    await loadLiveOrders(db);
    tipOrder = db.orders.find((o) => o.id === input.targetId);
    if (!tipOrder) throw new Error("Order not found.");
    const isOwner =
      tipOrder.customerAccountId === caller.account.id ||
      (!tipOrder.customerAccountId && tipOrder.customerPhone === caller.account.phone);
    if (!isOwner) throw new Error("You can only tip the courier for your own order.");
    if (tipOrder.status !== "delivered") {
      throw new Error("Tips open once your order is delivered.");
    }
    if (!tipOrder.assignedCourierId) {
      throw new Error("No courier was assigned to this order.");
    }
    const validTip = validateCourierTipPesewas(input.tipAmountPesewas ?? 0);
    if (!validTip.ok) throw new Error(validTip.reason);
    amountPesewas = validTip.amountPesewas;
    returnPath = `/orders?order=${encodeURIComponent(tipOrder.orderNumber)}`;
    narration = `Courier tip for ${tipOrder.orderNumber}`;
  } else {
    targetPickup = db.blueGatePickups.find((p) => p.id === input.targetId);
    if (!targetPickup) throw new Error("Blue Gate pickup booking not found.");
    if (targetPickup.customerAccountId !== caller.account.id) {
      throw new Error("You can only pay for your own Blue Gate pickup.");
    }
    if (targetPickup.feePaymentStatus === "paid") {
      throw new Error("The GH¢7.00 Blue Gate pickup fee is already paid.");
    }
    amountPesewas = BLUE_GATE_PICKUP_FEE_PESEWAS;
    returnPath = "/account";
    narration = `Chopify Blue Gate pickup fee (${targetPickup.bookingNumber})`;
  }

  const stk = await chargeMoolreMobileMoneyStk({
    accountId: caller.account.id,
    amountPesewas,
    customerEmail: resolvedEmail,
    customerName: payerName,
    mobileNumberLocal,
    channel: moolreChannel,
    purpose: input.purpose,
    orderId: input.targetId,
    ...(vendorId ? { vendorId } : {}),
    returnPath,
    narration,
    ...(input.otpCode ? { otpCode: input.otpCode } : {}),
    ...(input.existingReference ? { existingReference: input.existingReference } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
  });

  const nowIso = new Date().toISOString();
  if (targetOrder) {
    const previousUpdatedAt = targetOrder.updatedAt ?? targetOrder.createdAt;
    if (
      targetOrder.isCustomOrder &&
      targetOrder.customQuoteStatus === "quoted" &&
      typeof targetOrder.customQuotePesewas === "number" &&
      targetOrder.customQuotePesewas > 0
    ) {
      targetOrder.foodTotalPesewas = Math.round(targetOrder.customQuotePesewas);
      targetOrder.customQuoteStatus = "approved";
      targetOrder.customQuoteUpdatedAt = nowIso;
    }
    if (targetOrder.paymentProvider !== "manual_momo") {
      targetOrder.paymentProvider = "korapay";
    }
    appendOrderKorapayReference(targetOrder, stk.reference);
    targetOrder.updatedAt = nowIso;
    await updateLiveOrder(targetOrder, previousUpdatedAt);
  } else if (tipOrder) {
    const existingTip = db.courierTips.find((t) => t.korapayReference === stk.reference);
    if (!existingTip) {
      const accounts = await listRegisteredAccountsInternal();
      const courierAccount = accounts.find((a) => a.id === tipOrder!.assignedCourierId);
      const courierPhone = normalizeGhanaPhone(
        courierAccount?.courierProfile?.momoNumber ||
          courierAccount?.phone ||
          tipOrder.assignedCourierPhone ||
          "",
      );
      const courierNetwork: MomoNetwork =
        normalizeMomoNetwork(courierAccount?.courierProfile?.momoNetwork) || "mtn";
      db.courierTips.unshift({
        id: `tip-${randomUUID()}`,
        orderId: tipOrder.id,
        orderNumber: tipOrder.orderNumber,
        customerAccountId: caller.account.id,
        courierAccountId: tipOrder.assignedCourierId!,
        courierName: tipOrder.assignedCourierName || courierAccount?.fullName || "Courier",
        courierPhone,
        courierNetwork,
        amountPesewas,
        korapayReference: stk.reference,
        payoutReference: `CHOPTIP${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`,
        providerReference: stk.providerReference,
        status: "pending_payment",
        failureReason: "",
        paidAt: null,
        disbursedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    tipOrder.courierTipPesewas = amountPesewas;
    tipOrder.courierTipStatus = "pending_payment";
    tipOrder.updatedAt = nowIso;
  } else if (targetPickup) {
    targetPickup.feePaymentMode = "korapay";
    targetPickup.feePaymentStatus = "awaiting_korapay";
    targetPickup.feePaymentReference = stk.reference;
    targetPickup.updatedAt = nowIso;
  }

  writeOpsDb(db);

  let settled = false;
  if (stk.status === "success") {
    const verified = await checkKorapayOrderPaymentStatus(token, { reference: stk.reference });
    settled = verified.settled;
  }

  return {
    reference: stk.reference,
    providerReference: stk.providerReference,
    status: settled ? "success" : stk.status,
    requiresOtp: stk.requiresOtp,
    ...(stk.sessionId ? { sessionId: stk.sessionId } : {}),
    message: settled
      ? "Payment confirmed!"
      : stk.message || "MoMo PIN prompt sent to your phone. Approve it and tap Check payment.",
    amountPesewas,
    settled,
  };
}

export async function checkKorapayOrderPaymentStatus(
  token: string | null | undefined,
  input: { reference?: string; orderId?: string },
): Promise<{
  reference: string;
  status: string;
  settled: boolean;
  message: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to check your payment status.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);

  let reference = (input.reference ?? "").trim();
  let targetOrder = input.orderId ? db.orders.find((o) => o.id === input.orderId) : undefined;
  if (!targetOrder && reference) {
    targetOrder = db.orders.find(
      (o) =>
        o.korapayReference === reference ||
        (Array.isArray(o.korapayReferences) && o.korapayReferences.includes(reference)),
    );
  }
  if (input.orderId && !targetOrder) {
    throw new Error("Order not found.");
  }
  if (targetOrder) {
    const isAuthorized =
      caller.role === "admin" ||
      targetOrder.customerAccountId === caller.account.id ||
      targetOrder.vendorId === caller.account.id ||
      (!targetOrder.customerAccountId && targetOrder.customerPhone === caller.account.phone);
    if (!isAuthorized) {
      throw new Error("You can only check payment for your own order.");
    }
    if (!reference) {
      reference = targetOrder.korapayReference ?? targetOrder.korapayReferences?.[0] ?? "";
    }
  }
  const candidateReferences = targetOrder
    ? getOrderCandidateKorapayReferences(targetOrder, reference)
    : reference
      ? [reference]
      : [];
  if (candidateReferences.length === 0) {
    throw new Error("No transaction reference found yet. Send a MoMo prompt first.");
  }
  const primaryReference = candidateReferences[0]!;

  // If the order is already confirmed, self-heal any missing instant vendor payout and return immediately.
  if (targetOrder?.momoConfirmed) {
    let payoutStatus = targetOrder.vendorPayoutStatus;
    let payoutDest = targetOrder.vendorPayoutDestination;
    if (isMoolreAutoPayoutsEnabled() && payoutStatus !== "paid" && payoutStatus !== "processing") {
      const healed = await notifyVendorAfterKorapayOrderPaid(
        targetOrder.id,
        primaryReference,
      ).catch(() => undefined);
      if (healed?.vendorPayoutStatus) payoutStatus = healed.vendorPayoutStatus;
      if (healed?.vendorPayoutDestination) payoutDest = healed.vendorPayoutDestination;
    }
    return {
      reference: primaryReference,
      status: "success",
      settled: true,
      message:
        payoutStatus === "paid" || payoutStatus === "processing"
          ? `Payment confirmed and credited to the kitchen${payoutDest ? ` (${payoutDest})` : ""}!`
          : "Payment verified and confirmed!",
    };
  }

  let sawFailed = false;
  let sawPending = false;
  let lastCheckedRef = primaryReference;
  let lastStatus = "pending";

  for (const candidateRef of candidateReferences) {
    lastCheckedRef = candidateRef;
    let verified: Awaited<ReturnType<typeof verifyMoolreTransaction>>;
    try {
      verified = await verifyMoolreTransaction(candidateRef);
    } catch (verifyErr) {
      if (candidateReferences.length > 1) {
        continue;
      }
      throw verifyErr;
    }
    lastStatus = verified.status;
    if (verified.status === "failed") {
      sawFailed = true;
      continue;
    }
    if (verified.status !== "success") {
      if (verified.status === "pending") sawPending = true;
      continue;
    }

    if (verified.currency === "GHS" && verified.amountPesewas > 0) {
      const expectedPayablePesewas = targetOrder
        ? (() => {
            const charge = resolveKorapayOrderCharge(targetOrder);
            return charge.payable ? charge.chargePesewas : customerFoodPayablePesewas(targetOrder);
          })()
        : 0;
      const rpcAmountPesewas =
        expectedPayablePesewas > 0 &&
        matchesMoolreAmountWithFeeTolerance(verified.amountPesewas, expectedPayablePesewas)
          ? expectedPayablePesewas
          : verified.amountPesewas;

      let rec: Record<string, unknown> | null = null;
      try {
        const result = await applyMoolrePaymentEvent({
          kind: "payment",
          status: "success",
          reference: candidateRef,
          providerReference: verified.providerReference,
          amountPesewas: rpcAmountPesewas,
          feePesewas: 0,
          currency: verified.currency,
          eventName: "payment.succeeded",
          message: "Verified via Moolre status check",
        });
        rec =
          result && typeof result === "object" && !Array.isArray(result)
            ? (result as Record<string, unknown>)
            : null;
      } catch (rpcError) {
        console.error("[Moolre] Status check RPC fallback triggered:", rpcError);
      }

      if (rec && rec["ok"] === true && rec["status"] === "succeeded") {
        const purpose = typeof rec["purpose"] === "string" ? rec["purpose"] : "";
        const targetId =
          typeof rec["orderId"] === "string" && rec["orderId"]
            ? rec["orderId"]
            : (targetOrder?.id ?? "");
        if (purpose === "customer_order" && targetId) {
          const notified = await notifyVendorAfterKorapayOrderPaid(targetId, candidateRef).catch(
            () => undefined,
          );
          return {
            reference: candidateRef,
            status: "success",
            settled: true,
            message:
              notified?.vendorPayoutStatus === "paid" ||
              notified?.vendorPayoutStatus === "processing"
                ? `Payment verified and credited to the kitchen${notified.vendorPayoutDestination ? ` (${notified.vendorPayoutDestination})` : ""}!`
                : "Payment verified and confirmed!",
          };
        }
        if (rec["duplicate"] !== true) {
          if (purpose === "courier_tip") {
            await settleCourierTipAfterKorapayPaid({
              orderId: targetId,
              reference: candidateRef,
            }).catch(() => undefined);
          } else if (purpose === "blue_gate_fee") {
            await settleBlueGateFeeAfterKorapayPaid({
              pickupId: targetId,
              reference: candidateRef,
            }).catch(() => undefined);
          }
        }
        return {
          reference: candidateRef,
          status: "success",
          settled: true,
          message: "Payment verified and confirmed!",
        };
      }

      // Fallback when Moolre's server-side status API explicitly confirmed txstatus=1 (success)
      // but the legacy payment-intent RPC did not settle (e.g., fee delta, discounted food total, or missing intent row).
      const fallback = await reconcileVerifiedMoolreOrderFallback({
        reference: candidateRef,
        amountPesewas: verified.amountPesewas,
        currency: verified.currency,
        ...(targetOrder?.id ? { orderIdHint: targetOrder.id } : {}),
      });
      if (fallback.settled) {
        return {
          reference: candidateRef,
          status: "success",
          settled: true,
          message:
            fallback.vendorPayoutStatus === "paid" || fallback.vendorPayoutStatus === "processing"
              ? `Payment verified and credited to the kitchen${fallback.vendorPayoutDestination ? ` (${fallback.vendorPayoutDestination})` : ""}!`
              : "Payment verified and confirmed!",
        };
      }
    }
  }

  if (sawFailed && !sawPending) {
    return {
      reference: lastCheckedRef,
      status: "failed",
      settled: false,
      message: "The MoMo payment did not complete or was declined. You can try again.",
    };
  }

  return {
    reference: primaryReference,
    status: sawPending ? "pending" : lastStatus || "pending",
    settled: false,
    message:
      "Payment is still waiting for your MoMo PIN approval. Approve the prompt on your phone and tap Check again.",
  };
}

// ---------------------------------------------------------------------------
// Courier Instant Moolre Withdrawal, Settlement, Checklist, Incidents & Notes
// ---------------------------------------------------------------------------

export async function withdrawCourierMoolreEarnings(
  token: string | null | undefined,
  input?: { momoNetwork?: MomoNetwork },
): Promise<CourierPayoutRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to withdraw your earnings.");
  }

  const db = readOpsDb();
  await loadLiveOrders(db);

  const nowIso = new Date().toISOString();
  const unlockHourGhana = db.settings.eodWithdrawalUnlockHourGhana ?? DEFAULT_EOD_UNLOCK_HOUR_GHANA;
  if (!isDailyWithdrawalWindowOpenGhana(nowIso, unlockHourGhana)) {
    const h12 = unlockHourGhana > 12 ? unlockHourGhana - 12 : unlockHourGhana;
    const ampm = unlockHourGhana >= 12 ? "PM" : "AM";
    throw new Error(`Withdrawals open daily from ${h12}:00 ${ampm} to 12:00 AM Ghana time.`);
  }
  const courierCommissionBps = clampCourierCommissionBps(
    db.settings.courierCommissionBps ?? DEFAULT_COURIER_COMMISSION_BPS,
  );
  const summary = computeCourierWithdrawableSummary({
    orders: db.orders,
    tips: db.courierTips,
    courierId: caller.account.id,
    payouts: db.courierPayouts,
    courierCommissionBps,
    enforceEodCutoff: true,
    nowIso,
    unlockHourGhana,
  });

  if (summary.grossWithdrawablePesewas < MIN_COURIER_PAYOUT_PESEWAS || !summary.canWithdraw) {
    if (summary.earnedTodayLockedUntilEodPesewas > 0 && summary.grossWithdrawablePesewas === 0) {
      throw new Error(
        `Withdrawals open daily at ${unlockHourGhana > 12 ? unlockHourGhana - 12 : unlockHourGhana}:00 ${unlockHourGhana >= 12 ? "PM" : "AM"} Ghana time.`,
      );
    }
    if (summary.escrowInProgressPesewas > 0 && summary.grossWithdrawablePesewas === 0) {
      throw new Error(
        `GH¢${(summary.escrowInProgressPesewas / 100).toFixed(2)} is in escrow until delivery is completed.`,
      );
    }
    throw new Error(`Minimum withdrawal is GH¢${(MIN_COURIER_PAYOUT_PESEWAS / 100).toFixed(2)}.`);
  }

  const rawMomo = (caller.account.courierProfile?.momoNumber || caller.account.phone || "").trim();
  const receiverLocalMomo = normalizeGhanaMomoForMoolre(rawMomo);
  const normalizedMomo = normalizeGhanaPhone(rawMomo);
  if (!receiverLocalMomo || !normalizedMomo || normalizedMomo.length < 13) {
    throw new Error("Save a valid Ghana MoMo number in My Profile before withdrawing.");
  }
  const network: MomoNetwork =
    normalizeMomoNetwork(input?.momoNetwork) ||
    normalizeMomoNetwork(caller.account.courierProfile?.momoNetwork) ||
    "mtn";

  const payoutId = `cpay-${randomUUID()}`;
  const reference = `CHOPCOURIER${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;

  const payout: CourierPayoutRecord = {
    id: payoutId,
    courierAccountId: caller.account.id,
    courierName: caller.account.fullName || "Courier",
    reference,
    providerReference: "",
    orderIds: summary.eligibleOrderIds,
    orderNumbers: summary.eligibleOrderNumbers,
    tipIds: summary.eligibleTipIds,
    deliveryFeesPesewas: summary.eligibleDeliveryFeesPesewas,
    tipsPesewas: summary.eligibleTipsPesewas,
    grossPesewas: summary.grossWithdrawablePesewas,
    serviceChargeDeductedPesewas: 0,
    transferFeeBps: 0,
    transferFeePesewas: 0,
    netPayoutPesewas: summary.netWithdrawablePesewas,
    destinationMomoNumber: normalizedMomo,
    destinationNetwork: network,
    status: "processing",
    failureReason: "",
    createdAt: nowIso,
    processedAt: null,
    updatedAt: nowIso,
  };

  // Durably lock included orders in Supabase FIRST to prevent duplicate withdrawals across instances.
  const orderIdSet = new Set(summary.eligibleOrderIds);
  const tipIdSet = new Set(summary.eligibleTipIds);
  const isFootLegForCaller = (o: ConnectedOrder) =>
    o.footCourierId === caller.account!.id && o.assignedCourierId !== caller.account!.id;
  const lockedOrderIds = new Set<string>();
  const lockedOrderUpdatedAt = new Map<string, string>();
  const persistOrderLock = async (
    order: ConnectedOrder,
    nextStatus: "processing" | "paid" | "failed",
    prevUpdatedAt: string,
    setRef?: string,
  ): Promise<boolean> => {
    const stamp = new Date().toISOString();
    const prevFoot = order.footCourierPayoutStatus;
    const prevDelivery = order.deliveryFeePayoutStatus;
    const prevRef = order.deliveryFeePayoutRef;
    const prevOrderUpdated = order.updatedAt;
    if (isFootLegForCaller(order)) {
      order.footCourierPayoutStatus = nextStatus;
    } else {
      order.deliveryFeePayoutStatus = nextStatus;
      if (setRef !== undefined) order.deliveryFeePayoutRef = setRef;
    }
    order.updatedAt = stamp;
    try {
      await updateLiveOrder(order, prevUpdatedAt);
      lockedOrderUpdatedAt.set(order.id, stamp);
      return true;
    } catch {
      if (prevFoot !== undefined) order.footCourierPayoutStatus = prevFoot;
      else delete order.footCourierPayoutStatus;
      if (prevDelivery !== undefined) order.deliveryFeePayoutStatus = prevDelivery;
      else delete order.deliveryFeePayoutStatus;
      if (prevRef !== undefined) order.deliveryFeePayoutRef = prevRef;
      else delete order.deliveryFeePayoutRef;
      if (prevOrderUpdated !== undefined) order.updatedAt = prevOrderUpdated;
      else delete order.updatedAt;
      return false;
    }
  };

  for (const order of db.orders) {
    if (!orderIdSet.has(order.id)) continue;
    const prevUpdated = order.updatedAt ?? order.createdAt;
    const ok = await persistOrderLock(
      order,
      "processing",
      prevUpdated,
      isFootLegForCaller(order) ? undefined : reference,
    );
    if (ok) {
      lockedOrderIds.add(order.id);
    }
  }
  if (orderIdSet.size > 0 && lockedOrderIds.size === 0) {
    throw new Error(
      "These deliveries are already being processed for withdrawal. Refresh and try again.",
    );
  }

  for (const tip of db.courierTips) {
    if (!tipIdSet.has(tip.id)) continue;
    tip.payoutReference = reference;
    tip.updatedAt = nowIso;
  }

  // Recalculate payout strictly from durably locked orders + eligible tips.
  const lockedDeliveryFeesPesewas = db.orders
    .filter((o) => lockedOrderIds.has(o.id))
    .reduce((sum, o) => {
      if (isFootLegForCaller(o)) {
        return sum + Math.max(0, Math.round(o.footCourierGrossPesewas ?? 0));
      }
      const outside =
        typeof o.outsideRiderGrossPesewas === "number" &&
        Number.isFinite(o.outsideRiderGrossPesewas)
          ? Math.max(0, Math.round(o.outsideRiderGrossPesewas))
          : Math.max(0, Math.round(o.deliveryFeePesewas));
      return sum + outside;
    }, 0);
  const lockedGrossPesewas = lockedDeliveryFeesPesewas + summary.eligibleTipsPesewas;
  payout.orderIds = Array.from(lockedOrderIds);
  payout.orderNumbers = db.orders.filter((o) => lockedOrderIds.has(o.id)).map((o) => o.orderNumber);
  payout.deliveryFeesPesewas = lockedDeliveryFeesPesewas;
  payout.grossPesewas = lockedGrossPesewas;
  payout.netPayoutPesewas = lockedGrossPesewas;

  db.courierPayouts.unshift(payout);
  writeOpsDb(db);

  if (isMoolreAutoPayoutsEnabled()) {
    const res = await disburseMoolreMobileMoney({
      reference,
      amountPesewas: payout.netPayoutPesewas,
      mobileNumber: receiverLocalMomo,
      network,
      customerName: payout.courierName,
      customerEmail: caller.account.email || "payouts@chopify.shop",
      narration: `Chopify courier EOD earnings (${payout.orderNumbers.length} drops)`,
    });
    if (res.ok) {
      payout.providerReference = res.providerReference;
      if (res.status === "success" || res.status === "paid") {
        payout.status = "paid";
        payout.processedAt = new Date().toISOString();
        for (const order of db.orders) {
          if (!lockedOrderIds.has(order.id)) continue;
          const prevUpdated =
            lockedOrderUpdatedAt.get(order.id) ?? order.updatedAt ?? order.createdAt;
          await persistOrderLock(order, "paid", prevUpdated);
        }
        for (const tip of db.courierTips) {
          if (tipIdSet.has(tip.id)) {
            tip.status = "disbursed";
            tip.disbursedAt = payout.processedAt;
          }
        }
      }
    } else {
      payout.status = "failed";
      payout.failureReason = res.message.slice(0, 240);
      for (const order of db.orders) {
        if (!lockedOrderIds.has(order.id)) continue;
        const prevUpdated =
          lockedOrderUpdatedAt.get(order.id) ?? order.updatedAt ?? order.createdAt;
        await persistOrderLock(order, "failed", prevUpdated);
      }
      for (const tip of db.courierTips) {
        if (tipIdSet.has(tip.id)) {
          tip.payoutReference = "";
          tip.updatedAt = new Date().toISOString();
        }
      }
    }
  } else {
    // Do NOT fake successful payout when Moolre auto-payouts are not configured.
    payout.status = "failed";
    payout.failureReason =
      "Automatic Moolre MoMo transfers are not enabled on this server yet (MOOLRE_PAYOUTS_ENABLED). You can retry once live payout credentials are active.";
    for (const order of db.orders) {
      if (!lockedOrderIds.has(order.id)) continue;
      const prevUpdated = lockedOrderUpdatedAt.get(order.id) ?? order.updatedAt ?? order.createdAt;
      await persistOrderLock(order, "failed", prevUpdated);
    }
    for (const tip of db.courierTips) {
      if (tipIdSet.has(tip.id)) {
        tip.payoutReference = "";
        tip.updatedAt = new Date().toISOString();
      }
    }
  }

  payout.updatedAt = new Date().toISOString();
  appendAudit(
    db,
    payout.courierName,
    reference,
    payout.status === "paid"
      ? "Courier Moolre EOD withdrawal paid"
      : payout.status === "failed"
        ? "Courier Moolre EOD withdrawal failed"
        : "Courier Moolre EOD withdrawal processing",
    `Gross GH¢${(payout.grossPesewas / 100).toFixed(2)}, 0% MoMo withdrawal fee GH¢0.00 (platform fee deducted from Security Bond), net GH¢${(payout.netPayoutPesewas / 100).toFixed(2)} to ${normalizedMomo} (${network.toUpperCase()}). ${payout.failureReason}`.trim(),
  );
  writeOpsDb(db);
  return payout;
}

// ---------------------------------------------------------------------------
// Two-Tier Institutional Gate Handoff & Live Courier GPS Sharing
// ---------------------------------------------------------------------------

export async function courierArrivedAtInstitutionGate(
  token: string | null | undefined,
  input: {
    orderId: string;
    gateId?: string;
    gateName?: string;
    lat?: number;
    lng?: number;
  },
): Promise<{ order: ConnectedOrder; alertedFootCouriersCount: number }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin")) {
    throw new Error("Sign in as a Courier to report gate arrival.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await loadLiveOrders(db);
  await syncCourierStateFromSupabase(db, accounts, caller.account ? [caller.account.id] : []);
  if (caller.role === "courier") {
    assertCourierApproved(db, accounts, caller);
  }

  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (
    caller.role === "courier" &&
    order.assignedCourierId &&
    order.assignedCourierId !== caller.account?.id
  ) {
    throw new Error("This order is assigned to another outside rider.");
  }

  const institution =
    getInstitutionById(order.institutionId) ?? getInstitutionById("parliament_house");
  const resolvedGate =
    (institution ? getGateById(institution.id, input.gateId ?? order.gateId) : null) ??
    institution?.gates[0] ??
    null;
  const gateName = input.gateName?.trim() || resolvedGate?.name || order.gateName || "Main Gate";
  const nowIso = new Date().toISOString();
  const previousUpdatedAt = order.updatedAt ?? order.createdAt;

  order.status = "at_gate";
  order.dispatchTier = "institutional_two_tier";
  order.handoffStage = "arrived_at_gate";
  order.institutionId = institution?.id ?? order.institutionId ?? "parliament_house";
  order.institutionName = institution?.name ?? order.institutionName ?? "Parliament House of Ghana";
  order.gateId = resolvedGate?.id ?? input.gateId ?? order.gateId ?? null;
  order.gateName = gateName;
  order.gateArrivedAt = nowIso;
  if (typeof input.lat === "number" && Number.isFinite(input.lat)) {
    order.courierLiveLat = input.lat;
  } else if (resolvedGate) {
    order.courierLiveLat = resolvedGate.lat;
  }
  if (typeof input.lng === "number" && Number.isFinite(input.lng)) {
    order.courierLiveLng = input.lng;
  } else if (resolvedGate) {
    order.courierLiveLng = resolvedGate.lng;
  }
  order.courierLocationUpdatedAt = nowIso;
  order.updatedAt = nowIso;

  // Alert active, bonded on-foot couriers assigned to this institution & gate.
  const mergedCouriers = getMergedCouriers(db, accounts);
  const matchedFootCouriers = mergedCouriers.filter((c) => {
    const account = accounts.find((a) => a.id === c.id);
    if (!account) return false;
    const sec = getCourierSecurityRecord(db, c.id, c);
    if (!hasValidCourierBond(db, sec)) return false;
    return isCourierMatchedForGateHandoff({
      status: c.status,
      isOnline: c.isOnline ?? false,
      bondEligible: true,
      courierTier: account.courierProfile?.courierTier ?? null,
      vehicleType: account.courierProfile?.vehicleType ?? null,
      assignedInstitutionId: account.courierProfile?.assignedInstitutionId ?? null,
      assignedGateIds: account.courierProfile?.assignedGateIds ?? null,
      preferredZone: account.courierProfile?.preferredZone ?? null,
      targetInstitutionId: order.institutionId ?? "",
      targetGateId: order.gateId ?? null,
    });
  });

  const alertedIds = matchedFootCouriers.map((c) => c.id);
  const alertedPhones = matchedFootCouriers.map((c) => c.phone).filter(Boolean);
  order.gateHandoffAlertedCount = alertedIds.length;

  const footFeeDisplay = `GH¢${((order.footCourierGrossPesewas ?? 500) / 100).toFixed(2)}`;
  if (alertedIds.length > 0) {
    void sendWebPushToAccounts(alertedIds, {
      title: `Gate Drop at ${gateName}!`,
      body: `Outside rider arrived with ${order.orderNumber} (${order.vendorName}) for ${order.dropPoint}. Foot drop fee: ${footFeeDisplay}. Tap to claim.`,
      url: "/courier",
      tag: `gate-handoff-${order.orderNumber}`,
    });
  }
  if (alertedPhones.length > 0) {
    void sendNotifySmsBatch({
      recipients: alertedPhones,
      message: `Chopify Gate Alert: Outside rider arrived at ${gateName} (${order.institutionName}) with order ${order.orderNumber} for ${order.dropPoint}. Foot fee ${footFeeDisplay}. Open Courier Portal to claim.`,
      senderId: db.settings.notifySenderId,
    }).catch(() => {});
  }

  await notifyCustomerOrderStatus(db, accounts, order, "at_gate").catch(() => {});

  appendAudit(
    db,
    caller.account?.fullName || "Courier",
    order.orderNumber,
    `Rider arrived at ${gateName} — Foot couriers alerted`,
    `Alerted ${alertedIds.length} on-foot courier(s) at ${order.institutionName} (${gateName}).`,
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);

  return {
    order: caller.role === "admin" ? order : redactOrderForCourier(order),
    alertedFootCouriersCount: alertedIds.length,
  };
}

export async function claimTwoTierGateHandoff(
  token: string | null | undefined,
  input: { orderId: string },
): Promise<{ order: ConnectedOrder }> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin") || !caller.account) {
    throw new Error("Sign in as an Institutional On-Foot Courier to claim gate handoffs.");
  }
  const db = readOpsDb();
  const accounts = await listRegisteredAccountsInternal();
  await loadLiveOrders(db);
  await syncCourierStateFromSupabase(db, accounts, [caller.account.id]);
  if (caller.role === "courier") {
    assertCourierApproved(db, accounts, caller);
    const sec = getCourierSecurityRecord(db, caller.account.id);
    if (!hasValidCourierBond(db, sec)) {
      throw new Error("Deposit your security bond before claiming institutional gate drops.");
    }
  }

  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (order.status === "delivered" || order.status === "cancelled") {
    throw new Error("This order is already completed or cancelled.");
  }
  if (order.dispatchTier !== "institutional_two_tier") {
    throw new Error("This order does not use an institutional two-tier gate handoff.");
  }
  if (caller.role === "courier") {
    if (order.assignedCourierId && order.assignedCourierId === caller.account.id) {
      throw new Error("The outside rider cannot claim their own institutional gate handoff.");
    }
    if (resolveCourierTier(caller.account.courierProfile) !== "institutional_foot") {
      throw new Error("Only registered institutional on-foot couriers can claim gate handoffs.");
    }
    if (order.handoffStage !== "arrived_at_gate") {
      throw new Error("Wait until the outside rider arrives at the gate before claiming.");
    }
    const courierInst = (caller.account.courierProfile?.assignedInstitutionId || "")
      .trim()
      .toLowerCase();
    const orderInst = (order.institutionId || "").trim().toLowerCase();
    if (courierInst && orderInst && courierInst !== orderInst) {
      throw new Error("This gate handoff belongs to a different institution.");
    }
  }
  if (order.footCourierId && order.footCourierId !== caller.account.id) {
    throw new Error(`Already claimed by ${order.footCourierName || "another on-foot courier"}.`);
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  order.footCourierId = caller.account.id;
  order.footCourierName = caller.account.fullName || "On-Foot Courier";
  order.footCourierPhone = caller.account.phone || "";
  order.handoffStage = "foot_courier_claimed";
  order.footCourierPayoutStatus = order.footCourierPayoutStatus ?? "unpaid";
  order.updatedAt = nowIso;

  // Notify outside rider & customer that the on-foot courier is heading to the gate.
  if (order.assignedCourierId) {
    void sendWebPushToAccount(order.assignedCourierId, {
      title: `On-foot courier coming to ${order.gateName || "gate"}`,
      body: `${order.footCourierName} (${order.footCourierPhone}) claimed ${order.orderNumber} for final office delivery.`,
      url: "/courier",
      tag: `foot-claim-${order.orderNumber}`,
    });
  }
  if (order.customerAccountId) {
    void sendWebPushToAccount(order.customerAccountId, {
      title: `Campus courier picked up ${order.orderNumber}`,
      body: `${order.footCourierName} is walking your order from ${order.gateName || "the gate"} directly to ${order.dropPoint}.`,
      url: `/orders?order=${encodeURIComponent(order.orderNumber)}`,
      tag: `foot-customer-${order.orderNumber}`,
    });
  }

  appendAudit(
    db,
    order.footCourierName,
    order.orderNumber,
    "On-foot courier claimed gate handoff",
    `${order.footCourierName} claimed Leg 2 from ${order.gateName || "institution gate"} to ${order.dropPoint}.`,
  );
  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);

  return {
    order: caller.role === "admin" ? order : redactOrderForCourier(order),
  };
}

export async function updateCourierOrderLiveLocation(
  token: string | null | undefined,
  input: { orderId: string; lat: number; lng: number },
): Promise<{
  ok: boolean;
  nearGate: boolean;
  distanceMeters: number | null;
  updatedAt: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || (caller.role !== "courier" && caller.role !== "admin") || !caller.account) {
    throw new Error("Sign in as a Courier to share live GPS location.");
  }
  if (
    !Number.isFinite(input.lat) ||
    !Number.isFinite(input.lng) ||
    Math.abs(input.lat) > 90 ||
    Math.abs(input.lng) > 180
  ) {
    throw new Error("Invalid GPS coordinates.");
  }

  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find((o) => o.id === input.orderId);
  if (!order) throw new Error("Order not found.");
  if (
    caller.role === "courier" &&
    order.assignedCourierId !== caller.account.id &&
    order.footCourierId !== caller.account.id
  ) {
    throw new Error("Only the assigned courier can update live GPS for this order.");
  }

  const previousUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  order.courierLiveLat = Number(input.lat.toFixed(6));
  order.courierLiveLng = Number(input.lng.toFixed(6));
  order.courierLocationUpdatedAt = nowIso;
  order.updatedAt = nowIso;

  let nearGate = false;
  let distanceMeters: number | null = null;
  if (order.dispatchTier === "institutional_two_tier" && order.institutionId) {
    const gate =
      getGateById(order.institutionId, order.gateId) ??
      getInstitutionById(order.institutionId)?.gates[0] ??
      null;
    if (gate) {
      distanceMeters = Math.round(
        haversineMeters({ lat: input.lat, lng: input.lng }, { lat: gate.lat, lng: gate.lng }),
      );
      nearGate = isRiderNearGate({
        riderLat: input.lat,
        riderLng: input.lng,
        gateLat: gate.lat,
        gateLng: gate.lng,
        thresholdMeters: 150,
      });
    }
  }

  await updateLiveOrder(order, previousUpdatedAt);
  writeOpsDb(db);

  return { ok: true, nearGate, distanceMeters, updatedAt: nowIso };
}

/**
 * Server-side reverse geocoding proxy using Google Maps Platform Geocoding API.
 * Avoids browser CORS restrictions on maps/geocode REST endpoints.
 */
export async function reverseGeocodeCoords(input: { lat: number; lng: number }): Promise<{
  address: string | null;
  placeId: string | null;
  quotaExceeded: boolean;
}> {
  if (
    !Number.isFinite(input.lat) ||
    !Number.isFinite(input.lng) ||
    Math.abs(input.lat) > 90 ||
    Math.abs(input.lng) > 180
  ) {
    return { address: null, placeId: null, quotaExceeded: false };
  }

  const apiKey =
    process.env["GOOGLE_MAPS_API_KEY"]?.trim() ||
    process.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ||
    "";
  if (!apiKey) {
    return { address: null, placeId: null, quotaExceeded: false };
  }

  // Try modern Geocoding API v4 first (https://geocode.googleapis.com/v4/geocode/location)
  try {
    const v4Url = new URL("https://geocode.googleapis.com/v4/geocode/location");
    v4Url.searchParams.set("location.latitude", input.lat.toFixed(6));
    v4Url.searchParams.set("location.longitude", input.lng.toFixed(6));
    v4Url.searchParams.set("languageCode", "en");
    v4Url.searchParams.set("regionCode", "GH");

    const v4Res = await fetch(v4Url.toString(), {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": "results.placeId,results.formattedAddress",
        "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
      },
    });

    if (v4Res.status === 429) {
      return { address: null, placeId: null, quotaExceeded: true };
    }

    if (v4Res.ok) {
      const data = (await v4Res.json()) as {
        results?: Array<{ formattedAddress?: string; placeId?: string }>;
        error?: { status?: string };
      };
      if (data?.error?.status === "RESOURCE_EXHAUSTED") {
        return { address: null, placeId: null, quotaExceeded: true };
      }
      const first = data?.results?.[0];
      if (first?.formattedAddress) {
        return {
          address: first.formattedAddress,
          placeId: first.placeId ?? null,
          quotaExceeded: false,
        };
      }
    }
  } catch {
    // Fall through to standard Geocoding REST endpoint
  }

  // Fallback to standard Geocoding REST API (server-side proxy)
  try {
    const restUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    restUrl.searchParams.set("latlng", `${input.lat.toFixed(6)},${input.lng.toFixed(6)}`);
    restUrl.searchParams.set("language", "en");
    restUrl.searchParams.set("region", "gh");
    restUrl.searchParams.set("key", apiKey);

    const restRes = await fetch(restUrl.toString(), { method: "GET" });
    if (restRes.status === 429) {
      return { address: null, placeId: null, quotaExceeded: true };
    }
    if (!restRes.ok) {
      return { address: null, placeId: null, quotaExceeded: false };
    }
    const payload = (await restRes.json()) as {
      status?: string;
      results?: Array<{ formatted_address?: string; place_id?: string }>;
    };
    if (payload?.status === "OVER_QUERY_LIMIT" || payload?.status === "RESOURCE_EXHAUSTED") {
      return { address: null, placeId: null, quotaExceeded: true };
    }
    const top = payload?.results?.[0];
    return {
      address: top?.formatted_address ?? null,
      placeId: top?.place_id ?? null,
      quotaExceeded: false,
    };
  } catch {
    return { address: null, placeId: null, quotaExceeded: false };
  }
}

export async function retryCourierPayout(
  token: string | null | undefined,
  input: { payoutId: string },
): Promise<CourierPayoutRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to retry a failed payout.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);

  const nowIso = new Date().toISOString();
  const unlockHourGhana = db.settings.eodWithdrawalUnlockHourGhana ?? DEFAULT_EOD_UNLOCK_HOUR_GHANA;
  if (!isDailyWithdrawalWindowOpenGhana(nowIso, unlockHourGhana)) {
    const h12 = unlockHourGhana > 12 ? unlockHourGhana - 12 : unlockHourGhana;
    const ampm = unlockHourGhana >= 12 ? "PM" : "AM";
    throw new Error(`Withdrawals open daily from ${h12}:00 ${ampm} to 12:00 AM Ghana time.`);
  }

  const payout = db.courierPayouts.find(
    (p) => p.id === input.payoutId && p.courierAccountId === caller.account!.id,
  );
  if (!payout) throw new Error("Payout record not found.");
  if (payout.status !== "failed") {
    throw new Error("Only failed transfers can be retried.");
  }

  const receiverLocalMomo = normalizeGhanaMomoForMoolre(payout.destinationMomoNumber);
  if (!receiverLocalMomo) {
    throw new Error("Saved destination MoMo number is invalid.");
  }

  payout.status = "processing";
  payout.failureReason = "";
  payout.updatedAt = nowIso;
  const orderIdSet = new Set(payout.orderIds);
  const tipIdSet = new Set(payout.tipIds);
  const isFootLeg = (o: ConnectedOrder) =>
    o.footCourierId === caller.account!.id && o.assignedCourierId !== caller.account!.id;
  const retryRef = `CHOPCOURIER${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
  const lockedUpdatedAt = new Map<string, string>();
  const lockedOrderIds = new Set<string>();

  const persistRetryOrderStatus = async (
    order: ConnectedOrder,
    nextStatus: "processing" | "paid" | "failed",
    prevUpdatedAt: string,
    setRef?: string,
  ): Promise<boolean> => {
    const stamp = new Date().toISOString();
    const prevFoot = order.footCourierPayoutStatus;
    const prevDeliv = order.deliveryFeePayoutStatus;
    const prevRef = order.deliveryFeePayoutRef;
    const prevUpd = order.updatedAt;
    if (isFootLeg(order)) {
      order.footCourierPayoutStatus = nextStatus;
    } else {
      order.deliveryFeePayoutStatus = nextStatus;
      if (setRef !== undefined) order.deliveryFeePayoutRef = setRef;
    }
    order.updatedAt = stamp;
    try {
      await updateLiveOrder(order, prevUpdatedAt);
      lockedUpdatedAt.set(order.id, stamp);
      return true;
    } catch {
      if (prevFoot !== undefined) order.footCourierPayoutStatus = prevFoot;
      else delete order.footCourierPayoutStatus;
      if (prevDeliv !== undefined) order.deliveryFeePayoutStatus = prevDeliv;
      else delete order.deliveryFeePayoutStatus;
      if (prevRef !== undefined) order.deliveryFeePayoutRef = prevRef;
      else delete order.deliveryFeePayoutRef;
      if (prevUpd !== undefined) order.updatedAt = prevUpd;
      else delete order.updatedAt;
      return false;
    }
  };

  for (const order of db.orders) {
    if (!orderIdSet.has(order.id)) continue;
    const prevUpdated = order.updatedAt ?? order.createdAt;
    const ok = await persistRetryOrderStatus(
      order,
      "processing",
      prevUpdated,
      isFootLeg(order) ? undefined : retryRef,
    );
    if (ok) lockedOrderIds.add(order.id);
  }
  for (const tip of db.courierTips) {
    if (tipIdSet.has(tip.id)) {
      tip.payoutReference = retryRef;
      tip.updatedAt = nowIso;
    }
  }
  writeOpsDb(db);

  if (isMoolreAutoPayoutsEnabled()) {
    payout.reference = retryRef;
    const res = await disburseMoolreMobileMoney({
      reference: retryRef,
      amountPesewas: payout.netPayoutPesewas,
      mobileNumber: receiverLocalMomo,
      network: payout.destinationNetwork,
      customerName: payout.courierName,
      customerEmail: caller.account.email || "payouts@chopify.shop",
      narration: `Chopify courier retry (${payout.orderNumbers.length} drops)`,
    });
    if (res.ok) {
      payout.providerReference = res.providerReference;
      if (res.status === "success" || res.status === "paid") {
        payout.status = "paid";
        payout.processedAt = new Date().toISOString();
        for (const order of db.orders) {
          if (!lockedOrderIds.has(order.id)) continue;
          const prevUpdated = lockedUpdatedAt.get(order.id) ?? order.updatedAt ?? order.createdAt;
          await persistRetryOrderStatus(
            order,
            "paid",
            prevUpdated,
            isFootLeg(order) ? undefined : retryRef,
          );
        }
        for (const tip of db.courierTips) {
          if (tipIdSet.has(tip.id)) {
            tip.status = "disbursed";
            tip.disbursedAt = payout.processedAt;
          }
        }
      }
    } else {
      payout.status = "failed";
      payout.failureReason = res.message.slice(0, 240);
      for (const order of db.orders) {
        if (!lockedOrderIds.has(order.id)) continue;
        const prevUpdated = lockedUpdatedAt.get(order.id) ?? order.updatedAt ?? order.createdAt;
        await persistRetryOrderStatus(order, "failed", prevUpdated);
      }
      for (const tip of db.courierTips) {
        if (tipIdSet.has(tip.id)) {
          tip.payoutReference = "";
          tip.updatedAt = new Date().toISOString();
        }
      }
    }
  } else {
    payout.status = "failed";
    payout.failureReason =
      "Automatic Moolre MoMo transfers are not enabled on this server yet (MOOLRE_PAYOUTS_ENABLED).";
    for (const order of db.orders) {
      if (!lockedOrderIds.has(order.id)) continue;
      const prevUpdated = lockedUpdatedAt.get(order.id) ?? order.updatedAt ?? order.createdAt;
      await persistRetryOrderStatus(order, "failed", prevUpdated);
    }
    for (const tip of db.courierTips) {
      if (tipIdSet.has(tip.id)) {
        tip.payoutReference = "";
        tip.updatedAt = new Date().toISOString();
      }
    }
  }

  payout.updatedAt = new Date().toISOString();
  writeOpsDb(db);
  return payout;
}

export async function syncCourierPayoutWebhookLocal(input: {
  reference: string;
  providerReference: string;
  nextStatus: "paid" | "failed";
  reason: string;
}): Promise<boolean> {
  const db = readOpsDb();
  const payout = db.courierPayouts.find(
    (entry) =>
      entry.reference === input.reference ||
      (Boolean(input.providerReference) && entry.providerReference === input.providerReference),
  );
  if (!payout) return false;
  if (payout.status === "paid") return true;

  await loadLiveOrders(db);

  const nowIso = new Date().toISOString();
  payout.status = input.nextStatus;
  if (input.providerReference) payout.providerReference = input.providerReference;
  if (input.nextStatus === "paid") {
    payout.processedAt = nowIso;
    payout.failureReason = "";
  } else {
    payout.failureReason = input.reason.slice(0, 240) || "Transfer failed";
  }
  payout.updatedAt = nowIso;

  const orderIdSet = new Set(payout.orderIds);
  const tipIdSet = new Set(payout.tipIds);
  for (const order of db.orders) {
    if (!orderIdSet.has(order.id)) continue;
    const previousUpdatedAt = order.updatedAt ?? order.createdAt;
    const isFootLeg =
      order.footCourierId === payout.courierAccountId &&
      order.assignedCourierId !== payout.courierAccountId;
    if (isFootLeg) {
      order.footCourierPayoutStatus = input.nextStatus === "paid" ? "paid" : "failed";
    } else {
      order.deliveryFeePayoutStatus = input.nextStatus === "paid" ? "paid" : "failed";
    }
    order.updatedAt = nowIso;
    try {
      await updateLiveOrder(order, previousUpdatedAt);
    } catch {
      // Keep local sync moving even if another writer touched the order concurrently.
    }
  }
  for (const tip of db.courierTips) {
    if (!tipIdSet.has(tip.id)) continue;
    if (input.nextStatus === "paid") {
      tip.status = "disbursed";
      tip.disbursedAt = nowIso;
    } else {
      tip.failureReason = payout.failureReason;
      tip.payoutReference = "";
    }
    tip.updatedAt = nowIso;
  }

  appendAudit(
    db,
    "Moolre Webhook",
    payout.reference,
    input.nextStatus === "paid" ? "Courier payout MoMo confirmed" : "Courier payout MoMo failed",
    input.nextStatus === "paid"
      ? `GH¢${(payout.netPayoutPesewas / 100).toFixed(2)} delivered to ${payout.courierName}.`
      : payout.failureReason,
  );
  writeOpsDb(db);
  return true;
}

export async function updateCourierOrderChecklist(
  token: string | null | undefined,
  input: { orderId: string; itemKey: string; checked: boolean },
): Promise<Record<string, boolean>> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to update the pickup checklist.");
  }
  const allowedKeys = new Set<string>(COURIER_PICKUP_CHECKLIST_ITEMS.map((i) => i.key));
  if (!allowedKeys.has(input.itemKey)) {
    throw new Error("Unknown checklist item.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find(
    (o) =>
      o.id === input.orderId &&
      (o.assignedCourierId === caller.account!.id || o.footCourierId === caller.account!.id),
  );
  if (!order) throw new Error("Assigned order not found.");
  const expectedUpdatedAt = order.updatedAt ?? order.createdAt;
  const next = { ...(order.courierPickupChecklist ?? {}), [input.itemKey]: Boolean(input.checked) };
  order.courierPickupChecklist = next;
  order.updatedAt = new Date().toISOString();
  await persistLiveOrderAfterServerSettlement(order, expectedUpdatedAt);
  writeOpsDb(db);
  return next;
}

export async function reportCourierOrderIncident(
  token: string | null | undefined,
  input: { orderId: string; type: string; note?: string },
): Promise<OpsIncident> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to report an incident.");
  }
  const validType = COURIER_INCIDENT_TYPES.find((t) => t.id === input.type);
  if (!validType) {
    throw new Error("Choose a valid delay/incident reason.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find(
    (o) =>
      o.id === input.orderId &&
      (o.assignedCourierId === caller.account!.id || o.footCourierId === caller.account!.id),
  );
  if (!order) throw new Error("Assigned order not found.");

  const expectedUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  const courierName = caller.account.fullName || "Courier";
  const courierPhone = caller.account.phone || "—";
  const detail = (input.note?.trim() || validType.label).slice(0, 180);
  const incident: OpsIncident = {
    id: `inc-${randomUUID().slice(0, 8)}`,
    ticket: order.orderNumber,
    category: "delay",
    summary: `${validType.label}: ${detail} (reported by ${courierName})`,
    status: "open",
    createdAt: nowIso,
  };
  db.incidents.unshift(incident);
  order.courierQuickNotes = [
    ...(order.courierQuickNotes ?? []),
    {
      id: `note-${randomUUID().slice(0, 8)}`,
      text: `Delay update: ${detail}`,
      createdAt: nowIso,
      by: courierName,
    },
  ].slice(-12);
  order.updatedAt = nowIso;
  appendAudit(db, courierName, order.orderNumber, `Courier reported: ${validType.label}`, detail);
  await persistLiveOrderAfterServerSettlement(order, expectedUpdatedAt);
  writeOpsDb(db);

  // Email Admin via Resend so operations sees delivery delays immediately
  const adminEmail =
    db.settings.adminNotificationEmail?.trim() ||
    process.env["ADMIN_EMAIL"]?.trim() ||
    "ops@chopify.shop";
  if (adminEmail) {
    await sendTransactionalEmail({
      to: adminEmail,
      subject: `[Chopify Delay Alert] ${order.orderNumber} · ${validType.label}`,
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadfd9;border-radius:14px;overflow:hidden;"><div style="background:#9e2a2b;padding:20px 24px;color:#ffffff;">${buildEmailLogoHeaderHtml("Courier Delay / Issue Report", true)}</div><div style="padding:22px 24px;font-size:14px;line-height:1.6;color:#1f1614;"><p style="margin:0 0 12px;">A courier reported a delivery delay or issue on order <strong>${escapeTicketHtml(order.orderNumber)}</strong>.</p><table style="width:100%;border-collapse:collapse;font-size:13px;margin:12px 0;"><tr><td style="padding:6px 0;color:#64748b;width:130px;">Issue</td><td style="padding:6px 0;font-weight:700;">${escapeTicketHtml(validType.label)}</td></tr><tr><td style="padding:6px 0;color:#64748b;">Details</td><td style="padding:6px 0;">${escapeTicketHtml(detail)}</td></tr><tr><td style="padding:6px 0;color:#64748b;">Courier</td><td style="padding:6px 0;">${escapeTicketHtml(courierName)} (${escapeTicketHtml(courierPhone)})</td></tr><tr><td style="padding:6px 0;color:#64748b;">Kitchen</td><td style="padding:6px 0;">${escapeTicketHtml(order.vendorName)}</td></tr><tr><td style="padding:6px 0;color:#64748b;">Customer</td><td style="padding:6px 0;">${escapeTicketHtml(order.customerName)} (${escapeTicketHtml(order.customerPhone || "—")})</td></tr><tr><td style="padding:6px 0;color:#64748b;">Destination</td><td style="padding:6px 0;">${escapeTicketHtml(order.dropPoint || order.officeAddress || "—")}</td></tr></table><p style="margin:12px 0 0;font-size:12px;color:#64748b;">Incident ID: ${escapeTicketHtml(incident.id)} · Logged at ${escapeTicketHtml(nowIso)}</p></div></div>`,
      text: `Chopify Courier Delay Report\nOrder: ${order.orderNumber}\nIssue: ${validType.label}\nDetails: ${detail}\nCourier: ${courierName} (${courierPhone})\nKitchen: ${order.vendorName}\nCustomer: ${order.customerName} (${order.customerPhone || "—"})\nDestination: ${order.dropPoint || order.officeAddress || "—"}\nIncident ID: ${incident.id}`,
    }).catch((err) => {
      console.error("[Chopify] Could not email admin about courier delay incident:", err);
    });
  }
  return incident;
}

export async function sendCourierQuickTemplate(
  token: string | null | undefined,
  input: { orderId: string; message: string },
): Promise<{ ok: true; notes: NonNullable<ConnectedOrder["courierQuickNotes"]> }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to send an order update.");
  }
  const cleanMsg = (input.message || "").trim().slice(0, 140);
  if (!cleanMsg) throw new Error("Choose a quick message.");

  const db = readOpsDb();
  await loadLiveOrders(db);
  const order = db.orders.find(
    (o) =>
      o.id === input.orderId &&
      (o.assignedCourierId === caller.account!.id || o.footCourierId === caller.account!.id),
  );
  if (!order) throw new Error("Assigned order not found.");

  const expectedUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  const nextNotes = [
    ...(order.courierQuickNotes ?? []),
    {
      id: `note-${randomUUID().slice(0, 8)}`,
      text: cleanMsg,
      createdAt: nowIso,
      by: caller.account.fullName || "Courier",
    },
  ].slice(-15);
  order.courierQuickNotes = nextNotes;
  order.updatedAt = nowIso;
  appendAudit(
    db,
    caller.account.fullName || "Courier",
    order.orderNumber,
    "Courier quick update sent",
    cleanMsg,
  );
  await persistLiveOrderAfterServerSettlement(order, expectedUpdatedAt);
  writeOpsDb(db);
  return { ok: true, notes: nextNotes };
}

export async function recordCourierCashSettlement(
  token: string | null | undefined,
  input: { vendorId?: string; vendorName?: string; note?: string },
): Promise<CourierCashSettlementRecord> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to record a cash settlement.");
  }
  const db = readOpsDb();
  await loadLiveOrders(db);

  const matchingOrders = db.orders.filter(
    (o) =>
      o.assignedCourierId === caller.account!.id &&
      o.paymentMode === "cash" &&
      o.status !== "cancelled" &&
      o.vendorCashSettled !== true &&
      (!input.vendorId || o.vendorId === input.vendorId),
  );
  if (matchingOrders.length === 0) {
    throw new Error("No unsettled cash-on-delivery orders found to confirm.");
  }

  const amountPesewas = matchingOrders.reduce(
    (sum, o) => sum + Math.max(0, Math.round(o.foodTotalPesewas)),
    0,
  );
  const nowIso = new Date().toISOString();
  const reference = `CASHSET-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const firstVendor = matchingOrders[0]!;
  const record: CourierCashSettlementRecord = {
    id: `cset-${randomUUID()}`,
    courierAccountId: caller.account.id,
    courierName: caller.account.fullName || "Courier",
    vendorId: input.vendorId || (matchingOrders.length === 1 ? firstVendor.vendorId : null),
    vendorName: input.vendorName?.trim() || firstVendor.vendorName || "All cash vendors",
    amountPesewas,
    orderNumbers: matchingOrders.map((o) => o.orderNumber),
    reference,
    note: (input.note?.trim() || "Handed over cash food money at kitchen counter.").slice(0, 160),
    settledAt: nowIso,
  };
  for (const order of matchingOrders) {
    order.vendorCashSettled = true;
    order.updatedAt = nowIso;
  }
  db.courierCashSettlements.unshift(record);
  appendAudit(
    db,
    record.courierName,
    reference,
    "Cash settlement confirmed with vendor",
    `GH¢${(amountPesewas / 100).toFixed(2)} across ${record.orderNumbers.join(", ")}.`,
  );
  writeOpsDb(db);
  return record;
}

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=]+$/;

function isSafeVendorMediaUrl(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (SAFE_RASTER_DATA_URL_RE.test(trimmed)) return trimmed.length <= 600_000;
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export async function updateVendorKitchenControls(
  token: string | null | undefined,
  input: {
    prepMinutes?: number;
    ordersPaused?: boolean;
    busyMode?: boolean;
    maxPlatesPerBatch?: number | null;
    maxActiveOrders?: number | null;
    autoRestockDaily?: boolean;
    featuredItemIds?: string[];
    mealPeriods?: Record<string, VendorMealPeriod[]>;
    addons?: VendorAddonItem[];
    promos?: VendorPromoRule[];
    reviewReply?: { reviewId: string; reply: string };
    cutoffReminderMinutes?: number;
    operatingDays?: string[];
    breakHours?: string;
    holidayMode?: boolean;
    holidayUntil?: string | null;
    landmarkNote?: string;
    handoverInstructions?: string;
    autoPauseMinutes?: number | null;
    defaultPackagingFeePesewas?: number;
    minOrderPesewas?: number;
    repeatChimeSeconds?: number;
    payoutAlertsEnabled?: boolean;
    lowRatingAlertsEnabled?: boolean;
    compactReceiptMode?: "a6" | "80mm" | "58mm";
    bannerUrl?: string;
    logoUrl?: string;
    hygieneCertUrl?: string;
    staffMembers?: VendorStaffMember[];
    payoutFrequency?: "daily" | "weekly";
  },
): Promise<VendorKitchenControlState> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "vendor" || !caller.account) {
    throw new Error("Sign in as a Vendor to update kitchen controls.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const prev = db.vendorKitchenControls[caller.account.id] ?? {
    prepMinutes: 25,
    ordersPaused: false,
    maxPlatesPerBatch: null,
    soldOutItemIds: [],
    cutoffReminderMinutes: 15,
  };
  const nextPrep =
    typeof input.prepMinutes === "number" && Number.isFinite(input.prepMinutes)
      ? Math.max(5, Math.min(120, Math.round(input.prepMinutes)))
      : prev.prepMinutes;
  const nextMaxPlates =
    input.maxPlatesPerBatch === null
      ? null
      : typeof input.maxPlatesPerBatch === "number" && Number.isFinite(input.maxPlatesPerBatch)
        ? Math.max(1, Math.min(500, Math.round(input.maxPlatesPerBatch)))
        : prev.maxPlatesPerBatch;
  const nextMaxActive =
    input.maxActiveOrders === null
      ? null
      : typeof input.maxActiveOrders === "number" && Number.isFinite(input.maxActiveOrders)
        ? Math.max(1, Math.min(100, Math.round(input.maxActiveOrders)))
        : prev.maxActiveOrders;
  const nextCutoff =
    typeof input.cutoffReminderMinutes === "number" && Number.isFinite(input.cutoffReminderMinutes)
      ? Math.max(5, Math.min(60, Math.round(input.cutoffReminderMinutes)))
      : prev.cutoffReminderMinutes;

  if (input.bannerUrl !== undefined && !isSafeVendorMediaUrl(input.bannerUrl)) {
    throw new Error("Invalid storefront banner URL.");
  }
  if (input.logoUrl !== undefined && !isSafeVendorMediaUrl(input.logoUrl)) {
    throw new Error("Invalid shop logo URL.");
  }
  if (input.hygieneCertUrl !== undefined && !isSafeVendorMediaUrl(input.hygieneCertUrl)) {
    throw new Error("Invalid hygiene certificate URL.");
  }

  const allowedDays = new Set(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
  const nextOperatingDays = Array.isArray(input.operatingDays)
    ? Array.from(new Set(input.operatingDays.filter((d) => allowedDays.has(d)))).slice(0, 7)
    : prev.operatingDays;

  const allowedPeriods = new Set<VendorMealPeriod>(["breakfast", "lunch", "dinner"]);
  const nextMealPeriods =
    input.mealPeriods && typeof input.mealPeriods === "object"
      ? Object.fromEntries(
          Object.entries(input.mealPeriods)
            .slice(0, 200)
            .map(([itemId, periods]) => [
              String(itemId).trim().slice(0, 120),
              Array.isArray(periods)
                ? Array.from(new Set(periods.filter((p) => allowedPeriods.has(p))))
                : [],
            ])
            .filter(([itemId]) => Boolean(itemId)),
        )
      : prev.mealPeriods;

  const nextFeatured = Array.isArray(input.featuredItemIds)
    ? Array.from(
        new Set(input.featuredItemIds.map((id) => String(id).trim().slice(0, 120)).filter(Boolean)),
      ).slice(0, 30)
    : prev.featuredItemIds;

  const nextAddons: VendorAddonItem[] | undefined = Array.isArray(input.addons)
    ? input.addons
        .slice(0, 80)
        .map((a) => ({
          id:
            String(a.id || "")
              .trim()
              .slice(0, 80) || crypto.randomUUID(),
          name: String(a.name || "")
            .trim()
            .slice(0, 80),
          group:
            String(a.group || "Extras")
              .trim()
              .slice(0, 40) || "Extras",
          pricePesewas: Math.max(0, Math.min(100_000, Math.round(Number(a.pricePesewas) || 0))),
          required: Boolean(a.required),
          active: a.active !== false,
        }))
        .filter((a) => a.name.length > 0)
    : prev.addons;

  const nextPromos: VendorPromoRule[] | undefined = Array.isArray(input.promos)
    ? input.promos
        .slice(0, 30)
        .map((p) => {
          const discountType: "percent" | "fixed" =
            p.discountType === "fixed" ? "fixed" : "percent";
          const rawVal = Math.round(Number(p.value) || 0);
          return {
            id:
              String(p.id || "")
                .trim()
                .slice(0, 80) || crypto.randomUUID(),
            title: String(p.title || "")
              .trim()
              .slice(0, 80),
            discountType,
            value:
              discountType === "percent"
                ? Math.max(1, Math.min(80, rawVal))
                : Math.max(100, Math.min(500_000, rawVal)),
            minOrderPesewas: Math.max(
              0,
              Math.min(500_000, Math.round(Number(p.minOrderPesewas) || 0)),
            ),
            active: p.active !== false,
            endsAt: p.endsAt ? String(p.endsAt).trim().slice(0, 30) : null,
          };
        })
        .filter((p) => p.title.length > 0)
    : prev.promos;

  const nextStaff: VendorStaffMember[] | undefined = Array.isArray(input.staffMembers)
    ? input.staffMembers
        .slice(0, 20)
        .map((m) => ({
          id:
            String(m.id || "")
              .trim()
              .slice(0, 80) || crypto.randomUUID(),
          name: String(m.name || "")
            .trim()
            .slice(0, 80),
          contact: String(m.contact || "")
            .trim()
            .slice(0, 120),
          role: (m.role === "cashier" ? "cashier" : "kitchen") as "kitchen" | "cashier",
          active: m.active !== false,
          invitedAt: String(m.invitedAt || new Date().toISOString()).slice(0, 40),
        }))
        .filter((m) => m.name.length > 0 && m.contact.length > 0)
    : prev.staffMembers;

  let nextReviewReplies: Record<string, VendorReviewReply> | undefined = prev.reviewReplies;
  if (input.reviewReply && typeof input.reviewReply.reviewId === "string") {
    const rid = input.reviewReply.reviewId.trim().slice(0, 120);
    const rtext = (input.reviewReply.reply || "").trim().slice(0, 400);
    if (rid) {
      nextReviewReplies = { ...(prev.reviewReplies ?? {}) };
      if (rtext) {
        nextReviewReplies[rid] = { reply: rtext, repliedAt: new Date().toISOString() };
      } else {
        delete nextReviewReplies[rid];
      }
    }
  }

  const nextAutoPause =
    input.autoPauseMinutes === null
      ? null
      : typeof input.autoPauseMinutes === "number" && Number.isFinite(input.autoPauseMinutes)
        ? Math.max(5, Math.min(180, Math.round(input.autoPauseMinutes)))
        : prev.autoPauseMinutes;

  const nextPackagingFee =
    typeof input.defaultPackagingFeePesewas === "number" &&
    Number.isFinite(input.defaultPackagingFeePesewas)
      ? Math.max(0, Math.min(50_000, Math.round(input.defaultPackagingFeePesewas)))
      : prev.defaultPackagingFeePesewas;

  const nextMinOrder =
    typeof input.minOrderPesewas === "number" && Number.isFinite(input.minOrderPesewas)
      ? Math.max(0, Math.min(200_000, Math.round(input.minOrderPesewas)))
      : prev.minOrderPesewas;

  const nextRepeatChime =
    typeof input.repeatChimeSeconds === "number" &&
    [10, 20, 30, 60].includes(input.repeatChimeSeconds)
      ? input.repeatChimeSeconds
      : prev.repeatChimeSeconds;

  const nextReceiptMode =
    input.compactReceiptMode === "58mm" ||
    input.compactReceiptMode === "80mm" ||
    input.compactReceiptMode === "a6"
      ? input.compactReceiptMode
      : prev.compactReceiptMode;

  const updated: VendorKitchenControlState = {
    ...prev,
    prepMinutes: nextPrep,
    ordersPaused: typeof input.ordersPaused === "boolean" ? input.ordersPaused : prev.ordersPaused,
    ...(typeof input.busyMode === "boolean" ? { busyMode: input.busyMode } : {}),
    maxPlatesPerBatch: nextMaxPlates,
    ...(nextMaxActive !== undefined ? { maxActiveOrders: nextMaxActive } : {}),
    ...(typeof input.autoRestockDaily === "boolean"
      ? { autoRestockDaily: input.autoRestockDaily }
      : {}),
    ...(nextFeatured !== undefined ? { featuredItemIds: nextFeatured } : {}),
    ...(nextMealPeriods !== undefined ? { mealPeriods: nextMealPeriods } : {}),
    ...(nextAddons !== undefined ? { addons: nextAddons } : {}),
    ...(nextPromos !== undefined ? { promos: nextPromos } : {}),
    ...(nextReviewReplies !== undefined ? { reviewReplies: nextReviewReplies } : {}),
    cutoffReminderMinutes: nextCutoff,
    ...(nextOperatingDays !== undefined ? { operatingDays: nextOperatingDays } : {}),
    ...(typeof input.breakHours === "string"
      ? { breakHours: input.breakHours.trim().slice(0, 80) }
      : {}),
    ...(typeof input.holidayMode === "boolean" ? { holidayMode: input.holidayMode } : {}),
    ...(input.holidayUntil !== undefined
      ? { holidayUntil: input.holidayUntil ? String(input.holidayUntil).trim().slice(0, 20) : null }
      : {}),
    ...(typeof input.landmarkNote === "string"
      ? { landmarkNote: input.landmarkNote.trim().slice(0, 180) }
      : {}),
    ...(typeof input.handoverInstructions === "string"
      ? { handoverInstructions: input.handoverInstructions.trim().slice(0, 240) }
      : {}),
    ...(nextAutoPause !== undefined ? { autoPauseMinutes: nextAutoPause } : {}),
    ...(nextPackagingFee !== undefined ? { defaultPackagingFeePesewas: nextPackagingFee } : {}),
    ...(nextMinOrder !== undefined ? { minOrderPesewas: nextMinOrder } : {}),
    ...(nextRepeatChime !== undefined ? { repeatChimeSeconds: nextRepeatChime } : {}),
    ...(typeof input.payoutAlertsEnabled === "boolean"
      ? { payoutAlertsEnabled: input.payoutAlertsEnabled }
      : {}),
    ...(typeof input.lowRatingAlertsEnabled === "boolean"
      ? { lowRatingAlertsEnabled: input.lowRatingAlertsEnabled }
      : {}),
    ...(nextReceiptMode !== undefined ? { compactReceiptMode: nextReceiptMode } : {}),
    ...(typeof input.bannerUrl === "string" ? { bannerUrl: input.bannerUrl.trim() } : {}),
    ...(typeof input.logoUrl === "string" ? { logoUrl: input.logoUrl.trim() } : {}),
    ...(typeof input.hygieneCertUrl === "string"
      ? { hygieneCertUrl: input.hygieneCertUrl.trim() }
      : {}),
    ...(nextStaff !== undefined ? { staffMembers: nextStaff } : {}),
    ...(input.payoutFrequency === "daily" || input.payoutFrequency === "weekly"
      ? {
          payoutFrequency: input.payoutFrequency,
          payoutCycleAnchorIso:
            input.payoutFrequency === "weekly"
              ? prev.payoutFrequency === "weekly" && prev.payoutCycleAnchorIso
                ? prev.payoutCycleAnchorIso
                : new Date().toISOString()
              : null,
        }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  db.vendorKitchenControls[caller.account.id] = updated;
  appendAudit(
    db,
    caller.account.vendorProfile?.shopName || caller.account.fullName || "Vendor",
    caller.account.id,
    "Kitchen controls updated",
    `Prep ${updated.prepMinutes}m · Payout ${updated.payoutFrequency ?? "daily"} · ${updated.holidayMode ? "Holiday" : updated.ordersPaused ? "Paused" : updated.busyMode ? "Busy" : "Open"} · Cap ${updated.maxPlatesPerBatch ?? "Unlimited"}.`,
  );
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);
  return updated;
}

export async function toggleVendorSoldOutItem(
  token: string | null | undefined,
  input: { itemId: string; soldOut: boolean },
): Promise<VendorKitchenControlState> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "vendor" || !caller.account) {
    throw new Error("Sign in as a Vendor to toggle dish availability.");
  }
  const cleanId = (input.itemId || "").trim();
  if (!cleanId) throw new Error("Invalid menu item.");
  const db = readOpsDb();
  const prev = db.vendorKitchenControls[caller.account.id] ?? {
    prepMinutes: 25,
    ordersPaused: false,
    maxPlatesPerBatch: null,
    soldOutItemIds: [],
    cutoffReminderMinutes: 15,
  };
  const set = new Set(prev.soldOutItemIds);
  if (input.soldOut) set.add(cleanId);
  else set.delete(cleanId);

  const updated: VendorKitchenControlState = {
    ...prev,
    soldOutItemIds: Array.from(set),
    updatedAt: new Date().toISOString(),
  };
  db.vendorKitchenControls[caller.account.id] = updated;
  writeOpsDb(db);
  return updated;
}

export async function adminEditVendor(
  token: string | null | undefined,
  input: {
    vendorId: string;
    shopName?: string;
    ownerName?: string;
    phone?: string;
    cuisine?: string;
    shopAddress?: string;
    momoNumber?: string;
    momoNetwork?: MomoNetwork;
    commissionBps?: number;
    payoutMode?: VendorPayoutMode;
    status?: "active" | "paused" | "pending";
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const cleanId = input.vendorId.trim();
  if (!cleanId) throw new Error("Vendor ID is required.");

  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  let updatedCommissionBps: number | null = null;
  if (
    typeof input.commissionBps === "number" &&
    Number.isFinite(input.commissionBps) &&
    input.commissionBps >= 0 &&
    input.commissionBps <= 5000
  ) {
    updatedCommissionBps = Math.round(input.commissionBps);
    db.vendorRatesBps[cleanId] = updatedCommissionBps;
    await recalculateVendorUnpaidOrdersCommission(db, cleanId, updatedCommissionBps);
  }
  if (input.payoutMode) {
    db.vendorPayoutModes[cleanId] = normalizeVendorPayoutMode(input.payoutMode);
  }
  if (input.status) {
    db.partnerStatuses[cleanId] = input.status;
  }

  await adminUpdateAccountInStore(cleanId, {
    ...(input.ownerName !== undefined ? { fullName: input.ownerName } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
    vendorProfile: {
      ...(input.shopName !== undefined ? { shopName: input.shopName.trim().slice(0, 120) } : {}),
      ...(input.cuisine !== undefined ? { cuisine: input.cuisine.trim().slice(0, 80) } : {}),
      ...(input.shopAddress !== undefined
        ? { shopAddress: input.shopAddress.trim().slice(0, 220) }
        : {}),
      ...(input.momoNumber !== undefined
        ? { momoNumber: input.momoNumber.trim().slice(0, 32) }
        : {}),
      ...(input.momoNetwork ? { momoNetwork: input.momoNetwork } : {}),
      ...(input.payoutMode ? { payoutMode: normalizeVendorPayoutMode(input.payoutMode) } : {}),
    },
  });

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const vendorPatch: Database["public"]["Tables"]["vendors"]["Update"] = {};
    if (input.shopName?.trim()) vendorPatch["name"] = input.shopName.trim().slice(0, 120);
    if (input.cuisine?.trim()) vendorPatch["cuisine"] = input.cuisine.trim().slice(0, 80);
    if (updatedCommissionBps !== null) {
      vendorPatch["commission_bps"] = updatedCommissionBps;
    }
    if (input.status) vendorPatch["is_open"] = input.status === "active";
    if (Object.keys(vendorPatch).length > 0) {
      await supabase.from("vendors").update(vendorPatch).eq("id", cleanId);
    }
  }

  appendAudit(
    db,
    "Admin",
    cleanId,
    "Vendor edited",
    `Updated vendor profile${input.shopName ? ` (${input.shopName.trim()})` : ""}.`,
  );
  writeOpsDb(db);
  return { ok: true };
}

export async function adminEditCourier(
  token: string | null | undefined,
  input: {
    courierId: string;
    fullName?: string;
    phone?: string;
    preferredZone?: string;
    vehicleType?: "bicycle" | "motorbike" | "foot" | "walking";
    plateNumber?: string;
    status?: "active" | "pending" | "suspended";
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const cleanId = input.courierId.trim();
  if (!cleanId) throw new Error("Courier ID is required.");

  const normalizedVehicleType: "bicycle" | "motorbike" | "foot" | undefined =
    input.vehicleType === "walking" ? "foot" : input.vehicleType;

  const db = readOpsDb();
  const cleanPhone = input.phone?.trim()
    ? normalizeGhanaPhone(input.phone.trim())
    : input.phone !== undefined
      ? ""
      : undefined;

  const extra = db.extraCouriers.find((c) => c.id === cleanId);
  if (extra) {
    if (input.fullName?.trim()) extra.fullName = input.fullName.trim().slice(0, 120);
    if (cleanPhone !== undefined) extra.phone = cleanPhone;
    if (input.preferredZone?.trim()) extra.preferredZone = input.preferredZone.trim().slice(0, 120);
    if (normalizedVehicleType) extra.vehicleType = normalizedVehicleType;
    if (input.plateNumber !== undefined) extra.plateNumber = input.plateNumber.trim().slice(0, 40);
    if (input.status) extra.status = input.status;
    extra.updatedAt = new Date().toISOString();
  } else {
    await adminUpdateAccountInStore(cleanId, {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(cleanPhone !== undefined ? { phone: cleanPhone } : {}),
      courierProfile: {
        ...(input.preferredZone !== undefined
          ? { preferredZone: input.preferredZone.trim().slice(0, 120) }
          : {}),
        ...(normalizedVehicleType ? { vehicleType: normalizedVehicleType } : {}),
        ...(input.plateNumber !== undefined
          ? { plateNumber: input.plateNumber.trim().slice(0, 40) }
          : {}),
      },
    });
  }

  if (input.status) {
    db.partnerStatuses[cleanId] = input.status;
  }

  appendAudit(
    db,
    "Admin",
    cleanId,
    "Courier edited",
    `Updated courier details${input.fullName ? ` (${input.fullName.trim()})` : ""}.`,
  );
  writeOpsDb(db);
  return { ok: true };
}

export async function adminDeleteCourier(
  token: string | null | undefined,
  courierId: string,
): Promise<{ ok: true }> {
  requireAdmin(token);
  const cleanId = courierId.trim();
  if (!cleanId) throw new Error("Courier ID is required.");

  const db = readOpsDb();
  db.extraCouriers = db.extraCouriers.filter((c) => c.id !== cleanId);
  db.partnerStatuses[cleanId] = "suspended";
  if (db.settings.backupCourierId === cleanId) {
    db.settings.backupCourierId = "";
    db.settings.backupCourierName = "";
    db.settings.backupCourierPhone = "";
  }
  await deidentifyAccountInStore(cleanId);
  appendAudit(db, "Admin", cleanId, "Courier removed", "Removed courier from dispatch roster.");
  writeOpsDb(db);
  return { ok: true };
}

export async function adminEditCustomer(
  token: string | null | undefined,
  input: {
    customerId: string;
    fullName?: string;
    phone?: string;
    email?: string;
    defaultDropPoint?: string;
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const cleanId = input.customerId.trim();
  if (!cleanId) throw new Error("Customer ID is required.");

  const cleanPhone = input.phone?.trim()
    ? normalizeGhanaPhone(input.phone.trim())
    : input.phone !== undefined
      ? ""
      : undefined;

  const updated = await adminUpdateAccountInStore(cleanId, {
    ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
    ...(cleanPhone !== undefined ? { phone: cleanPhone } : {}),
    ...(input.email !== undefined ? { email: input.email } : {}),
    ...(input.defaultDropPoint !== undefined
      ? {
          customerPreferences: {
            defaultDropPoint: input.defaultDropPoint.trim().slice(0, 160),
          },
        }
      : {}),
  });
  if (!updated) throw new Error("Customer account not found.");

  const db = readOpsDb();
  appendAudit(db, "Admin", cleanId, "Customer edited", `Updated ${updated.fullName}.`);
  writeOpsDb(db);
  return { ok: true };
}

export async function adminDeleteCustomer(
  token: string | null | undefined,
  customerId: string,
): Promise<{ ok: true }> {
  requireAdmin(token);
  const cleanId = customerId.trim();
  if (!cleanId) throw new Error("Customer ID is required.");
  const removed = await deidentifyAccountInStore(cleanId);
  if (!removed) throw new Error("Customer account not found.");
  const db = readOpsDb();
  appendAudit(db, "Admin", cleanId, "Customer removed", "Account de-identified by Admin.");
  writeOpsDb(db);
  return { ok: true };
}

export function adminEditPromoCode(
  token: string | null | undefined,
  input: {
    id: string;
    discountType?: "flat" | "percent";
    value?: number;
    minOrderPesewas?: number;
    maxUses?: number;
    active?: boolean;
  },
): PromoCodeRecord[] {
  requireAdmin(token);
  const db = readOpsDb();
  const target = db.promoCodes.find((p) => p.id === input.id);
  if (!target) throw new Error("Promo code not found.");
  if (input.discountType === "flat" || input.discountType === "percent") {
    target.discountType = input.discountType;
  }
  if (typeof input.value === "number" && Number.isFinite(input.value) && input.value > 0) {
    target.value =
      target.discountType === "percent"
        ? Math.min(80, Math.max(1, Math.round(input.value)))
        : Math.max(50, Math.round(input.value));
  }
  if (
    typeof input.minOrderPesewas === "number" &&
    Number.isFinite(input.minOrderPesewas) &&
    input.minOrderPesewas >= 0
  ) {
    target.minOrderPesewas = Math.round(input.minOrderPesewas);
  }
  if (typeof input.maxUses === "number" && Number.isFinite(input.maxUses) && input.maxUses >= 0) {
    target.maxUses = Math.round(input.maxUses);
  }
  if (typeof input.active === "boolean") {
    target.active = input.active;
  }
  appendAudit(db, "Admin", target.code, "Promo edited", `Updated ${target.code}.`);
  writeOpsDb(db);
  return db.promoCodes;
}

export function adminDeletePromoCode(
  token: string | null | undefined,
  id: string,
): PromoCodeRecord[] {
  requireAdmin(token);
  const db = readOpsDb();
  const target = db.promoCodes.find((p) => p.id === id);
  if (!target) throw new Error("Promo code not found.");
  db.promoCodes = db.promoCodes.filter((p) => p.id !== id);
  appendAudit(db, "Admin", target.code, "Promo deleted", `Deleted promo ${target.code}.`);
  writeOpsDb(db);
  return db.promoCodes;
}

export function adminDeleteIncident(
  token: string | null | undefined,
  incidentId: string,
): OpsIncident[] {
  requireAdmin(token);
  const db = readOpsDb();
  const target = db.incidents.find((i) => i.id === incidentId);
  if (!target) throw new Error("Incident not found.");
  db.incidents = db.incidents.filter((i) => i.id !== incidentId);
  appendAudit(db, "Admin", target.ticket, "Incident deleted", target.summary);
  writeOpsDb(db);
  return db.incidents;
}

export async function adminDeleteSupportTicket(
  token: string | null | undefined,
  ticketId: string,
): Promise<{ ok: true; deletedTicketNumber: string }> {
  requireAdmin(token);
  const res = await deleteSupportTicketAdmin(token, ticketId);
  const db = readOpsDb();
  appendAudit(db, "Admin", res.deletedTicketNumber, "Support ticket deleted", "Removed by Admin.");
  writeOpsDb(db);
  return res;
}

export function adminDeleteFinancialAdjustment(
  token: string | null | undefined,
  adjustmentId: string,
): FinancialAdjustment[] {
  requireAdmin(token);
  const db = readOpsDb();
  const target = db.financialAdjustments.find((a) => a.id === adjustmentId);
  if (!target) throw new Error("Adjustment not found.");
  db.financialAdjustments = db.financialAdjustments.filter((a) => a.id !== adjustmentId);
  appendAudit(
    db,
    "Admin",
    target.targetName,
    "Adjustment deleted",
    `${target.kind} ${target.amountPesewas}p removed.`,
  );
  writeOpsDb(db);
  return db.financialAdjustments;
}

export async function adminManageBlueGatePickup(
  token: string | null | undefined,
  input: {
    pickupId: string;
    action: "update" | "delete";
    status?: import("./ops-types").BlueGatePickupStatus;
    assignedCourierId?: string | null;
    deliveryDestination?: string;
    itemDescription?: string;
  },
): Promise<{ ok: true }> {
  requireAdmin(token);
  const db = readOpsDb();
  const pickup = db.blueGatePickups.find((p) => p.id === input.pickupId);
  if (!pickup) throw new Error("Blue Gate booking not found.");

  if (input.action === "delete") {
    db.blueGatePickups = db.blueGatePickups.filter((p) => p.id !== input.pickupId);
    appendAudit(db, "Admin", pickup.bookingNumber, "Blue Gate deleted", pickup.itemDescription);
    writeOpsDb(db);
    return { ok: true };
  }

  if (pickup.status === "cancelled" && input.status && input.status !== "cancelled") {
    throw new Error("Cancelled bookings are final and cannot be reopened.");
  }

  if (input.status) pickup.status = input.status;
  if (input.deliveryDestination?.trim()) {
    pickup.deliveryDestination = input.deliveryDestination.trim().slice(0, 160);
  }
  if (input.itemDescription?.trim()) {
    pickup.itemDescription = input.itemDescription.trim().slice(0, 160);
  }
  if (input.assignedCourierId !== undefined) {
    if (!input.assignedCourierId) {
      pickup.assignedCourierId = null;
      pickup.assignedCourierName = null;
      pickup.assignedCourierPhone = null;
    } else {
      const accounts = await listRegisteredAccountsInternal();
      const courier = getMergedCouriers(db, accounts).find((c) => c.id === input.assignedCourierId);
      if (courier) {
        pickup.assignedCourierId = courier.id;
        pickup.assignedCourierName = courier.fullName;
        pickup.assignedCourierPhone = courier.phone;
      }
    }
  }
  pickup.updatedAt = new Date().toISOString();
  appendAudit(db, "Admin", pickup.bookingNumber, "Blue Gate updated", `Status: ${pickup.status}`);
  writeOpsDb(db);
  return { ok: true };
}

export async function updateCourierBondAlertThreshold(
  token: string | null | undefined,
  input: { thresholdPesewas: number },
): Promise<{ lowBondAlertThresholdPesewas: number }> {
  const caller = await getAccountFromToken(token);
  if (!caller || caller.role !== "courier" || !caller.account) {
    throw new Error("Sign in as a Courier to update your Security Bond alert level.");
  }
  const safeThreshold = Math.max(
    0,
    Math.min(50_000, Math.round(Number(input.thresholdPesewas) || 0)),
  );
  const db = readOpsDb();
  const sec = getCourierSecurityRecord(db, caller.account.id);
  db.courierSecurity[caller.account.id] = {
    ...sec,
    lowBondAlertThresholdPesewas: safeThreshold,
  };
  writeOpsDb(db);
  return { lowBondAlertThresholdPesewas: safeThreshold };
}

function buildCustomerWalletResponse(db: OpsDatabase, accountId: string): CustomerWalletSummary {
  const pendingDeposits = Object.entries(db.pendingCustomerWalletTopups)
    .filter(([, entry]) => entry.accountId === accountId)
    .sort(([, a], [, b]) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5)
    .map(([reference, entry]) => ({
      reference,
      amountPesewas: entry.amountPesewas,
      createdAt: entry.createdAt,
    }));
  const summary = summarizeCustomerWallet({
    accountId,
    storedBalancePesewas: db.customerWallets[accountId] ?? 0,
    transactions: db.customerWalletTransactions,
    pendingTopups: pendingDeposits,
  });
  return {
    ...summary,
    onlineDepositConfigured: isMoolreConfigured(),
  };
}

export async function getCustomerWallet(
  token: string | null | undefined,
): Promise<CustomerWalletSummary> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to view your Chopify Wallet.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  return buildCustomerWalletResponse(db, caller.account.id);
}

export async function initiateCustomerWalletDeposit(
  token: string | null | undefined,
  input: { amountPesewas: number; customerEmail?: string },
): Promise<{ reference: string; checkoutUrl: string; amountPesewas: number }> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to deposit funds into your Chopify Wallet.");
  }
  const validation = validateCustomerWalletDeposit(input.amountPesewas);
  if (!validation.ok) {
    throw new Error(validation.reason);
  }
  if (!isMoolreConfigured()) {
    throw new Error("Online deposits are temporarily unavailable. Please try again later.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);

  const accountEmail =
    input.customerEmail?.trim().toLowerCase() ||
    caller.account.email?.trim().toLowerCase() ||
    (await resolveCustomerEmailForOrder(caller.account));
  const checkout = await createMoolreCheckout({
    accountId: caller.account.id,
    purpose: "customer_wallet",
    amountPesewas: validation.amountPesewas,
    customerName: caller.account.fullName || "Chopify Customer",
    customerEmail: accountEmail,
    returnPath: "/wallet",
    narration: "Chopify Wallet deposit",
  });
  const nowIso = new Date().toISOString();
  db.pendingCustomerWalletTopups[checkout.reference] = {
    provider: "moolre",
    accountId: caller.account.id,
    amountPesewas: validation.amountPesewas,
    createdAt: nowIso,
  };
  appendAudit(
    db,
    caller.account.fullName || "Customer",
    checkout.reference,
    "Chopify Wallet deposit initiated",
    `GH¢${(validation.amountPesewas / 100).toFixed(2)} deposit checkout opened.`,
  );
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);
  return {
    reference: checkout.reference,
    checkoutUrl: checkout.checkoutUrl,
    amountPesewas: validation.amountPesewas,
  };
}

export async function verifyCustomerWalletDeposit(
  token: string | null | undefined,
  input: { reference: string },
): Promise<{
  ok: boolean;
  status: "success" | "pending" | "failed";
  credited: boolean;
  duplicate: boolean;
  amountPesewas: number;
  wallet: CustomerWalletSummary;
  message: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to verify your Chopify Wallet deposit.");
  }
  const cleanRef = (input.reference ?? "").trim();
  if (!cleanRef || cleanRef.length < 6 || cleanRef.length > 80) {
    throw new Error("Invalid deposit reference.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const accountId = caller.account.id;
  const existingTx = db.customerWalletTransactions.find(
    (tx) => tx.accountId === accountId && tx.type === "deposit" && tx.reference === cleanRef,
  );
  if (existingTx) {
    return {
      ok: true,
      status: "success",
      credited: false,
      duplicate: true,
      amountPesewas: existingTx.amountPesewas,
      wallet: buildCustomerWalletResponse(db, accountId),
      message: `GH¢${(existingTx.amountPesewas / 100).toFixed(2)} is already in your Chopify Wallet.`,
    };
  }

  const pending = db.pendingCustomerWalletTopups[cleanRef];
  if (pending && pending.accountId !== accountId) {
    throw new Error("This deposit reference belongs to a different account.");
  }

  const verified = await verifyMoolreTransaction(cleanRef);
  if (verified.status === "pending") {
    return {
      ok: false,
      status: "pending",
      credited: false,
      duplicate: false,
      amountPesewas: pending?.amountPesewas ?? verified.amountPesewas ?? 0,
      wallet: buildCustomerWalletResponse(db, accountId),
      message: "Your deposit is still being confirmed. Tap Verify again in a moment.",
    };
  }
  if (verified.status === "failed") {
    if (pending) {
      delete db.pendingCustomerWalletTopups[cleanRef];
      writeOpsDb(db);
      await persistOpsSnapshotSupabaseAsync(db);
    }
    return {
      ok: false,
      status: "failed",
      credited: false,
      duplicate: false,
      amountPesewas: pending?.amountPesewas ?? 0,
      wallet: buildCustomerWalletResponse(db, accountId),
      message: "This deposit was not completed. No funds were charged.",
    };
  }

  const amountPesewas =
    verified.amountPesewas && verified.amountPesewas > 0
      ? Math.round(verified.amountPesewas)
      : (pending?.amountPesewas ?? 0);
  if (amountPesewas <= 0) {
    throw new Error("Unable to confirm deposit amount. Contact support with your receipt.");
  }

  const nowIso = new Date().toISOString();
  const credit = applyCustomerWalletDeposit({
    currentBalancePesewas: db.customerWallets[accountId] ?? 0,
    existingTransactions: db.customerWalletTransactions,
    accountId,
    amountPesewas,
    reference: cleanRef,
    description: "Chopify Wallet deposit",
    nowIso,
    idFactory: () => `cwtx-${randomUUID()}`,
  });
  if (!credit.ok) throw new Error(credit.reason);
  db.customerWallets[accountId] = credit.nextBalancePesewas;
  if (!credit.duplicate) {
    db.customerWalletTransactions.unshift(credit.transaction);
    if (db.customerWalletTransactions.length > 2000) {
      db.customerWalletTransactions = db.customerWalletTransactions.slice(0, 2000);
    }
  }
  delete db.pendingCustomerWalletTopups[cleanRef];
  appendAudit(
    db,
    caller.account.fullName || "Customer",
    cleanRef,
    "Chopify Wallet credited",
    `GH¢${(amountPesewas / 100).toFixed(2)} deposited into Chopify Wallet.`,
  );
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);
  return {
    ok: true,
    status: "success",
    credited: !credit.duplicate,
    duplicate: credit.duplicate,
    amountPesewas,
    wallet: buildCustomerWalletResponse(db, accountId),
    message: `GH¢${(amountPesewas / 100).toFixed(2)} added to your Chopify Wallet.`,
  };
}

export async function settleCustomerWalletDepositFromWebhook(input: {
  reference: string;
  amountPesewas?: number | null;
}): Promise<{ ok: boolean; credited: boolean; duplicate: boolean }> {
  const cleanRef = (input.reference ?? "").trim();
  if (!cleanRef) return { ok: false, credited: false, duplicate: false };
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const pending = db.pendingCustomerWalletTopups[cleanRef];
  if (!pending) {
    const existing = db.customerWalletTransactions.find(
      (tx) => tx.type === "deposit" && tx.reference === cleanRef,
    );
    return { ok: Boolean(existing), credited: false, duplicate: Boolean(existing) };
  }
  const amountPesewas =
    typeof input.amountPesewas === "number" && input.amountPesewas > 0
      ? Math.round(input.amountPesewas)
      : pending.amountPesewas;
  const nowIso = new Date().toISOString();
  const credit = applyCustomerWalletDeposit({
    currentBalancePesewas: db.customerWallets[pending.accountId] ?? 0,
    existingTransactions: db.customerWalletTransactions,
    accountId: pending.accountId,
    amountPesewas,
    reference: cleanRef,
    description: "Chopify Wallet deposit",
    nowIso,
    idFactory: () => `cwtx-${randomUUID()}`,
  });
  if (!credit.ok) return { ok: false, credited: false, duplicate: false };
  db.customerWallets[pending.accountId] = credit.nextBalancePesewas;
  if (!credit.duplicate) {
    db.customerWalletTransactions.unshift(credit.transaction);
    if (db.customerWalletTransactions.length > 2000) {
      db.customerWalletTransactions = db.customerWalletTransactions.slice(0, 2000);
    }
  }
  delete db.pendingCustomerWalletTopups[cleanRef];
  appendAudit(
    db,
    "Payment Webhook",
    cleanRef,
    "Chopify Wallet credited",
    `GH¢${(amountPesewas / 100).toFixed(2)} credited to customer wallet.`,
  );
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);
  return { ok: true, credited: !credit.duplicate, duplicate: credit.duplicate };
}

export async function payOrderWithCustomerWallet(
  token: string | null | undefined,
  input: { orderId: string },
): Promise<{ order: ConnectedOrder; wallet: CustomerWalletSummary }> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to pay with your Chopify Wallet.");
  }
  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  await loadLiveOrders(db);
  const order = db.orders.find((candidate) => candidate.id === input.orderId);
  if (!order) {
    throw new Error("Order not found.");
  }
  if (order.customerAccountId && order.customerAccountId !== caller.account.id) {
    throw new Error("You can only pay for your own order.");
  }
  if (order.momoConfirmed && order.status !== "awaiting_payment") {
    return {
      order,
      wallet: buildCustomerWalletResponse(db, caller.account.id),
    };
  }
  if (order.status === "cancelled" || order.status === "delivered") {
    throw new Error("This order can no longer be paid.");
  }
  if (order.isCustomOrder && order.customQuoteStatus === "pending_vendor") {
    throw new Error("Wait for the kitchen to send your custom order price quote first.");
  }

  const expectedUpdatedAt = order.updatedAt ?? order.createdAt;
  const nowIso = new Date().toISOString();
  if (
    order.isCustomOrder &&
    order.customQuoteStatus === "quoted" &&
    typeof order.customQuotePesewas === "number" &&
    order.customQuotePesewas > 0
  ) {
    order.foodTotalPesewas = Math.round(order.customQuotePesewas);
    order.customQuoteStatus = "approved";
    order.customQuoteUpdatedAt = nowIso;
  }

  const foodPayable = Math.max(
    0,
    order.foodTotalPesewas - (order.discountPesewas ?? 0) - (order.referralCreditUsedPesewas ?? 0),
  );
  const totalChargePesewas = foodPayable + order.deliveryFeePesewas;
  const debitRes = applyCustomerWalletDebit({
    currentBalancePesewas: db.customerWallets[caller.account.id] ?? 0,
    existingTransactions: db.customerWalletTransactions,
    accountId: caller.account.id,
    amountPesewas: totalChargePesewas,
    reference: order.orderNumber,
    type: "order_payment",
    description: `Order ${order.orderNumber} · ${order.vendorName} (food + delivery)`,
    nowIso,
    idFactory: () => `cwtx-${randomUUID()}`,
  });
  if (!debitRes.ok) {
    throw new Error(debitRes.reason);
  }
  db.customerWallets[caller.account.id] = debitRes.nextBalancePesewas;
  if (debitRes.transaction) {
    db.customerWalletTransactions.unshift(debitRes.transaction);
    if (db.customerWalletTransactions.length > 2000) {
      db.customerWalletTransactions = db.customerWalletTransactions.slice(0, 2000);
    }
  }

  const walletRef = `WALLET-${order.orderNumber}`;
  order.paymentMode = "momo";
  order.paymentProvider = "wallet";
  order.momoConfirmed = true;
  order.vendorCashSettled = true;
  order.korapayPaidAt = nowIso;
  order.korapayReference = walletRef;
  order.commissionDeductedAtSource = true;
  order.deliveryFeePrepaid = true;
  order.deliveryFeePaymentMode = "moolre";
  order.deliveryFeePayoutStatus = "unpaid";
  if ((order.footCourierGrossPesewas ?? 0) > 0) {
    order.footCourierPayoutStatus = "unpaid";
  }
  if (order.status === "awaiting_payment") {
    order.status = "placed";
  }
  order.updatedAt = nowIso;

  const rateBps = order.commissionBpsSnapshot ?? db.vendorRatesBps[order.vendorId] ?? 800;
  const walletCredit = creditVendorWalletForKorapayOrderLocal(
    db,
    order,
    nowIso,
    rateBps,
    walletRef,
    computeNextDaySettlementIso(nowIso),
  );
  order.commissionPesewas = walletCredit.commissionPesewas;
  order.vendorNetPesewas = walletCredit.vendorNetPesewas;
  order.settlesAt = walletCredit.settlesAt;

  appendAudit(
    db,
    caller.account.fullName || "Customer",
    order.orderNumber,
    "Order paid via Chopify Wallet",
    `GH¢${(totalChargePesewas / 100).toFixed(2)} debited from Chopify Wallet (food + delivery).`,
  );
  writeOpsDb(db);
  await Promise.all([
    persistLiveOrderAfterServerSettlement(order, expectedUpdatedAt),
    persistOpsSnapshotSupabaseAsync(db),
  ]);

  const accounts = await listRegisteredAccountsInternal();
  const vendor = getMergedVendors(db, accounts).find((v) => v.id === order.vendorId);
  const itemsSummary = order.items.map((item) => `${item.quantity}x ${item.name}`).join(", ");
  if (vendor?.phone) {
    const vendorOrderUrl = buildWhatsappActionUrl(
      resolvePublicAppUrl(),
      `/vendor?order=${encodeURIComponent(order.orderNumber)}`,
    );
    const smsMessage = `Chopify: Paid order ${order.orderNumber} for ${order.vendorName}. ${itemsSummary}. Food total GH¢${(order.foodTotalPesewas / 100).toFixed(2)} (Paid via Chopify Wallet). Open Vendor Portal to accept and prepare.`;
    void sendNotifySmsBatch({
      recipients: [vendor.phone],
      message: smsMessage,
      whatsappMessage: formatBrandedWhatsappMessage({
        recipientName: order.vendorName,
        body: `order ${order.orderNumber} is paid and ready for your kitchen queue.`,
        fields: [
          { label: "Customer", value: order.customerName },
          { label: "Items", value: itemsSummary },
          { label: "Payment", value: "Paid via Chopify Wallet" },
          { label: "Drop Point", value: order.dropPoint },
        ],
        actionLabel: "Accept order",
        actionUrl: vendorOrderUrl,
      }),
      preferWhatsapp: true,
      senderId: db.settings.notifySenderId,
    });
  }
  if (vendor?.id) {
    void sendWebPushToAccount(
      vendor.id,
      buildVendorOrderAlertPushPayload({
        orderNumber: order.orderNumber,
        stage: "new",
        itemsSummary,
        foodTotalPesewas: order.foodTotalPesewas,
        customerName: order.customerName,
        paidLabel: "Paid (Wallet)",
      }),
    );
  }
  if (order.customerAccountId) {
    void sendWebPushToAccount(
      order.customerAccountId,
      buildOrderTrackingPushPayload({
        orderNumber: order.orderNumber,
        stage: "placed",
        vendorName: order.vendorName,
        dropPoint: order.dropPoint,
        handoverCode: order.handoverCode,
      }),
    );
  }

  return {
    order,
    wallet: buildCustomerWalletResponse(db, caller.account.id),
  };
}

export async function withdrawCustomerWallet(
  token: string | null | undefined,
  input: { amountPesewas: number; momoNumber: string; momoNetwork: MomoNetwork },
): Promise<{
  ok: boolean;
  status: "completed" | "pending";
  reference: string;
  amountPesewas: number;
  wallet: CustomerWalletSummary;
  message: string;
}> {
  const caller = await getAccountFromToken(token);
  if (!caller || !caller.account) {
    throw new Error("Sign in to withdraw from your Chopify Wallet.");
  }

  const db = readOpsDb();
  await hydrateOpsSnapshotSupabase(db);
  const accountId = caller.account.id;
  const currentBalance = Math.max(0, Math.round(db.customerWallets[accountId] ?? 0));

  const validation = validateCustomerWalletWithdrawal(input.amountPesewas, currentBalance);
  if (!validation.ok) {
    throw new Error(validation.reason);
  }

  const receiverLocalMomo = normalizeGhanaMomoForMoolre(input.momoNumber);
  const normalizedMomo = normalizeGhanaPhone(input.momoNumber);
  if (!receiverLocalMomo || !normalizedMomo || normalizedMomo.length < 13) {
    throw new Error("Enter a valid 10-digit Ghana Mobile Money number (e.g. 024 000 0000).");
  }
  const network = normalizeMomoNetwork(input.momoNetwork);
  if (!network) {
    throw new Error("Choose MTN MoMo, Telecel Cash, or AirtelTigo Money.");
  }
  const networkLabel =
    network === "mtn" ? "MTN MoMo" : network === "telecel" ? "Telecel Cash" : "AirtelTigo Money";

  const nowIso = new Date().toISOString();
  const reference = `CWDR${randomUUID().replace(/-/g, "").toUpperCase().slice(0, 18)}`;

  // Debit wallet first so concurrent withdrawal calls cannot double-spend
  const debitRes = applyCustomerWalletDebit({
    currentBalancePesewas: currentBalance,
    existingTransactions: db.customerWalletTransactions,
    accountId,
    amountPesewas: validation.amountPesewas,
    reference,
    type: "withdrawal",
    status: "pending",
    description: `Withdrawal to ${networkLabel} (${receiverLocalMomo})`,
    nowIso,
    idFactory: () => `cwtx-${randomUUID()}`,
  });
  if (!debitRes.ok) {
    throw new Error(debitRes.reason);
  }

  db.customerWallets[accountId] = debitRes.nextBalancePesewas;
  db.customerWalletTransactions.unshift(debitRes.transaction);
  if (db.customerWalletTransactions.length > 2000) {
    db.customerWalletTransactions = db.customerWalletTransactions.slice(0, 2000);
  }
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);

  if (isMoolreAutoPayoutsEnabled()) {
    const res = await disburseMoolreMobileMoney({
      reference,
      amountPesewas: validation.amountPesewas,
      mobileNumber: receiverLocalMomo,
      network,
      customerName: caller.account.fullName || "Chopify Customer",
      customerEmail: caller.account.email || "payouts@chopify.shop",
      narration: `Chopify Wallet withdrawal (${reference})`,
    });

    const txEntry = db.customerWalletTransactions.find((tx) => tx.id === debitRes.transaction.id);

    if (res.ok) {
      const completed = res.status === "success" || res.status === "paid";
      if (txEntry) {
        txEntry.status = completed ? "completed" : "pending";
      }
      appendAudit(
        db,
        caller.account.fullName || "Customer",
        reference,
        completed ? "Chopify Wallet withdrawal paid" : "Chopify Wallet withdrawal processing",
        `GH¢${(validation.amountPesewas / 100).toFixed(2)} to ${networkLabel} ${receiverLocalMomo}.`,
      );
      writeOpsDb(db);
      await persistOpsSnapshotSupabaseAsync(db);
      return {
        ok: true,
        status: completed ? "completed" : "pending",
        reference,
        amountPesewas: validation.amountPesewas,
        wallet: buildCustomerWalletResponse(db, accountId),
        message: completed
          ? `GH¢${(validation.amountPesewas / 100).toFixed(2)} sent to ${networkLabel} (${receiverLocalMomo})!`
          : `Withdrawal of GH¢${(validation.amountPesewas / 100).toFixed(2)} is processing to ${networkLabel} (${receiverLocalMomo}).`,
      };
    }

    // Transfer failed — mark failed and refund immediately so balance is never lost
    if (txEntry) {
      txEntry.status = "failed";
    }
    const refundRes = applyCustomerWalletRefund({
      currentBalancePesewas: db.customerWallets[accountId] ?? 0,
      existingTransactions: db.customerWalletTransactions,
      accountId,
      amountPesewas: validation.amountPesewas,
      reference,
      description: `Refund · failed withdrawal (${reference})`,
      nowIso: new Date().toISOString(),
      idFactory: () => `cwtx-${randomUUID()}`,
    });
    if (refundRes.ok && !refundRes.duplicate) {
      db.customerWallets[accountId] = refundRes.nextBalancePesewas;
      db.customerWalletTransactions.unshift(refundRes.transaction);
    }
    appendAudit(
      db,
      caller.account.fullName || "Customer",
      reference,
      "Chopify Wallet withdrawal failed & refunded",
      `GH¢${(validation.amountPesewas / 100).toFixed(2)} refunded after payout failure.`,
    );
    writeOpsDb(db);
    await persistOpsSnapshotSupabaseAsync(db);
    throw new Error(
      "Could not complete the Mobile Money withdrawal right now. Your balance has been refunded automatically.",
    );
  }

  // Instant payouts not enabled: queue pending withdrawal and email admin ops
  const adminEmail =
    db.settings.adminNotificationEmail?.trim() ||
    process.env["ADMIN_EMAIL"]?.trim() ||
    "ops@chopify.shop";
  appendAudit(
    db,
    caller.account.fullName || "Customer",
    reference,
    "Chopify Wallet withdrawal requested",
    `GH¢${(validation.amountPesewas / 100).toFixed(2)} requested to ${networkLabel} ${receiverLocalMomo}.`,
  );
  writeOpsDb(db);
  await persistOpsSnapshotSupabaseAsync(db);

  void sendTransactionalEmail({
    to: adminEmail,
    subject: `[Chopify] Wallet withdrawal request · GH¢${(validation.amountPesewas / 100).toFixed(2)}`,
    html: `<p><strong>Customer:</strong> ${escapeTicketHtml(caller.account.fullName || "Customer")} (${escapeTicketHtml(caller.account.email || caller.account.phone || accountId)})</p>
<p><strong>Amount:</strong> GH¢${(validation.amountPesewas / 100).toFixed(2)}</p>
<p><strong>Destination:</strong> ${escapeTicketHtml(networkLabel)} · ${escapeTicketHtml(receiverLocalMomo)}</p>
<p><strong>Reference:</strong> ${escapeTicketHtml(reference)}</p>`,
    text: `Customer ${caller.account.fullName || "Customer"} requested a Chopify Wallet withdrawal of GH¢${(validation.amountPesewas / 100).toFixed(2)} to ${networkLabel} ${receiverLocalMomo} (Ref: ${reference}).`,
  }).catch(() => undefined);

  return {
    ok: true,
    status: "pending",
    reference,
    amountPesewas: validation.amountPesewas,
    wallet: buildCustomerWalletResponse(db, accountId),
    message: `Withdrawal request for GH¢${(validation.amountPesewas / 100).toFixed(2)} submitted to ${networkLabel} (${receiverLocalMomo}).`,
  };
}
