import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import {
  ArrowRight,
  Copy,
  KeyRound,
  Lock,
  Megaphone,
  RotateCcw,
  Search,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { catalogOptions, EMPTY_CATALOG, pageHead } from "@/lib/catalog";
import { money } from "@/lib/money";
import { useChopGate, type AdminTab } from "@/components/chopgate/provider";
import { AdminGrowthControls } from "@/components/chopgate/admin-growth-controls";
import { AdminMarketingPanel } from "@/components/chopgate/admin-marketing-panel";
import {
  AdminCommandPalette,
  AdminSlaExceptionsFeed,
} from "@/components/chopgate/admin-modern-panels";
import {
  AdminOrderRow,
  AdminOrdersSection,
  type OrderDeleteTarget,
} from "@/components/chopgate/admin-orders-section";
import {
  AdminCouriersSection,
  AdminCustomersSection,
  AdminHandoverSection,
  AdminVendorsSection,
} from "@/components/chopgate/admin-partners-section";
import { AdminFinanceSection } from "@/components/chopgate/admin-finance-section";
import {
  AdminAuditSection,
  AdminDeletionsSection,
  AdminIncidentsSection,
  AdminSettingsSection,
  AdminTicketsSection,
} from "@/components/chopgate/admin-ops-tabs";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  getAdminTotpStatusFn,
  resetAdminTotpWithPasscodeFn,
  verifyAdminTotpFn,
} from "@/lib/auth.functions";
import {
  adminDeleteCourierFn,
  adminDeleteCustomerFn,
  deleteVendorAdminFn,
  getAdminDashboardDataFn,
  hardDeleteOrderFn,
  manageCourierSecurityFn,
  updateAdminSettingsFn,
} from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import type { AdminTotpStatus } from "@/lib/auth-types";
import { toast } from "sonner";

const AdminPartnerApprovalsPanel = lazyWithRetry(() =>
  import("@/components/chopgate/admin-approvals-panel").then((m) => ({
    default: m.AdminPartnerApprovalsPanel,
  })),
);

export const Route = createFileRoute("/admin")({
  loader: ({ context }) => {
    if (typeof window !== "undefined") {
      void context.queryClient.prefetchQuery(catalogOptions).catch(() => EMPTY_CATALOG);
      return context.queryClient.getQueryData(catalogOptions.queryKey) ?? EMPTY_CATALOG;
    }
    return context.queryClient.ensureQueryData(catalogOptions).catch(() => EMPTY_CATALOG);
  },
  head: () =>
    pageHead("Admin", "Chopify operations console.", undefined, "/admin", { noindex: true }),
  component: AdminRouteGate,
});

function AdminLoginGate() {
  const { applyAuthSession } = useChopGate();
  const [username, setUsername] = useState("admin");
  const [code, setCode] = useState("");
  const [totpStatus, setTotpStatus] = useState<AdminTotpStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryPasscode, setRecoveryPasscode] = useState("");
  const [resettingQr, setResettingQr] = useState(false);

  const loadTotpStatus = async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      setTotpStatus(await getAdminTotpStatusFn());
    } catch (err) {
      const msg = reportAndFormatError(
        "admin.totp-status",
        err,
        "Could not load authenticator status.",
        "auth",
      );
      setStatusError(msg);
      toast.error(msg);
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void loadTotpStatus();
  }, []);

  const handleVerifyAuthenticator = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setAuthError(null);
    const cleanCode = code.replace(/\D/g, "").slice(0, 6);
    if (cleanCode.length !== 6) {
      setAuthError("Enter the 6-digit authenticator code.");
      return;
    }
    setVerifying(true);
    try {
      const session = await verifyAdminTotpFn({
        data: { username: username.trim(), code: cleanCode },
      });
      applyAuthSession(session);
      toast.success("Signed in.");
    } catch (error) {
      const msg = reportAndFormatError(
        "admin.totp-verify",
        error,
        "Invalid authenticator code.",
        "auth",
      );
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setVerifying(false);
    }
  };

  const handleResetQrWithPasscode = async () => {
    if (!recoveryPasscode.trim()) {
      toast.error("Enter recovery passcode.");
      return;
    }
    setResettingQr(true);
    setAuthError(null);
    try {
      const nextStatus = await resetAdminTotpWithPasscodeFn({
        data: { username: username.trim(), passcode: recoveryPasscode.trim() },
      });
      setTotpStatus(nextStatus);
      setRecoveryPasscode("");
      setShowRecovery(false);
      toast.success("QR unlocked.");
    } catch (error) {
      const msg = reportAndFormatError("admin.totp-reset", error, "Could not reset QR.", "auth");
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setResettingQr(false);
    }
  };

  return (
    <div className="simple-page dashboard-page admin-login-page">
      <div className="admin-crimson-card mb-4">
        <div className="flex items-center gap-2.5">
          <Lock size={18} />
          <h1 className="text-lg font-extrabold tracking-tight">Admin sign in</h1>
        </div>
      </div>

      <div className="admin-panel admin-auth-card">
        {loadingStatus ? (
          <p className="admin-hint">Checking authenticator…</p>
        ) : statusError || !totpStatus ? (
          <div className="space-y-3">
            <p className="text-xs text-destructive">{statusError ?? "Service unavailable."}</p>
            <button type="button" className="admin-icon-btn" onClick={() => void loadTotpStatus()}>
              <RotateCcw size={13} /> Retry
            </button>
          </div>
        ) : (
          <form className="space-y-3.5" onSubmit={(e) => void handleVerifyAuthenticator(e)}>
            {!totpStatus.enrolled && totpStatus.setup ? (
              <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-background p-4">
                <div className="rounded-lg bg-white p-2 shadow-xs">
                  <img
                    src={totpStatus.setup.qrDataUrl}
                    alt="Admin 2FA QR Code"
                    width={176}
                    height={176}
                    className="block rounded"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-muted px-2 py-1 text-xs font-mono font-semibold">
                    {totpStatus.setup.manualKey}
                  </code>
                  <button
                    type="button"
                    className="admin-icon-btn"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(totpStatus.setup!.manualKey);
                      toast.success("Key copied.");
                    }}
                  >
                    <Copy size={12} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <ShieldCheck size={14} className="text-primary" />
                    2FA active
                  </span>
                  <button
                    type="button"
                    className="text-button p-0 text-xs"
                    onClick={() => setShowRecovery((v) => !v)}
                  >
                    {showRecovery ? "Hide recovery" : "Reset QR"}
                  </button>
                </div>
                {showRecovery && (
                  <div className="rounded-lg border border-border bg-background p-2.5 space-y-2">
                    {totpStatus.hasRecoveryPasscode ? (
                      <div className="flex gap-2">
                        <input
                          type="password"
                          className="admin-input"
                          placeholder="Recovery passcode"
                          value={recoveryPasscode}
                          onChange={(e) => setRecoveryPasscode(e.target.value)}
                        />
                        <button
                          type="button"
                          className="admin-icon-btn shrink-0"
                          disabled={resettingQr}
                          onClick={() => void handleResetQrWithPasscode()}
                        >
                          Unlock
                        </button>
                      </div>
                    ) : (
                      <p className="admin-hint">
                        Set <code>ADMIN_PASSCODE</code> in secrets to enable recovery.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {authError && (
              <div
                className="rounded-lg border border-destructive/40 bg-destructive/8 px-3 py-2 text-xs text-destructive"
                role="alert"
              >
                {authError}
              </div>
            )}

            <div>
              <label className="admin-hint block mb-1" htmlFor="admin-username">
                Username
              </label>
              <input
                id="admin-username"
                className="admin-input"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div>
              <label className="admin-hint block mb-1" htmlFor="admin-totp-code">
                6-digit code
              </label>
              <input
                id="admin-totp-code"
                className="admin-input font-mono text-base tracking-widest"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                value={code}
                onChange={(e) => {
                  setAuthError(null);
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                }}
              />
            </div>

            <button
              type="submit"
              className="primary-button w-full"
              disabled={verifying || !username.trim() || code.length !== 6}
            >
              <KeyRound size={15} />
              {verifying ? "Verifying…" : "Verify & sign in"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function AdminRouteGate() {
  const { adminAuthenticated, ready } = useChopGate();
  if (!ready && !adminAuthenticated) {
    return (
      <div className="simple-page dashboard-page admin-login-page">
        <div className="admin-panel flex min-h-[180px] items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    );
  }
  if (!adminAuthenticated) {
    return <AdminLoginGate />;
  }
  return <AdminDashboard />;
}

const TAB_TITLES: Record<AdminTab, string> = {
  board: "Overview",
  dispatch: "Orders",
  handover: "Handover",
  vendors: "Vendors",
  couriers: "Couriers",
  marketing: "Marketing",
  ledger: "Finances",
  approvals: "Approvals",
  tickets: "Tickets",
  deletions: "Deletions",
  audit: "Audit",
  settings: "Settings",
};

function AdminDashboard() {
  const queryClient = useQueryClient();
  const { adminTab, setAdminTab, signOutSession } = useChopGate();

  const {
    data: adminData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["admin-dashboard-data"],
    queryFn: () => getAdminDashboardDataFn(),
    refetchInterval: 10_000,
    retry: 1,
  });

  const [cmdOpen, setCmdOpen] = useState(false);
  const [orderSearch, setOrderSearch] = useState("");
  const [expandedOverviewOrderId, setExpandedOverviewOrderId] = useState<string | null>(null);
  const [announcementDraft, setAnnouncementDraft] = useState("");
  const [backupCourierDraft, setBackupCourierDraft] = useState("");
  const [savingBackupCourier, setSavingBackupCourier] = useState(false);
  const [runningEscalationSweep, setRunningEscalationSweep] = useState(false);
  const [securityBusyCourierId, setSecurityBusyCourierId] = useState<string | null>(null);

  // Destructive delete confirmations
  const [orderToDelete, setOrderToDelete] = useState<OrderDeleteTarget | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [vendorToDelete, setVendorToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deletingVendor, setDeletingVendor] = useState(false);
  const [courierToDelete, setCourierToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deletingCourier, setDeletingCourier] = useState(false);
  const [customerToDelete, setCustomerToDelete] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [deletingCustomer, setDeletingCustomer] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam && tabParam in TAB_TITLES) {
      setAdminTab(tabParam as AdminTab);
    }
  }, [setAdminTab]);

  useEffect(() => {
    if (!adminData?.settings) return;
    setAnnouncementDraft(adminData.settings.announcementBanner);
    setBackupCourierDraft(adminData.settings.backupCourierId ?? "");
  }, [adminData?.settings]);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
      queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
      queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
      queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
    ]);
  };

  if (isError) {
    return (
      <div className="simple-page max-w-md">
        <div className="admin-panel space-y-3">
          <strong className="text-sm">Could not load admin</strong>
          <p className="admin-hint">
            {error instanceof Error ? error.message : "Session check failed."}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="admin-icon-btn admin-icon-btn--primary"
              onClick={() => void refetch()}
            >
              Retry
            </button>
            <button type="button" className="admin-icon-btn" onClick={() => void signOutSession()}>
              Sign in
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading || !adminData) {
    return (
      <div className="simple-page">
        <p className="admin-hint">Loading…</p>
      </div>
    );
  }

  const {
    settings,
    handoverPoints,
    orders,
    incidents,
    supportTickets,
    accountDeletionRequests,
    vendors,
    couriers,
    courierBondLedger,
    customers,
    vendorPayouts = [],
    finances,
  } = adminData;

  const pendingDeletions = accountDeletionRequests.filter((r) => r.status === "pending");
  const pendingCouriers = couriers.filter((c) => c.status === "pending");
  const activeCouriersCount = couriers.filter((c) => c.status === "active").length;
  const recentOrders = orders.slice(0, 8);

  const runCourierSecurityAction = async (
    payload: Parameters<typeof manageCourierSecurityFn>[0]["data"],
    successMessage: string,
  ) => {
    setSecurityBusyCourierId(payload.courierId);
    try {
      await manageCourierSecurityFn({ data: payload });
      await refreshAll();
      toast.success(successMessage);
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.courier-security", err, "Could not update courier.", "general"),
      );
    } finally {
      setSecurityBusyCourierId(null);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!orderToDelete) return;
    setDeletingOrder(true);
    try {
      const res = await hardDeleteOrderFn({ data: { orderId: orderToDelete.id } });
      await refreshAll();
      toast.success(`Order ${res.deletedOrderNumber} deleted.`);
      setOrderToDelete(null);
    } catch (err) {
      toast.error(reportAndFormatError("admin.delete-order", err, "Could not delete.", "general"));
    } finally {
      setDeletingOrder(false);
    }
  };

  const handleConfirmDeleteVendor = async () => {
    if (!vendorToDelete) return;
    setDeletingVendor(true);
    try {
      await deleteVendorAdminFn({ data: { vendorId: vendorToDelete.id } });
      await Promise.all([refreshAll(), queryClient.invalidateQueries({ queryKey: ["catalog"] })]);
      toast.success(`${vendorToDelete.name} deleted.`);
      setVendorToDelete(null);
    } catch (err) {
      toast.error(reportAndFormatError("admin.delete-vendor", err, "Could not delete.", "general"));
    } finally {
      setDeletingVendor(false);
    }
  };

  const handleConfirmDeleteCourier = async () => {
    if (!courierToDelete) return;
    setDeletingCourier(true);
    try {
      await adminDeleteCourierFn({ data: { courierId: courierToDelete.id } });
      await refreshAll();
      toast.success(`${courierToDelete.name} deleted.`);
      setCourierToDelete(null);
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.delete-courier", err, "Could not delete.", "general"),
      );
    } finally {
      setDeletingCourier(false);
    }
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!customerToDelete) return;
    setDeletingCustomer(true);
    try {
      await adminDeleteCustomerFn({ data: { customerId: customerToDelete.id } });
      await refreshAll();
      toast.success(`${customerToDelete.name} deleted.`);
      setCustomerToDelete(null);
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.delete-customer", err, "Could not delete.", "general"),
      );
    } finally {
      setDeletingCustomer(false);
    }
  };

  return (
    <div className="simple-page dashboard-page dashboard-admin space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold tracking-tight text-foreground">
          {TAB_TITLES[adminTab]}
        </h1>
        <button
          type="button"
          className="admin-icon-btn"
          onClick={() => setCmdOpen(true)}
          aria-label="Quick search"
        >
          <Search size={13} />
          Search
          <kbd className="cg-mono-num ml-1 rounded border border-border bg-muted px-1 py-0.5 text-[10px] font-bold text-muted-foreground">
            ⌘K
          </kbd>
        </button>
      </div>

      <AdminCommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        orders={orders}
        vendors={vendors}
        couriers={couriers}
        payouts={vendorPayouts}
        onNavigateTab={(tab) => setAdminTab(tab)}
        onFocusOrderSearch={(q) => setOrderSearch(q)}
      />

      <AdminSlaExceptionsFeed
        orders={orders}
        payouts={vendorPayouts}
        onInspect={(targetTab, ref) => {
          setAdminTab(targetTab);
          if (targetTab === "dispatch" || targetTab === "board") {
            setOrderSearch(ref);
          }
        }}
      />

      {adminTab === "board" && (
        <div className="admin-shell-stack">
          <section className="admin-crimson-card space-y-4" aria-label="Live operations">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="admin-crimson-stats flex-1">
                <div>
                  <span className="admin-crimson-stat-label">Live orders</span>
                  <span className="admin-crimson-stat-value">{finances.ongoingOrders}</span>
                </div>
                <div>
                  <span className="admin-crimson-stat-label">Delivered</span>
                  <span className="admin-crimson-stat-value">{finances.deliveredOrders}</span>
                </div>
                <div>
                  <span className="admin-crimson-stat-label">GMV</span>
                  <span className="admin-crimson-stat-value">
                    {money(finances.totalGmvPesewas)}
                  </span>
                </div>
                <div>
                  <span className="admin-crimson-stat-label">Active couriers</span>
                  <span className="admin-crimson-stat-value">{activeCouriersCount}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={
                    settings.slotOpen
                      ? "admin-crimson-btn admin-crimson-btn--gold"
                      : "admin-crimson-btn"
                  }
                  onClick={async () => {
                    const next = !settings.slotOpen;
                    await updateAdminSettingsFn({ data: { slotOpen: next } });
                    await refreshAll();
                    toast.info(next ? "Slot open." : "Slot closed.");
                  }}
                >
                  {settings.slotOpen ? "Slot open" : "Slot closed"}
                </button>
                <button
                  type="button"
                  className="admin-crimson-btn"
                  onClick={async () => {
                    const next = !settings.maintenanceMode;
                    await updateAdminSettingsFn({ data: { maintenanceMode: next } });
                    await refreshAll();
                    toast.info(next ? "Maintenance ON." : "Maintenance OFF.");
                  }}
                >
                  <Wrench size={13} />
                  {settings.maintenanceMode ? "Maintenance ON" : "Maintenance"}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3 text-xs">
              <span className="opacity-80 tabular-nums">
                {settings.cutoffLabel} → {settings.handoverLabel}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1.5">
                  <span className="opacity-75">Run cap</span>
                  <button
                    type="button"
                    className="admin-crimson-btn min-h-[26px] px-2"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerRun: Math.max(5, settings.maxOrdersPerRun - 5) },
                      });
                      await refreshAll();
                    }}
                  >
                    −
                  </button>
                  <strong className="cg-mono-num">{settings.maxOrdersPerRun}</strong>
                  <button
                    type="button"
                    className="admin-crimson-btn min-h-[26px] px-2"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerRun: Math.min(40, settings.maxOrdersPerRun + 5) },
                      });
                      await refreshAll();
                    }}
                  >
                    +
                  </button>
                </div>

                <div className="inline-flex items-center gap-1.5">
                  <span className="opacity-75">Slot cap</span>
                  <button
                    type="button"
                    className="admin-crimson-btn min-h-[26px] px-2"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerSlot: Math.max(20, settings.maxOrdersPerSlot - 10) },
                      });
                      await refreshAll();
                    }}
                  >
                    −
                  </button>
                  <strong className="cg-mono-num">{settings.maxOrdersPerSlot}</strong>
                  <button
                    type="button"
                    className="admin-crimson-btn min-h-[26px] px-2"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerSlot: Math.min(120, settings.maxOrdersPerSlot + 10) },
                      });
                      await refreshAll();
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </section>

          {(pendingCouriers.length > 0 || pendingDeletions.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {pendingCouriers.length > 0 && (
                <button
                  type="button"
                  className="admin-icon-btn"
                  onClick={() => setAdminTab("approvals")}
                >
                  {pendingCouriers.length} pending courier(s) <ArrowRight size={12} />
                </button>
              )}
              {pendingDeletions.length > 0 && (
                <button
                  type="button"
                  className="admin-icon-btn admin-icon-btn--danger"
                  onClick={() => setAdminTab("deletions")}
                >
                  {pendingDeletions.length} deletion request(s) <ArrowRight size={12} />
                </button>
              )}
            </div>
          )}

          <section className="admin-panel">
            <div className="flex flex-wrap gap-2">
              <input
                className="admin-input flex-1 min-w-[200px]"
                value={announcementDraft}
                onChange={(e) => setAnnouncementDraft(e.target.value)}
                placeholder="Site-wide announcement banner..."
                aria-label="Announcement banner"
              />
              <button
                type="button"
                className="admin-icon-btn"
                onClick={async () => {
                  await updateAdminSettingsFn({
                    data: { announcementBanner: announcementDraft.trim() },
                  });
                  await refreshAll();
                  toast.success(announcementDraft.trim() ? "Banner published." : "Banner cleared.");
                }}
              >
                <Megaphone size={12} /> Publish
              </button>
            </div>
          </section>

          <section className="admin-panel space-y-3">
            <div className="admin-panel-head mb-0">
              <h2 className="admin-panel-title">Recent orders ({orders.length})</h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setAdminTab("dispatch")}
              >
                All orders <ArrowRight size={12} />
              </button>
            </div>
            {recentOrders.length === 0 ? (
              <p className="admin-hint">No orders yet.</p>
            ) : (
              <div className="admin-list">
                {recentOrders.map((o) => (
                  <AdminOrderRow
                    key={o.id}
                    order={o}
                    couriers={couriers}
                    expanded={expandedOverviewOrderId === o.id}
                    onToggle={() =>
                      setExpandedOverviewOrderId((prev) => (prev === o.id ? null : o.id))
                    }
                    onRefresh={refreshAll}
                    onRequestDelete={setOrderToDelete}
                  />
                ))}
              </div>
            )}
          </section>

          <AdminGrowthControls data={adminData} />
        </div>
      )}

      {adminTab === "dispatch" && (
        <AdminOrdersSection
          data={adminData}
          orderSearch={orderSearch}
          onOrderSearchChange={setOrderSearch}
          backupCourierDraft={backupCourierDraft}
          onBackupCourierDraftChange={setBackupCourierDraft}
          savingBackupCourier={savingBackupCourier}
          onSavingBackupCourierChange={setSavingBackupCourier}
          runningEscalationSweep={runningEscalationSweep}
          onRunningEscalationSweepChange={setRunningEscalationSweep}
          onRefresh={refreshAll}
          onRequestDeleteOrder={setOrderToDelete}
        />
      )}

      {adminTab === "handover" && (
        <AdminHandoverSection
          settings={settings}
          handoverPoints={handoverPoints}
          onRefresh={refreshAll}
        />
      )}

      {adminTab === "vendors" && (
        <AdminVendorsSection
          vendors={vendors}
          onRefresh={refreshAll}
          onRequestDeleteVendor={setVendorToDelete}
        />
      )}

      {adminTab === "couriers" && (
        <AdminCouriersSection
          couriers={couriers}
          orders={orders}
          settings={settings}
          courierBondLedger={courierBondLedger}
          securityBusyCourierId={securityBusyCourierId}
          onRunCourierSecurityAction={runCourierSecurityAction}
          onRefresh={refreshAll}
          onRequestDeleteCourier={setCourierToDelete}
        />
      )}

      {adminTab === "marketing" && <AdminMarketingPanel data={adminData} />}

      {adminTab === "ledger" && <AdminFinanceSection data={adminData} onRefresh={refreshAll} />}

      {adminTab === "approvals" && (
        <div className="admin-shell-stack">
          <Suspense fallback={<div className="admin-hint">Loading approvals…</div>}>
            <AdminPartnerApprovalsPanel
              couriers={couriers}
              vendors={vendors}
              settings={settings}
              securityBusyCourierId={securityBusyCourierId}
              onRunCourierSecurityAction={runCourierSecurityAction}
              onRefresh={refreshAll}
            />
          </Suspense>
          <AdminCustomersSection
            customers={customers}
            onRefresh={refreshAll}
            onRequestDeleteCustomer={setCustomerToDelete}
          />
          <AdminIncidentsSection incidents={incidents} onRefresh={refreshAll} />
        </div>
      )}

      {adminTab === "tickets" && (
        <AdminTicketsSection tickets={supportTickets} onRefresh={refreshAll} />
      )}

      {adminTab === "deletions" && (
        <AdminDeletionsSection requests={accountDeletionRequests} onRefresh={refreshAll} />
      )}

      {adminTab === "audit" && <AdminAuditSection data={adminData} />}

      {adminTab === "settings" && <AdminSettingsSection data={adminData} onRefresh={refreshAll} />}

      <AlertDialog
        open={Boolean(orderToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingOrder) setOrderToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete order #{orderToDelete?.orderNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently removes {orderToDelete?.orderNumber} ({orderToDelete?.vendorName}) across
              all portals.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingOrder}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deletingOrder}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteOrder();
              }}
            >
              {deletingOrder ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(vendorToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingVendor) setVendorToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete vendor “{vendorToDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes {vendorToDelete?.name} and its dishes from the storefront.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingVendor}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deletingVendor}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteVendor();
              }}
            >
              {deletingVendor ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(courierToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingCourier) setCourierToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete courier “{courierToDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently removes {courierToDelete?.name} from dispatch.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingCourier}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deletingCourier}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteCourier();
              }}
            >
              {deletingCourier ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(customerToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingCustomer) setCustomerToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete customer “{customerToDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently removes {customerToDelete?.name}’s account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingCustomer}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deletingCustomer}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteCustomer();
              }}
            >
              {deletingCustomer ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
