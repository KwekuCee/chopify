import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Copy, Download, KeyRound, Plus, RotateCcw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { paginateItems } from "@/lib/portal-modernization";
import {
  checkMnotifySenderStatusFn,
  checkMnotifySmsBalanceFn,
  getAuthenticatedAdminQrSetupFn,
  getResendEmailStatusFn,
  rotateAuthenticatedAdminTotpFn,
  setAdminRecoveryPasscodeFn,
} from "@/lib/auth.functions";
import {
  adminDeleteIncidentFn,
  adminDeleteSupportTicketFn,
  createAdminIncidentFn,
  resetDemoOrdersFn,
  resolveAdminIncidentFn,
  reviewAccountDeletionFn,
  testMnotifySmsFn,
  testWasenderWhatsappFn,
  testWebPushFn,
  updateAdminSettingsFn,
  updateAdminSupportTicketFn,
} from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import type { AdminTotpStatus } from "@/lib/auth-types";
import type {
  AccountDeletionRequestRecord,
  AdminDashboardData,
  OpsIncident,
  SmsDispatchAlert,
  SupportTicketCategory,
  SupportTicketRecord,
  SupportTicketStatus,
} from "@/lib/ops-types";

/* -------------------------------- Incidents -------------------------------- */

export function AdminIncidentsSection({
  incidents,
  onRefresh,
}: {
  incidents: OpsIncident[];
  onRefresh: () => Promise<void>;
}) {
  const [category, setCategory] = useState("Delivery delay");
  const [summary, setSummary] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Incidents ({incidents.length})</h2>
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <select
          className="admin-input"
          aria-label="Incident category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="Delivery delay">Delivery delay</option>
          <option value="Missing item">Missing item</option>
          <option value="Food safety">Food safety</option>
          <option value="Payment dispute">Payment dispute</option>
        </select>
        <input
          className="admin-input sm:col-span-2"
          placeholder="Log incident..."
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
        <button
          type="button"
          className="admin-icon-btn admin-icon-btn--primary"
          disabled={!summary.trim()}
          onClick={async () => {
            try {
              await createAdminIncidentFn({ data: { category, summary } });
              setSummary("");
              await onRefresh();
              toast.success("Incident logged.");
            } catch (err) {
              toast.error(
                reportAndFormatError(
                  "admin.log-incident",
                  err,
                  "Could not log incident.",
                  "general",
                ),
              );
            }
          }}
        >
          <Plus size={13} /> Log
        </button>
      </div>

      {incidents.length > 0 && (
        <div className="admin-list">
          {incidents.map((inc) => {
            const tone =
              inc.status === "resolved"
                ? "admin-status-text--success"
                : inc.status === "investigating"
                  ? "admin-status-text--warning"
                  : "admin-status-text--danger";
            return (
              <div
                key={inc.id}
                className="admin-row flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <strong className="cg-mono-num text-foreground">{inc.ticket}</strong>{" "}
                  <span className="font-medium text-foreground">{inc.category}</span>{" "}
                  <span className="admin-hint">· {inc.summary}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`admin-status-text capitalize mr-1 ${tone}`}>{inc.status}</span>
                  {inc.status === "open" && (
                    <button
                      type="button"
                      className="admin-icon-btn"
                      disabled={busyId === inc.id}
                      onClick={async () => {
                        setBusyId(inc.id);
                        try {
                          await resolveAdminIncidentFn({
                            data: { incidentId: inc.id, status: "investigating" },
                          });
                          await onRefresh();
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      Investigate
                    </button>
                  )}
                  {inc.status !== "resolved" && (
                    <button
                      type="button"
                      className="admin-icon-btn admin-icon-btn--primary"
                      disabled={busyId === inc.id}
                      onClick={async () => {
                        setBusyId(inc.id);
                        try {
                          await resolveAdminIncidentFn({
                            data: { incidentId: inc.id, status: "resolved" },
                          });
                          await onRefresh();
                          toast.success(`${inc.ticket} resolved.`);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      Resolve
                    </button>
                  )}
                  <button
                    type="button"
                    className="admin-icon-btn admin-icon-btn--danger"
                    aria-label={`Delete incident ${inc.ticket}`}
                    disabled={busyId === inc.id}
                    onClick={async () => {
                      setBusyId(inc.id);
                      try {
                        await adminDeleteIncidentFn({ data: { incidentId: inc.id } });
                        await onRefresh();
                        toast.success("Incident deleted.");
                      } catch (err) {
                        toast.error(
                          reportAndFormatError(
                            "admin.delete-incident",
                            err,
                            "Could not delete incident.",
                            "general",
                          ),
                        );
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* -------------------------------- Tickets -------------------------------- */

export function AdminTicketsSection({
  tickets,
  onRefresh,
}: {
  tickets: SupportTicketRecord[];
  onRefresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<"all" | SupportTicketCategory>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusDraft, setStatusDraft] = useState<Record<string, SupportTicketStatus>>({});
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = tickets.filter((t) => filter === "all" || t.category === filter);

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Tickets ({filtered.length})</h2>
        <div className="admin-seg-group">
          {(["all", "customer", "vendor", "courier", "payment", "general"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`admin-seg-btn capitalize ${filter === cat ? "admin-seg-btn--active" : ""}`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="admin-hint">No support tickets.</p>
      ) : (
        <div className="admin-list">
          {filtered.map((t) => {
            const isOpen = expandedId === t.id;
            const draftSt = statusDraft[t.id] ?? t.status;
            const draftNt = notesDraft[t.id] ?? t.adminNotes;
            const tone =
              t.status === "resolved" || t.status === "closed"
                ? "admin-status-text--success"
                : t.status === "in_progress"
                  ? "admin-status-text--warning"
                  : "admin-status-text--danger";

            return (
              <div key={t.id} className="admin-row">
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : t.id)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="cg-mono-num shrink-0 text-foreground">
                      {t.ticketNumber}
                    </strong>
                    <span className="truncate font-medium text-foreground">{t.subject}</span>
                    <span className="admin-hint hidden truncate sm:inline capitalize">
                      · {t.category}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className={`admin-status-text capitalize ${tone}`}>
                      {t.status.replace("_", " ")}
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
                      {t.senderName || "Guest"} · {t.senderEmail}
                      {t.senderPhone ? ` · ${t.senderPhone}` : ""}
                      {t.orderNumber ? ` · #${t.orderNumber}` : ""}
                    </div>
                    <p className="whitespace-pre-line rounded-lg border border-border/70 bg-card p-2.5 text-foreground">
                      {t.message}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <select
                        className="admin-input w-auto"
                        value={draftSt}
                        onChange={(e) =>
                          setStatusDraft((p) => ({
                            ...p,
                            [t.id]: e.target.value as SupportTicketStatus,
                          }))
                        }
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In progress</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                      </select>
                      <input
                        className="admin-input flex-1 min-w-[180px]"
                        placeholder="Admin note..."
                        value={draftNt}
                        onChange={(e) => setNotesDraft((p) => ({ ...p, [t.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="admin-icon-btn admin-icon-btn--primary"
                        disabled={busyId === t.id}
                        onClick={async () => {
                          setBusyId(t.id);
                          try {
                            await updateAdminSupportTicketFn({
                              data: { ticketId: t.id, status: draftSt, adminNotes: draftNt },
                            });
                            await onRefresh();
                            toast.success(`${t.ticketNumber} saved.`);
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.save-ticket",
                                err,
                                "Could not save ticket.",
                                "general",
                              ),
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="admin-icon-btn admin-icon-btn--danger"
                        aria-label={`Delete ticket ${t.ticketNumber}`}
                        disabled={busyId === t.id}
                        onClick={async () => {
                          setBusyId(t.id);
                          try {
                            await adminDeleteSupportTicketFn({ data: { ticketId: t.id } });
                            await onRefresh();
                            toast.success("Ticket deleted.");
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.delete-ticket",
                                err,
                                "Could not delete ticket.",
                                "general",
                              ),
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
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

/* -------------------------------- Account Deletions -------------------------------- */

export function AdminDeletionsSection({
  requests,
  onRefresh,
}: {
  requests: AccountDeletionRequestRecord[];
  onRefresh: () => Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Account deletions ({requests.length})</h2>
      </div>
      {requests.length === 0 ? (
        <p className="admin-hint">No deletion requests.</p>
      ) : (
        <div className="admin-list">
          {requests.map((req) => {
            const isOpen = expandedId === req.id;
            const draftNotes = notesDraft[req.id] ?? req.adminNotes;
            const tone =
              req.status === "approved"
                ? "admin-status-text--success"
                : req.status === "pending"
                  ? "admin-status-text--warning"
                  : "admin-status-text--neutral";
            return (
              <div key={req.id} className="admin-row">
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : req.id)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="truncate text-foreground">{req.userFullName}</strong>
                    <span className="admin-hint capitalize">{req.role}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className={`admin-status-text capitalize ${tone}`}>{req.status}</span>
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
                      {req.userPhone || "—"} · {req.userEmail || "—"}
                    </div>
                    <p className="text-foreground">{req.reason}</p>
                    {req.status === "pending" ? (
                      <div className="flex flex-wrap gap-2">
                        <input
                          className="admin-input flex-1 min-w-[160px]"
                          placeholder="Review note..."
                          value={draftNotes}
                          onChange={(e) =>
                            setNotesDraft((p) => ({ ...p, [req.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--danger"
                          disabled={busyId === req.id}
                          onClick={async () => {
                            setBusyId(req.id);
                            try {
                              await reviewAccountDeletionFn({
                                data: {
                                  requestId: req.id,
                                  decision: "approved",
                                  adminNotes: draftNotes,
                                },
                              });
                              await onRefresh();
                              toast.success("Deletion approved.");
                            } catch (err) {
                              toast.error(
                                reportAndFormatError(
                                  "admin.approve-deletion",
                                  err,
                                  "Could not approve.",
                                  "general",
                                ),
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          <Trash2 size={12} /> Approve
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          disabled={busyId === req.id}
                          onClick={async () => {
                            setBusyId(req.id);
                            try {
                              await reviewAccountDeletionFn({
                                data: {
                                  requestId: req.id,
                                  decision: "rejected",
                                  adminNotes: draftNotes,
                                },
                              });
                              await onRefresh();
                              toast.info("Request rejected.");
                            } catch (err) {
                              toast.error(
                                reportAndFormatError(
                                  "admin.reject-deletion",
                                  err,
                                  "Could not reject.",
                                  "general",
                                ),
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      req.adminNotes && <span className="admin-hint">{req.adminNotes}</span>
                    )}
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

/* -------------------------------- Audit Trail -------------------------------- */

export function AdminAuditSection({ data }: { data: AdminDashboardData }) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);

  const filtered = data.auditLog.filter(
    (entry) =>
      !filter ||
      `${entry.orderNumber} ${entry.actor} ${entry.event} ${entry.reason}`
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const paginated = paginateItems(filtered, page, 10);

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Audit log ({filtered.length})</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="admin-input w-48 sm:w-64"
            placeholder="Filter events..."
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          />
          <button
            type="button"
            className="admin-icon-btn"
            onClick={() => {
              const csv =
                "metric,value\norders," +
                data.finances.totalOrders +
                "\nongoing_orders," +
                data.finances.ongoingOrders +
                "\ngmv_pesewas," +
                data.finances.totalGmvPesewas +
                "\ncommission_pesewas," +
                data.finances.totalCommissionPesewas +
                "\nsms_alerts_sent," +
                data.smsAlerts.length;
              const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
              const link = document.createElement("a");
              link.href = url;
              link.download = "chopify-kpi.csv";
              link.click();
              URL.revokeObjectURL(url);
              toast.success("KPI CSV exported.");
            }}
          >
            <Download size={12} /> CSV
          </button>
        </div>
      </div>

      {paginated.totalItems === 0 ? (
        <p className="admin-hint">No audit entries.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-1.5 pr-3">Time</th>
                  <th className="py-1.5 pr-3">Actor</th>
                  <th className="py-1.5 pr-3">Ref</th>
                  <th className="py-1.5 pr-3">Event</th>
                  <th className="py-1.5">Detail</th>
                </tr>
              </thead>
              <tbody>
                {paginated.items.map((entry) => (
                  <tr key={entry.id} className="border-b border-border/50">
                    <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap admin-hint">
                      {entry.timestamp}
                    </td>
                    <td className="py-1.5 pr-3">{entry.actor}</td>
                    <td className="py-1.5 pr-3 font-mono font-semibold">{entry.orderNumber}</td>
                    <td className="py-1.5 pr-3">{entry.event}</td>
                    <td className="py-1.5 admin-hint">{entry.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-2.5 text-xs">
            <span className="admin-hint tabular-nums">
              {paginated.startIndex}–{paginated.endIndex} of {paginated.totalItems}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="admin-icon-btn"
                disabled={paginated.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <span className="cg-mono-num text-xs font-semibold">
                {paginated.page}/{paginated.totalPages}
              </span>
              <button
                type="button"
                className="admin-icon-btn"
                disabled={paginated.page >= paginated.totalPages}
                onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/* -------------------------------- Settings -------------------------------- */

export function AdminSettingsSection({
  data,
  onRefresh,
}: {
  data: AdminDashboardData;
  onRefresh: () => Promise<void>;
}) {
  const {
    settings,
    webPush,
    whatsappWebhookUrl = "https://chopify.shop/api/wasender/webhook",
  } = data;

  const { data: resendStatus } = useQuery({
    queryKey: ["admin-resend-status"],
    queryFn: () => getResendEmailStatusFn(),
    staleTime: 30_000,
  });

  const [cutoff, setCutoff] = useState(settings.cutoffLabel);
  const [handover, setHandover] = useState(settings.handoverLabel);
  const [deliveryFee, setDeliveryFee] = useState((settings.deliveryFeePesewas / 100).toFixed(2));
  const [serviceCharge, setServiceCharge] = useState(
    (settings.serviceChargePesewas / 100).toFixed(2),
  );
  const [courierCommissionPct, setCourierCommissionPct] = useState(
    ((settings.courierCommissionBps ?? 2000) / 100).toFixed(1),
  );
  const [defaultVendorCommissionPct, setDefaultVendorCommissionPct] = useState(
    ((settings.defaultVendorCommissionBps ?? 800) / 100).toFixed(1),
  );
  const [footBreakFee, setFootBreakFee] = useState(
    ((settings.footCourierBreakFeePesewas ?? 500) / 100).toFixed(2),
  );
  const [footOffBreakFee, setFootOffBreakFee] = useState(
    ((settings.footCourierOffBreakFeePesewas ?? 700) / 100).toFixed(2),
  );
  const [outsideDeliveryFee, setOutsideDeliveryFee] = useState(
    ((settings.outsideDeliveryFeePesewas ?? 2000) / 100).toFixed(2),
  );
  const [eodUnlockHour, setEodUnlockHour] = useState(
    String(settings.eodWithdrawalUnlockHourGhana ?? 18),
  );
  const [minCredit, setMinCredit] = useState((settings.courierMinCreditPesewas / 100).toFixed(2));
  const [cashCap, setCashCap] = useState((settings.courierCashCapPesewas / 100).toFixed(2));
  const [requiredBond, setRequiredBond] = useState(
    (settings.courierRequiredBondPesewas / 100).toFixed(2),
  );
  const [probationDrops, setProbationDrops] = useState(String(settings.courierProbationDropsLimit));
  const [probationMaxOrders, setProbationMaxOrders] = useState(
    String(settings.courierProbationMaxOrdersPerRun),
  );
  const [probationCodCap, setProbationCodCap] = useState(
    (settings.courierProbationCodCapPesewas / 100).toFixed(2),
  );
  const [senderId, setSenderId] = useState(settings.notifySenderId);
  const [maintenanceBanner, setMaintenanceBanner] = useState(settings.maintenanceBanner);
  const [adminEmail, setAdminEmail] = useState(settings.adminNotificationEmail);
  const [adminPhone, setAdminPhone] = useState(settings.adminNotificationPhone);
  const [savingSettings, setSavingSettings] = useState(false);

  // Live messaging tests
  const [smsPhone, setSmsPhone] = useState("");
  const [smsMsg, setSmsMsg] = useState("");
  const [testingSms, setTestingSms] = useState(false);
  const [lastSms, setLastSms] = useState<SmsDispatchAlert | null>(null);
  const [balanceText, setBalanceText] = useState("");

  const [waPhone, setWaPhone] = useState("");
  const [waMsg, setWaMsg] = useState("");
  const [testingWa, setTestingWa] = useState(false);

  const [pushAudience, setPushAudience] = useState<
    "self" | "all" | "customer" | "vendor" | "courier" | "admin"
  >("self");
  const [pushTitle, setPushTitle] = useState("");
  const [pushMsg, setPushMsg] = useState("");
  const [testingPush, setTestingPush] = useState(false);

  // 2FA QR
  const [adminQrData, setAdminQrData] = useState<AdminTotpStatus | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [recoveryPasscode, setRecoveryPasscode] = useState("");
  const [savingPasscode, setSavingPasscode] = useState(false);

  return (
    <div className="admin-shell-stack">
      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">Fees &amp; limits</h2>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          <label className="space-y-1">
            <span className="admin-hint">Cut-off time</span>
            <input
              className="admin-input"
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Handover time</span>
            <input
              className="admin-input"
              value={handover}
              onChange={(e) => setHandover(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Campus break delivery fee (GH¢)</span>
            <input
              type="number"
              step="0.50"
              className="admin-input tabular-nums"
              value={deliveryFee}
              onChange={(e) => setDeliveryFee(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Courier commission (%)</span>
            <input
              type="number"
              step="0.5"
              min="0"
              max="50"
              className="admin-input tabular-nums"
              value={courierCommissionPct}
              onChange={(e) => setCourierCommissionPct(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Default vendor commission (%)</span>
            <input
              type="number"
              step="0.5"
              min="0"
              max="30"
              className="admin-input tabular-nums"
              value={defaultVendorCommissionPct}
              onChange={(e) => setDefaultVendorCommissionPct(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Outside / 2-Tier delivery fee (GH¢)</span>
            <input
              type="number"
              step="1"
              className="admin-input tabular-nums"
              value={outsideDeliveryFee}
              onChange={(e) => setOutsideDeliveryFee(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">On-foot break fee (GH¢)</span>
            <input
              type="number"
              step="0.50"
              className="admin-input tabular-nums"
              value={footBreakFee}
              onChange={(e) => setFootBreakFee(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">On-foot off-break fee (GH¢)</span>
            <input
              type="number"
              step="0.50"
              className="admin-input tabular-nums"
              value={footOffBreakFee}
              onChange={(e) => setFootOffBreakFee(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">EOD payout unlock hour (GMT 0–23)</span>
            <input
              type="number"
              min="0"
              max="23"
              className="admin-input tabular-nums"
              value={eodUnlockHour}
              onChange={(e) => setEodUnlockHour(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Legacy COD service charge (GH¢)</span>
            <input
              type="number"
              step="0.50"
              className="admin-input tabular-nums"
              value={serviceCharge}
              onChange={(e) => setServiceCharge(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Min courier credit (GH¢)</span>
            <input
              type="number"
              className="admin-input tabular-nums"
              value={minCredit}
              onChange={(e) => setMinCredit(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Courier cash cap (GH¢)</span>
            <input
              type="number"
              className="admin-input tabular-nums"
              value={cashCap}
              onChange={(e) => setCashCap(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Security bond (GH¢)</span>
            <input
              type="number"
              className="admin-input tabular-nums"
              value={requiredBond}
              onChange={(e) => setRequiredBond(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Probation drops</span>
            <input
              type="number"
              className="admin-input tabular-nums"
              value={probationDrops}
              onChange={(e) => setProbationDrops(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Probation max runs</span>
            <input
              type="number"
              className="admin-input tabular-nums"
              value={probationMaxOrders}
              onChange={(e) => setProbationMaxOrders(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Probation COD cap (GH¢)</span>
            <input
              type="number"
              className="admin-input tabular-nums"
              value={probationCodCap}
              onChange={(e) => setProbationCodCap(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">SMS Sender ID</span>
            <input
              maxLength={11}
              className="admin-input"
              value={senderId}
              onChange={(e) => setSenderId(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Maintenance message</span>
            <input
              className="admin-input"
              value={maintenanceBanner}
              onChange={(e) => setMaintenanceBanner(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Admin alert email</span>
            <input
              type="email"
              className="admin-input"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="admin-hint">Admin alert phone</span>
            <input
              type="tel"
              className="admin-input"
              value={adminPhone}
              onChange={(e) => setAdminPhone(e.target.value)}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="admin-icon-btn admin-icon-btn--primary"
            disabled={savingSettings}
            onClick={async () => {
              setSavingSettings(true);
              try {
                await updateAdminSettingsFn({
                  data: {
                    cutoffLabel: cutoff.trim() || "11:30 AM",
                    handoverLabel: handover.trim() || "12:30 PM",
                    deliveryFeePesewas: Math.round(Number(deliveryFee || 5) * 100),
                    serviceChargePesewas: Math.round(Number(serviceCharge || 1.5) * 100),
                    courierCommissionBps: Math.round(Number(courierCommissionPct || 20) * 100),
                    defaultVendorCommissionBps: Math.round(
                      Number(defaultVendorCommissionPct || 8) * 100,
                    ),
                    footCourierBreakFeePesewas: Math.round(Number(footBreakFee || 5) * 100),
                    footCourierOffBreakFeePesewas: Math.round(Number(footOffBreakFee || 7) * 100),
                    outsideDeliveryFeePesewas: Math.round(Number(outsideDeliveryFee || 20) * 100),
                    eodWithdrawalUnlockHourGhana: Math.max(
                      0,
                      Math.min(23, Math.round(Number(eodUnlockHour || 18))),
                    ),
                    courierMinCreditPesewas: Math.round(Number(minCredit || 15) * 100),
                    courierCashCapPesewas: Math.round(Number(cashCap || 300) * 100),
                    courierRequiredBondPesewas: Math.round(Number(requiredBond || 0) * 100),
                    courierProbationDropsLimit: Math.max(
                      0,
                      Math.round(Number(probationDrops || 0)),
                    ),
                    courierProbationMaxOrdersPerRun: Math.max(
                      1,
                      Math.round(Number(probationMaxOrders || 2)),
                    ),
                    courierProbationCodCapPesewas: Math.max(
                      1000,
                      Math.round(Number(probationCodCap || 150) * 100),
                    ),
                    notifySenderId: senderId.trim().slice(0, 11) || "Chopify",
                    maintenanceBanner:
                      maintenanceBanner.trim() || "Scheduled platform maintenance is in progress.",
                    adminNotificationEmail: adminEmail.trim(),
                    adminNotificationPhone: adminPhone.trim(),
                  },
                });
                await onRefresh();
                toast.success("Settings saved.");
              } catch (err) {
                toast.error(
                  reportAndFormatError("admin.save-settings", err, "Could not save.", "general"),
                );
              } finally {
                setSavingSettings(false);
              }
            }}
          >
            {savingSettings ? "Saving…" : "Save settings"}
          </button>
          <button
            type="button"
            className="admin-icon-btn"
            onClick={async () => {
              await resetDemoOrdersFn();
              await onRefresh();
              toast.success("Test data reset.");
            }}
          >
            <RotateCcw size={12} /> Reset test data
          </button>
        </div>
      </section>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">Messaging &amp; push tests</h2>
          <span className="admin-hint">
            Push {webPush?.totalDevices ?? 0} · Email{" "}
            {resendStatus?.configured ? "live" : "preview"}
          </span>
        </div>

        <WebPushCard isAuthenticated roleLabel="admin alerts" compact />

        <div className="space-y-2 border-t border-border/70 pt-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <select
              className="admin-input"
              value={pushAudience}
              onChange={(e) =>
                setPushAudience(
                  e.target.value as "self" | "all" | "customer" | "vendor" | "courier" | "admin",
                )
              }
            >
              <option value="self">Push: Self</option>
              <option value="all">Push: All</option>
              <option value="customer">Push: Customers</option>
              <option value="vendor">Push: Vendors</option>
              <option value="courier">Push: Couriers</option>
              <option value="admin">Push: Admins</option>
            </select>
            <input
              className="admin-input"
              placeholder="Push title"
              value={pushTitle}
              onChange={(e) => setPushTitle(e.target.value)}
            />
            <input
              className="admin-input"
              placeholder="Push message"
              value={pushMsg}
              onChange={(e) => setPushMsg(e.target.value)}
            />
            <button
              type="button"
              className="admin-icon-btn admin-icon-btn--primary"
              disabled={testingPush}
              onClick={async () => {
                setTestingPush(true);
                try {
                  const res = await testWebPushFn({
                    data: {
                      audience: pushAudience,
                      ...(pushTitle.trim() ? { title: pushTitle.trim() } : {}),
                      ...(pushMsg.trim() ? { message: pushMsg.trim() } : {}),
                    },
                  });
                  await onRefresh();
                  toast[res.channel === "web_push" ? "success" : "error"](res.message);
                } catch (err) {
                  toast.error(
                    reportAndFormatError("admin.test-push", err, "Push test failed.", "general"),
                  );
                } finally {
                  setTestingPush(false);
                }
              }}
            >
              <Send size={12} /> Test push
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-4">
            <input
              className="admin-input"
              placeholder="SMS phone (024...)"
              value={smsPhone}
              onChange={(e) => setSmsPhone(e.target.value)}
            />
            <input
              className="admin-input sm:col-span-2"
              placeholder="SMS test message"
              value={smsMsg}
              onChange={(e) => setSmsMsg(e.target.value)}
            />
            <button
              type="button"
              className="admin-icon-btn"
              disabled={testingSms || !smsPhone.trim()}
              onClick={async () => {
                setTestingSms(true);
                try {
                  const res = await testMnotifySmsFn({
                    data: { phone: smsPhone, ...(smsMsg ? { message: smsMsg } : {}) },
                  });
                  setLastSms(res);
                  await onRefresh();
                  toast.success(res.providerMessage || "SMS test complete.");
                } catch (err) {
                  toast.error(
                    reportAndFormatError("admin.test-sms", err, "SMS test failed.", "general"),
                  );
                } finally {
                  setTestingSms(false);
                }
              }}
            >
              <Send size={12} /> Test SMS
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-4">
            <input
              className="admin-input"
              placeholder="WhatsApp phone (024...)"
              value={waPhone}
              onChange={(e) => setWaPhone(e.target.value)}
            />
            <input
              className="admin-input sm:col-span-2"
              placeholder="WhatsApp test message"
              value={waMsg}
              onChange={(e) => setWaMsg(e.target.value)}
            />
            <button
              type="button"
              className="admin-icon-btn"
              disabled={testingWa || !waPhone.trim()}
              onClick={async () => {
                setTestingWa(true);
                try {
                  const res = await testWasenderWhatsappFn({
                    data: { phone: waPhone, ...(waMsg.trim() ? { message: waMsg.trim() } : {}) },
                  });
                  await onRefresh();
                  toast.success(res.providerMessage);
                } catch (err) {
                  toast.error(
                    reportAndFormatError("admin.test-wa", err, "WhatsApp test failed.", "general"),
                  );
                } finally {
                  setTestingWa(false);
                }
              }}
            >
              <Send size={12} /> Test WhatsApp
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <button
              type="button"
              className="admin-icon-btn"
              onClick={async () => {
                const res = await checkMnotifySenderStatusFn({
                  data: { senderName: senderId.trim() || settings.notifySenderId },
                });
                toast.success(`${res.senderName}: ${res.status}`);
              }}
            >
              Check Sender ID
            </button>
            <button
              type="button"
              className="admin-icon-btn"
              onClick={async () => {
                const res = await checkMnotifySmsBalanceFn();
                setBalanceText(res.balance !== null ? `${res.balance} credits` : res.message);
                toast.success(res.balance !== null ? `Credits: ${res.balance}` : res.message);
              }}
            >
              SMS balance
            </button>
            <button
              type="button"
              className="admin-icon-btn"
              onClick={async () => {
                await navigator.clipboard?.writeText(whatsappWebhookUrl);
                toast.success("Webhook URL copied.");
              }}
            >
              <Copy size={12} /> Copy WA webhook
            </button>
            {balanceText && <span className="admin-hint">{balanceText}</span>}
            {lastSms && (
              <span className="admin-hint">
                Last SMS: {lastSms.channel} · {lastSms.providerMessage}
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title flex items-center gap-1.5">
            <KeyRound size={14} className="text-primary" />
            Authenticator 2FA
          </h2>
          <div className="flex gap-1.5">
            <button
              type="button"
              className="admin-icon-btn"
              disabled={loadingQr}
              onClick={async () => {
                setLoadingQr(true);
                try {
                  setAdminQrData(await getAuthenticatedAdminQrSetupFn());
                } catch (err) {
                  toast.error(
                    reportAndFormatError("admin.qr-load", err, "Could not load QR.", "general"),
                  );
                } finally {
                  setLoadingQr(false);
                }
              }}
            >
              {adminQrData ? "Refresh QR" : "Show QR"}
            </button>
            <button
              type="button"
              className="admin-icon-btn"
              disabled={loadingQr}
              onClick={async () => {
                setLoadingQr(true);
                try {
                  setAdminQrData(await rotateAuthenticatedAdminTotpFn());
                  toast.success("New QR generated.");
                } catch (err) {
                  toast.error(
                    reportAndFormatError("admin.qr-rotate", err, "Could not rotate QR.", "general"),
                  );
                } finally {
                  setLoadingQr(false);
                }
              }}
            >
              <RotateCcw size={12} /> Rotate
            </button>
          </div>
        </div>

        {adminQrData?.setup && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-3 text-xs">
            <div className="rounded-lg bg-white p-1.5 shadow-xs">
              <img
                src={adminQrData.setup.qrDataUrl}
                alt="Admin 2FA QR"
                width={128}
                height={128}
                className="block rounded"
              />
            </div>
            <div className="space-y-1">
              <code className="block rounded bg-muted px-2 py-1 font-mono font-semibold">
                {adminQrData.setup.manualKey}
              </code>
              <span className="admin-hint block">
                {new Date(adminQrData.serverTimeUtc).toUTCString()}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            className="admin-input flex-1 min-w-[200px]"
            placeholder="Backup recovery passcode (min 8 chars)"
            value={recoveryPasscode}
            onChange={(e) => setRecoveryPasscode(e.target.value)}
          />
          <button
            type="button"
            className="admin-icon-btn admin-icon-btn--primary"
            disabled={savingPasscode || recoveryPasscode.trim().length < 8}
            onClick={async () => {
              setSavingPasscode(true);
              try {
                await setAdminRecoveryPasscodeFn({
                  data: { passcode: recoveryPasscode.trim() },
                });
                setRecoveryPasscode("");
                toast.success("Passcode saved.");
              } catch (err) {
                toast.error(
                  reportAndFormatError("admin.save-passcode", err, "Could not save.", "general"),
                );
              } finally {
                setSavingPasscode(false);
              }
            }}
          >
            Save passcode
          </button>
        </div>
      </section>
    </div>
  );
}
