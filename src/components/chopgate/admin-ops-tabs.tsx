import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileText,
  KeyRound,
  Mail,
  MessageSquare,
  Percent,
  Plus,
  RotateCcw,
  Save,
  Send,
  Shield,
  TicketCheck,
  Trash2,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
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
import {
  AdminEmptyState,
  AdminFilterTabs,
  AdminInitials,
  AdminPageHeader,
  AdminSearchInput,
  AdminStatStrip,
  AdminStatusLabel,
  AdminSurface,
} from "@/components/chopgate/admin-ui";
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
  const [showComposer, setShowComposer] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "investigating" | "resolved">(
    "all",
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const openCount = incidents.filter((i) => i.status === "open").length;
  const investigatingCount = incidents.filter((i) => i.status === "investigating").length;
  const resolvedCount = incidents.filter((i) => i.status === "resolved").length;
  const filtered = incidents.filter((i) => statusFilter === "all" || i.status === statusFilter);

  return (
    <AdminSurface className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Incidents</h2>
          <p className="text-[11.5px] text-muted-foreground">
            Track delivery delays, missing items, food safety, and payment disputes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowComposer((v) => !v)}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
        >
          <Plus size={14} />
          {showComposer ? "Close form" : "Log incident"}
        </button>
      </div>

      {showComposer && (
        <div className="border-b border-border bg-muted/25 px-4 py-4 sm:px-5">
          <div className="grid gap-3 sm:grid-cols-[190px_minmax(0,1fr)_auto]">
            <select
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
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
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              placeholder="Summarize what happened and the order reference..."
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              disabled={!summary.trim()}
              onClick={async () => {
                try {
                  await createAdminIncidentFn({ data: { category, summary } });
                  setSummary("");
                  setShowComposer(false);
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
              <Plus size={13} /> Log entry
            </button>
          </div>
        </div>
      )}

      {incidents.length > 0 && (
        <div className="border-b border-border px-4 py-2.5 sm:px-5">
          <AdminFilterTabs
            ariaLabel="Filter incidents by status"
            value={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: "all", label: "All", count: incidents.length },
              { id: "open", label: "Open", count: openCount },
              { id: "investigating", label: "Investigating", count: investigatingCount },
              { id: "resolved", label: "Resolved", count: resolvedCount },
            ]}
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <AdminEmptyState
          icon={<AlertTriangle size={20} />}
          title={incidents.length === 0 ? "No incidents logged" : "No incidents in this status"}
          description={
            incidents.length === 0
              ? "Log operational issues here so the team can track investigations to resolution."
              : "Switch back to All to view every logged incident."
          }
          action={
            incidents.length === 0 ? (
              <button
                type="button"
                onClick={() => setShowComposer(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <Plus size={13} /> Log first incident
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="divide-y divide-border">
          {filtered.map((inc) => {
            const tone =
              inc.status === "resolved"
                ? "success"
                : inc.status === "investigating"
                  ? "warning"
                  : "danger";
            return (
              <div
                key={inc.id}
                className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                    <strong className="font-mono font-bold text-foreground tabular-nums">
                      {inc.ticket}
                    </strong>
                    <span className="text-muted-foreground" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-foreground">{inc.category}</span>
                    <span className="text-muted-foreground" aria-hidden="true">
                      ·
                    </span>
                    <AdminStatusLabel label={inc.status} tone={tone} />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{inc.summary}</p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {inc.status === "open" && (
                    <button
                      type="button"
                      className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-[11.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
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
                      className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-[11.5px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400"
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
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AdminSurface>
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
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusDraft, setStatusDraft] = useState<Record<string, SupportTicketStatus>>({});
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const openCount = tickets.filter((t) => t.status === "open").length;
  const inProgressCount = tickets.filter((t) => t.status === "in_progress").length;
  const resolvedCount = tickets.filter(
    (t) => t.status === "resolved" || t.status === "closed",
  ).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== "all" && t.category !== filter) return false;
      if (!q) return true;
      return `${t.ticketNumber} ${t.subject} ${t.senderName} ${t.senderEmail} ${t.orderNumber ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [tickets, filter, query]);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Support tickets"
        description="Respond to customer, vendor, courier, and payment inquiries from a single inbox."
      />

      <AdminStatStrip
        items={[
          { label: "Total tickets", value: tickets.length, detail: "All time" },
          {
            label: "Open",
            value: openCount,
            detail: "Needs first reply",
            tone: openCount > 0 ? "danger" : "success",
          },
          {
            label: "In progress",
            value: inProgressCount,
            detail: "Being investigated",
            tone: inProgressCount > 0 ? "warning" : "default",
          },
          {
            label: "Resolved",
            value: resolvedCount,
            detail: "Closed or solved",
            tone: "success",
          },
        ]}
      />

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <AdminFilterTabs
            ariaLabel="Filter tickets by category"
            value={filter}
            onChange={setFilter}
            items={[
              { id: "all", label: "All", count: tickets.length },
              {
                id: "customer",
                label: "Customer",
                count: tickets.filter((t) => t.category === "customer").length,
              },
              {
                id: "vendor",
                label: "Vendor",
                count: tickets.filter((t) => t.category === "vendor").length,
              },
              {
                id: "courier",
                label: "Courier",
                count: tickets.filter((t) => t.category === "courier").length,
              },
              {
                id: "payment",
                label: "Payment",
                count: tickets.filter((t) => t.category === "payment").length,
              },
              {
                id: "general",
                label: "General",
                count: tickets.filter((t) => t.category === "general").length,
              },
            ]}
          />
          <AdminSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search tickets, names, or order #"
            className="w-full lg:w-64"
          />
        </div>

        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={<TicketCheck size={20} />}
            title="No tickets found"
            description={
              tickets.length === 0
                ? "When customers, vendors, or couriers reach out for help, their tickets appear here."
                : "Try adjusting your category filter or search query."
            }
            action={
              tickets.length > 0 && (filter !== "all" || query) ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                  }}
                  className="rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((t) => {
              const isOpen = expandedId === t.id;
              const draftSt = statusDraft[t.id] ?? t.status;
              const draftNt = notesDraft[t.id] ?? t.adminNotes;
              const tone =
                t.status === "resolved" || t.status === "closed"
                  ? "success"
                  : t.status === "in_progress"
                    ? "warning"
                    : "danger";

              return (
                <div key={t.id} className={isOpen ? "bg-muted/25" : ""}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : t.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AdminInitials name={t.senderName || t.senderEmail || "Guest"} size="md" />
                      <div className="min-w-0">
                        <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                          {t.subject}
                        </strong>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span className="font-mono font-medium tabular-nums">
                            {t.ticketNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{t.senderName || "Guest"}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{t.category}</span>
                          {t.orderNumber ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">#{t.orderNumber}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <AdminStatusLabel label={t.status.replace("_", " ")} tone={tone} />
                      <ChevronDown
                        size={15}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-border/70 px-4 py-4 space-y-4 text-xs sm:px-5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {t.senderName || "Guest"}
                        </span>
                        <span>{t.senderEmail}</span>
                        {t.senderPhone ? (
                          <span className="tabular-nums">{t.senderPhone}</span>
                        ) : null}
                        {t.orderNumber ? (
                          <span className="font-mono text-foreground">Order #{t.orderNumber}</span>
                        ) : null}
                      </div>

                      <p className="whitespace-pre-line rounded-xl border border-border bg-background p-3.5 text-[12.5px] leading-relaxed text-foreground">
                        {t.message}
                      </p>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Ticket status"
                          className="h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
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
                          className="h-9 flex-1 min-w-[200px] rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                          placeholder="Add internal resolution note..."
                          value={draftNt}
                          onChange={(e) => setNotesDraft((p) => ({ ...p, [t.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                          <Save size={13} /> Save
                        </button>
                        <button
                          type="button"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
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
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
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

/* -------------------------------- Account Deletions -------------------------------- */

export function AdminDeletionsSection({
  requests,
  onRefresh,
}: {
  requests: AccountDeletionRequestRecord[];
  onRefresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingCount = requests.filter((r) => r.status === "pending").length;
  const approvedCount = requests.filter((r) => r.status === "approved").length;
  const rejectedCount = requests.filter((r) => r.status === "rejected").length;
  const filtered = requests.filter((r) => filter === "all" || r.status === filter);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Account deletions"
        description="Review data removal requests across customers, vendors, and couriers. Approved deletions remove personal access permanently."
      />

      <AdminStatStrip
        items={[
          { label: "Total requests", value: requests.length, detail: "Submitted to date" },
          {
            label: "Pending review",
            value: pendingCount,
            detail: pendingCount === 0 ? "Queue is clear" : "Needs decision",
            tone: pendingCount > 0 ? "warning" : "success",
          },
          {
            label: "Processed",
            value: approvedCount + rejectedCount,
            detail: `${approvedCount} approved · ${rejectedCount} rejected`,
          },
        ]}
      />

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Deletion requests</h2>
            <p className="text-[11.5px] text-muted-foreground">
              Verify there are no unresolved payouts or open orders before approving.
            </p>
          </div>
          <AdminFilterTabs
            ariaLabel="Filter deletion requests"
            value={filter}
            onChange={setFilter}
            items={[
              { id: "all", label: "All", count: requests.length },
              { id: "pending", label: "Pending", count: pendingCount },
              { id: "approved", label: "Approved", count: approvedCount },
              { id: "rejected", label: "Rejected", count: rejectedCount },
            ]}
          />
        </div>

        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={<UserX size={20} />}
            title={requests.length === 0 ? "No deletion requests" : "No requests in this status"}
            description={
              requests.length === 0
                ? "When a user asks to permanently delete their Chopify account, the request appears here for review."
                : "Switch to All to see requests with other statuses."
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((req) => {
              const isOpen = expandedId === req.id;
              const draftNotes = notesDraft[req.id] ?? req.adminNotes;
              const tone =
                req.status === "approved"
                  ? "success"
                  : req.status === "pending"
                    ? "warning"
                    : "neutral";
              return (
                <div key={req.id} className={isOpen ? "bg-muted/25" : ""}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : req.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AdminInitials name={req.userFullName} size="md" />
                      <div className="min-w-0">
                        <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                          {req.userFullName}
                        </strong>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span className="capitalize">{req.role}</span>
                          {req.userEmail ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{req.userEmail}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <AdminStatusLabel label={req.status} tone={tone} />
                      <ChevronDown
                        size={15}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-border/70 px-4 py-4 space-y-3.5 text-xs sm:px-5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                        <span className="tabular-nums">{req.userPhone || "No phone"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{req.userEmail || "No email"}</span>
                      </div>
                      <p className="rounded-xl border border-border bg-background p-3.5 leading-relaxed text-foreground">
                        {req.reason || "No reason specified."}
                      </p>
                      {req.status === "pending" ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            className="h-9 flex-1 min-w-[200px] rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                            placeholder="Review note (optional)..."
                            value={draftNotes}
                            onChange={(e) =>
                              setNotesDraft((p) => ({ ...p, [req.id]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                            <Trash2 size={13} /> Approve deletion
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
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
                      ) : req.adminNotes ? (
                        <p className="text-muted-foreground">
                          <span className="font-medium text-foreground">Review note:</span>{" "}
                          {req.adminNotes}
                        </p>
                      ) : null}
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
  const paginated = paginateItems(filtered, page, 12);

  const exportCsv = () => {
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
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Audit log"
        description="Chronological record of order transitions, payouts, partner approvals, and administrative actions."
        action={
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted whitespace-nowrap shrink-0"
          >
            <Download size={13} /> Export KPI CSV
          </button>
        }
      />

      <AdminStatStrip
        items={[
          {
            label: "Total orders",
            value: data.finances.totalOrders,
            detail: "Recorded orders",
          },
          {
            label: "Ongoing orders",
            value: data.finances.ongoingOrders,
            detail: "In fulfillment",
            tone: data.finances.ongoingOrders > 0 ? "warning" : "default",
          },
          {
            label: "Gross merchandise value",
            value: money(data.finances.totalGmvPesewas),
            detail: "Cumulative food & fees",
          },
          {
            label: "Commission earned",
            value: money(data.finances.totalCommissionPesewas),
            detail: `${data.smsAlerts.length} SMS alerts logged`,
            tone: "success",
          },
        ]}
      />

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Activity timeline</h2>
            <p className="text-[11.5px] text-muted-foreground tabular-nums">
              {filtered.length} matching {filtered.length === 1 ? "event" : "events"}
            </p>
          </div>
          <AdminSearchInput
            value={filter}
            onChange={(val) => {
              setFilter(val);
              setPage(1);
            }}
            placeholder="Filter by actor, ref, or event..."
            className="w-full sm:w-72"
          />
        </div>

        {paginated.totalItems === 0 ? (
          <AdminEmptyState
            icon={<FileText size={20} />}
            title="No matching audit entries"
            description="Adjust your search term to view recorded system activity."
            action={
              filter ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilter("");
                    setPage(1);
                  }}
                  className="rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Clear filter
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-3 sm:pl-5">Time</th>
                    <th className="py-2.5 pr-3">Actor</th>
                    <th className="py-2.5 pr-3">Reference</th>
                    <th className="py-2.5 pr-3">Event</th>
                    <th className="py-2.5 pr-4 sm:pr-5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {paginated.items.map((entry) => (
                    <tr key={entry.id} className="transition-colors hover:bg-muted/30">
                      <td className="whitespace-nowrap py-3 pl-4 pr-3 font-mono text-[11px] tabular-nums text-muted-foreground sm:pl-5">
                        {entry.timestamp}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-3 font-medium text-foreground">
                        {entry.actor}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-3 font-mono font-semibold text-foreground">
                        {entry.orderNumber}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-3 font-medium text-foreground">
                        {entry.event}
                      </td>
                      <td className="min-w-[220px] py-3 pr-4 text-muted-foreground sm:pr-5">
                        {entry.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs sm:px-5">
              <span className="tabular-nums text-muted-foreground">
                Showing {paginated.startIndex}–{paginated.endIndex} of {paginated.totalItems}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40"
                  disabled={paginated.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {paginated.page} / {paginated.totalPages}
                </span>
                <button
                  type="button"
                  className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40"
                  disabled={paginated.page >= paginated.totalPages}
                  onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </AdminSurface>
    </div>
  );
}

/* -------------------------------- Settings -------------------------------- */

type SettingsSectionId =
  "schedule" | "commissions" | "couriers" | "alerts" | "messaging" | "security";

const SETTINGS_MENU: Array<{
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: typeof Clock;
}> = [
  {
    id: "schedule",
    label: "Schedule & Delivery",
    description: "Order cut-offs and delivery fees",
    icon: Clock,
  },
  {
    id: "commissions",
    label: "Commissions & Payouts",
    description: "Rates and daily unlock window",
    icon: Percent,
  },
  {
    id: "couriers",
    label: "Courier Limits & Bond",
    description: "Credits, caps, and probation",
    icon: Shield,
  },
  {
    id: "alerts",
    label: "Alerts & Branding",
    description: "Sender ID, emails, maintenance",
    icon: Bell,
  },
  {
    id: "messaging",
    label: "Messaging & Push",
    description: "Test Push, SMS, and WhatsApp",
    icon: MessageSquare,
  },
  {
    id: "security",
    label: "Security & 2FA",
    description: "Authenticator QR and recovery",
    icon: KeyRound,
  },
];

function SettingsRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2.5 py-4 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center sm:gap-6">
      <div className="min-w-0 space-y-0.5">
        <span className="block text-[13px] font-semibold text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function UnitInput({
  value,
  onChange,
  prefix,
  suffix,
  type = "text",
  step,
  min,
  max,
  maxLength,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  prefix?: string;
  suffix?: string;
  type?: "text" | "number" | "email" | "tel";
  step?: string;
  min?: string;
  max?: string;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <div className="flex h-10 items-center overflow-hidden rounded-xl border border-border bg-background focus-within:border-primary">
      {prefix ? (
        <span className="shrink-0 select-none border-r border-border bg-muted/50 px-2.5 py-2 text-[11.5px] font-semibold text-muted-foreground">
          {prefix}
        </span>
      ) : null}
      <input
        type={type}
        step={step}
        min={min}
        max={max}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`h-full min-w-0 flex-1 bg-transparent px-3 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none ${
          type === "number" ? "font-mono tabular-nums" : ""
        }`}
      />
      {suffix ? (
        <span className="shrink-0 select-none border-l border-border bg-muted/50 px-2.5 py-2 text-[11.5px] font-semibold text-muted-foreground">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}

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

  const [section, setSection] = useState<SettingsSectionId>("schedule");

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

  const activeMeta = SETTINGS_MENU.find((m) => m.id === section) ?? SETTINGS_MENU[0];
  const isConfigFormTab =
    section === "schedule" ||
    section === "commissions" ||
    section === "couriers" ||
    section === "alerts";

  const handleSaveAllSettings = async () => {
    setSavingSettings(true);
    try {
      await updateAdminSettingsFn({
        data: {
          cutoffLabel: cutoff.trim() || "11:30 AM",
          handoverLabel: handover.trim() || "12:30 PM",
          deliveryFeePesewas: Math.round(Number(deliveryFee || 5) * 100),
          serviceChargePesewas: Math.round(Number(serviceCharge || 1.5) * 100),
          courierCommissionBps: Math.round(Number(courierCommissionPct || 20) * 100),
          defaultVendorCommissionBps: Math.round(Number(defaultVendorCommissionPct || 8) * 100),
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
          courierProbationDropsLimit: Math.max(0, Math.round(Number(probationDrops || 0))),
          courierProbationMaxOrdersPerRun: Math.max(1, Math.round(Number(probationMaxOrders || 2))),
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
      toast.success("Platform settings saved.");
    } catch (err) {
      toast.error(reportAndFormatError("admin.save-settings", err, "Could not save.", "general"));
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Settings"
        description="Configure delivery schedules, platform fees, courier limits, messaging channels, and administrator security from a structured menu."
      />

      <div className="grid gap-5 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start">
        {/* Settings Menu */}
        <nav
          aria-label="Settings sections"
          className="overflow-x-auto rounded-2xl border border-border bg-card p-2 lg:sticky lg:top-5"
        >
          <div className="flex gap-1 lg:flex-col">
            {SETTINGS_MENU.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex shrink-0 items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors lg:w-full ${
                    active ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted/70"
                  }`}
                >
                  <Icon
                    size={16}
                    className={`mt-0.5 shrink-0 ${active ? "text-primary" : "text-muted-foreground"}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap text-[12.5px] font-semibold leading-tight">
                      {item.label}
                    </span>
                    <span className="hidden truncate text-[11px] text-muted-foreground lg:mt-0.5 lg:block">
                      {item.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Settings Detail Panel */}
        <AdminSurface className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
            <div>
              <h2 className="text-[15px] font-bold text-foreground">
                {activeMeta?.label ?? "Settings"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {activeMeta?.description ?? "Manage operational settings"}
              </p>
            </div>
            {section === "messaging" && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">Push {webPush?.totalDevices ?? 0}</span>
                <span aria-hidden="true">·</span>
                <AdminStatusLabel
                  label={resendStatus?.configured ? "Email live" : "Email preview"}
                  tone={resendStatus?.configured ? "success" : "warning"}
                />
              </div>
            )}
          </div>

          <div className="px-5 py-2">
            {section === "schedule" && (
              <div className="divide-y divide-border/70">
                <SettingsRow
                  label="Order cut-off time"
                  hint="Deadline for customers to place lunch orders for the day."
                >
                  <UnitInput value={cutoff} onChange={setCutoff} placeholder="11:30 AM" />
                </SettingsRow>
                <SettingsRow
                  label="Handover time"
                  hint="Scheduled time kitchens hand packed batches to couriers."
                >
                  <UnitInput value={handover} onChange={setHandover} placeholder="12:30 PM" />
                </SettingsRow>
                <SettingsRow
                  label="Campus break delivery fee"
                  hint="Standard fee charged for break-slot deliveries inside campus."
                >
                  <UnitInput
                    type="number"
                    step="0.50"
                    prefix="GH¢"
                    value={deliveryFee}
                    onChange={setDeliveryFee}
                  />
                </SettingsRow>
                <SettingsRow
                  label="Outside / 2-Tier delivery fee"
                  hint="Flat rate for outside motorbike riders delivering to the gate."
                >
                  <UnitInput
                    type="number"
                    step="1"
                    prefix="GH¢"
                    value={outsideDeliveryFee}
                    onChange={setOutsideDeliveryFee}
                  />
                </SettingsRow>
                <SettingsRow
                  label="On-foot break fee"
                  hint="Fee paid for institutional foot couriers during break hours."
                >
                  <UnitInput
                    type="number"
                    step="0.50"
                    prefix="GH¢"
                    value={footBreakFee}
                    onChange={setFootBreakFee}
                  />
                </SettingsRow>
                <SettingsRow
                  label="On-foot off-break fee"
                  hint="Fee paid for institutional foot couriers outside break hours."
                >
                  <UnitInput
                    type="number"
                    step="0.50"
                    prefix="GH¢"
                    value={footOffBreakFee}
                    onChange={setFootOffBreakFee}
                  />
                </SettingsRow>
                <SettingsRow
                  label="Legacy COD service charge"
                  hint="Per-drop service charge retained on legacy cash-on-delivery orders."
                >
                  <UnitInput
                    type="number"
                    step="0.50"
                    prefix="GH¢"
                    value={serviceCharge}
                    onChange={setServiceCharge}
                  />
                </SettingsRow>
              </div>
            )}

            {section === "commissions" && (
              <div className="divide-y divide-border/70">
                <SettingsRow
                  label="Default vendor commission"
                  hint="Platform fee deducted from kitchen food totals unless overridden per vendor."
                >
                  <UnitInput
                    type="number"
                    step="0.5"
                    min="0"
                    max="30"
                    suffix="%"
                    value={defaultVendorCommissionPct}
                    onChange={setDefaultVendorCommissionPct}
                  />
                </SettingsRow>
                <SettingsRow
                  label="Courier commission"
                  hint="Percentage Chopify retains from eligible courier delivery fees."
                >
                  <UnitInput
                    type="number"
                    step="0.5"
                    min="0"
                    max="50"
                    suffix="%"
                    value={courierCommissionPct}
                    onChange={setCourierCommissionPct}
                  />
                </SettingsRow>
                <SettingsRow
                  label="EOD payout unlock hour"
                  hint="Hour in Ghana time (GMT, 0–23) when daily payouts open."
                >
                  <UnitInput
                    type="number"
                    min="0"
                    max="23"
                    suffix="GMT"
                    value={eodUnlockHour}
                    onChange={setEodUnlockHour}
                  />
                </SettingsRow>
              </div>
            )}

            {section === "couriers" && (
              <div className="divide-y divide-border/70">
                <SettingsRow
                  label="Required security bond"
                  hint="Refundable deposit posted by couriers before accepting cash runs."
                >
                  <UnitInput
                    type="number"
                    prefix="GH¢"
                    value={requiredBond}
                    onChange={setRequiredBond}
                  />
                </SettingsRow>
                <SettingsRow
                  label="Minimum courier credit"
                  hint="Lowest prepaid credit balance required to claim new drops."
                >
                  <UnitInput type="number" prefix="GH¢" value={minCredit} onChange={setMinCredit} />
                </SettingsRow>
                <SettingsRow
                  label="Courier cash cap"
                  hint="Maximum unpaid cash-on-delivery balance a courier can hold."
                >
                  <UnitInput type="number" prefix="GH¢" value={cashCap} onChange={setCashCap} />
                </SettingsRow>
                <SettingsRow
                  label="Probation drops required"
                  hint="Completed deliveries needed before a new courier graduates."
                >
                  <UnitInput
                    type="number"
                    suffix="drops"
                    value={probationDrops}
                    onChange={setProbationDrops}
                  />
                </SettingsRow>
                <SettingsRow
                  label="Probation max orders per run"
                  hint="Limit of concurrent orders assigned during probation."
                >
                  <UnitInput
                    type="number"
                    suffix="orders"
                    value={probationMaxOrders}
                    onChange={setProbationMaxOrders}
                  />
                </SettingsRow>
                <SettingsRow
                  label="Probation COD cap"
                  hint="Maximum cash value allowed per run for probation couriers."
                >
                  <UnitInput
                    type="number"
                    prefix="GH¢"
                    value={probationCodCap}
                    onChange={setProbationCodCap}
                  />
                </SettingsRow>
              </div>
            )}

            {section === "alerts" && (
              <div className="divide-y divide-border/70">
                <SettingsRow
                  label="SMS Sender ID"
                  hint="Alphanumeric sender name shown on customer and partner SMS (max 11 chars)."
                >
                  <UnitInput
                    maxLength={11}
                    value={senderId}
                    onChange={setSenderId}
                    placeholder="Chopify"
                  />
                </SettingsRow>
                <SettingsRow
                  label="Maintenance message"
                  hint="Notice displayed when the platform is placed in maintenance mode."
                >
                  <UnitInput
                    value={maintenanceBanner}
                    onChange={setMaintenanceBanner}
                    placeholder="Scheduled maintenance in progress."
                  />
                </SettingsRow>
                <SettingsRow
                  label="Admin alert email"
                  hint="Destination email for critical platform alerts and escalations."
                >
                  <UnitInput
                    type="email"
                    value={adminEmail}
                    onChange={setAdminEmail}
                    placeholder="ops@chopify.shop"
                  />
                </SettingsRow>
                <SettingsRow
                  label="Admin alert phone"
                  hint="Mobile number for urgent dispatch or payment alerts."
                >
                  <UnitInput
                    type="tel"
                    value={adminPhone}
                    onChange={setAdminPhone}
                    placeholder="0240000000"
                  />
                </SettingsRow>
                <SettingsRow
                  label="Demo / test orders"
                  hint="Clear and restore seeded sample orders without affecting account settings."
                >
                  <button
                    type="button"
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground transition-colors hover:bg-muted sm:w-auto"
                    onClick={async () => {
                      await resetDemoOrdersFn();
                      await onRefresh();
                      toast.success("Test data reset.");
                    }}
                  >
                    <RotateCcw size={13} /> Reset test data
                  </button>
                </SettingsRow>
              </div>
            )}

            {section === "messaging" && (
              <div className="space-y-5 py-3">
                <WebPushCard isAuthenticated roleLabel="admin alerts" compact />

                <div className="divide-y divide-border/70 border-t border-border/70">
                  <div className="space-y-2.5 py-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <Bell size={14} className="text-primary" /> Web push test
                    </div>
                    <div className="grid gap-2 sm:grid-cols-4">
                      <select
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                        value={pushAudience}
                        onChange={(e) =>
                          setPushAudience(
                            e.target.value as
                              "self" | "all" | "customer" | "vendor" | "courier" | "admin",
                          )
                        }
                      >
                        <option value="self">Self</option>
                        <option value="all">All users</option>
                        <option value="customer">Customers</option>
                        <option value="vendor">Vendors</option>
                        <option value="courier">Couriers</option>
                        <option value="admin">Admins</option>
                      </select>
                      <input
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                        placeholder="Title"
                        value={pushTitle}
                        onChange={(e) => setPushTitle(e.target.value)}
                      />
                      <input
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                        placeholder="Message"
                        value={pushMsg}
                        onChange={(e) => setPushMsg(e.target.value)}
                      />
                      <button
                        type="button"
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                              reportAndFormatError(
                                "admin.test-push",
                                err,
                                "Push test failed.",
                                "general",
                              ),
                            );
                          } finally {
                            setTestingPush(false);
                          }
                        }}
                      >
                        <Send size={12} /> Send push
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 py-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <Mail size={14} className="text-primary" /> SMS test (mNotify)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-4">
                      <input
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                        placeholder="Phone (024...)"
                        value={smsPhone}
                        onChange={(e) => setSmsPhone(e.target.value)}
                      />
                      <input
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:col-span-2"
                        placeholder="SMS test message"
                        value={smsMsg}
                        onChange={(e) => setSmsMsg(e.target.value)}
                      />
                      <button
                        type="button"
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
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
                              reportAndFormatError(
                                "admin.test-sms",
                                err,
                                "SMS test failed.",
                                "general",
                              ),
                            );
                          } finally {
                            setTestingSms(false);
                          }
                        }}
                      >
                        <Send size={12} /> Test SMS
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 py-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <MessageSquare size={14} className="text-primary" /> WhatsApp test
                    </div>
                    <div className="grid gap-2 sm:grid-cols-4">
                      <input
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                        placeholder="Phone (024...)"
                        value={waPhone}
                        onChange={(e) => setWaPhone(e.target.value)}
                      />
                      <input
                        className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:col-span-2"
                        placeholder="WhatsApp test message"
                        value={waMsg}
                        onChange={(e) => setWaMsg(e.target.value)}
                      />
                      <button
                        type="button"
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
                        disabled={testingWa || !waPhone.trim()}
                        onClick={async () => {
                          setTestingWa(true);
                          try {
                            const res = await testWasenderWhatsappFn({
                              data: {
                                phone: waPhone,
                                ...(waMsg.trim() ? { message: waMsg.trim() } : {}),
                              },
                            });
                            await onRefresh();
                            toast.success(res.providerMessage);
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.test-wa",
                                err,
                                "WhatsApp test failed.",
                                "general",
                              ),
                            );
                          } finally {
                            setTestingWa(false);
                          }
                        }}
                      >
                        <Send size={12} /> Test WA
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 py-4 text-xs">
                    <button
                      type="button"
                      className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap shrink-0"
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
                      className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap shrink-0"
                      onClick={async () => {
                        const res = await checkMnotifySmsBalanceFn();
                        setBalanceText(
                          res.balance !== null ? `${res.balance} credits` : res.message,
                        );
                        toast.success(
                          res.balance !== null ? `Credits: ${res.balance}` : res.message,
                        );
                      }}
                    >
                      SMS balance
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap shrink-0"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(whatsappWebhookUrl);
                        toast.success("Webhook URL copied.");
                      }}
                    >
                      <Copy size={12} /> Copy WA webhook
                    </button>
                    {balanceText ? (
                      <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                        {balanceText}
                      </span>
                    ) : null}
                    {lastSms ? (
                      <span className="text-[11.5px] text-muted-foreground">
                        Last SMS: {lastSms.channel} · {lastSms.providerMessage}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            {section === "security" && (
              <div className="divide-y divide-border/70 py-1">
                <div className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <strong className="block text-[13px] font-semibold text-foreground">
                        Authenticator app (TOTP)
                      </strong>
                      <span className="block text-xs text-muted-foreground">
                        Scan with Google Authenticator or Authy to generate sign-in codes.
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="inline-flex h-9 items-center rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
                        disabled={loadingQr}
                        onClick={async () => {
                          setLoadingQr(true);
                          try {
                            setAdminQrData(await getAuthenticatedAdminQrSetupFn());
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.qr-load",
                                err,
                                "Could not load QR.",
                                "general",
                              ),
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
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0"
                        disabled={loadingQr}
                        onClick={async () => {
                          setLoadingQr(true);
                          try {
                            setAdminQrData(await rotateAuthenticatedAdminTotpFn());
                            toast.success("New QR generated.");
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.qr-rotate",
                                err,
                                "Could not rotate QR.",
                                "general",
                              ),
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
                    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-muted/25 p-4 text-xs">
                      <div className="rounded-xl bg-white p-2 shadow-xs">
                        <img
                          src={adminQrData.setup.qrDataUrl}
                          alt="Admin 2FA QR"
                          width={128}
                          height={128}
                          className="block rounded"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-medium text-muted-foreground">
                          Manual setup key
                        </span>
                        <code className="block rounded-lg border border-border bg-background px-3 py-1.5 font-mono text-xs font-semibold text-foreground select-all">
                          {adminQrData.setup.manualKey}
                        </code>
                        <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                          {new Date(adminQrData.serverTimeUtc).toUTCString()}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3 py-4">
                  <div>
                    <strong className="block text-[13px] font-semibold text-foreground">
                      Backup recovery passcode
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      Emergency passcode if you lose access to your authenticator device (min 8
                      characters).
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="password"
                      className="h-10 flex-1 min-w-[220px] rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                      placeholder="Enter backup passcode (min 8 chars)"
                      value={recoveryPasscode}
                      onChange={(e) => setRecoveryPasscode(e.target.value)}
                    />
                    <button
                      type="button"
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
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
                            reportAndFormatError(
                              "admin.save-passcode",
                              err,
                              "Could not save.",
                              "general",
                            ),
                          );
                        } finally {
                          setSavingPasscode(false);
                        }
                      }}
                    >
                      <Save size={13} /> Save passcode
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {isConfigFormTab && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/25 px-5 py-3.5">
              <span className="text-xs text-muted-foreground">
                Changes across all menu sections save together.
              </span>
              <button
                type="button"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                disabled={savingSettings}
                onClick={() => void handleSaveAllSettings()}
              >
                <Save size={13} />
                {savingSettings ? "Saving…" : "Save changes"}
              </button>
            </div>
          )}
        </AdminSurface>
      </div>
    </div>
  );
}
