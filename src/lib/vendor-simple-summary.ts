import type {
  ConnectedOrder,
  VendorCommissionStatement,
  VendorWalletEntry,
  VendorWalletSummaryView,
} from "./ops-types";

export type VendorOrderOverrideMap = Record<string, ConnectedOrder["status"]>;
export type VendorFlagMap = Record<string, boolean>;
export type VendorPortalOrderStatus =
  | "awaiting_payment"
  | "placed"
  | "accepted"
  | "preparing"
  | "ready"
  | "picked_up"
  | "at_gate"
  | "delivered"
  | "rejected";

const VENDOR_STATUS_RANK: Record<VendorPortalOrderStatus, number> = {
  awaiting_payment: 0,
  placed: 1,
  accepted: 2,
  preparing: 3,
  ready: 4,
  picked_up: 5,
  at_gate: 6,
  delivered: 7,
  rejected: 8,
};

function normalizeToVendorPortalStatus(raw: string | undefined): VendorPortalOrderStatus | null {
  if (!raw) return null;
  if (raw === "cancelled" || raw === "rejected") return "rejected";
  if (
    raw === "awaiting_payment" ||
    raw === "placed" ||
    raw === "accepted" ||
    raw === "preparing" ||
    raw === "ready" ||
    raw === "picked_up" ||
    raw === "at_gate" ||
    raw === "delivered"
  ) {
    return raw;
  }
  return null;
}

/**
 * Resolves the status shown on the vendor dashboard.
 * Preserves courier-driven statuses (`picked_up`, `at_gate`, `delivered`) and ensures
 * stale optimistic overrides (like `ready`) can never downgrade a delivered or cancelled order.
 */
export function resolveVendorOrderDisplayStatus(
  serverStatus: ConnectedOrder["status"] | string,
  localOverride?: string,
): VendorPortalOrderStatus {
  const normalizedServer = normalizeToVendorPortalStatus(serverStatus) ?? "placed";
  const normalizedOverride = normalizeToVendorPortalStatus(localOverride);
  if (!normalizedOverride) return normalizedServer;
  if (normalizedServer === "delivered" || normalizedServer === "rejected") {
    return normalizedServer;
  }
  if (VENDOR_STATUS_RANK[normalizedOverride] < VENDOR_STATUS_RANK[normalizedServer]) {
    return normalizedServer;
  }
  return normalizedOverride;
}

export type VendorSimpleSummary = {
  incomingOrders: ConnectedOrder[];
  acceptedOrders: ConnectedOrder[];
  readyOrDoneOrders: ConnectedOrder[];
  cancelledOrders: ConnectedOrder[];
  activeOrders: ConnectedOrder[];
  confirmedEarningsOrders: ConnectedOrder[];
  totalPlates: number;
  batchFoodPesewas: number;
  walletEarnedNetPesewas: number;
  directConfirmedPesewas: number;
  korapayFallbackPesewas: number;
  moneyReceivedPesewas: number;
  availableBalancePesewas: number;
  pendingBalancePesewas: number;
  myMoneyDisplayPesewas: number;
  weeklyOrdersCount: number;
  weeklyFoodPesewas: number;
  weeklyCommissionDuePesewas: number;
  weeklyGrossCommissionPesewas: number;
  weeklyDiscountOffsetPesewas: number;
  weeklySurplusCreditPesewas: number;
};

function matchesVendorId(orderVendorId: string, vendorId: string, accountId: string): boolean {
  const normOrder = orderVendorId.trim().toLowerCase();
  if (!normOrder) return false;
  const normVendor = vendorId.trim().toLowerCase();
  const normAccount = accountId.trim().toLowerCase();
  if (!normVendor && !normAccount) return false;
  return (
    (Boolean(normVendor) && normOrder === normVendor) ||
    (Boolean(normAccount) && normOrder === normAccount)
  );
}

/**
 * Merges live connected orders with preview orders and local optimistic flags
 * so Simple View displays the exact same orders as the Full Vendor Dashboard.
 */
export function mergeVendorOrdersForSimpleView({
  connectedOrders,
  livePreviewOrders = [],
  vendorId,
  accountId,
  statusOverrides = {},
  confirmedMomoIds = {},
  settledCashIds = {},
}: {
  connectedOrders: ConnectedOrder[];
  livePreviewOrders?: ConnectedOrder[];
  vendorId: string;
  accountId: string;
  statusOverrides?: Record<string, string>;
  confirmedMomoIds?: VendorFlagMap;
  settledCashIds?: VendorFlagMap;
}): ConnectedOrder[] {
  const mapOrder = (order: ConnectedOrder): ConnectedOrder => {
    const displayStatus = resolveVendorOrderDisplayStatus(order.status, statusOverrides[order.id]);
    const resolvedStatus: ConnectedOrder["status"] =
      displayStatus === "rejected" ? "cancelled" : displayStatus;

    const momoConfirmed =
      order.paymentProvider === "korapay"
        ? order.momoConfirmed
        : order.momoConfirmed || Boolean(confirmedMomoIds[order.id]);
    const vendorCashSettled = order.vendorCashSettled || Boolean(settledCashIds[order.id]);

    return {
      ...order,
      status: resolvedStatus,
      momoConfirmed,
      vendorCashSettled,
    };
  };

  const merged: ConnectedOrder[] = [];
  const seenOrderNumbers = new Set<string>();

  for (const raw of connectedOrders) {
    if (!matchesVendorId(raw.vendorId, vendorId, accountId)) continue;
    const mapped = mapOrder(raw);
    merged.push(mapped);
    seenOrderNumbers.add(mapped.orderNumber);
  }

  for (const raw of livePreviewOrders) {
    if (!matchesVendorId(raw.vendorId, vendorId, accountId)) continue;
    if (seenOrderNumbers.has(raw.orderNumber)) continue;
    const mapped = mapOrder(raw);
    merged.push(mapped);
    seenOrderNumbers.add(mapped.orderNumber);
  }

  return merged;
}

/**
 * Computes consistent order counts and earnings totals for Vendor Simple View
 * across KoraPay, direct MoMo, and Cash orders without returning GH¢0.00 when
 * walletEntries are empty.
 */
export function computeVendorSimpleSummary({
  orders,
  walletSummary,
  walletEntries = [],
  commissionStatement,
}: {
  orders: ConnectedOrder[];
  walletSummary?: VendorWalletSummaryView | undefined;
  walletEntries?: VendorWalletEntry[] | undefined;
  commissionStatement?: VendorCommissionStatement | undefined;
}): VendorSimpleSummary {
  const incomingOrders = orders.filter(
    (o) => o.status === "placed" || o.status === "awaiting_payment",
  );
  const acceptedOrders = orders.filter((o) => o.status === "accepted" || o.status === "preparing");
  const readyOrDoneOrders = orders.filter((o) =>
    ["ready", "picked_up", "at_gate", "delivered"].includes(o.status),
  );
  const cancelledOrders = orders.filter((o) => o.status === "cancelled");
  const activeOrders = orders.filter((o) => o.status !== "cancelled");

  const totalPlates = activeOrders.reduce(
    (sum, o) => sum + o.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
    0,
  );
  const batchFoodPesewas = activeOrders.reduce((sum, o) => sum + o.foodTotalPesewas, 0);

  const walletTrackedOrderIds = new Set<string>();
  const walletTrackedOrderNumbers = new Set<string>();
  for (const entry of walletEntries) {
    if (entry.entryType === "order_credit") {
      if (entry.orderId) walletTrackedOrderIds.add(entry.orderId);
      if (entry.orderNumber) walletTrackedOrderNumbers.add(entry.orderNumber);
    }
  }

  let directConfirmedPesewas = 0;
  let korapayFallbackPesewas = 0;
  const confirmedEarningsOrders: ConnectedOrder[] = [];

  for (const order of activeOrders) {
    const isKorapay = order.paymentProvider === "korapay";
    const isConfirmed =
      order.momoConfirmed || order.vendorCashSettled || order.status === "delivered";

    if (!isConfirmed) continue;
    confirmedEarningsOrders.push(order);

    if (isKorapay) {
      const alreadyInWallet =
        walletTrackedOrderIds.has(order.id) || walletTrackedOrderNumbers.has(order.orderNumber);
      if (!alreadyInWallet) {
        korapayFallbackPesewas +=
          typeof order.vendorNetPesewas === "number" && order.vendorNetPesewas > 0
            ? order.vendorNetPesewas
            : order.foodTotalPesewas;
      }
    } else {
      directConfirmedPesewas += order.foodTotalPesewas;
    }
  }

  const walletEarnedNetPesewas = walletSummary?.totalEarnedNetPesewas ?? 0;
  const availableBalancePesewas = walletSummary?.availablePesewas ?? 0;
  const pendingBalancePesewas = walletSummary?.pendingPesewas ?? 0;

  const moneyReceivedPesewas =
    walletEarnedNetPesewas + directConfirmedPesewas + korapayFallbackPesewas;
  const myMoneyDisplayPesewas =
    moneyReceivedPesewas > 0
      ? moneyReceivedPesewas
      : availableBalancePesewas + pendingBalancePesewas;

  const weeklyOrdersCount = commissionStatement?.orderCount ?? 0;
  const weeklyFoodPesewas = commissionStatement?.foodSubtotalPesewas ?? 0;
  const weeklyCommissionDuePesewas = commissionStatement?.amountDuePesewas ?? 0;
  const weeklyGrossCommissionPesewas =
    commissionStatement?.grossCommissionPesewas ?? weeklyCommissionDuePesewas;
  const weeklyDiscountOffsetPesewas = commissionStatement?.discountReimbursementPesewas ?? 0;
  const weeklySurplusCreditPesewas = commissionStatement?.vendorCreditSurplusPesewas ?? 0;

  return {
    incomingOrders,
    acceptedOrders,
    readyOrDoneOrders,
    cancelledOrders,
    activeOrders,
    confirmedEarningsOrders,
    totalPlates,
    batchFoodPesewas,
    walletEarnedNetPesewas,
    directConfirmedPesewas,
    korapayFallbackPesewas,
    moneyReceivedPesewas,
    availableBalancePesewas,
    pendingBalancePesewas,
    myMoneyDisplayPesewas,
    weeklyOrdersCount,
    weeklyFoodPesewas,
    weeklyCommissionDuePesewas,
    weeklyGrossCommissionPesewas,
    weeklyDiscountOffsetPesewas,
    weeklySurplusCreditPesewas,
  };
}
