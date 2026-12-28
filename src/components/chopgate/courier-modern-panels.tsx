import { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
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
    <section className="cg-surface-panel mb-4 space-y-4" aria-label="Courier shift cockpit">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Shift status &amp; thermal bag
          </div>
          <p className="mt-0.5 text-sm font-semibold text-foreground">
            {activeMode === "online"
              ? "Live on dispatch — receiving ready-for-pickup SMS alerts"
              : activeMode === "on_break"
                ? "On break — SMS dispatch alerts paused until you resume"
                : "Offline — tap Online when ready for Parliament lunch runs"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl border border-border bg-muted p-1"
            role="group"
            aria-label="Courier shift status"
          >
            <button
              type="button"
              disabled={togglingOnline || !canToggleOnline}
              onClick={() => void onSelectShiftMode("online")}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                activeMode === "online"
                  ? "bg-emerald-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Radio size={14} />
              Online
            </button>
            <button
              type="button"
              disabled={togglingOnline}
              onClick={() => void onSelectShiftMode("on_break")}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                activeMode === "on_break"
                  ? "bg-amber-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Coffee size={14} />
              Break
            </button>
            <button
              type="button"
              disabled={togglingOnline}
              onClick={() => void onSelectShiftMode("offline")}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                activeMode === "offline"
                  ? "bg-slate-800 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Power size={14} />
              Offline
            </button>
          </div>
          {onToggleOnSite && (
            <button
              type="button"
              disabled={togglingOnSite || (!isOnSiteToday && !canToggleOnline)}
              onClick={() => void onToggleOnSite(!isOnSiteToday)}
              className={`inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors ${
                isOnSiteToday
                  ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border-border bg-background text-foreground hover:border-primary"
              }`}
              title={
                onSiteExpiresAt
                  ? `On-site check-in expires ${new Date(onSiteExpiresAt).toUTCString()}`
                  : "Confirm you are inside Parliament House today"
              }
            >
              <MapPin size={14} />
              {togglingOnSite
                ? "Updating..."
                : isOnSiteToday
                  ? "On site today · 23:59 GMT"
                  : "I'm on site"}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
          <div className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Earned today
          </div>
          <div className="cg-mono-num mt-0.5 truncate text-[15px] font-extrabold text-foreground sm:text-lg">
            {money(summary.totalEarnedTodayPesewas)}
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
            {summary.completedTodayCount} drop{summary.completedTodayCount === 1 ? "" : "s"} · Tips{" "}
            <span className="cg-mono-num font-semibold text-foreground">
              {money(summary.tipsTodayPesewas)}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
          <div className="flex items-center justify-between gap-1">
            <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Bag load
            </span>
            <span className="cg-mono-num shrink-0 text-[10.5px] font-bold text-foreground">
              {summary.activePackCount}/{bagCapacity}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all ${
                summary.bagLoadPct >= 90 ? "bg-amber-600" : "bg-primary"
              }`}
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

        <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
          <div className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Bond headroom
          </div>
          <div className="cg-mono-num mt-0.5 truncate text-[15px] font-extrabold text-foreground sm:text-lg">
            {bondDropsCovered} drops
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
            {money(bondPostedPesewas)} · {money(serviceChargePerDrop)}/drop
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
          <div className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Available credit
          </div>
          <div className="cg-mono-num mt-0.5 truncate text-[15px] font-extrabold text-foreground sm:text-lg">
            {money(availableCreditPesewas)}
          </div>
          <div className="mt-0.5 flex items-center gap-1 truncate text-[10.5px] text-muted-foreground">
            <Briefcase size={11} className="shrink-0" />
            <span className="truncate">Ready for runs</span>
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

  if (stops.length === 0) return null;

  return (
    <section
      className="cg-surface-panel mb-4 space-y-3"
      aria-label="Sequenced multi-stop route sheet"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <Navigation size={17} className="text-primary" />
            Sequenced multi-stop route sheet
          </h2>
        </div>
        <span className="cg-mono-num text-xs font-bold text-foreground">
          {stops.length} stop{stops.length === 1 ? "" : "s"}
        </span>
      </div>

      <ol className="space-y-2.5">
        {stops.map((stop, idx) => {
          const isNext = idx === 0;
          return (
            <li
              key={`${stop.stage}-${stop.stopIndex}-${stop.label}`}
              className={`rounded-xl border p-3.5 transition-colors ${
                isNext ? "border-primary/50 bg-primary/5" : "border-border bg-background"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="cg-mono-num inline-flex h-6 w-6 items-center justify-center rounded-md bg-foreground text-xs font-bold text-background">
                      {stop.stopIndex}
                    </span>
                    <strong className="text-sm font-bold text-foreground">{stop.label}</strong>
                    {isNext && (
                      <span className="text-[11px] font-bold uppercase tracking-wide text-primary">
                        Next stop
                      </span>
                    )}
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MapPin size={13} className="shrink-0 text-primary" />
                    <span className="truncate">{stop.address}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                    <span className="cg-mono-num font-semibold text-foreground">
                      {stop.packCount} pack{stop.packCount === 1 ? "" : "s"}
                    </span>
                    <span>Orders: {stop.orderNumbers.join(", ")}</span>
                    {stop.stage === "pickup" && (
                      <span className="cg-mono-num inline-flex items-center gap-1 font-bold text-foreground">
                        <KeyRound size={12} className="text-primary" />
                        Kitchen PIN{stop.orderNumbers.length > 1 ? "s" : ""}:{" "}
                        {stop.orderNumbers.map((num) => deriveKitchenPickupPin(num)).join(" · ")}
                      </span>
                    )}
                  </div>
                </div>

                <a
                  href={stop.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="outline-button min-h-[42px] shrink-0 whitespace-nowrap text-xs"
                >
                  <ExternalLink size={14} />
                  Navigate
                </a>
              </div>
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
