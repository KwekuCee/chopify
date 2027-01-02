import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_COURIER_COMMISSION_BPS,
  DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS,
  DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS,
  computeCourierBondCommissionPesewas,
  computeEodUnlockIsoForGhanaDay,
  computeTwoTierDeliverySplit,
  detectInstitutionFromCoords,
  getGhanaEodWindowStatus,
  isBondBelowAlertThreshold,
  isCourierMatchedForGateHandoff,
  isDailyWithdrawalWindowOpenGhana,
  isOrderUnlockedForEodWithdrawal,
  isRiderNearGate,
  resolveCourierTier,
} from "./two-tier-dispatch";

test("GPS geofence auto-detects inside Parliament House & nearest gate vs outside residential address", () => {
  // Inside Parliament House near Blue Gate
  const insideParliament = detectInstitutionFromCoords(5.5534, -0.1925);
  assert.equal(insideParliament.inside, true);
  assert.equal(insideParliament.dispatchTier, "institutional_two_tier");
  assert.equal(insideParliament.institution?.id, "parliament_house");
  assert.equal(insideParliament.nearestGate?.id, "blue_gate");

  // Inside Ministries Enclave
  const insideMinistries = detectInstitutionFromCoords(5.551, -0.2001);
  assert.equal(insideMinistries.inside, true);
  assert.equal(insideMinistries.institution?.id, "ministries_enclave");

  // Outside residential address (East Legon)
  const eastLegon = detectInstitutionFromCoords(5.635, -0.157);
  assert.equal(eastLegon.inside, false);
  assert.equal(eastLegon.dispatchTier, "direct_one_tier");
  assert.equal(eastLegon.institution, null);
});

test("gate proximity check triggers when outside motorcycle rider reaches Blue Gate", () => {
  assert.equal(
    isRiderNearGate({
      riderLat: 5.5536,
      riderLng: -0.1923,
      gateLat: 5.5535,
      gateLng: -0.1924,
    }),
    true,
  );
  assert.equal(
    isRiderNearGate({
      riderLat: 5.565,
      riderLng: -0.185,
      gateLat: 5.5535,
      gateLng: -0.1924,
    }),
    false,
  );
});

test("two-tier delivery fee split deducts GH¢5 break / GH¢7 off-break for foot courier and applies configurable 20% commission", () => {
  // Break period: GH¢20 total delivery -> GH¢5 foot courier, GH¢15 motorcycle rider; 20% commission
  const breakSplit = computeTwoTierDeliverySplit({
    totalDeliveryFeePesewas: 2000,
    dispatchTier: "institutional_two_tier",
    deliveryWindow: "break",
    courierCommissionBps: DEFAULT_COURIER_COMMISSION_BPS,
  });
  assert.equal(breakSplit.footCourierGrossPesewas, DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS);
  assert.equal(breakSplit.footCourierCommissionPesewas, 100); // 20% of GH¢5 = GH¢1
  assert.equal(breakSplit.footCourierNetPesewas, 400); // GH¢4 net
  assert.equal(breakSplit.outsideRiderGrossPesewas, 1500); // GH¢15 remaining
  assert.equal(breakSplit.outsideRiderCommissionPesewas, 300); // 20% of GH¢15 = GH¢3
  assert.equal(breakSplit.outsideRiderNetPesewas, 1200); // GH¢12 net
  assert.equal(breakSplit.totalPlatformCommissionPesewas, 400); // GH¢4 total commission

  // Outside break period: GH¢20 total -> GH¢7 foot courier, GH¢13 motorcycle rider; 20% commission
  const offBreakSplit = computeTwoTierDeliverySplit({
    totalDeliveryFeePesewas: 2000,
    dispatchTier: "institutional_two_tier",
    deliveryWindow: "outside_break",
    courierCommissionBps: 2000,
  });
  assert.equal(offBreakSplit.footCourierGrossPesewas, DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS);
  assert.equal(offBreakSplit.footCourierCommissionPesewas, 140); // 20% of GH¢7 = GH¢1.40
  assert.equal(offBreakSplit.footCourierNetPesewas, 560); // GH¢5.60 net
  assert.equal(offBreakSplit.outsideRiderGrossPesewas, 1300); // GH¢13 remaining
  assert.equal(offBreakSplit.outsideRiderCommissionPesewas, 260); // 20% of GH¢13 = GH¢2.60
  assert.equal(offBreakSplit.outsideRiderNetPesewas, 1040); // GH¢10.40 net

  // Direct 1-tier outside order with custom Admin rate (15% = 1500 bps)
  const directSplit = computeTwoTierDeliverySplit({
    totalDeliveryFeePesewas: 2000,
    dispatchTier: "direct_one_tier",
    courierCommissionBps: 1500,
  });
  assert.equal(directSplit.footCourierGrossPesewas, 0);
  assert.equal(directSplit.outsideRiderGrossPesewas, 2000);
  assert.equal(directSplit.outsideRiderCommissionPesewas, 300);
  assert.equal(directSplit.outsideRiderNetPesewas, 1700);
});

test("6:00 PM – 10:00 PM Ghana time daily withdrawal window unlocks at 18:00 GMT and closes at 22:00 GMT", () => {
  const deliveredAtLunch = "2026-05-12T12:35:00.000Z";
  assert.equal(computeEodUnlockIsoForGhanaDay(deliveredAtLunch), "2026-05-12T18:00:00.000Z");

  // Daily window checks (open strictly 18:00:00 – 21:59:59 GMT)
  assert.equal(isDailyWithdrawalWindowOpenGhana("2026-05-12T17:59:59.000Z"), false);
  assert.equal(isDailyWithdrawalWindowOpenGhana("2026-05-12T18:00:00.000Z"), true);
  assert.equal(isDailyWithdrawalWindowOpenGhana("2026-05-12T21:59:59.000Z"), true);
  assert.equal(isDailyWithdrawalWindowOpenGhana("2026-05-12T22:00:00.000Z"), false);
  assert.equal(isDailyWithdrawalWindowOpenGhana("2026-05-12T23:59:59.000Z"), false);
  assert.equal(isDailyWithdrawalWindowOpenGhana("2026-05-13T09:00:00.000Z"), false);

  // 17:59:59 GMT -> locked
  assert.equal(
    isOrderUnlockedForEodWithdrawal(deliveredAtLunch, "2026-05-12T17:59:59.000Z"),
    false,
  );
  // 18:00:00 GMT -> unlocked!
  assert.equal(isOrderUnlockedForEodWithdrawal(deliveredAtLunch, "2026-05-12T18:00:00.000Z"), true);
  // 21:45:00 GMT -> still unlocked!
  assert.equal(isOrderUnlockedForEodWithdrawal(deliveredAtLunch, "2026-05-12T21:45:00.000Z"), true);
  // 22:00:00 GMT -> window closed again until next day 6:00 PM GMT
  assert.equal(
    isOrderUnlockedForEodWithdrawal(deliveredAtLunch, "2026-05-12T22:00:00.000Z"),
    false,
  );
  // Next morning at 09:00 GMT -> locked again until 6:00 PM GMT!
  assert.equal(
    isOrderUnlockedForEodWithdrawal(deliveredAtLunch, "2026-05-13T09:00:00.000Z"),
    false,
  );
  // Next evening at 18:15 GMT -> unlocked again!
  assert.equal(isOrderUnlockedForEodWithdrawal(deliveredAtLunch, "2026-05-13T18:15:00.000Z"), true);

  const afternoonStatus = getGhanaEodWindowStatus("2026-05-12T15:30:00.000Z");
  assert.equal(afternoonStatus.isOpenForToday, false);
  assert.equal(afternoonStatus.remainingMinutes, 150);

  const eveningStatus = getGhanaEodWindowStatus("2026-05-12T18:05:00.000Z");
  assert.equal(eveningStatus.isOpenForToday, true);
  assert.equal(eveningStatus.remainingMinutes, 0);

  const lateNightStatus = getGhanaEodWindowStatus("2026-05-12T22:15:00.000Z");
  assert.equal(lateNightStatus.isOpenForToday, false);
});

test("20% platform fee deducts from GH¢15 Security Bond and triggers custom low-bond alert", () => {
  // GH¢20 delivery at 20% = GH¢4 (400p) taken from GH¢15 (1500p) bond -> GH¢11 (1100p) remaining
  const deduction = computeCourierBondCommissionPesewas(2000, 2000);
  assert.equal(deduction, 400);
  const bondAfter1 = 1500 - deduction;
  assert.equal(bondAfter1, 1100);
  assert.equal(isBondBelowAlertThreshold(bondAfter1, 500), false);

  // After 3 deliveries of GH¢20: bond is GH¢3 (300p) <= GH¢5 (500p) custom threshold -> ALERT
  const bondAfter3 = 1500 - deduction * 3;
  assert.equal(bondAfter3, 300);
  assert.equal(isBondBelowAlertThreshold(bondAfter3, 500), true);
  assert.equal(isBondBelowAlertThreshold(0, 500), true);
});

test("gate handoff matching alerts only active bonded institutional on-foot couriers at that institution & gate", () => {
  assert.equal(resolveCourierTier({ vehicleType: "foot" }), "institutional_foot");
  assert.equal(resolveCourierTier({ vehicleType: "motorbike" }), "outside_rider");

  // Parliament on-foot courier covering Blue Gate -> MATCH
  assert.equal(
    isCourierMatchedForGateHandoff({
      status: "active",
      isOnline: true,
      bondEligible: true,
      courierTier: "institutional_foot",
      vehicleType: "foot",
      assignedInstitutionId: "parliament_house",
      assignedGateIds: ["blue_gate", "main_gate"],
      targetInstitutionId: "parliament_house",
      targetGateId: "blue_gate",
    }),
    true,
  );

  // Outside motorcycle rider -> NO MATCH for internal foot handoff
  assert.equal(
    isCourierMatchedForGateHandoff({
      status: "active",
      isOnline: true,
      bondEligible: true,
      courierTier: "outside_rider",
      vehicleType: "motorbike",
      assignedInstitutionId: "parliament_house",
      targetInstitutionId: "parliament_house",
      targetGateId: "blue_gate",
    }),
    false,
  );

  // On-foot courier at Ministries -> NO MATCH for Parliament gate drop
  assert.equal(
    isCourierMatchedForGateHandoff({
      status: "active",
      isOnline: true,
      bondEligible: true,
      courierTier: "institutional_foot",
      vehicleType: "foot",
      assignedInstitutionId: "ministries_enclave",
      assignedGateIds: ["ministries_main_gate"],
      targetInstitutionId: "parliament_house",
      targetGateId: "blue_gate",
    }),
    false,
  );
});
