import { Camera, CheckCircle2, CreditCard } from "lucide-react";
import { toast } from "sonner";
import { isCourierBondEligible, money } from "@/lib/money";
import { manageCourierSecurityFn, updatePartnerManagementFn } from "@/lib/ops.functions";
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
  const pendingCouriers = couriers.filter((c) => c.status === "pending");
  const pendingVendors = vendors.filter((v) => v.status === "pending");

  return (
    <section className="checkout-section">
      <div className="section-heading">
        <h2>Pending partner onboarding approvals</h2>
        <span className="subtle-tag">
          {pendingCouriers.length} COURIER · {pendingVendors.length} VENDOR
        </span>
      </div>
      <div className="space-y-3 mt-3">
        {pendingCouriers.map((c) => {
          const isBusy = securityBusyCourierId === c.id;
          const bondOk = isCourierBondEligible(
            c.securityBondStatus,
            c.securityBondPesewas,
            settings.courierRequiredBondPesewas,
            settings.serviceChargePesewas,
          );
          const idOk = Boolean(c.ghanaCardId);
          const liveOk = c.livenessStatus === "verified";
          return (
            <div className="ops-order space-y-3" key={c.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>
                      Courier: {c.fullName} ({c.phone || "No phone"})
                    </strong>
                    <span className={idOk ? "status-pill tone-ready" : "subtle-tag"}>
                      {idOk ? "ID OK" : "NO ID"}
                    </span>
                    <span className={liveOk ? "status-pill tone-ready" : "subtle-tag"}>
                      {liveOk ? "LIVENESS OK" : "LIVENESS PENDING"}
                    </span>
                    <span className={bondOk ? "status-pill tone-ready" : "subtle-tag"}>
                      {bondOk ? "BOND OK" : "BOND DUE"}
                    </span>
                  </div>
                  <p className="small muted">
                    {c.vehicleType} ({c.plateNumber || "No plate"}) · Ghana Card:{" "}
                    <strong>{c.ghanaCardId || "—"}</strong> · {c.preferredZone}
                  </p>
                  <p className="small muted">
                    Guarantor: {c.guarantorName || "—"} ({c.guarantorPhone || "—"}) · Bond:{" "}
                    <strong>{money(c.securityBondPesewas)}</strong>
                    {c.securityBondReference ? ` · Ref ${c.securityBondReference}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!liveOk && (
                    <button
                      type="button"
                      className="outline-button"
                      disabled={isBusy}
                      onClick={() =>
                        void onRunCourierSecurityAction(
                          { courierId: c.id, action: "verify_liveness" },
                          `${c.fullName} live identity check verified.`,
                        )
                      }
                    >
                      <Camera size={14} /> Verify ID
                    </button>
                  )}
                  <button
                    type="button"
                    className="outline-button"
                    disabled={isBusy}
                    onClick={() =>
                      void onRunCourierSecurityAction(
                        { courierId: c.id, action: "reject_liveness" },
                        `${c.fullName} asked to repeat the identity check.`,
                      )
                    }
                  >
                    Recheck
                  </button>
                  {!bondOk && (
                    <button
                      type="button"
                      className="outline-button"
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
                          `${c.fullName} Security Bond confirmed.`,
                        )
                      }
                    >
                      <CreditCard size={14} /> Confirm {money(settings.courierRequiredBondPesewas)}
                    </button>
                  )}
                  <button
                    type="button"
                    className="primary-button"
                    disabled={!liveOk || !bondOk}
                    onClick={async () => {
                      await updatePartnerManagementFn({
                        data: { partnerId: c.id, partnerKind: "courier", status: "active" },
                      });
                      await onRefresh();
                      toast.success(`${c.fullName} approved.`);
                    }}
                  >
                    <CheckCircle2 size={14} /> Approve
                  </button>
                  <button
                    type="button"
                    className="outline-button text-destructive"
                    onClick={async () => {
                      await updatePartnerManagementFn({
                        data: { partnerId: c.id, partnerKind: "courier", status: "suspended" },
                      });
                      await onRefresh();
                      toast.warning(`${c.fullName} suspended.`);
                    }}
                  >
                    Reject
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {pendingVendors.map((v) => {
          const hasLoc = Boolean(v.shopAddress);
          const hasCert = Boolean(v.hygieneCertNumber);
          return (
            <div className="ops-order flex flex-wrap items-center justify-between gap-3" key={v.id}>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>
                    Vendor: {v.name} ({v.phone || "No phone"})
                  </strong>
                  <span className={hasLoc ? "status-pill tone-ready" : "subtle-tag"}>
                    {hasLoc ? "LOC OK" : "NO LOC"}
                  </span>
                  <span className={hasCert ? "status-pill tone-ready" : "subtle-tag"}>
                    {hasCert ? "CERT OK" : "NO CERT"}
                  </span>
                </div>
                <p className="small muted">
                  {v.shopAddress || "No shop address"} · Cert: {v.hygieneCertNumber || "—"}
                </p>
              </div>
              <button
                type="button"
                className="primary-button"
                onClick={async () => {
                  await updatePartnerManagementFn({
                    data: { partnerId: v.id, partnerKind: "vendor", status: "active" },
                  });
                  await onRefresh();
                  toast.success(`${v.name} approved and live!`);
                }}
              >
                <CheckCircle2 size={14} /> Approve vendor
              </button>
            </div>
          );
        })}

        {pendingCouriers.length === 0 && pendingVendors.length === 0 && (
          <p className="small muted">No pending partner onboarding requests.</p>
        )}
      </div>
    </section>
  );
}
