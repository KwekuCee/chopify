import assert from "node:assert/strict";
import test from "node:test";
import {
  VENDOR_FILTERED_ORDERS_CSV_HEADERS,
  buildVendorFilteredOrdersCsvRows,
  computeAllVendorWithdrawalBuckets,
  computeVendorMoolreWithdrawalBreakdown,
  findOrphanedVendorWithdrawalGroups,
  isOrderEligibleForMoolreWithdrawal,
  isOrderInWithdrawalPeriod,
  type MinimalWithdrawalOrder,
  type OrphanedWithdrawalOrderLike,
} from "../lib/vendor-withdrawal.ts";

const NOW = "2026-12-24T15:30:00.000Z";

function makeOrder(overrides: Partial<MinimalWithdrawalOrder> = {}): MinimalWithdrawalOrder {
  return {
    id: "ord-1",
    orderNumber: "CH-1001",
    vendorId: "vendor-a",
    foodTotalPesewas: 10000, // GH¢100.00
    paymentProvider: "moolre",
    momoConfirmed: true,
    vendorPayoutStatus: "queued",
    status: "delivered",
    createdAt: "2026-12-24T10:00:00.000Z",
    ...overrides,
  };
}

test("isOrderEligibleForMoolreWithdrawal accepts only verified unwithdrawn Moolre orders", () => {
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ paymentProvider: "moolre" })), true);
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ paymentProvider: "korapay" })), true);

  // Scope by vendorId when provided
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder(), "vendor-a"), true);
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder(), "vendor-b"), false);

  // Reject non-Moolre, unconfirmed, cancelled, awaiting payment, already paid/processing, zero amount
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ paymentProvider: "cash" })), false);
  assert.equal(
    isOrderEligibleForMoolreWithdrawal(makeOrder({ paymentProvider: "manual_momo" })),
    false,
  );
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ momoConfirmed: false })), false);
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ status: "cancelled" })), false);
  assert.equal(
    isOrderEligibleForMoolreWithdrawal(makeOrder({ status: "awaiting_payment" })),
    false,
  );
  assert.equal(
    isOrderEligibleForMoolreWithdrawal(makeOrder({ vendorPayoutStatus: "paid" })),
    false,
  );
  assert.equal(
    isOrderEligibleForMoolreWithdrawal(makeOrder({ vendorPayoutStatus: "processing" })),
    false,
  );
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ foodTotalPesewas: 0 })), false);
  assert.equal(isOrderEligibleForMoolreWithdrawal(makeOrder({ foodTotalPesewas: -500 })), false);

  // Failed payouts can be retried
  assert.equal(
    isOrderEligibleForMoolreWithdrawal(makeOrder({ vendorPayoutStatus: "failed" })),
    true,
  );
});

test("isOrderInWithdrawalPeriod respects Ghana calendar day boundaries", () => {
  const today = { createdAt: "2026-12-24T00:05:00.000Z" };
  const yesterday = { createdAt: "2026-12-23T23:55:00.000Z" };
  const sixDaysAgo = { createdAt: "2026-12-18T08:00:00.000Z" };
  const sevenDaysAgo = { createdAt: "2026-12-17T23:59:59.000Z" };

  assert.equal(isOrderInWithdrawalPeriod(today, "daily", NOW), true);
  assert.equal(isOrderInWithdrawalPeriod(yesterday, "daily", NOW), false);

  assert.equal(isOrderInWithdrawalPeriod(today, "weekly", NOW), true);
  assert.equal(isOrderInWithdrawalPeriod(yesterday, "weekly", NOW), true);
  assert.equal(isOrderInWithdrawalPeriod(sixDaysAgo, "weekly", NOW), true);
  assert.equal(isOrderInWithdrawalPeriod(sevenDaysAgo, "weekly", NOW), false);

  assert.equal(isOrderInWithdrawalPeriod(sevenDaysAgo, "all", NOW), true);
  assert.equal(isOrderInWithdrawalPeriod({ createdAt: "" }, "daily", NOW), false);
});

test("computeVendorMoolreWithdrawalBreakdown and buckets apply exact 8% / 92% integer-pesewa split", () => {
  const orders: MinimalWithdrawalOrder[] = [
    makeOrder({ id: "today-1", orderNumber: "CH-1", foodTotalPesewas: 10000, createdAt: NOW }),
    makeOrder({
      id: "today-snapshot",
      orderNumber: "CH-2",
      foodTotalPesewas: 10000,
      commissionBpsSnapshot: 1000, // 10% snapshot override
      createdAt: "2026-12-24T08:00:00.000Z",
    }),
    makeOrder({
      id: "week-1",
      orderNumber: "CH-3",
      foodTotalPesewas: 5000,
      createdAt: "2026-12-20T12:00:00.000Z",
    }),
    makeOrder({
      id: "older-1",
      orderNumber: "CH-4",
      foodTotalPesewas: 2500,
      createdAt: "2026-12-01T12:00:00.000Z",
    }),
    // Excluded orders
    makeOrder({ id: "cash-1", paymentProvider: "cash", foodTotalPesewas: 9000, createdAt: NOW }),
    makeOrder({
      id: "manual-1",
      paymentProvider: "manual_momo",
      foodTotalPesewas: 9000,
      createdAt: NOW,
    }),
    makeOrder({ id: "paid-1", vendorPayoutStatus: "paid", foodTotalPesewas: 9000, createdAt: NOW }),
    makeOrder({ id: "other-vendor", vendorId: "vendor-b", foodTotalPesewas: 9000, createdAt: NOW }),
  ];

  const buckets = computeAllVendorWithdrawalBuckets(orders, 800, NOW, "vendor-a");

  assert.equal(buckets.daily.orderCount, 2);
  assert.equal(buckets.daily.grossFoodPesewas, 20000);
  assert.equal(buckets.daily.commissionPesewas, 1800); // 800 + 1000
  assert.equal(buckets.daily.netWithdrawablePesewas, 18200); // 9200 + 9000
  assert.deepEqual(buckets.daily.orderIds, ["today-1", "today-snapshot"]);

  assert.equal(buckets.weekly.orderCount, 3);
  assert.equal(buckets.weekly.grossFoodPesewas, 25000);
  assert.equal(buckets.weekly.commissionPesewas, 2200); // 1800 + 400
  assert.equal(buckets.weekly.netWithdrawablePesewas, 22800);

  assert.equal(buckets.all.orderCount, 4);
  assert.equal(buckets.all.grossFoodPesewas, 27500);
  assert.equal(buckets.all.commissionPesewas, 2400); // 2200 + 200
  assert.equal(buckets.all.netWithdrawablePesewas, 25100);

  const single = computeVendorMoolreWithdrawalBreakdown(orders, "daily", 800, NOW, "vendor-a");
  assert.deepEqual(single, buckets.daily);
});

test("buildVendorFilteredOrdersCsvRows formats vendor order fields cleanly", () => {
  assert.equal(VENDOR_FILTERED_ORDERS_CSV_HEADERS.length, 12);
  const rows = buildVendorFilteredOrdersCsvRows([
    {
      orderNumber: "CH-2002",
      status: "out_for_delivery",
      customerLabel: "Ama Mensah",
      items: [
        { quantity: 2, name: "Waakye" },
        { quantity: 1, name: "Sobolo" },
      ],
      foodTotalPesewas: 6550,
      paymentMode: "momo",
      paymentProvider: "moolre",
      momoConfirmed: true,
      deliveryType: "office",
      dropPoint: "Block B Room 4",
      deliveryWindow: "outside_break",
      requestedDeliveryTime: "15:00",
      assignedCourierName: "Kojo",
      createdAt: NOW,
    },
    {
      orderNumber: "CH-2003",
      status: "pending",
      customerLabel: "Kofi",
      items: [],
      foodTotalPesewas: 3000,
      paymentMode: "cash",
      deliveryType: "handover_point",
      deliveryWindow: "lunch_break",
    },
  ]);

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], [
    "CH-2002",
    "out for delivery",
    "Ama Mensah",
    "2x Waakye; 1x Sobolo",
    "65.50",
    "Moolre",
    "Paid & verified",
    "Office drop",
    "Block B Room 4",
    "15:00",
    "Kojo",
    NOW,
  ]);
  assert.deepEqual(rows[1], [
    "CH-2003",
    "pending",
    "Kofi",
    "Lunch order",
    "30.00",
    "Cash",
    "Pay on delivery",
    "Gate handover",
    "",
    "Lunch break",
    "",
    "",
  ]);
});

test("findOrphanedVendorWithdrawalGroups isolates stuck CHOPPAY processing orders past minAgeMs", () => {
  const nowMs = Date.parse(NOW);
  const oldIso = new Date(nowMs - 5 * 60 * 1000).toISOString();
  const freshIso = new Date(nowMs - 10 * 1000).toISOString();

  const orders: OrphanedWithdrawalOrderLike[] = [
    {
      ...makeOrder({
        id: "stuck-1",
        vendorPayoutStatus: "processing",
        updatedAt: oldIso,
      }),
      vendorPayoutReference: "CHOPPAYAAA111",
    },
    {
      ...makeOrder({
        id: "stuck-2",
        vendorPayoutStatus: "processing",
        updatedAt: oldIso,
      }),
      vendorPayoutReference: "CHOPPAYAAA111",
    },
    {
      ...makeOrder({
        id: "fresh-inflight",
        vendorPayoutStatus: "processing",
        updatedAt: freshIso,
      }),
      vendorPayoutReference: "CHOPPAYBBB222",
    },
    {
      ...makeOrder({
        id: "known-payout",
        vendorPayoutStatus: "processing",
        updatedAt: oldIso,
      }),
      vendorPayoutReference: "CHOPPAYKNOWN",
    },
    {
      ...makeOrder({
        id: "other-vendor",
        vendorId: "vendor-b",
        vendorPayoutStatus: "processing",
        updatedAt: oldIso,
      }),
      vendorPayoutReference: "CHOPPAYOTHER",
    },
    {
      ...makeOrder({
        id: "non-choppay-ref",
        vendorPayoutStatus: "processing",
        updatedAt: oldIso,
      }),
      vendorPayoutReference: "LEGACY123",
    },
  ];

  const groups = findOrphanedVendorWithdrawalGroups(
    orders,
    new Set(["CHOPPAYKNOWN"]),
    "vendor-a",
    nowMs,
    60_000,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.reference, "CHOPPAYAAA111");
  assert.deepEqual(
    groups[0]?.orders.map((o) => o.id),
    ["stuck-1", "stuck-2"],
  );
});
