import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateCourierRating,
  aggregateDishRatings,
  aggregateVendorRating,
  BLUE_GATE_PICKUP_FEE_PESEWAS,
  computeKorapayVendorSplit,
  computeNextDaySettlementIso,
  computeWeeklyCommissionOffset,
  customerFoodPayablePesewas,
  deductBondServiceCharge,
  DELIVERY_PROOF_MAX_DATA_URL_CHARS,
  grossCourierDeliveryEarnings,
  isCourierBondEligible,
  isCourierEligibleForDispatchAlert,
  isCourierFullyVerified,
  isOrderCommissionDeductedAtSource,
  isSafeDeliveryProofUrl,
  isSafePaymentScreenshotUrl,
  isVendorApprovedForCatalog,
  mapNetworkToKorapayStkNetwork,
  normalizeGhanaMomoInternationalNumber,
  normalizeGhanaMomoLocalNumber,
  normalizeMomoNetwork,
  normalizeVendorPayoutMode,
  resolveKorapayOrderCharge,
  resolveVendorDashboardMode,
  summarizeVendorWallet,
  validateCourierTipPesewas,
  validateCustomOrderRequest,
  validateDeliveryProof,
} from "../lib/money";

test("isCourierBondEligible keeps courier active down to serviceChargePesewas", () => {
  assert.equal(isCourierBondEligible("posted", 1500, 1500, 150), true);
  assert.equal(isCourierBondEligible("posted", 1350, 1500, 150), true);
  assert.equal(isCourierBondEligible("posted", 150, 1500, 150), true);
  assert.equal(isCourierBondEligible("posted", 149, 1500, 150), false);
  assert.equal(isCourierBondEligible("unpaid", 1500, 1500, 150), false);
  assert.equal(isCourierBondEligible("pending_review", 1500, 1500, 150), false);
  assert.equal(isCourierBondEligible("unpaid", 0, 0, 150), true);
});

test("deductBondServiceCharge deducts GH¢1.50 and flags depletion below charge", () => {
  const first = deductBondServiceCharge(1500, 150);
  assert.deepEqual(first, {
    deductedPesewas: 150,
    nextBalancePesewas: 1350,
    depletedBelowCharge: false,
  });

  const lastFull = deductBondServiceCharge(150, 150);
  assert.deepEqual(lastFull, {
    deductedPesewas: 150,
    nextBalancePesewas: 0,
    depletedBelowCharge: true,
  });

  const partial = deductBondServiceCharge(80, 150);
  assert.deepEqual(partial, {
    deductedPesewas: 80,
    nextBalancePesewas: 0,
    depletedBelowCharge: true,
  });
});

test("grossCourierDeliveryEarnings sums full delivery fees without subtracting service charge", () => {
  assert.equal(grossCourierDeliveryEarnings([]), 0);
  assert.equal(
    grossCourierDeliveryEarnings([
      { deliveryFeePesewas: 500 },
      { deliveryFeePesewas: 700 },
      { deliveryFeePesewas: -100 },
    ]),
    1200,
  );
});

test("isCourierEligibleForDispatchAlert requires online, active, phone, bond, and probation for office drops", () => {
  const base = {
    status: "active",
    phone: "0240000001",
    isOnline: true,
    bondEligible: true,
    isOfficeDelivery: false,
    probationGraduated: false,
  };
  assert.equal(isCourierEligibleForDispatchAlert(base), true);
  assert.equal(isCourierEligibleForDispatchAlert({ ...base, isOnline: false }), false);
  assert.equal(isCourierEligibleForDispatchAlert({ ...base, status: "pending" }), false);
  assert.equal(isCourierEligibleForDispatchAlert({ ...base, phone: "   " }), false);
  assert.equal(isCourierEligibleForDispatchAlert({ ...base, bondEligible: false }), false);
  assert.equal(isCourierEligibleForDispatchAlert({ ...base, isOfficeDelivery: true }), false);
  assert.equal(
    isCourierEligibleForDispatchAlert({
      ...base,
      isOfficeDelivery: true,
      probationGraduated: true,
    }),
    true,
  );
});

test("aggregateCourierRating rounds to 1 decimal and ignores out-of-range or other couriers", () => {
  assert.deepEqual(aggregateCourierRating([], "c1"), { average: null, count: 0 });
  assert.deepEqual(aggregateCourierRating([], null), { average: null, count: 0 });
  assert.deepEqual(
    aggregateCourierRating(
      [
        { courierId: "c1", rating: 5 },
        { courierId: "c1", rating: 4 },
        { courierId: "c1", rating: 4 },
        { courierId: "c1", rating: 0 },
        { courierId: "c2", rating: 1 },
      ],
      "c1",
    ),
    { average: 4.3, count: 3 },
  );
});

test("isSafeDeliveryProofUrl allows https and bounded raster data URLs only", () => {
  assert.equal(isSafeDeliveryProofUrl("https://cdn.example.com/proof.webp"), true);
  assert.equal(isSafeDeliveryProofUrl("data:image/webp;base64,UklGRh4AAABXRUJQVlA4"), true);
  assert.equal(isSafeDeliveryProofUrl("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(isSafeDeliveryProofUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isSafeDeliveryProofUrl("javascript:alert(1)"), false);
  assert.equal(isSafeDeliveryProofUrl("http://insecure.example.com/a.jpg"), false);
  assert.equal(isSafeDeliveryProofUrl(""), false);
  assert.equal(
    isSafeDeliveryProofUrl(
      `data:image/webp;base64,${"A".repeat(DELIVERY_PROOF_MAX_DATA_URL_CHARS)}`,
    ),
    false,
  );
});

test("validateDeliveryProof requires exact 4-digit PIN or safe fallback photo URL", () => {
  assert.deepEqual(validateDeliveryProof({ expectedCode: "4821" }), {
    ok: false,
    reason: "missing",
  });
  assert.deepEqual(validateDeliveryProof({ expectedCode: "4821", code: "12" }), {
    ok: false,
    reason: "invalid_pin_format",
  });
  assert.deepEqual(validateDeliveryProof({ expectedCode: "4821", code: "9999" }), {
    ok: false,
    reason: "wrong_pin",
  });
  assert.deepEqual(validateDeliveryProof({ expectedCode: "4821", code: " 48-21 " }), {
    ok: true,
    method: "pin",
    cleanCode: "4821",
  });
  assert.deepEqual(
    validateDeliveryProof({ expectedCode: "4821", photoUrl: "javascript:void(0)" }),
    { ok: false, reason: "invalid_photo" },
  );
  assert.deepEqual(
    validateDeliveryProof({
      expectedCode: "4821",
      photoUrl: "https://storage.supabase.co/delivery-proofs/order-1.webp",
    }),
    {
      ok: true,
      method: "photo",
      photoUrl: "https://storage.supabase.co/delivery-proofs/order-1.webp",
    },
  );
});

test("resolveKorapayOrderCharge collects food subtotal only and leaves delivery cash to courier", () => {
  assert.deepEqual(
    resolveKorapayOrderCharge({
      foodTotalPesewas: 4500,
      deliveryFeePesewas: 500,
      paymentMode: "momo",
      paymentProvider: "korapay",
      momoConfirmed: false,
      status: "awaiting_payment",
    }),
    { payable: true, chargePesewas: 4500, cashDueToCourierPesewas: 500 },
  );
  assert.equal(
    resolveKorapayOrderCharge({
      foodTotalPesewas: 4500,
      deliveryFeePesewas: 500,
      paymentMode: "cash",
      momoConfirmed: true,
      status: "placed",
    }).payable,
    false,
  );
  assert.equal(
    resolveKorapayOrderCharge({
      foodTotalPesewas: 4500,
      deliveryFeePesewas: 500,
      paymentMode: "momo",
      paymentProvider: "korapay",
      momoConfirmed: true,
      status: "placed",
    }).payable,
    false,
  );
  assert.equal(
    resolveKorapayOrderCharge({
      foodTotalPesewas: 4500,
      deliveryFeePesewas: 500,
      paymentMode: "momo",
      paymentProvider: "korapay",
      momoConfirmed: false,
      status: "cancelled",
    }).payable,
    false,
  );
});

test("referral credit & promo reduce customer KoraPay charge while vendor still earns on gross food total", () => {
  const customerCharge = resolveKorapayOrderCharge({
    foodTotalPesewas: 5000, // GH¢50.00 gross meal
    discountPesewas: 500, // GH¢5.00 promo or first-order referral discount
    referralCreditUsedPesewas: 500, // GH¢5.00 referral credit redeemed
    deliveryFeePesewas: 500,
    paymentMode: "momo",
    paymentProvider: "korapay",
    momoConfirmed: false,
    status: "awaiting_payment",
  });
  assert.deepEqual(customerCharge, {
    payable: true,
    chargePesewas: 4000, // Customer pays GH¢40.00
    cashDueToCourierPesewas: 500,
  });

  // Vendor split MUST still be computed on FULL GH¢50.00 gross food total (5000), never 4000!
  const vendorSplit = computeKorapayVendorSplit(5000, 800);
  assert.deepEqual(vendorSplit, {
    grossFoodPesewas: 5000,
    commissionBps: 800,
    commissionPesewas: 400,
    vendorNetPesewas: 4600,
    feeBorneBy: "platform",
  });
});

test("customerFoodPayablePesewas and computeWeeklyCommissionOffset keep Cash/MoMo vendors whole", () => {
  // Single GH¢70.00 order with GH¢5.00 discount -> customer pays GH¢65.00
  assert.equal(customerFoodPayablePesewas({ foodTotalPesewas: 7000, discountPesewas: 500 }), 6500);

  // Weekly commission on 10% (1000 bps) for GH¢70.00 gross = GH¢7.00
  // Minus GH¢5.00 discount offset => vendor owes only GH¢2.00 net (total kept = 65 + 5 = 70)
  const partialOffset = computeWeeklyCommissionOffset(
    [{ foodTotalPesewas: 7000, commissionBpsSnapshot: 1000, discountPesewas: 500 }],
    800,
  );
  assert.deepEqual(partialOffset, {
    orderCount: 1,
    foodSubtotalPesewas: 7000,
    grossCommissionPesewas: 700,
    discountReimbursementPesewas: 500,
    amountDuePesewas: 200,
    vendorCreditSurplusPesewas: 0,
  });

  // When discount offset exceeds gross commission (GH¢4.00 comm vs GH¢5.00 discount),
  // amountDue floors at 0 and Chopify owes GH¢1.00 surplus credit back to the kitchen.
  const surplusOffset = computeWeeklyCommissionOffset(
    [{ foodTotalPesewas: 5000, commissionBpsSnapshot: 800, referralCreditUsedPesewas: 500 }],
    800,
  );
  assert.deepEqual(surplusOffset, {
    orderCount: 1,
    foodSubtotalPesewas: 5000,
    grossCommissionPesewas: 400,
    discountReimbursementPesewas: 500,
    amountDuePesewas: 0,
    vendorCreditSurplusPesewas: 100,
  });
});

test("aggregateVendorRating and aggregateDishRatings compute 1-decimal averages", () => {
  assert.deepEqual(aggregateVendorRating([], "v1"), { average: null, count: 0 });
  assert.deepEqual(
    aggregateVendorRating(
      [
        { vendorId: "v1", rating: 5 },
        { vendorId: "v1", rating: 4 },
        { vendorId: "v1", rating: 6 },
        { vendorId: "v2", rating: 2 },
      ],
      "v1",
    ),
    { average: 4.5, count: 2 },
  );
  assert.deepEqual(
    aggregateDishRatings([
      { menuItemId: "d1", rating: 5 },
      { menuItemId: "d1", rating: 4 },
      { menuItemId: "d1", rating: 5 },
      { menuItemId: "d2", rating: 3 },
      { menuItemId: "d2", rating: -1 },
    ]),
    {
      d1: { average: 4.7, count: 3 },
      d2: { average: 3, count: 1 },
    },
  );
});

test("computeKorapayVendorSplit retains 10% or 8% and marks fees borne by platform", () => {
  assert.deepEqual(computeKorapayVendorSplit(10_000, 1000), {
    grossFoodPesewas: 10_000,
    commissionBps: 1000,
    commissionPesewas: 1000,
    vendorNetPesewas: 9000,
    feeBorneBy: "platform",
  });
  assert.deepEqual(computeKorapayVendorSplit(10_000, 800), {
    grossFoodPesewas: 10_000,
    commissionBps: 800,
    commissionPesewas: 800,
    vendorNetPesewas: 9200,
    feeBorneBy: "platform",
  });
  // Rounding keeps commission + net === gross exactly
  const odd = computeKorapayVendorSplit(3333, 800);
  assert.equal(odd.commissionPesewas + odd.vendorNetPesewas, 3333);
  assert.equal(odd.feeBorneBy, "platform");
});

test("computeNextDaySettlementIso returns next UTC midnight (Africa/Accra UTC+0)", () => {
  assert.equal(computeNextDaySettlementIso("2026-05-12T10:45:19.123Z"), "2026-05-13T00:00:00.000Z");
  assert.equal(computeNextDaySettlementIso("2026-12-31T23:59:59.999Z"), "2027-01-01T00:00:00.000Z");
});

test("summarizeVendorWallet separates pending vs available and never deducts platform fees from vendor balance", () => {
  const summary = summarizeVendorWallet(
    [
      {
        entryType: "order_credit",
        grossFoodPesewas: 10_000,
        commissionPesewas: 1000,
        netAmountPesewas: 9000,
        platformFeePesewas: 150,
        settlesAt: "2026-05-12T00:00:00.000Z",
      },
      {
        entryType: "order_credit",
        grossFoodPesewas: 5000,
        commissionPesewas: 500,
        netAmountPesewas: 4500,
        platformFeePesewas: 75,
        settlesAt: "2026-05-13T00:00:00.000Z",
      },
      {
        entryType: "payout_debit",
        netAmountPesewas: -3000,
        platformFeePesewas: 100,
        settlesAt: "2026-05-12T09:00:00.000Z",
      },
      {
        entryType: "payout_refund",
        netAmountPesewas: 1000,
        settlesAt: "2026-05-12T10:00:00.000Z",
      },
    ],
    "2026-05-12T12:00:00.000Z",
  );

  assert.equal(summary.availablePesewas, 7000); // 9000 - 3000 + 1000 (fees never subtracted)
  assert.equal(summary.pendingPesewas, 4500);
  assert.equal(summary.totalGrossFoodPesewas, 15_000);
  assert.equal(summary.totalEarnedNetPesewas, 13_500);
  assert.equal(summary.totalCommissionRetainedPesewas, 1500);
  assert.equal(summary.totalWithdrawnPesewas, 2000);
  assert.equal(summary.totalPlatformFeesPesewas, 325);
  assert.equal(summary.nextSettlementAt, "2026-05-13T00:00:00.000Z");
});

test("isOrderCommissionDeductedAtSource and payout normalizers prevent double-billing", () => {
  assert.equal(isOrderCommissionDeductedAtSource({ commissionDeductedAtSource: true }), true);
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "korapay", momoConfirmed: true }),
    true,
  );
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "korapay", momoConfirmed: false }),
    false,
  );
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "manual_momo", momoConfirmed: true }),
    false,
  );
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "cash", momoConfirmed: true }),
    false,
  );
  assert.equal(normalizeVendorPayoutMode("instant_momo"), "instant_momo");
  assert.equal(normalizeVendorPayoutMode("korapay_next_day"), "korapay_next_day");
  assert.equal(normalizeVendorPayoutMode("invalid"), "korapay_next_day");
  assert.equal(normalizeMomoNetwork("mtn"), "mtn");
  assert.equal(normalizeMomoNetwork("telecel"), "telecel");
  assert.equal(normalizeMomoNetwork("airteltigo"), "airteltigo");
  assert.equal(normalizeMomoNetwork("unknown"), "");
});

test("Blue Gate outside-vendor pickup fee is strictly flat GH¢7.00 (700 pesewas)", () => {
  assert.equal(BLUE_GATE_PICKUP_FEE_PESEWAS, 700);
});

test("validateCourierTipPesewas enforces GH¢1.00–GH¢20.00 bounds", () => {
  assert.equal(validateCourierTipPesewas(50).ok, false);
  assert.equal(validateCourierTipPesewas(0).ok, false);
  assert.equal(validateCourierTipPesewas(2_001).ok, false);
  assert.equal(validateCourierTipPesewas(50_000).ok, false);
  assert.equal(validateCourierTipPesewas(Number.NaN).ok, false);
  assert.deepEqual(validateCourierTipPesewas(100), { ok: true, amountPesewas: 100 });
  assert.deepEqual(validateCourierTipPesewas(200), { ok: true, amountPesewas: 200 });
  assert.deepEqual(validateCourierTipPesewas(1000), { ok: true, amountPesewas: 1000 });
  assert.deepEqual(validateCourierTipPesewas(2_000), { ok: true, amountPesewas: 2_000 });
});

test("resolveVendorDashboardMode routes scores <= 5 to simple view and > 5 to full view", () => {
  assert.equal(resolveVendorDashboardMode(1), "simple");
  assert.equal(resolveVendorDashboardMode(5), "simple");
  assert.equal(resolveVendorDashboardMode(6), "full");
  assert.equal(resolveVendorDashboardMode(10), "full");
  assert.equal(resolveVendorDashboardMode(null), "full");
  assert.equal(resolveVendorDashboardMode(undefined), "full");
});

test("isSafePaymentScreenshotUrl accepts HTTPS and bounded raster data URLs only", () => {
  assert.equal(isSafePaymentScreenshotUrl("https://cdn.chopify.shop/receipt.webp"), true);
  assert.equal(isSafePaymentScreenshotUrl("data:image/jpeg;base64,/9j/4AAQSkZJRg=="), true);
  assert.equal(isSafePaymentScreenshotUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isSafePaymentScreenshotUrl("javascript:alert(1)"), false);
  assert.equal(isSafePaymentScreenshotUrl("http://insecure.example.com/r.png"), false);
});

test("validateCustomOrderRequest validates description, quantity, and integer pesewa budget", () => {
  assert.equal(
    validateCustomOrderRequest({ description: "hi", quantity: 1, estimatedBudgetPesewas: 2500 }).ok,
    false,
  );
  assert.equal(
    validateCustomOrderRequest({
      description: "Extra spicy waakye with tilapia",
      quantity: 0,
      estimatedBudgetPesewas: 3500,
    }).ok,
    false,
  );
  assert.equal(
    validateCustomOrderRequest({
      description: "Extra spicy waakye with tilapia",
      quantity: 2,
      estimatedBudgetPesewas: 300,
    }).ok,
    false,
  );
  assert.deepEqual(
    validateCustomOrderRequest({
      description: "  Plain rice   with kontomire & tilapia ",
      quantity: 2,
      estimatedBudgetPesewas: 4500,
    }),
    {
      ok: true,
      description: "Plain rice with kontomire & tilapia",
      quantity: 2,
      estimatedBudgetPesewas: 4500,
    },
  );
});

test("mapNetworkToKorapayStkNetwork and normalizeGhanaMomoLocalNumber format KoraPay STK payloads", () => {
  assert.equal(mapNetworkToKorapayStkNetwork("mtn"), "MTN");
  assert.equal(mapNetworkToKorapayStkNetwork("telecel"), "Vodafone");
  assert.equal(mapNetworkToKorapayStkNetwork("airteltigo"), "AirtelTigo");
  assert.equal(mapNetworkToKorapayStkNetwork("other"), "");

  assert.equal(normalizeGhanaMomoLocalNumber("+233 24 123 4567"), "0241234567");
  assert.equal(normalizeGhanaMomoLocalNumber("233501112233"), "0501112233");
  assert.equal(normalizeGhanaMomoLocalNumber("0241234567"), "0241234567");
  assert.equal(normalizeGhanaMomoLocalNumber("241234567"), "0241234567");
  assert.equal(normalizeGhanaMomoLocalNumber("1234"), "");

  assert.equal(normalizeGhanaMomoInternationalNumber("0241234567"), "233241234567");
  assert.equal(normalizeGhanaMomoInternationalNumber("+233 50 111 2233"), "233501112233");
  assert.equal(normalizeGhanaMomoInternationalNumber("bad"), "");
});

test("isVendorApprovedForCatalog and isCourierFullyVerified enforce admin approval gates", () => {
  assert.equal(isVendorApprovedForCatalog({ status: "pending" }), false);
  assert.equal(isVendorApprovedForCatalog({ status: "suspended" }), false);
  assert.equal(isVendorApprovedForCatalog({ status: "active", deleted: true }), false);
  assert.equal(isVendorApprovedForCatalog({ status: "active" }), true);
  assert.equal(isVendorApprovedForCatalog({ status: "paused" }), true);

  assert.equal(isCourierFullyVerified({ status: "active", livenessStatus: "verified" }), true);
  assert.equal(isCourierFullyVerified({ status: "pending", livenessStatus: "verified" }), false);
  assert.equal(isCourierFullyVerified({ status: "active", livenessStatus: "submitted" }), false);
  assert.equal(
    isCourierFullyVerified({ status: "active", livenessStatus: "not_submitted" }),
    false,
  );
  assert.equal(isCourierFullyVerified({ status: "suspended", livenessStatus: "verified" }), false);
});
