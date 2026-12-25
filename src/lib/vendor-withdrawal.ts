import { DEFAULT_VENDOR_COMMISSION_BPS, computeKorapayVendorSplit } from "./money.ts";

export type VendorWithdrawalPeriod = "daily" | "weekly" | "all";

export type MinimalWithdrawalOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  foodTotalPesewas: number;
  commissionBpsSnapshot?: number | undefined;
  paymentProvider?: "moolre" | "korapay" | "manual_momo" | "cash" | string | undefined;
  momoConfirmed?: boolean | undefined;
  vendorPayoutStatus?: "paid" | "processing" | "queued" | "failed" | string | undefined;
  status: string;
  createdAt: string;
  updatedAt?: string | undefined;
};

export type VendorWithdrawalBreakdown = {
  period: VendorWithdrawalPeriod;
  orderCount: number;
  orderIds: string[];
  orderNumbers: string[];
  grossFoodPesewas: number;
  commissionPesewas: number;
  netWithdrawablePesewas: number;
  commissionBps: number;
};

export type VendorMoolreWithdrawalBuckets = {
  daily: VendorWithdrawalBreakdown;
  weekly: VendorWithdrawalBreakdown;
  all: VendorWithdrawalBreakdown;
  commissionBps: number;
};

/**
 * Returns true strictly for orders whose food total was paid & verified through
 * the Moolre gateway and has not already been paid out or locked in a transfer.
 */
export function isOrderEligibleForMoolreWithdrawal(
  order: MinimalWithdrawalOrder,
  vendorId?: string,
): boolean {
  if (vendorId && order.vendorId !== vendorId) return false;
  const isMoolreProvider =
    order.paymentProvider === "korapay" || order.paymentProvider === "moolre";
  if (!isMoolreProvider || order.momoConfirmed !== true) return false;
  if (order.status === "cancelled" || order.status === "awaiting_payment") return false;
  if (order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing") {
    return false;
  }
  return Math.round(order.foodTotalPesewas) > 0;
}

/**
 * Evaluates whether an order belongs to the requested withdrawal window using
 * Ghana time (Africa/Accra = UTC+0, no DST).
 */
export function isOrderInWithdrawalPeriod(
  order: Pick<MinimalWithdrawalOrder, "createdAt" | "updatedAt">,
  period: VendorWithdrawalPeriod,
  nowIso: string = new Date().toISOString(),
): boolean {
  if (period === "all") return true;
  const nowMs = Date.parse(nowIso);
  const refDate = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
  const orderMs = Date.parse(order.createdAt || order.updatedAt || "");
  if (!Number.isFinite(orderMs)) return false;
  const orderDate = new Date(orderMs);

  const refDayStart = Date.UTC(
    refDate.getUTCFullYear(),
    refDate.getUTCMonth(),
    refDate.getUTCDate(),
  );
  const orderDayStart = Date.UTC(
    orderDate.getUTCFullYear(),
    orderDate.getUTCMonth(),
    orderDate.getUTCDate(),
  );

  if (period === "daily") {
    return orderDayStart === refDayStart;
  }
  // weekly: today plus the previous 6 Ghana calendar days (7 days total)
  const sixDaysAgoStart = refDayStart - 6 * 24 * 60 * 60 * 1000;
  return orderDayStart >= sixDaysAgoStart && orderDayStart <= refDayStart;
}

/**
 * Computes the vendor's exact withdrawable integer-pesewa balance from verified
 * Moolre orders (default 8% system commission retained, 92% net withdrawable).
 */
export function computeVendorMoolreWithdrawalBreakdown(
  orders: MinimalWithdrawalOrder[],
  period: VendorWithdrawalPeriod,
  defaultCommissionBps: number = DEFAULT_VENDOR_COMMISSION_BPS,
  nowIso: string = new Date().toISOString(),
  vendorId?: string,
): VendorWithdrawalBreakdown {
  const safeDefaultBps = Math.max(0, Math.min(10_000, Math.round(defaultCommissionBps)));
  const eligible = orders.filter(
    (o) =>
      isOrderEligibleForMoolreWithdrawal(o, vendorId) &&
      isOrderInWithdrawalPeriod(o, period, nowIso),
  );

  let grossFoodPesewas = 0;
  let commissionPesewas = 0;
  let netWithdrawablePesewas = 0;

  for (const order of eligible) {
    const rateBps =
      typeof order.commissionBpsSnapshot === "number" &&
      Number.isFinite(order.commissionBpsSnapshot)
        ? order.commissionBpsSnapshot
        : safeDefaultBps;
    const split = computeKorapayVendorSplit(order.foodTotalPesewas, rateBps);
    grossFoodPesewas += split.grossFoodPesewas;
    commissionPesewas += split.commissionPesewas;
    netWithdrawablePesewas += split.vendorNetPesewas;
  }

  return {
    period,
    orderCount: eligible.length,
    orderIds: eligible.map((o) => o.id),
    orderNumbers: eligible.map((o) => o.orderNumber),
    grossFoodPesewas,
    commissionPesewas,
    netWithdrawablePesewas,
    commissionBps: safeDefaultBps,
  };
}

export function computeAllVendorWithdrawalBuckets(
  orders: MinimalWithdrawalOrder[],
  defaultCommissionBps: number = DEFAULT_VENDOR_COMMISSION_BPS,
  nowIso: string = new Date().toISOString(),
  vendorId?: string,
): VendorMoolreWithdrawalBuckets {
  const safeDefaultBps = Math.max(0, Math.min(10_000, Math.round(defaultCommissionBps)));
  return {
    daily: computeVendorMoolreWithdrawalBreakdown(
      orders,
      "daily",
      safeDefaultBps,
      nowIso,
      vendorId,
    ),
    weekly: computeVendorMoolreWithdrawalBreakdown(
      orders,
      "weekly",
      safeDefaultBps,
      nowIso,
      vendorId,
    ),
    all: computeVendorMoolreWithdrawalBreakdown(orders, "all", safeDefaultBps, nowIso, vendorId),
    commissionBps: safeDefaultBps,
  };
}

export type VendorOrderExportLike = {
  orderNumber: string;
  status: string;
  customerLabel: string;
  items: Array<{ quantity: number; name: string }>;
  foodTotalPesewas: number;
  paymentMode?: string | undefined;
  paymentProvider?: string | undefined;
  momoConfirmed?: boolean | undefined;
  deliveryType?: string | undefined;
  dropPoint?: string | undefined;
  deliveryWindow?: string | undefined;
  requestedDeliveryTime?: string | undefined;
  assignedCourierName?: string | null | undefined;
  createdAt?: string | undefined;
};

export const VENDOR_FILTERED_ORDERS_CSV_HEADERS = [
  "Order #",
  "Status",
  "Customer",
  "Items",
  "Food Total (GH¢)",
  "Payment Method",
  "Payment Status",
  "Delivery Type",
  "Drop Point",
  "Window",
  "Courier",
  "Created At",
];

export function buildVendorFilteredOrdersCsvRows(
  orders: VendorOrderExportLike[],
): Array<Array<string>> {
  return orders.map((order) => {
    const itemsText = order.items.map((item) => `${item.quantity}x ${item.name}`).join("; ");
    const paymentMethod =
      order.paymentProvider === "korapay" || order.paymentProvider === "moolre"
        ? "Moolre"
        : order.paymentMode === "momo"
          ? "Instant MoMo"
          : "Cash";
    const paymentStatus =
      order.paymentMode === "cash"
        ? "Pay on delivery"
        : order.momoConfirmed
          ? "Paid & verified"
          : "Awaiting verification";
    const deliveryType = order.deliveryType === "office" ? "Office drop" : "Gate handover";
    const windowLabel =
      order.deliveryWindow === "outside_break"
        ? order.requestedDeliveryTime || "Outside break"
        : "Lunch break";
    const foodGhs = (Math.round(order.foodTotalPesewas || 0) / 100).toFixed(2);
    return [
      order.orderNumber,
      order.status.replaceAll("_", " "),
      order.customerLabel,
      itemsText || "Lunch order",
      foodGhs,
      paymentMethod,
      paymentStatus,
      deliveryType,
      order.dropPoint || "",
      windowLabel,
      order.assignedCourierName || "",
      order.createdAt || "",
    ];
  });
}

export type OrphanedWithdrawalOrderLike = MinimalWithdrawalOrder & {
  vendorPayoutReference?: string | undefined;
  vendorPayoutDestination?: string | undefined;
};

export type OrphanedWithdrawalGroup<T extends OrphanedWithdrawalOrderLike> = {
  reference: string;
  orders: T[];
};

/**
 * Finds vendor orders stuck in vendorPayoutStatus="processing" with a CHOPPAY*
 * reference that has no corresponding payout row in vendor_payouts and has been
 * idle longer than minAgeMs (avoiding races with active in-flight transfers).
 */
export function findOrphanedVendorWithdrawalGroups<T extends OrphanedWithdrawalOrderLike>(
  orders: T[],
  knownPayoutReferences: Set<string>,
  vendorId: string,
  nowMs: number = Date.now(),
  minAgeMs: number = 60_000,
): Array<OrphanedWithdrawalGroup<T>> {
  const groups = new Map<string, T[]>();
  for (const order of orders) {
    if (order.vendorId !== vendorId) continue;
    if (order.vendorPayoutStatus !== "processing") continue;
    const ref = (order.vendorPayoutReference || "").trim();
    if (!ref.startsWith("CHOPPAY")) continue;
    if (knownPayoutReferences.has(ref)) continue;
    const updatedMs = Date.parse(order.updatedAt || order.createdAt || "");
    if (!Number.isFinite(updatedMs) || nowMs - updatedMs < minAgeMs) continue;
    const list = groups.get(ref) ?? [];
    list.push(order);
    groups.set(ref, list);
  }
  return Array.from(groups.entries()).map(([reference, groupedOrders]) => ({
    reference,
    orders: groupedOrders,
  }));
}
