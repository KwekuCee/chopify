import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronRight, Clock3, Flame } from "lucide-react";
import { computePrepCountdown } from "@/lib/live-tracking";

export type OrderPrepCountdownStripProps = {
  orderId: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  updatedAt?: string | null | undefined;
  prepMinutes?: number | null | undefined;
  perspective: "customer" | "vendor" | "courier" | "admin";
  onCountdownComplete?: () => void;
};

/**
 * Compact inline kitchen preparation timer shown inside active order cards once the
 * kitchen marks the order as `preparing`. Automatically triggers `onCountdownComplete`
 * when the timer reaches 00:00 so the order transitions to `ready` immediately.
 */
export function OrderPrepCountdownStrip({
  orderId,
  orderNumber,
  status,
  createdAt,
  updatedAt,
  prepMinutes,
  perspective,
  onCountdownComplete,
}: OrderPrepCountdownStripProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const firedForOrderRef = useRef<string | null>(null);

  const countdown = computePrepCountdown({
    status,
    createdAt,
    updatedAt,
    prepMinutes,
    nowMs,
  });

  useEffect(() => {
    if (!countdown.active) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [countdown.active]);

  useEffect(() => {
    if (!countdown.active || !countdown.isReadyDue || !onCountdownComplete) return;
    const key = `${orderId}:${updatedAt ?? createdAt}`;
    if (firedForOrderRef.current === key) return;
    firedForOrderRef.current = key;
    onCountdownComplete();
  }, [countdown.active, countdown.isReadyDue, createdAt, onCountdownComplete, orderId, updatedAt]);

  if (!countdown.active) return null;

  const isUrgent = countdown.remainingSeconds <= 180;
  const label = countdown.isReadyDue
    ? perspective === "vendor"
      ? "Prep time reached — marking ready for riders"
      : "Order ready for courier pickup"
    : perspective === "customer"
      ? `Preparing your meal (${countdown.totalMinutes} min target)`
      : perspective === "vendor"
        ? `Cooking timer (${countdown.totalMinutes} min) · auto-ready at 00:00`
        : `Kitchen preparing #${orderNumber}`;

  return (
    <div
      className={`rounded-xl border px-3 py-2 text-xs ${
        countdown.isReadyDue
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100"
          : isUrgent
            ? "border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100"
            : "border-primary/25 bg-primary/5 text-foreground"
      }`}
      aria-live="polite"
      aria-label={`Prep countdown for ${orderNumber}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
          {countdown.isReadyDue ? (
            <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
          ) : isUrgent ? (
            <Flame size={14} className="shrink-0 text-amber-600" />
          ) : (
            <Clock3 size={14} className="shrink-0 text-primary" />
          )}
          <span className="truncate">{label}</span>
        </span>
        <strong className="shrink-0 font-mono text-sm font-extrabold tabular-nums">
          {countdown.isReadyDue ? "00:00" : countdown.remainingLabel}
        </strong>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
        <div
          className={`h-full rounded-full transition-all duration-700 ${
            countdown.isReadyDue ? "bg-emerald-600" : isUrgent ? "bg-amber-500" : "bg-primary"
          }`}
          style={{ width: `${countdown.progressPercent}%` }}
        />
      </div>
    </div>
  );
}

export type FloatingPrepOrderItem = {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  updatedAt?: string | null | undefined;
  prepMinutes?: number | null | undefined;
  subtitle?: string | undefined;
};

/**
 * Floating circular live countdown widget for Customer & Vendor views.
 * Shows an animated SVG progress ring with large centered minutes and smaller
 * seconds underneath, floating unobtrusively above the bottom bar.
 * When any preparing order reaches 00:00, triggers `onOrderCountdownComplete(orderId)`
 * immediately so the kitchen order flips to `ready` for dispatch riders.
 */
export function FloatingPrepCountdownCircle({
  orders,
  perspective,
  onOrderCountdownComplete,
  onSelectOrder,
}: {
  orders: FloatingPrepOrderItem[];
  perspective: "customer" | "vendor";
  onOrderCountdownComplete?: (orderId: string) => void;
  onSelectOrder?: (orderId: string) => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedIndex, setSelectedIndex] = useState(0);
  const firedIdsRef = useRef<Set<string>>(new Set());

  const preparingOrders = useMemo(() => orders.filter((o) => o.status === "preparing"), [orders]);

  useEffect(() => {
    if (preparingOrders.length === 0) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [preparingOrders.length]);

  const evaluated = useMemo(
    () =>
      preparingOrders
        .map((order) => ({
          order,
          countdown: computePrepCountdown({
            status: order.status,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
            prepMinutes: order.prepMinutes,
            nowMs,
          }),
        }))
        .filter((entry) => entry.countdown.active)
        .sort((a, b) => a.countdown.remainingSeconds - b.countdown.remainingSeconds),
    [nowMs, preparingOrders],
  );

  // Fire auto-ready callback for every preparing order that reaches 00:00
  useEffect(() => {
    if (!onOrderCountdownComplete) return;
    for (const entry of evaluated) {
      if (!entry.countdown.isReadyDue) continue;
      const key = `${entry.order.id}:${entry.order.updatedAt ?? entry.order.createdAt}`;
      if (firedIdsRef.current.has(key)) continue;
      firedIdsRef.current.add(key);
      onOrderCountdownComplete(entry.order.id);
    }
  }, [evaluated, onOrderCountdownComplete]);

  if (evaluated.length === 0) return null;

  const safeIdx = selectedIndex % evaluated.length;
  const active = evaluated[safeIdx] ?? evaluated[0]!;
  const { order, countdown } = active;
  const isUrgent = countdown.remainingSeconds <= 180;
  const isDone = countdown.isReadyDue;

  // SVG circular ring geometry
  const size = 86;
  const strokeWidth = 5.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const remainingFraction = Math.max(0, Math.min(1, 1 - countdown.progressPercent / 100));
  const strokeDashoffset = circumference * (1 - remainingFraction);

  const ringStroke = isDone
    ? "#16a34a"
    : isUrgent
      ? "#d97706"
      : perspective === "vendor"
        ? "#14532d"
        : "#b91c1c";

  const handleCircleClick = () => {
    if (evaluated.length > 1) {
      setSelectedIndex((prev) => (prev + 1) % evaluated.length);
    }
    if (onSelectOrder) {
      onSelectOrder(order.id);
    }
  };

  return (
    <div
      className="fixed bottom-20 right-4 z-40 md:bottom-6 md:right-6 flex flex-col items-end gap-1.5 pointer-events-none"
      role="status"
      aria-live="polite"
      aria-label={`Prep countdown for ${order.orderNumber}: ${countdown.remainingMinutes} minutes ${countdown.remainingSecondsPart} seconds left`}
    >
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-border/80 bg-card/95 px-2.5 py-1 text-[11px] font-bold text-foreground shadow-md backdrop-blur-md">
        <span
          className={`h-2 w-2 rounded-full ${
            isDone
              ? "bg-emerald-500"
              : isUrgent
                ? "bg-amber-500 animate-pulse"
                : "bg-primary animate-pulse"
          }`}
        />
        <span className="max-w-[140px] truncate">
          {perspective === "customer"
            ? order.subtitle || "Preparing meal"
            : `#${order.orderNumber}`}
        </span>
        {evaluated.length > 1 && (
          <button
            type="button"
            onClick={() => setSelectedIndex((prev) => (prev + 1) % evaluated.length)}
            className="inline-flex items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-extrabold text-muted-foreground hover:text-foreground tabular-nums"
            aria-label="Next preparing order"
          >
            {safeIdx + 1}/{evaluated.length}
            <ChevronRight size={10} />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={handleCircleClick}
        className="pointer-events-auto group relative flex h-[86px] w-[86px] items-center justify-center rounded-full bg-card text-foreground shadow-[0_12px_32px_rgba(15,23,42,0.22)] ring-1 ring-border/90 transition-transform hover:scale-[1.03] active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`Order ${order.orderNumber} preparing: ${countdown.remainingMinutes}m ${countdown.remainingSecondsPart}s remaining`}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90 absolute inset-0"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-muted/70"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={ringStroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className="transition-[stroke-dashoffset] duration-700 ease-linear"
          />
        </svg>

        <div className="relative z-10 flex flex-col items-center justify-center leading-none">
          {isDone ? (
            <>
              <CheckCircle2 size={22} className="text-emerald-600" />
              <span className="mt-1 text-[10px] font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                Ready
              </span>
            </>
          ) : (
            <>
              <span className="text-[26px] font-black tracking-tight tabular-nums text-foreground">
                {countdown.remainingMinutes}
              </span>
              <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground tabular-nums">
                min · {String(countdown.remainingSecondsPart).padStart(2, "0")}s
              </span>
            </>
          )}
        </div>
      </button>
    </div>
  );
}
