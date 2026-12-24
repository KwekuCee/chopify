import assert from "node:assert/strict";
import test from "node:test";
import {
  formatCourierAlertSummary,
  getUnclaimedReadyOrders,
  isCourierAlertEligible,
  isOrderReadyForCourierClaim,
  shouldContinueCourierAlarm,
  type MinimalCourierOrder,
} from "../lib/courier-order-alert.ts";

test("isCourierAlertEligible gates standby & alarm strictly to active, verified, bond-paid couriers", () => {
  assert.equal(
    isCourierAlertEligible({
      role: "courier",
      courierStatus: "active",
      isVerified: true,
      bondSatisfied: true,
    }),
    true,
  );
  assert.equal(
    isCourierAlertEligible({
      role: "courier",
      courierStatus: "pending",
      isVerified: true,
      bondSatisfied: true,
    }),
    false,
  );
  assert.equal(
    isCourierAlertEligible({
      role: "courier",
      courierStatus: "active",
      isVerified: false,
      bondSatisfied: true,
    }),
    false,
  );
  assert.equal(
    isCourierAlertEligible({
      role: "courier",
      courierStatus: "active",
      isVerified: true,
      bondSatisfied: false,
    }),
    false,
  );
  assert.equal(
    isCourierAlertEligible({
      role: "customer",
      courierStatus: "active",
      isVerified: true,
      bondSatisfied: true,
    }),
    false,
  );
});

test("isOrderReadyForCourierClaim respects ready status, unclaimed state, and probation office gate", () => {
  const gateReady: MinimalCourierOrder = {
    id: "o1",
    orderNumber: "CH-1001",
    vendorName: "Auntie Ama",
    dropPoint: "Main Gate",
    deliveryFeePesewas: 800,
    deliveryType: "handover_point",
    status: "ready",
    assignedCourierId: null,
  };
  const officeReady: MinimalCourierOrder = {
    ...gateReady,
    id: "o2",
    orderNumber: "CH-1002",
    deliveryType: "office",
  };
  const claimedReady: MinimalCourierOrder = {
    ...gateReady,
    id: "o3",
    orderNumber: "CH-1003",
    assignedCourierId: "c-1",
  };
  const stillCooking: MinimalCourierOrder = {
    ...gateReady,
    id: "o4",
    orderNumber: "CH-1004",
    status: "preparing",
  };

  assert.equal(isOrderReadyForCourierClaim(gateReady, false), true);
  assert.equal(isOrderReadyForCourierClaim(officeReady, false), false);
  assert.equal(isOrderReadyForCourierClaim(officeReady, true), true);
  assert.equal(isOrderReadyForCourierClaim(claimedReady, true), false);
  assert.equal(isOrderReadyForCourierClaim(stillCooking, true), false);

  assert.deepEqual(
    getUnclaimedReadyOrders([gateReady, officeReady, claimedReady, stillCooking], false).map(
      (o) => o.orderNumber,
    ),
    ["CH-1001"],
  );
  assert.deepEqual(
    getUnclaimedReadyOrders([gateReady, officeReady, claimedReady, stillCooking], true).map(
      (o) => o.orderNumber,
    ),
    ["CH-1001", "CH-1002"],
  );
});

test("shouldContinueCourierAlarm and formatCourierAlertSummary drive urgent ring state", () => {
  assert.equal(
    shouldContinueCourierAlarm({ eligible: true, soundEnabled: true, unclaimedCount: 2 }),
    true,
  );
  assert.equal(
    shouldContinueCourierAlarm({ eligible: true, soundEnabled: false, unclaimedCount: 2 }),
    false,
  );
  assert.equal(
    shouldContinueCourierAlarm({ eligible: false, soundEnabled: true, unclaimedCount: 2 }),
    false,
  );
  assert.equal(
    shouldContinueCourierAlarm({ eligible: true, soundEnabled: true, unclaimedCount: 0 }),
    false,
  );

  const single = formatCourierAlertSummary([
    {
      id: "1",
      orderNumber: "CH-1001",
      vendorName: "Auntie Ama",
      dropPoint: "Main Gate",
      deliveryFeePesewas: 800,
      deliveryType: "handover_point",
      status: "ready",
    },
  ]);
  assert.match(single, /CH-1001/);
  assert.match(single, /Auntie Ama/);
  assert.match(single, /GH¢8\.00/);
});
