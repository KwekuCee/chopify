import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatVendorAlertSummary,
  getActionableUnacceptedOrders,
  isOrderAwaitingVendorAcceptance,
  shouldContinueVendorAlarm,
} from "../lib/vendor-order-alert.ts";

describe("vendor order alarm logic", () => {
  const placedOrder = {
    id: "ord-1",
    orderNumber: "CH-3001",
    vendorId: "vendor-a",
    customerName: "Ama",
    foodTotalPesewas: 4500,
    status: "placed" as const,
    paymentProvider: "korapay",
  };
  const manualMomoPending = {
    id: "ord-2",
    orderNumber: "CH-3002",
    vendorId: "vendor-a",
    customerName: "Kwame",
    foodTotalPesewas: 6000,
    status: "awaiting_payment" as const,
    paymentProvider: "manual_momo",
  };
  const unpaidKorapay = {
    id: "ord-3",
    orderNumber: "CH-3003",
    vendorId: "vendor-a",
    customerName: "Esi",
    foodTotalPesewas: 5000,
    status: "awaiting_payment" as const,
    paymentProvider: "korapay",
  };
  const acceptedOrder = {
    id: "ord-4",
    orderNumber: "CH-3004",
    vendorId: "vendor-a",
    customerName: "Yaw",
    foodTotalPesewas: 3500,
    status: "accepted" as const,
    paymentProvider: "manual_momo",
  };
  const otherVendorOrder = {
    id: "ord-5",
    orderNumber: "CH-3005",
    vendorId: "vendor-b",
    customerName: "Kojo",
    foodTotalPesewas: 3000,
    status: "placed" as const,
    paymentProvider: "manual_momo",
  };

  it("includes only placed and non-KoraPay awaiting_payment orders belonging to this vendor", () => {
    assert.equal(isOrderAwaitingVendorAcceptance(placedOrder, "vendor-a"), true);
    assert.equal(isOrderAwaitingVendorAcceptance(manualMomoPending, "vendor-a"), true);
    assert.equal(isOrderAwaitingVendorAcceptance(unpaidKorapay, "vendor-a"), false);
    assert.equal(isOrderAwaitingVendorAcceptance(acceptedOrder, "vendor-a"), false);
    assert.equal(isOrderAwaitingVendorAcceptance(otherVendorOrder, "vendor-a"), false);

    const actionable = getActionableUnacceptedOrders(
      [placedOrder, manualMomoPending, unpaidKorapay, acceptedOrder, otherVendorOrder],
      "vendor-a",
    );
    assert.deepEqual(
      actionable.map((o) => o.orderNumber),
      ["CH-3001", "CH-3002"],
    );
  });

  it("keeps ringing until actionableCount drops to zero or muted/signed out", () => {
    assert.equal(
      shouldContinueVendorAlarm({ isVendor: true, soundEnabled: true, actionableCount: 2 }),
      true,
    );
    assert.equal(
      shouldContinueVendorAlarm({ isVendor: true, soundEnabled: true, actionableCount: 0 }),
      false,
    );
    assert.equal(
      shouldContinueVendorAlarm({ isVendor: true, soundEnabled: false, actionableCount: 3 }),
      false,
    );
    assert.equal(
      shouldContinueVendorAlarm({ isVendor: false, soundEnabled: true, actionableCount: 3 }),
      false,
    );
  });

  it("formats single and multiple pending order summaries cleanly", () => {
    assert.equal(formatVendorAlertSummary([]), "");
    assert.equal(formatVendorAlertSummary([placedOrder]), "CH-3001 from Ama (GH¢45.00)");
    assert.equal(
      formatVendorAlertSummary([placedOrder, manualMomoPending]),
      "2 orders waiting · Latest: CH-3001 (GH¢45.00)",
    );
  });
});
