import { BellRing } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import { runBlueGateEscalationSweepAdminFn, updateAdminSettingsFn } from "@/lib/ops.functions";
import type { BlueGatePickupRecord, RegisteredDispatchCourier } from "@/lib/ops-types";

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
  return (
    <div className="space-y-3">
      <div className="section-heading mb-1">
        <h2>Blue Gate outside pickups (GH¢7.00 flat)</h2>
        <span className="subtle-tag tabular-nums">{blueGatePickups.length} BOOKINGS</span>
      </div>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/30 p-3">
        <label className="text-xs font-semibold text-foreground min-w-0 w-full sm:w-auto sm:min-w-[220px] flex-1">
          Named backup courier (7-min escalation)
          <select
            className="auth-text-input mt-1"
            value={backupCourierDraft}
            onChange={(e) => onBackupCourierDraftChange(e.target.value)}
          >
            <option value="">None selected</option>
            {couriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName} ({c.phone || "no phone"}){c.isOnSiteToday ? " · ON SITE" : ""}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="outline-button min-h-[40px] text-xs"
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
              toast.success(
                picked ? `Backup courier set to ${picked.fullName}.` : "Backup courier cleared.",
              );
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not save backup courier.");
            } finally {
              onSavingBackupCourierChange(false);
            }
          }}
        >
          {savingBackupCourier ? "Saving..." : "Save backup"}
        </button>
        <button
          type="button"
          className="primary-button min-h-[40px] text-xs"
          disabled={runningEscalationSweep}
          onClick={async () => {
            onRunningEscalationSweepChange(true);
            try {
              const res = await runBlueGateEscalationSweepAdminFn();
              await onRefresh();
              toast.success(
                `Checked deadlines: ${res.initialSent} alert(s), ${res.realertsSent} re-alert(s), ${res.backupsCalled} backup call(s).`,
              );
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not run deadline check.");
            } finally {
              onRunningEscalationSweepChange(false);
            }
          }}
        >
          <BellRing size={14} />
          {runningEscalationSweep ? "Checking..." : "Check deadlines"}
        </button>
      </div>
      {blueGatePickups.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3">Booking</th>
                <th className="py-2 pr-3">Item</th>
                <th className="py-2 pr-3">Outside rider</th>
                <th className="py-2 pr-3">ETA / Alert</th>
                <th className="py-2 pr-3">Assigned</th>
                <th className="py-2 pr-3">Fee</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {blueGatePickups.slice(0, 15).map((pickup) => {
                const resolvedBackupPhone =
                  backupCourierPhone ||
                  couriers.find((c) => c.id === pickup.backupEscalatedToCourierId)?.phone ||
                  "";
                return (
                  <tr key={pickup.id} className="border-b border-border/50">
                    <td className="py-2 pr-3 font-bold tabular-nums">{pickup.bookingNumber}</td>
                    <td className="py-2 pr-3">
                      {pickup.itemDescription}
                      <span className="block text-[11px] text-muted-foreground">
                        → {pickup.deliveryDestination}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      {pickup.outsideRiderName} ({pickup.outsideRiderPhone})
                    </td>
                    <td className="py-2 pr-3 space-y-0.5">
                      <span className="block tabular-nums font-medium">
                        ETA ~{pickup.outsideRiderEtaMinutes ?? 15}m
                      </span>
                      {pickup.backupAlertSentAt ? (
                        <span className="inline-flex flex-wrap items-center gap-1 text-[11px] font-semibold text-destructive">
                          7m backup called
                          {pickup.backupEscalatedToCourierName
                            ? `: ${pickup.backupEscalatedToCourierName}`
                            : ""}
                          {resolvedBackupPhone && (
                            <a
                              href={`tel:${resolvedBackupPhone}`}
                              className="text-primary font-bold ml-1"
                            >
                              Call
                            </a>
                          )}
                        </span>
                      ) : pickup.realertSentAt ? (
                        <span className="block text-[11px] font-semibold text-amber-700">
                          3m re-alert sent
                        </span>
                      ) : pickup.initialAlertSentAt ? (
                        <span className="block text-[11px] text-emerald-700">Alerted</span>
                      ) : pickup.alertScheduledAt ? (
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          Scheduled{" "}
                          {new Date(pickup.alertScheduledAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      ) : null}
                      {(pickup.releaseCount ?? 0) > 0 && (
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          Released ×{pickup.releaseCount}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3">{pickup.assignedCourierName || "Unclaimed"}</td>
                    <td className="py-2 pr-3 font-semibold tabular-nums">
                      {money(pickup.deliveryFeePesewas)}
                    </td>
                    <td className="py-2 capitalize">{pickup.status.replace("_", " ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
