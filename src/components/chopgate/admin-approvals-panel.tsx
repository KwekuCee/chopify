import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Store,
  UserCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { manageCourierSecurityFn, updatePartnerManagementFn } from "@/lib/ops.functions";
import { useActionLock } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";
import {
  AdminEmptyState,
  AdminFilterTabs,
  AdminInitials,
  AdminPageHeader,
  AdminStatStrip,
  AdminStatusLabel,
  AdminSurface,
} from "@/components/chopgate/admin-ui";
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
  const [filter, setFilter] = useState<"all" | "couriers" | "vendors">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null);
  const [niaCheckedByCourier, setNiaCheckedByCourier] = useState<Record<string, boolean>>({});
  const [rejectTargetKey, setRejectTargetKey] = useState<string | null>(null);
  const [rejectReasonDraft, setRejectReasonDraft] = useState<string>("");

  const COURIER_REJECTION_PRESETS = [
    "ID verification issue",
    "Invalid or unreadable Ghana Card",
    "Unreachable phone or guarantor",
    "Incomplete vehicle details",
  ] as const;

  const VENDOR_REJECTION_PRESETS = [
    "ID verification issue",
    "Hygiene certificate unclear or expired",
    "Incomplete kitchen location details",
    "Unreachable kitchen contact number",
  ] as const;

  const pendingCouriers = useMemo(() => couriers.filter((c) => c.status === "pending"), [couriers]);
  const pendingVendors = useMemo(() => vendors.filter((v) => v.status === "pending"), [vendors]);
  const readyCouriers = pendingCouriers.filter((c) => c.livenessStatus === "verified").length;
  const totalPending = pendingCouriers.length + pendingVendors.length;
  const readyToApprove = readyCouriers + pendingVendors.length;

  const showCouriers = filter === "all" || filter === "couriers";
  const showVendors = filter === "all" || filter === "vendors";
  const visibleCount =
    (showCouriers ? pendingCouriers.length : 0) + (showVendors ? pendingVendors.length : 0);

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
    <div className="space-y-5">
      <AdminPageHeader
        title="Partner approvals"
        description="Verify Ghana Card identities, review hygiene certificates, and approve new couriers and kitchens before they go live."
      />

      <AdminStatStrip
        items={[
          {
            label: "Total pending",
            value: totalPending,
            detail: totalPending === 0 ? "Queue is clear" : "Awaiting admin decision",
            tone: totalPending > 0 ? "warning" : "success",
          },
          {
            label: "Couriers waiting",
            value: pendingCouriers.length,
            detail: `${readyCouriers} ID verified`,
          },
          {
            label: "Vendors waiting",
            value: pendingVendors.length,
            detail: "Kitchen onboarding requests",
          },
          {
            label: "Ready to approve",
            value: readyToApprove,
            detail: "Checks complete",
            tone: readyToApprove > 0 ? "success" : "default",
          },
        ]}
      />

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Review queue</h2>
            <p className="text-[11.5px] text-muted-foreground">
              Click any applicant to inspect verification documents and act.
            </p>
          </div>
          <AdminFilterTabs
            ariaLabel="Filter pending approvals"
            value={filter}
            onChange={setFilter}
            items={[
              { id: "all", label: "All", count: totalPending },
              { id: "couriers", label: "Couriers", count: pendingCouriers.length },
              { id: "vendors", label: "Vendors", count: pendingVendors.length },
            ]}
          />
        </div>

        {visibleCount === 0 ? (
          <AdminEmptyState
            icon={<UserCheck size={20} />}
            title={totalPending === 0 ? "All caught up" : "No applicants in this filter"}
            description={
              totalPending === 0
                ? "There are no pending courier or vendor applications waiting for review right now."
                : "Switch to All to see pending requests from other partner types."
            }
            action={
              totalPending > 0 && filter !== "all" ? (
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className="rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Show all requests
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {showCouriers &&
              pendingCouriers.map((c) => {
                const isOpen = expandedId === `c:${c.id}`;
                const isBusy = securityBusyCourierId === c.id;
                const liveOk = c.livenessStatus === "verified";
                const niaConfirmed = Boolean(niaCheckedByCourier[c.id]);
                const hasGhanaCard = Boolean(c.ghanaCardId && c.ghanaCardId !== "—");
                const isRejecting = rejectTargetKey === `c:${c.id}`;
                return (
                  <div key={c.id} className={isOpen ? "bg-muted/25" : ""}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedId(isOpen ? null : `c:${c.id}`)}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <AdminInitials name={c.fullName} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <strong className="truncate text-[13.5px] font-semibold text-foreground">
                              {c.fullName}
                            </strong>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                            <span>Courier</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{c.vehicleType}</span>
                            {c.phone ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{c.phone}</span>
                              </>
                            ) : null}
                            {c.preferredZone ? (
                              <>
                                <span className="hidden sm:inline" aria-hidden="true">
                                  ·
                                </span>
                                <span className="hidden truncate sm:inline">{c.preferredZone}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <AdminStatusLabel
                          label={liveOk ? "ID verified" : "NIA ID check"}
                          tone={liveOk ? "success" : "warning"}
                        />
                        <ChevronDown
                          size={15}
                          className={`text-muted-foreground transition-transform ${
                            isOpen ? "rotate-180" : ""
                          }`}
                        />
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-border/70 px-4 py-4 space-y-4 sm:px-5">
                        <div className="grid gap-4 sm:grid-cols-3 text-xs">
                          <div className="space-y-1">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              Ghana Card (NIA)
                            </span>
                            <div className="flex items-center gap-2">
                              <strong className="font-mono text-[13px] tracking-wide text-foreground select-all">
                                {c.ghanaCardId || "Not submitted"}
                              </strong>
                              {hasGhanaCard && (
                                <button
                                  type="button"
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-muted whitespace-nowrap shrink-0"
                                  onClick={() =>
                                    void copyValue(`id:${c.id}`, c.ghanaCardId, "Ghana Card ID")
                                  }
                                >
                                  {copiedIdKey === `id:${c.id}` ? (
                                    <Check size={11} className="text-emerald-600" />
                                  ) : (
                                    <Copy size={11} />
                                  )}
                                  {copiedIdKey === `id:${c.id}` ? "Copied" : "Copy"}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              Contact &amp; guarantor
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="tabular-nums text-foreground">
                                {c.phone || "No phone"}
                              </strong>
                              {c.phone && (
                                <a
                                  href={`tel:${c.phone}`}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-muted whitespace-nowrap shrink-0"
                                >
                                  <Phone size={11} /> Call
                                </a>
                              )}
                            </div>
                            <span className="block text-[11.5px] text-muted-foreground">
                              Guarantor: {c.guarantorName || "—"} ({c.guarantorPhone || "—"})
                            </span>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              Vehicle &amp; zone
                            </span>
                            <strong className="block capitalize text-foreground">
                              {c.vehicleType} ({c.plateNumber || "No plate"})
                            </strong>
                            <span className="block text-[11.5px] text-muted-foreground">
                              {c.preferredZone || "Any zone"} · Bond unlocks after approval
                            </span>
                          </div>
                        </div>

                        {!liveOk && (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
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
                                I verified this Ghana Card with NIA and briefed this courier
                              </span>
                            </label>
                            <button
                              type="button"
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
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
                              <ShieldCheck size={14} /> Mark NIA verified
                            </button>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                            <CheckCircle2 size={14} />
                            {actionLock.isBusy(`courier:${c.id}`)
                              ? "Approving…"
                              : "Approve courier"}
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-background px-4 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
                            disabled={actionLock.isBusy(`courier:${c.id}`)}
                            onClick={() => {
                              if (isRejecting) {
                                setRejectTargetKey(null);
                                setRejectReasonDraft("");
                              } else {
                                setRejectTargetKey(`c:${c.id}`);
                                setRejectReasonDraft("");
                              }
                            }}
                          >
                            <XCircle size={14} /> {isRejecting ? "Cancel" : "Reject"}
                          </button>
                        </div>

                        {isRejecting && (
                          <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-2.5 dark:border-red-900/50 dark:bg-red-950/20">
                            <p className="text-xs font-semibold text-red-800 dark:text-red-300">
                              Attach rejection reason (shown on the courier&apos;s dashboard)
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {COURIER_REJECTION_PRESETS.map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => setRejectReasonDraft(tag)}
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                    rejectReasonDraft === tag
                                      ? "border-red-600 bg-red-600 text-white"
                                      : "border-red-200 bg-background text-foreground hover:bg-red-100/60 dark:border-red-900/50"
                                  }`}
                                >
                                  {tag}
                                </button>
                              ))}
                            </div>
                            <textarea
                              rows={2}
                              maxLength={240}
                              value={rejectReasonDraft}
                              onChange={(e) => setRejectReasonDraft(e.target.value)}
                              placeholder="Explain why the registration was rejected (e.g. Ghana Card number doesn't match name)..."
                              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-red-500 focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
                                onClick={() => {
                                  setRejectTargetKey(null);
                                  setRejectReasonDraft("");
                                }}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                disabled={
                                  !rejectReasonDraft.trim() || actionLock.isBusy(`courier:${c.id}`)
                                }
                                onClick={() =>
                                  void actionLock.runLocked(`courier:${c.id}`, async () => {
                                    const reason = rejectReasonDraft.trim();
                                    if (!reason) {
                                      toast.error("Please enter or choose a rejection reason.");
                                      return;
                                    }
                                    try {
                                      await updatePartnerManagementFn({
                                        data: {
                                          partnerId: c.id,
                                          partnerKind: "courier",
                                          status: "suspended",
                                          rejectionReason: reason,
                                        },
                                      });
                                      setRejectTargetKey(null);
                                      setRejectReasonDraft("");
                                      await onRefresh();
                                      toast.warning(
                                        `${c.fullName} rejected with reason: "${reason}".`,
                                      );
                                    } catch (err) {
                                      toast.error(
                                        reportAndFormatError(
                                          "admin.reject-courier",
                                          err,
                                          "Could not reject courier.",
                                          "general",
                                        ),
                                      );
                                    }
                                  })
                                }
                              >
                                <XCircle size={13} /> Confirm rejection
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

            {showVendors &&
              pendingVendors.map((v) => {
                const isOpen = expandedId === `v:${v.id}`;
                const isRejecting = rejectTargetKey === `v:${v.id}`;
                return (
                  <div key={v.id} className={isOpen ? "bg-muted/25" : ""}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedId(isOpen ? null : `v:${v.id}`)}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <AdminInitials name={v.name} size="md" />
                        <div className="min-w-0">
                          <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                            {v.name}
                          </strong>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                            <span>Vendor</span>
                            <span aria-hidden="true">·</span>
                            <span>{v.cuisine || "Kitchen"}</span>
                            {v.phone ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{v.phone}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <AdminStatusLabel label="Pending review" tone="warning" />
                        <ChevronDown
                          size={15}
                          className={`text-muted-foreground transition-transform ${
                            isOpen ? "rotate-180" : ""
                          }`}
                        />
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-border/70 px-4 py-4 space-y-4 sm:px-5">
                        <div className="grid gap-4 sm:grid-cols-3 text-xs">
                          <div className="space-y-1">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              Owner &amp; contact
                            </span>
                            <strong className="block text-foreground">{v.ownerName || "—"}</strong>
                            <span className="flex items-center gap-1.5 text-muted-foreground">
                              <Mail size={11} />
                              {v.phone || "No phone"}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              Kitchen address
                            </span>
                            <span className="flex items-start gap-1.5 text-foreground">
                              <MapPin size={12} className="mt-0.5 shrink-0 text-muted-foreground" />
                              {v.shopAddress || "Not provided"}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              Hygiene certificate
                            </span>
                            <span className="flex items-center gap-1.5 font-mono text-foreground">
                              <Store size={12} className="text-muted-foreground" />
                              {v.hygieneCertNumber || "Not provided"}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                            disabled={actionLock.isBusy(`vendor:${v.id}`)}
                            onClick={() =>
                              void actionLock.runLocked(`vendor:${v.id}`, async () => {
                                try {
                                  await updatePartnerManagementFn({
                                    data: {
                                      partnerId: v.id,
                                      partnerKind: "vendor",
                                      status: "active",
                                    },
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
                            <CheckCircle2 size={14} />
                            {actionLock.isBusy(`vendor:${v.id}`) ? "Approving…" : "Approve vendor"}
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-background px-4 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
                            disabled={actionLock.isBusy(`vendor:${v.id}`)}
                            onClick={() => {
                              if (isRejecting) {
                                setRejectTargetKey(null);
                                setRejectReasonDraft("");
                              } else {
                                setRejectTargetKey(`v:${v.id}`);
                                setRejectReasonDraft("");
                              }
                            }}
                          >
                            <XCircle size={14} /> {isRejecting ? "Cancel" : "Reject"}
                          </button>
                          {v.phone ? (
                            <a
                              href={`tel:${v.phone}`}
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted whitespace-nowrap shrink-0"
                            >
                              <Phone size={13} /> Call owner
                            </a>
                          ) : null}
                        </div>

                        {isRejecting && (
                          <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-2.5 dark:border-red-900/50 dark:bg-red-950/20">
                            <p className="text-xs font-semibold text-red-800 dark:text-red-300">
                              Attach rejection reason (shown on the vendor&apos;s dashboard)
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {VENDOR_REJECTION_PRESETS.map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => setRejectReasonDraft(tag)}
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                    rejectReasonDraft === tag
                                      ? "border-red-600 bg-red-600 text-white"
                                      : "border-red-200 bg-background text-foreground hover:bg-red-100/60 dark:border-red-900/50"
                                  }`}
                                >
                                  {tag}
                                </button>
                              ))}
                            </div>
                            <textarea
                              rows={2}
                              maxLength={240}
                              value={rejectReasonDraft}
                              onChange={(e) => setRejectReasonDraft(e.target.value)}
                              placeholder="Explain why the kitchen registration was rejected (e.g. hygiene certificate missing)..."
                              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-red-500 focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
                                onClick={() => {
                                  setRejectTargetKey(null);
                                  setRejectReasonDraft("");
                                }}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                disabled={
                                  !rejectReasonDraft.trim() || actionLock.isBusy(`vendor:${v.id}`)
                                }
                                onClick={() =>
                                  void actionLock.runLocked(`vendor:${v.id}`, async () => {
                                    const reason = rejectReasonDraft.trim();
                                    if (!reason) {
                                      toast.error("Please enter or choose a rejection reason.");
                                      return;
                                    }
                                    try {
                                      await updatePartnerManagementFn({
                                        data: {
                                          partnerId: v.id,
                                          partnerKind: "vendor",
                                          status: "suspended",
                                          rejectionReason: reason,
                                        },
                                      });
                                      setRejectTargetKey(null);
                                      setRejectReasonDraft("");
                                      await onRefresh();
                                      toast.warning(`${v.name} rejected with reason: "${reason}".`);
                                    } catch (err) {
                                      toast.error(
                                        reportAndFormatError(
                                          "admin.reject-vendor",
                                          err,
                                          "Could not reject vendor.",
                                          "general",
                                        ),
                                      );
                                    }
                                  })
                                }
                              >
                                <XCircle size={13} /> Confirm rejection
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
      </AdminSurface>
    </div>
  );
}
