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
