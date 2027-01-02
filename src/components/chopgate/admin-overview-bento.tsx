import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Bike,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Megaphone,
  Package,
  Star,
  Store,
  TrendingUp,
  Wrench,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  canAdminConfirmMomo,
  getAdminOrderTotalPesewas,
  isOrderTerminalCancelled,
} from "@/lib/admin-order-rules";
import {
  buildAdminInboxFeed,
  computeCapacityMetrics,
  computeFulfillmentPerformance,
  computeFulfillmentProgress,
  computeOrderStageProgress,
  computeOrderStatusBreakdown,
  computeOrderTrendSeries,
  type HeroScopeFilter,
} from "@/lib/admin-analytics";
import { computeAdminSlaExceptions } from "@/lib/portal-modernization";
import { updateAdminOrderFn, updateAdminSettingsFn } from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import { AdminOrderRow, type OrderDeleteTarget } from "@/components/chopgate/admin-orders-section";
import { AdminGrowthControls } from "@/components/chopgate/admin-growth-controls";
import { LiveDeliveryMap } from "@/components/chopgate/live-delivery-map";
import { OrderPrepCountdownStrip } from "@/components/chopgate/prep-countdown-strip";
import type { AdminDashboardData } from "@/lib/ops-types";
import type { AdminTab } from "@/components/chopgate/provider";

function DispatchRouteMapSvg() {
  return (
    <svg
      viewBox="0 0 560 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      aria-hidden="true"
    >
      {/* Subtle geometric street grid */}
      <g stroke="var(--map-road)" strokeWidth="7" strokeLinecap="round" opacity="0.65">
        <path d="M210 -10 L175 230" />
        <path d="M290 -10 L260 230" />
        <path d="M385 -10 L355 230" />
        <path d="M475 -10 L440 230" />
        <path d="M160 45 L560 28" />
        <path d="M150 112 L560 95" />
        <path d="M140 176 L560 162" />
      </g>
      <g stroke="var(--map-canvas)" strokeWidth="3.5" strokeLinecap="round">
        <path d="M245 0 L225 220" />
        <path d="M340 0 L315 220" />
        <path d="M430 0 L405 220" />
        <path d="M180 78 L550 62" />
        <path d="M165 144 L555 130" />
      </g>
      {/* Soft platform crimson route halo */}
      <path
        d="M215 198 C 258 188, 256 122, 294 114 C 334 106, 355 96, 386 72 C 414 50, 420 26, 462 34 C 498 41, 518 28, 558 18"
        stroke="var(--primary)"
        strokeOpacity="0.14"
        strokeWidth="12"
        strokeLinecap="round"
      />
      {/* Dashed platform crimson logistics route */}
      <path
        d="M215 198 C 258 188, 256 122, 294 114 C 334 106, 355 96, 386 72 C 414 50, 420 26, 462 34 C 498 41, 518 28, 558 18"
        stroke="var(--primary)"
        strokeWidth="3.2"
        strokeDasharray="6 6"
        strokeLinecap="round"
      />
      {/* Waypoint 1: Kitchen hub */}
      <circle cx="272" cy="134" r="11" fill="var(--primary)" fillOpacity="0.16" />
      <circle cx="272" cy="134" r="6" fill="#FFFFFF" stroke="var(--primary)" strokeWidth="3" />
      {/* Waypoint 2: Blue Gate */}
      <circle cx="354" cy="96" r="11" fill="var(--primary)" fillOpacity="0.16" />
      <circle cx="354" cy="96" r="6" fill="#FFFFFF" stroke="var(--primary)" strokeWidth="3" />
      {/* Waypoint 3: Handover Drop */}
      <circle cx="436" cy="33" r="12" fill="var(--dashboard-gold)" fillOpacity="0.32" />
      <circle cx="436" cy="33" r="6.5" fill="var(--primary)" stroke="#FFFFFF" strokeWidth="2.5" />
    </svg>
  );
}

function CircularStageRing({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 27;
  const c = 2 * Math.PI * r;
  const dashOffset = c * (1 - clamped / 100);
  return (
    <div className="relative inline-flex h-[68px] w-[68px] items-center justify-center">
      <svg className="h-[68px] w-[68px] -rotate-90" viewBox="0 0 68 68" aria-hidden="true">
        <circle cx="34" cy="34" r={r} fill="none" stroke="var(--secondary)" strokeWidth="7" />
        <circle
          cx="34"
          cy="34"
          r={r}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="cg-mono-num absolute text-xs font-extrabold text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

function FleetIllustrationSvg() {
  return (
    <svg
      viewBox="0 0 260 116"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="mx-auto h-[102px] w-auto max-w-full"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="132" cy="104" rx="94" ry="8" fill="#111827" fillOpacity="0.08" />
      {/* Cargo box body */}
      <rect
        x="82"
        y="20"
        width="136"
        height="66"
        rx="10"
        fill="var(--secondary)"
        stroke="var(--border)"
      />
      <rect x="88" y="26" width="124" height="54" rx="7" fill="url(#chopifyBoxGrad)" />
      {/* Stacked meal crates inside */}
      <rect x="148" y="42" width="28" height="22" rx="3" fill="#F8D29B" stroke="#E2AD67" />
      <rect x="174" y="42" width="28" height="22" rx="3" fill="#F5C581" stroke="#DDA459" />
      <rect
        x="160"
        y="24"
        width="28"
        height="20"
        rx="3"
        fill="var(--dashboard-gold)"
        stroke="#D9A31A"
      />
      <path d="M162 52 H174 M188 52 H200 M174 33 H186" stroke="#A16207" strokeWidth="1.5" />
      {/* Cab */}
      <path
        d="M42 52 C42 40 49 32 60 32 H84 V86 H38 V62 C38 56 40 53 42 52 Z"
        fill="#FFFFFF"
        stroke="var(--border)"
        strokeWidth="1.8"
      />
      {/* Cab windshield */}
      <path d="M47 41 C49 37 54 36 60 36 H77 V55 H44 L47 41 Z" fill="#1F2937" fillOpacity="0.84" />
      <path d="M51 39 L63 39 L56 52 L48 52 Z" fill="#FFFFFF" fillOpacity="0.16" />
      {/* Grille & headlight */}
      <rect x="42" y="65" width="18" height="10" rx="3" fill="#E5E7EB" />
      <rect x="40" y="77" width="8" height="4" rx="2" fill="var(--dashboard-gold)" />
      {/* Chassis rail */}
      <rect x="44" y="84" width="172" height="7" rx="3.5" fill="#292524" />
      {/* Wheels */}
      <circle cx="64" cy="91" r="13" fill="#1C1917" />
      <circle cx="64" cy="91" r="6" fill="#E7E5E4" />
      <circle cx="176" cy="91" r="13" fill="#1C1917" />
      <circle cx="176" cy="91" r="6" fill="#E7E5E4" />
      <circle cx="204" cy="91" r="11" fill="#1C1917" />
      <circle cx="204" cy="91" r="5" fill="#E7E5E4" />
      <defs>
        <linearGradient
          id="chopifyBoxGrad"
          x1="88"
          y1="26"
          x2="212"
          y2="80"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="var(--primary)" />
          <stop offset="1" stopColor="var(--dashboard-ink-soft)" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function PerformanceSparklineSvg({ values }: { values: number[] }) {
  const pts = values.length >= 2 ? values : [78, 86, 82, 91, 88, 94];
  const min = Math.min(...pts, 0);
  const max = Math.max(...pts, 100);
  const span = Math.max(1, max - min);
  const w = 188;
  const h = 76;
  const padX = 12;
  const padY = 16;

  const coords = pts.map((val, idx) => {
    const x = padX + (idx / (pts.length - 1)) * (w - padX * 2);
    const y = h - padY - ((val - min) / span) * (h - padY * 2);
    return { x, y };
  });

  const pathD = coords
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-[80px] w-full max-w-[200px] overflow-visible"
      aria-hidden="true"
    >
      <path
        d={pathD}
        fill="none"
        stroke="var(--dashboard-gold)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {coords.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r="4"
          fill="var(--dashboard-ink-soft)"
          stroke="var(--dashboard-gold)"
          strokeWidth="2.2"
        />
      ))}
    </svg>
  );
}

export function AdminOverviewBento({
  data,
  announcementDraft,
  onAnnouncementDraftChange,
  expandedOverviewOrderId,
  onToggleOverviewOrder,
  onNavigateTab,
  onFocusOrderSearch,
  onRefresh,
  onRequestDeleteOrder,
}: {
  data: AdminDashboardData;
  announcementDraft: string;
  onAnnouncementDraftChange: (v: string) => void;
  expandedOverviewOrderId: string | null;
  onToggleOverviewOrder: (id: string) => void;
  onNavigateTab: (tab: AdminTab) => void;
  onFocusOrderSearch: (q: string) => void;
  onRefresh: () => Promise<void>;
  onRequestDeleteOrder: (target: OrderDeleteTarget) => void;
}) {
  const { settings, orders, vendors, couriers, vendorPayouts = [], finances } = data;

  const [vendorFilterId, setVendorFilterId] = useState<string>("all");
  const [heroScope, setHeroScope] = useState<HeroScopeFilter>("live");
  const [trendRangeDays, setTrendRangeDays] = useState<7 | 14>(7);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [selectedLiveOrderId, setSelectedLiveOrderId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const scopedOrders = useMemo(
    () => (vendorFilterId === "all" ? orders : orders.filter((o) => o.vendorId === vendorFilterId)),
    [orders, vendorFilterId],
  );

  const progress = useMemo(
    () => computeFulfillmentProgress(scopedOrders, settings.maxOrdersPerSlot, heroScope),
    [scopedOrders, settings.maxOrdersPerSlot, heroScope],
  );

  const trendSeries = useMemo(
    () => computeOrderTrendSeries(scopedOrders, trendRangeDays),
    [scopedOrders, trendRangeDays],
  );

  const breakdown = useMemo(() => computeOrderStatusBreakdown(scopedOrders), [scopedOrders]);
  const performance = useMemo(() => computeFulfillmentPerformance(scopedOrders), [scopedOrders]);
  const capacity = useMemo(() => computeCapacityMetrics(data), [data]);
  const inboxItems = useMemo(() => buildAdminInboxFeed(data, 4), [data]);
  const slaExceptions = useMemo(
    () => computeAdminSlaExceptions(orders, vendorPayouts),
    [orders, vendorPayouts],
  );

  const activeLiveDeliveries = useMemo(
    () => scopedOrders.filter((o) => !["cancelled", "delivered", "locked"].includes(o.status)),
    [scopedOrders],
  );
  const activeLiveOrder =
    activeLiveDeliveries.find((o) => o.id === selectedLiveOrderId) ??
    activeLiveDeliveries[0] ??
    null;
  const activeLiveVendor = activeLiveOrder
    ? (vendors.find((v) => v.id === activeLiveOrder.vendorId) ?? null)
    : null;

  const spotlightPool = useMemo(() => {
    return activeLiveDeliveries.length > 0 ? activeLiveDeliveries : scopedOrders;
  }, [activeLiveDeliveries, scopedOrders]);

  const safeSpotlightIdx =
    spotlightPool.length > 0
      ? ((spotlightIndex % spotlightPool.length) + spotlightPool.length) % spotlightPool.length
      : 0;
  const spotlightOrder = spotlightPool[safeSpotlightIdx] ?? null;
  const spotlightStage = spotlightOrder ? computeOrderStageProgress(spotlightOrder) : null;
  const spotlightVendor = spotlightOrder
    ? (vendors.find((v) => v.id === spotlightOrder.vendorId) ?? null)
    : null;

  const pendingCouriers = couriers.filter((c) => c.status === "pending");
  const pendingVendors = vendors.filter((v) => v.status === "pending");
  const pendingDeletions = data.accountDeletionRequests.filter((r) => r.status === "pending");
  const primaryAlert = slaExceptions[0] ?? null;
  const recentOrders = scopedOrders.slice(0, 6);

  const runCap = Number(settings.maxOrdersPerRun ?? 5);
  const slotCap = Number(settings.maxOrdersPerSlot ?? 40);
  const platformRevenuePesewas =
    Number(finances.totalCommissionPesewas ?? 0) +
    Number(finances.serviceChargeRevenuePesewas ?? 0);

  const updateSettingsQuick = async (
    patch: Parameters<typeof updateAdminSettingsFn>[0]["data"],
    message?: string,
  ) => {
    setBusyAction(true);
    try {
      await updateAdminSettingsFn({ data: patch });
      await onRefresh();
      if (message) toast.success(message);
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.quick-setting", err, "Could not update setting.", "general"),
      );
    } finally {
      setBusyAction(false);
    }
  };

  const quickUpdateSpotlight = async (
    payload: Parameters<typeof updateAdminOrderFn>[0]["data"],
    successMsg: string,
  ) => {
    setBusyAction(true);
    try {
      await updateAdminOrderFn({ data: payload });
      await onRefresh();
      toast.success(successMsg);
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.spotlight-update", err, "Could not update order.", "general"),
      );
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="admin-bento-stack admin-bento-root">
      {/* Top Contextual Filter & Live Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter dashboard by kitchen"
            value={vendorFilterId}
            onChange={(e) => {
              setVendorFilterId(e.target.value);
              setSpotlightIndex(0);
            }}
            className="admin-select-pill"
          >
            <option value="all">All kitchens ({vendors.length})</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busyAction}
            className={`admin-pill-toggle ${settings.slotOpen ? "admin-pill-toggle--mint" : ""}`}
            onClick={() =>
              void updateSettingsQuick(
                { slotOpen: !settings.slotOpen },
                !settings.slotOpen ? "Lunch slot opened." : "Lunch slot closed.",
              )
            }
          >
            <span>{settings.slotOpen ? "Slot open" : "Slot closed"}</span>
          </button>

          <button
            type="button"
            disabled={busyAction}
            className={`admin-pill-toggle ${
              settings.maintenanceMode ? "admin-pill-toggle--coral" : ""
            }`}
            onClick={() =>
              void updateSettingsQuick(
                { maintenanceMode: !settings.maintenanceMode },
                !settings.maintenanceMode ? "Maintenance mode ON." : "Maintenance mode OFF.",
              )
            }
          >
            <Wrench size={12} />
            <span>{settings.maintenanceMode ? "Maintenance ON" : "Maintenance"}</span>
          </button>
        </div>

        {(pendingCouriers.length > 0 ||
          pendingVendors.length > 0 ||
          pendingDeletions.length > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {pendingCouriers.length + pendingVendors.length > 0 && (
              <button
                type="button"
                className="admin-pill-toggle admin-pill-toggle--coral"
                onClick={() => onNavigateTab("approvals")}
              >
                {pendingCouriers.length + pendingVendors.length} pending approval(s)
                <ArrowRight size={12} />
              </button>
            )}
            {pendingDeletions.length > 0 && (
              <button
                type="button"
                className="admin-pill-toggle admin-pill-toggle--coral"
                onClick={() => onNavigateTab("deletions")}
              >
                {pendingDeletions.length} deletion request(s)
                <ArrowRight size={12} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* ROW 1: Full-Width Hero Operations Map & Live Progress Card */}
      <section className="admin-hero-map-card" aria-label="Operations progress and live alerts">
        <DispatchRouteMapSvg />

        <div className="relative z-10 grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(240px,310px)] lg:items-center">
          <div className="space-y-4">
            {/* Segmented Filter Tabs matching reference */}
            <div
              className="inline-flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Order stage filter"
            >
              {(
                [
                  { id: "live", label: `In delivery (${progress.liveCount})` },
                  { id: "pending", label: `Pending (${progress.pendingCount})` },
                  { id: "delivered", label: `Delivered (${progress.deliveredCount})` },
                ] as const
              ).map((tab) => {
                const active = heroScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHeroScope(tab.id)}
                    className={`admin-seg-btn ${active ? "admin-seg-btn--active" : ""}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Big Progress KPI */}
            <div className="max-w-sm space-y-2">
              <span className="block text-xs font-semibold text-muted-foreground">
                Overall fulfillment progress
              </span>
              <div className="flex items-baseline gap-2.5">
                <strong className="cg-mono-num text-4xl font-extrabold tracking-tight text-foreground">
                  {progress.progressPercent}%
                </strong>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {progress.totalActiveCount} active orders
                </span>
              </div>
              <div className="admin-progress-track">
                <div
                  className="admin-progress-fill"
                  style={{
                    width: `${Math.max(progress.progressPercent, progress.totalActiveCount > 0 ? 6 : 0)}%`,
                  }}
                />
              </div>
            </div>

            {/* Dual Mini Stat Tiles */}
            <div className="flex flex-wrap gap-2.5">
              <div className="admin-hero-mini-tile">
                <span className="admin-mini-icon">
                  <TrendingUp size={14} />
                </span>
                <div>
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    Scoped GMV
                  </span>
                  <strong className="cg-mono-num text-sm font-extrabold text-primary">
                    {money(progress.scopedGmvPesewas)}
                  </strong>
                </div>
              </div>

              <div className="admin-hero-mini-tile">
                <span className="admin-mini-icon">
                  <Clock size={14} />
                </span>
                <div>
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    Lunch window
                  </span>
                  <strong className="cg-mono-num text-sm font-extrabold text-primary">
                    {settings.cutoffLabel} → {settings.handoverLabel}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {/* Floating Alerts Sub-Card matching reference */}
          <div className="admin-floating-alert-card">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-xs font-extrabold text-foreground">Alerts</strong>
              <button
                type="button"
                className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={() => onNavigateTab(primaryAlert ? primaryAlert.targetTab : "dispatch")}
              >
                View all
              </button>
            </div>

            <div className="mt-3 flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                <AlertCircle size={14} />
              </span>
              <div className="min-w-0">
                <strong className="block text-xs font-bold text-foreground">
                  {primaryAlert
                    ? primaryAlert.title
                    : pendingCouriers.length + pendingVendors.length > 0
                      ? `${pendingCouriers.length + pendingVendors.length} partner review(s)`
                      : "Operations running smoothly"}
                </strong>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  {primaryAlert
                    ? primaryAlert.detail
                    : pendingCouriers.length + pendingVendors.length > 0
                      ? "New partner registrations are awaiting verification."
                      : `${capacity.onlineCouriers} online courier(s) across ${data.handoverPoints.filter((h) => h.active).length} active drop point(s).`}
                </p>
              </div>
            </div>

            <button
              type="button"
              className="admin-coral-pill-btn mt-3.5 w-full"
              onClick={() => {
                if (primaryAlert) {
                  onNavigateTab(primaryAlert.targetTab);
                  if (primaryAlert.targetTab === "dispatch") {
                    onFocusOrderSearch(primaryAlert.referenceId);
                  }
                } else if (pendingCouriers.length + pendingVendors.length > 0) {
                  onNavigateTab("approvals");
                } else {
                  onNavigateTab("dispatch");
                }
              }}
            >
              {primaryAlert ? "View details" : "Inspect dispatch"}
            </button>
          </div>
        </div>
      </section>

      {/* LIVE DELIVERY ROUTE MAP: Appears only while deliveries are active; clears automatically when 0 active */}
      {activeLiveOrder && (
        <section className="admin-card space-y-3" aria-label="Live delivery routes map">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold tracking-tight text-foreground">
                Live delivery route monitor
                {activeLiveDeliveries.length > 1 && (
                  <span className="ml-2 text-xs font-semibold text-primary tabular-nums">
                    ({activeLiveDeliveries.length} active)
                  </span>
                )}
              </h2>
              <p className="text-xs text-muted-foreground">
                {activeLiveOrder.assignedCourierName
                  ? `${activeLiveOrder.assignedCourierName} · `
                  : "Awaiting rider · "}
                #{activeLiveOrder.orderNumber} · {activeLiveOrder.vendorName} →{" "}
                {activeLiveOrder.dropPoint}
              </p>
            </div>
          </div>

          {activeLiveDeliveries.length > 1 && (
            <div className="space-y-1.5" aria-label="Active dispatch riders">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Active dispatch riders — select a rider to view route
              </span>
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {activeLiveDeliveries.map((ord) => {
                  const isSelected = ord.id === activeLiveOrder.id;
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setSelectedLiveOrderId(ord.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        isSelected
                          ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                          : "border-border bg-background text-foreground hover:bg-muted/60"
                      }`}
                    >
                      <div className="min-w-0">
                        <strong className="block truncate font-bold">
                          {ord.assignedCourierName || "Awaiting dispatch rider"}
                        </strong>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          #{ord.orderNumber} · {ord.dropPoint}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          isSelected
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {ord.status.replace("_", " ")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <OrderPrepCountdownStrip
              orderId={activeLiveOrder.id}
              orderNumber={activeLiveOrder.orderNumber}
              status={activeLiveOrder.status}
              createdAt={activeLiveOrder.createdAt}
              updatedAt={activeLiveOrder.updatedAt}
              prepMinutes={activeLiveOrder.vendorPrepMinutes}
              perspective="admin"
            />
            <LiveDeliveryMap
              perspective="admin"
              heightClassName="h-[300px] sm:h-[360px]"
              order={{
                id: activeLiveOrder.id,
                orderNumber: activeLiveOrder.orderNumber,
                vendorName: activeLiveOrder.vendorName,
                vendorAddress: activeLiveOrder.vendorAddress ?? activeLiveVendor?.shopAddress,
                dropPoint: activeLiveOrder.dropPoint,
                status: activeLiveOrder.status,
                dispatchTier: activeLiveOrder.dispatchTier,
                institutionId: activeLiveOrder.institutionId,
                institutionName: activeLiveOrder.institutionName ?? undefined,
                gateId: activeLiveOrder.gateId,
                gateName: activeLiveOrder.gateName ?? undefined,
                handoffStage: activeLiveOrder.handoffStage,
                assignedCourierName: activeLiveOrder.assignedCourierName,
                footCourierName: activeLiveOrder.footCourierName,
                footCourierPhone: activeLiveOrder.footCourierPhone,
                vendorLat: activeLiveOrder.vendorLat ?? activeLiveVendor?.shopLat,
                vendorLng: activeLiveOrder.vendorLng ?? activeLiveVendor?.shopLng,
                customerLat: activeLiveOrder.customerLat,
                customerLng: activeLiveOrder.customerLng,
                courierLiveLat: activeLiveOrder.courierLiveLat,
                courierLiveLng: activeLiveOrder.courierLiveLng,
                courierLocationUpdatedAt: activeLiveOrder.courierLocationUpdatedAt,
              }}
            />
          </div>
        </section>
      )}

      {/* ROW 2: 2-Column Asymmetric Split (Order Spotlight + Fleet & Slot Capacity) */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Active Order Detail Spotlight (7 cols) */}
        <section
          className="admin-card lg:col-span-7 flex flex-col justify-between"
          aria-label="Order spotlight"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold tracking-tight text-foreground">
                Order detail
              </h2>
              <div className="flex items-center gap-1.5">
                {spotlightPool.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      className="admin-icon-btn h-7 min-h-0 w-7 p-0"
                      aria-label="Previous order"
                      onClick={() => setSpotlightIndex((i) => i - 1)}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="cg-mono-num px-1 text-[11px] font-semibold text-muted-foreground">
                      {safeSpotlightIdx + 1}/{spotlightPool.length}
                    </span>
                    <button
                      type="button"
                      className="admin-icon-btn h-7 min-h-0 w-7 p-0"
                      aria-label="Next order"
                      onClick={() => setSpotlightIndex((i) => i + 1)}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="text-xs font-semibold text-muted-foreground hover:text-foreground underline-offset-4 hover:underline cursor-pointer ml-1"
                  onClick={() => onNavigateTab("dispatch")}
                >
                  More info
                </button>
              </div>
            </div>

            {spotlightOrder && spotlightStage ? (
              <>
                {/* Vendor / Order Header */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-extrabold text-primary">
                      {spotlightOrder.vendorName.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <strong className="block truncate text-sm font-extrabold text-foreground">
                        {spotlightOrder.vendorName}
                      </strong>
                      <span className="block truncate text-xs text-muted-foreground">
                        ID:{" "}
                        <strong className="cg-mono-num text-foreground">
                          {spotlightOrder.orderNumber}
                        </strong>{" "}
                        · {spotlightOrder.customerName}
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Kitchen rating
                    </span>
                    <div className="mt-0.5 inline-flex items-center gap-0.5 text-[var(--dashboard-gold)]">
                      {[1, 2, 3, 4, 5].map((n) => {
                        const avg = spotlightVendor?.ratingAverage ?? 4.8;
                        return (
                          <Star
                            key={n}
                            size={13}
                            fill={n <= Math.round(avg) ? "var(--dashboard-gold)" : "none"}
                            strokeWidth={2}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 4-Column Structured Detail Grid */}
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-border/60 pt-4">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Items in order
                    </span>
                    <strong className="cg-mono-num block text-2xl font-extrabold text-primary">
                      {spotlightOrder.items.reduce((s, it) => s + it.quantity, 0)}
                    </strong>
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Package size={12} /> {spotlightOrder.items.length} dish(es)
                    </span>
                  </div>

                  <div className="flex flex-col items-start space-y-1">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Fulfillment
                    </span>
                    <CircularStageRing percent={spotlightStage.percent} />
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Drop point
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-foreground">
                      <MapPin size={13} className="shrink-0 text-primary" />
                      <span className="line-clamp-2">{spotlightOrder.dropPoint}</span>
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Code{" "}
                      <strong className="cg-mono-num text-foreground">
                        {spotlightOrder.handoverCode}
                      </strong>
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Status
                    </span>
                    <span className={`admin-stage-chip admin-stage-chip--${spotlightStage.tone}`}>
                      {spotlightStage.stageLabel}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Next:{" "}
                      <strong className="text-foreground">{spotlightStage.nextStepLabel}</strong>
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="my-8 rounded-2xl bg-muted/50 px-4 py-8 text-center">
                <p className="text-xs font-semibold text-foreground">
                  No orders in this filter yet
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Incoming lunch orders will appear here with live stage tracking and quick dispatch
                  controls.
                </p>
              </div>
            )}
          </div>

          {/* Bottom Payment & Quick Dispatch Footer */}
          {spotlightOrder && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted/70 px-4 py-3">
              <div>
                <span className="block text-[11px] font-medium text-muted-foreground">
                  Total order value
                </span>
                <strong className="cg-mono-num text-lg font-extrabold text-foreground">
                  {money(getAdminOrderTotalPesewas(spotlightOrder))}
                </strong>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isOrderTerminalCancelled(spotlightOrder) && (
                  <select
                    aria-label={`Quick assign courier for ${spotlightOrder.orderNumber}`}
                    className="admin-input h-8 min-h-0 w-auto min-w-[138px] text-xs"
                    disabled={busyAction}
                    value={spotlightOrder.assignedCourierId ?? ""}
                    onChange={(e) =>
                      void quickUpdateSpotlight(
                        {
                          orderId: spotlightOrder.id,
                          assignedCourierId: e.target.value || null,
                        },
                        `Courier updated on ${spotlightOrder.orderNumber}.`,
                      )
                    }
                  >
                    <option value="">Unclaimed</option>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                )}

                {canAdminConfirmMomo(spotlightOrder) && (
                  <button
                    type="button"
                    className="admin-icon-btn admin-icon-btn--primary min-h-[32px]"
                    disabled={busyAction}
                    onClick={() =>
                      void quickUpdateSpotlight(
                        { orderId: spotlightOrder.id, momoConfirmed: true },
                        `MoMo confirmed for ${spotlightOrder.orderNumber}.`,
                      )
                    }
                  >
                    <Check size={12} /> Confirm MoMo
                  </button>
                )}

                <span
                  className={`admin-stage-chip ${
                    spotlightOrder.momoConfirmed || spotlightOrder.status === "delivered"
                      ? "admin-stage-chip--success"
                      : "admin-stage-chip--warning"
                  }`}
                >
                  {spotlightOrder.momoConfirmed
                    ? "Paid"
                    : spotlightOrder.paymentMode === "cash"
                      ? "Cash"
                      : "Pending"}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Right: Fleet & Slot Capacity Card (5 cols) */}
        <section
          className="admin-card lg:col-span-5 flex flex-col justify-between"
          aria-label="Fleet and slot capacity"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold tracking-tight text-foreground">
                Slot &amp; fleet capacity
              </h2>
              <button
                type="button"
                className="text-xs font-semibold text-muted-foreground hover:text-foreground underline-offset-4 hover:underline cursor-pointer"
                onClick={() => onNavigateTab("couriers")}
              >
                Manage fleet
              </button>
            </div>

            <div className="my-3">
              <FleetIllustrationSvg />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <strong className="cg-mono-num text-2xl font-extrabold text-foreground">
                  {capacity.slotUtilizationPct}%
                </strong>
                <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                  {progress.totalActiveCount} / {slotCap} slot orders
                </span>
              </div>
              <div className="admin-progress-track">
                <div
                  className="admin-progress-fill"
                  style={{ width: `${Math.max(capacity.slotUtilizationPct, 4)}%` }}
                />
              </div>
              <span className="block text-[11px] font-medium text-muted-foreground">
                Slot capacity utilized
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-3 border-t border-border/60 pt-3.5">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="block text-[11px] text-muted-foreground">Active couriers</span>
                <strong className="cg-mono-num mt-0.5 inline-flex items-center gap-1.5 text-sm font-extrabold text-foreground">
                  <Bike size={14} className="text-primary" />
                  {capacity.activeCouriers} / {capacity.totalCouriers}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-muted-foreground">Open kitchens</span>
                <strong className="cg-mono-num mt-0.5 inline-flex items-center gap-1.5 text-sm font-extrabold text-foreground">
                  <Store size={14} className="text-primary" />
                  {capacity.activeVendors} / {capacity.totalVendors}
                </strong>
              </div>
            </div>

            {/* Interactive Run Cap & Slot Cap steppers */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/70 px-3 py-2 text-xs">
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">Run cap</span>
                <button
                  type="button"
                  disabled={busyAction}
                  aria-label="Decrease run cap"
                  className="admin-stepper-btn"
                  onClick={() =>
                    void updateSettingsQuick({
                      maxOrdersPerRun: Math.max(5, runCap - 5),
                    })
                  }
                >
                  −
                </button>
                <strong className="cg-mono-num min-w-[22px] text-center font-bold">{runCap}</strong>
                <button
                  type="button"
                  disabled={busyAction}
                  aria-label="Increase run cap"
                  className="admin-stepper-btn"
                  onClick={() =>
                    void updateSettingsQuick({
                      maxOrdersPerRun: Math.min(40, runCap + 5),
                    })
                  }
                >
                  +
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">Slot cap</span>
                <button
                  type="button"
                  disabled={busyAction}
                  aria-label="Decrease slot cap"
                  className="admin-stepper-btn"
                  onClick={() =>
                    void updateSettingsQuick({
                      maxOrdersPerSlot: Math.max(20, slotCap - 10),
                    })
                  }
                >
                  −
                </button>
                <strong className="cg-mono-num min-w-[26px] text-center font-bold">
                  {slotCap}
                </strong>
                <button
                  type="button"
                  disabled={busyAction}
                  aria-label="Increase slot cap"
                  className="admin-stepper-btn"
                  onClick={() =>
                    void updateSettingsQuick({
                      maxOrdersPerSlot: Math.min(120, slotCap + 10),
                    })
                  }
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ROW 3: Order Trends Area Chart + Featured Coral Performance Card */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Order Trends Line/Area Chart (7 cols) */}
        <section className="admin-card lg:col-span-7" aria-label="Order trends">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight text-foreground">Order trends</h2>
            <select
              aria-label="Order trends range"
              value={trendRangeDays}
              onChange={(e) => setTrendRangeDays(Number(e.target.value) === 14 ? 14 : 7)}
              className="admin-select-compact"
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
            </select>
          </div>

          <div className="h-[196px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendSeries} margin={{ top: 10, right: 12, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="adminBrandArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid var(--border)",
                    boxShadow: "0 8px 24px rgba(15,23,42,0.08)",
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="orders"
                  name="Orders"
                  stroke="var(--primary)"
                  strokeWidth={2.5}
                  fill="url(#adminBrandArea)"
                  dot={{ r: 4, fill: "#FFFFFF", stroke: "var(--primary)", strokeWidth: 2.2 }}
                  activeDot={{ r: 5.5, fill: "var(--primary)", stroke: "#FFFFFF", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: Featured Coral-Red Delivery Performance Card (5 cols) */}
        <section
          className="admin-coral-feature-card lg:col-span-5 flex flex-col justify-between"
          aria-label="Fulfillment performance"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white">Delivery performance</h2>
            <span className="rounded-lg border border-white/25 bg-white/12 px-2.5 py-1 text-[11px] font-semibold text-white">
              Current window
            </span>
          </div>

          <div className="my-4 flex items-center justify-between gap-4">
            <div>
              <strong className="cg-mono-num block text-5xl font-extrabold leading-none tracking-tight text-white">
                {performance.completionRatePct}%
              </strong>
              <span className="mt-1.5 block text-xs font-medium text-white/85">
                Fulfilled orders ({performance.deliveredCount}/{performance.validCount})
              </span>
            </div>

            <PerformanceSparklineSvg
              values={trendSeries.map((d) =>
                d.orders > 0 ? d.onTimePct : performance.completionRatePct,
              )}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/20 pt-3.5">
            <div className="text-xs text-white/90 tabular-nums">
              <span>Target: {performance.targetPct}%</span>
              <span className="mx-1.5 opacity-60">·</span>
              <span>Rev: {money(platformRevenuePesewas)}</span>
            </div>
            <button
              type="button"
              className="admin-white-cta-btn"
              onClick={() => onNavigateTab("ledger")}
            >
              View report
            </button>
          </div>
        </section>
      </div>

      {/* ROW 4: 3-Column Bento Analytics & Live Inbox Row */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {/* Card 1: Order Breakdown Donut */}
        <section className="admin-card flex flex-col justify-between" aria-label="Order breakdown">
          <h2 className="text-sm font-extrabold tracking-tight text-foreground">Order breakdown</h2>

          <div className="my-auto flex items-center gap-4 pt-3">
            <div className="h-[148px] w-[148px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      scopedOrders.length > 0
                        ? breakdown.filter((s) => s.count > 0)
                        : [{ key: "empty", label: "No orders", count: 1, color: "#ECEEF3" }]
                    }
                    dataKey="count"
                    nameKey="label"
                    innerRadius={42}
                    outerRadius={66}
                    paddingAngle={scopedOrders.length > 0 ? 3 : 0}
                    stroke="none"
                  >
                    {(scopedOrders.length > 0
                      ? breakdown.filter((s) => s.count > 0)
                      : [{ key: "empty", color: "#ECEEF3" }]
                    ).map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: 10,
                      border: "1px solid #ECEEF3",
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <ul className="flex-1 space-y-2.5 text-xs">
              {breakdown.map((slice) => (
                <li key={slice.key} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span>{slice.label}</span>
                  </span>
                  <strong className="cg-mono-num font-bold text-foreground">
                    {slice.percent}%
                  </strong>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Card 2: Daily Volume (GMV) Bar Chart */}
        <section className="admin-card flex flex-col justify-between" aria-label="Daily GMV volume">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold tracking-tight text-foreground">
                Daily volume
              </h2>
              <div className="mt-1 flex items-baseline gap-2">
                <strong className="cg-mono-num text-lg font-extrabold text-foreground">
                  {money(finances.totalGmvPesewas)}
                </strong>
                <span className="text-[11px] font-bold text-emerald-600 tabular-nums">
                  {capacity.momoSharePct}% MoMo
                </span>
              </div>
            </div>
            <span className="text-[11px] font-medium text-muted-foreground">
              Last {trendRangeDays}d
            </span>
          </div>

          <div className="mt-2 h-[126px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={trendSeries.slice(-7)}
                margin={{ top: 6, right: 4, left: -26, bottom: 0 }}
              >
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                />
                <Tooltip
                  formatter={(value: number) => [`GH₵${Number(value).toFixed(2)}`, "GMV"]}
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="gmvGhs" fill="var(--primary)" radius={[6, 6, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Card 3: Unified Action Inbox (Tickets, Approvals, Deletions, Payouts) */}
        <section
          className="admin-card md:col-span-2 xl:col-span-1 flex flex-col justify-between"
          aria-label="Live action inbox"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight text-foreground">
              Messages &amp; queue
            </h2>
            <button
              type="button"
              className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              onClick={() => onNavigateTab("tickets")}
            >
              View all
            </button>
          </div>

          {inboxItems.length === 0 ? (
            <div className="my-auto py-7 text-center">
              <p className="text-xs font-semibold text-foreground">Inbox clear</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                No unread tickets, incidents, or pending partner requests.
              </p>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-border/60">
              {inboxItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigateTab(item.targetTab)}
                  className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-muted/40 rounded-xl px-1.5 -mx-1.5 cursor-pointer"
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-foreground"
                    style={{ backgroundColor: item.accentBg }}
                    aria-hidden="true"
                  >
                    {item.initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="truncate text-xs font-bold text-foreground">
                        {item.title}
                      </strong>
                      <span className="shrink-0 text-[10px] font-medium text-muted-foreground tabular-nums">
                        {item.timeLabel}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">{item.subtitle}</p>
                  </div>
                  {item.unread && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-primary"
                      aria-label="Unread"
                    />
                  )}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ROW 5: Announcement Publisher + Expandable Recent Orders */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="admin-card lg:col-span-12 space-y-3" aria-label="Recent orders">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight text-foreground">
              Recent orders ({scopedOrders.length})
            </h2>
            <button
              type="button"
              className="admin-icon-btn"
              onClick={() => onNavigateTab("dispatch")}
            >
              All orders <ArrowRight size={12} />
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <p className="admin-hint py-3">No orders yet.</p>
          ) : (
            <div className="admin-list">
              {recentOrders.map((o) => (
                <AdminOrderRow
                  key={o.id}
                  order={o}
                  couriers={couriers}
                  expanded={expandedOverviewOrderId === o.id}
                  onToggle={() => onToggleOverviewOrder(o.id)}
                  onRefresh={onRefresh}
                  onRequestDelete={onRequestDeleteOrder}
                />
              ))}
            </div>
          )}
        </section>

        <section
          className="admin-card lg:col-span-12 space-y-2.5"
          aria-label="Site-wide announcement"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight text-foreground">
              Storefront announcement banner
            </h2>
            <span className="admin-hint">Visible on customer pages when set</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              className="admin-input flex-1 min-w-[220px]"
              value={announcementDraft}
              onChange={(e) => onAnnouncementDraftChange(e.target.value)}
              placeholder="Publish a live announcement to customers..."
              aria-label="Announcement banner"
            />
            <button
              type="button"
              className="admin-icon-btn admin-icon-btn--primary"
              disabled={busyAction}
              onClick={() =>
                void updateSettingsQuick(
                  { announcementBanner: announcementDraft.trim() },
                  announcementDraft.trim() ? "Banner published." : "Banner cleared.",
                )
              }
            >
              <Megaphone size={13} /> Publish
            </button>
          </div>
        </section>
      </div>

      {/* Growth Controls (SLA Check, CSV Exports, Morning Reminder, Promo Codes) */}
      <AdminGrowthControls data={data} />

      {/* BOTTOM FULL-WIDTH CORAL ACTION BANNER matching reference */}
      <section className="admin-bottom-coral-banner" aria-label="Operations quick jump">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/18 text-white">
              <Bike size={22} />
            </span>
            <div>
              <strong className="block text-sm font-extrabold tracking-tight text-white sm:text-base">
                Keep full control of your deliveries
              </strong>
              <span className="block text-xs text-white/85">
                Track kitchens, assign couriers, and reconcile payouts in real time.
              </span>
            </div>
          </div>

          <button
            type="button"
            className="admin-white-cta-btn admin-white-cta-btn--lg"
            onClick={() => onNavigateTab("dispatch")}
          >
            <span>Optimize dispatch</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
