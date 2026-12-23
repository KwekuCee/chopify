import assert from "node:assert/strict";
import test from "node:test";
import { buildCsvDocument, escapeCsvCell, pesewasToCsvGhs } from "../lib/csv-export";
import {
  buildVendorSpotlightCopy,
  calculateCustomQuoteBreakdownTotal,
  findOverdueUnacceptedOrders,
  generateReferralCode,
  getGhanaDateKey,
  getOrderAgeSeconds,
  hasCustomerUsedPromo,
  isReferralCodeFormat,
  normalizePromoCode,
  selectSingleOrderDiscount,
  shouldSendMorningLunchReminder,
  validateAndCalculatePromoDiscount,
  validateCustomQuoteInput,
  VENDOR_ACCEPT_SLA_MS,
  type PromoCodeRecord,
} from "../lib/growth";
import { resolveKorapayOrderCharge } from "../lib/money";

const basePromo = (overrides: Partial<PromoCodeRecord> = {}): PromoCodeRecord => ({
  id: "promo-1",
  code: "LUNCH5",
  discountType: "flat",
  value: 500,
  minOrderPesewas: 2000,
  maxDiscountPesewas: 0,
  maxUses: 10,
  usesCount: 0,
  active: true,
  createdAt: "2026-01-01T09:00:00.000Z",
  ...overrides,
});

test("normalizePromoCode uppercases and strips invalid chars", () => {
  assert.equal(normalizePromoCode("  lunch-5! "), "LUNCH-5");
  assert.equal(normalizePromoCode("chop_2026@@"), "CHOP_2026");
});

test("generateReferralCode is deterministic and follows CHOP-XXXX-NNNN", () => {
  const code1 = generateReferralCode("acct-12345", "Kwame Mensah");
  const code2 = generateReferralCode("acct-12345", "Kwame Mensah");
  assert.equal(code1, code2);
  assert.match(code1, /^CHOP-KWAM-\d{4}$/);

  const shortName = generateReferralCode("acct-9", "Ko");
  assert.match(shortName, /^CHOP-KOXX-\d{4}$/);
});

test("validateCustomQuoteInput enforces GH¢5 to GH¢5,000 range and cleans notes", () => {
  const badLow = validateCustomQuoteInput(499, "too cheap");
  assert.equal(badLow.ok, false);

  const badHigh = validateCustomQuoteInput(600_000, "too high");
  assert.equal(badHigh.ok, false);

  const ok = validateCustomQuoteInput(4550, "  extra   fried plantain  ");
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.foodTotalPesewas, 4550);
    assert.equal(ok.note, "extra fried plantain");
  }
});

test("calculateCustomQuoteBreakdownTotal sums itemized ingredients and rejects invalid rows", () => {
  const ok = calculateCustomQuoteBreakdownTotal([
    { name: "  Plain rice ", pricePesewas: 1500 },
    { name: "Sausage", pricePesewas: 1000 },
    { name: "Egg", pricePesewas: 500 },
  ]);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.totalPesewas, 3000);
    assert.equal(ok.items.length, 3);
    assert.equal(ok.items[0]?.name, "Plain rice");
  }

  const missingName = calculateCustomQuoteBreakdownTotal([{ name: "", pricePesewas: 1200 }]);
  assert.equal(missingName.ok, false);

  const tooLow = calculateCustomQuoteBreakdownTotal([{ name: "Egg", pricePesewas: 300 }]);
  assert.equal(tooLow.ok, false);
});

test("resolveKorapayOrderCharge holds unquoted custom orders and unlocks quoted custom orders", () => {
  const pending = resolveKorapayOrderCharge({
    foodTotalPesewas: 3500,
    deliveryFeePesewas: 500,
    paymentMode: "momo",
    paymentProvider: "korapay",
    momoConfirmed: false,
    status: "awaiting_payment",
    isCustomOrder: true,
    customQuoteStatus: "pending_vendor",
  });
  assert.equal(pending.payable, false);

  const quoted = resolveKorapayOrderCharge({
    foodTotalPesewas: 3500,
    deliveryFeePesewas: 500,
    paymentMode: "momo",
    paymentProvider: "korapay",
    momoConfirmed: false,
    status: "awaiting_payment",
    isCustomOrder: true,
    customQuoteStatus: "quoted",
    customQuotePesewas: 4800,
  });
  assert.equal(quoted.payable, true);
  if (quoted.payable) {
    assert.equal(quoted.chargePesewas, 4800);
    assert.equal(quoted.cashDueToCourierPesewas, 500);
  }
});

test("buildVendorSpotlightCopy produces direct kitchen URL, SMS copy, and email subject", () => {
  const copy = buildVendorSpotlightCopy({
    vendorId: "v-new-1",
    vendorName: "Auntie Ama Kitchen",
    cuisine: "Waakye & Grill",
    headline: "Meet Auntie Ama Kitchen!",
    description: "Hot waakye, grilled chicken, and office platters now open.",
  });
  assert.equal(copy.menuUrl, "https://chopify.shop/vendors/v-new-1");
  assert.match(copy.emailSubject, /Meet Auntie Ama Kitchen!/);
  assert.match(copy.smsMessage, /Auntie Ama Kitchen/);
  assert.match(copy.smsMessage, /https:\/\/chopify\.shop\/vendors\/v-new-1/);
});

test("validateAndCalculatePromoDiscount handles flat, percent, cap, expiry, min-order, and uses", () => {
  const flatOk = validateAndCalculatePromoDiscount({
    promo: basePromo(),
    foodTotalPesewas: 3000,
    nowMs: Date.parse("2026-05-01T10:00:00Z"),
  });
  assert.equal(flatOk.ok, true);
  if (flatOk.ok) assert.equal(flatOk.discountPesewas, 500);

  const pctCapped = validateAndCalculatePromoDiscount({
    promo: basePromo({
      code: "PCT20",
      discountType: "percent",
      value: 20,
      maxDiscountPesewas: 800,
    }),
    foodTotalPesewas: 10000,
  });
  assert.equal(pctCapped.ok, true);
  if (pctCapped.ok) assert.equal(pctCapped.discountPesewas, 800);

  assert.equal(
    validateAndCalculatePromoDiscount({
      promo: basePromo({ active: false }),
      foodTotalPesewas: 5000,
    }).ok,
    false,
  );
  assert.equal(
    validateAndCalculatePromoDiscount({
      promo: basePromo({ expiresAt: "2026-01-10T00:00:00Z" }),
      foodTotalPesewas: 5000,
      nowMs: Date.parse("2026-02-01T00:00:00Z"),
    }).ok,
    false,
  );
  assert.equal(
    validateAndCalculatePromoDiscount({
      promo: basePromo({ usesCount: 10, maxUses: 10 }),
      foodTotalPesewas: 5000,
    }).ok,
    false,
  );
  assert.equal(
    validateAndCalculatePromoDiscount({
      promo: basePromo({ minOrderPesewas: 4000 }),
      foodTotalPesewas: 2500,
    }).ok,
    false,
  );
});

test("findOverdueUnacceptedOrders flags only unescalated orders waiting >= 3 min", () => {
  const nowMs = Date.parse("2026-05-01T10:10:00.000Z");
  const overdueIso = new Date(nowMs - VENDOR_ACCEPT_SLA_MS - 5000).toISOString();
  const freshIso = new Date(nowMs - 60_000).toISOString();

  const list = [
    { id: "1", status: "placed", createdAt: overdueIso },
    { id: "2", status: "placed", createdAt: freshIso },
    {
      id: "3",
      status: "placed",
      createdAt: overdueIso,
      vendorSlaEscalatedAt: "2026-05-01T10:09:00.000Z",
    },
    { id: "4", status: "awaiting_payment", paymentProvider: "korapay", createdAt: overdueIso },
    { id: "5", status: "awaiting_payment", paymentProvider: "manual_momo", createdAt: overdueIso },
    { id: "6", status: "accepted", createdAt: overdueIso },
  ];

  const found = findOverdueUnacceptedOrders(list, nowMs);
  assert.deepEqual(
    found.map((o) => o.id),
    ["1", "5"],
  );
  assert.ok(getOrderAgeSeconds(freshIso, nowMs) >= 60);
});

test("shouldSendMorningLunchReminder enforces weekday 08:30-11:05 GMT window", () => {
  const wedMorning = new Date("2026-05-06T09:15:00.000Z");
  assert.equal(getGhanaDateKey(wedMorning), "2026-05-06");
  assert.equal(shouldSendMorningLunchReminder({ now: wedMorning, enabled: true }).shouldSend, true);
  assert.equal(
    shouldSendMorningLunchReminder({
      now: wedMorning,
      enabled: true,
      lastSentDate: "2026-05-06",
    }).shouldSend,
    false,
  );
  assert.equal(
    shouldSendMorningLunchReminder({ now: wedMorning, enabled: false }).shouldSend,
    false,
  );
  // Saturday
  assert.equal(
    shouldSendMorningLunchReminder({
      now: new Date("2026-05-09T09:15:00.000Z"),
      enabled: true,
    }).shouldSend,
    false,
  );
  // Too late (11:20 GMT)
  assert.equal(
    shouldSendMorningLunchReminder({
      now: new Date("2026-05-06T11:20:00.000Z"),
      enabled: true,
    }).shouldSend,
    false,
  );
});

test("csv-export neutralizes formula injection and formats RFC-4180 + pesewas", () => {
  assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(escapeCsvCell("+1+1"), "'+1+1");
  assert.equal(escapeCsvCell("-100"), "'-100");
  assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(escapeCsvCell('Jollof, "Extra" spicy'), '"Jollof, ""Extra"" spicy"');
  assert.equal(pesewasToCsvGhs(1250), "12.50");
  assert.equal(pesewasToCsvGhs(null), "0.00");

  const doc = buildCsvDocument(["Order", "Amount"], [["CH-1001", "15.00"]]);
  assert.equal(doc, "Order,Amount\r\nCH-1001,15.00");
});

test("isReferralCodeFormat matches CHOP-XXXX-NNNN strictly", () => {
  assert.equal(isReferralCodeFormat("chop-kwam-1234"), true);
  assert.equal(isReferralCodeFormat("LUNCH5"), false);
  assert.equal(isReferralCodeFormat("CHOP-12-ABCD"), false);
});

test("hasCustomerUsedPromo blocks repeat usage by account, phone, or active order history", () => {
  const promo = basePromo({
    redeemedByAccountIds: ["acc-1"],
    redeemedByPhones: ["+233240001111"],
  });
  assert.equal(hasCustomerUsedPromo({ promo, customerAccountId: "acc-1" }), true);
  assert.equal(hasCustomerUsedPromo({ promo, customerPhone: "233240001111" }), true);
  assert.equal(
    hasCustomerUsedPromo({
      promo,
      customerAccountId: "acc-2",
      orders: [{ customerAccountId: "acc-2", promoCode: "LUNCH5", status: "delivered" }],
    }),
    true,
  );
  // Cancelled orders do not consume one-time promo eligibility
  assert.equal(
    hasCustomerUsedPromo({
      promo,
      customerAccountId: "acc-3",
      orders: [{ customerAccountId: "acc-3", promoCode: "LUNCH5", status: "cancelled" }],
    }),
    false,
  );
});

test("selectSingleOrderDiscount enforces strictly one discount per order with GH¢1.00 floor", () => {
  // Promo takes precedence and prevents stacking with welcome referral or wallet credit
  const promoWins = selectSingleOrderDiscount({
    foodTotalPesewas: 5000,
    promo: { code: "SAVE10", discountPesewas: 1000 },
    useReferralCredit: true,
    availableCreditPesewas: 500,
    welcomeReferral: { code: "CHOP-KWAM-1234", rewardPesewas: 500 },
  });
  assert.deepEqual(promoWins, {
    kind: "promo",
    code: "SAVE10",
    discountPesewas: 1000,
    referralCreditUsedPesewas: 0,
  });

  // Explicit referral credit replaces auto welcome discount
  const creditWins = selectSingleOrderDiscount({
    foodTotalPesewas: 5000,
    useReferralCredit: true,
    availableCreditPesewas: 1500,
    welcomeReferral: { code: "CHOP-KWAM-1234", rewardPesewas: 500 },
  });
  assert.deepEqual(creditWins, {
    kind: "referral_credit",
    discountPesewas: 0,
    referralCreditUsedPesewas: 1500,
  });

  // Welcome referral applies automatically on order #1 when no promo or wallet credit chosen
  const welcomeAuto = selectSingleOrderDiscount({
    foodTotalPesewas: 3500,
    welcomeReferral: { code: "CHOP-KWAM-1234", rewardPesewas: 500 },
  });
  assert.deepEqual(welcomeAuto, {
    kind: "welcome_referral",
    code: "CHOP-KWAM-1234",
    discountPesewas: 500,
    referralCreditUsedPesewas: 0,
  });

  // Respects GH¢1.00 (100 pesewa) minimum food payable floor
  const clamped = selectSingleOrderDiscount({
    foodTotalPesewas: 400,
    welcomeReferral: { code: "CHOP-KWAM-1234", rewardPesewas: 500 },
  });
  assert.deepEqual(clamped, {
    kind: "welcome_referral",
    code: "CHOP-KWAM-1234",
    discountPesewas: 300,
    referralCreditUsedPesewas: 0,
  });
});
