import { useState } from "react";
import { Camera, CheckCircle2, ChevronDown, CreditCard } from "lucide-react";
import { toast } from "sonner";
import { isCourierBondEligible, money } from "@/lib/money";
import { manageCourierSecurityFn, updatePartnerManagementFn } from "@/lib/ops.functions";
import { useActionLock } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";
import type {
  OpsSettings,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
} from "@/lib/ops-types";

export function AdminPartnerApprovalsPanel({
  couriers,
  vendors,
  settings,
  securityBusyCourierId,
  onRunCourierSecurityAction,
  onRefresh,
}: {
  couriers: RegisteredDispatchCourier[];
  vendors: RegisteredVendorSummary[];
  settings: OpsSettings;
  securityBusyCourierId: string | null;
  onRunCourierSecurityAction: (
    payload: Parameters<typeof manageCourierSecurityFn>[0]["data"],
    successMessage: string,
  ) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const actionLock = useActionLock();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const pendingCouriers = couriers.filter((c) => c.status === "pending");
  const pendingVendors = vendors.filter((v) => v.status === "pending");
  const totalPending = pendingCouriers.length + pendingVendors.length;

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Pending approvals ({totalPending})</h2>
      </div>

      {totalPending === 0 ? (
        <p className="admin-hint">No pending partner requests.</p>
      ) : (
        <div className="admin-list">
          {pendingCouriers.map((c) => {
            const isOpen = expandedId === `c:${c.id}`;
            const isBusy = securityBusyCourierId === c.id;
            const bondOk = isCourierBondEligible(
              c.securityBondStatus,
              c.securityBondPesewas,
              settings.courierRequiredBondPesewas,
              settings.serviceChargePesewas,
            );
            const liveOk = c.livenessStatus === "verified";
            return (
              <div className="admin-row" key={c.id}>
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : `c:${c.id}`)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="truncate text-foreground">{c.fullName}</strong>
                    <span className="admin-hint shrink-0">Courier</span>
                    <span className="admin-hint hidden truncate sm:inline">
                      · {c.phone || "No phone"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span
                      className={`admin-status-text ${
                        liveOk && bondOk
                          ? "admin-status-text--success"
                          : "admin-status-text--warning"
                      }`}
                    >
                      {liveOk && bondOk ? "Ready" : !liveOk ? "ID pending" : "Bond due"}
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
                  <div className="admin-row-body space-y-3 text-xs">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div>
                        <span className="admin-hint block">Vehicle &amp; zone</span>
                        <strong>{c.vehicleType}</strong> ({c.plateNumber || "—"}) ·{" "}
                        {c.preferredZone}
                      </div>
                      <div>
                        <span className="admin-hint block">Ghana Card &amp; Guarantor</span>
                        <strong>{c.ghanaCardId || "—"}</strong> · {c.guarantorName || "—"} (
                        {c.guarantorPhone || "—"})
                      </div>
                      <div>
                        <span className="admin-hint block">Bond</span>
                        <strong className="tabular-nums">
                          {money(c.securityBondPesewas)}
                        </strong> / {money(settings.courierRequiredBondPesewas)}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!liveOk && (
                        <button
                          type="button"
                          className="admin-icon-btn"
                          disabled={isBusy}
                          onClick={() =>
                            void onRunCourierSecurityAction(
                              { courierId: c.id, action: "verify_liveness" },
                              `${c.fullName} ID verified.`,
                            )
                          }
                        >
                          <Camera size={13} /> Verify ID
                        </button>
                      )}
                      {!bondOk && (
                        <button
                          type="button"
                          className="admin-icon-btn"
                          disabled={isBusy}
                          onClick={() =>
                            void onRunCourierSecurityAction(
                              {
                                courierId: c.id,
                                action: "confirm_bond",
                                amountPesewas: settings.courierRequiredBondPesewas,
                                ...(c.securityBondReference
                                  ? { reference: c.securityBondReference }
                                  : {}),
                              },
                              `${c.fullName} bond confirmed.`,
                            )
                          }
                        >
                          <CreditCard size={13} /> Confirm{" "}
                          {money(settings.courierRequiredBondPesewas)}
                        </button>
                      )}
                      <button
                        type="button"
                        className="admin-icon-btn admin-icon-btn--primary"
                        disabled={!liveOk || !bondOk || actionLock.isBusy(`courier:${c.id}`)}
                        onClick={() =>
                          void actionLock.runLocked(`courier:${c.id}`, async () => {
                            try {
                              await updatePartnerManagementFn({
                                data: {
                                  partnerId: c.id,
                                  partnerKind: "courier",
                                  status: "active",
                                },
                              });
                              await onRefresh();
                              toast.success(`${c.fullName} approved.`);
                            } catch (err) {
                              toast.error(
                                reportAndFormatError(
                                  "admin.approve-courier",
                                  err,
                                  "Could not approve courier.",
                                  "general",
                                ),
                              );
                            }
                          })
                        }
                      >
                        <CheckCircle2 size={13} />
                        {actionLock.isBusy(`courier:${c.id}`) ? "Approving…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        className="admin-icon-btn admin-icon-btn--danger"
                        disabled={actionLock.isBusy(`courier:${c.id}`)}
                        onClick={() =>
                          void actionLock.runLocked(`courier:${c.id}`, async () => {
                            try {
                              await updatePartnerManagementFn({
                                data: {
                                  partnerId: c.id,
                                  partnerKind: "courier",
                                  status: "suspended",
                                },
                              });
                              await onRefresh();
                              toast.warning(`${c.fullName} suspended.`);
                            } catch (err) {
                              toast.error(
                                reportAndFormatError(
                                  "admin.reject-courier",
                                  err,
                                  "Could not update courier.",
                                  "general",
                                ),
                              );
                            }
                          })
                        }
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {pendingVendors.map((v) => {
            const isOpen = expandedId === `v:${v.id}`;
            return (
              <div className="admin-row" key={v.id}>
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : `v:${v.id}`)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="truncate text-foreground">{v.name}</strong>
                    <span className="admin-hint shrink-0">Vendor</span>
                    <span className="admin-hint hidden truncate sm:inline">
                      · {v.phone || "No phone"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className="admin-status-text admin-status-text--warning">Pending</span>
                    <ChevronDown
                      size={14}
                      className={`text-muted-foreground transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>

                {isOpen && (
                  <div className="admin-row-body flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div>
                        <span className="admin-hint">Address:</span>{" "}
                        {v.shopAddress || "Not provided"}
                      </div>
                      <div>
                        <span className="admin-hint">Cert:</span> {v.hygieneCertNumber || "—"}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="admin-icon-btn admin-icon-btn--primary"
                      disabled={actionLock.isBusy(`vendor:${v.id}`)}
                      onClick={() =>
                        void actionLock.runLocked(`vendor:${v.id}`, async () => {
                          try {
                            await updatePartnerManagementFn({
                              data: { partnerId: v.id, partnerKind: "vendor", status: "active" },
                            });
                            await onRefresh();
                            toast.success(`${v.name} approved.`);
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.approve-vendor",
                                err,
                                "Could not approve vendor.",
                                "general",
                              ),
                            );
                          }
                        })
                      }
                    >
                      <CheckCircle2 size={13} />
                      {actionLock.isBusy(`vendor:${v.id}`) ? "Approving…" : "Approve"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
