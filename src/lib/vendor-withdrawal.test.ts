import test from "node:test";
import assert from "node:assert/strict";
import {
  computeVendorAutoPayoutSchedule,
  computeVendorDashboardFinancials,
  type MinimalWithdrawalOrder,
} from "./vendor-withdrawal.ts";

test("computeVendorDashboardFinancials calculates gross, commission, net, and pending payouts accurately and reacts to live commission updates", () => {
  const baseOrders: MinimalWithdrawalOrder[] = [
    // Delivered online order (unpaid) — should recalculate when Admin changes commission
    {
      id: "ord-1",
      orderNumber: "CG-1001",
      vendorId: "v-1",
      foodTotalPesewas: 10_000, // GH¢100.00
      commissionBpsSnapshot: 800,
      paymentProvider: "moolre",
      momoConfirmed: true,
      vendorPayoutStatus: "queued",
      status: "delivered",
      createdAt: "2026-05-12T11:00:00.000Z",
      deliveredAt: "2026-05-12T12:00:00.000Z",
    },
    // Preparing online order (in escrow) — unpaid, should also use live commission
    {
      id: "ord-2",
      orderNumber: "CG-1002",
      vendorId: "v-1",
      foodTotalPesewas: 5_000, // GH¢50.00
      commissionBpsSnapshot: 800,
      paymentProvider: "moolre",
      momoConfirmed: true,
      vendorPayoutStatus: "queued",
      status: "preparing",
      createdAt: "2026-05-12T14:00:00.000Z",
    },
    // Already paid historical order — must preserve its historical 8% snapshot even after rate changes to 20%
    {
      id: "ord-3",
      orderNumber: "CG-1000",
      vendorId: "v-1",
      foodTotalPesewas: 10_000, // GH¢100.00
      commissionBpsSnapshot: 800,
      paymentProvider: "moolre",
      momoConfirmed: true,
      vendorPayoutStatus: "paid",
      status: "delivered",
      createdAt: "2026-05-11T12:00:00.000Z",
      deliveredAt: "2026-05-11T13:00:00.000Z",
    },
    // Cancelled order — excluded completely
    {
      id: "ord-cancelled",
      orderNumber: "CG-0999",
      vendorId: "v-1",
      foodTotalPesewas: 8_000,
      paymentProvider: "moolre",
      momoConfirmed: true,
      status: "cancelled",
      createdAt: "2026-05-12T10:00:00.000Z",
    },
  ];

  // At 8% (800 bps) during afternoon (15:00 GMT -> delivered order locked until 6:00 PM GMT)
  const at8Afternoon = computeVendorDashboardFinancials({
    orders: baseOrders,
    commissionBps: 800,
    vendorId: "v-1",
    nowIso: "2026-05-12T15:00:00.000Z",
  });
  assert.equal(at8Afternoon.grossRevenuePesewas, 25_000);
  assert.equal(at8Afternoon.commissionPesewas, 2_000); // 8% of 25000
  assert.equal(at8Afternoon.netRevenuePesewas, 23_000);
  assert.equal(at8Afternoon.readyNowPesewas, 0);
  assert.equal(at8Afternoon.lockedUntilWindowPesewas, 9_200);
  assert.equal(at8Afternoon.inEscrowPesewas, 4_600);
  assert.equal(at8Afternoon.totalPendingPayoutPesewas, 13_800);

  // Admin updates commission tier to 20% (2000 bps) during open window (19:00 GMT -> delivered order ready now!)
  const at20Evening = computeVendorDashboardFinancials({
    orders: baseOrders,
    commissionBps: 2000,
    vendorId: "v-1",
    nowIso: "2026-05-12T19:00:00.000Z",
  });
  assert.equal(at20Evening.grossRevenuePesewas, 25_000);
  // ord-1 (20% of 10000 = 2000) + ord-2 (20% of 5000 = 1000) + ord-3 paid historical (8% of 10000 = 800) = 3800
  assert.equal(at20Evening.commissionPesewas, 3_800);
  assert.equal(at20Evening.netRevenuePesewas, 21_200);
  assert.equal(at20Evening.readyNowPesewas, 8_000); // ord-1 net at 20%
  assert.equal(at20Evening.lockedUntilWindowPesewas, 0);
  assert.equal(at20Evening.inEscrowPesewas, 4_000); // ord-2 net at 20%
  assert.equal(at20Evening.totalPendingPayoutPesewas, 12_000);
});

test("computeVendorAutoPayoutSchedule evaluates Daily (6:00 PM GMT auto, 6-10 PM window) with idempotency", () => {
  // Before 6 PM GMT -> not due, window closed
  const afternoon = computeVendorAutoPayoutSchedule({
    frequency: "daily",
    nowIso: "2026-05-12T16:30:00.000Z",
  });
  assert.equal(afternoon.frequency, "daily");
  assert.equal(afternoon.windowOpen, false);
  assert.equal(afternoon.isAutoPayoutDueNow, false);
  assert.equal(afternoon.periodKey, "daily:2026-05-12");

  // At 6:05 PM GMT -> due now & window open
  const eveningDue = computeVendorAutoPayoutSchedule({
    frequency: "daily",
    nowIso: "2026-05-12T18:05:00.000Z",
  });
  assert.equal(eveningDue.windowOpen, true);
  assert.equal(eveningDue.isAutoPayoutDueNow, true);

  // Already auto-paid for today -> not due again, but manual window stays open until 10:00 PM GMT
  const eveningAlreadyPaid = computeVendorAutoPayoutSchedule({
    frequency: "daily",
    nowIso: "2026-05-12T20:15:00.000Z",
    lastAutoPayoutPeriodKey: "daily:2026-05-12",
  });
  assert.equal(eveningAlreadyPaid.windowOpen, true);
  assert.equal(eveningAlreadyPaid.isAutoPayoutDueNow, false);

  // At 10:00 PM GMT -> manual window closed & not due
  const afterClose = computeVendorAutoPayoutSchedule({
    frequency: "daily",
    nowIso: "2026-05-12T22:00:00.000Z",
  });
  assert.equal(afterClose.windowOpen, false);
  assert.equal(afterClose.isAutoPayoutDueNow, false);
});

test("computeVendorAutoPayoutSchedule evaluates Weekly 7-day cycle auto-payout on Day 7 at 12:00 PM GMT", () => {
  const anchorIso = "2026-05-11T09:00:00.000Z"; // Day 1 = Mon May 11 -> Day 7 = Sun May 17 at 12:00 PM GMT

  // Day 3 (Wed May 13) -> accumulating, not due
  const day3 = computeVendorAutoPayoutSchedule({
    frequency: "weekly",
    cycleAnchorIso: anchorIso,
    nowIso: "2026-05-13T14:00:00.000Z",
  });
  assert.equal(day3.frequency, "weekly");
  assert.equal(day3.cycleDayNumber, 3);
  assert.equal(day3.cycleTotalDays, 7);
  assert.equal(day3.periodKey, "weekly:2026-05-17");
  assert.equal(day3.isAutoPayoutDueNow, false);

  // Day 7 at 11:59 AM GMT -> still 1 min before noon trigger
  const day7Morning = computeVendorAutoPayoutSchedule({
    frequency: "weekly",
    cycleAnchorIso: anchorIso,
    nowIso: "2026-05-17T11:59:00.000Z",
  });
  assert.equal(day7Morning.cycleDayNumber, 7);
  assert.equal(day7Morning.isAutoPayoutDueNow, false);

  // Day 7 at 12:00 PM GMT -> auto-payout due now!
  const day7Noon = computeVendorAutoPayoutSchedule({
    frequency: "weekly",
    cycleAnchorIso: anchorIso,
    nowIso: "2026-05-17T12:00:00.000Z",
  });
  assert.equal(day7Noon.cycleDayNumber, 7);
  assert.equal(day7Noon.isAutoPayoutDueNow, true);

  // Once disbursed for weekly:2026-05-17 -> idempotent, advances next label to next week
  const day7Paid = computeVendorAutoPayoutSchedule({
    frequency: "weekly",
    cycleAnchorIso: anchorIso,
    nowIso: "2026-05-17T12:30:00.000Z",
    lastAutoPayoutPeriodKey: "weekly:2026-05-17",
  });
  assert.equal(day7Paid.isAutoPayoutDueNow, false);
  assert.ok(day7Paid.nextAutoPayoutAtIso.startsWith("2026-05-24T12:00:00"));
});
