import { useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CheckSquare,
  MessageSquareText,
  Printer,
  RefreshCw,
  Square,
  Target,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  COURIER_INCIDENT_TYPES,
  COURIER_PICKUP_CHECKLIST_ITEMS,
  COURIER_QUICK_TEMPLATES,
  DEFAULT_COURIER_DAILY_GOAL_PESEWAS,
  computeCourierEarningsBreakdown,
  computeCourierWithdrawableSummary,
} from "@/lib/courier-withdrawal";
import {
  recordCourierCashSettlementFn,
  reportCourierOrderIncidentFn,
  retryCourierPayoutFn,
  sendCourierQuickTemplateFn,
  updateCourierOrderChecklistFn,
  withdrawCourierMoolreEarningsFn,
} from "@/lib/ops.functions";
import type {
  ConnectedOrder,
  CourierCashSettlementRecord,
  CourierCreditLedgerEntry,
  CourierPayoutRecord,
  CourierTipRecord,
  MomoNetwork,
} from "@/lib/ops-types";

export function CourierMoolreWithdrawalCard({
  courierId,
  orders,
  tips,
  payouts,
  momoNumber,
  momoNetwork,
  courierCommissionBps = 2000,
  unlockHourGhana = 18,
  onEditMomo,
  onMutated,
}: {
  courierId: string;
  orders: ConnectedOrder[];
  tips: CourierTipRecord[];
  payouts: CourierPayoutRecord[];
  momoNumber: string;
  momoNetwork: MomoNetwork | "";
  courierCommissionBps?: number;
  unlockHourGhana?: number;
  onEditMomo?: () => void;
  onMutated: () => Promise<void> | void;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [network, setNetwork] = useState<MomoNetwork>(momoNetwork || "mtn");
  const [activeReceipt, setActiveReceipt] = useState<CourierPayoutRecord | null>(null);

  const summary = computeCourierWithdrawableSummary({
    orders,
    tips,
    courierId,
    payouts,
    courierCommissionBps,
    enforceEodCutoff: true,
    unlockHourGhana,
  });

  const commissionPctLabel = `${(summary.courierCommissionBps / 100).toFixed(
    summary.courierCommissionBps % 100 === 0 ? 0 : 1,
  )}%`;

  const handleWithdraw = async () => {
    setWithdrawing(true);
    try {
      const res = await withdrawCourierMoolreEarningsFn({ data: { momoNetwork: network } });
      await onMutated();
      if (res.status === "paid") {
        toast.success(`Paid ${money(res.netPayoutPesewas)} to your MoMo (${res.reference})!`);
      } else if (res.status === "failed") {
        toast.error(res.failureReason || "Transfer could not complete. You can retry below.");
      } else {
        toast.info(`Withdrawal processing (${res.reference}). Status updates automatically.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start withdrawal.");
    } finally {
      setWithdrawing(false);
    }
  };

  const handleRetry = async (payoutId: string) => {
    setRetryingId(payoutId);
    try {
      const res = await retryCourierPayoutFn({ data: { payoutId } });
      await onMutated();
      if (res.status === "paid") {
        toast.success(`Retry succeeded: ${money(res.netPayoutPesewas)} sent to MoMo.`);
      } else {
        toast.error(res.failureReason || "Retry failed.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetryingId(null);
    }
  };

  const printReceipt = (p: CourierPayoutRecord) => {
    setActiveReceipt(p);
  };

  const unlockLabel =
    unlockHourGhana > 12 ? `${unlockHourGhana - 12}:00 PM` : `${unlockHourGhana}:00 AM`;

  return (
    <section className="cg-courier-card mb-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
          <Wallet size={16} className="text-primary" />
          Payouts
        </h2>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
            summary.eodUnlockedForToday
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
          }`}
        >
          {summary.eodUnlockedForToday ? "Open · 6 PM – 12 AM GMT" : `Opens ${unlockLabel} GMT`}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="cg-courier-stat-tile">
          <span className="block truncate text-[10px] font-semibold uppercase text-muted-foreground">
            Escrow
          </span>
          <b className="mt-1 block truncate text-[13px] font-extrabold tabular-nums text-foreground">
            {money(summary.escrowInProgressPesewas)}
          </b>
        </div>
        <div className="cg-courier-stat-tile">
          <span className="block truncate text-[10px] font-semibold uppercase text-muted-foreground">
            Locked
          </span>
          <b className="mt-1 block truncate text-[13px] font-extrabold tabular-nums text-foreground">
            {money(summary.earnedTodayLockedUntilEodPesewas)}
          </b>
        </div>
        <div className="rounded-2xl bg-[var(--dashboard-ink)] p-2.5 text-white">
          <span className="block truncate text-[10px] font-semibold uppercase text-white/75">
            Available
          </span>
          <b className="mt-1 block truncate text-[13px] font-extrabold tabular-nums text-[var(--dashboard-gold)]">
            {money(summary.netWithdrawablePesewas)}
          </b>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-background p-3 space-y-2 text-xs">
        <div className="flex justify-between gap-2 text-muted-foreground">
          <span>Deliveries ({summary.eligibleOrderIds.length})</span>
          <strong className="tabular-nums text-foreground">
            {money(summary.eligibleDeliveryFeesPesewas)}
          </strong>
        </div>
        <div className="flex justify-between gap-2 text-muted-foreground">
          <span>Tips ({summary.eligibleTipIds.length})</span>
          <strong className="tabular-nums text-foreground">
            {money(summary.eligibleTipsPesewas)}
          </strong>
        </div>
        <div className="flex justify-between gap-2 text-muted-foreground">
          <span>Platform fee ({commissionPctLabel})</span>
          <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
            Paid from Bond ({money(summary.bondCommissionDeductedPesewas)})
          </strong>
        </div>
        <div className="flex justify-between gap-2 border-t border-border pt-2 font-bold text-foreground">
          <span>You withdraw (100%)</span>
          <strong className="tabular-nums">{money(summary.netWithdrawablePesewas)}</strong>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
        <div className="min-w-0">
          <span className="block text-[10px] font-bold uppercase text-muted-foreground">
            MoMo wallet
          </span>
          <strong className="truncate font-mono text-foreground">
            {momoNumber || "Not set"} · {network.toUpperCase()}
          </strong>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="MoMo network"
            className="h-8 rounded-lg border border-border bg-background px-2 text-xs"
            value={network}
            onChange={(e) => setNetwork(e.target.value as MomoNetwork)}
          >
            <option value="mtn">MTN</option>
            <option value="telecel">Telecel</option>
            <option value="airteltigo">AT Money</option>
          </select>
          {onEditMomo && (
            <button
              type="button"
              className="outline-button min-h-[32px] px-2.5 text-[11px]"
              onClick={onEditMomo}
            >
              Edit
            </button>
          )}
        </div>
      </div>

      <motion.button
        whileTap={summary.canWithdraw ? { scale: 0.98 } : {}}
        type="button"
        className="primary-button w-full"
        disabled={withdrawing || !summary.canWithdraw}
        onClick={() => void handleWithdraw()}
      >
        {withdrawing
          ? "Sending payout…"
          : summary.canWithdraw
            ? `Withdraw ${money(summary.netWithdrawablePesewas)}`
            : !summary.eodUnlockedForToday
              ? `Locked · Opens ${unlockLabel} GMT`
              : "Nothing withdrawable yet"}
      </motion.button>

      {payouts.length > 0 && (
        <div className="border-t border-border pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <strong className="text-xs text-foreground">Payout history</strong>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              Paid: {money(summary.totalAlreadyPaidPesewas)}
            </span>
          </div>
          <div className="space-y-2">
            {payouts.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <strong className="font-mono text-[11px]">{p.reference}</strong>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        p.status === "paid"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : p.status === "failed"
                            ? "bg-destructive/15 text-destructive"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-muted-foreground tabular-nums">
                    {money(p.netPayoutPesewas)} net (fee {money(p.transferFeePesewas)}) ·{" "}
                    {new Date(p.createdAt).toLocaleDateString()}
                  </div>
                  {p.status === "failed" && p.failureReason && (
                    <div className="mt-0.5 text-[10.5px] text-destructive">{p.failureReason}</div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="outline-button min-h-[30px] px-2 text-[10.5px]"
                    onClick={() => printReceipt(p)}
                  >
                    <Printer size={12} /> Receipt
                  </button>
                  {p.status === "failed" && (
                    <button
                      type="button"
                      className="primary-button min-h-[30px] px-2.5 text-[10.5px]"
                      disabled={retryingId === p.id}
                      onClick={() => void handleRetry(p.id)}
                    >
                      <RefreshCw size={12} className={retryingId === p.id ? "animate-spin" : ""} />
                      {retryingId === p.id ? "Retrying…" : "Retry"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeReceipt && (
        <div className="rounded-xl border border-primary/30 bg-background p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <strong className="font-mono text-foreground">
              Receipt · {activeReceipt.reference}
            </strong>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="outline-button min-h-[28px] px-2 text-[10.5px]"
                onClick={() => window.print()}
              >
                <Printer size={12} /> Print
              </button>
              <button
                type="button"
                className="outline-button min-h-[28px] px-2 text-[10.5px]"
                onClick={() => setActiveReceipt(null)}
              >
                Close
              </button>
            </div>
          </div>
          <div className="space-y-1 border-t border-border pt-2 tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Status</span>
              <strong className="uppercase">{activeReceipt.status}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Destination</span>
              <span>
                {activeReceipt.destinationMomoNumber} (
                {activeReceipt.destinationNetwork.toUpperCase()})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Delivery fees</span>
              <span>{money(activeReceipt.deliveryFeesPesewas)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Online tips</span>
              <span>{money(activeReceipt.tipsPesewas)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Service charge deducted</span>
              <span>GH¢0.00</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">MoMo transfer fee (1%)</span>
              <span>−{money(activeReceipt.transferFeePesewas)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-1 font-bold">
              <span>Net payout</span>
              <span>{money(activeReceipt.netPayoutPesewas)}</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function CourierEarningsBreakdownCard({
  courierId,
  orders,
  tips,
  ledger,
  serviceChargePerDropPesewas,
}: {
  courierId: string;
  orders: ConnectedOrder[];
  tips: CourierTipRecord[];
  ledger: CourierCreditLedgerEntry[];
  serviceChargePerDropPesewas: number;
}) {
  const [goalGhs, setGoalGhs] = useState<string>(String(DEFAULT_COURIER_DAILY_GOAL_PESEWAS / 100));
  const [editingGoal, setEditingGoal] = useState(false);

  const goalPesewas = Math.max(500, Math.round((Number(goalGhs) || 50) * 100));
  const metrics = computeCourierEarningsBreakdown({
    courierId,
    orders,
    tips,
    ledger,
    serviceChargePerDropPesewas,
    dailyGoalPesewas: goalPesewas,
  });

  return (
    <section className="cg-courier-card mb-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
          <Target size={16} className="text-primary" />
          Today&apos;s earnings &amp; goal
        </h2>
        <button
          type="button"
          className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-bold text-primary hover:opacity-90"
          onClick={() => setEditingGoal((prev) => !prev)}
        >
          {editingGoal ? "Done" : `Goal ${money(goalPesewas)}`}
        </button>
      </div>

      {editingGoal && (
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground" htmlFor="courier-daily-goal">
            Daily target (GH¢)
          </label>
          <input
            id="courier-daily-goal"
            type="number"
            min={5}
            step={5}
            className="h-8 w-24 rounded-lg border border-border bg-background px-2 text-xs tabular-nums"
            value={goalGhs}
            onChange={(e) => setGoalGhs(e.target.value)}
          />
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs tabular-nums">
          <span className="font-bold text-foreground">
            Today net: {money(metrics.today.netTakeHomePesewas)}
          </span>
          <span className="font-semibold text-primary">
            {metrics.dailyGoalProgressPct}% of goal
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${metrics.dailyGoalProgressPct}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="cg-courier-stat-tile">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Fees (today / 7d)
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            {money(metrics.today.deliveryFeesPesewas)} / {money(metrics.week.deliveryFeesPesewas)}
          </b>
        </div>
        <div className="cg-courier-stat-tile">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Tips (today / 7d)
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            {money(metrics.today.tipsPesewas)} / {money(metrics.week.tipsPesewas)}
          </b>
        </div>
        <div className="cg-courier-stat-tile">
          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
            Service fees
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            −{money(metrics.today.serviceChargesPesewas)}
          </b>
        </div>
        <div className="rounded-2xl border border-primary/20 bg-secondary/70 p-2.5">
          <span className="block text-[10px] font-semibold uppercase text-primary">
            Cash owed vendors
          </span>
          <b className="mt-1 block text-xs font-extrabold tabular-nums text-foreground">
            {money(metrics.cashOnHandOwedToVendorsPesewas)}
          </b>
        </div>
      </div>
    </section>
  );
}

export function CourierRunOpsTools({
  order,
  onMutated,
}: {
  order: ConnectedOrder;
  onMutated: () => Promise<void> | void;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [optimisticChecklist, setOptimisticChecklist] = useState<Record<string, boolean>>({});
  const serverChecklist = order.courierPickupChecklist ?? {};
  const checklist: Record<string, boolean> = { ...serverChecklist, ...optimisticChecklist };

  const toggleItem = async (itemKey: string) => {
    const nextChecked = !checklist[itemKey];
    setOptimisticChecklist((prev) => ({ ...prev, [itemKey]: nextChecked }));
    setBusyKey(itemKey);
    try {
      const updated = await updateCourierOrderChecklistFn({
        data: { orderId: order.id, itemKey, checked: nextChecked },
      });
      setOptimisticChecklist(updated);
      await onMutated();
    } catch (err) {
      setOptimisticChecklist((prev) => {
        const reverted = { ...prev };
        delete reverted[itemKey];
        return reverted;
      });
      toast.error(err instanceof Error ? err.message : "Could not update checklist.");
    } finally {
      setBusyKey(null);
    }
  };

  const reportDelay = async (type: string, label: string) => {
    setBusyKey(`inc-${type}`);
    try {
      await reportCourierOrderIncidentFn({ data: { orderId: order.id, type, note: label } });
      await onMutated();
      toast.success(`Delay reported & emailed to Admin: ${label}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not report delay.");
    } finally {
      setBusyKey(null);
    }
  };

  const sendTemplate = async (message: string) => {
    setBusyKey(`msg-${message}`);
    try {
      await sendCourierQuickTemplateFn({ data: { orderId: order.id, message } });
      await onMutated();
      toast.success(`Sent update: "${message}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send update.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      <div>
        <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          Pickup checklist
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {COURIER_PICKUP_CHECKLIST_ITEMS.map((item) => {
            const checked = Boolean(checklist[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                disabled={busyKey === item.key}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleItem(item.key);
                }}
                className={`flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-2 text-left text-[11px] font-medium transition ${
                  checked
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                    : "border-border bg-background text-foreground hover:bg-muted/40"
                }`}
              >
                {checked ? (
                  <CheckSquare
                    size={14}
                    className="shrink-0 text-emerald-600 dark:text-emerald-400"
                  />
                ) : (
                  <Square size={14} className="shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          <AlertTriangle size={11} /> Report delay / issue
        </span>
        <div className="flex flex-wrap gap-1.5">
          {COURIER_INCIDENT_TYPES.map((inc) => (
            <button
              key={inc.id}
              type="button"
              disabled={busyKey === `inc-${inc.id}`}
              onClick={() => void reportDelay(inc.id, inc.label)}
              className="outline-button min-h-[30px] px-2.5 text-[10.5px]"
            >
              {inc.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          <MessageSquareText size={11} /> Quick customer updates
        </span>
        <div className="flex flex-wrap gap-1.5">
          {COURIER_QUICK_TEMPLATES.map((tpl) => (
            <button
              key={tpl}
              type="button"
              disabled={busyKey === `msg-${tpl}`}
              onClick={() => void sendTemplate(tpl)}
              className="rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-1 text-[10.5px] font-semibold text-foreground hover:bg-primary/10"
            >
              {tpl}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CourierCashSettlementLog({
  unsettledCashPesewas,
  settlements,
  onMutated,
}: {
  unsettledCashPesewas: number;
  settlements: CourierCashSettlementRecord[];
  onMutated: () => Promise<void> | void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const confirmHandover = async () => {
    setSubmitting(true);
    try {
      const rec = await recordCourierCashSettlementFn({
        data: { note: "Cash-on-delivery food money handed over to vendor." },
      });
      await onMutated();
      toast.success(`Cash settlement logged (${rec.reference} · ${money(rec.amountPesewas)})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log settlement.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="cg-courier-card mb-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
          <Banknote size={16} className="text-primary" />
          Vendor cash settlements
        </h2>
        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[10px] font-bold text-primary tabular-nums">
          {money(unsettledCashPesewas)} OWED
        </span>
      </div>

      {unsettledCashPesewas > 0 ? (
        <button
          type="button"
          className="outline-button w-full justify-center"
          disabled={submitting}
          onClick={() => void confirmHandover()}
        >
          <CheckCircle2 size={14} />
          {submitting
            ? "Saving proof of handover…"
            : `Confirm ${money(unsettledCashPesewas)} handed over to vendor`}
        </button>
      ) : (
        <p className="text-xs text-muted-foreground">All cash-on-delivery food money is settled.</p>
      )}

      {settlements.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {settlements.slice(0, 5).map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-[11px]"
            >
              <div>
                <strong className="font-mono">{s.reference}</strong> · {s.vendorName}
                <div className="text-[10px] text-muted-foreground">
                  {s.orderNumbers.join(", ")} · {new Date(s.settledAt).toLocaleDateString()}
                </div>
              </div>
              <strong className="tabular-nums text-emerald-700 dark:text-emerald-300">
                {money(s.amountPesewas)}
              </strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
