import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  BellRing,
  CheckCircle2,
  Image as ImageIcon,
  LayoutDashboard,
  PackageCheck,
  RefreshCw,
  Smartphone,
  Volume2,
  VolumeX,
} from "lucide-react";
import { money } from "@/lib/money";
import type { ConnectedOrder } from "@/lib/ops-types";
import type { VendorSimpleSummary } from "@/lib/vendor-simple-summary";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { useVendorLiveAlert } from "@/components/chopgate/vendor-live-alert-monitor";
import { VendorCustomQuoteComposer } from "@/components/chopgate/vendor-custom-quote-composer";
import {
  CHOPIFY_EASE,
  CHOPIFY_SPRING,
  MotionFadeUp,
  MotionTabPanel,
  MotionValuePop,
} from "@/components/chopgate/motion";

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
              <motion.button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                whileTap={{ scale: 0.93 }}
                onClick={() => setScore(value)}
                className={`min-h-[48px] rounded-xl border text-base font-bold tabular-nums transition ${
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                {value}
              </motion.button>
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

        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          className="primary-button min-h-[48px] w-full text-base"
          disabled={submitting}
          onClick={() => onSubmit(score)}
        >
          {submitting ? "Setting up your kitchen…" : "Start my kitchen dashboard"}
        </motion.button>
      </DialogContent>
    </Dialog>
  );
}

type SimpleTab = "orders" | "ready" | "money";

export function VendorSimpleDashboard({
  vendorName,
  summary,
  rateBps = 800,
  busyOrderId,
  isLoading = false,
  isFetching = false,
  switchingMode = false,
  onRefresh,
  onAcceptOrder,
  onMarkReady,
  onSwitchToFull,
}: {
  vendorName: string;
  summary: VendorSimpleSummary;
  rateBps?: number;
  busyOrderId: string | null;
  isLoading?: boolean;
  isFetching?: boolean;
  switchingMode?: boolean;
  onRefresh?: () => void;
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

  const {
    incomingOrders,
    acceptedOrders,
    readyOrDoneOrders,
    confirmedEarningsOrders,
    totalPlates,
    batchFoodPesewas,
    moneyReceivedPesewas,
    directConfirmedPesewas,
    walletEarnedNetPesewas,
    availableBalancePesewas,
    pendingBalancePesewas,
    myMoneyDisplayPesewas,
    weeklyOrdersCount,
    weeklyFoodPesewas,
    weeklyCommissionDuePesewas,
    weeklyDiscountOffsetPesewas,
    weeklySurplusCreditPesewas,
  } = summary;

  const nextAcceptableOrder = incomingOrders.find(
    (o) =>
      !(o.paymentProvider === "korapay" && !o.momoConfirmed) &&
      !(o.isCustomOrder && o.customQuoteStatus !== "approved"),
  );

  const moneySublabel =
    availableBalancePesewas > 0
      ? "Ready to withdraw"
      : pendingBalancePesewas > 0
        ? "Settling next day"
        : directConfirmedPesewas > 0
          ? "Cash & MoMo"
          : batchFoodPesewas > 0
            ? "Active orders"
            : "My Money";

  const tabs: {
    id: SimpleTab;
    label: string;
    value: string;
    sublabel: string;
    compactValue?: boolean;
  }[] = [
    {
      id: "orders",
      label: "New Orders",
      value: isLoading ? "…" : String(incomingOrders.length),
      sublabel: incomingOrders.length === 1 ? "Waiting" : "New Orders",
    },
    {
      id: "ready",
      label: "Accepted Orders",
      value: isLoading ? "…" : String(acceptedOrders.length),
      sublabel: acceptedOrders.length === 1 ? "Accepted" : "Accepted Orders",
    },
    {
      id: "money",
      label: "My Money",
      value: isLoading ? "…" : money(myMoneyDisplayPesewas),
      sublabel: moneySublabel,
      compactValue: true,
    },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-12">
      <MotionFadeUp>
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 shadow-xs">
          <div className="min-w-0">
            <span className="eyebrow">SIMPLE KITCHEN VIEW</span>
            <h1 className="mt-1 text-2xl font-extrabold text-foreground">{vendorName}</h1>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {isLoading
                ? "Loading live kitchen data…"
                : `${summary.activeOrders.length} active ${summary.activeOrders.length === 1 ? "order" : "orders"} · ${totalPlates} ${totalPlates === 1 ? "plate" : "plates"} · ${money(batchFoodPesewas)} batch value`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-medium text-muted-foreground">Money received</div>
              <div className="text-2xl font-extrabold tabular-nums text-foreground">
                <MotionValuePop valueKey={isLoading ? "loading" : moneyReceivedPesewas}>
                  {isLoading ? "—" : money(moneyReceivedPesewas)}
                </MotionValuePop>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onRefresh && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={onRefresh}
                  disabled={isFetching}
                  aria-label="Refresh kitchen orders and earnings"
                  title="Refresh live data"
                  className="outline-button min-h-[44px] min-w-[44px] justify-center px-3"
                >
                  <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} />
                </motion.button>
              )}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={switchingMode}
                onClick={onSwitchToFull}
                className="outline-button min-h-[44px] text-xs font-bold whitespace-nowrap"
              >
                <LayoutDashboard size={15} />
                {switchingMode ? "Switching…" : "Full dashboard"}
              </motion.button>
            </div>
          </div>
        </header>
      </MotionFadeUp>

      {/* Alert controls */}
      <MotionFadeUp delay={0.05}>
        <div className="space-y-2.5 rounded-2xl border border-border bg-card p-3.5">
          <div className="grid grid-cols-2 gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => void toggleSound()}
              className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition ${
                soundEnabled
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-muted text-foreground"
              }`}
            >
              {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
              {soundEnabled ? "Alarm: ON" : "Alarm: Muted"}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => void testChime()}
              className="outline-button min-h-[48px] justify-center text-sm font-bold"
            >
              <BellRing size={17} /> Test chime
            </motion.button>
          </div>
          {wakeLockSupported && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.985 }}
              onClick={toggleKeepAwake}
              className="outline-button min-h-[44px] w-full justify-center text-xs font-bold"
            >
              <Smartphone size={15} />
              {keepAwake
                ? wakeLockActive
                  ? "Screen staying awake for orders"
                  : "Keep screen awake: ON"
                : "Keep screen awake: OFF"}
            </motion.button>
          )}
          <WebPushCard isAuthenticated roleLabel="persistent loud order alerts" compact />
        </div>
      </MotionFadeUp>

      {/* Big 3-tab selector with shared sliding indicator */}
      <MotionFadeUp delay={0.09}>
        <div
          className="grid grid-cols-3 gap-2.5"
          role="tablist"
          aria-label="Simple kitchen dashboard views"
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                whileTap={{ scale: 0.96 }}
                onClick={() => setTab(item.id)}
                className={`relative flex min-h-[88px] flex-col items-center justify-center overflow-hidden rounded-2xl border p-3 text-center transition-colors ${
                  active
                    ? "border-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted/60"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="simple-vendor-active-tab"
                    transition={CHOPIFY_SPRING}
                    className="absolute inset-0 bg-primary"
                    aria-hidden="true"
                  />
                )}
                <span
                  className={`relative z-10 font-extrabold tabular-nums ${
                    item.compactValue ? "text-base sm:text-lg" : "text-2xl"
                  }`}
                >
                  <MotionValuePop valueKey={`${item.id}-${item.value}`}>
                    {item.value}
                  </MotionValuePop>
                </span>
                <span className="relative z-10 mt-0.5 text-xs font-bold leading-tight">
                  {item.label}
                </span>
                <span
                  className={`relative z-10 mt-0.5 text-[11px] leading-tight ${
                    active ? "text-primary-foreground/85" : "text-muted-foreground"
                  }`}
                >
                  {item.id === "money"
                    ? item.sublabel
                    : `${item.id === "orders" ? "Incoming" : "Cooking"}`}
                </span>
              </motion.button>
            );
          })}
        </div>
      </MotionFadeUp>

      <MotionTabPanel panelKey={tab}>
        {tab === "orders" && (
          <section className="space-y-3" aria-label="New incoming orders">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold">
                New Orders ({isLoading ? "…" : incomingOrders.length})
              </h2>
              {incomingOrders.length > 1 && nextAcceptableOrder && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  className="outline-button min-h-[44px] text-sm font-bold"
                  disabled={busyOrderId !== null}
                  onClick={() => {
                    onAcceptOrder(nextAcceptableOrder);
                  }}
                >
                  Accept next
                </motion.button>
              )}
            </div>
            {isLoading ? (
              <div className="space-y-3" aria-busy="true">
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="h-36 animate-pulse rounded-2xl border border-border bg-muted/60"
                  />
                ))}
              </div>
            ) : incomingOrders.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
                No new orders right now. They will pop up here automatically.
              </div>
            ) : (
              incomingOrders.map((order, idx) => {
                const awaitingKorapay = order.paymentProvider === "korapay" && !order.momoConfirmed;
                const awaitingCustomQuote = Boolean(
                  order.isCustomOrder && order.customQuoteStatus !== "approved",
                );
                return (
                  <motion.article
                    key={order.id}
                    layout
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: Math.min(idx * 0.04, 0.2),
                      ease: CHOPIFY_EASE,
                    }}
                    className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs"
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
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        className="outline-button min-h-[44px] w-full justify-center"
                        onClick={() => setPreviewReceipt(order)}
                      >
                        <ImageIcon size={17} /> View payment screenshot
                      </motion.button>
                    )}
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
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
                          ? "Waiting for Moolre payment…"
                          : busyOrderId === order.id
                            ? "Accepting…"
                            : order.paymentMode === "momo" && !order.momoConfirmed
                              ? "Confirm payment & Accept order"
                              : "Accept order"}
                    </motion.button>
                  </motion.article>
                );
              })
            )}
          </section>
        )}

        {tab === "ready" && (
          <section className="space-y-3" aria-label="Accepted orders ready for delivery">
            <h2 className="text-lg font-extrabold">
              Accepted Orders — Mark Ready ({isLoading ? "…" : acceptedOrders.length})
            </h2>
            {isLoading ? (
              <div className="space-y-3" aria-busy="true">
                <div className="h-36 animate-pulse rounded-2xl border border-border bg-muted/60" />
              </div>
            ) : acceptedOrders.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
                Accept a new order first and it will show up here when you finish cooking.
              </div>
            ) : (
              acceptedOrders.map((order, idx) => (
                <motion.article
                  key={order.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.28,
                    delay: Math.min(idx * 0.04, 0.2),
                    ease: CHOPIFY_EASE,
                  }}
                  className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs"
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
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    disabled={busyOrderId === order.id}
                    onClick={() => onMarkReady(order)}
                    className="primary-button min-h-[56px] w-full text-base font-extrabold"
                  >
                    <PackageCheck size={20} />
                    {busyOrderId === order.id ? "Sending to courier…" : "Mark for delivery"}
                  </motion.button>
                </motion.article>
              ))
            )}
            {readyOrDoneOrders.length > 0 && (
              <div className="space-y-2 pt-3">
                <h3 className="text-sm font-bold text-muted-foreground">
                  Ready &amp; delivered ({readyOrDoneOrders.length})
                </h3>
                {readyOrDoneOrders.slice(0, 12).map((order) => (
                  <motion.div
                    key={order.id}
                    layout
                    className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-bold tabular-nums">{order.orderNumber}</span>
                      <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                        {money(order.foodTotalPesewas)}
                      </span>
                    </div>
                    <span
                      className={
                        order.status === "delivered"
                          ? "rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-400"
                          : "capitalize text-muted-foreground"
                      }
                    >
                      {order.status === "delivered"
                        ? "Delivered"
                        : order.status.replaceAll("_", " ")}
                    </span>
                  </motion.div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === "money" && (
          <section className="space-y-3" aria-label="Money received summary">
            <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-xs">
              <div className="text-sm font-semibold text-muted-foreground">
                Total Money Received
              </div>
              <div className="mt-1 text-4xl font-extrabold tabular-nums text-foreground">
                <MotionValuePop valueKey={moneyReceivedPesewas}>
                  {isLoading ? "…" : money(moneyReceivedPesewas)}
                </MotionValuePop>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                Active batch food value ({totalPlates} {totalPlates === 1 ? "plate" : "plates"}):{" "}
                <strong className="tabular-nums text-foreground">{money(batchFoodPesewas)}</strong>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-border bg-card p-4">
                <div className="text-xs font-semibold text-muted-foreground">Ready to withdraw</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-foreground">
                  {money(availableBalancePesewas)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Moolre settled balance</p>
              </div>
              <div className="rounded-2xl border border-border bg-card p-4">
                <div className="text-xs font-semibold text-muted-foreground">
                  Pending (next day)
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-foreground">
                  {money(pendingBalancePesewas)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Unlocks tomorrow GMT</p>
              </div>
              <div className="rounded-2xl border border-border bg-card p-4">
                <div className="text-xs font-semibold text-muted-foreground">
                  Direct Cash &amp; MoMo
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-foreground">
                  {money(directConfirmedPesewas)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Confirmed / delivered</p>
              </div>
              <div className="rounded-2xl border border-border bg-card p-4">
                <div className="text-xs font-semibold text-muted-foreground">Moolre net earned</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-foreground">
                  {money(walletEarnedNetPesewas + summary.korapayFallbackPesewas)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  After {Number((rateBps / 100).toFixed(2))}% commission
                </p>
              </div>
            </div>

            {(weeklyOrdersCount > 0 || weeklySurplusCreditPesewas > 0) && (
              <div className="rounded-2xl border border-border bg-card p-4 text-sm">
                <h3 className="font-bold text-foreground">This week&apos;s statement</h3>
                <div className="mt-2 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Delivered orders ({weeklyOrdersCount})
                    </span>
                    <strong className="tabular-nums">{money(weeklyFoodPesewas)}</strong>
                  </div>
                  {weeklyDiscountOffsetPesewas > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        Promo / referral offset credited to you
                      </span>
                      <strong className="tabular-nums text-primary">
                        −{money(weeklyDiscountOffsetPesewas)}
                      </strong>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-border pt-1.5">
                    <span className="font-semibold text-foreground">
                      {weeklySurplusCreditPesewas > 0
                        ? "Credit owed back to you"
                        : "Commission due"}
                    </span>
                    <strong className="tabular-nums text-foreground">
                      {money(
                        weeklySurplusCreditPesewas > 0
                          ? weeklySurplusCreditPesewas
                          : weeklyCommissionDuePesewas,
                      )}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            {confirmedEarningsOrders.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
                <h3 className="text-sm font-bold text-foreground">
                  Confirmed order earnings ({confirmedEarningsOrders.length})
                </h3>
                <div className="space-y-2">
                  {confirmedEarningsOrders.slice(0, 8).map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center justify-between border-b border-border/70 pb-2 text-sm last:border-b-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="font-bold tabular-nums">{order.orderNumber}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {order.paymentProvider === "korapay"
                            ? "Moolre online"
                            : order.paymentMode === "momo"
                              ? "Direct MoMo"
                              : "Cash"}{" "}
                          · {order.customerName}
                        </div>
                      </div>
                      <strong className="shrink-0 tabular-nums text-foreground">
                        {money(
                          order.paymentProvider === "korapay" &&
                            typeof order.vendorNetPesewas === "number" &&
                            order.vendorNetPesewas > 0
                            ? order.vendorNetPesewas
                            : order.foodTotalPesewas,
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              disabled={switchingMode}
              onClick={onSwitchToFull}
              className="outline-button min-h-[48px] w-full justify-center text-sm font-bold"
            >
              <LayoutDashboard size={17} />
              {switchingMode
                ? "Opening full dashboard…"
                : "Open full dashboard (menu, payouts & settings)"}
            </motion.button>
          </section>
        )}
      </MotionTabPanel>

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
