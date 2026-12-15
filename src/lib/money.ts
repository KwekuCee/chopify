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
  return available >= 2000 && available >= count * 150;
}
export function commission(food: number, bps: number) {
  return Math.round((food * bps) / 10000);
}
export function canPayCash(food: number) {
  return food <= 30000;
}
