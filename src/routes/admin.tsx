import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import { Copy, KeyRound, Lock, RotateCcw, ShieldCheck } from "lucide-react";
import { catalogOptions, EMPTY_CATALOG, pageHead } from "@/lib/catalog";
import { useChopGate, type AdminTab } from "@/components/chopgate/provider";
import { AdminMarketingPanel } from "@/components/chopgate/admin-marketing-panel";
import {
  AdminCommandPalette,
  AdminSlaExceptionsFeed,
} from "@/components/chopgate/admin-modern-panels";
import {
  AdminOrdersSection,
  type OrderDeleteTarget,
} from "@/components/chopgate/admin-orders-section";
import { AdminOverviewBento } from "@/components/chopgate/admin-overview-bento";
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
    refetchInterval: (query) => {
      const orders = query.state.data?.orders ?? [];
      const hasActive = orders.some(
        (o) => !["delivered", "cancelled", "locked"].includes(o.status),
      );
      return hasActive ? 4_000 : 15_000;
    },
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
    if (typeof window === "undefined") return;
    const onOpenCmd = () => setCmdOpen(true);
    window.addEventListener("chopify:open-admin-cmd", onOpenCmd);
    return () => window.removeEventListener("chopify:open-admin-cmd", onOpenCmd);
  }, []);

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
      <div className="simple-page dashboard-page dashboard-admin space-y-4">
        <div className="admin-card h-[190px] animate-pulse bg-white/80" />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="admin-card h-[240px] animate-pulse bg-white/80 lg:col-span-7" />
          <div className="admin-card h-[240px] animate-pulse bg-white/80 lg:col-span-5" />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="admin-card h-[180px] animate-pulse bg-white/80" />
          <div className="admin-card h-[180px] animate-pulse bg-white/80" />
          <div className="admin-card h-[180px] animate-pulse bg-white/80" />
        </div>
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
  } = adminData;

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

      {adminTab !== "board" && (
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
      )}

      {adminTab === "board" && (
        <AdminOverviewBento
          data={adminData}
          announcementDraft={announcementDraft}
          onAnnouncementDraftChange={setAnnouncementDraft}
          expandedOverviewOrderId={expandedOverviewOrderId}
          onToggleOverviewOrder={(id) =>
            setExpandedOverviewOrderId((prev) => (prev === id ? null : id))
          }
          onNavigateTab={(tab) => setAdminTab(tab)}
          onFocusOrderSearch={(q) => setOrderSearch(q)}
          onRefresh={refreshAll}
          onRequestDeleteOrder={setOrderToDelete}
        />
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
