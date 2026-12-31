import { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Award,
  BellRing,
  ChevronRight,
  Clock,
  FileText,
  Lock,
  Pencil,
  Plus,
  ReceiptText,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  money,
  RIDER_CASH_CAP_PESEWAS,
  RIDER_CREDIT_CAP_PESEWAS,
  RIDER_MIN_TOPUP_PESEWAS,
  refundFee,
} from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import { beginCourierBondPaymentFn, updateCourierBondAlertThresholdFn } from "@/lib/ops.functions";
import { isDownloadableBondDepositEntry, type CourierBondReceiptData } from "@/lib/bond-receipt";
import { createClientIdempotencyKey } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";
import { computeBondCoverage } from "@/lib/courier-dashboard-ui";
import {
  DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS,
  isBondBelowAlertThreshold,
} from "@/lib/two-tier-dispatch";
import type { CourierMoolreCheckoutSession } from "./courier-moolre-checkout-dialog";
import type { CourierSecuritySnapshot } from "@/lib/ops-types";
import type { AccountProfile } from "@/lib/auth-types";
import type { User } from "@supabase/supabase-js";

export type CourierWalletPanelProps = {
  account: AccountProfile | null;
  user: User | null;
  sec: CourierSecuritySnapshot | undefined;
  isCourierAccount: boolean;
  isApprovedCourier?: boolean;
  fullName: string;
  phone: string;
  email: string;
  ghanaCardId: string;
  vehicleType: string;
  plateNumber: string;
  requiredBondPesewas: number;
  bondPostedPesewas: number;
  bondOutstandingPesewas: number;
  bondStatus: string;
  bondSatisfied: boolean;
  serviceChargePerDrop: number;
  courierCommissionBps?: number;
  onMutated?: () => Promise<void> | void;
  probationGraduated: boolean;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  activeClaimedCount: number;
  activeClaimedOrdersCount: number;
  effectiveMaxActiveRuns: number;
  effectiveCodCapPesewas: number;
  verifyingBondReturn: boolean;
  pendingBondRef: string | null;
  onVerifyBondRef: (ref: string) => Promise<void> | void;
  bondAmountCedis: string;
  onBondAmountCedisChange: (v: string) => void;
  submittingBond: boolean;
  onSubmittingBondChange: (v: boolean) => void;
  onPendingBondRefChange: (ref: string | null) => void;
  onOpenMoolreCheckout: (session: CourierMoolreCheckoutSession) => void;
  onOpenBondReceipt: (receipt: CourierBondReceiptData) => void;
  onOpenAuditLogs?: () => void;
  lowBond: boolean;
  canGoOnline: boolean;
  shortfallPesewas: number;
  lowBalance: boolean;
  overCashCap: boolean;
  availablePesewas: number;
  balancePesewas: number;
  submittingTopup: boolean;
  onTopUp: (amountPesewas: number) => Promise<void> | void;
};

export function CourierWalletPanel(props: CourierWalletPanelProps) {
  const {
    account,
    user,
    sec,
    isCourierAccount,
    isApprovedCourier = true,
    fullName,
    phone,
    email,
    ghanaCardId,
    vehicleType,
    plateNumber,
    requiredBondPesewas,
    bondPostedPesewas,
    bondOutstandingPesewas,
    bondStatus,
    bondSatisfied,
    serviceChargePerDrop,
    courierCommissionBps = 2000,
    onMutated,
    probationGraduated,
    probationCompletedDrops,
    probationLimitDrops,
    activeClaimedCount,
    activeClaimedOrdersCount,
    effectiveMaxActiveRuns,
    effectiveCodCapPesewas,
    verifyingBondReturn,
    pendingBondRef,
    onVerifyBondRef,
    bondAmountCedis,
    onBondAmountCedisChange,
    submittingBond,
    onSubmittingBondChange,
    onPendingBondRefChange,
    onOpenMoolreCheckout,
    onOpenBondReceipt,
    onOpenAuditLogs,
    lowBond,
    canGoOnline,
    shortfallPesewas,
    lowBalance,
    overCashCap,
    availablePesewas,
    balancePesewas,
    submittingTopup,
    onTopUp,
  } = props;

  const [bondPaymentError, setBondPaymentError] = useState<string | null>(null);
  const [bondCustomOpen, setBondCustomOpen] = useState(false);
  const [creditCustomOpen, setCreditCustomOpen] = useState(false);
  const [customCreditCedis, setCustomCreditCedis] = useState("");
  const [creditError, setCreditError] = useState<string | null>(null);
  const [alertCustomOpen, setAlertCustomOpen] = useState(false);
  const [customAlertCedis, setCustomAlertCedis] = useState("");
  const [savingAlertThreshold, setSavingAlertThreshold] = useState(false);
  const bondCustomInputRef = useRef<HTMLInputElement | null>(null);
  const creditCustomInputRef = useRef<HTMLInputElement | null>(null);

  const commissionPctLabel = `${(courierCommissionBps / 100).toFixed(
    courierCommissionBps % 100 === 0 ? 0 : 1,
  )}%`;
  const activeAlertThresholdPesewas =
    sec?.lowBondAlertThresholdPesewas ?? DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS;
  const bondAlertTriggered = isBondBelowAlertThreshold(
    bondPostedPesewas,
    activeAlertThresholdPesewas,
  );
  const bondExhausted = bondPostedPesewas <= 0;

  const saveAlertThreshold = async (thresholdPesewas: number) => {
    if (savingAlertThreshold) return;
    const clamped = Math.max(0, Math.min(50_000, Math.round(thresholdPesewas)));
    setSavingAlertThreshold(true);
    try {
      await updateCourierBondAlertThresholdFn({ data: { thresholdPesewas: clamped } });
      await onMutated?.();
      setAlertCustomOpen(false);
      toast.success(`Low-bond alert set to ${money(clamped)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update alert level.");
    } finally {
      setSavingAlertThreshold(false);
    }
  };

  const vehicleSummary = [
    account?.courierProfile?.vehicleType || vehicleType,
    account?.courierProfile?.plateNumber || plateNumber,
  ]
    .filter(Boolean)
    .join(" · ");

  const latestDeposit = (sec?.bondLedger ?? []).find(isDownloadableBondDepositEntry);
  const canOpenLatestReceipt = Boolean(
    latestDeposit || (bondPostedPesewas > 0 && sec?.securityBondReference),
  );

  const coverage = computeBondCoverage({
    bondPostedPesewas,
    requiredBondPesewas,
    serviceChargePerDropPesewas: serviceChargePerDrop,
  });

  const probationPct = probationGraduated
    ? 100
    : Math.min(100, Math.round((probationCompletedDrops / Math.max(1, probationLimitDrops)) * 100));

  const bondPresetsCedis =
    bondSatisfied || bondOutstandingPesewas <= 0
      ? [15, 30, 50, 100]
      : Array.from(
          new Set(
            [Math.max(10, Math.ceil(bondOutstandingPesewas / 100)), 50, 100, 150].filter(
              (n) => n > 0,
            ),
          ),
        ).slice(0, 4);

  const startBondCheckout = async (pesewas: number) => {
    if (submittingBond || verifyingBondReturn) return;
    if (!Number.isFinite(pesewas) || pesewas < 100) {
      setBondPaymentError("Enter a valid bond amount of at least GH¢1.00.");
      return;
    }
    setBondPaymentError(null);
    onSubmittingBondChange(true);
    try {
      const checkout = await beginCourierBondPaymentFn({
        data: {
          amountPesewas: pesewas,
          idempotencyKey: createClientIdempotencyKey("courier_bond"),
        },
      });
      try {
        window.sessionStorage.setItem("chopify_pending_moolre_bond_ref", checkout.reference);
      } catch {
        // ignore storage errors
      }
      onPendingBondRefChange(checkout.reference);
      onOpenMoolreCheckout({
        kind: "bond",
        amountPesewas: pesewas,
        reference: checkout.reference,
        checkoutUrl: checkout.checkoutUrl,
      });
    } catch (err) {
      const msg = reportAndFormatError(
        "courier-wallet.bond-payment",
        err,
        "We couldn't start your Moolre bond deposit right now. Please try again.",
        "payment",
      );
      setBondPaymentError(msg);
    } finally {
      onSubmittingBondChange(false);
    }
  };

  const submitCustomCredit = async () => {
    const pesewas = Math.round(Number(customCreditCedis || 0) * 100);
    if (!Number.isFinite(pesewas) || pesewas < RIDER_MIN_TOPUP_PESEWAS) {
      setCreditError(`Enter at least ${money(RIDER_MIN_TOPUP_PESEWAS)}.`);
      return;
    }
    if (balancePesewas + pesewas > RIDER_CREDIT_CAP_PESEWAS) {
      setCreditError(`Balance cannot exceed ${money(RIDER_CREDIT_CAP_PESEWAS)}.`);
      return;
    }
    setCreditError(null);
    await onTopUp(pesewas);
  };

  return (
    <div className="space-y-3">
      {/* Fintech Bond Hero Card (Deep Chopify Crimson -> Burgundy with Warm Gold accent) */}
      <section className="cg-courier-bond-hero" aria-label="Security Bond overview">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/75">
              <ShieldCheck size={14} className="text-[var(--dashboard-gold)]" />
              Refundable Security Bond
            </span>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <strong className="text-3xl font-extrabold tracking-tight text-white tabular-nums">
                {money(bondPostedPesewas)}
              </strong>
              <span className="whitespace-nowrap text-xs font-semibold text-white/75 tabular-nums">
                of {money(requiredBondPesewas)}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
              bondSatisfied
                ? "bg-[var(--dashboard-gold)] text-[#2b1008]"
                : !isApprovedCourier && isCourierAccount
                  ? "bg-white/15 text-white"
                  : "bg-white/20 text-white"
            }`}
          >
            {!isApprovedCourier && isCourierAccount
              ? "Pending Approval"
              : bondSatisfied
                ? "Active"
                : bondStatus.replaceAll("_", " ")}
          </span>
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-[var(--dashboard-gold)] transition-all duration-300"
              style={{ width: `${coverage.progressPct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/80 tabular-nums">
            <span>
              <strong className="text-white">{commissionPctLabel} fee</strong> deducted from bond
            </span>
            <span>
              {bondOutstandingPesewas > 0
                ? `${money(bondOutstandingPesewas)} needed`
                : `Alert at ${money(activeAlertThresholdPesewas)}`}
            </span>
          </div>
        </div>

        {canOpenLatestReceipt && (
          <div className="mt-3.5 pt-3 border-t border-white/15 flex items-center justify-between gap-2">
            <span className="text-[11px] text-white/75">Verified via Moolre</span>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-white/25"
              onClick={() =>
                onOpenBondReceipt({
                  id: latestDeposit?.id ?? `BOND-${sec!.securityBondReference!.slice(-8)}`,
                  reference: latestDeposit?.reference ?? sec!.securityBondReference!,
                  amountPesewas: latestDeposit?.amountPesewas ?? bondPostedPesewas,
                  balanceAfterPesewas: latestDeposit?.balanceAfterPesewas ?? bondPostedPesewas,
                  requiredBondPesewas,
                  serviceChargePerDropPesewas: serviceChargePerDrop,
                  note:
                    latestDeposit?.note ||
                    "Moolre-verified refundable courier security bond deposit.",
                  createdAt: latestDeposit?.createdAt ?? new Date().toISOString(),
                  courierName: account?.fullName || fullName || "Registered Courier",
                  courierPhone: account?.phone || phone || "",
                  ...(account?.email || email ? { courierEmail: account?.email || email } : {}),
                  ...(sec?.ghanaCardId || ghanaCardId
                    ? { ghanaCardId: sec?.ghanaCardId || ghanaCardId }
                    : {}),
                  ...(vehicleSummary ? { vehicleLabel: vehicleSummary } : {}),
                  paymentProvider: "Moolre",
                })
              }
            >
              <FileText size={13} /> Receipt PDF
            </button>
          </div>
        )}
      </section>

      {(bondAlertTriggered || lowBond || overCashCap || (canGoOnline && lowBalance)) && (
        <div className="space-y-2">
          {overCashCap && (
            <div className="cg-courier-alert-pill is-danger" role="alert">
              <AlertTriangle size={15} className="shrink-0" />
              <span>Cash cap exceeded ({money(RIDER_CASH_CAP_PESEWAS)})</span>
            </div>
          )}
          {(bondAlertTriggered || lowBond) && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className={`cg-courier-alert-pill flex items-center justify-between gap-2 ${
                bondExhausted ? "is-danger" : "is-warn"
              }`}
              role="alert"
            >
              <span className="inline-flex items-center gap-1.5">
                <BellRing size={15} className="shrink-0" />
                <span>
                  {bondExhausted
                    ? "Bond exhausted — deposit to continue"
                    : `Bond at ${money(bondPostedPesewas)} (alert ≤ ${money(activeAlertThresholdPesewas)})`}
                </span>
              </span>
              {isCourierAccount && isApprovedCourier && (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  disabled={submittingBond || verifyingBondReturn}
                  onClick={() => void startBondCheckout(requiredBondPesewas)}
                  className="shrink-0 rounded-full bg-background/90 px-2.5 py-1 text-[11px] font-extrabold text-foreground shadow-xs"
                >
                  Top up {money(requiredBondPesewas)}
                </motion.button>
              )}
            </motion.div>
          )}
          {canGoOnline && lowBalance && !bondSatisfied && (
            <div className="cg-courier-alert-pill is-warn" role="status">
              <AlertTriangle size={15} className="shrink-0" />
              <span>Low credit ({money(availablePesewas)})</span>
            </div>
          )}
        </div>
      )}

      {verifyingBondReturn && (
        <div className="cg-courier-card flex items-center gap-2.5 border-primary/30 text-xs font-semibold text-foreground">
          <Clock size={15} className="shrink-0 text-primary animate-pulse" />
          Verifying your Moolre Security Bond deposit…
        </div>
      )}

      {pendingBondRef && !verifyingBondReturn && (
        <div className="cg-courier-card flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="block text-[10.5px] text-muted-foreground">
              Pending Moolre deposit
            </span>
            <strong className="font-mono text-foreground">{pendingBondRef}</strong>
          </div>
          <button
            type="button"
            className="cg-courier-cta-sm"
            onClick={() => void onVerifyBondRef(pendingBondRef)}
          >
            Check deposit
          </button>
        </div>
      )}

      {/* Bond Deposit Action Card — only shows deposit controls once approved; never shows "Bond unlocks after Admin approval" when verified */}
      {isCourierAccount && isApprovedCourier && (
        <section className="cg-courier-card space-y-3" aria-label="Deposit security bond">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                <ShieldCheck size={16} />
              </span>
              <h3 className="text-[13px] font-extrabold text-foreground">
                {bondSatisfied
                  ? "Top up Security Bond"
                  : `Deposit Bond (${money(requiredBondPesewas)} min)`}
              </h3>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick bond amounts">
            {bondPresetsCedis.map((cedis) => {
              const isSelected = !bondCustomOpen && Number(bondAmountCedis) === cedis;
              return (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  key={cedis}
                  type="button"
                  disabled={submittingBond || verifyingBondReturn}
                  onClick={() => {
                    setBondCustomOpen(false);
                    onBondAmountCedisChange(cedis.toFixed(2));
                    if (bondPaymentError) setBondPaymentError(null);
                    void startBondCheckout(Math.round(cedis * 100));
                  }}
                  className={`cg-courier-chip-btn ${isSelected ? "is-active" : ""}`}
                >
                  GH¢{cedis}
                </motion.button>
              );
            })}
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              disabled={submittingBond || verifyingBondReturn}
              onClick={() => {
                setBondCustomOpen(true);
                if (bondPaymentError) setBondPaymentError(null);
                window.requestAnimationFrame(() => bondCustomInputRef.current?.focus());
              }}
              className={`cg-courier-chip-btn ${bondCustomOpen ? "is-active" : ""}`}
            >
              <Pencil size={11} />
              Custom
            </motion.button>
          </div>

          {bondCustomOpen && (
            <div className="grid gap-2.5 sm:grid-cols-[1fr_auto]">
              <div className="cg-courier-input-group">
                <span className="cg-courier-input-prefix" aria-hidden="true">
                  GH¢
                </span>
                <input
                  ref={bondCustomInputRef}
                  type="number"
                  inputMode="decimal"
                  min={bondSatisfied ? 1 : Math.max(1, bondOutstandingPesewas / 100)}
                  step="0.01"
                  aria-label="Custom Security Bond amount in Ghana cedis"
                  placeholder={
                    bondSatisfied ? "15.00" : `${(bondOutstandingPesewas / 100).toFixed(2)}`
                  }
                  value={bondAmountCedis}
                  onChange={(e) => {
                    onBondAmountCedisChange(e.target.value);
                    if (bondPaymentError) setBondPaymentError(null);
                  }}
                  className="cg-courier-input-field tabular-nums font-bold"
                />
              </div>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                className="primary-button min-h-[44px] justify-center"
                disabled={submittingBond || verifyingBondReturn}
                onClick={() =>
                  void startBondCheckout(Math.round(Number(bondAmountCedis || 0) * 100))
                }
              >
                {submittingBond
                  ? "Opening Moolre…"
                  : bondSatisfied
                    ? "Top up via Moolre"
                    : "Pay Bond via Moolre"}
              </motion.button>
            </div>
          )}

          {/* Custom Low-Bond Alert Threshold */}
          <div className="border-t border-border pt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-foreground">
                <BellRing size={13} className="text-primary" />
                Low-bond alert
              </span>
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[10.5px] font-bold text-primary tabular-nums">
                ≤ {money(activeAlertThresholdPesewas)}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Low bond alert level">
              {[500, 800, 1000].map((levelPesewas) => {
                const selected = !alertCustomOpen && activeAlertThresholdPesewas === levelPesewas;
                return (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    key={levelPesewas}
                    type="button"
                    disabled={savingAlertThreshold}
                    onClick={() => void saveAlertThreshold(levelPesewas)}
                    className={`cg-courier-chip-btn ${selected ? "is-active" : ""}`}
                  >
                    {money(levelPesewas)}
                  </motion.button>
                );
              })}
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                disabled={savingAlertThreshold}
                onClick={() => {
                  setAlertCustomOpen((prev) => !prev);
                  setCustomAlertCedis((activeAlertThresholdPesewas / 100).toFixed(2));
                }}
                className={`cg-courier-chip-btn ${alertCustomOpen ? "is-active" : ""}`}
              >
                <Pencil size={11} />
                Set level
              </motion.button>
            </div>
            {alertCustomOpen && (
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="cg-courier-input-group">
                  <span className="cg-courier-input-prefix" aria-hidden="true">
                    GH¢
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.50"
                    aria-label="Custom low bond alert level in Ghana cedis"
                    value={customAlertCedis}
                    onChange={(e) => setCustomAlertCedis(e.target.value)}
                    className="cg-courier-input-field tabular-nums font-bold"
                  />
                </div>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  disabled={savingAlertThreshold}
                  className="primary-button min-h-[40px] justify-center text-xs"
                  onClick={() =>
                    void saveAlertThreshold(Math.round(Number(customAlertCedis || 0) * 100))
                  }
                >
                  {savingAlertThreshold ? "Saving…" : "Save alert"}
                </motion.button>
              </div>
            )}
          </div>

          {bondPaymentError && (
            <div className="cg-payment-error-banner" role="alert">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <div>
                <strong>Bond payment didn&apos;t start</strong>
                <p className="mt-0.5">{bondPaymentError}</p>
              </div>
            </div>
          )}
        </section>
      )}

      {isCourierAccount && !isApprovedCourier && (
        <section className="cg-courier-card flex items-center gap-2.5 text-xs text-muted-foreground">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            <Lock size={15} />
          </span>
          <span>
            Unlocks after approval ·{" "}
            <strong className="text-foreground tabular-nums">{money(requiredBondPesewas)}</strong>{" "}
            base bond
          </span>
        </section>
      )}

      {/* Probation + Courier Credit Grid */}
      <div className="grid gap-3 md:grid-cols-2">
        <section className="cg-courier-card space-y-2.5" aria-label="Probation progress">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-foreground">
              <Award size={15} className="text-primary" />
              Probation tier
            </span>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-primary">
              {probationGraduated
                ? "Graduated"
                : `${probationCompletedDrops}/${probationLimitDrops} drops`}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${probationPct}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <div className="cg-courier-stat-tile">
              <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                Active slots
              </span>
              <strong className="mt-0.5 block text-sm font-extrabold tabular-nums text-foreground">
                {activeClaimedCount} / {effectiveMaxActiveRuns}
              </strong>
            </div>
            <div className="cg-courier-stat-tile">
              <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                COD cash cap
              </span>
              <strong className="mt-0.5 block text-sm font-extrabold tabular-nums text-foreground">
                {money(effectiveCodCapPesewas)}
              </strong>
            </div>
          </div>
        </section>

        <section className="cg-courier-card space-y-2.5" aria-label="Courier credit top-up">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-foreground">
              <Wallet size={15} className="text-primary" />
              Courier Credit
            </span>
            <span className="text-[11px] font-bold text-muted-foreground tabular-nums">
              Cap {money(RIDER_CREDIT_CAP_PESEWAS)}
            </span>
          </div>

          <div className="flex items-baseline justify-between">
            <strong className="text-xl font-extrabold text-foreground tabular-nums">
              {money(availablePesewas)}
            </strong>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {!canGoOnline && shortfallPesewas > 0
                ? `Shortfall ${money(shortfallPesewas)}`
                : `Total ${money(balancePesewas)}`}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Courier credit amounts">
            {[1000, 1500, 5000, 10000].map((amt) => (
              <button
                key={amt}
                type="button"
                className="cg-courier-chip-btn justify-center"
                disabled={submittingTopup}
                onClick={() => {
                  setCreditCustomOpen(false);
                  setCreditError(null);
                  void onTopUp(amt);
                }}
              >
                <Plus size={11} />
                {money(amt)}
              </button>
            ))}
            <button
              type="button"
              className={`cg-courier-chip-btn justify-center ${creditCustomOpen ? "is-active" : ""}`}
              disabled={submittingTopup}
              onClick={() => {
                setCreditCustomOpen((prev) => !prev);
                setCreditError(null);
                window.requestAnimationFrame(() => creditCustomInputRef.current?.focus());
              }}
            >
              <Pencil size={11} />
              Custom
            </button>
          </div>

          {creditCustomOpen && (
            <div className="space-y-2 pt-1">
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="cg-courier-input-group">
                  <span className="cg-courier-input-prefix" aria-hidden="true">
                    GH¢
                  </span>
                  <input
                    ref={creditCustomInputRef}
                    type="number"
                    inputMode="decimal"
                    min={RIDER_MIN_TOPUP_PESEWAS / 100}
                    step="0.01"
                    aria-label="Custom Courier Credit amount in Ghana cedis"
                    placeholder="e.g. 25.00"
                    value={customCreditCedis}
                    onChange={(e) => {
                      setCustomCreditCedis(e.target.value);
                      if (creditError) setCreditError(null);
                    }}
                    className="cg-courier-input-field tabular-nums font-bold"
                  />
                </div>
                <button
                  type="button"
                  disabled={submittingTopup}
                  className="primary-button min-h-[44px] justify-center"
                  onClick={() => void submitCustomCredit()}
                >
                  {submittingTopup ? "Opening Moolre…" : "Top up via Moolre"}
                </button>
              </div>
              {creditError && (
                <p className="text-[11px] font-semibold text-destructive" role="alert">
                  {creditError}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              className="text-[11px] font-bold text-primary hover:underline disabled:opacity-40"
              disabled={activeClaimedOrdersCount > 0 || availablePesewas < 200}
              onClick={async () => {
                const fee = refundFee(availablePesewas);
                const net = Math.max(0, availablePesewas - fee);
                const courierRow = user
                  ? await supabase.from("riders").select("id").eq("user_id", user.id).maybeSingle()
                  : { data: null, error: null };
                if (courierRow.error || !courierRow.data) {
                  toast.info(`Refund calculated: ${money(net)} net; live courier record required.`);
                  return;
                }
                const { error } = await supabase.from("rider_credit_refunds").insert({
                  rider_id: courierRow.data.id,
                  requested_pesewas: availablePesewas,
                  admin_fee_pesewas: fee,
                  net_pesewas: net,
                  status: "requested",
                });
                if (error) toast.error(error.message);
                else toast.success(`Refund request submitted: ${money(net)} net to MoMo.`);
              }}
            >
              {activeClaimedOrdersCount > 0
                ? "Refund locked (active run)"
                : `Request refund (fee ${money(refundFee(availablePesewas))})`}
            </button>
          </div>
        </section>
      </div>

      {/* Audit Logs jump tile */}
      {onOpenAuditLogs && (
        <button
          type="button"
          onClick={onOpenAuditLogs}
          className="cg-courier-card flex w-full items-center justify-between gap-3 text-left transition hover:border-primary/35"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
              <ReceiptText size={17} />
            </span>
            <span className="min-w-0">
              <strong className="block truncate text-[13px] font-bold text-foreground">
                Credit, Order &amp; Bond Audit Logs
              </strong>
              <span className="block truncate text-[11px] text-muted-foreground">
                Receipts, ledger deltas &amp; handover proofs
              </span>
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
        </button>
      )}
    </div>
  );
}
