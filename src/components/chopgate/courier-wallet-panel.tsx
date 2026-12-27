import { AlertTriangle, FileText, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  money,
  RIDER_CASH_CAP_PESEWAS,
  RIDER_CREDIT_CAP_PESEWAS,
  refundFee,
  type RiderLedgerEntry,
} from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import { beginCourierBondPaymentFn } from "@/lib/ops.functions";
import { isDownloadableBondDepositEntry, type CourierBondReceiptData } from "@/lib/bond-receipt";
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
  lowBond: boolean;
  canGoOnline: boolean;
  shortfallPesewas: number;
  lowBalance: boolean;
  overCashCap: boolean;
  availablePesewas: number;
  balancePesewas: number;
  submittingTopup: boolean;
  onTopUp: (amountPesewas: number) => Promise<void> | void;
  walletLedger: RiderLedgerEntry[];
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
    lowBond,
    canGoOnline,
    shortfallPesewas,
    lowBalance,
    overCashCap,
    availablePesewas,
    balancePesewas,
    submittingTopup,
    onTopUp,
    walletLedger,
  } = props;

  const vehicleSummary = [
    account?.courierProfile?.vehicleType || vehicleType,
    account?.courierProfile?.plateNumber || plateNumber,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <section className="checkout-section mb-4">
        <div className="section-heading">
          <h2>
            <ShieldCheck size={18} className="inline mr-2 text-primary" />
            Security Bond &amp; probation
          </h2>
          <span className="subtle-tag">{bondStatus.replaceAll("_", " ").toUpperCase()}</span>
        </div>

        <div className="metric-grid">
          <div className="metric-card">
            <span>Required Bond</span>
            <b className="tabular-nums">{money(requiredBondPesewas)}</b>
          </div>
          <div className="metric-card">
            <span>Your Bond Held</span>
            <b className="tabular-nums">{money(bondPostedPesewas)}</b>
            {sec?.securityBondReference && <p>Ref: {sec.securityBondReference}</p>}
            {(() => {
              const latestDeposit = (sec?.bondLedger ?? []).find(isDownloadableBondDepositEntry);
              if (!latestDeposit && !(bondPostedPesewas > 0 && sec?.securityBondReference)) {
                return null;
              }
              return (
                <button
                  type="button"
                  className="outline-button mt-2 min-h-[34px] px-2.5 text-xs"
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
                  <FileText size={13} /> Receipt / PDF
                </button>
              );
            })()}
          </div>
          <div className="metric-card">
            <span>Probation Progress</span>
            <b>
              {probationGraduated
                ? "GRADUATED"
                : `${probationCompletedDrops} / ${probationLimitDrops} drops`}
            </b>
            <p>
              Active batch cap: {activeClaimedCount}/{effectiveMaxActiveRuns} runs · COD cap{" "}
              {money(effectiveCodCapPesewas)}
            </p>
          </div>
        </div>

        {verifyingBondReturn && (
          <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs font-semibold text-foreground">
            Verifying your Moolre Security Bond deposit…
          </div>
        )}

        {pendingBondRef && !verifyingBondReturn && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 p-3.5 text-xs">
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
          <div className="mt-4 rounded-xl border border-border bg-background p-4 space-y-3">
            <strong className="text-xs block">
              {bondSatisfied
                ? "Top up Security Bond via Moolre"
                : "Pay Refundable Security Bond via Moolre"}
            </strong>
            <p className="small muted">
              {bondSatisfied
                ? `Held: ${money(bondPostedPesewas)} · Moolre`
                : `Due: ${money(bondOutstandingPesewas)} · Moolre`}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="number"
                min={bondSatisfied ? 1 : Math.max(1, bondOutstandingPesewas / 100)}
                step="0.01"
                aria-label="Security Bond amount in Ghana cedis"
                placeholder={`Amount GH¢ (min ${money(bondSatisfied ? 100 : bondOutstandingPesewas)})`}
                value={bondAmountCedis}
                onChange={(e) => onBondAmountCedisChange(e.target.value)}
              />
              <button
                type="button"
                className="primary-button"
                disabled={submittingBond || verifyingBondReturn}
                onClick={async () => {
                  onSubmittingBondChange(true);
                  try {
                    const pesewas = Math.round(Number(bondAmountCedis || 0) * 100);
                    const checkout = await beginCourierBondPaymentFn({
                      data: { amountPesewas: pesewas },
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
                    toast.error(
                      err instanceof Error ? err.message : "Could not start Moolre bond payment.",
                    );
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
          </div>
        )}

        {(sec?.bondLedger?.length ?? 0) > 0 && (
          <table className="ops-table mt-4">
            <thead>
              <tr>
                <th>Type</th>
                <th>Reference</th>
                <th>Amount</th>
                <th>Bond Held After</th>
                <th>Note</th>
                <th>Receipt</th>
              </tr>
            </thead>
            <tbody>
              {sec!.bondLedger.map((entry) => {
                const canDownloadReceipt = isDownloadableBondDepositEntry(entry);
                return (
                  <tr key={entry.id}>
                    <td className="uppercase text-xs">{entry.kind.replaceAll("_", " ")}</td>
                    <td>
                      <strong>{entry.reference}</strong>
                    </td>
                    <td className="tabular-nums">
                      {entry.amountPesewas >= 0 ? "+" : "-"}
                      {money(Math.abs(entry.amountPesewas))}
                    </td>
                    <td className="tabular-nums">
                      <strong>{money(entry.balanceAfterPesewas)}</strong>
                    </td>
                    <td className="text-xs muted">{entry.note}</td>
                    <td>
                      {canDownloadReceipt ? (
                        <button
                          type="button"
                          className="outline-button min-h-[32px] px-2.5 text-xs whitespace-nowrap"
                          aria-label={`Open receipt for ${entry.reference}`}
                          onClick={() =>
                            onOpenBondReceipt({
                              id: entry.id,
                              reference: entry.reference,
                              amountPesewas: entry.amountPesewas,
                              balanceAfterPesewas: entry.balanceAfterPesewas,
                              requiredBondPesewas,
                              serviceChargePerDropPesewas: serviceChargePerDrop,
                              note: entry.note,
                              createdAt: entry.createdAt,
                              courierName: account?.fullName || fullName || "Registered Courier",
                              courierPhone: account?.phone || phone || "",
                              ...(account?.email || email
                                ? { courierEmail: account?.email || email }
                                : {}),
                              ...(sec?.ghanaCardId || ghanaCardId
                                ? { ghanaCardId: sec?.ghanaCardId || ghanaCardId }
                                : {}),
                              ...(vehicleSummary ? { vehicleLabel: vehicleSummary } : {}),
                              paymentProvider: "Moolre",
                            })
                          }
                        >
                          <FileText size={13} /> Receipt / PDF
                        </button>
                      ) : (
                        <span className="text-xs muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
      </section>

      <section className="checkout-section">
        <div className="section-heading">
          <h2>Immutable Courier Credit ledger</h2>
          <span className="subtle-tag">APPEND-ONLY · BALANCE {money(balancePesewas)}</span>
        </div>
        <table className="ops-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Type</th>
              <th>Reference</th>
              <th>Reason</th>
              <th>Delta</th>
              <th>Balance after</th>
            </tr>
          </thead>
          <tbody>
            {walletLedger.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.createdAt}</td>
                <td>{entry.type}</td>
                <td>
                  <strong>{entry.referenceId}</strong>
                </td>
                <td>{entry.reason}</td>
                <td>
                  {entry.amountPesewas >= 0 ? "+" : "-"}
                  {money(Math.abs(entry.amountPesewas))}
                </td>
                <td>
                  <strong>{money(entry.balanceAfterPesewas)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
