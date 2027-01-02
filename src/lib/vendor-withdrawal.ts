import { DEFAULT_VENDOR_COMMISSION_BPS, computeKorapayVendorSplit } from "./money.ts";
import {
  EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
  EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  getGhanaEodWindowStatus,
  isOrderUnlockedForEodWithdrawal,
} from "./two-tier-dispatch.ts";

export type VendorWithdrawalPeriod = "daily" | "weekly" | "all";
export type VendorAutoPayoutFrequency = "daily" | "weekly";

export type VendorAutoPayoutScheduleStatus = {
  frequency: VendorAutoPayoutFrequency;
  windowOpen: boolean;
  windowLabel: string;
  scheduleSummary: string;
  nextAutoPayoutAtIso: string;
  nextAutoPayoutLabel: string;
  periodKey: string;
  isAutoPayoutDueNow: boolean;
  cycleDayNumber?: number;
  cycleTotalDays?: number;
};

export type VendorDashboardFinancials = {
  commissionBps: number;
  grossRevenuePesewas: number;
  commissionPesewas: number;
  netRevenuePesewas: number;
  readyNowPesewas: number;
  lockedUntilWindowPesewas: number;
  inEscrowPesewas: number;
  /** Exact total unpaid withdrawable/pending payout amount matching the Payouts screen. */
  totalPendingPayoutPesewas: number;
  validOrderCount: number;
  deliveredOrderCount: number;
};

export type MinimalWithdrawalOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  foodTotalPesewas: number;
  commissionBpsSnapshot?: number | undefined;
  paymentProvider?: "moolre" | "korapay" | "manual_momo" | "cash" | string | undefined;
  momoConfirmed?: boolean | undefined;
  vendorPayoutStatus?: "paid" | "processing" | "queued" | "failed" | string | undefined;
  status: string;
  createdAt: string;
  deliveredAt?: string | undefined;
  updatedAt?: string | undefined;
};

export type VendorWithdrawalBreakdown = {
  period: VendorWithdrawalPeriod;
  orderCount: number;
  orderIds: string[];
  orderNumbers: string[];
  grossFoodPesewas: number;
  commissionPesewas: number;
  netWithdrawablePesewas: number;
  escrowInProgressPesewas: number;
  earnedTodayLockedUntilEodPesewas: number;
  lockedDeliveredOrderCount?: number;
  lockedDeliveredGrossPesewas?: number;
  lockedDeliveredCommissionPesewas?: number;
  eodUnlockedForToday: boolean;
  eodStatusLabel: string;
  commissionBps: number;
};

export type VendorMoolreWithdrawalBuckets = {
  daily: VendorWithdrawalBreakdown;
  weekly: VendorWithdrawalBreakdown;
  all: VendorWithdrawalBreakdown;
  commissionBps: number;
  eodUnlockedForToday: boolean;
  eodStatusLabel: string;
};

/**
 * Returns true strictly for orders whose food total was paid & verified through
 * the Moolre gateway and has not already been paid out or locked in a transfer.
 * When `enforceEodEscrow` is enabled, funds stay in escrow until delivered and
 * unlock at 6:00 PM Ghana time (18:00 GMT) on the day of delivery.
 */
export function isOrderEligibleForMoolreWithdrawal(
  order: MinimalWithdrawalOrder,
  vendorId?: string,
  options?: { enforceEodEscrow?: boolean; nowIso?: string; unlockHourGhana?: number },
): boolean {
  if (vendorId && order.vendorId !== vendorId) return false;
  const isMoolreProvider =
    order.paymentProvider === "korapay" || order.paymentProvider === "moolre";
  if (!isMoolreProvider || order.momoConfirmed !== true) return false;
  if (order.status === "cancelled" || order.status === "awaiting_payment") return false;
  if (order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing") {
    return false;
  }
  if (options?.enforceEodEscrow) {
    if (order.status !== "delivered") return false;
    const completedAt = order.deliveredAt || order.updatedAt || order.createdAt;
    if (
      !isOrderUnlockedForEodWithdrawal(
        completedAt,
        options.nowIso ?? new Date().toISOString(),
        options.unlockHourGhana ?? EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
      )
    ) {
      return false;
    }
  }
  return Math.round(order.foodTotalPesewas) > 0;
}

/**
 * Evaluates whether an order belongs to the requested withdrawal window using
 * Ghana time (Africa/Accra = UTC+0, no DST).
 */
export function isOrderInWithdrawalPeriod(
  order: Pick<MinimalWithdrawalOrder, "createdAt" | "updatedAt">,
  period: VendorWithdrawalPeriod,
  nowIso: string = new Date().toISOString(),
): boolean {
  if (period === "all") return true;
  const nowMs = Date.parse(nowIso);
  const refDate = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
  const orderMs = Date.parse(order.createdAt || order.updatedAt || "");
  if (!Number.isFinite(orderMs)) return false;
  const orderDate = new Date(orderMs);

  const refDayStart = Date.UTC(
    refDate.getUTCFullYear(),
    refDate.getUTCMonth(),
    refDate.getUTCDate(),
  );
  const orderDayStart = Date.UTC(
    orderDate.getUTCFullYear(),
    orderDate.getUTCMonth(),
    orderDate.getUTCDate(),
  );

  if (period === "daily") {
    return orderDayStart === refDayStart;
  }
  // weekly: today plus the previous 6 Ghana calendar days (7 days total)
  const sixDaysAgoStart = refDayStart - 6 * 24 * 60 * 60 * 1000;
  return orderDayStart >= sixDaysAgoStart && orderDayStart <= refDayStart;
}

/**
 * Computes the vendor's exact withdrawable integer-pesewa balance from verified
 * Moolre orders (default 8% system commission retained, 92% net withdrawable).
 */
export function computeVendorMoolreWithdrawalBreakdown(
  orders: MinimalWithdrawalOrder[],
  period: VendorWithdrawalPeriod,
  defaultCommissionBps: number = DEFAULT_VENDOR_COMMISSION_BPS,
  nowIso: string = new Date().toISOString(),
  vendorId?: string,
  options?: { enforceEodEscrow?: boolean; unlockHourGhana?: number },
): VendorWithdrawalBreakdown {
  const safeDefaultBps = Math.max(0, Math.min(10_000, Math.round(defaultCommissionBps)));
  const enforceEodEscrow = options?.enforceEodEscrow ?? false;
  const unlockHourGhana = options?.unlockHourGhana ?? EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA;
  const eodStatus = getGhanaEodWindowStatus(nowIso, unlockHourGhana);

  const eligible = orders.filter(
    (o) =>
      isOrderEligibleForMoolreWithdrawal(o, vendorId, {
        enforceEodEscrow,
        nowIso,
        unlockHourGhana,
      }) && isOrderInWithdrawalPeriod(o, period, nowIso),
  );

  let grossFoodPesewas = 0;
  let commissionPesewas = 0;
  let netWithdrawablePesewas = 0;

  for (const order of eligible) {
    const rateBps =
      typeof order.commissionBpsSnapshot === "number" &&
      Number.isFinite(order.commissionBpsSnapshot)
        ? order.commissionBpsSnapshot
        : safeDefaultBps;
    const split = computeKorapayVendorSplit(order.foodTotalPesewas, rateBps);
    grossFoodPesewas += split.grossFoodPesewas;
    commissionPesewas += split.commissionPesewas;
    netWithdrawablePesewas += split.vendorNetPesewas;
  }

  let escrowInProgressPesewas = 0;
  let earnedTodayLockedUntilEodPesewas = 0;
  let lockedDeliveredOrderCount = 0;
  let lockedDeliveredGrossPesewas = 0;
  let lockedDeliveredCommissionPesewas = 0;

  for (const order of orders) {
    if (vendorId && order.vendorId !== vendorId) continue;
    if (!isOrderInWithdrawalPeriod(order, period, nowIso)) continue;
    const isMoolreProvider =
      order.paymentProvider === "korapay" || order.paymentProvider === "moolre";
    if (!isMoolreProvider || order.momoConfirmed !== true) continue;
    if (order.status === "cancelled" || order.status === "awaiting_payment") continue;
    if (order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing") continue;

    const rateBps =
      typeof order.commissionBpsSnapshot === "number" &&
      Number.isFinite(order.commissionBpsSnapshot)
        ? order.commissionBpsSnapshot
        : safeDefaultBps;
    const split = computeKorapayVendorSplit(order.foodTotalPesewas, rateBps);

    if (order.status !== "delivered") {
      escrowInProgressPesewas += split.vendorNetPesewas;
    } else if (
      enforceEodEscrow &&
      !isOrderUnlockedForEodWithdrawal(
        order.deliveredAt || order.updatedAt || order.createdAt,
        nowIso,
        unlockHourGhana,
      )
    ) {
      earnedTodayLockedUntilEodPesewas += split.vendorNetPesewas;
      lockedDeliveredOrderCount += 1;
      lockedDeliveredGrossPesewas += split.grossFoodPesewas;
      lockedDeliveredCommissionPesewas += split.commissionPesewas;
    }
  }

  return {
    period,
    orderCount: eligible.length,
    orderIds: eligible.map((o) => o.id),
    orderNumbers: eligible.map((o) => o.orderNumber),
    grossFoodPesewas,
    commissionPesewas,
    netWithdrawablePesewas,
    escrowInProgressPesewas,
    earnedTodayLockedUntilEodPesewas,
    lockedDeliveredOrderCount,
    lockedDeliveredGrossPesewas,
    lockedDeliveredCommissionPesewas,
    eodUnlockedForToday: eodStatus.isOpenForToday,
    eodStatusLabel: eodStatus.label,
    commissionBps: safeDefaultBps,
  };
}

export function computeAllVendorWithdrawalBuckets(
  orders: MinimalWithdrawalOrder[],
  defaultCommissionBps: number = DEFAULT_VENDOR_COMMISSION_BPS,
  nowIso: string = new Date().toISOString(),
  vendorId?: string,
  options?: { enforceEodEscrow?: boolean; unlockHourGhana?: number },
): VendorMoolreWithdrawalBuckets {
  const safeDefaultBps = Math.max(0, Math.min(10_000, Math.round(defaultCommissionBps)));
  const eodStatus = getGhanaEodWindowStatus(
    nowIso,
    options?.unlockHourGhana ?? EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  );
  return {
    daily: computeVendorMoolreWithdrawalBreakdown(
      orders,
      "daily",
      safeDefaultBps,
      nowIso,
      vendorId,
      options,
    ),
    weekly: computeVendorMoolreWithdrawalBreakdown(
      orders,
      "weekly",
      safeDefaultBps,
      nowIso,
      vendorId,
      options,
    ),
    all: computeVendorMoolreWithdrawalBreakdown(
      orders,
      "all",
      safeDefaultBps,
      nowIso,
      vendorId,
      options,
    ),
    commissionBps: safeDefaultBps,
    eodUnlockedForToday: eodStatus.isOpenForToday,
    eodStatusLabel: eodStatus.label,
  };
}

export type VendorOrderExportLike = {
  orderNumber: string;
  status: string;
  customerLabel: string;
  items: Array<{ quantity: number; name: string }>;
  foodTotalPesewas: number;
  paymentMode?: string | undefined;
  paymentProvider?: string | undefined;
  momoConfirmed?: boolean | undefined;
  deliveryType?: string | undefined;
  dropPoint?: string | undefined;
  deliveryWindow?: string | undefined;
  requestedDeliveryTime?: string | undefined;
  assignedCourierName?: string | null | undefined;
  createdAt?: string | undefined;
};

export const VENDOR_FILTERED_ORDERS_CSV_HEADERS = [
  "Order #",
  "Status",
  "Customer",
  "Items",
  "Food Total (GH¢)",
  "Payment Method",
  "Payment Status",
  "Delivery Type",
  "Drop Point",
  "Window",
  "Courier",
  "Created At",
];

export function buildVendorFilteredOrdersCsvRows(
  orders: VendorOrderExportLike[],
): Array<Array<string>> {
  return orders.map((order) => {
    const itemsText = order.items.map((item) => `${item.quantity}x ${item.name}`).join("; ");
    const paymentMethod =
      order.paymentProvider === "korapay" || order.paymentProvider === "moolre"
        ? "Online MoMo"
        : order.paymentMode === "momo"
          ? "Instant MoMo"
          : "Cash";
    const paymentStatus =
      order.paymentMode === "cash"
        ? "Pay on delivery"
        : order.momoConfirmed
          ? "Paid & verified"
          : "Awaiting verification";
    const deliveryType = order.deliveryType === "office" ? "Office drop" : "Gate handover";
    const windowLabel =
      order.deliveryWindow === "outside_break"
        ? order.requestedDeliveryTime || "Outside break"
        : "Lunch break";
    const foodGhs = (Math.round(order.foodTotalPesewas || 0) / 100).toFixed(2);
    return [
      order.orderNumber,
      order.status.replaceAll("_", " "),
      order.customerLabel,
      itemsText || "Lunch order",
      foodGhs,
      paymentMethod,
      paymentStatus,
      deliveryType,
      order.dropPoint || "",
      windowLabel,
      order.assignedCourierName || "",
      order.createdAt || "",
    ];
  });
}

export type OrphanedWithdrawalOrderLike = MinimalWithdrawalOrder & {
  vendorPayoutReference?: string | undefined;
  vendorPayoutDestination?: string | undefined;
};

export type OrphanedWithdrawalGroup<T extends OrphanedWithdrawalOrderLike> = {
  reference: string;
  orders: T[];
};

/**
 * Finds vendor orders stuck in vendorPayoutStatus="processing" with a CHOPPAY*
 * reference that has no corresponding payout row in vendor_payouts and has been
 * idle longer than minAgeMs (avoiding races with active in-flight transfers).
 */
export function findOrphanedVendorWithdrawalGroups<T extends OrphanedWithdrawalOrderLike>(
  orders: T[],
  knownPayoutReferences: Set<string>,
  vendorId: string,
  nowMs: number = Date.now(),
  minAgeMs: number = 60_000,
): Array<OrphanedWithdrawalGroup<T>> {
  const groups = new Map<string, T[]>();
  for (const order of orders) {
    if (order.vendorId !== vendorId) continue;
    if (order.vendorPayoutStatus !== "processing") continue;
    const ref = (order.vendorPayoutReference || "").trim();
    if (!ref.startsWith("CHOPPAY")) continue;
    if (knownPayoutReferences.has(ref)) continue;
    const updatedMs = Date.parse(order.updatedAt || order.createdAt || "");
    if (!Number.isFinite(updatedMs) || nowMs - updatedMs < minAgeMs) continue;
    const list = groups.get(ref) ?? [];
    list.push(order);
    groups.set(ref, list);
  }
  return Array.from(groups.entries()).map(([reference, groupedOrders]) => ({
    reference,
    orders: groupedOrders,
  }));
}

function formatShortUtcDateTime(ms: number): string {
  const d = new Date(ms);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const h = d.getUTCHours();
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  const ampm = h >= 12 ? "PM" : "AM";
  return `${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}, ${h12}:00 ${ampm} GMT`;
}

/**
 * Evaluates a vendor's configured automatic payout schedule in Ghana time (UTC+0):
 * - Daily (default): automatic payout triggers at 6:00 PM GMT every day; manual
 *   withdrawals stay open from 6:00 PM to 10:00 PM GMT for any extra orders completed
 *   later in the evening (net after commission).
 * - Weekly: accumulates verified net earnings over a 7-day cycle and automatically
 *   pays out on the 7th day at 12:00 PM (noon) GMT.
 */
export function computeVendorAutoPayoutSchedule(params: {
  frequency?: VendorAutoPayoutFrequency | null;
  nowIso?: string;
  cycleAnchorIso?: string | null;
  lastAutoPayoutPeriodKey?: string | null;
  unlockHourGhana?: number;
  closeHourGhana?: number;
}): VendorAutoPayoutScheduleStatus {
  const frequency: VendorAutoPayoutFrequency = params.frequency === "weekly" ? "weekly" : "daily";
  const nowMs = Number.isFinite(Date.parse(params.nowIso ?? ""))
    ? Date.parse(params.nowIso!)
    : Date.now();
  const nowDate = new Date(nowMs);
  const unlockHour = params.unlockHourGhana ?? EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA;
  const closeHour = params.closeHourGhana ?? EOD_WITHDRAWAL_CLOSE_HOUR_GHANA;
  const eod = getGhanaEodWindowStatus(nowDate.toISOString(), unlockHour, closeHour);
  const yyyy = nowDate.getUTCFullYear();
  const mm = String(nowDate.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(nowDate.getUTCDate()).padStart(2, "0");
  const todayKey = `${yyyy}-${mm}-${dd}`;

  if (frequency === "daily") {
    const todayTriggerMs = Date.UTC(
      yyyy,
      nowDate.getUTCMonth(),
      nowDate.getUTCDate(),
      unlockHour,
      0,
      0,
      0,
    );
    const nextTriggerMs =
      nowMs >= todayTriggerMs && !eod.isOpenForToday
        ? todayTriggerMs + 24 * 60 * 60 * 1000
        : nowMs >= todayTriggerMs && params.lastAutoPayoutPeriodKey === `daily:${todayKey}`
          ? todayTriggerMs + 24 * 60 * 60 * 1000
          : todayTriggerMs;
    const periodKey = `daily:${todayKey}`;
    const isAutoPayoutDueNow =
      eod.isOpenForToday && nowMs >= todayTriggerMs && params.lastAutoPayoutPeriodKey !== periodKey;

    return {
      frequency: "daily",
      windowOpen: eod.isOpenForToday,
      windowLabel: eod.label,
      scheduleSummary: "Daily auto-payout at 6:00 PM GMT · Manual window 6:00 PM – 10:00 PM GMT",
      nextAutoPayoutAtIso: new Date(nextTriggerMs).toISOString(),
      nextAutoPayoutLabel: formatShortUtcDateTime(nextTriggerMs),
      periodKey,
      isAutoPayoutDueNow,
    };
  }

  // Weekly: 7-day cycle, auto-pays on Day 7 at 12:00 PM (noon) GMT.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const CYCLE_MS = 7 * DAY_MS;
  let anchorDayStartMs: number;
  const parsedAnchor = params.cycleAnchorIso ? Date.parse(params.cycleAnchorIso) : NaN;
  if (Number.isFinite(parsedAnchor)) {
    const a = new Date(parsedAnchor);
    anchorDayStartMs = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  } else {
    // Default cycle starts Monday 00:00 GMT so Day 7 is Sunday 12:00 PM (noon) GMT
    const utcDay = nowDate.getUTCDay(); // 0=Sun..6=Sat
    const daysSinceMonday = (utcDay + 6) % 7;
    anchorDayStartMs =
      Date.UTC(yyyy, nowDate.getUTCMonth(), nowDate.getUTCDate()) - daysSinceMonday * DAY_MS;
  }

  const todayStartMs = Date.UTC(yyyy, nowDate.getUTCMonth(), nowDate.getUTCDate());
  const elapsedCycles = Math.max(0, Math.floor((todayStartMs - anchorDayStartMs) / CYCLE_MS));
  const currentCycleStartMs = anchorDayStartMs + elapsedCycles * CYCLE_MS;
  // Day 7 is 6 full days after Day 1 start, at 12:00 PM (noon) GMT.
  const cyclePayoutTriggerMs = currentCycleStartMs + 6 * DAY_MS + 12 * 60 * 60 * 1000;
  const payoutDate = new Date(cyclePayoutTriggerMs);
  const py = payoutDate.getUTCFullYear();
  const pm = String(payoutDate.getUTCMonth() + 1).padStart(2, "0");
  const pd = String(payoutDate.getUTCDate()).padStart(2, "0");
  const periodKey = `weekly:${py}-${pm}-${pd}`;

  const daysIntoCycle = Math.min(
    7,
    Math.max(1, Math.floor((todayStartMs - currentCycleStartMs) / DAY_MS) + 1),
  );
  const alreadyDisbursedThisCycle = params.lastAutoPayoutPeriodKey === periodKey;
  const isWithinDay7Window =
    nowMs >= cyclePayoutTriggerMs && nowMs < currentCycleStartMs + CYCLE_MS;
  const isAutoPayoutDueNow = isWithinDay7Window && !alreadyDisbursedThisCycle;
  const nextAutoMs =
    nowMs >= cyclePayoutTriggerMs && alreadyDisbursedThisCycle
      ? cyclePayoutTriggerMs + CYCLE_MS
      : cyclePayoutTriggerMs;

  return {
    frequency: "weekly",
    windowOpen: eod.isOpenForToday,
    windowLabel: isAutoPayoutDueNow
      ? "Weekly auto-payout ready (Day 7 · 12:00 PM GMT)"
      : `Day ${daysIntoCycle} of 7 · Auto-pays ${formatShortUtcDateTime(nextAutoMs)}`,
    scheduleSummary: "Weekly auto-payout on Day 7 at 12:00 PM GMT (net after commission)",
    nextAutoPayoutAtIso: new Date(nextAutoMs).toISOString(),
    nextAutoPayoutLabel: formatShortUtcDateTime(nextAutoMs),
    periodKey,
    isAutoPayoutDueNow,
    cycleDayNumber: daysIntoCycle,
    cycleTotalDays: 7,
  };
}

/**
 * Single source of truth for Vendor Dashboard Revenue & Pending Payout KPIs.
 * Guarantees that the Orders page "Pending Payouts" card matches the Payouts page
 * withdrawable/pending total to the pesewa, and recalculates immediately whenever
 * Admin updates the vendor's commission percentage.
 */
export function computeVendorDashboardFinancials(params: {
  orders: MinimalWithdrawalOrder[];
  commissionBps: number;
  vendorId?: string;
  nowIso?: string;
  unlockHourGhana?: number;
  closeHourGhana?: number;
}): VendorDashboardFinancials {
  const safeRateBps = Math.max(0, Math.min(5000, Math.round(params.commissionBps)));
  const nowIso = params.nowIso ?? new Date().toISOString();
  const unlockHourGhana = params.unlockHourGhana ?? EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA;
  const closeHourGhana = params.closeHourGhana ?? EOD_WITHDRAWAL_CLOSE_HOUR_GHANA;

  const vendorOrders = params.orders.filter(
    (o) =>
      (!params.vendorId || o.vendorId === params.vendorId) &&
      o.status !== "cancelled" &&
      o.status !== "rejected" &&
      o.status !== "locked" &&
      o.status !== "awaiting_payment",
  );

  let grossRevenuePesewas = 0;
  let commissionPesewas = 0;
  let netRevenuePesewas = 0;
  let deliveredOrderCount = 0;

  let readyNowPesewas = 0;
  let lockedUntilWindowPesewas = 0;
  let inEscrowPesewas = 0;

  for (const order of vendorOrders) {
    const food = Math.max(0, Math.round(order.foodTotalPesewas || 0));
    const isPaidOut =
      order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing";
    // Already-paid orders preserve their historical commission snapshot; unpaid orders
    // immediately reflect the vendor's live commission tier!
    const effectiveRateBps =
      isPaidOut &&
      typeof order.commissionBpsSnapshot === "number" &&
      Number.isFinite(order.commissionBpsSnapshot)
        ? order.commissionBpsSnapshot
        : safeRateBps;

    const split = computeKorapayVendorSplit(food, effectiveRateBps);
    grossRevenuePesewas += split.grossFoodPesewas;
    commissionPesewas += split.commissionPesewas;
    netRevenuePesewas += split.vendorNetPesewas;
    if (order.status === "delivered") {
      deliveredOrderCount += 1;
    }

    const isVerifiedOnline =
      (order.paymentProvider === "korapay" || order.paymentProvider === "moolre") &&
      order.momoConfirmed === true;
    if (isVerifiedOnline && !isPaidOut && food > 0) {
      if (order.status !== "delivered") {
        inEscrowPesewas += split.vendorNetPesewas;
      } else if (
        isOrderUnlockedForEodWithdrawal(
          order.deliveredAt || order.updatedAt || order.createdAt,
          nowIso,
          unlockHourGhana,
          closeHourGhana,
        )
      ) {
        readyNowPesewas += split.vendorNetPesewas;
      } else {
        lockedUntilWindowPesewas += split.vendorNetPesewas;
      }
    }
  }

  return {
    commissionBps: safeRateBps,
    grossRevenuePesewas,
    commissionPesewas,
    netRevenuePesewas,
    readyNowPesewas,
    lockedUntilWindowPesewas,
    inEscrowPesewas,
    totalPendingPayoutPesewas: readyNowPesewas + lockedUntilWindowPesewas + inEscrowPesewas,
    validOrderCount: vendorOrders.length,
    deliveredOrderCount,
  };
}
