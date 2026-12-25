import { useMemo, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  ChefHat,
  Copy,
  Eye,
  FileText,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Power,
  TrendingUp,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { money, DEFAULT_VENDOR_COMMISSION_BPS } from "@/lib/money";
import type { ConnectedOrder, VendorPayoutRecord, VendorWalletEntry } from "@/lib/ops-types";
import type { MenuItem } from "@/lib/catalog";
import { computeVendorKitchenInsights, deriveKitchenPickupPin } from "@/lib/portal-modernization";

/**
 * Sticky quick-control bar at the top of Vendor Orders:
 * - One-tap Kitchen Pause / Resume
 * - High-Contrast Kitchen Display Mode (KDS) toggle
 * - One-tap "86 / Sold Out" dish availability strip
 */
export function VendorQuickControlBar({
  isKitchenOpen,
  togglingKitchen,
  onToggleKitchenOpen,
  kdsMode,
  onToggleKdsMode,
  highContrast,
  onToggleHighContrast,
  menuItems,
  togglingItemId,
  onToggleDishAvailability,
}: {
  isKitchenOpen: boolean;
  togglingKitchen: boolean;
  onToggleKitchenOpen: () => void;
  kdsMode: boolean;
  onToggleKdsMode: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  menuItems: MenuItem[];
  togglingItemId: string | null;
  onToggleDishAvailability: (item: MenuItem) => void;
}) {
  const [showSoldOutStrip, setShowSoldOutStrip] = useState(false);
  const soldOutCount = useMemo(
    () => menuItems.filter((item) => !item.available).length,
    [menuItems],
  );

  return (
    <div className="space-y-2.5 mb-4">
      <div className="cg-vendor-quickbar">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={togglingKitchen}
            onClick={onToggleKitchenOpen}
            className={`min-h-[42px] inline-flex items-center gap-2 rounded-xl border px-3.5 text-xs font-bold whitespace-nowrap transition-colors ${
              isKitchenOpen
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15"
                : "border-amber-500/40 bg-amber-500/15 text-amber-800 hover:bg-amber-500/20"
            }`}
          >
            {isKitchenOpen ? <PauseCircle size={15} /> : <PlayCircle size={15} />}
            {togglingKitchen
              ? "Updating…"
              : isKitchenOpen
                ? "Kitchen Live · Tap to Pause"
                : "Kitchen Paused · Tap to Resume"}
          </button>

          <button
            type="button"
            onClick={() => setShowSoldOutStrip((prev) => !prev)}
            className={`min-h-[42px] inline-flex items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              showSoldOutStrip
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:bg-muted/60"
            }`}
          >
            <Power size={14} />
            Quick 86 / Sold Out
            {soldOutCount > 0 && (
              <span className="cg-mono-num text-[11px] font-bold text-amber-700">
                ({soldOutCount} off)
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleKdsMode}
            className={`min-h-[42px] inline-flex items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              kdsMode
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted/60"
            }`}
          >
            <ChefHat size={15} />
            {kdsMode ? "Exit KDS Board" : "Kitchen Display (KDS)"}
          </button>

          <button
            type="button"
            onClick={onToggleHighContrast}
            className={`min-h-[42px] inline-flex items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              highContrast
                ? "border-slate-700 bg-slate-900 text-white"
                : "border-border bg-card text-foreground hover:bg-muted/60"
            }`}
          >
            <Eye size={14} />
            {highContrast ? "Standard View" : "High-Contrast"}
          </button>
        </div>
      </div>

      {showSoldOutStrip && (
        <div className="cg-surface-panel space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-foreground">
                One-Tap Dish Availability (86 Control)
              </p>
              <p className="text-[11px] text-muted-foreground">
                Tap any dish to mark Sold Out immediately or put it back on the live menu.
              </p>
            </div>
            <button
              type="button"
              className="outline-button !py-1 !px-2.5 !text-xs"
              onClick={() => setShowSoldOutStrip(false)}
            >
              Done
            </button>
          </div>
          {menuItems.length === 0 ? (
            <p className="text-xs text-muted-foreground">No dishes added to your menu yet.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {menuItems.map((item) => {
                const busy = togglingItemId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={busy}
                    onClick={() => onToggleDishAvailability(item)}
                    className={`min-h-[40px] inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      item.available
                        ? "border-emerald-500/35 bg-emerald-500/8 text-foreground hover:bg-emerald-500/15"
                        : "border-red-500/35 bg-red-500/10 text-red-700 line-through hover:bg-red-500/15"
                    }`}
                  >
                    <span>{item.name}</span>
                    <span className="cg-mono-num text-[11px] font-bold no-underline">
                      {busy ? "…" : item.available ? "LIVE" : "SOLD OUT"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Full-screen Kitchen Display Board (KDS) with large tap-to-check dish packs,
 * 4-digit Courier Pickup Handover PIN, and 48px+ primary kitchen status actions.
 */
export function VendorKdsBoard({
  orders,
  busyOrderId,
  onAdvanceStatus,
}: {
  orders: ConnectedOrder[];
  busyOrderId: string | null;
  onAdvanceStatus: (orderId: string, nextStatus: "preparing" | "ready") => void;
}) {
  const [checkedPacks, setCheckedPacks] = useState<Record<string, boolean>>({});

  const activeOrders = useMemo(
    () => orders.filter((o) => ["placed", "accepted", "preparing", "ready"].includes(o.status)),
    [orders],
  );

  if (activeOrders.length === 0) {
    return (
      <div className="cg-surface-panel text-center py-8 space-y-1.5 mb-5">
        <ChefHat size={24} className="mx-auto text-muted-foreground" />
        <p className="text-sm font-bold text-foreground">All caught up on KDS</p>
        <p className="text-xs text-muted-foreground">
          New incoming orders will appear here as large tap-to-check kitchen tickets.
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-3 mb-6" aria-label="Kitchen Display System Board">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold">
            <ChefHat size={18} className="text-primary" />
            Live Kitchen Display Board ({activeOrders.length})
          </h2>
          <p className="text-xs text-muted-foreground">
            Tap individual dish lines as you pack each bag, then confirm the 4-digit pickup PIN with
            your courier.
          </p>
        </div>
      </div>

      <div className="cg-kds-grid">
        {activeOrders.map((order) => {
          const pickupPin = deriveKitchenPickupPin(order.orderNumber);
          const isReady = order.status === "ready";
          const isPreparing = order.status === "preparing";
          const isBusy = busyOrderId === order.id;

          return (
            <article key={order.id} className={`cg-kds-card ${isReady ? "cg-kds-card--done" : ""}`}>
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2 border-b border-border pb-2.5">
                  <div className="min-w-0">
                    <p className="cg-mono-num text-sm font-extrabold text-foreground">
                      {order.orderNumber}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {order.customerName} · {order.dropPoint}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-primary">
                      {order.status.replace("_", " ")}
                    </span>
                    <div className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-bold">
                      <KeyRound size={11} />
                      <span className="cg-mono-num">PIN {pickupPin}</span>
                    </div>
                  </div>
                </div>

                <ul className="space-y-1.5">
                  {order.items.map((item, idx) => {
                    const checkKey = `${order.id}:${item.id}:${idx}`;
                    const checked = Boolean(checkedPacks[checkKey]);
                    return (
                      <li key={checkKey}>
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedPacks((prev) => ({ ...prev, [checkKey]: !prev[checkKey] }))
                          }
                          className={`w-full min-h-[42px] flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors ${
                            checked
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 line-through"
                              : "border-border bg-muted/40 text-foreground hover:bg-muted/80"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="cg-mono-num font-extrabold text-primary shrink-0">
                              {item.quantity}×
                            </span>
                            <span className="truncate">{item.name}</span>
                          </span>
                          <CheckCircle2
                            size={16}
                            className={
                              checked ? "text-emerald-600 shrink-0" : "opacity-25 shrink-0"
                            }
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {order.notes && (
                  <p className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-2.5 py-1.5 text-xs font-medium">
                    Note: {order.notes}
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-border">
                {!isReady ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onAdvanceStatus(order.id, isPreparing ? "ready" : "preparing")}
                    className="primary-button w-full min-h-[48px] text-sm font-bold"
                  >
                    {isBusy
                      ? "Updating…"
                      : isPreparing
                        ? "Mark Ready for Courier Pickup"
                        : "Start Cooking Batch"}
                  </button>
                ) : (
                  <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 py-1">
                    <span>Ready for rider pickup</span>
                    <span className="cg-mono-num">Give PIN {pickupPin}</span>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Kitchen Revenue Insights Card: top dishes by net 92% earnings, repeat-customer rate,
 * and average basket in integer pesewas.
 */
export function VendorKitchenInsightsCard({
  orders,
  commissionBps = DEFAULT_VENDOR_COMMISSION_BPS,
}: {
  orders: ConnectedOrder[];
  commissionBps?: number;
}) {
  const insights = useMemo(
    () => computeVendorKitchenInsights(orders, commissionBps),
    [orders, commissionBps],
  );

  const vendorSharePct = Math.max(0, 100 - Math.round(commissionBps / 100));

  return (
    <section className="cg-surface-panel space-y-4 mt-5" aria-label="Kitchen performance insights">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="eyebrow">KITCHEN INSIGHTS</span>
          <h3 className="flex items-center gap-2 text-base font-bold mt-0.5">
            <BarChart3 size={17} className="text-primary" />
            Dish performance &amp; repeat diners
          </h3>
        </div>
        <span className="text-xs text-muted-foreground">
          Net after {Math.round(commissionBps / 100)}% fee ({vendorSharePct}% yours)
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-muted/35 p-3">
          <span className="text-[11px] font-medium text-muted-foreground">Net food earnings</span>
          <strong className="mt-1 block cg-mono-num text-lg font-bold text-foreground">
            {money(insights.netFoodPesewas)}
          </strong>
        </div>
        <div className="rounded-xl border border-border bg-muted/35 p-3">
          <span className="text-[11px] font-medium text-muted-foreground">Avg order basket</span>
          <strong className="mt-1 block cg-mono-num text-lg font-bold text-foreground">
            {money(insights.avgBasketPesewas)}
          </strong>
        </div>
        <div className="rounded-xl border border-border bg-muted/35 p-3">
          <span className="text-[11px] font-medium text-muted-foreground">Repeat diners</span>
          <strong className="mt-1 block cg-mono-num text-lg font-bold text-foreground">
            {insights.repeatCustomerRatePct}%
          </strong>
        </div>
        <div className="rounded-xl border border-border bg-muted/35 p-3">
          <span className="text-[11px] font-medium text-muted-foreground">Delivered orders</span>
          <strong className="mt-1 block cg-mono-num text-lg font-bold text-foreground">
            {insights.deliveredOrders} / {insights.totalOrders}
          </strong>
        </div>
      </div>

      {insights.topDishes.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Top-earning dish</th>
                <th className="text-right">Packs sold</th>
                <th className="text-right">Gross</th>
                <th className="text-right">Your {vendorSharePct}% net</th>
              </tr>
            </thead>
            <tbody>
              {insights.topDishes.map((dish) => (
                <tr key={dish.dishName}>
                  <td className="font-semibold text-foreground">{dish.dishName}</td>
                  <td className="text-right cg-mono-num">{dish.unitsSold}</td>
                  <td className="text-right cg-mono-num text-muted-foreground">
                    {money(dish.grossPesewas)}
                  </td>
                  <td className="text-right cg-mono-num font-bold text-emerald-700">
                    {money(dish.netPesewas)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
          <TrendingUp size={14} /> Top dishes and repeat-customer trends appear automatically as
          orders come in.
        </p>
      )}
    </section>
  );
}

/**
 * Expandable Payout Statement / Receipt Drawer for Moolre withdrawals.
 * Answers: "Did my Moolre withdrawal actually hit my MoMo, and what orders were inside it?"
 */
export function VendorPayoutReceiptModal({
  payout,
  walletEntries,
  vendorName,
  onClose,
}: {
  payout: VendorPayoutRecord | null;
  walletEntries: VendorWalletEntry[];
  vendorName: string;
  onClose: () => void;
}) {
  if (!payout) return null;

  const linkedEntries = walletEntries.filter(
    (entry) =>
      entry.payoutId === payout.id ||
      entry.reference === payout.reference ||
      (entry.entryType === "order_credit" &&
        Date.parse(entry.createdAt) <= Date.parse(payout.requestedAt)),
  );
  const orderCredits = linkedEntries
    .filter((entry) => entry.entryType === "order_credit")
    .slice(0, 12);

  const receiptText = [
    `CHOPIFY PAYOUT RECEIPT`,
    `Kitchen: ${vendorName}`,
    `Reference: ${payout.reference}`,
    `Moolre ID: ${payout.providerReference || "Pending"}`,
    `Amount Paid: ${money(payout.amountPesewas)}`,
    `Destination: ${payout.destinationMomoNumber} (${(payout.destinationNetwork || "MoMo").toUpperCase()})`,
    `Status: ${payout.status.toUpperCase()}`,
    `Requested: ${new Date(payout.requestedAt).toLocaleString("en-GB", { timeZone: "UTC" })} GMT`,
  ].join("\n");

  const copyStatement = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
      toast.success("Payout receipt copied for WhatsApp or accounting.");
    } catch {
      toast.error("Could not copy receipt text.");
    }
  };

  return (
    <div
      className="cg-cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payout-receipt-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cg-cmdk-dialog max-w-lg p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="eyebrow">MOOLRE PAYOUT STATEMENT</span>
            <h2 id="payout-receipt-title" className="flex items-center gap-2 mt-0.5">
              <FileText size={17} className="text-primary" />
              <span className="cg-mono-num">{payout.reference}</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">{vendorName}</p>
          </div>
          <button
            type="button"
            className="outline-button min-h-[40px] px-2.5"
            aria-label="Close payout receipt"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs">
          <div>
            <span className="text-muted-foreground block">Net payout amount</span>
            <strong className="cg-mono-num text-base font-bold text-foreground">
              {money(payout.amountPesewas)}
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block">Transfer status</span>
            <strong className="uppercase text-sm font-bold text-foreground">{payout.status}</strong>
          </div>
          <div>
            <span className="text-muted-foreground block">MoMo destination</span>
            <strong className="cg-mono-num text-foreground">
              {payout.destinationMomoNumber}
              {payout.destinationNetwork ? ` · ${payout.destinationNetwork.toUpperCase()}` : ""}
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block">Transfer fee</span>
            <strong className="text-emerald-700">GH¢0.00 (absorbed by Chopify)</strong>
          </div>
        </div>

        {payout.failureReason && (
          <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-900">
            <strong>Gateway note:</strong> {payout.failureReason}
          </p>
        )}

        {orderCredits.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-foreground">Recent settled orders included</p>
            <div className="max-h-44 overflow-y-auto rounded-xl border border-border divide-y divide-border text-xs">
              {orderCredits.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between px-3 py-2">
                  <span className="cg-mono-num font-semibold">{entry.orderNumber}</span>
                  <span className="cg-mono-num text-muted-foreground">
                    Gross {money(entry.grossFoodPesewas)} · Net{" "}
                    <strong className="text-foreground">{money(entry.netAmountPesewas)}</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="outline-button min-h-[42px]" onClick={copyStatement}>
            <Copy size={14} /> Copy receipt
          </button>
          <button type="button" className="primary-button min-h-[42px]" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
