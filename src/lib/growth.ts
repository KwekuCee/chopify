export const VENDOR_ACCEPT_SLA_MS = 3 * 60 * 1000; // 3 minutes
export const REFERRAL_REWARD_PESEWAS = 500; // GH¢5.00
export const MIN_CUSTOM_QUOTE_PESEWAS = 500; // GH¢5.00
export const MAX_CUSTOM_QUOTE_PESEWAS = 500_000; // GH¢5,000.00

export type PromoDiscountType = "flat" | "percent";

export type PromoCodeRecord = {
  id: string;
  code: string;
  discountType: PromoDiscountType;
  /** Integer pesewas for flat discounts, or integer percent (1–50) for percent discounts. */
  value: number;
  minOrderPesewas: number;
  maxDiscountPesewas: number;
  maxUses: number;
  usesCount: number;
  active: boolean;
  expiresAt?: string;
  description?: string;
  createdAt: string;
};

export type SavedDeliverySpot = {
  id: string;
  label: string;
  deliveryType: "handover_point" | "office";
  dropPoint: string;
  officeFloor?: string;
  officeRoom?: string;
  notes?: string;
  createdAt: string;
};

export function normalizePromoCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 24);
}

export function generateReferralCode(accountId: string, fullName?: string): string {
  const namePart = (fullName ?? "CHOP")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 4)
    .padEnd(4, "X");
  let hash = 0;
  for (let i = 0; i < accountId.length; i += 1) {
    hash = (hash * 31 + accountId.charCodeAt(i)) >>> 0;
  }
  const digits = String(1000 + (hash % 9000));
  return `CHOP-${namePart}-${digits}`;
}

export function validateCustomQuoteInput(
  foodTotalPesewas: number,
  note?: string,
): { ok: true; foodTotalPesewas: number; note: string } | { ok: false; message: string } {
  const rounded = Math.round(Number(foodTotalPesewas));
  if (!Number.isFinite(rounded) || rounded < MIN_CUSTOM_QUOTE_PESEWAS) {
    return { ok: false, message: "Quote total must be at least GH¢5.00." };
  }
  if (rounded > MAX_CUSTOM_QUOTE_PESEWAS) {
    return { ok: false, message: "Quote total cannot exceed GH¢5,000.00." };
  }
  const cleanNote = (note ?? "").trim().replace(/\s+/g, " ").slice(0, 240);
  return { ok: true, foodTotalPesewas: rounded, note: cleanNote };
}

export function validateAndCalculatePromoDiscount(input: {
  promo: PromoCodeRecord | null | undefined;
  foodTotalPesewas: number;
  nowMs?: number;
}): { ok: true; discountPesewas: number; label: string } | { ok: false; message: string } {
  const promo = input.promo;
  if (!promo) {
    return { ok: false, message: "Promo code not found." };
  }
  if (!promo.active) {
    return { ok: false, message: "This promo code is currently paused." };
  }
  const nowMs = input.nowMs ?? Date.now();
  if (promo.expiresAt) {
    const expMs = Date.parse(promo.expiresAt);
    if (Number.isFinite(expMs) && expMs < nowMs) {
      return { ok: false, message: "This promo code has expired." };
    }
  }
  if (promo.maxUses > 0 && promo.usesCount >= promo.maxUses) {
    return { ok: false, message: "This promo code has reached its usage limit." };
  }
  const subtotal = Math.max(0, Math.round(input.foodTotalPesewas));
  if (subtotal < promo.minOrderPesewas) {
    return {
      ok: false,
      message: `Minimum order of GH¢${(promo.minOrderPesewas / 100).toFixed(2)} required for ${promo.code}.`,
    };
  }
  let rawDiscount = 0;
  let label = promo.code;
  if (promo.discountType === "percent") {
    const pct = Math.max(1, Math.min(50, Math.round(promo.value)));
    rawDiscount = Math.round((subtotal * pct) / 100);
    label = `${promo.code} (${pct}% off)`;
  } else {
    rawDiscount = Math.max(0, Math.round(promo.value));
    label = `${promo.code} (GH¢${(rawDiscount / 100).toFixed(2)} off)`;
  }
  const cap = promo.maxDiscountPesewas > 0 ? promo.maxDiscountPesewas : subtotal;
  const discountPesewas = Math.max(0, Math.min(rawDiscount, cap, subtotal));
  if (discountPesewas <= 0) {
    return { ok: false, message: "This promo code does not apply to this basket." };
  }
  return { ok: true, discountPesewas, label };
}

export function getOrderAgeSeconds(createdAt: string, nowMs = Date.now()): number {
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, Math.floor((nowMs - createdMs) / 1000));
}

export function findOverdueUnacceptedOrders<
  T extends {
    id: string;
    status: string;
    paymentProvider?: string | undefined;
    createdAt: string;
    vendorSlaEscalatedAt?: string | undefined;
  },
>(orders: T[], nowMs = Date.now(), slaMs = VENDOR_ACCEPT_SLA_MS): T[] {
  return orders.filter((order) => {
    if (order.vendorSlaEscalatedAt) return false;
    const waitingOnVendor =
      order.status === "placed" ||
      (order.status === "awaiting_payment" && order.paymentProvider !== "korapay");
    if (!waitingOnVendor) return false;
    const createdMs = Date.parse(order.createdAt);
    if (!Number.isFinite(createdMs)) return false;
    return nowMs - createdMs >= slaMs;
  });
}

export function getGhanaDateKey(now = new Date()): string {
  // Ghana (Accra) uses GMT (UTC+0) year-round with no DST.
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shouldSendMorningLunchReminder(input: {
  now?: Date;
  enabled: boolean;
  lastSentDate?: string | undefined;
}): { shouldSend: boolean; dateKey: string; reason?: string } {
  const now = input.now ?? new Date();
  const dateKey = getGhanaDateKey(now);
  if (!input.enabled) {
    return { shouldSend: false, dateKey, reason: "Reminders disabled." };
  }
  const day = now.getUTCDay(); // 0 = Sun, 6 = Sat
  if (day === 0 || day === 6) {
    return { shouldSend: false, dateKey, reason: "Weekend — no batch lunch drop." };
  }
  if (input.lastSentDate === dateKey) {
    return { shouldSend: false, dateKey, reason: "Already sent today." };
  }
  const minutesGmt = now.getUTCHours() * 60 + now.getUTCMinutes();
  // Send once between 08:30 GMT and 11:05 GMT ahead of the 11:30 AM cut-off.
  if (minutesGmt < 8 * 60 + 30 || minutesGmt > 11 * 60 + 5) {
    return { shouldSend: false, dateKey, reason: "Outside morning lunch reminder window." };
  }
  return { shouldSend: true, dateKey };
}
