import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAdminInboxFeed,
  computeCapacityMetrics,
  computeFulfillmentPerformance,
  computeFulfillmentProgress,
  computeOrderStageProgress,
  computeOrderStatusBreakdown,
  computeOrderTrendSeries,
} from "./admin-analytics";
import type { AdminDashboardData, ConnectedOrder } from "./ops-types";

function makeOrder(overrides: Partial<ConnectedOrder> = {}): ConnectedOrder {
  return {
    id: overrides.id ?? "ord-1",
    orderNumber: overrides.orderNumber ?? "CH-1001",
    customerAccountId: "cust-1",
    customerName: "Ama Mensah",
    customerPhone: "0240000001",
    vendorId: "v-1",
    vendorName: "Honey Rod Food Joint",
    deliveryType: "handover",
    dropPoint: "Parliament Main Gate",
    deliveryContactPhone: "0240000001",
    handoverCode: "4821",
    items: [{ id: "i-1", name: "Jollof & Chicken", quantity: 1, price_pesewas: 4000 }],
    foodTotalPesewas: 4000,
    deliveryFeePesewas: 500,
    serviceChargePesewas: 150,
    paymentMode: "momo",
    momoConfirmed: true,
    status: "delivered",
    notes: "",
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T11:30:00.000Z",
    ...overrides,
  } as ConnectedOrder;
}

test("computeFulfillmentProgress handles live, pending, and delivered scopes accurately", () => {
  const orders: ConnectedOrder[] = [
    makeOrder({ id: "1", status: "delivered", foodTotalPesewas: 5000 }),
    makeOrder({ id: "2", status: "ready", foodTotalPesewas: 4000 }),
    makeOrder({ id: "3", status: "placed", foodTotalPesewas: 3000 }),
    makeOrder({ id: "4", status: "cancelled", foodTotalPesewas: 9999 }),
  ];

  const live = computeFulfillmentProgress(orders, 10, "live");
  assert.equal(live.liveCount, 1);
  assert.equal(live.pendingCount, 1);
  assert.equal(live.deliveredCount, 1);
  assert.equal(live.totalActiveCount, 3);
  assert.equal(live.slotUtilizationPercent, 30);
  // Weighted average of delivered(100) + ready(72) + placed(25) = 197 / 3 = 66%
  assert.equal(live.progressPercent, 66);

  const delivered = computeFulfillmentProgress(orders, 10, "delivered");
  assert.equal(delivered.progressPercent, 33);
  assert.equal(delivered.scopedCount, 1);

  const empty = computeFulfillmentProgress([], 20, "live");
  assert.equal(empty.progressPercent, 0);
  assert.equal(empty.slotUtilizationPercent, 0);
});

test("computeOrderStageProgress maps every status cleanly", () => {
  assert.equal(computeOrderStageProgress(makeOrder({ status: "awaiting_payment" })).percent, 14);
  assert.equal(computeOrderStageProgress(makeOrder({ status: "preparing" })).percent, 58);
  assert.equal(computeOrderStageProgress(makeOrder({ status: "delivered" })).percent, 100);
  assert.equal(computeOrderStageProgress(makeOrder({ status: "cancelled" })).percent, 0);
  assert.equal(computeOrderStageProgress(makeOrder({ status: "cancelled" })).tone, "danger");
});

test("computeOrderTrendSeries builds exact 7-day series anchored to latest date", () => {
  const orders = [
    makeOrder({
      id: "1",
      createdAt: "2026-12-28T09:00:00.000Z",
      status: "delivered",
      foodTotalPesewas: 5000,
    }),
    makeOrder({
      id: "2",
      createdAt: "2026-12-28T11:00:00.000Z",
      status: "preparing",
      foodTotalPesewas: 3000,
    }),
    makeOrder({
      id: "3",
      createdAt: "2026-12-26T10:00:00.000Z",
      status: "cancelled",
      foodTotalPesewas: 2000,
    }),
  ];

  const series = computeOrderTrendSeries(orders, 7, new Date("2026-12-28T12:00:00.000Z"));
  assert.equal(series.length, 7);
  const last = series[series.length - 1]!;
  assert.equal(last.key, "2026-12-28");
  assert.equal(last.orders, 2);
  assert.equal(last.delivered, 1);
  assert.equal(last.onTimePct, 50);
  assert.ok(last.gmvGhs > 0);
});

test("computeOrderStatusBreakdown and computeFulfillmentPerformance ignore cancelled in completion rate", () => {
  const orders = [
    makeOrder({ id: "1", status: "delivered" }),
    makeOrder({ id: "2", status: "delivered" }),
    makeOrder({ id: "3", status: "preparing" }),
    makeOrder({ id: "4", status: "cancelled" }),
  ];

  const breakdown = computeOrderStatusBreakdown(orders);
  assert.equal(breakdown.find((s) => s.key === "delivered")?.percent, 50);
  assert.equal(breakdown.find((s) => s.key === "in_progress")?.percent, 25);
  assert.equal(breakdown.find((s) => s.key === "cancelled")?.percent, 25);

  const perf = computeFulfillmentPerformance(orders);
  assert.equal(perf.deliveredCount, 2);
  assert.equal(perf.validCount, 3);
  assert.equal(perf.completionRatePct, 67);
});

test("buildAdminInboxFeed prioritizes unread tickets, approvals, deletions, and payouts", () => {
  const mockData = {
    settings: { maxOrdersPerSlot: 40 },
    orders: [makeOrder()],
    vendors: [{ id: "v1", name: "Auntie Muni", cuisine: "Waakye", status: "pending" }],
    couriers: [
      {
        id: "c1",
        fullName: "Kofi Rider",
        preferredZone: "Ministries",
        status: "pending",
        isOnline: false,
        updatedAt: "2026-12-28T10:00:00.000Z",
      },
    ],
    supportTickets: [
      {
        id: "t1",
        ticketNumber: "TK-1",
        senderName: "Esi Boateng",
        subject: "Missing drink",
        message: "No sobolo",
        status: "open",
        createdAt: "2026-12-28T11:00:00.000Z",
      },
    ],
    incidents: [
      {
        id: "inc1",
        ticket: "INC-1",
        category: "Delivery delay",
        summary: "Traffic near gate",
        status: "open",
        createdAt: "2026-12-28T10:30:00.000Z",
      },
    ],
    accountDeletionRequests: [],
    vendorPayouts: [],
    finances: { momoVolumePesewas: 7500, cashVolumePesewas: 2500 },
  } as unknown as AdminDashboardData;

  const feed = buildAdminInboxFeed(mockData, 4);
  assert.equal(feed.length, 4);
  assert.equal(feed[0]?.unread, true);

  const cap = computeCapacityMetrics(mockData);
  assert.equal(cap.momoSharePct, 75);
  assert.equal(cap.totalCouriers, 1);
});
