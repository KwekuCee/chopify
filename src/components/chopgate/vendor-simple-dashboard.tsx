import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CheckCircle2,
  Image as ImageIcon,
  LayoutDashboard,
  PackageCheck,
  Smartphone,
  Volume2,
  VolumeX,
} from "lucide-react";
import { money } from "@/lib/money";
import type { ConnectedOrder } from "@/lib/ops-types";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { useVendorLiveAlert } from "@/components/chopgate/vendor-live-alert-monitor";
import { VendorCustomQuoteComposer } from "@/components/chopgate/vendor-custom-quote-composer";

export function VendorTechSurveyModal({
  open,
  submitting,
  onSubmit,
}: {
  open: boolean;
  submitting: boolean;
  onSubmit: (score: number) => void;
}) {
  const [score, setScore] = useState<number>(5);

  return (
    <Dialog open={open}>
      <DialogContent className="max-w-md space-y-4">
        <DialogTitle className="text-xl font-extrabold">
          Welcome! How comfortable are you with apps &amp; websites?
        </DialogTitle>
        <DialogDescription>
          Pick a number from 1 to 10. We&apos;ll set up the easiest dashboard view for your kitchen.
          You can switch views anytime later.
        </DialogDescription>

        <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Tech comfort score">
          {Array.from({ length: 10 }, (_, idx) => {
            const value = idx + 1;
            const selected = score === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setScore(value)}
                className={`min-h-[48px] rounded-xl border text-base font-bold tabular-nums transition ${
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                {value}
              </button>
            );
          })}
        </div>

        <div className="flex justify-between text-xs text-muted-foreground">
          <span>1 = I prefer very simple</span>
          <span>10 = Very comfortable</span>
        </div>

        <div className="rounded-xl bg-muted p-3 text-sm text-foreground">
          {score <= 5 ? (
            <>
              <strong>Simple View selected:</strong> Big buttons for <em>Orders</em>,{" "}
              <em>Mark for Delivery</em>, and <em>Money Received</em>.
            </>
          ) : (
            <>
              <strong>Full View selected:</strong> Complete menu editor, schedules, payouts, and
              order tools.
            </>
          )}
        </div>

        <button
          type="button"
          className="primary-button min-h-[48px] w-full text-base"
          disabled={submitting}
          onClick={() => onSubmit(score)}
        >
          {submitting ? "Setting up your kitchen…" : "Start my kitchen dashboard"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

type SimpleTab = "orders" | "ready" | "money";

export function VendorSimpleDashboard({
  vendorName,
  orders,
  moneyReceivedPesewas,
  availableBalancePesewas,
  busyOrderId,
  switchingMode = false,
  onAcceptOrder,
  onMarkReady,
  onSwitchToFull,
}: {
  vendorName: string;
  orders: ConnectedOrder[];
  moneyReceivedPesewas: number;
  availableBalancePesewas: number;
  busyOrderId: string | null;
  switchingMode?: boolean;
  onAcceptOrder: (order: ConnectedOrder) => void;
  onMarkReady: (order: ConnectedOrder) => void;
  onSwitchToFull: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<SimpleTab>("orders");
  const [previewReceipt, setPreviewReceipt] = useState<ConnectedOrder | null>(null);
  const {
    soundEnabled,
    keepAwake,
    wakeLockSupported,
    wakeLockActive,
    toggleSound,
    toggleKeepAwake,
    testChime,
  } = useVendorLiveAlert();

  const incomingOrders = orders.filter(
    (o) => o.status === "placed" || o.status === "awaiting_payment",
  );
  const nextAcceptableOrder = incomingOrders.find(
    (o) =>
      !(o.paymentProvider === "korapay" && !o.momoConfirmed) &&
      !(o.isCustomOrder && o.customQuoteStatus !== "approved"),
  );
  const acceptedOrders = orders.filter((o) => o.status === "accepted" || o.status === "preparing");
  const readyOrDoneOrders = orders.filter((o) =>
    ["ready", "picked_up", "at_gate", "delivered"].includes(o.status),
  );

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-12">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5">
        <div className="min-w-0">
          <span className="eyebrow">SIMPLE KITCHEN VIEW</span>
          <h1 className="mt-1 text-2xl font-extrabold text-foreground">{vendorName}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right">
            <div className="text-xs font-medium text-muted-foreground">Money received</div>
            <div className="text-2xl font-extrabold tabular-nums text-foreground">
              {money(moneyReceivedPesewas)}
            </div>
          </div>
          <button
            type="button"
            disabled={switchingMode}
            onClick={onSwitchToFull}
            className="outline-button min-h-[44px] text-xs font-bold whitespace-nowrap"
          >
            <LayoutDashboard size={15} />
            {switchingMode ? "Switching…" : "Full dashboard"}
          </button>
        </div>
      </header>

      {/* Big 3-action top summary */}
      <div className="space-y-2.5 rounded-2xl border border-border bg-card p-3.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void toggleSound()}
            className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition ${
              soundEnabled
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-muted text-foreground"
            }`}
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
            {soundEnabled ? "Alarm: ON" : "Alarm: Muted"}
          </button>
          <button
            type="button"
            onClick={() => void testChime()}
            className="outline-button min-h-[48px] justify-center text-sm font-bold"
          >
            <BellRing size={17} /> Test chime
          </button>
        </div>
        {wakeLockSupported && (
          <button
            type="button"
            onClick={toggleKeepAwake}
            className="outline-button min-h-[44px] w-full justify-center text-xs font-bold"
          >
            <Smartphone size={15} />
            {keepAwake
              ? wakeLockActive
                ? "Screen staying awake for orders"
                : "Keep screen awake: ON"
              : "Keep screen awake: OFF"}
          </button>
        )}
        <WebPushCard isAuthenticated roleLabel="persistent loud order alerts" compact />
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setTab("orders")}
          className={`flex min-h-[84px] flex-col items-center justify-center rounded-2xl border p-3 text-center transition ${
            tab === "orders"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground"
          }`}
        >
          <span className="text-2xl font-extrabold tabular-nums">{incomingOrders.length}</span>
          <span className="text-xs font-bold">New Orders</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("ready")}
          className={`flex min-h-[84px] flex-col items-center justify-center rounded-2xl border p-3 text-center transition ${
            tab === "ready"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground"
          }`}
        >
          <span className="text-2xl font-extrabold tabular-nums">{acceptedOrders.length}</span>
          <span className="text-xs font-bold">Accepted Orders</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("money")}
          className={`flex min-h-[84px] flex-col items-center justify-center rounded-2xl border p-3 text-center transition ${
            tab === "money"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground"
          }`}
        >
          <span className="text-lg font-extrabold tabular-nums">
            {money(availableBalancePesewas)}
          </span>
          <span className="text-xs font-bold">My Money</span>
        </button>
      </div>

      {tab === "orders" && (
        <section className="space-y-3" aria-label="New incoming orders">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold">New Orders ({incomingOrders.length})</h2>
            {incomingOrders.length > 1 && nextAcceptableOrder && (
              <button
                type="button"
                className="outline-button min-h-[44px] text-sm font-bold"
                disabled={busyOrderId !== null}
                onClick={() => {
                  onAcceptOrder(nextAcceptableOrder);
                }}
              >
                Accept next
              </button>
            )}
          </div>
          {incomingOrders.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
              No new orders right now. They will pop up here automatically.
            </div>
          ) : (
            incomingOrders.map((order) => {
              const awaitingKorapay = order.paymentProvider === "korapay" && !order.momoConfirmed;
              const awaitingCustomQuote = Boolean(
                order.isCustomOrder && order.customQuoteStatus !== "approved",
              );
              return (
                <article
                  key={order.id}
                  className="space-y-3 rounded-2xl border border-border bg-card p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-base font-extrabold tabular-nums">
                        {order.orderNumber}
                        {order.isCustomOrder ? " · Custom Order" : ""}
                      </div>
                      <div className="text-sm text-muted-foreground">{order.customerName}</div>
                    </div>
                    <strong className="text-lg font-extrabold tabular-nums">
                      {money(order.foodTotalPesewas)}
                    </strong>
                  </div>
                  <ul className="space-y-1 text-base font-medium text-foreground">
                    {order.items.map((item) => (
                      <li key={item.id}>
                        {item.quantity}× {item.name}
                      </li>
                    ))}
                  </ul>
                  {order.notes && (
                    <p className="rounded-xl bg-muted p-2.5 text-sm text-foreground">
                      Note: {order.notes}
                    </p>
                  )}
                  {order.isCustomOrder && (
                    <VendorCustomQuoteComposer
                      compact
                      orderId={order.id}
                      orderNumber={order.orderNumber}
                      items={order.items}
                      currentFoodTotalPesewas={order.foodTotalPesewas}
                      existingBreakdown={order.customQuoteBreakdown}
                      existingNote={order.customQuoteNote}
                      customQuoteStatus={order.customQuoteStatus}
                      customQuotePesewas={order.customQuotePesewas}
                      onSuccess={async () => {
                        await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                      }}
                    />
                  )}
                  {order.paymentScreenshotUrl && (
                    <button
                      type="button"
                      className="outline-button min-h-[44px] w-full justify-center"
                      onClick={() => setPreviewReceipt(order)}
                    >
                      <ImageIcon size={17} /> View payment screenshot
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={awaitingKorapay || awaitingCustomQuote || busyOrderId === order.id}
                    onClick={() => onAcceptOrder(order)}
                    className="primary-button min-h-[54px] w-full text-base font-extrabold"
                  >
                    <CheckCircle2 size={20} />
                    {awaitingCustomQuote
                      ? order.customQuoteStatus === "quoted"
                        ? "Waiting for customer payment…"
                        : "Set item prices above first"
                      : awaitingKorapay
                        ? "Waiting for KoraPay payment…"
                        : busyOrderId === order.id
                          ? "Accepting…"
                          : order.paymentMode === "momo" && !order.momoConfirmed
                            ? "Confirm payment & Accept order"
                            : "Accept order"}
                  </button>
                </article>
              );
            })
          )}
        </section>
      )}

      {tab === "ready" && (
        <section className="space-y-3" aria-label="Accepted orders ready for delivery">
          <h2 className="text-lg font-extrabold">
            Accepted Orders — Mark Ready ({acceptedOrders.length})
          </h2>
          {acceptedOrders.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
              Accept a new order first and it will show up here when you finish cooking.
            </div>
          ) : (
            acceptedOrders.map((order) => (
              <article
                key={order.id}
                className="space-y-3 rounded-2xl border border-border bg-card p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-base font-extrabold tabular-nums">
                      {order.orderNumber}
                      {order.isCustomOrder ? " · Custom Order" : ""}
                    </div>
                    <div className="text-sm text-muted-foreground">{order.dropPoint}</div>
                  </div>
                  <strong className="text-lg font-extrabold tabular-nums">
                    {money(order.foodTotalPesewas)}
                  </strong>
                </div>
                <ul className="space-y-1 text-base font-medium text-foreground">
                  {order.items.map((item) => (
                    <li key={item.id}>
                      {item.quantity}× {item.name}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={busyOrderId === order.id}
                  onClick={() => onMarkReady(order)}
                  className="primary-button min-h-[56px] w-full text-base font-extrabold"
                >
                  <PackageCheck size={20} />
                  {busyOrderId === order.id ? "Sending to courier…" : "Mark for delivery"}
                </button>
              </article>
            ))
          )}
          {readyOrDoneOrders.length > 0 && (
            <div className="space-y-2 pt-3">
              <h3 className="text-sm font-bold text-muted-foreground">
                Already marked ready ({readyOrDoneOrders.length})
              </h3>
              {readyOrDoneOrders.slice(0, 6).map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-sm"
                >
                  <span className="font-bold tabular-nums">{order.orderNumber}</span>
                  <span className="capitalize text-muted-foreground">
                    {order.status.replace("_", " ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "money" && (
        <section className="space-y-3" aria-label="Money received summary">
          <div className="rounded-2xl border border-border bg-card p-6 text-center">
            <div className="text-sm font-semibold text-muted-foreground">Total Money Received</div>
            <div className="mt-1 text-4xl font-extrabold tabular-nums text-foreground">
              {money(moneyReceivedPesewas)}
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Ready to withdraw from wallet:{" "}
              <strong className="tabular-nums text-foreground">
                {money(availableBalancePesewas)}
              </strong>
            </p>
          </div>
          <button
            type="button"
            disabled={switchingMode}
            onClick={onSwitchToFull}
            className="outline-button min-h-[48px] w-full justify-center text-sm font-bold"
          >
            <LayoutDashboard size={17} />
            {switchingMode
              ? "Opening full dashboard…"
              : "Open full dashboard (menu, payouts & settings)"}
          </button>
        </section>
      )}

      <Dialog
        open={Boolean(previewReceipt)}
        onOpenChange={(open) => !open && setPreviewReceipt(null)}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>Payment screenshot · {previewReceipt?.orderNumber}</DialogTitle>
          <DialogDescription>
            Check the amount ({previewReceipt ? money(previewReceipt.foodTotalPesewas) : ""}) and
            confirm you received the transfer on your phone.
          </DialogDescription>
          {previewReceipt?.paymentScreenshotUrl && (
            <img
              src={previewReceipt.paymentScreenshotUrl}
              alt={`MoMo payment screenshot for ${previewReceipt.orderNumber}`}
              className="max-h-[65vh] w-full rounded-xl border border-border object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
