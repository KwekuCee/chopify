/**
 * Pure integer-pesewa helpers for:
 *  - Courier Moolre earnings withdrawal (0 service charge deduction, 1% MoMo transfer fee)
 *  - Courier earnings breakdown & daily goal tracking
 *  - Courier pickup checklist defaults & quick message templates
 *  - Vendor kitchen prep tickets grouped by dish
 *  - Vendor top-dish & repeat-customer insights
 *  - Vendor Moolre payout reconciliation rows
 */

import {
  DEFAULT_COURIER_COMMISSION_BPS,
  EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  clampCourierCommissionBps,
  computeCourierBondCommissionPesewas,
  getGhanaEodWindowStatus,
  isOrderUnlockedForEodWithdrawal,
} from "./two-tier-dispatch";

export const COURIER_WITHDRAWAL_MOMO_FEE_BPS = 0; // 0% — 20% platform fee is deducted from Security Bond
export const MIN_COURIER_PAYOUT_PESEWAS = 100; // GH¢1.00
export const DEFAULT_COURIER_DAILY_GOAL_PESEWAS = 5000; // GH¢50.00
export const DEFAULT_COURIER_SERVICE_CHARGE_PER_DROP_PESEWAS = 150; // legacy fallback

export const COURIER_PICKUP_CHECKLIST_ITEMS = [
  { key: "sealed_bag", label: "Sealed bag intact" },
  { key: "cutlery", label: "Cutlery & napkins" },
  { key: "drinks", label: "Drinks / water packed" },
  { key: "sauces", label: "Sauces & stew sealed" },
] as const;

export const COURIER_INCIDENT_TYPES = [
  { id: "kitchen_late", label: "Kitchen running late" },
  { id: "traffic_delay", label: "Traffic delay" },
  { id: "wrong_drop_location", label: "Wrong drop location" },
] as const;

export const COURIER_QUICK_TEMPLATES = [
  "I'm at the gate",
  "Arriving in 3 minutes",
  "Please come down with your PIN",
  "Picked up your order from the kitchen",
] as const;

export type CourierWithdrawalFeeBreakdown = {
  grossPesewas: number;
  serviceChargeDeductedPesewas: number; // Always 0 — 20% platform fee is deducted from Security Bond
  transferFeeBps: number;
  transferFeePesewas: number;
  netPayoutPesewas: number;
};

export function computeCourierWithdrawalFeeAndNet(
  grossPesewas: number,
  feeBps: number = COURIER_WITHDRAWAL_MOMO_FEE_BPS,
): CourierWithdrawalFeeBreakdown {
  const safeGross = Math.max(0, Math.round(Number.isFinite(grossPesewas) ? grossPesewas : 0));
  const safeBps = Math.max(0, Math.min(1000, Math.round(Number.isFinite(feeBps) ? feeBps : 0)));
  if (safeGross === 0) {
    return {
      grossPesewas: 0,
      serviceChargeDeductedPesewas: 0,
      transferFeeBps: safeBps,
      transferFeePesewas: 0,
      netPayoutPesewas: 0,
    };
  }
  const transferFeePesewas = Math.round((safeGross * safeBps) / 10_000);
  const netPayoutPesewas = Math.max(0, safeGross - transferFeePesewas);
  return {
    grossPesewas: safeGross,
    serviceChargeDeductedPesewas: 0,
    transferFeeBps: safeBps,
    transferFeePesewas,
    netPayoutPesewas,
  };
}

export type MinimalCourierOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  vendorName: string;
  customerPhone?: string | undefined;
  customerAccountId?: string | null | undefined;
  assignedCourierId: string | null;
  status: string;
  foodTotalPesewas: number;
  deliveryFeePesewas: number;
  paymentMode?: string | undefined;
  paymentProvider?: string | undefined;
  momoConfirmed?: boolean | undefined;
  deliveryFeePrepaid?: boolean | undefined;
  deliveryFeePaymentMode?: "moolre" | "cash_on_delivery" | string | undefined;
  deliveryFeePayoutStatus?: "unpaid" | "processing" | "paid" | "failed" | string | undefined;
  footCourierId?: string | null | undefined;
  footCourierPayoutStatus?: "unpaid" | "processing" | "paid" | "failed" | string | undefined;
  outsideRiderGrossPesewas?: number | undefined;
  footCourierGrossPesewas?: number | undefined;
  courierCommissionBpsSnapshot?: number | undefined;
  vendorCashSettled?: boolean | undefined;
  createdAt: string;
  deliveredAt?: string | undefined;
  updatedAt?: string | undefined;
};

export type MinimalCourierTip = {
  id: string;
  orderId: string;
  orderNumber: string;
  courierAccountId: string;
  amountPesewas: number;
  status: string;
  paidAt?: string | null | undefined;
  createdAt: string;
};

export type MinimalCourierLedgerEntry = {
  amountPesewas: number;
  entryType?: string | undefined;
  createdAt: string;
};

export type MinimalCourierPayout = {
  id: string;
  courierAccountId: string;
  grossPesewas: number;
  transferFeePesewas: number;
  netPayoutPesewas: number;
  status: string;
  createdAt: string;
};

export type CourierWithdrawableSummary = {
  eligibleOrderIds: string[];
  eligibleOrderNumbers: string[];
  eligibleDeliveryFeesPesewas: number;
  eligibleTipIds: string[];
  eligibleTipsPesewas: number;
  pendingInProgressDeliveryFeesPesewas: number;
  escrowInProgressPesewas: number;
  earnedTodayLockedUntilEodPesewas: number;
  courierCommissionBps: number;
  platformCommissionPesewas: number; // Deducted from Security Bond per completed drop
  bondCommissionDeductedPesewas: number;
  grossWithdrawablePesewas: number;
  serviceChargeDeductedPesewas: number; // Always 0 at withdrawal (already deducted from Security Bond)
  transferFeeBps: number;
  transferFeePesewas: number;
  netWithdrawablePesewas: number;
  canWithdraw: boolean;
  eodUnlockedForToday: boolean;
  eodStatusLabel: string;
  totalAlreadyPaidPesewas: number;
  totalProcessingPesewas: number;
};

export function isOrderDeliveryFeePrepaid(order: MinimalCourierOrder): boolean {
  return (
    (order.deliveryFeePrepaid === true || order.deliveryFeePaymentMode === "moolre") &&
    (order.paymentProvider === "korapay" || order.paymentProvider === "moolre") &&
    order.momoConfirmed === true
  );
}

/**
 * Resolves the exact gross delivery share (in integer pesewas) earned by a given courier
 * on an order — supporting both Outside Motorcycle Riders (Leg 1 / Direct) and Institutional
 * On-Foot Couriers (Leg 2).
 */
export function resolveCourierOrderGrossSharePesewas(
  order: MinimalCourierOrder,
  courierId: string,
): { grossPesewas: number; payoutStatus: string | undefined; role: "rider" | "foot" | "none" } {
  if (!courierId) return { grossPesewas: 0, payoutStatus: undefined, role: "none" };
  const isRider = order.assignedCourierId === courierId;
  const isFoot = Boolean(order.footCourierId && order.footCourierId === courierId);
  if (isRider && isFoot) {
    const riderGross =
      typeof order.outsideRiderGrossPesewas === "number" &&
      Number.isFinite(order.outsideRiderGrossPesewas)
        ? Math.max(0, Math.round(order.outsideRiderGrossPesewas))
        : 0;
    const footGross =
      typeof order.footCourierGrossPesewas === "number" &&
      Number.isFinite(order.footCourierGrossPesewas)
        ? Math.max(0, Math.round(order.footCourierGrossPesewas))
        : 0;
    const combined =
      riderGross + footGross > 0
        ? riderGross + footGross
        : Math.max(0, Math.round(order.deliveryFeePesewas));
    return {
      grossPesewas: combined,
      payoutStatus: order.deliveryFeePayoutStatus,
      role: "rider",
    };
  }
  if (isFoot) {
    const gross =
      typeof order.footCourierGrossPesewas === "number" &&
      Number.isFinite(order.footCourierGrossPesewas)
        ? Math.max(0, Math.round(order.footCourierGrossPesewas))
        : 0;
    return {
      grossPesewas: gross,
      payoutStatus: order.footCourierPayoutStatus,
      role: "foot",
    };
  }
  if (isRider) {
    const gross =
      typeof order.outsideRiderGrossPesewas === "number" &&
      Number.isFinite(order.outsideRiderGrossPesewas)
        ? Math.max(0, Math.round(order.outsideRiderGrossPesewas))
        : Math.max(0, Math.round(order.deliveryFeePesewas));
    return {
      grossPesewas: gross,
      payoutStatus: order.deliveryFeePayoutStatus,
      role: "rider",
    };
  }
  return { grossPesewas: 0, payoutStatus: undefined, role: "none" };
}

export function isOrderEligibleForCourierWithdrawal(
  order: MinimalCourierOrder,
  courierId: string,
  options?: { enforceEodCutoff?: boolean; nowIso?: string; unlockHourGhana?: number },
): boolean {
  const share = resolveCourierOrderGrossSharePesewas(order, courierId);
  if (share.role === "none" || share.grossPesewas <= 0) return false;
  if (order.status !== "delivered") return false;
  if (!isOrderDeliveryFeePrepaid(order)) return false;
  if (share.payoutStatus === "paid" || share.payoutStatus === "processing") {
    return false;
  }
  if (options?.enforceEodCutoff) {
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
  return true;
}

export function computeCourierWithdrawableSummary(params: {
  orders: MinimalCourierOrder[];
  tips: MinimalCourierTip[];
  courierId: string;
  payouts?: MinimalCourierPayout[];
  courierCommissionBps?: number;
  enforceEodCutoff?: boolean;
  nowIso?: string;
  unlockHourGhana?: number;
}): CourierWithdrawableSummary {
  const {
    orders,
    tips,
    courierId,
    payouts = [],
    courierCommissionBps = DEFAULT_COURIER_COMMISSION_BPS,
    enforceEodCutoff = true,
    nowIso = new Date().toISOString(),
    unlockHourGhana = EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  } = params;

  const safeCommissionBps = clampCourierCommissionBps(courierCommissionBps);
  const eodStatus = getGhanaEodWindowStatus(nowIso, unlockHourGhana);

  const eligibleOrders = orders.filter((o) =>
    isOrderEligibleForCourierWithdrawal(o, courierId, {
      enforceEodCutoff,
      nowIso,
      unlockHourGhana,
    }),
  );

  let eligibleDeliveryFeesPesewas = 0;
  let platformCommissionPesewas = 0;

  for (const o of eligibleOrders) {
    const share = resolveCourierOrderGrossSharePesewas(o, courierId);
    const bps =
      typeof o.courierCommissionBpsSnapshot === "number" &&
      Number.isFinite(o.courierCommissionBpsSnapshot)
        ? clampCourierCommissionBps(o.courierCommissionBpsSnapshot)
        : safeCommissionBps;
    eligibleDeliveryFeesPesewas += share.grossPesewas;
    platformCommissionPesewas += Math.round((share.grossPesewas * bps) / 10_000);
  }

  // Completed orders locked until the daily 6:00 PM – 12:00 AM Ghana withdrawal window opens
  let earnedTodayLockedUntilEodPesewas = 0;
  if (enforceEodCutoff) {
    for (const o of orders) {
      const share = resolveCourierOrderGrossSharePesewas(o, courierId);
      if (share.role === "none" || share.grossPesewas <= 0) continue;
      if (o.status !== "delivered" || !isOrderDeliveryFeePrepaid(o)) continue;
      if (share.payoutStatus === "paid" || share.payoutStatus === "processing") continue;
      const completedAt = o.deliveredAt || o.updatedAt || o.createdAt;
      if (!isOrderUnlockedForEodWithdrawal(completedAt, nowIso, unlockHourGhana)) {
        // Full delivery fee is withdrawable once the 6 PM window opens (20% was already deducted from Security Bond)
        earnedTodayLockedUntilEodPesewas += share.grossPesewas;
      }
    }
    for (const t of tips) {
      if (t.courierAccountId !== courierId || t.status !== "paid_pending_payout") continue;
      const amt = Math.max(0, Math.round(t.amountPesewas));
      if (amt <= 0) continue;
      if (!isOrderUnlockedForEodWithdrawal(t.paidAt || t.createdAt, nowIso, unlockHourGhana)) {
        earnedTodayLockedUntilEodPesewas += amt;
      }
    }
  }

  // Active in-progress Moolre orders held in escrow until delivery is completed
  let pendingInProgressDeliveryFeesPesewas = 0;
  for (const o of orders) {
    const share = resolveCourierOrderGrossSharePesewas(o, courierId);
    if (share.role === "none" || share.grossPesewas <= 0) continue;
    if (o.status === "delivered" || o.status === "cancelled") continue;
    if (!isOrderDeliveryFeePrepaid(o) || share.payoutStatus === "paid") continue;
    pendingInProgressDeliveryFeesPesewas += share.grossPesewas;
  }

  const eligibleTips = tips.filter(
    (t) =>
      t.courierAccountId === courierId &&
      t.status === "paid_pending_payout" &&
      Math.round(t.amountPesewas) > 0 &&
      (!enforceEodCutoff ||
        isOrderUnlockedForEodWithdrawal(t.paidAt || t.createdAt, nowIso, unlockHourGhana)),
  );
  const eligibleTipsPesewas = eligibleTips.reduce(
    (sum, t) => sum + Math.max(0, Math.round(t.amountPesewas)),
    0,
  );

  // 20% platform commission is already deducted from the courier's Security Bond per delivery,
  // and MoMo withdrawal fee is 0% — so couriers withdraw 100% of their earned delivery fees + tips.
  const grossWithdrawablePesewas = eligibleDeliveryFeesPesewas + eligibleTipsPesewas;
  const feeBreakdown = computeCourierWithdrawalFeeAndNet(grossWithdrawablePesewas, 0);

  let totalAlreadyPaidPesewas = 0;
  let totalProcessingPesewas = 0;
  for (const p of payouts) {
    if (p.courierAccountId !== courierId) continue;
    if (p.status === "paid") totalAlreadyPaidPesewas += Math.max(0, Math.round(p.netPayoutPesewas));
    if (p.status === "requested" || p.status === "processing") {
      totalProcessingPesewas += Math.max(0, Math.round(p.netPayoutPesewas));
    }
  }

  return {
    eligibleOrderIds: eligibleOrders.map((o) => o.id),
    eligibleOrderNumbers: eligibleOrders.map((o) => o.orderNumber),
    eligibleDeliveryFeesPesewas,
    eligibleTipIds: eligibleTips.map((t) => t.id),
    eligibleTipsPesewas,
    pendingInProgressDeliveryFeesPesewas,
    escrowInProgressPesewas: pendingInProgressDeliveryFeesPesewas,
    earnedTodayLockedUntilEodPesewas,
    courierCommissionBps: safeCommissionBps,
    platformCommissionPesewas,
    bondCommissionDeductedPesewas: platformCommissionPesewas,
    grossWithdrawablePesewas,
    serviceChargeDeductedPesewas: 0,
    transferFeeBps: feeBreakdown.transferFeeBps,
    transferFeePesewas: feeBreakdown.transferFeePesewas,
    netWithdrawablePesewas: feeBreakdown.netPayoutPesewas,
    canWithdraw:
      (!enforceEodCutoff || eodStatus.isOpenForToday) &&
      feeBreakdown.netPayoutPesewas >= MIN_COURIER_PAYOUT_PESEWAS,
    eodUnlockedForToday: eodStatus.isOpenForToday,
    eodStatusLabel: eodStatus.label,
    totalAlreadyPaidPesewas,
    totalProcessingPesewas,
  };
}

function getGhanaDayStartMs(isoOrMs: string | number): number {
  const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return NaN;
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export type CourierEarningsPeriodMetrics = {
  dropsCount: number;
  deliveryFeesPesewas: number;
  tipsPesewas: number;
  serviceChargesPesewas: number;
  netTakeHomePesewas: number;
};

export type CourierEarningsBreakdown = {
  today: CourierEarningsPeriodMetrics;
  week: CourierEarningsPeriodMetrics;
  cashOnHandOwedToVendorsPesewas: number;
  unsettledCashVendorCount: number;
  dailyGoalPesewas: number;
  dailyGoalProgressPct: number;
};

export function computeCourierEarningsBreakdown(params: {
  orders: MinimalCourierOrder[];
  tips: MinimalCourierTip[];
  ledger?: MinimalCourierLedgerEntry[];
  courierId: string;
  courierCommissionBps?: number;
  serviceChargePerDropPesewas?: number;
  dailyGoalPesewas?: number;
  nowIso?: string;
}): CourierEarningsBreakdown {
  const {
    orders,
    tips,
    ledger = [],
    courierId,
    courierCommissionBps,
    serviceChargePerDropPesewas,
    dailyGoalPesewas = DEFAULT_COURIER_DAILY_GOAL_PESEWAS,
    nowIso = new Date().toISOString(),
  } = params;

  const refDayStart = getGhanaDayStartMs(nowIso);
  const weekStart = refDayStart - 6 * 24 * 60 * 60 * 1000;
  const effectiveCommissionBps = clampCourierCommissionBps(
    courierCommissionBps ?? DEFAULT_COURIER_COMMISSION_BPS,
  );

  const delivered = orders.filter(
    (o) =>
      o.status === "delivered" &&
      (o.assignedCourierId === courierId || o.footCourierId === courierId),
  );

  const calcPeriod = (isInWindow: (iso: string) => boolean): CourierEarningsPeriodMetrics => {
    const matchingOrders = delivered.filter((o) =>
      isInWindow(o.deliveredAt || o.updatedAt || o.createdAt),
    );
    const deliveryFeesPesewas = matchingOrders.reduce(
      (sum, o) => sum + resolveCourierOrderGrossSharePesewas(o, courierId).grossPesewas,
      0,
    );
    const tipsPesewas = tips
      .filter(
        (t) =>
          t.courierAccountId === courierId &&
          (t.status === "paid_pending_payout" || t.status === "disbursed") &&
          isInWindow(t.paidAt || t.createdAt),
      )
      .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPesewas)), 0);

    const ledgerCharges = ledger
      .filter(
        (entry) =>
          entry.amountPesewas < 0 &&
          (entry.entryType === "delivery_fee" ||
            entry.entryType === "delivery_settle" ||
            entry.entryType === "service_charge_deducted") &&
          isInWindow(entry.createdAt),
      )
      .reduce((sum, entry) => sum + Math.abs(Math.round(entry.amountPesewas)), 0);

    const fallbackCharges =
      typeof serviceChargePerDropPesewas === "number" &&
      Number.isFinite(serviceChargePerDropPesewas) &&
      courierCommissionBps === undefined
        ? matchingOrders.length * Math.max(0, Math.round(serviceChargePerDropPesewas))
        : matchingOrders.reduce((sum, o) => {
            const share = resolveCourierOrderGrossSharePesewas(o, courierId).grossPesewas;
            const bps =
              typeof o.courierCommissionBpsSnapshot === "number" &&
              Number.isFinite(o.courierCommissionBpsSnapshot)
                ? clampCourierCommissionBps(o.courierCommissionBpsSnapshot)
                : effectiveCommissionBps;
            return sum + computeCourierBondCommissionPesewas(share, bps);
          }, 0);

    const serviceChargesPesewas = ledgerCharges > 0 ? ledgerCharges : fallbackCharges;

    return {
      dropsCount: matchingOrders.length,
      deliveryFeesPesewas,
      tipsPesewas,
      serviceChargesPesewas,
      netTakeHomePesewas: deliveryFeesPesewas + tipsPesewas - serviceChargesPesewas,
    };
  };

  const today = calcPeriod((iso) => getGhanaDayStartMs(iso) === refDayStart);
  const week = calcPeriod((iso) => {
    const d = getGhanaDayStartMs(iso);
    return Number.isFinite(d) && d >= weekStart && d <= refDayStart;
  });

  const unsettledCashOrders = orders.filter(
    (o) =>
      o.assignedCourierId === courierId &&
      o.paymentMode === "cash" &&
      o.status !== "cancelled" &&
      o.vendorCashSettled !== true,
  );
  const cashOnHandOwedToVendorsPesewas = unsettledCashOrders.reduce(
    (sum, o) => sum + Math.max(0, Math.round(o.foodTotalPesewas)),
    0,
  );
  const unsettledCashVendorCount = new Set(unsettledCashOrders.map((o) => o.vendorId)).size;

  const safeGoal = Math.max(100, Math.round(dailyGoalPesewas));
  const rawPct = Math.round((Math.max(0, today.netTakeHomePesewas) / safeGoal) * 100);

  return {
    today,
    week,
    cashOnHandOwedToVendorsPesewas,
    unsettledCashVendorCount,
    dailyGoalPesewas: safeGoal,
    dailyGoalProgressPct: Math.max(0, Math.min(100, rawPct)),
  };
}

// ---------------------------------------------------------------------------
// Vendor Helpers: Prep tickets, Insights, Payout Reconciliation
// ---------------------------------------------------------------------------

export type MinimalVendorOrderItem = {
  menuItemId?: string | undefined;
  name: string;
  quantity: number;
  pricePesewas?: number | undefined;
};

export type MinimalVendorOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  customerAccountId?: string | null | undefined;
  customerPhone?: string | undefined;
  customerName?: string | undefined;
  items: MinimalVendorOrderItem[];
  foodTotalPesewas: number;
  commissionBpsSnapshot?: number | undefined;
  paymentProvider?: string | undefined;
  paymentMode?: string | undefined;
  momoConfirmed?: boolean | undefined;
  vendorPayoutStatus?: string | undefined;
  vendorPayoutReference?: string | undefined;
  status: string;
  createdAt: string;
};

export type VendorPrepTicketDish = {
  name: string;
  totalQuantity: number;
  orderNumbers: string[];
};

export type VendorPrepTicketSummary = {
  activeOrderCount: number;
  totalPlates: number;
  dishes: VendorPrepTicketDish[];
  formattedText: string;
};

export function buildVendorPrepTicketSummary(
  orders: MinimalVendorOrder[],
  vendorName = "Kitchen",
): VendorPrepTicketSummary {
  const prepOrders = orders.filter((o) =>
    ["new", "pending_vendor", "confirmed", "preparing", "accepted"].includes(o.status),
  );
  const byDish = new Map<
    string,
    { name: string; totalQuantity: number; orderNumbers: Set<string> }
  >();
  let totalPlates = 0;

  for (const order of prepOrders) {
    for (const item of order.items ?? []) {
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      const cleanName = (item.name || "Lunch plate").trim();
      const key = cleanName.toLowerCase();
      totalPlates += qty;
      const existing = byDish.get(key);
      if (existing) {
        existing.totalQuantity += qty;
        existing.orderNumbers.add(order.orderNumber);
      } else {
        byDish.set(key, {
          name: cleanName,
          totalQuantity: qty,
          orderNumbers: new Set([order.orderNumber]),
        });
      }
    }
  }

  const dishes: VendorPrepTicketDish[] = Array.from(byDish.values())
    .map((entry) => ({
      name: entry.name,
      totalQuantity: entry.totalQuantity,
      orderNumbers: Array.from(entry.orderNumbers),
    }))
    .sort((a, b) => b.totalQuantity - a.totalQuantity || a.name.localeCompare(b.name));

  const lines = [
    `${vendorName} — Kitchen Prep Ticket`,
    `${prepOrders.length} active order(s) · ${totalPlates} plate(s)`,
    "────────────────────────",
    ...dishes.map((d) => `${d.totalQuantity}× ${d.name} (${d.orderNumbers.join(", ")})`),
  ];

  return {
    activeOrderCount: prepOrders.length,
    totalPlates,
    dishes,
    formattedText: lines.join("\n"),
  };
}

export type VendorInsightsSummary = {
  topDishes: Array<{
    name: string;
    menuItemId: string;
    quantitySold: number;
    revenuePesewas: number;
    avgRating: number | null;
    ratingCount: number;
  }>;
  busiestDays: Array<{ day: string; ordersCount: number }>;
  cancellationRatePct: number;
  repeatCustomerCount: number;
  totalCustomersCount: number;
  totalCompletedOrders: number;
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function computeVendorInsights(params: {
  orders: MinimalVendorOrder[];
  dishRatings?: Array<{ menuItemId: string; rating: number }>;
}): VendorInsightsSummary {
  const { orders, dishRatings = [] } = params;
  const totalOrders = orders.length;
  const cancelledOrders = orders.filter((o) => o.status === "cancelled").length;
  const activeOrDone = orders.filter((o) => o.status !== "cancelled");
  const totalCompletedOrders = orders.filter((o) => o.status === "delivered").length;

  const ratingBuckets = new Map<string, { sum: number; count: number }>();
  for (const r of dishRatings) {
    if (!r.menuItemId || !Number.isFinite(r.rating) || r.rating < 1 || r.rating > 5) continue;
    const prev = ratingBuckets.get(r.menuItemId) ?? { sum: 0, count: 0 };
    ratingBuckets.set(r.menuItemId, { sum: prev.sum + r.rating, count: prev.count + 1 });
  }

  const dishStats = new Map<
    string,
    { name: string; menuItemId: string; quantitySold: number; revenuePesewas: number }
  >();
  const dayCounts = new Map<string, number>();
  const customerOrderCounts = new Map<string, number>();

  for (const order of activeOrDone) {
    const custKey = (
      order.customerAccountId ||
      order.customerPhone ||
      order.customerName ||
      ""
    ).trim();
    if (custKey) {
      customerOrderCounts.set(custKey, (customerOrderCounts.get(custKey) ?? 0) + 1);
    }

    const ms = Date.parse(order.createdAt);
    if (Number.isFinite(ms)) {
      const label = WEEKDAY_LABELS[new Date(ms).getUTCDay()] ?? "Mon";
      dayCounts.set(label, (dayCounts.get(label) ?? 0) + 1);
    }

    for (const item of order.items ?? []) {
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      const cleanName = (item.name || "Lunch plate").trim();
      const key = item.menuItemId || cleanName.toLowerCase();
      const price = Math.max(0, Math.round(Number(item.pricePesewas) || 0));
      const prev = dishStats.get(key);
      if (prev) {
        prev.quantitySold += qty;
        prev.revenuePesewas += qty * price;
      } else {
        dishStats.set(key, {
          name: cleanName,
          menuItemId: item.menuItemId || "",
          quantitySold: qty,
          revenuePesewas: qty * price,
        });
      }
    }
  }

  const topDishes = Array.from(dishStats.values())
    .map((d) => {
      const r = d.menuItemId ? ratingBuckets.get(d.menuItemId) : undefined;
      return {
        ...d,
        avgRating: r ? Math.round((r.sum / r.count) * 10) / 10 : null,
        ratingCount: r?.count ?? 0,
      };
    })
    .sort((a, b) => b.quantitySold - a.quantitySold || b.revenuePesewas - a.revenuePesewas)
    .slice(0, 6);

  const busiestDays = Array.from(dayCounts.entries())
    .map(([day, ordersCount]) => ({ day, ordersCount }))
    .sort((a, b) => b.ordersCount - a.ordersCount);

  let repeatCustomerCount = 0;
  for (const count of customerOrderCounts.values()) {
    if (count >= 2) repeatCustomerCount += 1;
  }

  const cancellationRatePct =
    totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 1000) / 10 : 0;

  return {
    topDishes,
    busiestDays,
    cancellationRatePct,
    repeatCustomerCount,
    totalCustomersCount: customerOrderCounts.size,
    totalCompletedOrders,
  };
}

export type VendorReconciliationRow = {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  status: string;
  grossFoodPesewas: number;
  commissionPesewas: number;
  refundPesewas: number;
  netVendorPesewas: number;
  payoutStatus: string;
  payoutReference: string;
};

export function buildVendorReconciliationRows(params: {
  orders: MinimalVendorOrder[];
  defaultCommissionBps?: number;
}): {
  rows: VendorReconciliationRow[];
  totals: {
    grossFoodPesewas: number;
    commissionPesewas: number;
    refundPesewas: number;
    netVendorPesewas: number;
  };
} {
  const { orders, defaultCommissionBps = 800 } = params;
  const safeDefaultBps = Math.max(0, Math.min(10_000, Math.round(defaultCommissionBps)));

  const moolreOrders = orders
    .filter((o) => o.paymentProvider === "korapay" || o.paymentProvider === "moolre")
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  let totalGross = 0;
  let totalCommission = 0;
  let totalRefund = 0;
  let totalNet = 0;

  const rows: VendorReconciliationRow[] = moolreOrders.map((o) => {
    const gross = Math.max(0, Math.round(o.foodTotalPesewas));
    const bps =
      typeof o.commissionBpsSnapshot === "number" && Number.isFinite(o.commissionBpsSnapshot)
        ? o.commissionBpsSnapshot
        : safeDefaultBps;
    const isCancelled = o.status === "cancelled";
    const refund = isCancelled && o.momoConfirmed ? gross : 0;
    const commission = isCancelled ? 0 : Math.round((gross * bps) / 10_000);
    const net = isCancelled ? 0 : Math.max(0, gross - commission);

    if (o.momoConfirmed) {
      totalGross += gross;
      totalCommission += commission;
      totalRefund += refund;
      totalNet += net;
    }

    return {
      orderId: o.id,
      orderNumber: o.orderNumber,
      createdAt: o.createdAt,
      status: o.status,
      grossFoodPesewas: gross,
      commissionPesewas: commission,
      refundPesewas: refund,
      netVendorPesewas: net,
      payoutStatus: isCancelled
        ? "refunded"
        : !o.momoConfirmed
          ? "awaiting_payment"
          : o.vendorPayoutStatus || "withdrawable",
      payoutReference: o.vendorPayoutReference || "—",
    };
  });

  return {
    rows,
    totals: {
      grossFoodPesewas: totalGross,
      commissionPesewas: totalCommission,
      refundPesewas: totalRefund,
      netVendorPesewas: totalNet,
    },
  };
}
