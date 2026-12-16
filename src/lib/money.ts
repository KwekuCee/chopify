export const DELIVERY_FEE_PESEWAS = 400;
export const RIDER_SERVICE_CHARGE_PESEWAS = 150;
export const RIDER_MIN_ONLINE_PESEWAS = 2000;
export const RIDER_MIN_TOPUP_PESEWAS = 1000;
export const RIDER_CREDIT_CAP_PESEWAS = 30000;
export const RIDER_CASH_CAP_PESEWAS = 30000;
export const COURIER_REQUIRED_BOND_PESEWAS = 50000;
export const COURIER_PROBATION_DROPS_LIMIT = 10;
export const COURIER_PROBATION_MAX_ORDERS_PER_RUN = 2;
export const COURIER_PROBATION_COD_CAP_PESEWAS = 15000;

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
