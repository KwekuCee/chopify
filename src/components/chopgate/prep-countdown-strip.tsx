import { useEffect, useRef, useState } from "react";
import { BellRing, ChefHat, Clock3 } from "lucide-react";
import { computePrepCountdown } from "@/lib/live-tracking";

/**
 * Live kitchen preparation countdown strip shared across Vendor, Customer, Courier, and Admin views.
 * Ticks every second using the vendor's configured prepMinutes and optionally triggers an automatic
 * ready/dispatch callback once the countdown reaches 00:00.
 */
export function OrderPrepCountdownStrip({
  orderId,
  orderNumber,
  status,
  createdAt,
  updatedAt,
  prepMinutes,
  perspective = "customer",
  onCountdownComplete,
}: {
  orderId: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  updatedAt?: string | null | undefined;
  prepMinutes?: number | null | undefined;
  perspective?: "vendor" | "customer" | "courier" | "admin";
  onCountdownComplete?: (orderId: string, orderNumber: string) => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const firedRef = useRef(false);

  const state = computePrepCountdown({
    status,
    createdAt,
    updatedAt,
    prepMinutes,
    nowMs,
  });

  useEffect(() => {
    firedRef.current = false;
  }, [orderId, status]);

  useEffect(() => {
    if (!state.active || state.isReadyDue) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [state.active, state.isReadyDue]);

  useEffect(() => {
    if (!state.active || !state.isReadyDue || firedRef.current) return;
    firedRef.current = true;
    onCountdownComplete?.(orderId, orderNumber);
  }, [state.active, state.isReadyDue, orderId, orderNumber, onCountdownComplete]);

  if (!state.active) return null;

  const headline = state.isReadyDue
    ? perspective === "vendor"
      ? "Prep countdown complete — dispatch riders alerted"
      : perspective === "customer"
        ? "Kitchen prep complete — courier heading for pickup"
        : "Prep time complete — ready for dispatch pickup"
    : perspective === "vendor"
      ? `Prep countdown (${state.totalMinutes} min target)`
      : perspective === "customer"
        ? "Kitchen preparing your meal"
        : `Kitchen prep (${state.totalMinutes} min)`;

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 space-y-1.5 text-xs ${
        state.isReadyDue
          ? "border-emerald-500/40 bg-emerald-50/85 text-emerald-950"
          : "border-amber-500/35 bg-amber-50/80 text-amber-950"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold min-w-0">
          {state.isReadyDue ? (
            <BellRing size={14} className="shrink-0 text-emerald-700 animate-pulse" />
          ) : (
            <ChefHat size={14} className="shrink-0 text-amber-700" />
          )}
          <span className="truncate">{headline}</span>
        </span>
        <span
          className={`inline-flex shrink-0 items-center gap-1 font-extrabold tabular-nums text-sm ${
            state.isReadyDue ? "text-emerald-700" : "text-[#9e2a2b]"
          }`}
        >
          <Clock3 size={13} />
          {state.isReadyDue ? "READY" : state.remainingLabel}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10">
        <div
          className={`h-full rounded-full transition-[width] duration-700 ${
            state.isReadyDue ? "bg-emerald-600" : "bg-[#9e2a2b]"
          }`}
          style={{ width: `${Math.max(4, state.progressPercent)}%` }}
        />
      </div>
    </div>
  );
}
