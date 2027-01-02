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
  const [customPrepDraft, setCustomPrepDraft] = useState<string>(
    String(controls.prepMinutes || 25),
  );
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
              ? "border-[#16a34a]/40 bg-[#ecfdf5] text-[#14532d]"
              : "border-[#eab308]/50 bg-[#fef9c3] text-[#1a2e05] hover:bg-[#fde047]"
          }`}
        >
          {controls.ordersPaused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
          {controls.ordersPaused ? "Resume orders" : "Pause incoming orders"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-muted-foreground mr-1">Prep time:</span>
          {[15, 20, 25, 30, 40].map((mins) => (
            <button
              key={mins}
              type="button"
              disabled={saving}
              onClick={() => {
                setCustomPrepDraft(String(mins));
                void updateControls({ prepMinutes: mins });
              }}
              className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-bold tabular-nums transition ${
                controls.prepMinutes === mins
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-muted/40"
              }`}
            >
              {mins}m
            </button>
          ))}
          <div className="inline-flex items-center gap-1 ml-0.5">
            <input
              type="number"
              min={5}
              max={120}
              aria-label="Custom prep minutes"
              className="h-8 w-16 rounded-lg border border-border bg-background px-2 text-xs font-semibold tabular-nums"
              value={customPrepDraft}
              onChange={(e) => setCustomPrepDraft(e.target.value)}
            />
            <button
              type="button"
              disabled={saving}
              className="outline-button min-h-[32px] px-2.5 text-xs"
              onClick={() => {
                const parsed = Math.max(
                  5,
                  Math.min(120, Math.round(Number(customPrepDraft) || 25)),
                );
                setCustomPrepDraft(String(parsed));
                void updateControls({ prepMinutes: parsed });
              }}
            >
              Set min
            </button>
          </div>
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
                    ? "border-[#16a34a]/40 bg-[#ecfdf5] text-[#14532d]"
                    : "border-[#d6e0d9] bg-[#f4f8f5] text-[#14532d] hover:bg-[#e8f0eb]"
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

export type ThermalReceiptOrderLike = {
  id: string;
  orderNumber: string;
  customerLabel: string;
  dropPoint?: string | undefined;
  items: Array<{ id?: string; name: string; quantity: number; price_pesewas?: number }>;
  foodTotalPesewas: number;
  notes?: string | undefined;
  paymentMode?: string | undefined;
  momoConfirmed?: boolean | undefined;
  vendorCashSettled?: boolean | undefined;
  handoverCode?: string | undefined;
  createdAt?: string | undefined;
};

/**
 * Authentic thermal paper kitchen receipt with perforated zig-zag edges,
 * monospace alignment, itemized quantities, payment stamp, and pickup barcode strip.
 */
export function ThermalKitchenReceipt({
  kitchenName,
  slotLabel,
  orders,
  compact = false,
}: {
  kitchenName: string;
  slotLabel?: string;
  orders: ThermalReceiptOrderLike[];
  compact?: boolean;
}) {
  const totalPesewas = orders.reduce((sum, o) => sum + Math.round(o.foodTotalPesewas || 0), 0);
  const totalPlates = orders.reduce(
    (sum, o) => sum + o.items.reduce((s, i) => s + Math.max(1, i.quantity), 0),
    0,
  );
  const printedAt = new Date().toLocaleString("en-GH", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  return (
    <div
      className={`cg-thermal-receipt mx-auto w-full font-mono text-[#171717] ${
        compact ? "max-w-[360px]" : "max-w-[400px]"
      }`}
    >
      <div className="cg-thermal-receipt-edge-top" aria-hidden="true" />
      <div className="bg-[#fffdf8] px-5 py-4 shadow-[0_10px_28px_rgba(15,23,42,0.12)] border-x border-[#e5dfd2]">
        {/* Header */}
        <div className="text-center pb-3 border-b border-dashed border-[#a8a29e]">
          <p className="text-[10px] font-bold tracking-[0.22em] uppercase text-[#57534e]">
            CHOPIFY KITCHEN RECEIPT
          </p>
          <h3 className="mt-1 text-base font-black uppercase tracking-tight text-[#171717]">
            {kitchenName}
          </h3>
          {slotLabel && <p className="mt-0.5 text-[10px] text-[#57534e]">{slotLabel}</p>}
          <p className="mt-0.5 text-[10px] text-[#78716c] tabular-nums">{printedAt}</p>
        </div>

        {/* Orders */}
        <div className="divide-y divide-dashed divide-[#a8a29e]">
          {orders.map((order) => {
            const paymentStamp =
              order.paymentMode === "momo"
                ? order.momoConfirmed
                  ? "PAID · MOMO"
                  : "PENDING MOMO"
                : order.vendorCashSettled
                  ? "CASH SETTLED"
                  : "CASH ON DELIVERY";

            return (
              <div key={order.id} className="py-3 space-y-2">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-black tracking-tight">#{order.orderNumber}</span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border border-[#171717]/40 rounded-sm">
                    {paymentStamp}
                  </span>
                </div>
                <div className="text-[11px] text-[#44403c] space-y-0.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#78716c]">CUSTOMER</span>
                    <span className="font-bold text-right truncate">{order.customerLabel}</span>
                  </div>
                  {order.dropPoint && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#78716c]">DROP</span>
                      <span className="font-semibold text-right truncate max-w-[200px]">
                        {order.dropPoint}
                      </span>
                    </div>
                  )}
                </div>

                {/* Line items */}
                <div className="border-t border-dotted border-[#c7c0b4] pt-2 space-y-1">
                  <div className="flex justify-between text-[10px] font-bold uppercase text-[#78716c]">
                    <span>QTY ITEM</span>
                    <span>AMT</span>
                  </div>
                  {order.items.map((item, idx) => (
                    <div
                      key={`${order.id}-${item.id ?? item.name}-${idx}`}
                      className="flex items-baseline justify-between gap-2 text-xs"
                    >
                      <span className="min-w-0 truncate">
                        <strong className="mr-1.5 tabular-nums">{item.quantity}x</strong>
                        {item.name}
                      </span>
                      <span className="shrink-0 tabular-nums font-semibold">
                        {typeof item.price_pesewas === "number"
                          ? money(item.price_pesewas * item.quantity)
                          : "—"}
                      </span>
                    </div>
                  ))}
                </div>

                {order.notes && (
                  <div className="border border-dashed border-[#a8a29e] bg-[#f7f3e8] px-2 py-1.5 text-[11px]">
                    <span className="font-bold uppercase text-[10px]">NOTE: </span>
                    {order.notes}
                  </div>
                )}

                <div className="flex items-baseline justify-between pt-1 text-xs font-black">
                  <span>ORDER SUBTOTAL</span>
                  <span className="tabular-nums">{money(order.foodTotalPesewas)}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Grand total + barcode strip */}
        <div className="border-t-2 border-dashed border-[#171717]/70 pt-3 mt-1 space-y-2">
          <div className="flex items-baseline justify-between text-xs font-bold">
            <span>TOTAL PACKS</span>
            <span className="tabular-nums">{totalPlates}</span>
          </div>
          <div className="flex items-baseline justify-between text-sm font-black">
            <span>TOTAL FOOD VALUE</span>
            <span className="tabular-nums">{money(totalPesewas)}</span>
          </div>

          <div className="pt-2 text-center space-y-1.5">
            <div
              className="mx-auto flex h-7 w-44 items-stretch justify-center gap-[2px] opacity-80"
              aria-hidden="true"
            >
              {[2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2, 3, 1, 2, 1, 3, 1, 2, 1, 2, 3, 1, 2, 1, 2].map(
                (w, idx) => (
                  <span
                    key={idx}
                    style={{ width: `${w}px` }}
                    className="bg-[#171717] inline-block h-full"
                  />
                ),
              )}
            </div>
            <p className="text-[10px] tracking-[0.18em] uppercase text-[#57534e]">
              {orders.length === 1 && orders[0]?.handoverCode
                ? `PIN ${orders[0].handoverCode} · THANK YOU`
                : `${orders.length} ORDER${orders.length === 1 ? "" : "S"} · CHOPIFY ACCRA`}
            </p>
          </div>
        </div>
      </div>
      <div className="cg-thermal-receipt-edge-bottom" aria-hidden="true" />
    </div>
  );
}

export function VendorKitchenPrepTicketCard({
  vendorName,
  orders,
}: {
  vendorName: string;
  orders: ConnectedOrder[];
}) {
  const [expanded, setExpanded] = useState(false);
  const ticket = useMemo(
    () => buildVendorPrepTicketSummary(orders, vendorName),
    [orders, vendorName],
  );
  const activeOrders = useMemo(
    () => orders.filter((o) => ["placed", "accepted", "preparing", "ready"].includes(o.status)),
    [orders],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ticket.formattedText);
      toast.success("Kitchen receipt copied.");
    } catch {
      toast.info("Select and copy the receipt summary manually.");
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
    <section className="checkout-section space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ReceiptText size={16} className="text-primary shrink-0" />
          <div>
            <h2 className="text-sm font-bold text-foreground">Kitchen receipt</h2>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {ticket.activeOrderCount} active order{ticket.activeOrderCount === 1 ? "" : "s"} ·{" "}
              {ticket.totalPlates} plate{ticket.totalPlates === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {activeOrders.length > 0 && (
            <button
              type="button"
              className="outline-button min-h-[32px] px-2.5 text-xs"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? "Hide receipt" : "Preview receipt"}
            </button>
          )}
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
      ) : expanded ? (
        <ThermalKitchenReceipt
          kitchenName={vendorName}
          orders={activeOrders.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            customerLabel: o.customerName,
            dropPoint: o.officeAddress || o.dropPoint,
            items: o.items,
            foodTotalPesewas: o.foodTotalPesewas,
            notes: o.notes,
            paymentMode: o.paymentMode,
            momoConfirmed: o.momoConfirmed,
            vendorCashSettled: o.vendorCashSettled,
            handoverCode: o.handoverCode,
            createdAt: o.createdAt,
          }))}
          compact
        />
      ) : (
        <div className="mx-auto max-w-[420px] rounded-xl border border-dashed border-[#c7c0b4] bg-[#fffdf8] p-3 font-mono text-xs text-[#171717]">
          <div className="flex items-center justify-between border-b border-dashed border-[#c7c0b4] pb-1.5 mb-2 text-[10px] font-bold uppercase text-[#57534e]">
            <span>{vendorName}</span>
            <span className="tabular-nums">{ticket.totalPlates} PACKS</span>
          </div>
          <div className="space-y-1">
            {ticket.dishes.map((dish) => (
              <div key={dish.name} className="flex items-baseline justify-between gap-2">
                <span className="truncate">
                  <strong className="mr-1.5 tabular-nums">{dish.totalQuantity}x</strong>
                  {dish.name}
                </span>
                <span className="shrink-0 text-[10px] text-[#78716c] tabular-nums">
                  {dish.orderNumbers.length} ord
                </span>
              </div>
            ))}
          </div>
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
          Automated payout reconciliation
        </h2>
        <span className="subtle-tag tabular-nums">{rows.length} ORDERS</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-[#e2ebe5] bg-[#f4f8f5] p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-[#64748b]">
            Online food sales
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-[#0f172a]">
            {money(totals.grossFoodPesewas)}
          </b>
        </div>
        <div className="rounded-xl border border-[#e2ebe5] bg-[#f4f8f5] p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-[#64748b]">
            Commission
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-[#713f12]">
            −{money(totals.commissionPesewas)}
          </b>
        </div>
        <div className="rounded-xl border border-[#e2ebe5] bg-[#f4f8f5] p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-[#64748b]">Refunds</span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-[#0f172a]">
            {money(totals.refundPesewas)}
          </b>
        </div>
        <div className="rounded-xl border border-[#16a34a]/35 bg-[#ecfdf5] p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-[#166534]">
            Net food payout
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-[#14532d]">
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
