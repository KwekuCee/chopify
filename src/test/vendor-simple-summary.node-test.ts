import assert from "node:assert/strict";
import test from "node:test";
import {
  computeVendorSimpleSummary,
  mergeVendorOrdersForSimpleView,
  resolveVendorOrderDisplayStatus,
} from "../lib/vendor-simple-summary.ts";
import type {
  ConnectedOrder,
  VendorWalletEntry,
  VendorWalletSummaryView,
} from "../lib/ops-types.ts";

function makeOrder(overrides: Partial<ConnectedOrder>): ConnectedOrder {
  return {
    id: overrides.id ?? "ord-1",
    orderNumber: overrides.orderNumber ?? "CH-1001",
    vendorId: overrides.vendorId ?? "vendor-1",
    vendorName: "Mama Dee",
    customerName: "Ama",
    customerPhone: "0240000000",
    deliveryType: "handover_point",
    handoverPointId: null,
    dropPoint: "Main gate",
    officeAddress: "",
    deliveryContactPhone: "0240000000",
    items: overrides.items ?? [{ id: "i1", name: "Jollof", price_pesewas: 4000, quantity: 2 }],
    foodTotalPesewas: overrides.foodTotalPesewas ?? 8000,
    deliveryFeePesewas: overrides.deliveryFeePesewas ?? 700,
    paymentMode: overrides.paymentMode ?? "momo",
    momoConfirmed: overrides.momoConfirmed ?? false,
    vendorCashSettled: overrides.vendorCashSettled ?? false,
    notes: "",
    handoverCode: "1234",
    status: overrides.status ?? "placed",
    assignedCourierId: null,
    assignedCourierName: null,
    assignedCourierPhone: null,
    failedHandoverAttempts: 0,
    createdAt: "2026-12-23T10:00:00Z",
    ...overrides,
  };
}

test("mergeVendorOrdersForSimpleView merges preview orders, normalizes vendorId, and applies overrides", () => {
  const connected = [
    makeOrder({ id: "c1", orderNumber: "CH-1", vendorId: " VENDOR-1 ", status: "placed" }),
    makeOrder({ id: "c2", orderNumber: "CH-2", vendorId: "other-vendor", status: "placed" }),
  ];
  const preview = [
    makeOrder({ id: "p1", orderNumber: "CH-1", vendorId: "vendor-1", status: "placed" }),
    makeOrder({ id: "p2", orderNumber: "CH-3", vendorId: "vendor-1", status: "awaiting_payment" }),
  ];

  const merged = mergeVendorOrdersForSimpleView({
    connectedOrders: connected,
    livePreviewOrders: preview,
    vendorId: "vendor-1",
    accountId: "vendor-1",
    statusOverrides: { c1: "accepted" },
    confirmedMomoIds: { p2: true },
  });

  assert.equal(merged.length, 2);
  assert.equal(merged[0]?.orderNumber, "CH-1");
  assert.equal(merged[0]?.status, "accepted");
  assert.equal(merged[1]?.orderNumber, "CH-3");
  assert.equal(merged[1]?.momoConfirmed, true);
});

test("computeVendorSimpleSummary counts Cash and direct MoMo earnings even when walletSummary is zero", () => {
  const orders = [
    makeOrder({ id: "o1", orderNumber: "CH-10", status: "placed", foodTotalPesewas: 5000 }),
    makeOrder({
      id: "o2",
      orderNumber: "CH-11",
      status: "accepted",
      paymentMode: "momo",
      momoConfirmed: true,
      foodTotalPesewas: 8000,
    }),
    makeOrder({
      id: "o3",
      orderNumber: "CH-12",
      status: "delivered",
      paymentMode: "cash",
      foodTotalPesewas: 6000,
    }),
    makeOrder({
      id: "o4",
      orderNumber: "CH-13",
      status: "cancelled",
      paymentMode: "cash",
      momoConfirmed: true,
      foodTotalPesewas: 9900,
    }),
  ];
  const emptyWallet: VendorWalletSummaryView = {
    availablePesewas: 0,
    pendingPesewas: 0,
    totalGrossFoodPesewas: 0,
    totalEarnedNetPesewas: 0,
    totalCommissionRetainedPesewas: 0,
    totalWithdrawnPesewas: 0,
    totalPlatformFeesPesewas: 0,
    nextSettlementAt: null,
  };

  const summary = computeVendorSimpleSummary({
    orders,
    walletSummary: emptyWallet,
    walletEntries: [],
  });

  assert.equal(summary.incomingOrders.length, 1);
  assert.equal(summary.acceptedOrders.length, 1);
  assert.equal(summary.readyOrDoneOrders.length, 1);
  assert.equal(summary.cancelledOrders.length, 1);
  assert.equal(summary.batchFoodPesewas, 19000);
  assert.equal(summary.directConfirmedPesewas, 14000);
  assert.equal(summary.moneyReceivedPesewas, 14000);
  assert.equal(summary.myMoneyDisplayPesewas, 14000);
});

test("computeVendorSimpleSummary combines KoraPay wallet entries and direct orders without double counting", () => {
  const orders = [
    makeOrder({
      id: "kp-1",
      orderNumber: "CH-KP1",
      status: "accepted",
      paymentMode: "momo",
      paymentProvider: "korapay",
      momoConfirmed: true,
      foodTotalPesewas: 10000,
      vendorNetPesewas: 9200,
    }),
    makeOrder({
      id: "kp-2",
      orderNumber: "CH-KP2",
      status: "delivered",
      paymentMode: "momo",
      paymentProvider: "korapay",
      momoConfirmed: true,
      foodTotalPesewas: 5000,
      vendorNetPesewas: 4600,
    }),
    makeOrder({
      id: "cash-1",
      orderNumber: "CH-C1",
      status: "delivered",
      paymentMode: "cash",
      foodTotalPesewas: 3500,
    }),
  ];
  const walletEntries: VendorWalletEntry[] = [
    {
      id: "we-1",
      vendorId: "vendor-1",
      orderId: "kp-1",
      orderNumber: "CH-KP1",
      entryType: "order_credit",
      grossFoodPesewas: 10000,
      commissionBps: 800,
      commissionPesewas: 800,
      netAmountPesewas: 9200,
      platformFeePesewas: 0,
      settlesAt: "2026-12-24T00:00:00Z",
      reference: "ref-1",
      note: "",
      createdAt: "2026-12-23T10:00:00Z",
    },
  ];
  const walletSummary: VendorWalletSummaryView = {
    availablePesewas: 0,
    pendingPesewas: 9200,
    totalGrossFoodPesewas: 10000,
    totalEarnedNetPesewas: 9200,
    totalCommissionRetainedPesewas: 800,
    totalWithdrawnPesewas: 0,
    totalPlatformFeesPesewas: 0,
    nextSettlementAt: "2026-12-24T00:00:00Z",
  };

  const summary = computeVendorSimpleSummary({ orders, walletSummary, walletEntries });

  assert.equal(summary.walletEarnedNetPesewas, 9200);
  assert.equal(summary.korapayFallbackPesewas, 4600);
  assert.equal(summary.directConfirmedPesewas, 3500);
  assert.equal(summary.moneyReceivedPesewas, 17300);
  assert.equal(summary.myMoneyDisplayPesewas, 17300);
  assert.equal(summary.pendingBalancePesewas, 9200);
});

test("resolveVendorOrderDisplayStatus preserves delivered and in-transit statuses over stale ready overrides", () => {
  assert.equal(resolveVendorOrderDisplayStatus("delivered"), "delivered");
  assert.equal(resolveVendorOrderDisplayStatus("delivered", "ready"), "delivered");
  assert.equal(resolveVendorOrderDisplayStatus("delivered", "accepted"), "delivered");
  assert.equal(resolveVendorOrderDisplayStatus("picked_up", "ready"), "picked_up");
  assert.equal(resolveVendorOrderDisplayStatus("at_gate", "ready"), "at_gate");
  assert.equal(resolveVendorOrderDisplayStatus("cancelled", "accepted"), "rejected");
  assert.equal(resolveVendorOrderDisplayStatus("placed", "accepted"), "accepted");

  const merged = mergeVendorOrdersForSimpleView({
    connectedOrders: [
      makeOrder({ id: "d1", orderNumber: "CH-DEL-1", status: "delivered" }),
      makeOrder({ id: "p1", orderNumber: "CH-PK-1", status: "picked_up" }),
    ],
    vendorId: "vendor-1",
    accountId: "vendor-1",
    statusOverrides: { d1: "ready", p1: "ready" },
  });
  assert.equal(merged.find((o) => o.id === "d1")?.status, "delivered");
  assert.equal(merged.find((o) => o.id === "p1")?.status, "picked_up");
});
