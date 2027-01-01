import test from "node:test";
import assert from "node:assert/strict";
import {
  canAdminConfirmMomo,
  canAdminModifyOrder,
  formatOrderStatusLabel,
  getOrderStatusTone,
  isOrderTerminalCancelled,
  validateAdminOrderUpdate,
} from "./admin-order-rules";

test("cancelled orders cannot be confirmed or reopened", () => {
  const cancelledMomo = {
    status: "cancelled" as const,
    paymentMode: "momo" as const,
    paymentProvider: "manual_momo" as const,
    momoConfirmed: false,
  };

  assert.equal(isOrderTerminalCancelled(cancelledMomo), true);
  assert.equal(canAdminModifyOrder(cancelledMomo), false);
  assert.equal(canAdminConfirmMomo(cancelledMomo), false);

  const confirmCheck = validateAdminOrderUpdate("cancelled", { momoConfirmed: true });
  assert.equal(confirmCheck.ok, false);

  const reopenCheck = validateAdminOrderUpdate("cancelled", { status: "placed" });
  assert.equal(reopenCheck.ok, false);
});

test("unconfirmed direct MoMo orders that are active can be confirmed", () => {
  const pendingDirectMomo = {
    status: "awaiting_payment" as const,
    paymentMode: "momo" as const,
    paymentProvider: "manual_momo" as const,
    momoConfirmed: false,
  };
  assert.equal(canAdminModifyOrder(pendingDirectMomo), true);
  assert.equal(canAdminConfirmMomo(pendingDirectMomo), true);

  const korapayMomo = {
    ...pendingDirectMomo,
    paymentProvider: "korapay" as const,
  };
  assert.equal(canAdminConfirmMomo(korapayMomo), false);

  const alreadyConfirmed = {
    ...pendingDirectMomo,
    momoConfirmed: true,
  };
  assert.equal(canAdminConfirmMomo(alreadyConfirmed), false);

  assert.deepEqual(validateAdminOrderUpdate("awaiting_payment", { momoConfirmed: true }), {
    ok: true,
  });
});

test("order status labels and semantic tones map cleanly", () => {
  assert.equal(formatOrderStatusLabel("at_gate"), "At drop");
  assert.equal(formatOrderStatusLabel("cancelled"), "Cancelled");
  assert.equal(getOrderStatusTone("delivered"), "success");
  assert.equal(getOrderStatusTone("cancelled"), "danger");
  assert.equal(getOrderStatusTone("preparing"), "warning");
});
