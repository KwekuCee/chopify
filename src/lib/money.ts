export const DELIVERY_FEE_PESEWAS = 400;
export const RIDER_SERVICE_CHARGE_PESEWAS = 150;
export const RIDER_MIN_ONLINE_PESEWAS = 2000;
export const RIDER_MIN_TOPUP_PESEWAS = 1000;
export const RIDER_CREDIT_CAP_PESEWAS = 30000;
export const RIDER_CASH_CAP_PESEWAS = 30000;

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
