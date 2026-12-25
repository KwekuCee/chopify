import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAdminGlobalSearchResults,
  buildGoogleMapsNavUrl,
  computeAdminDailyUnitEconomics,
  computeAdminSlaExceptions,
  computeCourierShiftSummary,
  computeLunchCutoffCountdown,
  computeVendorKitchenInsights,
  deriveKitchenPickupPin,
  filterVendorAuditTrail,
  paginateItems,
  sequenceCourierRouteStops,
} from "../lib/portal-modernization.ts";
import type {
  ConnectedOrder,
  OpsAuditEntry,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
  VendorPayoutRecord,
} from "../lib/ops-types.ts";

function makeOrder(overrides: Partial<ConnectedOrder> = {}): ConnectedOrder {
  return {
    id: overrides.id ?? "ord-1",
    orderNumber: overrides.orderNumber ?? "CH-1001-AA",
    vendorId: overrides.vendorId ?? "v-1",
    vendorName: overrides.vendorName ?? "Mike Den",
    customerName: overrides.customerName ?? "Ama Mensah",
    customerPhone: overrides.customerPhone ?? "0550111222",
    deliveryType: overrides.deliveryType ?? "handover_point",
    handoverPointId: overrides.handoverPointId ?? "hp-main-gate",
    dropPoint: overrides.dropPoint ?? "Parliament House · Main gate",
    officeAddress: overrides.officeAddress ?? "",
    deliveryContactPhone: overrides.deliveryContactPhone ?? "0550111222",
    items: overrides.items ?? [
      { id: "dish-1", name: "Jollof & Chicken", quantity: 2, price_pesewas: 5000 },
    ],
    foodTotalPesewas: overrides.foodTotalPesewas ?? 10000,
    deliveryFeePesewas: overrides.deliveryFeePesewas ?? 500,
    paymentMode: overrides.paymentMode ?? "momo",
    momoConfirmed: overrides.momoConfirmed ?? true,
    notes: overrides.notes ?? "",
    handoverCode: overrides.handoverCode ?? "4321",
    status: overrides.status ?? "preparing",
    assignedCourierId: overrides.assignedCourierId ?? null,
    assignedCourierName: overrides.assignedCourierName ?? null,
    assignedCourierPhone: overrides.assignedCourierPhone ?? null,
    failedHandoverAttempts: overrides.failedHandoverAttempts ?? 0,
    createdAt: overrides.createdAt ?? "2026-12-25T10:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-12-25T10:05:00.000Z",
    ...overrides,
  };
}

test("computeLunchCutoffCountdown distinguishes open, closing_soon, and cutoff_passed in Accra UTC+0", () => {
  const open = computeLunchCutoffCountdown(new Date("2026-12-25T09:15:00.000Z"));
  assert.equal(open.phase, "open");
  assert.equal(open.minutesRemaining, 135);

  const closing = computeLunchCutoffCountdown(new Date("2026-12-25T11:12:00.000Z"));
  assert.equal(closing.phase, "closing_soon");
  assert.equal(closing.minutesRemaining, 18);

  const passed = computeLunchCutoffCountdown(new Date("2026-12-25T11:31:00.000Z"));
  assert.equal(passed.phase, "cutoff_passed");
  assert.equal(passed.minutesRemaining, 0);
});

test("computeVendorKitchenInsights calculates integer-pesewa net 92% earnings and repeat customer rate", () => {
  const orders = [
    makeOrder({
      id: "o1",
      customerPhone: "0550111222",
      foodTotalPesewas: 10000,
      status: "delivered",
      items: [{ id: "d1", name: "Jollof & Chicken", quantity: 2, price_pesewas: 5000 }],
    }),
    makeOrder({
      id: "o2",
      customerPhone: "0550111222",
      foodTotalPesewas: 5000,
      status: "preparing",
      items: [{ id: "d2", name: "Waakye Special", quantity: 1, price_pesewas: 5000 }],
    }),
    makeOrder({
      id: "o3",
      customerPhone: "0240999888",
      foodTotalPesewas: 10000,
      status: "cancelled",
    }),
  ];

  const insights = computeVendorKitchenInsights(orders, 800);
  assert.equal(insights.totalOrders, 2);
  assert.equal(insights.grossFoodPesewas, 15000);
  assert.equal(insights.netFoodPesewas, 13800); // 92% of 15000
  assert.equal(insights.uniqueCustomers, 1);
  assert.equal(insights.repeatCustomerRatePct, 100);
  assert.equal(insights.topDishes[0]?.dishName, "Jollof & Chicken");
  assert.equal(insights.topDishes[0]?.netPesewas, 9200);
});

test("deriveKitchenPickupPin returns stable 4-digit numeric string", () => {
  const pinA = deriveKitchenPickupPin("CH-4183-A8");
  const pinB = deriveKitchenPickupPin("ch-4183-a8");
  assert.equal(pinA, pinB);
  assert.match(pinA, /^\d{4}$/);
});

test("sequenceCourierRouteStops orders pickups first then Accra drop zones with Google Maps URLs", () => {
  const orders = [
    makeOrder({
      id: "o1",
      orderNumber: "CH-1",
      status: "ready",
      vendorName: "Honey Rod",
      dropPoint: "Ridge Hospital Gate",
    }),
    makeOrder({
      id: "o2",
      orderNumber: "CH-2",
      status: "picked_up",
      vendorName: "Mike Den",
      dropPoint: "Parliament House · Main gate",
    }),
    makeOrder({
      id: "o3",
      orderNumber: "CH-3",
      status: "picked_up",
      vendorName: "Mike Den",
      dropPoint: "Blue Gate · PWD",
    }),
  ];

  const stops = sequenceCourierRouteStops(orders);
  assert.equal(stops[0]?.stage, "pickup");
  assert.equal(stops[0]?.label, "Pickup · Honey Rod");
  assert.equal(stops[1]?.stage, "dropoff");
  assert.equal(stops[1]?.label, "Drop · Blue Gate · PWD");
  assert.equal(stops[2]?.label, "Drop · Parliament House · Main gate");
  assert.equal(stops[3]?.label, "Drop · Ridge Hospital Gate");
  assert.ok(stops[0]?.mapsUrl.startsWith("https://www.google.com/maps/dir/?api=1&destination="));
  assert.ok(buildGoogleMapsNavUrl("Osu", 5.5542, -0.1932).includes("5.5542%2C-0.1932"));
});

test("computeCourierShiftSummary computes today's fees, tips, and bag capacity headroom", () => {
  const orders = [
    makeOrder({
      id: "o1",
      status: "delivered",
      deliveryFeePesewas: 500,
      courierTipPesewas: 300,
      deliveredAt: "2026-12-25T12:28:00.000Z",
    }),
    makeOrder({
      id: "o2",
      status: "picked_up",
      items: [{ id: "d1", name: "Jollof", quantity: 3, price_pesewas: 4000 }],
    }),
  ];

  const summary = computeCourierShiftSummary(orders, 6, "2026-12-25");
  assert.equal(summary.completedTodayCount, 1);
  assert.equal(summary.deliveryFeesTodayPesewas, 500);
  assert.equal(summary.tipsTodayPesewas, 300);
  assert.equal(summary.totalEarnedTodayPesewas, 800);
  assert.equal(summary.activePackCount, 3);
  assert.equal(summary.remainingBagSlots, 3);
  assert.equal(summary.bagLoadPct, 50);
});

test("computeAdminSlaExceptions detects late orders, unassigned ready drops, and stuck payouts", () => {
  const nowMs = Date.parse("2026-12-25T12:15:00.000Z");
  const orders = [
    makeOrder({
      id: "o-late",
      orderNumber: "CH-LATE",
      status: "placed",
      createdAt: "2026-12-25T11:50:00.000Z",
      updatedAt: "2026-12-25T11:50:00.000Z",
    }),
    makeOrder({
      id: "o-ready",
      orderNumber: "CH-READY",
      status: "ready",
      updatedAt: "2026-12-25T12:07:00.000Z",
    }),
  ];
  const payouts: VendorPayoutRecord[] = [
    {
      id: "p-1",
      vendorId: "v-1",
      vendorName: "Mike Den",
      reference: "CHOPPAY-STUCK",
      providerReference: "M-1",
      amountPesewas: 9200,
      platformTransferFeePesewas: 0,
      feeBorneBy: "platform",
      destinationMomoNumber: "0550160237",
      destinationMomoName: "Mike",
      destinationNetwork: "mtn",
      status: "processing",
      failureReason: "",
      requestedAt: "2026-12-25T11:40:00.000Z",
      updatedAt: "2026-12-25T11:40:00.000Z",
    },
  ];

  const exceptions = computeAdminSlaExceptions(orders, payouts, nowMs);
  assert.equal(exceptions.length, 3);
  assert.equal(exceptions[0]?.severity, "critical");
  assert.equal(exceptions[0]?.kind, "payout_stuck");
  assert.ok(exceptions.some((e) => e.kind === "order_unaccepted"));
  assert.ok(exceptions.some((e) => e.kind === "ready_unassigned"));
});

test("computeAdminDailyUnitEconomics & buildAdminGlobalSearchResults return accurate integer pesewas and matches", () => {
  const orders = [
    makeOrder({
      id: "o1",
      orderNumber: "CH-9999-ZZ",
      customerName: "Kwame Boateng",
      foodTotalPesewas: 10000,
      deliveryFeePesewas: 500,
      discountPesewas: 500,
      createdAt: "2026-12-25T10:30:00.000Z",
    }),
  ];
  const payouts: VendorPayoutRecord[] = [
    {
      id: "p1",
      vendorId: "v-1",
      vendorName: "Mike Den",
      reference: "CHOPPAY-OK",
      providerReference: "M-2",
      amountPesewas: 9200,
      platformTransferFeePesewas: 0,
      feeBorneBy: "platform",
      destinationMomoNumber: "0550160237",
      destinationMomoName: "Mike",
      destinationNetwork: "mtn",
      status: "paid",
      failureReason: "",
      requestedAt: "2026-12-25T12:40:00.000Z",
      updatedAt: "2026-12-25T12:40:00.000Z",
    },
  ];
  const econ = computeAdminDailyUnitEconomics(orders, payouts, "2026-12-25");
  assert.equal(econ.orderCount, 1);
  assert.equal(econ.platformCommissionPesewas, 800);
  assert.equal(econ.promoBurnPesewas, 500);
  assert.equal(econ.netPlatformContributionPesewas, 300);
  assert.equal(econ.moolrePaidPayoutsPesewas, 9200);

  const vendors: RegisteredVendorSummary[] = [
    {
      id: "v-1",
      name: "Mike Den",
      ownerName: "Mike",
      phone: "0550160237",
      momoNumber: "0550160237",
      payoutMode: "instant_momo",
      cuisine: "Ghanaian",
      shopAddress: "Osu",
      shopLat: null,
      shopLng: null,
      menuMode: "weekly",
      hygieneCertNumber: "",
      hygieneCertExpiry: "",
      commissionBps: 800,
      status: "active",
      source: "signup",
    },
  ];
  const couriers: RegisteredDispatchCourier[] = [];

  const foundOrder = buildAdminGlobalSearchResults("Kwame", { orders, vendors, couriers, payouts });
  assert.equal(foundOrder.length, 1);
  assert.equal(foundOrder[0]?.kind, "order");
  assert.equal(foundOrder[0]?.targetTab, "dispatch");
});

test("paginateItems caps audit pages at 8 per page and clamps out-of-range pages", () => {
  const rows = Array.from({ length: 19 }, (_, idx) => ({ id: `aud-${idx + 1}` }));
  const p1 = paginateItems(rows, 1, 8);
  assert.equal(p1.items.length, 8);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.startIndex, 1);
  assert.equal(p1.endIndex, 8);

  const p3 = paginateItems(rows, 99, 8);
  assert.equal(p3.page, 3);
  assert.equal(p3.items.length, 3);
  assert.equal(p3.startIndex, 17);
  assert.equal(p3.endIndex, 19);

  const empty = paginateItems([], 1, 8);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startIndex, 0);
});

test("filterVendorAuditTrail returns only events matching that vendor's orders, payouts, or kitchen", () => {
  const entries: OpsAuditEntry[] = [
    {
      id: "1",
      timestamp: "10:05 GMT",
      actor: "Ama",
      orderNumber: "CH-1001-AA",
      event: "Order placed",
      reason: "Order submitted to Mike Den.",
    },
    {
      id: "2",
      timestamp: "10:12 GMT",
      actor: "Mike Den",
      orderNumber: "CHOPPAY-99",
      event: "Withdrawal paid",
      reason: "Moolre transfer completed.",
    },
    {
      id: "3",
      timestamp: "10:20 GMT",
      actor: "Other Kitchen",
      orderNumber: "CH-9999-ZZ",
      event: "Order placed",
      reason: "Order submitted to Honey Rod.",
    },
  ];

  const scoped = filterVendorAuditTrail(entries, {
    vendorId: "v-1",
    vendorName: "Mike Den",
    ownerName: "Mike",
    orderNumbers: ["CH-1001-AA"],
    payoutReferences: ["CHOPPAY-99"],
  });
  assert.equal(scoped.length, 2);
  assert.deepEqual(
    scoped.map((e) => e.id),
    ["1", "2"],
  );
});
