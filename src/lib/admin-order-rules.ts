import type { ConnectedOrder, ConnectedOrderStatus } from "./ops-types";

export type AdminStatusTone = "success" | "warning" | "danger" | "neutral";

/**
 * Cancelled orders are strictly terminal: once cancelled, they can never be
 * confirmed, assigned, or moved back into an active delivery state.
 */
export function isOrderTerminalCancelled(order: Pick<ConnectedOrder, "status">): boolean {
  return order.status === "cancelled";
}

export function canAdminModifyOrder(order: Pick<ConnectedOrder, "status">): boolean {
  return !isOrderTerminalCancelled(order);
}

export function canAdminConfirmMomo(
  order: Pick<ConnectedOrder, "status" | "paymentMode" | "paymentProvider" | "momoConfirmed">,
): boolean {
  if (isOrderTerminalCancelled(order)) return false;
  if (order.paymentMode !== "momo") return false;
  if (order.paymentProvider === "korapay" || order.paymentProvider === "moolre") return false;
  return !order.momoConfirmed;
}

export function validateAdminOrderUpdate(
  currentStatus: ConnectedOrderStatus,
  patch: { status?: ConnectedOrderStatus; momoConfirmed?: boolean },
): { ok: true } | { ok: false; reason: string } {
  if (currentStatus === "cancelled") {
    if (patch.momoConfirmed === true) {
      return {
        ok: false,
        reason: "Cancelled orders cannot be confirmed.",
      };
    }
    if (patch.status && patch.status !== "cancelled") {
      return {
        ok: false,
        reason: "Cancelled orders are final and cannot be reopened.",
      };
    }
  }
  return { ok: true };
}

export function formatOrderStatusLabel(status: ConnectedOrderStatus): string {
  switch (status) {
    case "awaiting_payment":
      return "Awaiting payment";
    case "placed":
      return "Placed";
    case "accepted":
      return "Accepted";
    case "preparing":
      return "Preparing";
    case "ready":
      return "Ready";
    case "picked_up":
      return "Picked up";
    case "at_gate":
      return "At drop";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
    case "locked":
      return "Locked";
    default:
      return String(status);
  }
}

export function getOrderStatusTone(status: ConnectedOrderStatus): AdminStatusTone {
  switch (status) {
    case "delivered":
    case "ready":
      return "success";
    case "awaiting_payment":
    case "placed":
    case "preparing":
    case "picked_up":
    case "at_gate":
      return "warning";
    case "cancelled":
    case "locked":
      return "danger";
    default:
      return "neutral";
  }
}

export function getAdminOrderTotalPesewas(
  order: Pick<ConnectedOrder, "foodTotalPesewas" | "deliveryFeePesewas">,
): number {
  return order.foodTotalPesewas + order.deliveryFeePesewas;
}
