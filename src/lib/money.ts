import type { OrderPaymentProvider } from "./ops-types";

export const DELIVERY_FEE_PESEWAS = 500;
export const BREAK_WINDOW_START_MINUTES = 12 * 60; // 12:00 PM
export const BREAK_WINDOW_END_MINUTES = 13 * 60; // 1:00 PM
export const OUTSIDE_BREAK_TIER_1_PESEWAS = 800; // 1–3 deliveries outside break
export const OUTSIDE_BREAK_TIER_2_PESEWAS = 700; // 4–6 deliveries outside break
export const OUTSIDE_BREAK_TIER_3_PESEWAS = 600; // 7+ deliveries outside break
export const RIDER_SERVICE_CHARGE_PESEWAS = 150;
export const RIDER_MIN_ONLINE_PESEWAS = 1500;
export const RIDER_MIN_TOPUP_PESEWAS = 1000;
export const RIDER_CREDIT_CAP_PESEWAS = 30000;
export const RIDER_CASH_CAP_PESEWAS = 30000;
export const COURIER_REQUIRED_BOND_PESEWAS = 1500;
export const COURIER_PROBATION_DROPS_LIMIT = 3;
export const COURIER_PROBATION_MAX_ORDERS_PER_RUN = 2;
export const COURIER_PROBATION_COD_CAP_PESEWAS = 15000;

export type DeliveryWindow = "break" | "outside_break";

/**
 * Tiered per-person delivery fee for orders outside the 12:00 PM – 1:00 PM break:
 * - 1 to 3 deliveries: GH¢8.00 (800 pesewas) each
 * - 4 to 6 deliveries: GH¢7.00 (700 pesewas) each
 * - 7+ deliveries:     GH¢6.00 (600 pesewas) each
 */
export function outsideBreakDeliveryFeePesewas(outsideBreakCount: number): number {
  const count = Math.max(1, Math.floor(outsideBreakCount));
  if (count >= 7) return OUTSIDE_BREAK_TIER_3_PESEWAS;
  if (count >= 4) return OUTSIDE_BREAK_TIER_2_PESEWAS;
  return OUTSIDE_BREAK_TIER_1_PESEWAS;
}

export function isTimeInBreakWindow(timeInput: string): boolean {
  const clean = timeInput.trim().toUpperCase();
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/.exec(clean);
  if (!match) return false;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3];
  if (minutes < 0 || minutes > 59 || hours < 0 || hours > 23) return false;
  if (meridiem === "AM" && hours === 12) hours = 0;
  if (meridiem === "PM" && hours < 12) hours += 12;
  const totalMinutes = hours * 60 + minutes;
  return totalMinutes >= BREAK_WINDOW_START_MINUTES && totalMinutes <= BREAK_WINDOW_END_MINUTES;
}

export function money(pesewas: number) {
  return `GH¢${(pesewas / 100).toFixed(2)}`;
}
export function foodSubtotal(items: { price_pesewas: number; quantity: number }[]) {
  return items.reduce((sum, item) => sum + item.price_pesewas * item.quantity, 0);
}
export function refundFee(amount: number) {
  return Math.min(1500, Math.max(200, Math.round((amount * 5) / 100)));
}
export function canAcceptRun(available: number, count: number) {
  return available >= RIDER_MIN_ONLINE_PESEWAS && available >= count * RIDER_SERVICE_CHARGE_PESEWAS;
}
export function commission(food: number, bps: number) {
  return Math.round((food * bps) / 10000);
}
export function canPayCash(food: number) {
  return food <= RIDER_CASH_CAP_PESEWAS;
}
export function riderRunServiceCharge(orderCount: number) {
  return orderCount * RIDER_SERVICE_CHARGE_PESEWAS;
}
export function riderRunDeliveryCash(orderCount: number) {
  return orderCount * DELIVERY_FEE_PESEWAS;
}
export function riderNetEarnings(orderCount: number) {
  return orderCount * (DELIVERY_FEE_PESEWAS - RIDER_SERVICE_CHARGE_PESEWAS);
}

export type RiderLedgerEntryType =
  | "topup"
  | "run_reserve"
  | "delivery_settle"
  | "reserve_release"
  | "refund_debit"
  | "admin_adjustment";

export type RiderLedgerEntry = {
  id: string;
  type: RiderLedgerEntryType;
  amountPesewas: number;
  balanceAfterPesewas: number;
  referenceId: string;
  reason: string;
  createdAt: string;
};

export function computeRiderLedgerBalance(entries: Pick<RiderLedgerEntry, "amountPesewas">[]) {
  return Math.max(
    0,
    entries.reduce((sum, entry) => sum + entry.amountPesewas, 0),
  );
}

export function canAssignCodRun(cashHeldPesewas: number, incomingCodPesewas: number) {
  return cashHeldPesewas + incomingCodPesewas <= RIDER_CASH_CAP_PESEWAS;
}

export function calculateVendorStatement(
  orders: { foodTotalPesewas: number; commissionBps: number }[],
  adjustmentsPesewas = 0,
) {
  const foodSubtotalPesewas = orders.reduce((sum, o) => sum + o.foodTotalPesewas, 0);
  const grossCommissionPesewas = orders.reduce(
    (sum, o) => sum + commission(o.foodTotalPesewas, o.commissionBps),
    0,
  );
  const netDuePesewas = Math.max(0, grossCommissionPesewas + adjustmentsPesewas);
  return {
    orderCount: orders.length,
    foodSubtotalPesewas,
    grossCommissionPesewas,
    adjustmentsPesewas,
    netDuePesewas,
  };
}

export function isPriceParityWarning(oldPricePesewas: number, newPricePesewas: number) {
  if (oldPricePesewas <= 0) return false;
  return (newPricePesewas - oldPricePesewas) / oldPricePesewas > 0.1;
}

/**
 * Once a courier's refundable Security Bond has been posted/confirmed (e.g. GH¢15.00),
 * each completed delivery deducts the service charge (GH¢1.50) from the bond.
 * The courier stays eligible while the bond status is "posted" and holds at least
 * one service charge (or the required bond when the required bond is lower).
 */
export function isCourierBondEligible(
  bondStatus: string | undefined,
  bondBalancePesewas: number,
  requiredBondPesewas: number,
  serviceChargePesewas = RIDER_SERVICE_CHARGE_PESEWAS,
): boolean {
  if (requiredBondPesewas <= 0) return true;
  if (bondStatus !== "posted") return false;
  const minActive = Math.max(
    1,
    Math.min(requiredBondPesewas, Math.max(1, Math.round(serviceChargePesewas))),
  );
  return bondBalancePesewas >= minActive;
}

export function deductBondServiceCharge(
  currentBondPesewas: number,
  serviceChargePesewas = RIDER_SERVICE_CHARGE_PESEWAS,
): {
  deductedPesewas: number;
  nextBalancePesewas: number;
  depletedBelowCharge: boolean;
} {
  const charge = Math.max(0, Math.round(serviceChargePesewas));
  const current = Math.max(0, Math.round(currentBondPesewas));
  const deductedPesewas = Math.min(current, charge);
  const nextBalancePesewas = Math.max(0, current - deductedPesewas);
  return {
    deductedPesewas,
    nextBalancePesewas,
    depletedBelowCharge: charge > 0 && nextBalancePesewas < charge,
  };
}

/**
 * Gross delivery earnings collected by the courier from customers after completed deliveries.
 * The GH¢1.50 platform service charge is deducted from the Security Bond, not from these earnings.
 */
export function grossCourierDeliveryEarnings(
  deliveredOrders: Array<{ deliveryFeePesewas: number }>,
): number {
  return deliveredOrders.reduce((sum, order) => sum + Math.max(0, order.deliveryFeePesewas), 0);
}

export function isCourierEligibleForDispatchAlert(params: {
  status: string;
  phone: string;
  isOnline: boolean;
  bondEligible: boolean;
  isOfficeDelivery?: boolean;
  probationGraduated?: boolean;
}): boolean {
  if (
    params.status !== "active" ||
    !params.phone.trim() ||
    !params.isOnline ||
    !params.bondEligible
  ) {
    return false;
  }
  if (params.isOfficeDelivery && !params.probationGraduated) {
    return false;
  }
  return true;
}

export function aggregateCourierRating(
  ratings: Array<{ courierId: string; rating: number }>,
  courierId: string | null | undefined,
): { average: number | null; count: number } {
  if (!courierId) return { average: null, count: 0 };
  const matching = ratings.filter(
    (entry) => entry.courierId === courierId && entry.rating >= 1 && entry.rating <= 5,
  );
  if (matching.length === 0) return { average: null, count: 0 };
  const sum = matching.reduce((total, entry) => total + entry.rating, 0);
  return {
    average: Math.round((sum / matching.length) * 10) / 10,
    count: matching.length,
  };
}

export const DELIVERY_PROOF_MAX_DATA_URL_CHARS = 350_000;
const SAFE_PROOF_DATA_URL_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export function isSafeDeliveryProofUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > DELIVERY_PROOF_MAX_DATA_URL_CHARS) return false;
  if (trimmed.startsWith("data:")) {
    return SAFE_PROOF_DATA_URL_RE.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export type DeliveryProofValidation =
  | { ok: true; method: "pin"; cleanCode: string }
  | { ok: true; method: "photo"; photoUrl: string }
  | { ok: false; reason: "missing" | "invalid_pin_format" | "wrong_pin" | "invalid_photo" };

/**
 * Enforces proof of delivery: either the customer's exact 4-digit handover PIN
 * or a valid delivery photo URL (fallback when the customer cannot locate the PIN).
 */
export function validateDeliveryProof(params: {
  expectedCode: string;
  code?: string | null;
  photoUrl?: string | null;
}): DeliveryProofValidation {
  const rawCode = (params.code ?? "").trim();
  const cleanCode = rawCode.replace(/\D/g, "");
  const trimmedPhoto = (params.photoUrl ?? "").trim();

  if (rawCode.length > 0) {
    if (!/^\d{4}$/.test(cleanCode)) {
      return { ok: false, reason: "invalid_pin_format" };
    }
    if (cleanCode !== params.expectedCode.trim()) {
      return { ok: false, reason: "wrong_pin" };
    }
    return { ok: true, method: "pin", cleanCode };
  }

  if (trimmedPhoto.length > 0) {
    if (!isSafeDeliveryProofUrl(trimmedPhoto)) {
      return { ok: false, reason: "invalid_photo" };
    }
    return { ok: true, method: "photo", photoUrl: trimmedPhoto };
  }

  return { ok: false, reason: "missing" };
}

export type KorapayOrderChargeResolution =
  | { payable: true; chargePesewas: number; cashDueToCourierPesewas: number }
  | { payable: false; reason: string };

/**
 * Returns the customer's exact food amount payable after any single discount or credit.
 * Never reduces the vendor's gross food price used for commission or KoraPay payout splits.
 */
export function customerFoodPayablePesewas(order: {
  foodTotalPesewas: number;
  discountPesewas?: number | undefined;
  referralCreditUsedPesewas?: number | undefined;
  isCustomOrder?: boolean | undefined;
  customQuoteStatus?: string | undefined;
  customQuotePesewas?: number | undefined;
}): number {
  const baseFoodPesewas =
    order.isCustomOrder &&
    order.customQuoteStatus === "quoted" &&
    typeof order.customQuotePesewas === "number" &&
    Number.isFinite(order.customQuotePesewas)
      ? Math.round(order.customQuotePesewas)
      : Math.round(order.foodTotalPesewas);
  const totalDiscount =
    Math.max(0, Math.round(order.discountPesewas ?? 0)) +
    Math.max(0, Math.round(order.referralCreditUsedPesewas ?? 0));
  return Math.max(0, baseFoodPesewas - totalDiscount);
}

/**
 * Computes a vendor's weekly Cash / Instant MoMo commission statement with automatic
 * reimbursement offsets for any promo or referral discounts absorbed by Chopify.
 * When offsets exceed gross commission, amountDuePesewas floors at 0 and the excess is
 * surfaced as vendorCreditSurplusPesewas (owed back to the kitchen by Chopify).
 */
export function computeWeeklyCommissionOffset(
  orders: Array<{
    foodTotalPesewas: number;
    commissionBpsSnapshot?: number | undefined;
    discountPesewas?: number | undefined;
    referralCreditUsedPesewas?: number | undefined;
  }>,
  defaultCommissionBps = 800,
): {
  orderCount: number;
  foodSubtotalPesewas: number;
  grossCommissionPesewas: number;
  discountReimbursementPesewas: number;
  amountDuePesewas: number;
  vendorCreditSurplusPesewas: number;
} {
  let foodSubtotalPesewas = 0;
  let grossCommissionPesewas = 0;
  let discountReimbursementPesewas = 0;

  for (const order of orders) {
    const grossFood = Math.max(0, Math.round(order.foodTotalPesewas));
    const rate = order.commissionBpsSnapshot ?? defaultCommissionBps;
    foodSubtotalPesewas += grossFood;
    grossCommissionPesewas += Math.round((grossFood * rate) / 10_000);
    discountReimbursementPesewas +=
      Math.max(0, Math.round(order.discountPesewas ?? 0)) +
      Math.max(0, Math.round(order.referralCreditUsedPesewas ?? 0));
  }

  const netSigned = grossCommissionPesewas - discountReimbursementPesewas;
  return {
    orderCount: orders.length,
    foodSubtotalPesewas,
    grossCommissionPesewas,
    discountReimbursementPesewas,
    amountDuePesewas: Math.max(0, netSigned),
    vendorCreditSurplusPesewas: Math.max(0, -netSigned),
  };
}

/**
 * Computes the server-authoritative KoraPay checkout charge for a customer food order.
 * KoraPay collects the food subtotal only; the delivery fee remains cash to the courier.
 */
export function resolveKorapayOrderCharge(order: {
  foodTotalPesewas: number;
  deliveryFeePesewas: number;
  discountPesewas?: number;
  referralCreditUsedPesewas?: number;
  paymentMode: "momo" | "cash";
  paymentProvider?: OrderPaymentProvider;
  momoConfirmed: boolean;
  status: string;
  deliveryFeePrepaid?: boolean;
  deliveryFeePaymentMode?: "moolre" | "cash_on_delivery";
  isCustomOrder?: boolean;
  customQuoteStatus?: "pending_vendor" | "quoted" | "approved" | "declined" | string;
  customQuotePesewas?: number;
}): KorapayOrderChargeResolution {
  if (order.paymentMode === "cash" || order.paymentProvider === "cash") {
    return { payable: false, reason: "Cash-on-delivery orders are paid directly to the courier." };
  }
  if (order.momoConfirmed) {
    return { payable: false, reason: "Food payment for this order is already confirmed." };
  }
  if (["cancelled", "delivered", "locked"].includes(order.status)) {
    return { payable: false, reason: "This order can no longer be paid online." };
  }
  if (order.isCustomOrder) {
    if (order.customQuoteStatus === "pending_vendor") {
      return {
        payable: false,
        reason: "Waiting for the kitchen to send your custom order price first.",
      };
    }
    if (order.customQuoteStatus === "declined") {
      return { payable: false, reason: "This custom order quote was declined." };
    }
  }
  const foodChargePesewas = customerFoodPayablePesewas(order);
  if (!Number.isSafeInteger(foodChargePesewas) || foodChargePesewas <= 0) {
    return { payable: false, reason: "Order food total is invalid for online payment." };
  }
  const deliveryFee = Math.max(0, Math.round(order.deliveryFeePesewas));
  const includeDelivery =
    order.deliveryFeePrepaid === true || order.deliveryFeePaymentMode === "moolre";
  return {
    payable: true,
    chargePesewas: includeDelivery ? foodChargePesewas + deliveryFee : foodChargePesewas,
    cashDueToCourierPesewas: includeDelivery ? 0 : deliveryFee,
  };
}

export function aggregateVendorRating(
  ratings: Array<{ vendorId: string; rating: number }>,
  vendorId: string | null | undefined,
): { average: number | null; count: number } {
  if (!vendorId) return { average: null, count: 0 };
  const matching = ratings.filter(
    (entry) =>
      entry.vendorId === vendorId &&
      Number.isFinite(entry.rating) &&
      entry.rating >= 1 &&
      entry.rating <= 5,
  );
  if (matching.length === 0) return { average: null, count: 0 };
  const sum = matching.reduce((total, entry) => total + entry.rating, 0);
  return {
    average: Math.round((sum / matching.length) * 10) / 10,
    count: matching.length,
  };
}

export function aggregateDishRatings(
  ratings: Array<{ menuItemId: string; rating: number }>,
): Record<string, { average: number; count: number }> {
  const buckets = new Map<string, { sum: number; count: number }>();
  for (const entry of ratings) {
    if (
      !entry.menuItemId ||
      !Number.isFinite(entry.rating) ||
      entry.rating < 1 ||
      entry.rating > 5
    ) {
      continue;
    }
    const existing = buckets.get(entry.menuItemId);
    if (existing) {
      existing.sum += entry.rating;
      existing.count += 1;
    } else {
      buckets.set(entry.menuItemId, { sum: entry.rating, count: 1 });
    }
  }
  const result: Record<string, { average: number; count: number }> = {};
  for (const [menuItemId, bucket] of buckets.entries()) {
    result[menuItemId] = {
      average: Math.round((bucket.sum / bucket.count) * 10) / 10,
      count: bucket.count,
    };
  }
  return result;
}

export type VendorPayoutMode = "instant_momo" | "korapay_next_day";
export type MomoNetwork = "mtn" | "telecel" | "airteltigo";

export const DEFAULT_VENDOR_PAYOUT_MODE: VendorPayoutMode = "korapay_next_day";
export const MIN_VENDOR_PAYOUT_PESEWAS = 100; // GH¢1.00

export function normalizeVendorPayoutMode(value: unknown): VendorPayoutMode {
  return value === "instant_momo" ? "instant_momo" : "korapay_next_day";
}

export function normalizeMomoNetwork(value: unknown): MomoNetwork | "" {
  if (value === "mtn" || value === "telecel" || value === "airteltigo") return value;
  return "";
}

export const DEFAULT_VENDOR_COMMISSION_BPS = 800; // 8% standard platform commission

export type KorapayVendorSplit = {
  grossFoodPesewas: number;
  commissionBps: number;
  commissionPesewas: number;
  vendorNetPesewas: number;
  feeBorneBy: "platform";
};

/**
 * Splits a verified KoraPay food payment into the platform's retained commission
 * (e.g. 8% = 800 bps or 10% = 1000 bps) and the vendor's full net share (92% or 90%).
 * All gateway transaction & payout transfer fees are absorbed from the platform's
 * retained commission share, never subtracted from the vendor's net payout.
 */
export function computeKorapayVendorSplit(
  foodTotalPesewas: number,
  commissionBps: number,
): KorapayVendorSplit {
  const grossFoodPesewas = Math.max(0, Math.round(foodTotalPesewas));
  const safeBps = Math.max(0, Math.min(10_000, Math.round(commissionBps)));
  const commissionPesewas = Math.round((grossFoodPesewas * safeBps) / 10_000);
  const vendorNetPesewas = Math.max(0, grossFoodPesewas - commissionPesewas);
  return {
    grossFoodPesewas,
    commissionBps: safeBps,
    commissionPesewas,
    vendorNetPesewas,
    feeBorneBy: "platform",
  };
}

/**
 * KoraPay vendor proceeds settle the next calendar day in Ghana (Africa/Accra = UTC+0, no DST).
 */
export function computeNextDaySettlementIso(paidAtIso: string): string {
  const ms = Date.parse(paidAtIso);
  const base = Number.isFinite(ms) ? new Date(ms) : new Date();
  const nextMidnightUtc = Date.UTC(
    base.getUTCFullYear(),
    base.getUTCMonth(),
    base.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  return new Date(nextMidnightUtc).toISOString();
}

export type VendorWalletSummary = {
  availablePesewas: number;
  pendingPesewas: number;
  totalGrossFoodPesewas: number;
  totalEarnedNetPesewas: number;
  totalCommissionRetainedPesewas: number;
  totalWithdrawnPesewas: number;
  totalPlatformFeesPesewas: number;
  nextSettlementAt: string | null;
};

/**
 * Summarizes a vendor's KoraPay settlement wallet ledger in integer pesewas.
 * - Pending credits (`settlesAt > now`) are locked until next day.
 * - Available credits (`settlesAt <= now`) minus payout debits plus payout refunds
 *   form the exact withdrawable balance.
 * - `platformFeePesewas` is tracked strictly for platform accounting and is NEVER
 *   subtracted from `availablePesewas` or `totalEarnedNetPesewas`.
 */
export function summarizeVendorWallet(
  entries: Array<{
    entryType: "order_credit" | "payout_debit" | "payout_refund" | string;
    netAmountPesewas: number;
    grossFoodPesewas?: number;
    commissionPesewas?: number;
    platformFeePesewas?: number;
    settlesAt: string;
  }>,
  nowIso: string = new Date().toISOString(),
): VendorWalletSummary {
  const nowMs = Date.parse(nowIso);
  const refMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  let availableRaw = 0;
  let pendingRaw = 0;
  let totalGrossFoodPesewas = 0;
  let totalEarnedNetPesewas = 0;
  let totalCommissionRetainedPesewas = 0;
  let withdrawnRaw = 0;
  let totalPlatformFeesPesewas = 0;
  let earliestPendingMs: number | null = null;
  let nextSettlementAt: string | null = null;

  for (const entry of entries) {
    const net = Math.round(entry.netAmountPesewas);
    const settlesMs = Date.parse(entry.settlesAt);
    const isSettled = !Number.isFinite(settlesMs) || settlesMs <= refMs;

    if (entry.entryType === "order_credit") {
      totalGrossFoodPesewas += Math.max(0, Math.round(entry.grossFoodPesewas ?? 0));
      totalEarnedNetPesewas += Math.max(0, net);
      totalCommissionRetainedPesewas += Math.max(0, Math.round(entry.commissionPesewas ?? 0));
      if (isSettled) {
        availableRaw += net;
      } else {
        pendingRaw += Math.max(0, net);
        if (earliestPendingMs === null || settlesMs < earliestPendingMs) {
          earliestPendingMs = settlesMs;
          nextSettlementAt = new Date(settlesMs).toISOString();
        }
      }
    } else if (entry.entryType === "payout_debit") {
      availableRaw += net; // net is negative
      withdrawnRaw += Math.abs(net);
    } else if (entry.entryType === "payout_refund") {
      availableRaw += net; // net is positive
      withdrawnRaw -= Math.abs(net);
    }

    totalPlatformFeesPesewas += Math.max(0, Math.round(entry.platformFeePesewas ?? 0));
  }

  return {
    availablePesewas: Math.max(0, availableRaw),
    pendingPesewas: Math.max(0, pendingRaw),
    totalGrossFoodPesewas,
    totalEarnedNetPesewas,
    totalCommissionRetainedPesewas,
    totalWithdrawnPesewas: Math.max(0, withdrawnRaw),
    totalPlatformFeesPesewas,
    nextSettlementAt,
  };
}

/**
 * Returns true when an order's platform commission was already retained automatically
 * when KoraPay settled the food payment, so it must NOT be billed again on the
 * vendor's weekly commission invoice.
 */
export function isOrderCommissionDeductedAtSource(order: {
  commissionDeductedAtSource?: boolean | undefined;
  paymentProvider?: "moolre" | "korapay" | "manual_momo" | "cash" | string | undefined;
  momoConfirmed?: boolean | undefined;
}): boolean {
  return (
    order.commissionDeductedAtSource === true ||
    ((order.paymentProvider === "korapay" || order.paymentProvider === "moolre") &&
      order.momoConfirmed === true)
  );
}

/**
 * Flat fee for picking up an outside-vendor delivery dropped at Parliament's Blue Gate.
 * Separate from standard Chopify lunch break delivery (GH¢5.00).
 */
export const BLUE_GATE_PICKUP_FEE_PESEWAS = 700; // GH¢7.00 flat

/**
 * Optional post-delivery courier tip bounds in integer pesewas.
 */
export const MIN_COURIER_TIP_PESEWAS = 100; // GH¢1.00
export const MAX_COURIER_TIP_PESEWAS = 2_000; // GH¢20.00
export const COURIER_TIP_PRESETS_PESEWAS = [200, 500, 1000, 2000] as const;

export function validateCourierTipPesewas(
  rawPesewas: number,
): { ok: true; amountPesewas: number } | { ok: false; reason: string } {
  const amountPesewas = Math.round(Number(rawPesewas));
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas < MIN_COURIER_TIP_PESEWAS) {
    return {
      ok: false,
      reason: `Minimum courier tip is ${money(MIN_COURIER_TIP_PESEWAS)}.`,
    };
  }
  if (amountPesewas > MAX_COURIER_TIP_PESEWAS) {
    return {
      ok: false,
      reason: `Maximum single courier tip is ${money(MAX_COURIER_TIP_PESEWAS)}.`,
    };
  }
  return { ok: true, amountPesewas };
}

/**
 * Vendor tech-comfort onboarding survey routing (1–10 scale).
 * Scores of 5 or below default to the simplified 3-button vendor view.
 */
export const VENDOR_SIMPLE_MODE_MAX_SCORE = 5;

export function resolveVendorDashboardMode(
  techExperienceScore: number | null | undefined,
): "simple" | "full" {
  if (
    techExperienceScore === null ||
    techExperienceScore === undefined ||
    !Number.isFinite(techExperienceScore)
  ) {
    return "full";
  }
  const clamped = Math.max(1, Math.min(10, Math.round(techExperienceScore)));
  return clamped <= VENDOR_SIMPLE_MODE_MAX_SCORE ? "simple" : "full";
}

/**
 * Validates customer-uploaded manual MoMo payment screenshots.
 * Reuses the strict HTTPS or bounded raster data-URL rules (webp/jpeg/png, max 350 KB).
 */
export function isSafePaymentScreenshotUrl(raw: string | null | undefined): boolean {
  return isSafeDeliveryProofUrl(raw);
}

/**
 * Custom order bounds (for off-menu requests placed inside a specific kitchen).
 */
export const CUSTOM_ORDER_MIN_BUDGET_PESEWAS = 500; // GH¢5.00
export const CUSTOM_ORDER_MAX_BUDGET_PESEWAS = 100_000; // GH¢1,000.00

export function validateCustomOrderRequest(input: {
  description: string;
  quantity: number;
  estimatedBudgetPesewas: number;
}):
  | { ok: true; description: string; quantity: number; estimatedBudgetPesewas: number }
  | { ok: false; reason: string } {
  const description = (input.description ?? "").trim().replace(/\s+/g, " ");
  if (description.length < 4 || description.length > 240) {
    return {
      ok: false,
      reason: "Describe your custom dish (4–240 characters) so the kitchen knows what to prepare.",
    };
  }
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    return { ok: false, reason: "Quantity must be between 1 and 20." };
  }
  const estimatedBudgetPesewas = Math.round(Number(input.estimatedBudgetPesewas));
  if (
    !Number.isSafeInteger(estimatedBudgetPesewas) ||
    estimatedBudgetPesewas < CUSTOM_ORDER_MIN_BUDGET_PESEWAS
  ) {
    return {
      ok: false,
      reason: `Enter a per-item budget of at least ${money(CUSTOM_ORDER_MIN_BUDGET_PESEWAS)}.`,
    };
  }
  if (estimatedBudgetPesewas > CUSTOM_ORDER_MAX_BUDGET_PESEWAS) {
    return {
      ok: false,
      reason: `Per-item budget cannot exceed ${money(CUSTOM_ORDER_MAX_BUDGET_PESEWAS)}.`,
    };
  }
  return { ok: true, description, quantity, estimatedBudgetPesewas };
}

export type KorapayStkNetwork = "MTN" | "Vodafone" | "AirtelTigo";

export function mapNetworkToKorapayStkNetwork(
  network: MomoNetwork | "" | string | null | undefined,
): KorapayStkNetwork | "" {
  const clean = (network ?? "").trim().toLowerCase();
  if (clean === "mtn") return "MTN";
  if (clean === "telecel" || clean === "vodafone") return "Vodafone";
  if (clean === "airteltigo" || clean === "at") return "AirtelTigo";
  return "";
}

export function normalizeGhanaMomoLocalNumber(rawPhone: string | null | undefined): string {
  const digits = (rawPhone ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("233") && digits.length === 12) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 9 && !digits.startsWith("0")) {
    return `0${digits}`;
  }
  if (digits.length === 10 && digits.startsWith("0")) {
    return digits;
  }
  return "";
}

export function normalizeGhanaMomoInternationalNumber(rawPhone: string | null | undefined): string {
  const local = normalizeGhanaMomoLocalNumber(rawPhone);
  if (!local || local.length !== 10 || !local.startsWith("0")) return "";
  return `233${local.slice(1)}`;
}

export function isVendorApprovedForCatalog(params: {
  status?: string | null | undefined;
  deleted?: boolean | undefined;
}): boolean {
  if (params.deleted) return false;
  if (!params.status) return false;
  return params.status !== "pending" && params.status !== "suspended";
}

export function isCourierFullyVerified(params: {
  status?: string | null | undefined;
  livenessStatus?: string | null | undefined;
}): boolean {
  return params.status === "active" && params.livenessStatus === "verified";
}

/** Customers can leave a voluntary courier tip up to 5 minutes after delivery confirmation. */
export const COURIER_TIP_WINDOW_MS = 5 * 60 * 1000;

export function isCourierTipWindowOpen(
  order: {
    status: string;
    updatedAt?: string | null | undefined;
    createdAt?: string | null | undefined;
  },
  nowMs: number = Date.now(),
): boolean {
  if (order.status !== "delivered") return false;
  const completedAtRaw = order.updatedAt || order.createdAt;
  if (!completedAtRaw) return false;
  const completedAtMs = Date.parse(completedAtRaw);
  if (!Number.isFinite(completedAtMs)) return false;
  const elapsedMs = nowMs - completedAtMs;
  return elapsedMs <= COURIER_TIP_WINDOW_MS && elapsedMs >= -60_000;
}
