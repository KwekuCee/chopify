import { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coffee,
  ExternalLink,
  KeyRound,
  MapPin,
  Navigation,
  Phone,
  Power,
  Radio,
} from "lucide-react";
import { money } from "@/lib/money";
import type { ConnectedOrder } from "@/lib/ops-types";
import {
  computeCourierShiftSummary,
  deriveKitchenPickupPin,
  sequenceCourierRouteStops,
} from "@/lib/portal-modernization";

export type CourierShiftMode = "online" | "on_break" | "offline";

export function CourierShiftCockpitBar({
  rawOrders,
  online,
  shiftMode,
  onSelectShiftMode,
  togglingOnline,
  canToggleOnline,
  bagCapacity,
  onBagCapacityChange,
  bondPostedPesewas,
  serviceChargePerDrop,
  availableCreditPesewas,
  isOnSiteToday = false,
  onSiteExpiresAt = "",
  togglingOnSite = false,
  onToggleOnSite,
}: {
  rawOrders: ConnectedOrder[];
  online: boolean;
  shiftMode: CourierShiftMode;
  onSelectShiftMode: (mode: CourierShiftMode) => Promise<void> | void;
  togglingOnline: boolean;
  canToggleOnline: boolean;
  bagCapacity: number;
  onBagCapacityChange: (next: number) => void;
  bondPostedPesewas: number;
  serviceChargePerDrop: number;
  availableCreditPesewas: number;
  isOnSiteToday?: boolean;
  onSiteExpiresAt?: string;
  togglingOnSite?: boolean;
  onToggleOnSite?: (next: boolean) => Promise<void> | void;
}) {
  const summary = useMemo(
    () => computeCourierShiftSummary(rawOrders, bagCapacity),
    [rawOrders, bagCapacity],
  );
  const bondDropsCovered =
    serviceChargePerDrop > 0 ? Math.floor(bondPostedPesewas / serviceChargePerDrop) : 0;
  const activeMode: CourierShiftMode = online
    ? "online"
    : shiftMode === "on_break"
      ? "on_break"
      : "offline";

  return (
    <section className="cg-courier-card mb-4 space-y-3" aria-label="Courier shift cockpit">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="inline-flex rounded-xl border border-border bg-muted/80 p-1"
          role="group"
          aria-label="Courier shift status"
        >
          <button
            type="button"
            disabled={togglingOnline || !canToggleOnline}
            onClick={() => void onSelectShiftMode("online")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
              activeMode === "online"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Radio size={13} />
            Online
          </button>
          <button
            type="button"
            disabled={togglingOnline}
            onClick={() => void onSelectShiftMode("on_break")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
              activeMode === "on_break"
                ? "bg-[var(--dashboard-gold)] text-[var(--dashboard-ink-soft)] shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Coffee size={13} />
            Break
          </button>
          <button
            type="button"
            disabled={togglingOnline}
            onClick={() => void onSelectShiftMode("offline")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
              activeMode === "offline"
                ? "bg-[var(--dashboard-ink-soft)] text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Power size={13} />
            Offline
          </button>
        </div>

        {onToggleOnSite && (
          <button
            type="button"
            disabled={togglingOnSite || (!isOnSiteToday && !canToggleOnline)}
            onClick={() => void onToggleOnSite(!isOnSiteToday)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-bold transition-colors ${
              isOnSiteToday
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:border-primary"
            }`}
            title={
              onSiteExpiresAt
                ? `On-site check-in expires ${new Date(onSiteExpiresAt).toUTCString()}`
                : "Confirm you are inside Parliament House today"
            }
          >
            <MapPin size={14} />
            {togglingOnSite ? "Updating..." : isOnSiteToday ? "On site today" : "I'm on site"}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="cg-courier-stat-tile">
          <div className="text-[10.5px] font-semibold text-muted-foreground">Earned today</div>
          <div className="mt-0.5 truncate text-base font-extrabold text-foreground tabular-nums">
            {money(summary.totalEarnedTodayPesewas)}
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground tabular-nums">
            {summary.completedTodayCount} drop{summary.completedTodayCount === 1 ? "" : "s"} · Tips{" "}
            {money(summary.tipsTodayPesewas)}
          </div>
        </div>

        <div className="cg-courier-stat-tile">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-semibold text-muted-foreground">Thermal bag</span>
            <span className="text-[11px] font-bold text-primary tabular-nums">
              {summary.activePackCount}/{bagCapacity}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${summary.bagLoadPct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
            <span className="truncate">{summary.remainingBagSlots} free</span>
            <div
              className="inline-flex items-center gap-0.5"
              role="group"
              aria-label="Bag capacity"
            >
              {[4, 6, 8].map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => onBagCapacityChange(cap)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                    bagCapacity === cap
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {cap}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="cg-courier-stat-tile">
          <div className="text-[10.5px] font-semibold text-muted-foreground">Bond coverage</div>
          <div className="mt-0.5 truncate text-base font-extrabold text-foreground tabular-nums">
            {bondDropsCovered} drops
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground tabular-nums">
            {money(bondPostedPesewas)} · {money(serviceChargePerDrop)}/drop
          </div>
        </div>

        <div className="cg-courier-stat-tile">
          <div className="text-[10.5px] font-semibold text-muted-foreground">Credit ready</div>
          <div className="mt-0.5 truncate text-base font-extrabold text-foreground tabular-nums">
            {money(availableCreditPesewas)}
          </div>
          <div className="mt-0.5 flex items-center gap-1 truncate text-[10.5px] text-muted-foreground">
            <Briefcase size={11} className="shrink-0 text-primary" />
            <span className="truncate">Active balance</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CourierRouteSheetPanel({
  activeOrders,
  vendorAddressById,
}: {
  activeOrders: ConnectedOrder[];
  vendorAddressById: Record<string, { address?: string; lat?: number | null; lng?: number | null }>;
}) {
  const stops = useMemo(
    () => sequenceCourierRouteStops(activeOrders, vendorAddressById),
    [activeOrders, vendorAddressById],
  );
  const [expandedStopKey, setExpandedStopKey] = useState<string | null>(null);

  if (stops.length === 0) return null;

  return (
    <section
      className="mb-3 rounded-2xl border border-border bg-card px-3 py-2.5 shadow-xs space-y-2"
      aria-label="Sequenced multi-stop route sheet"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h2 className="flex items-center gap-1.5 text-xs font-extrabold text-foreground">
          <Navigation size={14} className="text-primary shrink-0" />
          Route sheet
        </h2>
        <span className="cg-mono-num text-[11px] font-bold text-muted-foreground">
          {stops.length} stop{stops.length === 1 ? "" : "s"}
        </span>
      </div>

      <ol className="space-y-1.5">
        {stops.map((stop, idx) => {
          const isNext = idx === 0;
          const stopKey = `${stop.stage}-${stop.stopIndex}-${stop.label}`;
          const isOpen = expandedStopKey === stopKey;
          const stageLabel = stop.stage === "pickup" ? "Pickup" : "Drop";
          return (
            <li
              key={stopKey}
              className={`rounded-xl border transition-colors ${
                isNext ? "border-primary/40 bg-primary/5" : "border-border bg-background"
              }`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setExpandedStopKey((prev) => (prev === stopKey ? null : stopKey))}
                className="flex w-full min-h-[40px] items-center justify-between gap-2 px-2.5 py-2 text-left"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="cg-mono-num inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-foreground text-[11px] font-bold text-background">
                    {stop.stopIndex}
                  </span>
                  <span
                    className={`shrink-0 text-[11px] font-extrabold ${
                      stop.stage === "pickup" ? "text-[#9e2a2b]" : "text-[#166534]"
                    }`}
                  >
                    {stageLabel}
                  </span>
                  <span className="truncate text-xs font-bold text-foreground">{stop.label}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="cg-mono-num font-semibold">{stop.packCount}p</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform ${isOpen ? "rotate-180 text-foreground" : ""}`}
                  />
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-border/70 px-3 py-2.5 space-y-2">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MapPin size={13} className="shrink-0 text-primary" />
                    <span className="truncate">{stop.address}</span>
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="cg-mono-num font-semibold text-foreground">
                        {stop.packCount} pack{stop.packCount === 1 ? "" : "s"}
                      </span>
                      <span>Orders: {stop.orderNumbers.join(", ")}</span>
                      {stop.stage === "pickup" && (
                        <span className="cg-mono-num inline-flex items-center gap-1 font-bold text-foreground">
                          <KeyRound size={12} className="text-primary" />
                          PIN:{" "}
                          {stop.orderNumbers.map((num) => deriveKitchenPickupPin(num)).join(" · ")}
                        </span>
                      )}
                    </div>
                    <a
                      href={stop.mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="outline-button min-h-[36px] shrink-0 whitespace-nowrap px-3 text-xs"
                    >
                      <ExternalLink size={13} />
                      Navigate
                    </a>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function SlideToConfirmControl({
  label,
  busyLabel = "Updating...",
  disabled = false,
  onConfirm,
}: {
  label: string;
  busyLabel?: string;
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const [value, setValue] = useState(0);
  const [confirmed, setConfirmed] = useState(false);

  const handleComplete = async () => {
    if (disabled || confirmed) return;
    setConfirmed(true);
    try {
      await onConfirm();
    } finally {
      setValue(0);
      setConfirmed(false);
    }
  };

  return (
    <div className={`cg-slide-track ${disabled ? "opacity-60" : ""}`} aria-disabled={disabled}>
      <div className="cg-slide-fill" style={{ width: `${Math.max(12, value)}%` }} />
      <div
        className="pointer-events-none absolute top-1 bottom-1 left-1 flex w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm transition-[left]"
        style={{
          left: `calc(${Math.min(88, Math.max(1, value))}% - ${value > 12 ? "20px" : "0px"})`,
        }}
        aria-hidden="true"
      >
        {confirmed ? <CheckCircle2 size={17} /> : <ChevronRight size={18} />}
      </div>
      <span className="cg-slide-label">{disabled || confirmed ? busyLabel : label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        disabled={disabled || confirmed}
        aria-label={label}
        className="cg-slide-range"
        onChange={(e) => {
          const next = Number(e.target.value);
          setValue(next);
          if (next >= 92) {
            void handleComplete();
          }
        }}
        onPointerUp={() => {
          if (value < 92) setValue(0);
        }}
        onTouchEnd={() => {
          if (value < 92) setValue(0);
        }}
        onKeyUp={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            void handleComplete();
          } else if (value < 92) {
            setValue(0);
          }
        }}
      />
    </div>
  );
}

export function CourierGateArrivalTimer({
  orderNumber,
  customerPhone,
  onMarkNoShow,
}: {
  orderNumber: string;
  customerPhone?: string;
  onMarkNoShow: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(300);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-50/70 px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-2 font-semibold text-foreground">
        <Clock size={14} className="shrink-0 text-amber-700" />
        <span>
          At gate for {orderNumber} ·{" "}
          <span className="cg-mono-num font-bold">
            {secondsLeft > 0
              ? `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} wait window`
              : "5-min wait complete"}
          </span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {customerPhone && (
          <a
            href={`tel:${customerPhone}`}
            className="outline-button min-h-[34px] px-2.5 text-xs whitespace-nowrap"
          >
            <Phone size={13} />
            Call customer
          </a>
        )}
        {secondsLeft === 0 && (
          <button
            type="button"
            className="outline-button min-h-[34px] px-2.5 text-xs whitespace-nowrap"
            onClick={onMarkNoShow}
          >
            Mark no-show
          </button>
        )}
      </div>
    </div>
  );
}
