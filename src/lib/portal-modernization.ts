/**
 * Pure domain logic for Chopify's modernized Customer, Vendor, Courier, and Admin portals.
 * All money values are integer pesewas (100 pesewas = GH¢1.00).
 */

import { DEFAULT_VENDOR_COMMISSION_BPS, commission } from "./money";
import type {
  ConnectedOrder,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
  VendorPayoutRecord,
} from "./ops-types";

export interface LunchCutoffCountdown {
  phase: "open" | "closing_soon" | "cutoff_passed";
  minutesRemaining: number;
  secondsRemaining: number;
  label: string;
  detail: string;
  cutoffLabel: string;
  handoverLabel: string;
}

/**
 * Computes the Accra (UTC+0 / GMT) countdown to the 11:30 AM kitchen order cutoff
 * and 12:30 PM handover window.
 */
export function computeLunchCutoffCountdown(
  now: Date = new Date(),
  cutoffHour = 11,
  cutoffMinute = 30,
  handoverLabel = "12:30 PM",
): LunchCutoffCountdown {
  const utcHours = now.getUTCHours();
  const utcMinutes = now.getUTCMinutes();
  const utcSeconds = now.getUTCSeconds();

  const currentTotalSeconds = utcHours * 3600 + utcMinutes * 60 + utcSeconds;
  const cutoffTotalSeconds = cutoffHour * 3600 + cutoffMinute * 60;
  const cutoffLabel = `${cutoffHour}:${String(cutoffMinute).padStart(2, "0")} AM`;

  if (currentTotalSeconds >= cutoffTotalSeconds) {
    return {
      phase: "cutoff_passed",
      minutesRemaining: 0,
      secondsRemaining: 0,
      label: `Today's ${cutoffLabel} batch closed`,
      detail: `Pre-orders open for tomorrow's ${handoverLabel} drop`,
      cutoffLabel,
      handoverLabel,
    };
  }

  const diffSeconds = cutoffTotalSeconds - currentTotalSeconds;
  const minutesRemaining = Math.floor(diffSeconds / 60);
  const secondsRemaining = diffSeconds % 60;
  const hours = Math.floor(minutesRemaining / 60);
  const mins = minutesRemaining % 60;
  const timeText =
    hours > 0
      ? `${hours}h ${String(mins).padStart(2, "0")}m`
      : `${mins}m ${String(secondsRemaining).padStart(2, "0")}s`;

  if (minutesRemaining <= 30) {
    return {
      phase: "closing_soon",
      minutesRemaining,
      secondsRemaining,
      label: `Cutoff in ${timeText}`,
      detail: `Order now for today's ${handoverLabel} delivery`,
      cutoffLabel,
      handoverLabel,
    };
  }

  return {
    phase: "open",
    minutesRemaining,
    secondsRemaining,
    label: `Batch open · ${timeText} left`,
    detail: `${cutoffLabel} cutoff · ${handoverLabel} lunch drop`,
    cutoffLabel,
    handoverLabel,
  };
}

export interface VendorDishInsight {
  dishName: string;
  unitsSold: number;
  grossPesewas: number;
  netPesewas: number;
}

export interface VendorKitchenInsights {
  totalOrders: number;
  activeOrders: number;
  deliveredOrders: number;
  grossFoodPesewas: number;
  netFoodPesewas: number;
  avgBasketPesewas: number;
  uniqueCustomers: number;
  repeatCustomerRatePct: number;
  topDishes: VendorDishInsight[];
}

/**
 * Aggregates real kitchen revenue, repeat-diner rate, and top dishes (net of commission)
 * from a vendor's live orders. All currency values are integer pesewas.
 */
export function computeVendorKitchenInsights(
  orders: ConnectedOrder[],
  commissionBps: number = DEFAULT_VENDOR_COMMISSION_BPS,
): VendorKitchenInsights {
  const validOrders = orders.filter(
    (o) => o.status !== "cancelled" && o.status !== "locked" && o.status !== "awaiting_payment",
  );
  let grossFoodPesewas = 0;
  let netFoodPesewas = 0;
  let activeOrders = 0;
  let deliveredOrders = 0;

  const customerCounts = new Map<string, number>();
  const dishMap = new Map<string, VendorDishInsight>();

  for (const order of validOrders) {
    const isPaidOut =
      order.vendorPayoutStatus === "paid" || order.vendorPayoutStatus === "processing";
    const rate =
      isPaidOut && typeof order.commissionBpsSnapshot === "number"
        ? order.commissionBpsSnapshot
        : commissionBps;
    const food = Math.max(0, Math.round(order.foodTotalPesewas || 0));
    const comm = commission(food, rate);
    const net = Math.max(0, food - comm);
    grossFoodPesewas += food;
    netFoodPesewas += net;

    if (order.status === "delivered") {
      deliveredOrders += 1;
    } else {
      activeOrders += 1;
    }

    const customerKey = (order.customerPhone || order.customerName || order.id)
      .trim()
      .toLowerCase();
    if (customerKey) {
      customerCounts.set(customerKey, (customerCounts.get(customerKey) ?? 0) + 1);
    }

    const totalLineWeight = order.items.reduce(
      (sum, item) => sum + Math.max(0, item.price_pesewas * item.quantity),
      0,
    );
    for (const item of order.items) {
      const name = item.name.trim() || "Dish";
      const lineGross = Math.max(0, Math.round(item.price_pesewas * item.quantity));
      const scaledNet =
        totalLineWeight > 0
          ? Math.round((net * lineGross) / totalLineWeight)
          : Math.max(0, lineGross - commission(lineGross, rate));
      const prev = dishMap.get(name);
      if (prev) {
        prev.unitsSold += item.quantity;
        prev.grossPesewas += lineGross;
        prev.netPesewas += scaledNet;
      } else {
        dishMap.set(name, {
          dishName: name,
          unitsSold: item.quantity,
          grossPesewas: lineGross,
          netPesewas: scaledNet,
        });
      }
    }
  }

  const uniqueCustomers = customerCounts.size;
  let repeatCustomers = 0;
  for (const count of customerCounts.values()) {
    if (count >= 2) repeatCustomers += 1;
  }

  const repeatCustomerRatePct =
    uniqueCustomers > 0 ? Math.round((repeatCustomers / uniqueCustomers) * 100) : 0;
  const avgBasketPesewas =
    validOrders.length > 0 ? Math.round(grossFoodPesewas / validOrders.length) : 0;

  const topDishes = Array.from(dishMap.values())
    .sort((a, b) => b.netPesewas - a.netPesewas || b.unitsSold - a.unitsSold)
    .slice(0, 5);

  return {
    totalOrders: validOrders.length,
    activeOrders,
    deliveredOrders,
    grossFoodPesewas,
    netFoodPesewas,
    avgBasketPesewas,
    uniqueCustomers,
    repeatCustomerRatePct,
    topDishes,
  };
}

/**
 * Generates a deterministic 4-digit Kitchen Pickup Handover PIN from an order number
 * so vendors and couriers can verify bag handoffs even before DB column migration.
 */
export function deriveKitchenPickupPin(orderNumber: string): string {
  const clean = orderNumber.trim().toUpperCase();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = (Math.abs(hash) % 9000) + 1000;
  return String(code);
}

export interface SequencedCourierStop {
  stopIndex: number;
  stage: "pickup" | "dropoff";
  zoneRank: number;
  label: string;
  address: string;
  orderIds: string[];
  orderNumbers: string[];
  packCount: number;
  mapsUrl: string;
}

function getAccraZoneRank(locationText: string): number {
  const text = locationText.toLowerCase();
  if (text.includes("blue gate") || text.includes("pwd")) return 1;
  if (text.includes("parliament") || text.includes("job 600") || text.includes("speaker")) return 2;
  if (text.includes("ministr")) return 3;
  if (text.includes("osu")) return 4;
  if (text.includes("ridge")) return 5;
  return 6;
}

export function buildGoogleMapsNavUrl(
  destination: string,
  lat?: number | null,
  lng?: number | null,
): string {
  if (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=driving`;
  }
  const clean = destination.trim() || "Parliament House Accra Ghana";
  const query = clean.toLowerCase().includes("accra") ? clean : `${clean}, Accra, Ghana`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}&travelmode=driving`;
}

/**
 * Orders a courier's active batch into a fuel-saving multi-stop route sheet:
 * Kitchen pickups first (for orders not yet picked up), then geographic Accra drop zones.
 */
export function sequenceCourierRouteStops(
  orders: ConnectedOrder[],
  vendorAddressById: Record<
    string,
    { address?: string; lat?: number | null; lng?: number | null }
  > = {},
): SequencedCourierStop[] {
  const active = orders.filter(
    (o) =>
      o.status === "placed" ||
      o.status === "accepted" ||
      o.status === "preparing" ||
      o.status === "ready" ||
      o.status === "picked_up" ||
      o.status === "at_gate",
  );

  const pickupGroups = new Map<string, SequencedCourierStop>();
  const dropGroups = new Map<string, SequencedCourierStop>();

  for (const order of active) {
    const packs = Math.max(
      1,
      order.items.reduce((sum, i) => sum + Math.max(1, i.quantity), 0),
    );

    if (
      order.status === "placed" ||
      order.status === "accepted" ||
      order.status === "preparing" ||
      order.status === "ready"
    ) {
      const key = order.vendorName.trim().toLowerCase() || order.vendorId;
      const existing = pickupGroups.get(key);
      if (existing) {
        existing.orderIds.push(order.id);
        existing.orderNumbers.push(order.orderNumber);
        existing.packCount += packs;
      } else {
        const meta = vendorAddressById[order.vendorId];
        const address = meta?.address?.trim() || order.vendorName;
        pickupGroups.set(key, {
          stopIndex: 0,
          stage: "pickup",
          zoneRank: 0,
          label: `Pickup · ${order.vendorName}`,
          address,
          orderIds: [order.id],
          orderNumbers: [order.orderNumber],
          packCount: packs,
          mapsUrl: buildGoogleMapsNavUrl(address, meta?.lat, meta?.lng),
        });
      }
    }

    const dropLabel = order.dropPoint.trim() || "Parliament House · Main gate";
    const dropKey = dropLabel.toLowerCase();
    const existingDrop = dropGroups.get(dropKey);
    if (existingDrop) {
      existingDrop.orderIds.push(order.id);
      existingDrop.orderNumbers.push(order.orderNumber);
      existingDrop.packCount += packs;
    } else {
      dropGroups.set(dropKey, {
        stopIndex: 0,
        stage: "dropoff",
        zoneRank: getAccraZoneRank(dropLabel),
        label: `Drop · ${dropLabel}`,
        address: order.officeAddress ? `${dropLabel} (${order.officeAddress})` : dropLabel,
        orderIds: [order.id],
        orderNumbers: [order.orderNumber],
        packCount: packs,
        mapsUrl: buildGoogleMapsNavUrl(dropLabel),
      });
    }
  }

  const orderedPickups = Array.from(pickupGroups.values()).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  const orderedDrops = Array.from(dropGroups.values()).sort(
    (a, b) => a.zoneRank - b.zoneRank || b.packCount - a.packCount,
  );

  return [...orderedPickups, ...orderedDrops].map((stop, idx) => ({
    ...stop,
    stopIndex: idx + 1,
  }));
}

export interface CourierShiftSummary {
  completedTodayCount: number;
  activePackCount: number;
  deliveryFeesTodayPesewas: number;
  tipsTodayPesewas: number;
  totalEarnedTodayPesewas: number;
  remainingBagSlots: number;
  bagLoadPct: number;
}

export function computeCourierShiftSummary(
  orders: ConnectedOrder[],
  bagCapacity: number,
  todayDatePrefix: string = new Date().toISOString().slice(0, 10),
): CourierShiftSummary {
  const safeCap = Math.max(1, Math.round(bagCapacity || 6));
  let completedTodayCount = 0;
  let activePackCount = 0;
  let deliveryFeesTodayPesewas = 0;
  let tipsTodayPesewas = 0;

  for (const order of orders) {
    const isToday = (order.deliveredAt || order.updatedAt || order.createdAt || "").startsWith(
      todayDatePrefix,
    );
    if (order.status === "delivered" && isToday) {
      completedTodayCount += 1;
      deliveryFeesTodayPesewas += Math.max(0, Math.round(order.deliveryFeePesewas || 0));
      tipsTodayPesewas += Math.max(0, Math.round(order.courierTipPesewas || 0));
    } else if (
      order.status === "ready" ||
      order.status === "picked_up" ||
      order.status === "at_gate"
    ) {
      const packs = Math.max(
        1,
        order.items.reduce((sum, i) => sum + Math.max(1, i.quantity), 0),
      );
      activePackCount += packs;
    }
  }

  const remainingBagSlots = Math.max(0, safeCap - activePackCount);
  const bagLoadPct = Math.min(100, Math.round((activePackCount / safeCap) * 100));

  return {
    completedTodayCount,
    activePackCount,
    deliveryFeesTodayPesewas,
    tipsTodayPesewas,
    totalEarnedTodayPesewas: deliveryFeesTodayPesewas + tipsTodayPesewas,
    remainingBagSlots,
    bagLoadPct,
  };
}

export type SlaSeverity = "critical" | "warning";

export interface AdminSlaException {
  id: string;
  severity: SlaSeverity;
  kind: "order_unaccepted" | "prep_overdue" | "ready_unassigned" | "payout_stuck";
  title: string;
  detail: string;
  elapsedMinutes: number;
  targetTab: "board" | "dispatch" | "ledger";
  referenceId: string;
}

/**
 * Traffic-light SLA exception engine for Admin Operations Board.
 */
export function computeAdminSlaExceptions(
  orders: ConnectedOrder[],
  payouts: VendorPayoutRecord[],
  nowMs: number = Date.now(),
): AdminSlaException[] {
  const exceptions: AdminSlaException[] = [];

  for (const order of orders) {
    const createdMs = Date.parse(order.createdAt);
    const updatedMs = Date.parse(order.updatedAt || order.createdAt);
    const elapsedCreatedMin = Number.isFinite(createdMs)
      ? Math.max(0, Math.floor((nowMs - createdMs) / 60000))
      : 0;
    const elapsedUpdatedMin = Number.isFinite(updatedMs)
      ? Math.max(0, Math.floor((nowMs - updatedMs) / 60000))
      : elapsedCreatedMin;

    if (order.status === "placed" && elapsedCreatedMin >= 10) {
      exceptions.push({
        id: `sla-placed-${order.id}`,
        severity: elapsedCreatedMin >= 20 ? "critical" : "warning",
        kind: "order_unaccepted",
        title: `${order.orderNumber} unaccepted (${elapsedCreatedMin}m)`,
        detail: `${order.vendorName} hasn't started prep for ${order.customerName}`,
        elapsedMinutes: elapsedCreatedMin,
        targetTab: "board",
        referenceId: order.orderNumber,
      });
    } else if (
      (order.status === "accepted" || order.status === "preparing") &&
      elapsedUpdatedMin >= 40
    ) {
      exceptions.push({
        id: `sla-prep-${order.id}`,
        severity: elapsedUpdatedMin >= 55 ? "critical" : "warning",
        kind: "prep_overdue",
        title: `${order.orderNumber} long prep (${elapsedUpdatedMin}m)`,
        detail: `${order.vendorName} still preparing · ${order.dropPoint}`,
        elapsedMinutes: elapsedUpdatedMin,
        targetTab: "board",
        referenceId: order.orderNumber,
      });
    } else if (order.status === "ready" && !order.assignedCourierId && elapsedUpdatedMin >= 5) {
      exceptions.push({
        id: `sla-ready-${order.id}`,
        severity: elapsedUpdatedMin >= 12 ? "critical" : "warning",
        kind: "ready_unassigned",
        title: `${order.orderNumber} ready with no courier (${elapsedUpdatedMin}m)`,
        detail: `Waiting for rider at ${order.vendorName} → ${order.dropPoint}`,
        elapsedMinutes: elapsedUpdatedMin,
        targetTab: "dispatch",
        referenceId: order.orderNumber,
      });
    }
  }

  for (const payout of payouts) {
    if (payout.status !== "processing") continue;
    const reqMs = Date.parse(payout.requestedAt);
    const elapsedMin = Number.isFinite(reqMs)
      ? Math.max(0, Math.floor((nowMs - reqMs) / 60000))
      : 0;
    if (elapsedMin >= 15) {
      exceptions.push({
        id: `sla-payout-${payout.id}`,
        severity: elapsedMin >= 30 ? "critical" : "warning",
        kind: "payout_stuck",
        title: `Moolre payout stuck (${elapsedMin}m)`,
        detail: `${payout.vendorName || payout.vendorId} · ${payout.reference}`,
        elapsedMinutes: elapsedMin,
        targetTab: "ledger",
        referenceId: payout.reference,
      });
    }
  }

  return exceptions.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "critical" ? -1 : 1;
    return b.elapsedMinutes - a.elapsedMinutes;
  });
}

export interface AdminDailyUnitEconomics {
  orderCount: number;
  grossGmvPesewas: number;
  foodGmvPesewas: number;
  platformCommissionPesewas: number;
  vendorNetSharePesewas: number;
  deliveryFeesPesewas: number;
  promoBurnPesewas: number;
  netPlatformContributionPesewas: number;
  moolrePaidPayoutsPesewas: number;
  moolrePendingPayoutsPesewas: number;
}

/**
 * Computes integer-pesewa daily/overall unit economics for Admin Finance Ledger.
 */
export function computeAdminDailyUnitEconomics(
  orders: ConnectedOrder[],
  payouts: VendorPayoutRecord[],
  datePrefix?: string,
): AdminDailyUnitEconomics {
  const validOrders = orders.filter((o) => {
    if (o.status === "cancelled" || o.status === "locked" || o.status === "awaiting_payment") {
      return false;
    }
    if (datePrefix && !(o.createdAt || "").startsWith(datePrefix)) return false;
    return true;
  });

  let grossGmvPesewas = 0;
  let foodGmvPesewas = 0;
  let platformCommissionPesewas = 0;
  let vendorNetSharePesewas = 0;
  let deliveryFeesPesewas = 0;
  let promoBurnPesewas = 0;

  for (const o of validOrders) {
    const food = Math.max(0, Math.round(o.foodTotalPesewas || 0));
    const delivery = Math.max(0, Math.round(o.deliveryFeePesewas || 0));
    const rate = o.commissionBpsSnapshot ?? DEFAULT_VENDOR_COMMISSION_BPS;
    const comm = o.commissionPesewas ?? commission(food, rate);
    const promo = Math.max(
      0,
      Math.round((o.discountPesewas || 0) + (o.referralCreditUsedPesewas || 0)),
    );

    grossGmvPesewas += Math.max(0, food + delivery - promo);
    foodGmvPesewas += food;
    platformCommissionPesewas += comm;
    vendorNetSharePesewas += Math.max(0, food - comm);
    deliveryFeesPesewas += delivery;
    promoBurnPesewas += promo;
  }

  let moolrePaidPayoutsPesewas = 0;
  let moolrePendingPayoutsPesewas = 0;
  for (const p of payouts) {
    if (datePrefix && !(p.requestedAt || "").startsWith(datePrefix)) continue;
    const amt = Math.max(0, Math.round(p.amountPesewas || 0));
    if (p.status === "paid") moolrePaidPayoutsPesewas += amt;
    else if (p.status === "processing") moolrePendingPayoutsPesewas += amt;
  }

  return {
    orderCount: validOrders.length,
    grossGmvPesewas,
    foodGmvPesewas,
    platformCommissionPesewas,
    vendorNetSharePesewas,
    deliveryFeesPesewas,
    promoBurnPesewas,
    netPlatformContributionPesewas: platformCommissionPesewas - promoBurnPesewas,
    moolrePaidPayoutsPesewas,
    moolrePendingPayoutsPesewas,
  };
}

export interface AdminCommandSearchResult {
  id: string;
  kind: "order" | "vendor" | "courier" | "payout";
  title: string;
  subtitle: string;
  meta: string;
  targetTab: "board" | "dispatch" | "vendors" | "couriers" | "ledger";
  orderId?: string;
}

/**
 * Instant global command search (Cmd/Ctrl+K) across orders, vendors, couriers, and payouts.
 */
export function buildAdminGlobalSearchResults(
  rawQuery: string,
  data: {
    orders: ConnectedOrder[];
    vendors: RegisteredVendorSummary[];
    couriers: RegisteredDispatchCourier[];
    payouts: VendorPayoutRecord[];
  },
  limit = 16,
): AdminCommandSearchResult[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const results: AdminCommandSearchResult[] = [];

  for (const order of data.orders) {
    const hay = [
      order.orderNumber,
      order.customerName,
      order.customerPhone,
      order.vendorName,
      order.dropPoint,
      order.assignedCourierName || "",
      order.handoverCode,
    ]
      .join(" ")
      .toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `order-${order.id}`,
        kind: "order",
        title: `${order.orderNumber} · ${order.customerName}`,
        subtitle: `${order.vendorName} → ${order.dropPoint}`,
        meta: `${order.status.replace("_", " ")} · PIN ${order.handoverCode}`,
        targetTab: "dispatch",
        orderId: order.id,
      });
    }
  }

  for (const vendor of data.vendors) {
    const hay = [vendor.name, vendor.ownerName, vendor.phone, vendor.momoNumber, vendor.shopAddress]
      .join(" ")
      .toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `vendor-${vendor.id}`,
        kind: "vendor",
        title: vendor.name,
        subtitle: `${vendor.ownerName || "Kitchen"} · ${vendor.phone || vendor.momoNumber}`,
        meta:
          vendor.status === "active"
            ? "Online"
            : vendor.status === "pending"
              ? "Pending"
              : "Offline",
        targetTab: "vendors",
      });
    }
  }

  for (const courier of data.couriers) {
    const hay = [courier.fullName, courier.phone, courier.email, courier.vehicleType]
      .join(" ")
      .toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `courier-${courier.id}`,
        kind: "courier",
        title: courier.fullName,
        subtitle: `${courier.phone} · ${courier.vehicleType}`,
        meta: courier.status,
        targetTab: "couriers",
      });
    }
  }

  for (const payout of data.payouts) {
    const hay = [
      payout.reference,
      payout.vendorName || payout.vendorId,
      payout.destinationMomoNumber,
      payout.status,
    ]
      .join(" ")
      .toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `payout-${payout.id}`,
        kind: "payout",
        title: `${payout.vendorName || payout.vendorId} · ${payout.reference}`,
        subtitle: `MoMo ${payout.destinationMomoNumber}`,
        meta: payout.status,
        targetTab: "ledger",
      });
    }
  }

  return results.slice(0, limit);
}

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Slices any list into stable 1-indexed pages (default 8 items per page).
 */
export function paginateItems<T>(
  items: T[],
  requestedPage: number,
  pageSize = 8,
): PaginatedSlice<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage || 1)));
  const start = (page - 1) * safePageSize;
  const sliced = items.slice(start, start + safePageSize);
  return {
    items: sliced,
    page,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex: totalItems === 0 ? 0 : start + 1,
    endIndex: start + sliced.length,
  };
}

/**
 * Filters platform audit entries down to events belonging to a specific vendor
 * (matching any of their order numbers, vendor ID, or kitchen/owner name).
 */
export function filterVendorAuditTrail<
  T extends { actor: string; orderNumber: string; event: string; reason: string },
>(
  entries: T[],
  params: {
    vendorId: string;
    vendorName?: string;
    ownerName?: string;
    orderNumbers: string[];
    payoutReferences?: string[];
  },
): T[] {
  const orderSet = new Set(
    params.orderNumbers.map((num) => num.trim().toUpperCase()).filter(Boolean),
  );
  const payoutSet = new Set(
    (params.payoutReferences ?? []).map((ref) => ref.trim().toUpperCase()).filter(Boolean),
  );
  const vendorIdLower = params.vendorId.trim().toLowerCase();
  const nameTokens = [params.vendorName, params.ownerName]
    .map((v) => (v ?? "").trim().toLowerCase())
    .filter((v) => v.length >= 3);

  return entries.filter((entry) => {
    const refUpper = entry.orderNumber.trim().toUpperCase();
    if (refUpper && (orderSet.has(refUpper) || payoutSet.has(refUpper))) {
      return true;
    }
    const haystack =
      `${entry.actor} ${entry.orderNumber} ${entry.event} ${entry.reason}`.toLowerCase();
    if (vendorIdLower && haystack.includes(vendorIdLower)) {
      return true;
    }
    for (const orderNum of orderSet) {
      if (haystack.includes(orderNum.toLowerCase())) {
        return true;
      }
    }
    for (const token of nameTokens) {
      if (haystack.includes(token)) {
        return true;
      }
    }
    return false;
  });
}
