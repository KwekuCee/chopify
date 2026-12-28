import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Clock3,
  Copy,
  PauseCircle,
  PlayCircle,
  Printer,
  ReceiptText,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  buildVendorPrepTicketSummary,
  buildVendorReconciliationRows,
  computeVendorInsights,
} from "@/lib/courier-withdrawal";
import { toggleVendorSoldOutItemFn, updateVendorKitchenControlsFn } from "@/lib/ops.functions";
import type { ConnectedOrder, VendorKitchenControlState } from "@/lib/ops-types";
import type { Database } from "@/integrations/supabase/types";

type MenuItemRow = Database["public"]["Tables"]["menu_items"]["Row"];

function getMinutesUntilCutoffLabel(cutoffLabel: string): number | null {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec((cutoffLabel || "").trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const ampm = match[3]!.toUpperCase();
  if (ampm === "PM" && hour < 12) hour += 12;
  if (ampm === "AM" && hour === 12) hour = 0;
  const now = new Date();
  const nowMins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const cutoffMins = hour * 60 + minute;
  return cutoffMins - nowMins;
}

export function VendorKitchenControlBar({
  controls,
  orders,
  cutoffLabel,
  onMutated,
}: {
  controls: VendorKitchenControlState;
  orders: ConnectedOrder[];
  cutoffLabel: string;
  onMutated: () => Promise<void> | void;
}) {
  const [saving, setSaving] = useState(false);
  const [maxPlatesDraft, setMaxPlatesDraft] = useState<string>(
    controls.maxPlatesPerBatch ? String(controls.maxPlatesPerBatch) : "",
  );

  const activePlatesToday = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    return orders
      .filter((o) => o.status !== "cancelled" && (o.createdAt || "").startsWith(todayPrefix))
      .reduce(
        (sum, o) => sum + (o.items ?? []).reduce((s, it) => s + Math.max(1, it.quantity), 0),
        0,
      );
  }, [orders]);

  const waitingCount = useMemo(
    () =>
      orders.filter((o) =>
        ["placed", "awaiting_payment", "new", "pending_vendor"].includes(o.status),
      ).length,
    [orders],
  );
  const minsToCutoff = getMinutesUntilCutoffLabel(cutoffLabel);
  const showCutoffReminder =
    minsToCutoff !== null &&
    minsToCutoff > 0 &&
    minsToCutoff <= (controls.cutoffReminderMinutes || 15);
  const capPct =
    controls.maxPlatesPerBatch && controls.maxPlatesPerBatch > 0
      ? Math.round((activePlatesToday / controls.maxPlatesPerBatch) * 100)
      : 0;
  const showNearCapWarning = controls.maxPlatesPerBatch !== null && capPct >= 80;

  const updateControls = async (patch: {
    prepMinutes?: number;
    ordersPaused?: boolean;
    maxPlatesPerBatch?: number | null;
    cutoffReminderMinutes?: number;
  }) => {
    setSaving(true);
    try {
      await updateVendorKitchenControlsFn({ data: patch });
      await onMutated();
      toast.success("Kitchen controls updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update kitchen controls.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="checkout-section space-y-3">
      {(showCutoffReminder || showNearCapWarning || waitingCount >= 5) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
          <AlertTriangle size={14} className="shrink-0" />
          <span>
            {showCutoffReminder
              ? `Cutoff reminder: ${minsToCutoff} min left before ${cutoffLabel}. `
              : ""}
            {showNearCapWarning
              ? `Low batch capacity: ${activePlatesToday}/${controls.maxPlatesPerBatch} plates ordered (${capPct}%). `
              : ""}
            {waitingCount >= 5
              ? `${waitingCount} orders waiting — consider raising prep time.`
              : ""}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Clock3 size={15} className="text-primary" />
          <h2 className="text-sm font-bold text-foreground">Prep time &amp; batch capacity</h2>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void updateControls({ ordersPaused: !controls.ordersPaused })}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
            controls.ordersPaused
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          {controls.ordersPaused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
          {controls.ordersPaused ? "Resume orders" : "Pause incoming orders"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-muted-foreground mr-1">
            Prep estimate:
          </span>
          {[15, 25, 40].map((mins) => (
            <button
              key={mins}
              type="button"
              disabled={saving}
              onClick={() => void updateControls({ prepMinutes: mins })}
              className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-bold tabular-nums transition ${
                controls.prepMinutes === mins
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-muted/40"
              }`}
            >
              {mins} min
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <label
            htmlFor="vendor-max-plates"
            className="text-[11px] font-semibold text-muted-foreground"
          >
            Max plates/batch:
          </label>
          <input
            id="vendor-max-plates"
            type="number"
            min={1}
            max={500}
            placeholder="No cap"
            className="h-8 w-20 rounded-lg border border-border bg-background px-2 text-xs tabular-nums"
            value={maxPlatesDraft}
            onChange={(e) => setMaxPlatesDraft(e.target.value)}
          />
          <button
            type="button"
            disabled={saving}
            className="outline-button min-h-[32px] px-2.5 text-xs"
            onClick={() => {
              const trimmed = maxPlatesDraft.trim();
              void updateControls({
                maxPlatesPerBatch: trimmed ? Math.max(1, Math.round(Number(trimmed))) : null,
              });
            }}
          >
            Save
          </button>
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground tabular-nums">
        Today&apos;s batch: <strong>{activePlatesToday}</strong>
        {controls.maxPlatesPerBatch ? ` / ${controls.maxPlatesPerBatch}` : ""} plates · Cutoff alert{" "}
        {controls.cutoffReminderMinutes} min before {cutoffLabel}
      </p>
    </section>
  );
}

export function VendorSoldOutQuickList({
  items,
  soldOutItemIds,
  onMutated,
}: {
  items: MenuItemRow[];
  soldOutItemIds: string[];
  onMutated: () => Promise<void> | void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const soldOutSet = useMemo(() => new Set(soldOutItemIds), [soldOutItemIds]);

  if (items.length === 0) return null;

  const toggle = async (itemId: string, currentlySoldOut: boolean) => {
    setBusyId(itemId);
    try {
      await toggleVendorSoldOutItemFn({ data: { itemId, soldOut: !currentlySoldOut } });
      await onMutated();
      toast.success(!currentlySoldOut ? "Marked sold out today." : "Marked available again.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not toggle availability.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="checkout-section space-y-2.5">
      <div className="section-heading">
        <h2>
          <UtensilsCrossed size={15} className="inline mr-1.5 text-primary" />
          One-tap &ldquo;Sold out today&rdquo;
        </h2>
        <span className="subtle-tag">{soldOutItemIds.length} SOLD OUT</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const isSoldOut = soldOutSet.has(item.id);
          return (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <strong
                  className={`block truncate ${isSoldOut ? "line-through text-muted-foreground" : "text-foreground"}`}
                >
                  {item.name}
                </strong>
                <span className="text-[10.5px] text-muted-foreground tabular-nums">
                  {money(item.price_pesewas)}
                </span>
              </div>
              <button
                type="button"
                disabled={busyId === item.id}
                onClick={() => void toggle(item.id, isSoldOut)}
                className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  isSoldOut
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-destructive/30 bg-destructive/10 text-destructive"
                }`}
              >
                {isSoldOut ? "Restore" : "Sold out"}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function VendorKitchenPrepTicketCard({
  vendorName,
  orders,
}: {
  vendorName: string;
  orders: ConnectedOrder[];
}) {
  const ticket = useMemo(
    () => buildVendorPrepTicketSummary(orders, vendorName),
    [orders, vendorName],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ticket.formattedText);
      toast.success("Kitchen prep ticket copied.");
    } catch {
      toast.info("Select and copy the ticket summary manually.");
    }
  };

  const handlePrint = () => {
    try {
      window.print();
    } catch {
      void handleCopy();
    }
  };

  return (
    <section className="checkout-section space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-foreground">Kitchen prep ticket</h2>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {ticket.activeOrderCount} active order(s) · {ticket.totalPlates} total plate(s)
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="outline-button min-h-[32px] px-2.5 text-xs"
            onClick={() => void handleCopy()}
          >
            <Copy size={13} /> Copy
          </button>
          <button
            type="button"
            className="outline-button min-h-[32px] px-2.5 text-xs"
            onClick={handlePrint}
          >
            <Printer size={13} /> Print
          </button>
        </div>
      </div>

      {ticket.dishes.length === 0 ? (
        <p className="text-xs text-muted-foreground">No active dishes to prep right now.</p>
      ) : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {ticket.dishes.map((dish) => (
            <div
              key={dish.name}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
            >
              <strong className="truncate text-foreground">
                <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-primary/15 px-1 text-[11px] font-extrabold text-primary tabular-nums">
                  {dish.totalQuantity}×
                </span>
                {dish.name}
              </strong>
              <span className="shrink-0 text-[10px] text-muted-foreground">
                {dish.orderNumbers.length} order{dish.orderNumbers.length === 1 ? "" : "s"}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function VendorInsightsCard({
  orders,
  dishRatings,
}: {
  orders: ConnectedOrder[];
  dishRatings: Array<{ menuItemId: string; rating: number }>;
}) {
  const insights = useMemo(
    () =>
      computeVendorInsights({
        orders: orders.map((o) => ({
          ...o,
          items: (o.items ?? []).map((it) => ({
            menuItemId: it.id,
            name: it.name,
            quantity: it.quantity,
            pricePesewas: it.price_pesewas,
          })),
        })),
        dishRatings,
      }),
    [orders, dishRatings],
  );

  return (
    <section className="checkout-section space-y-3">
      <div className="section-heading">
        <h2>
          <BarChart3 size={15} className="inline mr-1.5 text-primary" />
          Top dishes &amp; repeat-customer insights
        </h2>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-border bg-background p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Repeat customers
          </span>
          <b className="mt-1 block text-base font-extrabold tabular-nums text-foreground">
            {insights.repeatCustomerCount}
          </b>
          <span className="text-[10px] text-muted-foreground">
            of {insights.totalCustomersCount} total
          </span>
        </div>
        <div className="rounded-xl border border-border bg-background p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Cancellation rate
          </span>
          <b className="mt-1 block text-base font-extrabold tabular-nums text-foreground">
            {insights.cancellationRatePct}%
          </b>
          <span className="text-[10px] text-muted-foreground">
            {insights.totalCompletedOrders} delivered
          </span>
        </div>
        <div className="rounded-xl border border-border bg-background p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Busiest day
          </span>
          <b className="mt-1 block text-base font-extrabold text-foreground">
            {insights.busiestDays[0]?.day ?? "—"}
          </b>
          <span className="text-[10px] text-muted-foreground tabular-nums">
            {insights.busiestDays[0]?.ordersCount ?? 0} orders
          </span>
        </div>
      </div>

      {insights.topDishes.length > 0 ? (
        <div className="space-y-1.5">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            Best-selling meals
          </span>
          {insights.topDishes.map((dish) => (
            <div
              key={`${dish.menuItemId}-${dish.name}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs"
            >
              <span className="truncate font-semibold text-foreground">{dish.name}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                {dish.quantitySold} sold · {money(dish.revenuePesewas)}
                {dish.avgRating !== null ? ` · ★ ${dish.avgRating}` : ""}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Insights appear as orders come in.</p>
      )}
    </section>
  );
}

export function VendorReconciliationCard({
  orders,
  commissionBps,
}: {
  orders: ConnectedOrder[];
  commissionBps: number;
}) {
  const { rows, totals } = useMemo(
    () => buildVendorReconciliationRows({ orders, defaultCommissionBps: commissionBps }),
    [orders, commissionBps],
  );

  return (
    <section className="checkout-section space-y-3">
      <div className="section-heading">
        <h2>
          <ReceiptText size={15} className="inline mr-1.5 text-primary" />
          Automated Moolre payout reconciliation
        </h2>
        <span className="subtle-tag tabular-nums">{rows.length} ORDERS</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-background p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Moolre food sales
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            {money(totals.grossFoodPesewas)}
          </b>
        </div>
        <div className="rounded-xl border border-border bg-background p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Commission
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            −{money(totals.commissionPesewas)}
          </b>
        </div>
        <div className="rounded-xl border border-border bg-background p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Refunds
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            {money(totals.refundPesewas)}
          </b>
        </div>
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-primary">
            Net food payout
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            {money(totals.netVendorPesewas)}
          </b>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-[11px]">
            <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
              <tr>
                <th className="px-2.5 py-2">Order</th>
                <th className="px-2.5 py-2">Food</th>
                <th className="px-2.5 py-2">Fee</th>
                <th className="px-2.5 py-2">Net</th>
                <th className="px-2.5 py-2">Status</th>
                <th className="px-2.5 py-2">Payout ref</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {rows.slice(0, 12).map((row) => (
                <tr key={row.orderId}>
                  <td className="px-2.5 py-2 font-semibold">{row.orderNumber}</td>
                  <td className="px-2.5 py-2 tabular-nums">{money(row.grossFoodPesewas)}</td>
                  <td className="px-2.5 py-2 tabular-nums text-muted-foreground">
                    −{money(row.commissionPesewas)}
                  </td>
                  <td className="px-2.5 py-2 font-bold tabular-nums">
                    {money(row.netVendorPesewas)}
                  </td>
                  <td className="px-2.5 py-2 capitalize">
                    {row.payoutStatus.replaceAll("_", " ")}
                  </td>
                  <td className="px-2.5 py-2 font-mono text-[10px] text-muted-foreground">
                    {row.payoutReference}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
