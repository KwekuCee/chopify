import type { AdminDashboardData, ConnectedOrder, ConnectedOrderStatus } from "@/lib/ops-types";
import type { AdminTab } from "@/components/chopgate/provider";
import { findOverdueUnacceptedOrders } from "@/lib/growth";
import { getAdminOrderTotalPesewas } from "@/lib/admin-order-rules";

export type HeroScopeFilter = "live" | "pending" | "delivered";

export type FulfillmentProgressSummary = {
  scope: HeroScopeFilter;
  progressPercent: number;
  liveCount: number;
  pendingCount: number;
  deliveredCount: number;
  totalActiveCount: number;
  scopedCount: number;
  scopedGmvPesewas: number;
  slotUtilizationPercent: number;
};

export type OrderStageInfo = {
  percent: number;
  stageLabel: string;
  nextStepLabel: string;
  tone: "success" | "warning" | "danger" | "neutral";
};

export type DailyOrderTrendPoint = {
  key: string;
  label: string;
  orders: number;
  delivered: number;
  gmvGhs: number;
  onTimePct: number;
};

export type StatusBreakdownSlice = {
  key: "delivered" | "in_progress" | "pending" | "cancelled";
  label: string;
  count: number;
  percent: number;
  color: string;
};

export type AdminInboxItem = {
  id: string;
  kind: "ticket" | "incident" | "approval" | "deletion" | "payout";
  title: string;
  subtitle: string;
  timeLabel: string;
  unread: boolean;
  targetTab: AdminTab;
  initials: string;
  accentBg: string;
};

const LIVE_STATUSES: ConnectedOrderStatus[] = [
  "accepted",
  "preparing",
  "ready",
  "picked_up",
  "at_gate",
];

const PENDING_STATUSES: ConnectedOrderStatus[] = ["awaiting_payment", "placed"];

export function computeFulfillmentProgress(
  orders: ConnectedOrder[],
  maxOrdersPerSlot: number,
  scope: HeroScopeFilter,
): FulfillmentProgressSummary {
  const nonCancelled = orders.filter((o) => o.status !== "cancelled" && o.status !== "locked");
  const liveOrders = nonCancelled.filter((o) => LIVE_STATUSES.includes(o.status));
  const pendingOrders = nonCancelled.filter((o) => PENDING_STATUSES.includes(o.status));
  const deliveredOrders = nonCancelled.filter((o) => o.status === "delivered");

  const scopedList =
    scope === "live" ? liveOrders : scope === "pending" ? pendingOrders : deliveredOrders;

  const scopedGmvPesewas = scopedList.reduce((sum, o) => sum + getAdminOrderTotalPesewas(o), 0);

  let progressPercent = 0;
  if (nonCancelled.length > 0) {
    if (scope === "delivered") {
      progressPercent = Math.round((deliveredOrders.length / nonCancelled.length) * 100);
    } else if (scope === "pending") {
      progressPercent = Math.round((pendingOrders.length / nonCancelled.length) * 100);
    } else {
      // Weighted pipeline progress across all active (non-cancelled) orders
      const weightedSum = nonCancelled.reduce(
        (acc, order) => acc + computeOrderStageProgress(order).percent,
        0,
      );
      progressPercent = Math.round(weightedSum / nonCancelled.length);
    }
  }

  const slotCap = Math.max(1, maxOrdersPerSlot || 40);
  const slotUtilizationPercent = Math.min(
    100,
    Math.round(
      ((liveOrders.length + pendingOrders.length + deliveredOrders.length) / slotCap) * 100,
    ),
  );

  return {
    scope,
    progressPercent: Math.max(0, Math.min(100, progressPercent)),
    liveCount: liveOrders.length,
    pendingCount: pendingOrders.length,
    deliveredCount: deliveredOrders.length,
    totalActiveCount: nonCancelled.length,
    scopedCount: scopedList.length,
    scopedGmvPesewas,
    slotUtilizationPercent,
  };
}

export function computeOrderStageProgress(order: ConnectedOrder): OrderStageInfo {
  switch (order.status) {
    case "awaiting_payment":
      return {
        percent: 14,
        stageLabel: "Awaiting payment",
        nextStepLabel: "Confirm MoMo",
        tone: "warning",
      };
    case "placed":
      return {
        percent: 25,
        stageLabel: "Order placed",
        nextStepLabel: "Kitchen acceptance",
        tone: "warning",
      };
    case "accepted":
      return {
        percent: 40,
        stageLabel: "Accepted",
        nextStepLabel: "Kitchen prep",
        tone: "warning",
      };
    case "preparing":
      return {
        percent: 58,
        stageLabel: "Preparing",
        nextStepLabel: "Ready for pickup",
        tone: "warning",
      };
    case "ready":
      return {
        percent: 72,
        stageLabel: "Ready for pickup",
        nextStepLabel: order.assignedCourierName ? "Courier pickup" : "Assign courier",
        tone: "warning",
      };
    case "picked_up":
      return {
        percent: 84,
        stageLabel: "In transit",
        nextStepLabel: order.dropPoint || "Drop point",
        tone: "success",
      };
    case "at_gate":
      return {
        percent: 94,
        stageLabel: "At drop point",
        nextStepLabel: "Handover code",
        tone: "success",
      };
    case "delivered":
      return {
        percent: 100,
        stageLabel: "Delivered",
        nextStepLabel: "Completed",
        tone: "success",
      };
    case "locked":
      return {
        percent: 90,
        stageLabel: "Locked",
        nextStepLabel: "Admin unlock",
        tone: "danger",
      };
    case "cancelled":
    default:
      return {
        percent: 0,
        stageLabel: "Cancelled",
        nextStepLabel: "Closed",
        tone: "danger",
      };
  }
}

function formatShortDayLabel(date: Date): string {
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${String(date.getUTCDate()).padStart(2, "0")} ${months[date.getUTCMonth()] ?? ""}`;
}

export function computeOrderTrendSeries(
  orders: ConnectedOrder[],
  days = 7,
  nowDate = new Date(),
): DailyOrderTrendPoint[] {
  const safeDays = Math.max(3, Math.min(30, Math.round(days)));
  const buckets = new Map<
    string,
    { label: string; orders: number; delivered: number; nonCancelled: number; gmvPesewas: number }
  >();

  // Anchor end date to either today or the newest order date if orders are newer
  let anchorMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  for (const o of orders) {
    const t = Date.parse(o.createdAt);
    if (Number.isFinite(t)) {
      const d = new Date(t);
      const dayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      if (dayMs > anchorMs) anchorMs = dayMs;
    }
  }

  for (let i = safeDays - 1; i >= 0; i -= 1) {
    const d = new Date(anchorMs - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    buckets.set(key, {
      label: formatShortDayLabel(d),
      orders: 0,
      delivered: 0,
      nonCancelled: 0,
      gmvPesewas: 0,
    });
  }

  for (const o of orders) {
    const key = typeof o.createdAt === "string" ? o.createdAt.slice(0, 10) : "";
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.orders += 1;
    if (o.status !== "cancelled") {
      bucket.nonCancelled += 1;
      bucket.gmvPesewas += getAdminOrderTotalPesewas(o);
    }
    if (o.status === "delivered") {
      bucket.delivered += 1;
    }
  }

  return Array.from(buckets.entries()).map(([key, b]) => ({
    key,
    label: b.label,
    orders: b.orders,
    delivered: b.delivered,
    gmvGhs: Math.round((b.gmvPesewas / 100) * 100) / 100,
    onTimePct: b.nonCancelled > 0 ? Math.round((b.delivered / b.nonCancelled) * 100) : 0,
  }));
}

export function computeOrderStatusBreakdown(orders: ConnectedOrder[]): StatusBreakdownSlice[] {
  const total = orders.length;
  const delivered = orders.filter((o) => o.status === "delivered").length;
  const inProgress = orders.filter((o) => LIVE_STATUSES.includes(o.status)).length;
  const pending = orders.filter((o) => PENDING_STATUSES.includes(o.status)).length;
  const cancelled = orders.filter((o) => o.status === "cancelled" || o.status === "locked").length;

  const pct = (count: number) => (total > 0 ? Math.round((count / total) * 100) : 0);

  return [
    {
      key: "delivered",
      label: "Delivered",
      count: delivered,
      percent: pct(delivered),
      color: "var(--primary)",
    },
    {
      key: "in_progress",
      label: "In progress",
      count: inProgress,
      percent: pct(inProgress),
      color: "var(--dashboard-gold)",
    },
    {
      key: "pending",
      label: "Pending",
      count: pending,
      percent: pct(pending),
      color: "#D4888A",
    },
    {
      key: "cancelled",
      label: "Cancelled",
      count: cancelled,
      percent: pct(cancelled),
      color: "#9A8F8D",
    },
  ];
}

export function computeFulfillmentPerformance(orders: ConnectedOrder[]): {
  completionRatePct: number;
  deliveredCount: number;
  validCount: number;
  targetPct: number;
  overdueCount: number;
} {
  const valid = orders.filter((o) => o.status !== "cancelled");
  const delivered = valid.filter((o) => o.status === "delivered");
  const overdue = findOverdueUnacceptedOrders(orders).length;

  const completionRatePct =
    valid.length > 0 ? Math.round((delivered.length / valid.length) * 100) : 100;

  return {
    completionRatePct,
    deliveredCount: delivered.length,
    validCount: valid.length,
    targetPct: 90,
    overdueCount: overdue,
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "OP";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

function formatCompactTime(iso?: string): string {
  if (!iso) return "Now";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Recent";
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const d = new Date(ts);
  return formatShortDayLabel(d);
}

export function buildAdminInboxFeed(data: AdminDashboardData, limit = 5): AdminInboxItem[] {
  const items: Array<AdminInboxItem & { sortMs: number }> = [];

  for (const ticket of data.supportTickets) {
    const unread = ticket.status === "open" || ticket.status === "in_progress";
    items.push({
      id: `ticket:${ticket.id}`,
      kind: "ticket",
      title: ticket.senderName || ticket.ticketNumber,
      subtitle: ticket.subject || ticket.message,
      timeLabel: formatCompactTime(ticket.createdAt),
      unread,
      targetTab: "tickets",
      initials: getInitials(ticket.senderName || "Support"),
      accentBg: unread ? "#FEE2E2" : "#F1F5F9",
      sortMs: Date.parse(ticket.createdAt) || 0,
    });
  }

  for (const inc of data.incidents) {
    if (inc.status === "resolved") continue;
    items.push({
      id: `inc:${inc.id}`,
      kind: "incident",
      title: `${inc.category} · ${inc.ticket}`,
      subtitle: inc.summary,
      timeLabel: formatCompactTime(inc.createdAt),
      unread: inc.status === "open",
      targetTab: "approvals",
      initials: "IN",
      accentBg: "#FEF3C7",
      sortMs: Date.parse(inc.createdAt) || 0,
    });
  }

  for (const c of data.couriers) {
    if (c.status !== "pending") continue;
    items.push({
      id: `courier:${c.id}`,
      kind: "approval",
      title: c.fullName,
      subtitle: `Courier application · ${c.preferredZone || "Pending review"}`,
      timeLabel: formatCompactTime(c.updatedAt),
      unread: true,
      targetTab: "approvals",
      initials: getInitials(c.fullName),
      accentBg: "#FCE7F3",
      sortMs: Date.parse(c.updatedAt) || 0,
    });
  }

  for (const v of data.vendors) {
    if (v.status !== "pending") continue;
    items.push({
      id: `vendor:${v.id}`,
      kind: "approval",
      title: v.name,
      subtitle: `Kitchen approval · ${v.cuisine || "New partner"}`,
      timeLabel: "Pending",
      unread: true,
      targetTab: "approvals",
      initials: getInitials(v.name),
      accentBg: "#FEF3C7",
      sortMs: Date.now() - 60_000,
    });
  }

  for (const del of data.accountDeletionRequests) {
    if (del.status !== "pending") continue;
    items.push({
      id: `del:${del.id}`,
      kind: "deletion",
      title: del.userFullName,
      subtitle: `Deletion request (${del.role})`,
      timeLabel: formatCompactTime(del.createdAt),
      unread: true,
      targetTab: "deletions",
      initials: getInitials(del.userFullName),
      accentBg: "#FEE2E2",
      sortMs: Date.parse(del.createdAt) || 0,
    });
  }

  for (const payout of data.vendorPayouts ?? []) {
    if (payout.status !== "requested" && payout.status !== "processing") continue;
    items.push({
      id: `payout:${payout.id}`,
      kind: "payout",
      title: payout.vendorName || payout.vendorId,
      subtitle: `Payout ${payout.status} · ${payout.reference}`,
      timeLabel: formatCompactTime(payout.requestedAt),
      unread: true,
      targetTab: "ledger",
      initials: getInitials(payout.vendorName || "VP"),
      accentBg: "#DCFCE7",
      sortMs: Date.parse(payout.requestedAt) || 0,
    });
  }

  items.sort((a, b) => {
    if (a.unread !== b.unread) return a.unread ? -1 : 1;
    return b.sortMs - a.sortMs;
  });

  return items.slice(0, limit).map(({ sortMs: _ignored, ...rest }) => rest);
}

export function computeCapacityMetrics(data: AdminDashboardData): {
  slotUtilizationPct: number;
  activeCouriers: number;
  onlineCouriers: number;
  totalCouriers: number;
  activeVendors: number;
  totalVendors: number;
  momoSharePct: number;
} {
  const validOrders = data.orders.filter((o) => o.status !== "cancelled" && o.status !== "locked");
  const slotCap = Math.max(1, data.settings.maxOrdersPerSlot || 40);
  const slotUtilizationPct = Math.min(100, Math.round((validOrders.length / slotCap) * 100));

  const activeCouriers = data.couriers.filter((c) => c.status === "active").length;
  const onlineCouriers = data.couriers.filter(
    (c) => c.status === "active" && Boolean(c.isOnline),
  ).length;
  const activeVendors = data.vendors.filter((v) => v.status === "active").length;

  const momoVol = Number(data.finances.momoVolumePesewas || 0);
  const cashVol = Number(data.finances.cashVolumePesewas || 0);
  const totalPayVolume = momoVol + cashVol;
  let momoSharePct = 0;
  if (totalPayVolume > 0) {
    momoSharePct = Math.round((momoVol / totalPayVolume) * 100);
  } else if (validOrders.length > 0) {
    const momoCount = validOrders.filter((o) => o.paymentMode === "momo").length;
    momoSharePct = Math.round((momoCount / validOrders.length) * 100);
  }

  return {
    slotUtilizationPct,
    activeCouriers,
    onlineCouriers,
    totalCouriers: data.couriers.length,
    activeVendors,
    totalVendors: data.vendors.length,
    momoSharePct,
  };
}
