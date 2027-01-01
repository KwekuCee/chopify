import { useState } from "react";
import { BellRing, Check, ChevronDown, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  adminManageBlueGatePickupFn,
  runBlueGateEscalationSweepAdminFn,
  updateAdminSettingsFn,
} from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import type {
  BlueGatePickupRecord,
  BlueGatePickupStatus,
  RegisteredDispatchCourier,
} from "@/lib/ops-types";

export function AdminBlueGatePanel({
  blueGatePickups,
  couriers,
  backupCourierDraft,
  onBackupCourierDraftChange,
  backupCourierPhone,
  savingBackupCourier,
  onSavingBackupCourierChange,
  runningEscalationSweep,
  onRunningEscalationSweepChange,
  onRefresh,
}: {
  blueGatePickups: BlueGatePickupRecord[];
  couriers: RegisteredDispatchCourier[];
  backupCourierDraft: string;
  onBackupCourierDraftChange: (v: string) => void;
  backupCourierPhone: string;
  savingBackupCourier: boolean;
  onSavingBackupCourierChange: (v: boolean) => void;
  runningEscalationSweep: boolean;
  onRunningEscalationSweepChange: (v: boolean) => void;
  onRefresh: () => Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  const [destDrafts, setDestDrafts] = useState<Record<string, string>>({});

  return (
    <div className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Blue Gate pickups ({blueGatePickups.length})</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="admin-input w-auto min-w-[170px]"
            aria-label="Backup courier"
            value={backupCourierDraft}
            onChange={(e) => onBackupCourierDraftChange(e.target.value)}
          >
            <option value="">Backup courier: None</option>
            {couriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName}
                {c.isOnSiteToday ? " · On site" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="admin-icon-btn"
            disabled={savingBackupCourier}
            onClick={async () => {
              const picked = couriers.find((c) => c.id === backupCourierDraft);
              onSavingBackupCourierChange(true);
              try {
                await updateAdminSettingsFn({
                  data: {
                    backupCourierId: picked?.id ?? "",
                    backupCourierName: picked?.fullName ?? "",
                    backupCourierPhone: picked?.phone ?? "",
                  },
                });
                await onRefresh();
                toast.success(picked ? `Backup set: ${picked.fullName}` : "Backup cleared.");
              } catch (err) {
                toast.error(
                  reportAndFormatError(
                    "admin.blue-gate-backup",
                    err,
                    "Could not save backup courier.",
                    "general",
                  ),
                );
              } finally {
                onSavingBackupCourierChange(false);
              }
            }}
          >
            {savingBackupCourier ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className="admin-icon-btn admin-icon-btn--primary"
            disabled={runningEscalationSweep}
            onClick={async () => {
              onRunningEscalationSweepChange(true);
              try {
                const res = await runBlueGateEscalationSweepAdminFn();
                await onRefresh();
                toast.success(
                  `Sweep: ${res.initialAlerts} alert, ${res.realerts} re-alert, ${res.backupEscalations} backup.`,
                );
              } catch (err) {
                toast.error(
                  reportAndFormatError(
                    "admin.blue-gate-sweep",
                    err,
                    "Could not check deadlines.",
                    "general",
                  ),
                );
              } finally {
                onRunningEscalationSweepChange(false);
              }
            }}
          >
            <BellRing size={13} />
            {runningEscalationSweep ? "Checking…" : "Sweep"}
          </button>
        </div>
      </div>

      {blueGatePickups.length > 0 && (
        <div className="admin-list">
          {blueGatePickups.slice(0, 20).map((pickup) => {
            const isOpen = expandedId === pickup.id;
            const isCancelled = pickup.status === "cancelled";
            const isBusy = busyId === pickup.id;
            const resolvedBackupPhone =
              backupCourierPhone ||
              couriers.find((c) => c.id === pickup.backupEscalatedToCourierId)?.phone ||
              "";
            const statusTone =
              pickup.status === "delivered"
                ? "admin-status-text--success"
                : pickup.status === "cancelled"
                  ? "admin-status-text--danger"
                  : "admin-status-text--warning";

            return (
              <div key={pickup.id} className="admin-row">
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : pickup.id)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="cg-mono-num shrink-0 text-foreground">
                      {pickup.bookingNumber}
                    </strong>
                    <span className="truncate font-medium text-foreground">
                      {pickup.itemDescription}
                    </span>
                    <span className="admin-hint hidden truncate sm:inline">
                      → {pickup.deliveryDestination}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className="cg-mono-num font-semibold text-foreground">
                      {money(pickup.deliveryFeePesewas)}
                    </span>
                    <span className={`admin-status-text capitalize ${statusTone}`}>
                      {pickup.status.replace("_", " ")}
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
                        <span className="admin-hint block">Outside rider</span>
                        <strong>{pickup.outsideRiderName}</strong> ({pickup.outsideRiderPhone})
                      </div>
                      <div>
                        <span className="admin-hint block">Customer · Destination</span>
                        <strong>{pickup.customerName}</strong> · {pickup.deliveryDestination}
                      </div>
                      <div>
                        <span className="admin-hint block">ETA / Escalation</span>
                        <span className="tabular-nums">
                          ~{pickup.outsideRiderEtaMinutes ?? 15}m
                        </span>
                        {pickup.backupAlertSentAt && resolvedBackupPhone && (
                          <a
                            href={`tel:${resolvedBackupPhone}`}
                            className="ml-2 font-semibold text-primary"
                          >
                            Call backup
                          </a>
                        )}
                      </div>
                    </div>

                    {isCancelled ? (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="admin-hint">Cancelled · final</span>
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--danger"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(pickup.id);
                            try {
                              await adminManageBlueGatePickupFn({
                                data: { pickupId: pickup.id, action: "delete" },
                              });
                              await onRefresh();
                              toast.success(`${pickup.bookingNumber} deleted.`);
                            } catch (err) {
                              toast.error(
                                reportAndFormatError(
                                  "admin.delete-blue-gate",
                                  err,
                                  "Could not delete pickup.",
                                  "general",
                                ),
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          <input
                            className="admin-input"
                            aria-label="Item description"
                            value={itemDrafts[pickup.id] ?? pickup.itemDescription}
                            onChange={(e) =>
                              setItemDrafts((prev) => ({ ...prev, [pickup.id]: e.target.value }))
                            }
                          />
                          <input
                            className="admin-input"
                            aria-label="Destination"
                            value={destDrafts[pickup.id] ?? pickup.deliveryDestination}
                            onChange={(e) =>
                              setDestDrafts((prev) => ({ ...prev, [pickup.id]: e.target.value }))
                            }
                          />
                          <select
                            className="admin-input"
                            aria-label={`Assign courier for ${pickup.bookingNumber}`}
                            value={pickup.assignedCourierId ?? ""}
                            disabled={isBusy}
                            onChange={async (e) => {
                              setBusyId(pickup.id);
                              try {
                                await adminManageBlueGatePickupFn({
                                  data: {
                                    pickupId: pickup.id,
                                    action: "update",
                                    assignedCourierId: e.target.value || null,
                                  },
                                });
                                await onRefresh();
                                toast.success("Courier updated.");
                              } catch (err) {
                                toast.error(
                                  reportAndFormatError(
                                    "admin.blue-gate-assign",
                                    err,
                                    "Could not assign courier.",
                                    "general",
                                  ),
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <option value="">Unclaimed</option>
                            {couriers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.fullName}
                              </option>
                            ))}
                          </select>
                          <select
                            className="admin-input"
                            aria-label={`Status for ${pickup.bookingNumber}`}
                            value={pickup.status}
                            disabled={isBusy}
                            onChange={async (e) => {
                              setBusyId(pickup.id);
                              try {
                                await adminManageBlueGatePickupFn({
                                  data: {
                                    pickupId: pickup.id,
                                    action: "update",
                                    status: e.target.value as BlueGatePickupStatus,
                                  },
                                });
                                await onRefresh();
                                toast.success("Status updated.");
                              } catch (err) {
                                toast.error(
                                  reportAndFormatError(
                                    "admin.blue-gate-status",
                                    err,
                                    "Could not update status.",
                                    "general",
                                  ),
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <option value="open">Open</option>
                            <option value="accepted">Accepted</option>
                            <option value="picked_up">Picked up</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--primary"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(pickup.id);
                              try {
                                await adminManageBlueGatePickupFn({
                                  data: {
                                    pickupId: pickup.id,
                                    action: "update",
                                    itemDescription: (
                                      itemDrafts[pickup.id] ?? pickup.itemDescription
                                    ).trim(),
                                    deliveryDestination: (
                                      destDrafts[pickup.id] ?? pickup.deliveryDestination
                                    ).trim(),
                                  },
                                });
                                await onRefresh();
                                toast.success("Pickup saved.");
                              } catch (err) {
                                toast.error(
                                  reportAndFormatError(
                                    "admin.blue-gate-save",
                                    err,
                                    "Could not save pickup.",
                                    "general",
                                  ),
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <Check size={12} /> Save edit
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--danger"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(pickup.id);
                              try {
                                await adminManageBlueGatePickupFn({
                                  data: { pickupId: pickup.id, action: "delete" },
                                });
                                await onRefresh();
                                toast.success(`${pickup.bookingNumber} deleted.`);
                              } catch (err) {
                                toast.error(
                                  reportAndFormatError(
                                    "admin.delete-blue-gate",
                                    err,
                                    "Could not delete pickup.",
                                    "general",
                                  ),
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
