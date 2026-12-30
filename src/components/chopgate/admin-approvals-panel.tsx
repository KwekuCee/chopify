import { useState } from "react";
import { Check, CheckCircle2, ChevronDown, Copy, Phone, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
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
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null);
  const [niaCheckedByCourier, setNiaCheckedByCourier] = useState<Record<string, boolean>>({});
  const pendingCouriers = couriers.filter((c) => c.status === "pending");
  const pendingVendors = vendors.filter((v) => v.status === "pending");
  const totalPending = pendingCouriers.length + pendingVendors.length;

  const copyValue = async (key: string, value: string, label: string) => {
    if (!value || value === "—") return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedIdKey(key);
      toast.success(`${label} copied: ${value}`);
      window.setTimeout(() => {
        setCopiedIdKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}. Select and copy manually.`);
    }
  };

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
            const liveOk = c.livenessStatus === "verified";
            const niaConfirmed = Boolean(niaCheckedByCourier[c.id]);
            const hasGhanaCard = Boolean(c.ghanaCardId && c.ghanaCardId !== "—");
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
                        liveOk ? "admin-status-text--success" : "admin-status-text--warning"
                      }`}
                    >
                      {liveOk ? "ID verified · Ready" : "NIA ID check"}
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
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div className="rounded-xl border border-border bg-background p-2.5 space-y-1">
                        <span className="admin-hint block">Ghana Card (NIA verification)</span>
                        <div className="flex items-center justify-between gap-2">
                          <strong className="font-mono text-[12px] tracking-wide text-foreground select-all">
                            {c.ghanaCardId || "Not submitted"}
                          </strong>
                          {hasGhanaCard && (
                            <button
                              type="button"
                              className="admin-icon-btn px-2 py-1 text-[11px]"
                              onClick={() =>
                                void copyValue(`id:${c.id}`, c.ghanaCardId, "Ghana Card ID")
                              }
                            >
                              {copiedIdKey === `id:${c.id}` ? (
                                <Check size={12} className="text-emerald-600" />
                              ) : (
                                <Copy size={12} />
                              )}
                              {copiedIdKey === `id:${c.id}` ? "Copied" : "Copy ID"}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="rounded-xl border border-border bg-background p-2.5 space-y-1">
                        <span className="admin-hint block">Contact &amp; Guarantor</span>
                        <div className="flex items-center justify-between gap-2">
                          <strong className="tabular-nums text-foreground">
                            {c.phone || "No phone"}
                          </strong>
                          {c.phone && (
                            <a
                              href={`tel:${c.phone}`}
                              className="admin-icon-btn px-2 py-1 text-[11px]"
                            >
                              <Phone size={11} /> Call
                            </a>
                          )}
                        </div>
                        <span className="admin-hint block truncate">
                          Guarantor: {c.guarantorName || "—"} ({c.guarantorPhone || "—"})
                        </span>
                      </div>

                      <div className="rounded-xl border border-border bg-background p-2.5 space-y-1">
                        <span className="admin-hint block">Vehicle &amp; Zone</span>
                        <strong className="capitalize">
                          {c.vehicleType} ({c.plateNumber || "—"})
                        </strong>
                        <span className="admin-hint block truncate">
                          {c.preferredZone} · Bond unlocks after approval
                        </span>
                      </div>
                    </div>

                    {!liveOk && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
                        <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded accent-[var(--primary)]"
                            checked={niaConfirmed}
                            onChange={(e) =>
                              setNiaCheckedByCourier((prev) => ({
                                ...prev,
                                [c.id]: e.target.checked,
                              }))
                            }
                          />
                          <span>
                            I copied &amp; verified this Ghana Card with NIA and briefed this
                            courier
                          </span>
                        </label>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          disabled={isBusy || !niaConfirmed}
                          onClick={() =>
                            void onRunCourierSecurityAction(
                              {
                                courierId: c.id,
                                action: "verify_liveness",
                                note: `NIA check & admin briefing completed for ${c.ghanaCardId || "courier"}.`,
                              },
                              `${c.fullName} Ghana Card verified.`,
                            )
                          }
                        >
                          <ShieldCheck size={13} /> Mark NIA Verified
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="admin-icon-btn admin-icon-btn--primary"
                        disabled={!liveOk || actionLock.isBusy(`courier:${c.id}`)}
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
                              toast.success(
                                `${c.fullName} approved. They can now deposit their Security Bond to start runs.`,
                              );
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
                        {actionLock.isBusy(`courier:${c.id}`) ? "Approving…" : "Approve courier"}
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
