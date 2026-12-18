import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateCourierRating,
  deductBondServiceCharge,
  grossCourierDeliveryEarnings,
  isCourierBondEligible,
  isCourierEligibleForDispatchAlert,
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
