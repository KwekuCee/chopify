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
  redeemedByAccountIds?: string[];
  redeemedByPhones?: string[];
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
  department?: string;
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

export function isReferralCodeFormat(raw: string): boolean {
  const clean = normalizePromoCode(raw);
  return /^CHOP-[A-Z]{4}-\d{4}$/.test(clean);
}

/**
 * Enforces the once-per-customer promo rule across both the stored redemption list
 * and non-cancelled historical orders (checking account ID and normalized phone).
 */
export function hasCustomerUsedPromo(input: {
  promo: PromoCodeRecord;
  customerAccountId?: string | undefined;
  customerPhone?: string | undefined;
  orders?: Array<{
    customerAccountId?: string | null | undefined;
    customerPhone?: string | null | undefined;
    promoCode?: string | undefined;
    status?: string | undefined;
  }>;
}): boolean {
  const code = normalizePromoCode(input.promo.code);
  const accountId = (input.customerAccountId ?? "").trim();
  const phoneDigits = (input.customerPhone ?? "").replace(/\D/g, "");

  if (accountId && Array.isArray(input.promo.redeemedByAccountIds)) {
    if (input.promo.redeemedByAccountIds.includes(accountId)) return true;
  }
  if (phoneDigits && Array.isArray(input.promo.redeemedByPhones)) {
    if (
      input.promo.redeemedByPhones.some(
        (saved) => saved.replace(/\D/g, "") === phoneDigits && phoneDigits.length >= 9,
      )
    ) {
      return true;
    }
  }
  if (input.orders && input.orders.length > 0) {
    for (const order of input.orders) {
      if (order.status === "cancelled") continue;
      if (normalizePromoCode(order.promoCode ?? "") !== code) continue;
      if (accountId && order.customerAccountId === accountId) return true;
      const orderDigits = (order.customerPhone ?? "").replace(/\D/g, "");
      if (phoneDigits.length >= 9 && orderDigits === phoneDigits) return true;
    }
  }
  return false;
}

export type SingleOrderDiscountChoice =
  | { kind: "none"; discountPesewas: 0; referralCreditUsedPesewas: 0 }
  | {
      kind: "promo";
      code: string;
      discountPesewas: number;
      referralCreditUsedPesewas: 0;
    }
  | {
      kind: "welcome_referral";
      code: string;
      discountPesewas: number;
      referralCreditUsedPesewas: 0;
    }
  | {
      kind: "referral_credit";
      discountPesewas: 0;
      referralCreditUsedPesewas: number;
    };

/**
 * Guarantees strictly ONE discount applies per order:
 * 1. Explicit valid promo code takes priority (never stacks with welcome referral or credit).
 * 2. Else explicit referral wallet credit choice takes priority over auto welcome discount
 *    (so welcome eligibility can be preserved or skipped deliberately).
 * 3. Else pending sign-up referral automatically discounts GH¢5.00 on the first order.
 * Food payable always keeps a GH¢1.00 (100 pesewa) minimum floor for online gateway charges.
 */
export function selectSingleOrderDiscount(input: {
  foodTotalPesewas: number;
  promo?: { code: string; discountPesewas: number } | null | undefined;
  useReferralCredit?: boolean | undefined;
  availableCreditPesewas?: number | undefined;
  welcomeReferral?: { code: string; rewardPesewas?: number | undefined } | null | undefined;
}): SingleOrderDiscountChoice {
  const maxDiscountable = Math.max(0, Math.round(input.foodTotalPesewas) - 100);
  if (input.promo && input.promo.code && input.promo.discountPesewas > 0) {
    const discountPesewas = Math.min(Math.round(input.promo.discountPesewas), maxDiscountable);
    if (discountPesewas > 0) {
      return {
        kind: "promo",
        code: normalizePromoCode(input.promo.code),
        discountPesewas,
        referralCreditUsedPesewas: 0,
      };
    }
  }
  if (input.useReferralCredit) {
    const available = Math.max(0, Math.round(input.availableCreditPesewas ?? 0));
    const creditUsed = Math.min(available, maxDiscountable);
    if (creditUsed > 0) {
      return {
        kind: "referral_credit",
        discountPesewas: 0,
        referralCreditUsedPesewas: creditUsed,
      };
    }
  }
  if (input.welcomeReferral && input.welcomeReferral.code) {
    const reward = Math.max(
      0,
      Math.round(input.welcomeReferral.rewardPesewas ?? REFERRAL_REWARD_PESEWAS),
    );
    const discountPesewas = Math.min(reward, maxDiscountable);
    if (discountPesewas > 0) {
      return {
        kind: "welcome_referral",
        code: normalizePromoCode(input.welcomeReferral.code),
        discountPesewas,
        referralCreditUsedPesewas: 0,
      };
    }
  }
  return { kind: "none", discountPesewas: 0, referralCreditUsedPesewas: 0 };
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

export type CustomQuoteBreakdownEntry = {
  name: string;
  pricePesewas: number;
};

export function calculateCustomQuoteBreakdownTotal(
  rawItems: CustomQuoteBreakdownEntry[],
):
  | { ok: true; totalPesewas: number; items: CustomQuoteBreakdownEntry[] }
  | { ok: false; message: string } {
  const cleaned: CustomQuoteBreakdownEntry[] = [];
  for (const row of rawItems) {
    const name = (row.name ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
    const pricePesewas = Math.round(Number(row.pricePesewas));
    if (!name && (!Number.isFinite(pricePesewas) || pricePesewas <= 0)) {
      continue;
    }
    if (name.length < 2) {
      return { ok: false, message: "Enter a name for every priced ingredient or item." };
    }
    if (!Number.isSafeInteger(pricePesewas) || pricePesewas <= 0) {
      return { ok: false, message: `Enter a positive price for "${name}".` };
    }
    cleaned.push({ name, pricePesewas });
  }
  if (cleaned.length === 0) {
    return { ok: false, message: "Add at least one priced item or enter a total quote." };
  }
  const totalPesewas = cleaned.reduce((sum, item) => sum + item.pricePesewas, 0);
  if (totalPesewas < MIN_CUSTOM_QUOTE_PESEWAS) {
    return { ok: false, message: "Itemized total must be at least GH¢5.00." };
  }
  if (totalPesewas > MAX_CUSTOM_QUOTE_PESEWAS) {
    return { ok: false, message: "Itemized total cannot exceed GH¢5,000.00." };
  }
  return { ok: true, totalPesewas, items: cleaned };
}

export function buildVendorSpotlightCopy(input: {
  vendorName: string;
  cuisine?: string;
  headline?: string;
  description?: string;
  vendorId: string;
  siteUrl?: string;
}): {
  headline: string;
  description: string;
  smsMessage: string;
  emailSubject: string;
  menuUrl: string;
} {
  const cleanName = input.vendorName.trim() || "Featured Kitchen";
  const cleanCuisine = (input.cuisine ?? "Ghanaian").trim();
  const baseUrl = (input.siteUrl ?? "https://chopify.shop").replace(/\/+$/, "");
  const menuUrl = `${baseUrl}/vendors/${encodeURIComponent(input.vendorId)}`;
  const headline =
    (input.headline ?? "").trim().replace(/\s+/g, " ").slice(0, 120) ||
    `New Kitchen on Chopify: ${cleanName}!`;
  const description =
    (input.description ?? "").trim().replace(/\s+/g, " ").slice(0, 320) ||
    `Now serving fresh ${cleanCuisine} meals at walk-in shop prices for Parliament & central Accra lunch delivery.`;
  const emailSubject = `${headline} · Explore menu on Chopify`;
  const smsSnippet = description.length > 140 ? `${description.slice(0, 137)}...` : description;
  const smsMessage = `Chopify: ${cleanName} is now live! ${smsSnippet} Explore menu & order: ${menuUrl}`;
  return {
    headline,
    description,
    smsMessage,
    emailSubject,
    menuUrl,
  };
}
