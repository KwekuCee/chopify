import { useState } from "react";
import { AlertTriangle, ChevronRight, FileText, ReceiptText, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { money, RIDER_CASH_CAP_PESEWAS, RIDER_CREDIT_CAP_PESEWAS, refundFee } from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import { beginCourierBondPaymentFn } from "@/lib/ops.functions";
import { isDownloadableBondDepositEntry, type CourierBondReceiptData } from "@/lib/bond-receipt";
import { createClientIdempotencyKey } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";
import type { CourierSecuritySnapshot } from "@/lib/ops-types";
import type { AccountProfile } from "@/lib/auth-types";
import type { User } from "@supabase/supabase-js";

export type CourierWalletPanelProps = {
  account: AccountProfile | null;
  user: User | null;
  sec: CourierSecuritySnapshot | undefined;
  isCourierAccount: boolean;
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

  return (
    <>
      <section className="checkout-section mb-4">
        <div className="section-heading">
          <h2>
            <ShieldCheck size={16} className="inline mr-1.5 text-primary" />
            Security Bond &amp; probation
          </h2>
          <span className="subtle-tag">{bondStatus.replaceAll("_", " ").toUpperCase()}</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
            <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Required
            </span>
            <b className="mt-1 block truncate text-[13px] font-extrabold text-foreground tabular-nums sm:text-base">
              {money(requiredBondPesewas)}
            </b>
            <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground sm:text-[10.5px]">
              {money(serviceChargePerDrop)}/drop fee
            </p>
          </div>

          <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
            <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Bond Held
            </span>
            <b className="mt-1 block truncate text-[13px] font-extrabold text-foreground tabular-nums sm:text-base">
              {money(bondPostedPesewas)}
            </b>
            <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground sm:text-[10.5px]">
              {sec?.securityBondReference
                ? `Ref ${sec.securityBondReference.slice(-6)}`
                : `Credit ${money(balancePesewas)}`}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-background p-2.5 sm:p-3">
            <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Probation
            </span>
            <b className="mt-1 block truncate text-[13px] font-extrabold text-foreground tabular-nums sm:text-base">
              {probationGraduated
                ? "Graduated"
                : `${probationCompletedDrops}/${probationLimitDrops} drops`}
            </b>
            <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground sm:text-[10.5px]">
              Cap {activeClaimedCount}/{effectiveMaxActiveRuns} · {money(effectiveCodCapPesewas)}
            </p>
          </div>
        </div>

        {canOpenLatestReceipt && (
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              className="outline-button min-h-[32px] px-2.5 text-xs"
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
              <FileText size={13} /> Latest Bond Receipt / PDF
            </button>
          </div>
        )}

        {verifyingBondReturn && (
          <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs font-semibold text-foreground">
            Verifying your Moolre Security Bond deposit…
          </div>
        )}

        {pendingBondRef && !verifyingBondReturn && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 p-3 text-xs">
            <span>
              Pending Moolre bond deposit <strong>{pendingBondRef}</strong>
            </span>
            <button
              type="button"
              className="ghost-button"
              onClick={() => void onVerifyBondRef(pendingBondRef)}
            >
              Check Moolre deposit
            </button>
          </div>
        )}

        {isCourierAccount && (
          <div className="mt-3 rounded-xl border border-border bg-background p-3.5 space-y-2.5">
            <strong className="block text-xs">
              {bondSatisfied
                ? "Top up Security Bond via Moolre"
                : "Pay Refundable Security Bond via Moolre"}
            </strong>
            <p className="small muted">
              {bondSatisfied
                ? `Held: ${money(bondPostedPesewas)} · Moolre`
                : `Due: ${money(bondOutstandingPesewas)} · Moolre`}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="number"
                min={bondSatisfied ? 1 : Math.max(1, bondOutstandingPesewas / 100)}
                step="0.01"
                aria-label="Security Bond amount in Ghana cedis"
                placeholder={`Amount GH¢ (min ${money(bondSatisfied ? 100 : bondOutstandingPesewas)})`}
                value={bondAmountCedis}
                onChange={(e) => {
                  onBondAmountCedisChange(e.target.value);
                  if (bondPaymentError) setBondPaymentError(null);
                }}
              />
              <button
                type="button"
                className="primary-button"
                disabled={submittingBond || verifyingBondReturn}
                onClick={async () => {
                  if (submittingBond) return;
                  const pesewas = Math.round(Number(bondAmountCedis || 0) * 100);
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
                      window.sessionStorage.setItem(
                        "chopify_pending_moolre_bond_ref",
                        checkout.reference,
                      );
                    } catch {
                      // ignore storage errors
                    }
                    onPendingBondRefChange(checkout.reference);
                    window.location.assign(checkout.checkoutUrl);
                  } catch (err) {
                    const msg = reportAndFormatError(
                      "courier-wallet.bond-payment",
                      err,
                      "We couldn't start your Moolre bond deposit right now. Please try again.",
                      "payment",
                    );
                    setBondPaymentError(msg);
                    onSubmittingBondChange(false);
                  }
                }}
              >
                {submittingBond
                  ? "Opening Moolre…"
                  : bondSatisfied
                    ? "Top up Security Bond (Moolre)"
                    : "Pay Security Bond (Moolre)"}
              </button>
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
          </div>
        )}
      </section>

      {lowBond && (
        <div className="preview-alert">
          <strong>Low Security Bond balance ({money(bondPostedPesewas)})</strong>
        </div>
      )}

      {!bondSatisfied && isCourierAccount && (
        <div className="preview-alert">
          <strong>
            Go Online disabled
            {!canGoOnline && shortfallPesewas > 0
              ? ` · Due ${money(bondOutstandingPesewas || requiredBondPesewas)}`
              : ""}
          </strong>
        </div>
      )}

      {canGoOnline && lowBalance && (
        <div className="preview-alert">
          <strong>Low Courier Credit ({money(availablePesewas)})</strong>
        </div>
      )}

      {overCashCap && (
        <div className="preview-alert">
          <strong>
            <AlertTriangle size={15} className="inline mr-1" />
            Cash cap exceeded ({money(RIDER_CASH_CAP_PESEWAS)})
          </strong>
        </div>
      )}

      <section className="checkout-section">
        <div className="section-heading">
          <h2>Courier Credit top-up &amp; refund</h2>
          <span className="subtle-tag">CAP {money(RIDER_CREDIT_CAP_PESEWAS)}</span>
        </div>
        <div className="ops-actions flex-wrap">
          {[1000, 1500, 5000, 10000].map((amt) => (
            <button
              key={amt}
              type="button"
              className="outline-button"
              disabled={submittingTopup}
              onClick={() => void onTopUp(amt)}
            >
              {submittingTopup ? "Opening Moolre…" : `+ Top up ${money(amt)}`}
            </button>
          ))}
          <button
            type="button"
            className="outline-button"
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
              ? "Refund blocked (run in progress)"
              : `Preview refund (fee ${money(refundFee(availablePesewas))})`}
          </button>
        </div>

        {onOpenAuditLogs && (
          <button
            type="button"
            onClick={onOpenAuditLogs}
            className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-left transition-colors hover:bg-muted/40"
          >
            <span className="flex items-center gap-2 min-w-0">
              <ReceiptText size={15} className="shrink-0 text-primary" />
              <span className="min-w-0">
                <strong className="block truncate text-[12px] font-semibold text-foreground">
                  Audit Logs in My Profile
                </strong>
                <span className="block truncate text-[10.5px] text-muted-foreground">
                  View credit audit, order audit &amp; top-up receipts
                </span>
              </span>
            </span>
            <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
          </button>
        )}
      </section>
    </>
  );
}
