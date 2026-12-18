import type { ConnectedOrder, ConnectedOrderStatus } from "./ops-types";

export type CustomerNotificationItem = {
  id: string;
  orderNumber: string;
  title: string;
  detail: string;
  status: ConnectedOrderStatus;
  isActive: boolean;
  timestamp: string;
};

/**
 * Formats a customer name for compact top-bar display:
 * "Michael Kofi" -> "Michael K.", "Ama Serwaa Boateng" -> "Ama B.", "Kwame" -> "Kwame".
 */
export function formatShortUserName(fullName?: string | null, email?: string | null): string {
  const cleanName = (fullName ?? "").trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    const first = parts[0];
    if (first && parts.length >= 2) {
      const last = parts[parts.length - 1];
      const lastInitial = last?.[0]?.toUpperCase();
      if (lastInitial) {
        return `${first} ${lastInitial}.`;
      }
    }
    if (first) return first;
  }

  const cleanEmail = (email ?? "").trim();
  if (cleanEmail) {
    const localPart = cleanEmail.split("@")[0]?.trim();
    if (localPart) return localPart;
  }

  return "Account";
}

export function getUserInitial(fullName?: string | null, email?: string | null): string {
  const source = (fullName ?? "").trim() || (email ?? "").trim() || "Y";
  return source.slice(0, 1).toUpperCase();
}

const INACTIVE_ORDER_STATUSES = new Set<ConnectedOrderStatus>(["delivered", "cancelled", "locked"]);

export function buildCustomerOrderNotifications(
  orders: ConnectedOrder[],
): CustomerNotificationItem[] {
  const sorted = [...orders].sort((a, b) => {
    const aTime = Date.parse(a.updatedAt || a.createdAt) || 0;
    const bTime = Date.parse(b.updatedAt || b.createdAt) || 0;
    return bTime - aTime;
  });

  return sorted.slice(0, 8).map((order) => {
    const isActive = !INACTIVE_ORDER_STATUSES.has(order.status);
    const destination =
      order.deliveryType === "office" && order.officeAddress
        ? order.officeAddress
        : order.dropPoint;
    const courierLabel = order.assignedCourierName?.trim() || "Your courier";

    let title = `Order ${order.orderNumber} placed`;
    let detail = `Sent to ${order.vendorName} · ${destination}`;

    switch (order.status) {
      case "awaiting_payment":
        title = `Order ${order.orderNumber} awaiting payment`;
        detail = `Complete payment for ${order.vendorName}`;
        break;
      case "accepted":
        title = `Kitchen accepted ${order.orderNumber}`;
        detail = `${order.vendorName} confirmed your lunch`;
        break;
      case "preparing":
        title = `Kitchen preparing ${order.orderNumber}`;
        detail = `${order.vendorName} is making your meal fresh`;
        break;
      case "ready":
        title = `Order ${order.orderNumber} ready for pickup`;
        detail = `Awaiting courier pickup at ${order.vendorName}`;
        break;
      case "picked_up":
        title = `Delivery on the way · ${order.orderNumber}`;
        detail = `${courierLabel} is heading to ${destination}`;
        break;
      case "at_gate":
        title = `Courier arrived · ${order.orderNumber}`;
        detail = `Meet ${courierLabel} at ${destination} · Code ${order.handoverCode}`;
        break;
      case "delivered":
        title = `Order ${order.orderNumber} delivered`;
        detail = `Enjoy your meal from ${order.vendorName}`;
        break;
      case "cancelled":
        title = `Order ${order.orderNumber} cancelled`;
        detail = `From ${order.vendorName}`;
        break;
      case "locked":
        title = `Handover locked · ${order.orderNumber}`;
        detail = `Contact support for ${order.vendorName}`;
        break;
      default:
        break;
    }

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      title,
      detail,
      status: order.status,
      isActive,
      timestamp: order.updatedAt || order.createdAt,
    };
  });
}

/** Category and text searches combine rather than replacing one another. */
export function matchesDishSearch(
  item: { name: string; category: string },
  vendorName: string,
  query = "",
  category = "",
): boolean {
  return (
    (!category || item.category === category) &&
    `${item.name} ${vendorName} ${item.category}`.toLowerCase().includes(query.trim().toLowerCase())
  );
}
