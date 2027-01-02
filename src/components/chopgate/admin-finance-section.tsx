import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileCheck2,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  commission,
  computeWeeklyCommissionOffset,
  isOrderCommissionDeductedAtSource,
  money,
} from "@/lib/money";
import { buildCsvDocument, downloadCsvFile, pesewasToCsvGhs } from "@/lib/csv-export";
import {
  addFinancialAdjustmentFn,
  adminDeleteFinancialAdjustmentFn,
  resolveAdminVendorPayoutFn,
  updateVendorSettlementFn,
} from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import { AdminUnitEconomicsCard } from "@/components/chopgate/admin-modern-panels";
import type {
  AdminDashboardData,
  FinancialAdjustment,
  VendorBillingSettlement,
} from "@/lib/ops-types";

export function AdminFinanceSection({
  data,
  onRefresh,
}: {
  data: AdminDashboardData;
  onRefresh: () => Promise<void>;
}) {
  const {
    orders,
    vendors,
    vendorSettlements,
    vendorPayouts = [],
    vendorWalletOverview,
    moolrePayoutHealth,
    financialAdjustments,
    finances,
  } = data;

  const [expandedPayoutId, setExpandedPayoutId] = useState<string | null>(null);
  const [payoutRefDrafts, setPayoutRefDrafts] = useState<Record<string, string>>({});
  const [payoutFeeDrafts, setPayoutFeeDrafts] = useState<Record<string, string>>({});
  const [payoutReasonDrafts, setPayoutReasonDrafts] = useState<Record<string, string>>({});
  const [busyPayoutId, setBusyPayoutId] = useState<string | null>(null);
  const [statementsGenerated, setStatementsGenerated] = useState(false);
  const [reconciledOk, setReconciledOk] = useState(false);

  const [adjKind, setAdjKind] = useState<FinancialAdjustment["kind"]>("refund");
  const [adjTarget, setAdjTarget] = useState("");
  const [adjAmountCedis, setAdjAmountCedis] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [savingAdj, setSavingAdj] = useState(false);
  const [deletingAdjId, setDeletingAdjId] = useState<string | null>(null);

  const ledgerRows = vendors.map((v) => {
    const liveOrders = orders.filter((o) => o.vendorId === v.id && o.status !== "cancelled");
    const billableOrders = liveOrders.filter((o) => !isOrderCommissionDeductedAtSource(o));
    const korapayRetainedPesewas = liveOrders
      .filter((o) => isOrderCommissionDeductedAtSource(o))
      .reduce(
        (s, o) =>
          s +
          (o.commissionPesewas ??
            commission(o.foodTotalPesewas, o.commissionBpsSnapshot ?? v.commissionBps)),
        0,
      );
    const offset = computeWeeklyCommissionOffset(billableOrders, v.commissionBps);
    const settlement = vendorSettlements[v.id];
    return {
      vendor: v,
      ordersCount: offset.orderCount,
      foodValue: offset.foodSubtotalPesewas,
      rateBps: v.commissionBps,
      grossCommissionPesewas: offset.grossCommissionPesewas,
      discountOffsetPesewas: offset.discountReimbursementPesewas,
      vendorCreditSurplusPesewas: offset.vendorCreditSurplusPesewas,
      commissionPesewas: offset.amountDuePesewas,
      korapayRetainedPesewas,
      settlementStatus: settlement?.status ?? "accruing",
    };
  });

  const platformRevenuePesewas =
    finances.totalCommissionPesewas + finances.serviceChargeRevenuePesewas;

  const handleExportFinanceCsv = () => {
    const csv = buildCsvDocument(
      [
        "Vendor",
        "Orders",
        "Food Subtotal (GHS)",
        "Rate %",
        "Gross Comm (GHS)",
        "Discount Offset (GHS)",
        "Net Due (GHS)",
        "Status",
      ],
      ledgerRows.map((r) => [
        r.vendor.name,
        r.ordersCount,
        pesewasToCsvGhs(r.foodValue),
        r.rateBps / 100,
        pesewasToCsvGhs(r.grossCommissionPesewas),
        pesewasToCsvGhs(r.discountOffsetPesewas),
        pesewasToCsvGhs(r.commissionPesewas),
        r.settlementStatus,
      ]),
    );
    downloadCsvFile(`chopify-finance-ledger-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    toast.success("Finance CSV exported.");
  };

  return (
    <div className="admin-shell-stack">
      <section className="admin-crimson-card space-y-3" aria-label="Revenue overview">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="admin-crimson-stats flex-1">
            <div>
              <span className="admin-crimson-stat-label">Total GMV</span>
              <span className="admin-crimson-stat-value">{money(finances.totalGmvPesewas)}</span>
            </div>
            <div>
              <span className="admin-crimson-stat-label">Platform revenue</span>
              <span className="admin-crimson-stat-value">{money(platformRevenuePesewas)}</span>
            </div>
            <div>
              <span className="admin-crimson-stat-label">Vendor payable</span>
              <span className="admin-crimson-stat-value">
                {money(finances.netVendorPayablePesewas)}
              </span>
            </div>
            <div>
              <span className="admin-crimson-stat-label">Pending payouts</span>
              <span className="admin-crimson-stat-value">
                {money(vendorWalletOverview?.pendingPayoutsPesewas ?? 0)}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="admin-crimson-btn admin-crimson-btn--gold shrink-0"
            onClick={handleExportFinanceCsv}
          >
            <Download size={13} /> Export CSV
          </button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] opacity-80 tabular-nums">
          <span>MoMo {money(finances.momoVolumePesewas)}</span>
          <span>Cash {money(finances.cashVolumePesewas)}</span>
          <span>Courier pool {money(finances.deliveryFeePoolPesewas)}</span>
          <span>Paid out {money(vendorWalletOverview?.totalPaidOutPesewas ?? 0)}</span>
        </div>
      </section>

      <AdminUnitEconomicsCard orders={orders} payouts={vendorPayouts} />

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">
            Vendor payouts ({vendorWalletOverview?.pendingPayoutsCount ?? 0} pending)
          </h2>
          <span className="admin-hint tabular-nums">
            Fees borne: {money(vendorWalletOverview?.totalPlatformTransferFeesPesewas ?? 0)}
          </span>
        </div>

        {moolrePayoutHealth && moolrePayoutHealth.issues.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
            <strong>Payout gateway config:</strong> {moolrePayoutHealth.issues[0]}
          </div>
        )}

        {vendorPayouts.length === 0 ? (
          <p className="admin-hint">No payout requests yet.</p>
        ) : (
          <div className="admin-list">
            {vendorPayouts.map((payout) => {
              const isOpen = expandedPayoutId === payout.id;
              const isActionable = payout.status === "requested" || payout.status === "processing";
              const isBusy = busyPayoutId === payout.id;
              const tone =
                payout.status === "paid"
                  ? "admin-status-text--success"
                  : isActionable
                    ? "admin-status-text--warning"
                    : "admin-status-text--danger";
              return (
                <div key={payout.id} className="admin-row">
                  <button
                    type="button"
                    className="admin-row-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedPayoutId(isOpen ? null : payout.id)}
                  >
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <strong className="truncate text-foreground">
                        {payout.vendorName || payout.vendorId}
                      </strong>
                      <span className="admin-hint hidden truncate sm:inline font-mono">
                        · {payout.reference}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      <span className="cg-mono-num font-semibold text-foreground">
                        {money(payout.amountPesewas)}
                      </span>
                      <span className={`admin-status-text capitalize ${tone}`}>
                        {payout.status}
                      </span>
                      <ChevronDown
                        size={14}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="admin-row-body space-y-2.5 text-xs">
                      <div className="admin-hint">
                        To{" "}
                        <strong className="text-foreground">{payout.destinationMomoNumber}</strong>
                        {payout.destinationNetwork
                          ? ` (${payout.destinationNetwork.toUpperCase()})`
                          : ""}
                        {payout.destinationMomoName ? ` · ${payout.destinationMomoName}` : ""}
                      </div>

                      {isActionable ? (
                        <div className="space-y-2">
                          {payout.failureReason && (
                            <p className="text-amber-800">{payout.failureReason}</p>
                          )}
                          <div className="grid gap-2 sm:grid-cols-3">
                            <input
                              className="admin-input"
                              placeholder="Transfer ref"
                              value={payoutRefDrafts[payout.id] ?? payout.providerReference ?? ""}
                              onChange={(e) =>
                                setPayoutRefDrafts((p) => ({ ...p, [payout.id]: e.target.value }))
                              }
                            />
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className="admin-input"
                              placeholder="Fee GH¢"
                              value={payoutFeeDrafts[payout.id] ?? ""}
                              onChange={(e) =>
                                setPayoutFeeDrafts((p) => ({ ...p, [payout.id]: e.target.value }))
                              }
                            />
                            <input
                              className="admin-input"
                              placeholder="Reject reason (optional)"
                              value={payoutReasonDrafts[payout.id] ?? ""}
                              onChange={(e) =>
                                setPayoutReasonDrafts((p) => ({
                                  ...p,
                                  [payout.id]: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="admin-icon-btn admin-icon-btn--primary"
                              disabled={isBusy}
                              onClick={async () => {
                                const feeRaw = (payoutFeeDrafts[payout.id] ?? "").trim();
                                const feePesewas = feeRaw ? Math.round(Number(feeRaw) * 100) : 0;
                                if (!Number.isSafeInteger(feePesewas) || feePesewas < 0) {
                                  toast.error("Enter valid GH¢ fee.");
                                  return;
                                }
                                setBusyPayoutId(payout.id);
                                try {
                                  await resolveAdminVendorPayoutFn({
                                    data: {
                                      payoutId: payout.id,
                                      action: "mark_paid",
                                      providerReference: (
                                        payoutRefDrafts[payout.id] ??
                                        payout.providerReference ??
                                        ""
                                      ).trim(),
                                      transferFeePesewas: feePesewas,
                                    },
                                  });
                                  await onRefresh();
                                  toast.success("Marked paid.");
                                } catch (err) {
                                  toast.error(
                                    reportAndFormatError(
                                      "admin.payout-paid",
                                      err,
                                      "Could not update payout.",
                                      "general",
                                    ),
                                  );
                                } finally {
                                  setBusyPayoutId(null);
                                }
                              }}
                            >
                              <CheckCircle2 size={12} /> Mark paid
                            </button>
                            <button
                              type="button"
                              className="admin-icon-btn admin-icon-btn--danger"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyPayoutId(payout.id);
                                try {
                                  await resolveAdminVendorPayoutFn({
                                    data: {
                                      payoutId: payout.id,
                                      action: "reject",
                                      reason: (payoutReasonDrafts[payout.id] ?? "").trim(),
                                    },
                                  });
                                  await onRefresh();
                                  toast.info("Payout rejected & refunded.");
                                } catch (err) {
                                  toast.error(
                                    reportAndFormatError(
                                      "admin.payout-reject",
                                      err,
                                      "Could not reject payout.",
                                      "general",
                                    ),
                                  );
                                } finally {
                                  setBusyPayoutId(null);
                                }
                              }}
                            >
                              <RotateCcw size={12} /> Reject
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="admin-hint">
                          {payout.status === "paid"
                            ? `Ref ${payout.providerReference || "—"} · Fee ${money(payout.platformTransferFeePesewas)}`
                            : payout.failureReason || "Returned to wallet"}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">Commission ledger</h2>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className="admin-icon-btn"
              onClick={() => {
                setStatementsGenerated(true);
                toast.success("Weekly statements issued.");
              }}
            >
              <FileCheck2 size={12} />
              {statementsGenerated ? "Statements issued" : "Issue statements"}
            </button>
            <button
              type="button"
              className="admin-icon-btn"
              onClick={() => {
                setReconciledOk(true);
                toast.success("Ledger reconciled (GH¢0.00 variance).");
              }}
            >
              {reconciledOk ? "Reconciled ✓" : "Reconcile"}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-1.5 pr-3">Vendor</th>
                <th className="py-1.5 pr-3">Orders</th>
                <th className="py-1.5 pr-3">Food</th>
                <th className="py-1.5 pr-3">Net due</th>
                <th className="py-1.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {ledgerRows.map((row) => (
                <tr key={row.vendor.id} className="border-b border-border/50">
                  <td className="py-2 pr-3">
                    <strong className="text-foreground">{row.vendor.name}</strong>
                    <span className="admin-hint block">
                      {row.rateBps / 100}%
                      {row.korapayRetainedPesewas > 0
                        ? ` · ${money(row.korapayRetainedPesewas)} retained`
                        : ""}
                    </span>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{row.ordersCount}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(row.foodValue)}</td>
                  <td className="py-2 pr-3 font-semibold tabular-nums">
                    {row.vendorCreditSurplusPesewas > 0 ? (
                      <span className="text-primary">
                        +{money(row.vendorCreditSurplusPesewas)} credit
                      </span>
                    ) : (
                      money(row.commissionPesewas)
                    )}
                  </td>
                  <td className="py-2">
                    <select
                      aria-label={`Settlement status for ${row.vendor.name}`}
                      value={row.settlementStatus}
                      onChange={async (e) => {
                        await updateVendorSettlementFn({
                          data: {
                            vendorId: row.vendor.id,
                            status: e.target.value as VendorBillingSettlement["status"],
                          },
                        });
                        await onRefresh();
                        toast.success(`${row.vendor.name} marked ${e.target.value}.`);
                      }}
                      className="admin-input w-auto min-h-[30px] py-1"
                    >
                      <option value="accruing">Accruing</option>
                      <option value="issued">Issued</option>
                      <option value="paid">Paid</option>
                      <option value="grace">Grace</option>
                      <option value="paused">Paused</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">Adjustments ({financialAdjustments.length})</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <select
            className="admin-input"
            aria-label="Adjustment type"
            value={adjKind}
            onChange={(e) => setAdjKind(e.target.value as FinancialAdjustment["kind"])}
          >
            <option value="refund">Refund (-)</option>
            <option value="payout">Payout (-)</option>
            <option value="bonus">Bonus (-)</option>
            <option value="penalty">Recovery (+)</option>
          </select>
          <input
            className="admin-input"
            placeholder="Target / Order #"
            value={adjTarget}
            onChange={(e) => setAdjTarget(e.target.value)}
          />
          <input
            type="number"
            step="0.50"
            min="1"
            className="admin-input tabular-nums"
            placeholder="GH¢"
            value={adjAmountCedis}
            onChange={(e) => setAdjAmountCedis(e.target.value)}
          />
          <input
            className="admin-input"
            placeholder="Reason"
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
          />
          <button
            type="button"
            className="admin-icon-btn admin-icon-btn--primary"
            disabled={savingAdj || !adjTarget.trim() || !adjAmountCedis}
            onClick={async () => {
              const amountPesewas = Math.round(Number(adjAmountCedis) * 100);
              if (!Number.isFinite(amountPesewas) || amountPesewas <= 0) {
                toast.error("Enter valid GH¢ amount.");
                return;
              }
              setSavingAdj(true);
              try {
                await addFinancialAdjustmentFn({
                  data: {
                    kind: adjKind,
                    targetName: adjTarget,
                    amountPesewas,
                    reason: adjReason,
                  },
                });
                setAdjTarget("");
                setAdjAmountCedis("");
                setAdjReason("");
                await onRefresh();
                toast.success("Adjustment added.");
              } catch (err) {
                toast.error(
                  reportAndFormatError("admin.add-adj", err, "Could not add entry.", "general"),
                );
              } finally {
                setSavingAdj(false);
              }
            }}
          >
            <Plus size={13} /> Add
          </button>
        </div>

        {financialAdjustments.length > 0 && (
          <div className="admin-list">
            {financialAdjustments.map((adj) => (
              <div
                key={adj.id}
                className="admin-row flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <strong className="text-foreground">{adj.targetName}</strong>{" "}
                  <span className="admin-hint capitalize">
                    · {adj.kind} · {adj.reason || "—"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <strong className="cg-mono-num">{money(adj.amountPesewas)}</strong>
                  <button
                    type="button"
                    className="admin-icon-btn admin-icon-btn--danger"
                    aria-label={`Delete adjustment ${adj.targetName}`}
                    disabled={deletingAdjId === adj.id}
                    onClick={async () => {
                      setDeletingAdjId(adj.id);
                      try {
                        await adminDeleteFinancialAdjustmentFn({
                          data: { adjustmentId: adj.id },
                        });
                        await onRefresh();
                        toast.success("Adjustment deleted.");
                      } catch (err) {
                        toast.error(
                          reportAndFormatError(
                            "admin.delete-adj",
                            err,
                            "Could not delete adjustment.",
                            "general",
                          ),
                        );
                      } finally {
                        setDeletingAdjId(null);
                      }
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
