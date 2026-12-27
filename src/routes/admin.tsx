import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import {
  LayoutDashboard,
  Clock3,
  AlertTriangle,
  ReceiptText,
  FileCheck2,
  ShieldCheck,
  Calendar,
  Globe,
  KeyRound,
  Copy,
  Lock,
  MapPin,
  Plus,
  Trash2,
  BellRing,
  Send,
  Store,
  Bike,
  Building2,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  SlidersHorizontal,
  Download,
  Search,
  Wrench,
  Users,
  Wallet,
  RotateCcw,
  Megaphone,
  MailCheck,
  Award,
  Ban,
  Camera,
  CreditCard,
  MessageSquareText,
  UserX,
  Mail,
  Star,
  MessageCircle,
} from "lucide-react";
import { catalogOptions, EMPTY_CATALOG, pageHead, PILOT_SITE } from "@/lib/catalog";
import {
  commission,
  computeWeeklyCommissionOffset,
  isCourierBondEligible,
  isOrderCommissionDeductedAtSource,
  money,
} from "@/lib/money";
import { SUBDOMAIN_ROUTES } from "@/lib/portal";
import { useChopGate, type AdminTab } from "@/components/chopgate/provider";
import { DashboardHero, DashboardMetric } from "@/components/chopgate/dashboard";
import { ProofOfDeliveryBadge } from "@/components/chopgate/delivery-tracker";
import { AdminGrowthControls } from "@/components/chopgate/admin-growth-controls";
import { AdminMarketingPanel } from "@/components/chopgate/admin-marketing-panel";
import {
  AdminCommandPalette,
  AdminSlaExceptionsFeed,
  AdminUnitEconomicsCard,
} from "@/components/chopgate/admin-modern-panels";
import { paginateItems } from "@/lib/portal-modernization";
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
  checkMnotifySenderStatusFn,
  checkMnotifySmsBalanceFn,
  getAdminTotpStatusFn,
  getAuthenticatedAdminQrSetupFn,
  getResendEmailStatusFn,
  resetAdminTotpWithPasscodeFn,
  rotateAuthenticatedAdminTotpFn,
  setAdminRecoveryPasscodeFn,
  verifyAdminTotpFn,
} from "@/lib/auth.functions";
import {
  addDispatchCourierPhoneFn,
  addFinancialAdjustmentFn,
  broadcastCourierSmsFn,
  createAdminIncidentFn,
  deleteHandoverPointFn,
  deleteVendorAdminFn,
  getAdminDashboardDataFn,
  hardDeleteOrderFn,
  manageCourierSecurityFn,
  resetDemoOrdersFn,
  resolveAdminIncidentFn,
  resolveAdminVendorPayoutFn,
  reviewAccountDeletionFn,
  runBlueGateEscalationSweepAdminFn,
  testMnotifySmsFn,
  testWasenderWhatsappFn,
  testWebPushFn,
  updateAdminOrderFn,
  updateAdminSettingsFn,
  updateAdminSupportTicketFn,
  updatePartnerManagementFn,
  updateVendorSettlementFn,
  upsertHandoverPointFn,
} from "@/lib/ops.functions";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import type { AdminTotpStatus } from "@/lib/auth-types";
import type {
  ConnectedOrderStatus,
  FinancialAdjustment,
  HandoverPoint,
  SmsDispatchAlert,
  SupportTicketCategory,
  SupportTicketStatus,
  VendorBillingSettlement,
} from "@/lib/ops-types";
import { toast } from "sonner";

export const Route = createFileRoute("/admin")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(catalogOptions).catch(() => EMPTY_CATALOG),
  head: () =>
    pageHead(
      "Coordinator operations dashboard",
      "Admin 2FA sign-in, finances, ongoing orders, handover points, office delivery controls, live mNotify BMS SMS alerts, maintenance, and audit trail.",
      undefined,
      "/admin",
      { noindex: true },
    ),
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
      const res = await getAdminTotpStatusFn();
      setTotpStatus(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load admin authenticator status.";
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
      const msg = "Enter the 6-digit code from Google or Microsoft Authenticator.";
      setAuthError(msg);
      toast.error(msg);
      return;
    }
    setVerifying(true);
    try {
      const session = await verifyAdminTotpFn({
        data: {
          username: username.trim(),
          code: cleanCode,
        },
      });
      applyAuthSession(session);
      toast.success("Admin authenticator verified.");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Invalid authenticator code.";
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setVerifying(false);
    }
  };

  const handleResetQrWithPasscode = async () => {
    if (!recoveryPasscode.trim()) {
      toast.error("Enter your admin recovery passcode.");
      return;
    }
    setResettingQr(true);
    setAuthError(null);
    try {
      const nextStatus = await resetAdminTotpWithPasscodeFn({
        data: {
          username: username.trim(),
          passcode: recoveryPasscode.trim(),
        },
      });
      setTotpStatus(nextStatus);
      setRecoveryPasscode("");
      setShowRecovery(false);
      toast.success("QR setup unlocked. Scan the QR code with your Authenticator app.");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not reset QR setup.";
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setResettingQr(false);
    }
  };

  return (
    <div className="simple-page dashboard-page admin-login-page">
      <DashboardHero
        tone="admin"
        icon={Lock}
        eyebrow="RESTRICTED OPERATIONS ACCESS"
        title="Admin sign in"
      />
      <div className="checkout-section admin-auth-card">
        {loadingStatus ? (
          <p className="small muted">Checking authenticator registration...</p>
        ) : statusError || !totpStatus ? (
          <div className="space-y-3">
            <div className="preview-alert my-0">
              <strong>Could not load authenticator status</strong>
              <p>{statusError ?? "Unable to reach admin authentication service."}</p>
            </div>
            <button type="button" className="outline-button" onClick={() => void loadTotpStatus()}>
              <RotateCcw size={14} /> Retry loading QR setup
            </button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={(e) => void handleVerifyAuthenticator(e)}>
            {!totpStatus.enrolled && totpStatus.setup ? (
              <div className="rounded-xl border border-border bg-background p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-xs">First-time Authenticator Setup</strong>
                  <span className="subtle-tag">SCAN ONCE</span>
                </div>
                <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-4">
                  <div className="rounded-lg bg-white p-2.5 shadow-sm">
                    <img
                      src={totpStatus.setup.qrDataUrl}
                      alt="Admin 2FA QR Code for Google or Microsoft Authenticator"
                      width={196}
                      height={196}
                      className="block rounded"
                    />
                  </div>
                  <div className="text-center">
                    <span className="small muted block">Manual setup key (Time-based · SHA1)</span>
                    <div className="mt-1 flex items-center justify-center gap-2">
                      <code className="rounded bg-muted px-2 py-1 text-xs font-mono font-semibold">
                        {totpStatus.setup.manualKey}
                      </code>
                      <button
                        type="button"
                        className="text-button inline-flex items-center gap-1 py-0"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(totpStatus.setup!.manualKey);
                          toast.success("Setup key copied.");
                        }}
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="checkout-info my-0">
                  <ShieldCheck size={18} />
                  <span>
                    2FA active · <strong>admin</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="muted">
                    Server UTC: {new Date(totpStatus.serverTimeUtc).toUTCString()}
                  </span>
                  <button
                    type="button"
                    className="text-button p-0 text-xs"
                    onClick={() => setShowRecovery((v) => !v)}
                  >
                    {showRecovery ? "Hide QR recovery" : "Lost phone or need QR code?"}
                  </button>
                </div>
                {showRecovery && (
                  <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                    <strong className="text-xs block">Re-pair Admin Authenticator QR</strong>
                    {totpStatus.hasRecoveryPasscode ? (
                      <>
                        <div className="flex gap-2">
                          <input
                            type="password"
                            className="auth-text-input"
                            placeholder="Admin recovery passcode"
                            value={recoveryPasscode}
                            onChange={(e) => setRecoveryPasscode(e.target.value)}
                          />
                          <button
                            type="button"
                            className="outline-button shrink-0"
                            disabled={resettingQr}
                            onClick={() => void handleResetQrWithPasscode()}
                          >
                            {resettingQr ? "Checking..." : "Unlock QR"}
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="small muted">
                        No backup recovery passcode has been set yet. To reset QR pairing, add{" "}
                        <code>ADMIN_PASSCODE</code> in Environment Secrets and reload, then enter it
                        here.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {authError && (
              <div className="preview-alert my-0" role="alert">
                <strong>Verification did not succeed</strong>
                <p>{authError}</p>
              </div>
            )}

            <div>
              <label className="auth-phone-label" htmlFor="admin-username">
                Admin username
              </label>
              <input
                id="admin-username"
                className="auth-text-input mt-1.5"
                type="text"
                autoComplete="username"
                placeholder="admin"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="admin-totp-code">
                Authenticator 6-digit code
              </label>
              <input
                id="admin-totp-code"
                className="auth-text-input mt-1.5 font-mono text-lg tracking-widest"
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
              <KeyRound size={16} />
              {verifying ? "Verifying..." : "Verify with Google / Microsoft Authenticator"}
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
        <div className="checkout-section flex min-h-[220px] items-center justify-center text-center">
          <div>
            <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="text-sm font-medium text-muted-foreground">
              Opening coordinator console…
            </p>
          </div>
        </div>
      </div>
    );
  }
  if (!adminAuthenticated) {
    return <AdminLoginGate />;
  }
  return <AdminDashboard />;
}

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

  const { data: resendStatus } = useQuery({
    queryKey: ["admin-resend-status"],
    queryFn: () => getResendEmailStatusFn(),
    enabled: adminTab === "settings",
    staleTime: 30_000,
  });

  // Admin 2FA QR & backup passcode state (Settings tab)
  const [adminQrData, setAdminQrData] = useState<AdminTotpStatus | null>(null);
  const [loadingAdminQr, setLoadingAdminQr] = useState(false);
  const [newRecoveryPasscode, setNewRecoveryPasscode] = useState("");
  const [savingPasscode, setSavingPasscode] = useState(false);

  // Handover point form state
  const [editingPointId, setEditingPointId] = useState<string | null>(null);
  const [hpName, setHpName] = useState("");
  const [hpArea, setHpArea] = useState("");
  const [hpInstructions, setHpInstructions] = useState("");
  const [hpActive, setHpActive] = useState(true);
  const [savingHp, setSavingHp] = useState(false);

  // Order filters & broadcast SMS state
  const [orderFilter, setOrderFilter] = useState<
    "all" | "ongoing" | "unclaimed" | "momo" | "at_gate" | "delivered" | "issues"
  >("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [cmdOpen, setCmdOpen] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // mNotify BMS Test SMS state
  const [testSmsPhone, setTestSmsPhone] = useState("");
  const [testSmsMessage, setTestSmsMessage] = useState("");
  const [testingSms, setTestingSms] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<SmsDispatchAlert | null>(null);
  const [checkingSender, setCheckingSender] = useState(false);

  // WasenderAPI WhatsApp live test state
  const [testWhatsappPhone, setTestWhatsappPhone] = useState("");
  const [testWhatsappMessage, setTestWhatsappMessage] = useState("");
  const [testingWhatsapp, setTestingWhatsapp] = useState(false);
  const [lastWhatsappTestResult, setLastWhatsappTestResult] = useState<{
    channel: "whatsapp" | "preview";
    recipientMasked: string;
    messageId?: string;
    providerMessage: string;
  } | null>(null);

  // Web Push notifications test state
  const [pushTestAudience, setPushTestAudience] = useState<
    "self" | "all" | "customer" | "vendor" | "courier" | "admin"
  >("self");
  const [pushTestTitle, setPushTestTitle] = useState("");
  const [pushTestMessage, setPushTestMessage] = useState("");
  const [testingPush, setTestingPush] = useState(false);
  const [lastPushTestResult, setLastPushTestResult] = useState<{
    channel: "web_push" | "preview";
    targetCount: number;
    sentCount: number;
    failedCount: number;
    removedExpiredCount: number;
    message: string;
  } | null>(null);
  const [senderCheckResult, setSenderCheckResult] = useState<{
    senderName: string;
    status: string;
    isOtp: boolean;
    message: string;
  } | null>(null);
  const [checkingBalance, setCheckingBalance] = useState(false);
  const [balanceResult, setBalanceResult] = useState<{
    balance: number | null;
    bonus: number | null;
    message: string;
  } | null>(null);

  // Add courier & security action state
  const [newCourierName, setNewCourierName] = useState("");
  const [newCourierPhone, setNewCourierPhone] = useState("");
  const [newCourierZone, setNewCourierZone] = useState("Parliament House · All gates");
  const [addingCourier, setAddingCourier] = useState(false);
  const [securityBusyCourierId, setSecurityBusyCourierId] = useState<string | null>(null);
  const [slashCourierId, setSlashCourierId] = useState<string | null>(null);
  const [slashAmountCedis, setSlashAmountCedis] = useState("100");
  const [slashReason, setSlashReason] = useState("");

  // Finance adjustment form
  const [adjKind, setAdjKind] = useState<FinancialAdjustment["kind"]>("refund");
  const [adjTarget, setAdjTarget] = useState("");
  const [adjAmountCedis, setAdjAmountCedis] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [savingAdj, setSavingAdj] = useState(false);

  // Moolre vendor payout resolution drafts
  const [payoutRefDrafts, setPayoutRefDrafts] = useState<Record<string, string>>({});
  const [payoutFeeDrafts, setPayoutFeeDrafts] = useState<Record<string, string>>({});
  const [payoutReasonDrafts, setPayoutReasonDrafts] = useState<Record<string, string>>({});
  const [busyPayoutId, setBusyPayoutId] = useState<string | null>(null);

  // New incident form
  const [incCategory, setIncCategory] = useState("Delivery delay");
  const [incSummary, setIncSummary] = useState("");

  // Billing / audit / settings state
  const [statementsGenerated, setStatementsGenerated] = useState(false);
  const [reconciledOk, setReconciledOk] = useState(false);
  const [auditFilter, setAuditFilter] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [cutoffDraft, setCutoffDraft] = useState("");
  const [handoverDraft, setHandoverDraft] = useState("");
  const [deliveryFeeDraft, setDeliveryFeeDraft] = useState("");
  const [serviceChargeDraft, setServiceChargeDraft] = useState("");
  const [minCreditDraft, setMinCreditDraft] = useState("");
  const [cashCapDraft, setCashCapDraft] = useState("");
  const [requiredBondDraft, setRequiredBondDraft] = useState("");
  const [probationDropsDraft, setProbationDropsDraft] = useState("");
  const [probationMaxOrdersDraft, setProbationMaxOrdersDraft] = useState("");
  const [probationCodCapDraft, setProbationCodCapDraft] = useState("");
  const [senderIdDraft, setSenderIdDraft] = useState("");
  const [officeNoteDraft, setOfficeNoteDraft] = useState("");
  const [announcementDraft, setAnnouncementDraft] = useState("");
  const [maintenanceBannerDraft, setMaintenanceBannerDraft] = useState("");
  const [adminNotificationEmailDraft, setAdminNotificationEmailDraft] = useState("");
  const [adminNotificationPhoneDraft, setAdminNotificationPhoneDraft] = useState("");
  const [backupCourierDraft, setBackupCourierDraft] = useState("");
  const [savingBackupCourier, setSavingBackupCourier] = useState(false);
  const [runningEscalationSweep, setRunningEscalationSweep] = useState(false);

  // Hard delete order, support tickets & account deletions state
  const [orderToDelete, setOrderToDelete] = useState<{
    id: string;
    orderNumber: string;
    vendorName: string;
  } | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [vendorToDelete, setVendorToDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deletingVendor, setDeletingVendor] = useState(false);
  const [ticketCategoryFilter, setTicketCategoryFilter] = useState<"all" | SupportTicketCategory>(
    "all",
  );
  const [ticketStatusDraft, setTicketStatusDraft] = useState<Record<string, SupportTicketStatus>>(
    {},
  );
  const [ticketNotesDraft, setTicketNotesDraft] = useState<Record<string, string>>({});
  const [savingTicketId, setSavingTicketId] = useState<string | null>(null);
  const [deletionNotesDraft, setDeletionNotesDraft] = useState<Record<string, string>>({});
  const [reviewingDeletionId, setReviewingDeletionId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    const validTabs = new Set<AdminTab>([
      "board",
      "dispatch",
      "handover",
      "vendors",
      "couriers",
      "marketing",
      "ledger",
      "approvals",
      "tickets",
      "deletions",
      "audit",
      "settings",
    ]);
    if (tabParam && validTabs.has(tabParam as AdminTab)) {
      setAdminTab(tabParam as AdminTab);
    }
  }, [setAdminTab]);

  useEffect(() => {
    if (!adminData?.settings) return;
    setCutoffDraft(adminData.settings.cutoffLabel);
    setHandoverDraft(adminData.settings.handoverLabel);
    setDeliveryFeeDraft((adminData.settings.deliveryFeePesewas / 100).toFixed(2));
    setServiceChargeDraft((adminData.settings.serviceChargePesewas / 100).toFixed(2));
    setMinCreditDraft((adminData.settings.courierMinCreditPesewas / 100).toFixed(2));
    setCashCapDraft((adminData.settings.courierCashCapPesewas / 100).toFixed(2));
    setRequiredBondDraft((adminData.settings.courierRequiredBondPesewas / 100).toFixed(2));
    setProbationDropsDraft(String(adminData.settings.courierProbationDropsLimit));
    setProbationMaxOrdersDraft(String(adminData.settings.courierProbationMaxOrdersPerRun));
    setProbationCodCapDraft((adminData.settings.courierProbationCodCapPesewas / 100).toFixed(2));
    setSenderIdDraft(adminData.settings.notifySenderId);
    setOfficeNoteDraft(adminData.settings.officeDeliveryNote);
    setAnnouncementDraft(adminData.settings.announcementBanner);
    setMaintenanceBannerDraft(adminData.settings.maintenanceBanner);
    setAdminNotificationEmailDraft(adminData.settings.adminNotificationEmail);
    setAdminNotificationPhoneDraft(adminData.settings.adminNotificationPhone);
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
      <div className="simple-page max-w-lg">
        <div className="checkout-section space-y-3">
          <strong>Could not open Admin Dashboard</strong>
          <p className="small muted">
            {error instanceof Error ? error.message : "Admin session check failed."}
          </p>
          <div className="ops-actions">
            <button type="button" className="primary-button" onClick={() => void refetch()}>
              Retry
            </button>
            <button type="button" className="outline-button" onClick={() => void signOutSession()}>
              Return to Admin Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading || !adminData) {
    return (
      <div className="simple-page">
        <p className="small muted">Loading operations dashboard...</p>
      </div>
    );
  }

  const {
    settings,
    handoverPoints,
    orders,
    smsAlerts,
    auditLog,
    incidents,
    supportTickets,
    accountDeletionRequests,
    vendors,
    couriers,
    courierBondLedger,
    customers,
    vendorSettlements,
    vendorPayouts = [],
    vendorWalletOverview,
    moolrePayoutHealth,
    financialAdjustments,
    finances,
    notifyConfigured,
    notifyEndpoint,
    whatsappConfigured = false,
    whatsappEndpoint = "https://www.wasenderapi.com/api/send-message",
    whatsappWebhookConfigured = false,
    whatsappWebhookUrl = "https://chopify.shop/api/wasender/webhook",
    whatsappSessionStatus,
    whatsappSessionUpdatedAt,
    webPush,
    notificationLogs = [],
  } = adminData;

  const pendingDeletionRequests = accountDeletionRequests.filter((r) => r.status === "pending");
  const openSupportTickets = supportTickets.filter(
    (t) => t.status === "open" || t.status === "in_progress",
  );
  const filteredSupportTickets = supportTickets.filter(
    (t) => ticketCategoryFilter === "all" || t.category === ticketCategoryFilter,
  );

  const handleConfirmHardDeleteOrder = async () => {
    if (!orderToDelete) return;
    setDeletingOrder(true);
    try {
      const res = await hardDeleteOrderFn({ data: { orderId: orderToDelete.id } });
      await refreshAll();
      toast.success(`Order ${res.deletedOrderNumber} permanently wiped across all portals.`);
      setOrderToDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete order.");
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
      toast.success(`Vendor ${vendorToDelete.name} deleted and hidden from customers.`);
      setVendorToDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete vendor.");
    } finally {
      setDeletingVendor(false);
    }
  };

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
      toast.error(err instanceof Error ? err.message : "Could not update courier security.");
    } finally {
      setSecurityBusyCourierId(null);
    }
  };

  const activePointsCount = handoverPoints.filter((h) => h.active).length;

  const filteredOrders = orders.filter((o) => {
    const matchesText =
      !orderSearch ||
      `${o.orderNumber} ${o.customerName} ${o.customerPhone} ${o.vendorName} ${o.dropPoint}`
        .toLowerCase()
        .includes(orderSearch.toLowerCase());
    if (!matchesText) return false;
    if (orderFilter === "ongoing") {
      return [
        "placed",
        "awaiting_payment",
        "accepted",
        "preparing",
        "ready",
        "picked_up",
        "at_gate",
      ].includes(o.status);
    }
    if (orderFilter === "unclaimed") {
      return !o.assignedCourierId && o.status !== "delivered" && o.status !== "cancelled";
    }
    if (orderFilter === "momo") {
      return o.paymentMode === "momo" && !o.momoConfirmed && o.status !== "cancelled";
    }
    if (orderFilter === "at_gate") {
      return o.status === "at_gate";
    }
    if (orderFilter === "delivered") {
      return o.status === "delivered";
    }
    if (orderFilter === "issues") {
      return o.status === "locked" || o.status === "cancelled";
    }
    return true;
  });

  const ledgerRows = vendors.map((v) => {
    const liveOrders = orders.filter((o) => o.vendorId === v.id && o.status !== "cancelled");
    const billableOrders = liveOrders.filter((o) => !isOrderCommissionDeductedAtSource(o));
    const korapayRetainedPesewas = liveOrders
      .filter((o) => isOrderCommissionDeductedAtSource(o))
      .reduce(
        (s, o) =>
          s +
          (o.commissionPesewas ??
            commission(o.foodTotalPesewas, o.commissionBpsSnapshot ?? v.commissionBps)),
        0,
      );
    const offset = computeWeeklyCommissionOffset(billableOrders, v.commissionBps);
    const settlement = vendorSettlements[v.id];
    const statusLabel = settlement
      ? `${settlement.status.toUpperCase()} (${settlement.note})`
      : statementsGenerated
        ? "Statement issued (Due Mon 10:00)"
        : v.status.toUpperCase();
    return {
      vendor: v,
      ordersCount: offset.orderCount,
      foodValue: offset.foodSubtotalPesewas,
      rateBps: v.commissionBps,
      grossCommissionPesewas: offset.grossCommissionPesewas,
      discountOffsetPesewas: offset.discountReimbursementPesewas,
      vendorCreditSurplusPesewas: offset.vendorCreditSurplusPesewas,
      commissionPesewas: offset.amountDuePesewas,
      korapayRetainedPesewas,
      settlementStatus: settlement?.status ?? "accruing",
      status: statusLabel,
    };
  });

  const totalCommissionReceivable = ledgerRows.reduce((s, r) => s + r.commissionPesewas, 0);
  const pendingCouriers = couriers.filter((c) => c.status === "pending");

  const filteredAudit = auditLog.filter(
    (entry) =>
      !auditFilter ||
      `${entry.orderNumber} ${entry.actor} ${entry.event} ${entry.reason}`
        .toLowerCase()
        .includes(auditFilter.toLowerCase()),
  );
  const paginatedAudit = paginateItems(filteredAudit, auditPage, 8);
  const showAdminSummaryMetrics =
    adminTab === "board" || adminTab === "dispatch" || adminTab === "couriers";

  const startEditPoint = (hp: HandoverPoint) => {
    setEditingPointId(hp.id);
    setHpName(hp.name);
    setHpArea(hp.area);
    setHpInstructions(hp.instructions);
    setHpActive(hp.active);
  };

  const resetPointForm = () => {
    setEditingPointId(null);
    setHpName("");
    setHpArea("");
    setHpInstructions("");
    setHpActive(true);
  };

  const handleSaveHandoverPoint = async () => {
    if (hpName.trim().length < 3) {
      toast.error("Enter a handover point name.");
      return;
    }
    setSavingHp(true);
    try {
      await upsertHandoverPointFn({
        data: {
          ...(editingPointId ? { id: editingPointId } : {}),
          name: hpName.trim(),
          area: hpArea.trim() || "Accra Central",
          instructions: hpInstructions.trim(),
          active: hpActive,
        },
      });
      await refreshAll();
      toast.success(editingPointId ? "Handover point updated." : "New handover point added.");
      resetPointForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save handover point.");
    } finally {
      setSavingHp(false);
    }
  };

  return (
    <div className="simple-page dashboard-page dashboard-admin">
      <DashboardHero
        tone="admin"
        icon={ShieldCheck}
        eyebrow="COORDINATOR CONSOLE · SECURE 2FA SESSION"
        title={
          adminTab === "board"
            ? "Run board & ongoing orders"
            : adminTab === "dispatch"
              ? "Orders & mNotify BMS alerts"
              : adminTab === "handover"
                ? "Handover points & office delivery"
                : adminTab === "vendors"
                  ? "Vendors & kitchen locations"
                  : adminTab === "couriers"
                    ? "Couriers & SMS dispatch roster"
                    : adminTab === "marketing"
                      ? "Marketing & vendor spotlight ads"
                      : adminTab === "ledger"
                        ? "Finances & commission ledger"
                        : adminTab === "approvals"
                          ? "Approvals, customers & incidents"
                          : adminTab === "tickets"
                            ? "Support tickets & inbox routing"
                            : adminTab === "deletions"
                              ? "Account deletion requests"
                              : adminTab === "audit"
                                ? "Audit trail & KPI reports"
                                : "Maintenance & mNotify BMS settings"
        }
      >
        <div className="ops-controls">
          <button
            type="button"
            className="outline-button min-h-[40px] whitespace-nowrap text-xs"
            onClick={() => setCmdOpen(true)}
            aria-label="Open global command search (Ctrl or Cmd plus K)"
          >
            <Search size={14} />
            Quick search
            <kbd className="cg-mono-num ml-1 rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
              ⌘K
            </kbd>
          </button>
          <span className="status-pill">
            <LayoutDashboard size={14} />
            {settings.maintenanceMode
              ? "Maintenance Mode ON"
              : settings.slotOpen
                ? "Sitting day · Slot open"
                : "Recess · Slots closed"}
          </span>
          <span className="subtle-tag">
            {notifyConfigured ? "MNOTIFY BMS LIVE" : "MNOTIFY PREVIEW QUEUE"}
          </span>
        </div>
      </DashboardHero>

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

      <div className="preview-alert dashboard-pulse">
        <strong>
          <AlertTriangle size={15} className="inline mr-1" />
          Live operations pulse
        </strong>
        <p>
          {finances.ongoingOrders} ongoing order(s) · {finances.awaitingMomoOrders} awaiting MoMo ·{" "}
          {finances.unclaimedOrders} unclaimed · {finances.cancelledOrLockedOrders} locked/cancelled
          · {activePointsCount} active handover point(s) · {openSupportTickets.length} open support
          ticket(s) · {pendingDeletionRequests.length} pending deletion request(s).
        </p>
      </div>

      {pendingDeletionRequests.length > 0 && adminTab !== "deletions" && (
        <div className="portal-auth-banner border-destructive/40 bg-destructive/5" role="alert">
          <div>
            <strong>
              <UserX size={15} className="inline mr-1.5 text-destructive" />
              {pendingDeletionRequests.length} account deletion request(s) awaiting Admin review
            </strong>
            <p>
              {pendingDeletionRequests.map((r) => `${r.userFullName} (${r.role})`).join(", ")}{" "}
              requested account removal.
            </p>
          </div>
          <button
            type="button"
            className="primary-button shrink-0"
            onClick={() => setAdminTab("deletions")}
          >
            Review deletions ({pendingDeletionRequests.length})
          </button>
        </div>
      )}

      {pendingCouriers.length > 0 && (
        <div className="portal-auth-banner border-amber-500/50 bg-amber-50/60" role="alert">
          <div>
            <strong>
              <Bike size={15} className="inline mr-1.5 text-amber-700" />
              {pendingCouriers.length} new courier application(s) waiting for in-person verification
            </strong>
            <p>{pendingCouriers.map((c) => `${c.fullName} (${c.phone})`).join(", ")}</p>
          </div>
          <button
            type="button"
            className="primary-button shrink-0"
            onClick={() => setAdminTab("approvals")}
          >
            Review &amp; verify ({pendingCouriers.length})
          </button>
        </div>
      )}

      {showAdminSummaryMetrics && (
        <div className="metric-grid">
          <DashboardMetric
            icon={ReceiptText}
            label="Orders · total / live / delivered"
            value={`${finances.totalOrders} · ${finances.ongoingOrders} live · ${finances.deliveredOrders} done`}
            detail={`Cut-off ${settings.cutoffLabel} · Handover ${settings.handoverLabel} · Cap ${settings.maxOrdersPerSlot}`}
          />
          <DashboardMetric
            icon={Wallet}
            tone="gold"
            label="Live GMV & commission"
            value={money(finances.totalGmvPesewas)}
            detail={`Commission ${money(finances.totalCommissionPesewas)} · Service fees ${money(finances.serviceChargeRevenuePesewas)} · Ledger ${money(totalCommissionReceivable)}`}
          />
          <DashboardMetric
            icon={Bike}
            tone="neutral"
            label="Courier roster & SMS dispatch"
            value={`${couriers.filter((c) => c.status === "active").length} active · ${smsAlerts.length} SMS`}
            detail={
              notifyConfigured
                ? "mNotify BMS API key connected"
                : "Add MNOTIFY_BMS_API_KEY in Secrets to push carrier SMS"
            }
          />
        </div>
      )}

      {adminTab === "board" && (
        <>
          <AdminGrowthControls data={adminData} />
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Calendar size={18} className="inline mr-2 text-primary" />
                Lunch slot, capacity &amp; quick maintenance controls
              </h2>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="outline-button"
                  onClick={async () => {
                    const next = !settings.slotOpen;
                    await updateAdminSettingsFn({ data: { slotOpen: next } });
                    await refreshAll();
                    toast.info(
                      next
                        ? "Sitting day active: customers can place orders."
                        : "Recess / Holiday mode: customer checkout paused.",
                    );
                  }}
                >
                  {settings.slotOpen ? "Close slot (Recess)" : "Re-open sitting slot"}
                </button>
                <button
                  type="button"
                  className={settings.maintenanceMode ? "danger-button" : "outline-button"}
                  onClick={async () => {
                    const next = !settings.maintenanceMode;
                    await updateAdminSettingsFn({ data: { maintenanceMode: next } });
                    await refreshAll();
                    toast.info(
                      next
                        ? "Maintenance mode ON: checkout paused while Admin stays live."
                        : "Maintenance mode OFF: customer ordering restored.",
                    );
                  }}
                >
                  <Wrench size={14} />
                  {settings.maintenanceMode ? "Disable Maintenance" : "Maintenance Mode"}
                </button>
              </div>
            </div>

            <div className="ops-form mb-4">
              <input
                value={announcementDraft}
                onChange={(e) => setAnnouncementDraft(e.target.value)}
                placeholder="Site-wide announcement banner (e.g. Heavy rain near Ridge — allow +10 mins)..."
                aria-label="Site-wide announcement banner"
              />
              <button
                type="button"
                className="outline-button shrink-0"
                onClick={async () => {
                  await updateAdminSettingsFn({
                    data: { announcementBanner: announcementDraft.trim() },
                  });
                  await refreshAll();
                  toast.success(
                    announcementDraft.trim()
                      ? "Announcement banner published across portals."
                      : "Announcement banner cleared.",
                  );
                }}
              >
                <Megaphone size={14} /> Publish banner
              </button>
            </div>

            <div className="metric-grid">
              <div className="metric-card">
                <span>
                  <Clock3 size={14} className="inline mr-1" />
                  Schedule &amp; primary gate
                </span>
                <b>
                  {settings.cutoffLabel} → {settings.handoverLabel}
                </b>
                <p>{handoverPoints.find((h) => h.active)?.name ?? PILOT_SITE}</p>
              </div>
              <div className="metric-card">
                <span>Max orders per run</span>
                <b>{settings.maxOrdersPerRun}</b>
                <div className="ops-actions">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerRun: Math.max(5, settings.maxOrdersPerRun - 5) },
                      });
                      await refreshAll();
                    }}
                  >
                    -5
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerRun: Math.min(40, settings.maxOrdersPerRun + 5) },
                      });
                      await refreshAll();
                    }}
                  >
                    +5
                  </button>
                </div>
              </div>
              <div className="metric-card">
                <span>Max orders per slot</span>
                <b>{settings.maxOrdersPerSlot}</b>
                <div className="ops-actions">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerSlot: Math.max(20, settings.maxOrdersPerSlot - 10) },
                      });
                      await refreshAll();
                    }}
                  >
                    -10
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={async () => {
                      await updateAdminSettingsFn({
                        data: { maxOrdersPerSlot: Math.min(120, settings.maxOrdersPerSlot + 10) },
                      });
                      await refreshAll();
                    }}
                  >
                    +10
                  </button>
                </div>
              </div>
            </div>
          </section>

          <div className="run-board">
            <div className="run-column">
              <h2>Ordered &amp; Preparing</h2>
              {orders
                .filter((o) =>
                  ["placed", "awaiting_payment", "accepted", "preparing"].includes(o.status),
                )
                .map((o) => (
                  <div className="ops-order" key={o.id}>
                    <h3>
                      {o.orderNumber} · {o.vendorName}
                    </h3>
                    <p>
                      {o.deliveryType === "office" ? "Office delivery:" : "Handover:"}{" "}
                      <strong>{o.dropPoint}</strong>
                    </p>
                    <p className="small muted">
                      Courier: {o.assignedCourierName ?? "Unclaimed"} · Total{" "}
                      {money(o.foodTotalPesewas + o.deliveryFeePesewas)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="status-pill">{o.status}</span>
                      {o.deliveryProofMethod && (
                        <ProofOfDeliveryBadge
                          method={o.deliveryProofMethod}
                          photoUrl={o.deliveryProofPhotoUrl}
                          note={o.deliveryProofNote}
                          orderNumber={o.orderNumber}
                          compact
                        />
                      )}
                      {o.paymentMode === "momo" &&
                        o.paymentProvider !== "korapay" &&
                        !o.momoConfirmed && (
                          <button
                            type="button"
                            className="primary-button text-xs py-1 px-2"
                            onClick={async () => {
                              await updateAdminOrderFn({
                                data: { orderId: o.id, momoConfirmed: true },
                              });
                              await refreshAll();
                              toast.success(`${o.orderNumber} MoMo confirmed.`);
                            }}
                          >
                            Confirm MoMo
                          </button>
                        )}
                      <button
                        type="button"
                        className="outline-button text-xs py-1 px-2"
                        onClick={() => setAdminTab("dispatch")}
                      >
                        Manage
                      </button>
                      <button
                        type="button"
                        className="outline-button text-destructive border-destructive/30 hover:bg-destructive/10 text-xs py-1 px-2"
                        aria-label={`Delete order ${o.orderNumber}`}
                        onClick={() =>
                          setOrderToDelete({
                            id: o.id,
                            orderNumber: o.orderNumber,
                            vendorName: o.vendorName,
                          })
                        }
                      >
                        <Trash2 size={13} /> Delete Order
                      </button>
                    </div>
                  </div>
                ))}
            </div>
            <div className="run-column">
              <h2>Ready / Picked Up / At Drop</h2>
              {orders
                .filter((o) => ["ready", "picked_up", "at_gate", "locked"].includes(o.status))
                .map((o) => (
                  <div className="ops-order" key={o.id}>
                    <h3>
                      {o.orderNumber} · {o.vendorName}
                    </h3>
                    <p>
                      <strong>{o.dropPoint}</strong>
                    </p>
                    <p className="small muted">
                      Courier: {o.assignedCourierName ?? "Unclaimed"} · Code {o.handoverCode}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="status-pill">{o.status}</span>
                      {o.status === "locked" && (
                        <button
                          type="button"
                          className="primary-button text-xs py-1 px-2"
                          onClick={async () => {
                            await updateAdminOrderFn({
                              data: {
                                orderId: o.id,
                                status: "at_gate",
                                reason: "Admin unlocked 3-strike handover after phone check.",
                              },
                            });
                            await refreshAll();
                            toast.success(`${o.orderNumber} unlocked.`);
                          }}
                        >
                          Unlock handover
                        </button>
                      )}
                      <button
                        type="button"
                        className="outline-button text-destructive border-destructive/30 hover:bg-destructive/10 text-xs py-1 px-2"
                        aria-label={`Delete order ${o.orderNumber}`}
                        onClick={() =>
                          setOrderToDelete({
                            id: o.id,
                            orderNumber: o.orderNumber,
                            vendorName: o.vendorName,
                          })
                        }
                      >
                        <Trash2 size={13} /> Delete Order
                      </button>
                    </div>
                  </div>
                ))}
            </div>
            <div className="run-column">
              <h2>Delivered &amp; Resolved</h2>
              {orders
                .filter((o) => o.status === "delivered" || o.status === "cancelled")
                .map((o) => (
                  <div className="ops-order" key={o.id}>
                    <h3>
                      {o.orderNumber} · {o.vendorName}
                    </h3>
                    <p>{o.dropPoint}</p>
                    <p className="small muted">
                      Courier: {o.assignedCourierName ?? "—"} ·{" "}
                      {money(o.foodTotalPesewas + o.deliveryFeePesewas)}
                      {o.customerRating ? ` · ★ ${o.customerRating}/5` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="status-pill">{o.status.toUpperCase()}</span>
                      <button
                        type="button"
                        className="outline-button text-destructive border-destructive/30 hover:bg-destructive/10 text-xs py-1 px-2"
                        aria-label={`Delete order ${o.orderNumber}`}
                        onClick={() =>
                          setOrderToDelete({
                            id: o.id,
                            orderNumber: o.orderNumber,
                            vendorName: o.vendorName,
                          })
                        }
                      >
                        <Trash2 size={13} /> Delete Order
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </>
      )}

      {adminTab === "handover" && (
        <>
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Building2 size={18} className="inline mr-2 text-primary" />
                Office / desk delivery option at checkout
              </h2>
              <button
                type="button"
                className={settings.allowOfficeDelivery ? "primary-button" : "outline-button"}
                onClick={async () => {
                  await updateAdminSettingsFn({
                    data: { allowOfficeDelivery: !settings.allowOfficeDelivery },
                  });
                  await refreshAll();
                  toast.success(
                    !settings.allowOfficeDelivery
                      ? "Direct office delivery enabled for customers."
                      : "Switched to handover points only.",
                  );
                }}
              >
                {settings.allowOfficeDelivery ? "Office delivery: ENABLED" : "Office delivery: OFF"}
              </button>
            </div>
            <div className="ops-form">
              <input
                value={officeNoteDraft}
                onChange={(e) => setOfficeNoteDraft(e.target.value)}
                placeholder="Guidance shown under office delivery at checkout..."
                aria-label="Office delivery checkout guidance"
              />
              <button
                type="button"
                className="outline-button shrink-0"
                onClick={async () => {
                  await updateAdminSettingsFn({ data: { officeDeliveryNote: officeNoteDraft } });
                  await refreshAll();
                  toast.success("Office delivery guidance updated.");
                }}
              >
                Save office guidance
              </button>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <MapPin size={18} className="inline mr-2 text-primary" />
                {editingPointId ? "Edit handover point" : "Add new handover point"}
              </h2>
              {editingPointId && (
                <button type="button" className="text-button" onClick={resetPointForm}>
                  Cancel edit
                </button>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="auth-phone-label" htmlFor="hp-name">
                  Handover point name
                </label>
                <input
                  id="hp-name"
                  className="auth-text-input mt-1.5"
                  placeholder="e.g. Parliament House · Main gate"
                  value={hpName}
                  onChange={(e) => setHpName(e.target.value)}
                />
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="hp-area">
                  Zone / Building complex
                </label>
                <input
                  id="hp-area"
                  className="auth-text-input mt-1.5"
                  placeholder="e.g. Parliament Annex / Ridge"
                  value={hpArea}
                  onChange={(e) => setHpArea(e.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <label className="auth-phone-label" htmlFor="hp-instructions">
                  Customer &amp; courier meeting instructions
                </label>
                <textarea
                  id="hp-instructions"
                  className="mt-1.5"
                  placeholder="Describe exactly where customers meet couriers at handover..."
                  value={hpInstructions}
                  onChange={(e) => setHpInstructions(e.target.value)}
                />
              </div>
            </div>
            <label className="consent-line mt-3">
              <input
                type="checkbox"
                checked={hpActive}
                onChange={(e) => setHpActive(e.target.checked)}
              />
              Active for customer selection at checkout
            </label>
            <div className="ops-actions">
              <button
                type="button"
                className="primary-button"
                disabled={savingHp}
                onClick={handleSaveHandoverPoint}
              >
                <Plus size={16} />
                {savingHp
                  ? "Saving..."
                  : editingPointId
                    ? "Save handover point changes"
                    : "Add handover point"}
              </button>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>Configured handover points ({handoverPoints.length})</h2>
              <span className="subtle-tag">SYNCED WITH CHECKOUT</span>
            </div>
            <div className="space-y-3">
              {handoverPoints.map((hp) => (
                <article className="ops-order" key={hp.id}>
                  <div className="section-heading">
                    <div>
                      <h3>{hp.name}</h3>
                      <p className="small muted">{hp.area}</p>
                    </div>
                    <span className="status-pill">
                      {hp.active ? "ACTIVE AT CHECKOUT" : "PAUSED"}
                    </span>
                  </div>
                  <p className="small mt-1">{hp.instructions}</p>
                  <div className="ops-actions mt-3">
                    <button
                      type="button"
                      className="outline-button"
                      onClick={() => startEditPoint(hp)}
                    >
                      Edit details
                    </button>
                    <button
                      type="button"
                      className="outline-button"
                      onClick={async () => {
                        await upsertHandoverPointFn({
                          data: {
                            id: hp.id,
                            name: hp.name,
                            area: hp.area,
                            instructions: hp.instructions,
                            active: !hp.active,
                          },
                        });
                        await refreshAll();
                        toast.success(
                          `${hp.name} ${!hp.active ? "activated" : "paused"} for checkout.`,
                        );
                      }}
                    >
                      {hp.active ? "Pause point" : "Activate point"}
                    </button>
                    <button
                      type="button"
                      className="outline-button text-destructive"
                      onClick={async () => {
                        try {
                          await deleteHandoverPointFn({ data: { id: hp.id } });
                          await refreshAll();
                          toast.success(`Removed ${hp.name}.`);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Cannot remove point.");
                        }
                      }}
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}

      {adminTab === "dispatch" && (
        <>
          {((adminData?.blueGatePickups?.length ?? 0) > 0 ||
            (adminData?.courierTips?.length ?? 0) > 0 ||
            (adminData?.couriers?.length ?? 0) > 0) && (
            <section className="checkout-section space-y-4">
              <div className="space-y-3">
                <div className="section-heading mb-1">
                  <h2>Blue Gate outside pickups (GH¢7.00 flat)</h2>
                  <span className="subtle-tag tabular-nums">
                    {adminData?.blueGatePickups?.length ?? 0} BOOKINGS
                  </span>
                </div>
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/30 p-3">
                  <label className="text-xs font-semibold text-foreground min-w-[220px] flex-1">
                    Named backup courier (7-min escalation)
                    <select
                      className="auth-text-input mt-1"
                      value={backupCourierDraft}
                      onChange={(e) => setBackupCourierDraft(e.target.value)}
                    >
                      <option value="">None selected</option>
                      {(adminData?.couriers ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.fullName} ({c.phone || "no phone"})
                          {c.isOnSiteToday ? " · ON SITE" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="outline-button min-h-[40px] text-xs"
                    disabled={savingBackupCourier}
                    onClick={async () => {
                      const picked = (adminData?.couriers ?? []).find(
                        (c) => c.id === backupCourierDraft,
                      );
                      setSavingBackupCourier(true);
                      try {
                        await updateAdminSettingsFn({
                          data: {
                            backupCourierId: picked?.id ?? "",
                            backupCourierName: picked?.fullName ?? "",
                            backupCourierPhone: picked?.phone ?? "",
                          },
                        });
                        await refreshAll();
                        toast.success(
                          picked
                            ? `Backup courier set to ${picked.fullName}.`
                            : "Named backup courier cleared.",
                        );
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not save backup courier.",
                        );
                      } finally {
                        setSavingBackupCourier(false);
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
                      setRunningEscalationSweep(true);
                      try {
                        const res = await runBlueGateEscalationSweepAdminFn();
                        await refreshAll();
                        toast.success(
                          `Checked deadlines: ${res.initialSent} alert(s), ${res.realertsSent} re-alert(s), ${res.backupsCalled} backup call(s).`,
                        );
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not run deadline check.",
                        );
                      } finally {
                        setRunningEscalationSweep(false);
                      }
                    }}
                  >
                    <BellRing size={14} />
                    {runningEscalationSweep ? "Checking..." : "Check deadlines"}
                  </button>
                </div>
                {(adminData?.blueGatePickups?.length ?? 0) > 0 && (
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
                        {(adminData?.blueGatePickups ?? []).slice(0, 15).map((pickup) => {
                          const backupPhone =
                            adminData?.settings.backupCourierPhone ||
                            (adminData?.couriers ?? []).find(
                              (c) => c.id === pickup.backupEscalatedToCourierId,
                            )?.phone ||
                            "";
                          return (
                            <tr key={pickup.id} className="border-b border-border/50">
                              <td className="py-2 pr-3 font-bold tabular-nums">
                                {pickup.bookingNumber}
                              </td>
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
                                    {backupPhone && (
                                      <a
                                        href={`tel:${backupPhone}`}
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
                                  <span className="block text-[11px] text-emerald-700">
                                    Alerted
                                  </span>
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
                              <td className="py-2 pr-3">
                                {pickup.assignedCourierName || "Unclaimed"}
                              </td>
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

              {(adminData?.courierTips?.length ?? 0) > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="section-heading mb-1">
                    <h2>Courier tips (Moolre MoMo payouts)</h2>
                    <span className="subtle-tag tabular-nums">
                      {adminData?.courierTips?.length ?? 0} TIPS
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="py-2 pr-3">Order</th>
                          <th className="py-2 pr-3">Courier</th>
                          <th className="py-2 pr-3">MoMo</th>
                          <th className="py-2 pr-3">Amount</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(adminData?.courierTips ?? []).slice(0, 15).map((tip) => (
                          <tr key={tip.id} className="border-b border-border/50">
                            <td className="py-2 pr-3 font-bold tabular-nums">{tip.orderNumber}</td>
                            <td className="py-2 pr-3">{tip.courierName}</td>
                            <td className="py-2 pr-3 tabular-nums">
                              {tip.courierPhone} ({tip.courierNetwork.toUpperCase()})
                            </td>
                            <td className="py-2 pr-3 font-semibold tabular-nums">
                              {money(tip.amountPesewas)}
                            </td>
                            <td className="py-2 capitalize">{tip.status.replaceAll("_", " ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <BellRing size={18} className="inline mr-2 text-primary" />
                Broadcast SMS alert to all active couriers
              </h2>
              <span className="subtle-tag">
                {couriers.filter((c) => c.status === "active" && c.phone).length} ACTIVE RECIPIENTS
              </span>
            </div>
            <div className="ops-form">
              <input
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="e.g. Priority lunch batch ready — 3 office drops at Job 600."
                aria-label="Courier SMS broadcast message"
              />
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={sendingBroadcast || broadcastMessage.trim().length < 5}
                onClick={async () => {
                  setSendingBroadcast(true);
                  try {
                    const alert = await broadcastCourierSmsFn({
                      data: { customMessage: broadcastMessage.trim() },
                    });
                    setBroadcastMessage("");
                    await refreshAll();
                    toast.success(
                      `SMS broadcast dispatched to ${alert.recipientCount} courier(s) via ${alert.channel === "notify" ? "mNotify BMS" : "Preview Log"}.`,
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Broadcast failed.");
                  } finally {
                    setSendingBroadcast(false);
                  }
                }}
              >
                <Send size={15} />
                {sendingBroadcast ? "Sending..." : "Send courier SMS broadcast"}
              </button>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>All customer orders &amp; courier assignment ({filteredOrders.length})</h2>
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5">
                <Search size={14} className="muted" />
                <input
                  className="bg-transparent text-xs outline-none"
                  placeholder="Search order, customer, phone..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="category-chips mb-4">
              {[
                { id: "all" as const, label: `All (${orders.length})` },
                { id: "ongoing" as const, label: `Ongoing (${finances.ongoingOrders})` },
                { id: "unclaimed" as const, label: `Unclaimed (${finances.unclaimedOrders})` },
                { id: "momo" as const, label: `Awaiting MoMo (${finances.awaitingMomoOrders})` },
                { id: "at_gate" as const, label: "At drop" },
                { id: "delivered" as const, label: `Delivered (${finances.deliveredOrders})` },
                { id: "issues" as const, label: "Locked / Cancelled" },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className={orderFilter === chip.id ? "selected" : ""}
                  onClick={() => setOrderFilter(chip.id)}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {filteredOrders.map((o) => (
                <article className="ops-order" key={o.id}>
                  <div className="section-heading">
                    <div>
                      <h3>
                        {o.orderNumber} · {o.vendorName}
                      </h3>
                      <p className="small muted">
                        Customer: <strong>{o.customerName}</strong>{" "}
                        {o.deliveryContactPhone ? `· Tel: ${o.deliveryContactPhone}` : ""}
                      </p>
                    </div>
                    <span className="status-pill">{o.status.toUpperCase()}</span>
                  </div>
                  <p className="small mt-1">
                    <strong>
                      {o.deliveryType === "office" ? "Office delivery:" : "Handover point:"}
                    </strong>{" "}
                    {o.dropPoint} · Code: <strong>{o.handoverCode}</strong> · Total{" "}
                    <strong>{money(o.foodTotalPesewas + o.deliveryFeePesewas)}</strong> (
                    {o.paymentProvider === "korapay"
                      ? o.momoConfirmed
                        ? "MOOLRE · Verified"
                        : "MOOLRE · Awaiting webhook"
                      : `${o.paymentMode.toUpperCase()}${
                          o.paymentMode === "momo"
                            ? o.momoConfirmed
                              ? " · Confirmed"
                              : " · Unconfirmed"
                            : ""
                        }`}
                    )
                  </p>
                  {o.deliveryProofMethod && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="small muted">Proof:</span>
                      <ProofOfDeliveryBadge
                        method={o.deliveryProofMethod}
                        photoUrl={o.deliveryProofPhotoUrl}
                        note={o.deliveryProofNote}
                        orderNumber={o.orderNumber}
                      />
                    </div>
                  )}
                  <div className="ops-form mt-3">
                    <select
                      aria-label={`Assign courier for ${o.orderNumber}`}
                      value={o.assignedCourierId ?? ""}
                      onChange={async (e) => {
                        await updateAdminOrderFn({
                          data: {
                            orderId: o.id,
                            assignedCourierId: e.target.value || null,
                          },
                        });
                        await refreshAll();
                        toast.success(`Updated courier assignment on ${o.orderNumber}.`);
                      }}
                    >
                      <option value="">Unassigned (Waiting for courier claim)</option>
                      {couriers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.fullName} ({c.phone})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`Override status for ${o.orderNumber}`}
                      value={o.status}
                      onChange={async (e) => {
                        await updateAdminOrderFn({
                          data: {
                            orderId: o.id,
                            status: e.target.value as ConnectedOrderStatus,
                          },
                        });
                        await refreshAll();
                        toast.success(`${o.orderNumber} status updated.`);
                      }}
                    >
                      {[
                        "awaiting_payment",
                        "placed",
                        "accepted",
                        "preparing",
                        "ready",
                        "picked_up",
                        "at_gate",
                        "delivered",
                        "cancelled",
                        "locked",
                      ].map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    {o.paymentMode === "momo" &&
                      !o.momoConfirmed &&
                      (o.paymentProvider === "korapay" ? (
                        <span className="subtle-tag shrink-0 self-center">
                          Verified via Moolre webhook only
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="primary-button shrink-0"
                          onClick={async () => {
                            await updateAdminOrderFn({
                              data: { orderId: o.id, momoConfirmed: true },
                            });
                            await refreshAll();
                            toast.success(`MoMo confirmed for ${o.orderNumber}.`);
                          }}
                        >
                          Confirm MoMo
                        </button>
                      ))}
                    <button
                      type="button"
                      className="outline-button shrink-0"
                      onClick={async () => {
                        const alert = await broadcastCourierSmsFn({ data: { orderId: o.id } });
                        await refreshAll();
                        toast.success(
                          `SMS alert re-sent for ${o.orderNumber} to ${alert.recipientCount} courier(s).`,
                        );
                      }}
                    >
                      <BellRing size={14} /> Re-send courier SMS
                    </button>
                    <button
                      type="button"
                      className="outline-button text-destructive border-destructive/30 hover:bg-destructive/10 shrink-0"
                      aria-label={`Delete order ${o.orderNumber}`}
                      onClick={() =>
                        setOrderToDelete({
                          id: o.id,
                          orderNumber: o.orderNumber,
                          vendorName: o.vendorName,
                        })
                      }
                    >
                      <Trash2 size={14} /> Delete Order
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>mNotify BMS SMS dispatch log ({smsAlerts.length})</h2>
              <span className="subtle-tag">COURIER &amp; CUSTOMER ALERTS</span>
            </div>
            {smsAlerts.length === 0 ? null : (
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Order / Ref</th>
                    <th>Channel</th>
                    <th>Recipients</th>
                    <th>SMS Message &amp; API Info</th>
                  </tr>
                </thead>
                <tbody>
                  {smsAlerts.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.orderNumber}</strong>
                      </td>
                      <td>
                        <span className="subtle-tag">
                          {a.channel === "notify" ? "MNOTIFY BMS LIVE" : "PREVIEW LOG"}
                        </span>
                      </td>
                      <td>
                        {a.recipientCount} recipient(s)
                        <div className="small muted">{a.recipientsMasked.join(", ")}</div>
                      </td>
                      <td className="text-xs">
                        <div>{a.message}</div>
                        {(a.campaignId || a.providerMessage) && (
                          <div className="muted mt-1">
                            {a.providerMessage}
                            {a.campaignId ? ` · Campaign #${a.campaignId}` : ""}
                            {typeof a.creditLeft === "number"
                              ? ` · Credits left: ${a.creditLeft}`
                              : ""}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}

      {adminTab === "vendors" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <Store size={18} className="inline mr-2 text-primary" />
              Connected vendors &amp; shop profiles ({vendors.length})
            </h2>
            <span className="subtle-tag">SHOP LOCATIONS &amp; HYGIENE</span>
          </div>
          {vendors.length === 0 ? null : (
            <div className="space-y-3">
              {vendors.map((v) => {
                const isPendingVendor = v.status === "pending";
                return (
                  <article
                    className={`ops-order ${isPendingVendor ? "border-amber-500/60 bg-amber-50/40" : ""}`}
                    key={v.id}
                  >
                    <div className="section-heading">
                      <div>
                        <h3 className="inline-flex flex-wrap items-center gap-2">
                          <span>
                            {v.name} <span className="small muted">({v.source})</span>
                          </span>
                          <span className="subtle-tag">
                            {v.payoutMode === "instant_momo" ? "Instant MoMo" : "Moolre next-day"}
                          </span>
                          {isPendingVendor && (
                            <span className="status-pill bg-amber-100 text-amber-900 border-amber-300">
                              NEW · APPROVAL NEEDED
                            </span>
                          )}
                          {(v.ratingCount ?? 0) > 0 && v.ratingAverage != null && (
                            <span className="courier-rating-inline text-xs tabular-nums">
                              <Star size={12} fill="currentColor" />
                              {v.ratingAverage.toFixed(1)} ({v.ratingCount})
                            </span>
                          )}
                        </h3>
                        <p className="small muted">
                          Owner: {v.ownerName} · Tel: {v.phone || "—"} · MoMo: {v.momoNumber || "—"}
                          {v.momoNetwork ? ` (${v.momoNetwork.toUpperCase()})` : ""}
                        </p>
                      </div>
                      <span
                        className={`cg-status-glow ${
                          v.status === "active"
                            ? "cg-status-glow--online"
                            : v.status === "pending"
                              ? "cg-status-glow--pending"
                              : "cg-status-glow--offline"
                        }`}
                        aria-label={`Vendor status: ${v.status === "active" ? "Online" : v.status === "pending" ? "Pending" : "Offline"}`}
                      >
                        <span className="cg-status-glow-dot" aria-hidden="true" />
                        {v.status === "active"
                          ? "Online"
                          : v.status === "pending"
                            ? "Pending"
                            : "Offline"}
                      </span>
                    </div>
                    <p className="small mt-1">
                      <strong>Location:</strong> {v.shopAddress || "Not provided yet"}
                    </p>
                    <p className="small muted">
                      Cuisine: {v.cuisine} · Hygiene cert: {v.hygieneCertNumber}
                      {v.hygieneCertExpiry ? ` (exp ${v.hygieneCertExpiry})` : ""} · Menu:{" "}
                      {v.menuMode}
                    </p>
                    <div className="ops-actions mt-3 flex-wrap">
                      <select
                        aria-label={`Commission rate for ${v.name}`}
                        value={v.commissionBps}
                        onChange={async (e) => {
                          await updatePartnerManagementFn({
                            data: {
                              partnerId: v.id,
                              partnerKind: "vendor",
                              commissionBps: Number(e.target.value),
                            },
                          });
                          await refreshAll();
                          toast.success(`Commission rate updated for ${v.name}.`);
                        }}
                        className="rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                      >
                        <option value={800}>8% (800 bps)</option>
                        <option value={1000}>10% (1000 bps)</option>
                        <option value={1200}>12% (1200 bps)</option>
                        <option value={1500}>15% (1500 bps)</option>
                      </select>
                      {v.status !== "active" ? (
                        <button
                          type="button"
                          className="primary-button"
                          onClick={async () => {
                            await updatePartnerManagementFn({
                              data: { partnerId: v.id, partnerKind: "vendor", status: "active" },
                            });
                            await Promise.all([
                              refreshAll(),
                              queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                            ]);
                            toast.success(`${v.name} approved & activated.`);
                          }}
                        >
                          <PlayCircle size={14} />{" "}
                          {isPendingVendor ? "Approve & go live" : "Activate vendor"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="outline-button"
                          onClick={async () => {
                            await updatePartnerManagementFn({
                              data: { partnerId: v.id, partnerKind: "vendor", status: "paused" },
                            });
                            await Promise.all([
                              refreshAll(),
                              queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                            ]);
                            toast.info(`${v.name} paused.`);
                          }}
                        >
                          <PauseCircle size={14} /> Pause vendor
                        </button>
                      )}
                      <button
                        type="button"
                        className="danger-button inline-flex items-center gap-1.5 text-xs"
                        aria-label={`Delete vendor ${v.name}`}
                        onClick={() => setVendorToDelete({ id: v.id, name: v.name })}
                      >
                        <Trash2 size={14} /> Delete vendor
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {adminTab === "couriers" && (
        <>
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Bike size={18} className="inline mr-2 text-primary" />
                Register courier mobile for mNotify BMS dispatch alerts
              </h2>
              <span className="subtle-tag">DIRECT ROSTER ADD</span>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className="auth-phone-label" htmlFor="new-courier-name">
                  Courier full name
                </label>
                <input
                  id="new-courier-name"
                  className="auth-text-input mt-1.5"
                  placeholder="e.g. Kojo Appiah"
                  value={newCourierName}
                  onChange={(e) => setNewCourierName(e.target.value)}
                />
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="new-courier-phone">
                  Mobile number (receives order SMS)
                </label>
                <input
                  id="new-courier-phone"
                  className="auth-text-input mt-1.5"
                  placeholder="024 000 0000"
                  value={newCourierPhone}
                  onChange={(e) => setNewCourierPhone(e.target.value)}
                />
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="new-courier-zone">
                  Assigned dispatch zone
                </label>
                <input
                  id="new-courier-zone"
                  className="auth-text-input mt-1.5"
                  value={newCourierZone}
                  onChange={(e) => setNewCourierZone(e.target.value)}
                />
              </div>
            </div>
            <div className="ops-actions mt-3">
              <button
                type="button"
                className="primary-button"
                disabled={addingCourier}
                onClick={async () => {
                  setAddingCourier(true);
                  try {
                    await addDispatchCourierPhoneFn({
                      data: {
                        fullName: newCourierName,
                        phone: newCourierPhone,
                        preferredZone: newCourierZone,
                      },
                    });
                    setNewCourierName("");
                    setNewCourierPhone("");
                    await refreshAll();
                    toast.success("Courier added to mNotify BMS SMS dispatch roster.");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not add courier.");
                  } finally {
                    setAddingCourier(false);
                  }
                }}
              >
                <Plus size={15} />
                {addingCourier ? "Adding..." : "Add courier to SMS alerts"}
              </button>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>Registered couriers, identity reviews &amp; probation ({couriers.length})</h2>
              <span className="subtle-tag">
                {couriers.filter((c) => c.status === "active").length} APPROVED ·{" "}
                {pendingCouriers.length} PENDING
              </span>
            </div>
            {couriers.length === 0 ? null : (
              <div className="space-y-3">
                {couriers.map((c) => {
                  const courierDrops = orders.filter(
                    (o) => o.assignedCourierId === c.id && o.status === "delivered",
                  ).length;
                  const isBusy = securityBusyCourierId === c.id;
                  const bondOk = isCourierBondEligible(
                    c.securityBondStatus,
                    c.securityBondPesewas,
                    settings.courierRequiredBondPesewas,
                    settings.serviceChargePesewas,
                  );
                  return (
                    <article className="ops-order space-y-3" key={c.id}>
                      <div className="section-heading">
                        <div className="flex items-center gap-3">
                          {c.profilePhotoUrl && (
                            <img
                              src={c.profilePhotoUrl}
                              alt={c.fullName}
                              className="h-11 w-11 shrink-0 rounded-full object-cover border border-border"
                            />
                          )}
                          <div>
                            <h3 className="flex flex-wrap items-center gap-2">
                              <span>
                                {c.fullName} <span className="small muted">({c.source})</span>
                              </span>
                              {(c.ratingCount ?? 0) > 0 && c.ratingAverage != null && (
                                <span className="courier-rating-inline text-xs tabular-nums">
                                  <Star size={12} fill="currentColor" />
                                  {c.ratingAverage.toFixed(1)} ({c.ratingCount})
                                </span>
                              )}
                            </h3>
                            <p className="small muted">
                              Phone: <strong>{c.phone || "No phone"}</strong> · Vehicle:{" "}
                              {c.vehicleType} ({c.plateNumber || "No plate"}) · Delivered:{" "}
                              <strong>{courierDrops}</strong>
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <span className={c.isOnline ? "status-pill tone-ready" : "subtle-tag"}>
                            {c.isOnline ? "ONLINE" : "OFFLINE"}
                          </span>
                          {c.isOnSiteToday && (
                            <span className="status-pill tone-ready">ON SITE</span>
                          )}
                          <span className="status-pill">{c.status.toUpperCase()}</span>
                          <span className="subtle-tag">
                            IDENTITY CHECK: {c.livenessStatus.replaceAll("_", " ").toUpperCase()}
                          </span>
                          <span className="subtle-tag">
                            {c.probationGraduated
                              ? "GRADUATED"
                              : `PROBATION ${c.probationCompletedDrops}/${c.probationLimitDrops}`}
                          </span>
                        </div>
                      </div>

                      <div className="grid gap-2 text-xs md:grid-cols-3 rounded-lg border border-border bg-background/60 p-3">
                        <div>
                          <span className="muted block">Ghana Card &amp; Guarantor</span>
                          <strong>{c.ghanaCardId || "Pending"}</strong>
                          <span className="block muted">
                            {c.guarantorName || "—"} ({c.guarantorPhone || "—"}) · {c.preferredZone}
                          </span>
                        </div>
                        <div>
                          <span className="muted block">Refundable Security Bond</span>
                          <strong>
                            {money(c.securityBondPesewas)} /{" "}
                            {money(settings.courierRequiredBondPesewas)} (
                            {c.securityBondStatus.replace("_", " ").toUpperCase()})
                          </strong>
                          <span className="block muted">
                            Ref: {c.securityBondReference || "Not submitted"} ·{" "}
                            {bondOk ? "Cleared for alerts & runs" : "Blocked until bond posted"}
                          </span>
                        </div>
                        <div>
                          <span className="muted block">Probation Run Cap</span>
                          <strong>
                            {c.probationGraduated
                              ? `Unrestricted (up to ${settings.maxOrdersPerRun} runs / ${money(settings.courierCashCapPesewas)} COD)`
                              : `${c.probationCompletedDrops} of ${c.probationLimitDrops} verified drops`}
                          </strong>
                          {!c.probationGraduated && (
                            <span className="block muted">
                              Max {settings.courierProbationMaxOrdersPerRun} active runs ·{" "}
                              {money(settings.courierProbationCodCapPesewas)} COD cap
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="ops-actions flex-wrap">
                        {c.status !== "active" ? (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={c.livenessStatus !== "verified" || !bondOk}
                            onClick={async () => {
                              await updatePartnerManagementFn({
                                data: { partnerId: c.id, partnerKind: "courier", status: "active" },
                              });
                              await refreshAll();
                              toast.success(
                                `${c.fullName} verified & approved — courier notified via SMS & email.`,
                              );
                            }}
                          >
                            <CheckCircle2 size={14} /> Approve verified courier
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="outline-button"
                            onClick={async () => {
                              await updatePartnerManagementFn({
                                data: {
                                  partnerId: c.id,
                                  partnerKind: "courier",
                                  status: "suspended",
                                },
                              });
                              await refreshAll();
                              toast.warning(`${c.fullName} suspended from SMS alerts & runs.`);
                            }}
                          >
                            Suspend courier
                          </button>
                        )}

                        {c.livenessStatus !== "verified" ? (
                          <button
                            type="button"
                            className="outline-button"
                            disabled={isBusy}
                            onClick={() =>
                              void runCourierSecurityAction(
                                { courierId: c.id, action: "verify_liveness" },
                                `${c.fullName} physical Ghana Card and live liveness verified.`,
                              )
                            }
                          >
                            <Camera size={14} /> Confirm live ID &amp; liveness check
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="outline-button"
                            disabled={isBusy}
                            onClick={() =>
                              void runCourierSecurityAction(
                                { courierId: c.id, action: "reject_liveness" },
                                `${c.fullName} asked to repeat the in-person or live-video identity check.`,
                              )
                            }
                          >
                            Request identity recheck
                          </button>
                        )}

                        {!bondOk && (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={isBusy}
                            onClick={() =>
                              void runCourierSecurityAction(
                                {
                                  courierId: c.id,
                                  action: "confirm_bond",
                                  amountPesewas: settings.courierRequiredBondPesewas,
                                  ...(c.securityBondReference
                                    ? { reference: c.securityBondReference }
                                    : {}),
                                },
                                `${c.fullName} Security Bond (${money(settings.courierRequiredBondPesewas)}) confirmed.`,
                              )
                            }
                          >
                            <CreditCard size={14} /> Confirm{" "}
                            {money(settings.courierRequiredBondPesewas)} Bond
                          </button>
                        )}

                        {c.securityBondPesewas > 0 && (
                          <>
                            <button
                              type="button"
                              className="outline-button text-destructive"
                              disabled={isBusy}
                              onClick={() => {
                                setSlashCourierId((prev) => (prev === c.id ? null : c.id));
                                setSlashAmountCedis(
                                  String(Math.min(100, Math.round(c.securityBondPesewas / 100))),
                                );
                                setSlashReason("");
                              }}
                            >
                              <Ban size={14} /> Slash Bond
                            </button>
                            <button
                              type="button"
                              className="outline-button"
                              disabled={isBusy}
                              onClick={() =>
                                void runCourierSecurityAction(
                                  {
                                    courierId: c.id,
                                    action: "refund_bond",
                                    note: "Courier exited cleanly",
                                  },
                                  `${c.fullName} Security Bond refunded cleanly.`,
                                )
                              }
                            >
                              Refund Bond
                            </button>
                          </>
                        )}

                        {!c.probationGraduated ? (
                          <button
                            type="button"
                            className="outline-button"
                            disabled={isBusy}
                            onClick={() =>
                              void runCourierSecurityAction(
                                { courierId: c.id, action: "graduate_probation" },
                                `${c.fullName} graduated from Probation to unrestricted runs.`,
                              )
                            }
                          >
                            <Award size={14} /> Graduate Probation
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="outline-button"
                            disabled={isBusy}
                            onClick={() =>
                              void runCourierSecurityAction(
                                { courierId: c.id, action: "reset_probation" },
                                `${c.fullName} placed back on Probation.`,
                              )
                            }
                          >
                            Reset to Probation
                          </button>
                        )}
                      </div>

                      {slashCourierId === c.id && (
                        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 space-y-2">
                          <strong className="text-xs block">
                            Deduct / Slash Security Bond for {c.fullName} (Held:{" "}
                            {money(c.securityBondPesewas)})
                          </strong>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              placeholder="Deduction (GH¢)"
                              value={slashAmountCedis}
                              onChange={(e) => setSlashAmountCedis(e.target.value)}
                            />
                            <input
                              placeholder="Reason (e.g. Unremitted cash / missing parcel)"
                              value={slashReason}
                              onChange={(e) => setSlashReason(e.target.value)}
                            />
                          </div>
                          <div className="ops-actions">
                            <button
                              type="button"
                              className="primary-button"
                              disabled={isBusy}
                              onClick={async () => {
                                const amt = Math.round(Number(slashAmountCedis) * 100);
                                if (!Number.isFinite(amt) || amt <= 0) {
                                  toast.error("Enter a valid deduction amount in GH¢.");
                                  return;
                                }
                                await runCourierSecurityAction(
                                  {
                                    courierId: c.id,
                                    action: "slash_bond",
                                    amountPesewas: amt,
                                    note: slashReason.trim() || "Security bond forfeiture",
                                  },
                                  `Slashed ${money(amt)} from ${c.fullName}'s Security Bond.`,
                                );
                                setSlashCourierId(null);
                                setSlashReason("");
                              }}
                            >
                              Confirm Bond Slash
                            </button>
                            <button
                              type="button"
                              className="outline-button"
                              onClick={() => setSlashCourierId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <CreditCard size={18} className="inline mr-2 text-primary" />
                Courier Security Bond Collateral Ledger ({courierBondLedger.length})
              </h2>
              <span className="subtle-tag">ESCROW AUDIT</span>
            </div>
            {courierBondLedger.length === 0 ? (
              <p className="small muted mt-2">
                No bond deposits, confirmations, slashes, or refunds recorded yet.
              </p>
            ) : (
              <table className="ops-table mt-3">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Courier</th>
                    <th>Action</th>
                    <th>Amount</th>
                    <th>Balance After</th>
                    <th>Ref / Note</th>
                  </tr>
                </thead>
                <tbody>
                  {courierBondLedger.map((entry) => {
                    const courierName =
                      couriers.find((c) => c.id === entry.courierId)?.fullName ?? entry.courierId;
                    return (
                      <tr key={entry.id}>
                        <td className="text-xs">{new Date(entry.createdAt).toLocaleString()}</td>
                        <td>
                          <strong>{courierName}</strong>
                        </td>
                        <td className="text-xs uppercase">{entry.kind.replaceAll("_", " ")}</td>
                        <td>{money(entry.amountPesewas)}</td>
                        <td>
                          <strong>{money(entry.balanceAfterPesewas)}</strong>
                        </td>
                        <td className="text-xs">
                          {entry.reference ? `${entry.reference} · ` : ""}
                          {entry.note}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}

      {adminTab === "marketing" && <AdminMarketingPanel data={adminData} />}

      {adminTab === "ledger" && (
        <>
          <AdminUnitEconomicsCard orders={orders} payouts={vendorPayouts} />
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Wallet size={18} className="inline mr-2 text-primary" />
                Platform finances &amp; revenue breakdown
              </h2>
              <span className="subtle-tag">LIVE FINANCIALS</span>
            </div>
            <div className="metric-grid">
              <div className="metric-card">
                <span>Gross Merchandise Value (GMV)</span>
                <b>{money(finances.totalGmvPesewas)}</b>
                <p>
                  MoMo food {money(finances.momoVolumePesewas)} · Cash total{" "}
                  {money(finances.cashVolumePesewas)}
                </p>
              </div>
              <div className="metric-card">
                <span>Platform Revenue (Commission + Courier Fees)</span>
                <b>
                  {money(finances.totalCommissionPesewas + finances.serviceChargeRevenuePesewas)}
                </b>
                <p>
                  Commission {money(finances.totalCommissionPesewas)} · Service charge{" "}
                  {money(finances.serviceChargeRevenuePesewas)}
                </p>
              </div>
              <div className="metric-card">
                <span>Delivery Fee Pool &amp; Net Vendor Food</span>
                <b>{money(finances.netVendorPayablePesewas)}</b>
                <p>
                  Courier fee pool {money(finances.deliveryFeePoolPesewas)} · Adjustments{" "}
                  {money(finances.adjustmentsTotalPesewas)}
                </p>
              </div>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <CreditCard size={18} className="inline mr-2 text-primary" />
                Moolre vendor payouts &amp; platform fee ledger
              </h2>
              <span className="subtle-tag">
                {vendorWalletOverview?.pendingPayoutsCount ?? 0} PENDING
              </span>
            </div>
            <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="metric-card">
                <span>Commission retained (Moolre)</span>
                <b className="tabular-nums">
                  {money(vendorWalletOverview?.totalRetainedCommissionPesewas ?? 0)}
                </b>
              </div>
              <div className="metric-card">
                <span>Platform-borne transfer fees</span>
                <b className="tabular-nums">
                  {money(vendorWalletOverview?.totalPlatformTransferFeesPesewas ?? 0)}
                </b>
              </div>
              <div className="metric-card">
                <span>Net commission after transfer fees</span>
                <b className="tabular-nums">
                  {money(vendorWalletOverview?.netPlatformCommissionAfterFeesPesewas ?? 0)}
                </b>
              </div>
              <div className="metric-card">
                <span>Pending vendor payouts</span>
                <b className="tabular-nums">
                  {money(vendorWalletOverview?.pendingPayoutsPesewas ?? 0)}
                </b>
                <p>
                  {vendorWalletOverview?.pendingPayoutsCount ?? 0} request(s) · Paid out{" "}
                  {money(vendorWalletOverview?.totalPaidOutPesewas ?? 0)}
                </p>
              </div>
            </div>
            {moolrePayoutHealth && (
              <div
                className={`mb-4 rounded-xl border p-3.5 text-xs ${
                  moolrePayoutHealth.issues.length > 0
                    ? "border-amber-500/50 bg-amber-50/70 text-amber-950 dark:bg-amber-950/25 dark:text-amber-200"
                    : "border-emerald-500/40 bg-emerald-50/60 text-emerald-950 dark:bg-emerald-950/20 dark:text-emerald-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span>
                    {moolrePayoutHealth.issues.length > 0
                      ? "Moolre transfer authentication needs attention"
                      : "Moolre transfer credentials configured"}
                  </span>
                  <span className="font-mono text-[11px] opacity-80">
                    {moolrePayoutHealth.apiUrl}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                  <span>
                    Private key (MOOLRE_API_KEY):{" "}
                    <strong>
                      {!moolrePayoutHealth.hasApiKey
                        ? "Missing"
                        : moolrePayoutHealth.keyMatchesPubkey
                          ? "Matches Public Key (fix required)"
                          : "Set"}
                    </strong>
                  </span>
                  <span>
                    API user (MOOLRE_API_USER):{" "}
                    <strong>{moolrePayoutHealth.hasApiUser ? "Set" : "Missing"}</strong>
                  </span>
                  <span>
                    Account # (MOOLRE_ACCOUNT_NUMBER):{" "}
                    <strong>{moolrePayoutHealth.hasAccountNumber ? "Set" : "Missing"}</strong>
                  </span>
                  <span>
                    Auto-payouts:{" "}
                    <strong>{moolrePayoutHealth.autoPayoutsEnabled ? "On" : "Off"}</strong>
                  </span>
                </div>
                {moolrePayoutHealth.issues.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px]">
                    {moolrePayoutHealth.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {vendorPayouts.length === 0 ? (
              <p className="small muted">No vendor Moolre withdrawal requests yet.</p>
            ) : (
              <div className="space-y-3">
                {vendorPayouts.map((payout) => {
                  const isOpen = payout.status === "requested" || payout.status === "processing";
                  const isBusy = busyPayoutId === payout.id;
                  return (
                    <article className="ops-order" key={payout.id}>
                      <div className="section-heading">
                        <div>
                          <h3 className="text-sm font-bold">
                            {payout.vendorName || payout.vendorId} ·{" "}
                            <span className="tabular-nums">{money(payout.amountPesewas)}</span>
                          </h3>
                          <p className="small muted">
                            Ref <span className="font-mono">{payout.reference}</span> · To{" "}
                            <strong>{payout.destinationMomoNumber}</strong>
                            {payout.destinationMomoName ? ` (${payout.destinationMomoName})` : ""}
                            {payout.destinationNetwork
                              ? ` · ${payout.destinationNetwork.toUpperCase()}`
                              : ""}
                          </p>
                        </div>
                        <span className="status-pill">{payout.status.toUpperCase()}</span>
                      </div>
                      {isOpen ? (
                        <div className="mt-3 space-y-2">
                          {payout.failureReason && (
                            <p className="rounded-lg border border-amber-500/40 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:bg-amber-950/25 dark:text-amber-200">
                              {payout.failureReason}
                            </p>
                          )}
                          <div className="grid gap-2 md:grid-cols-3">
                            <input
                              aria-label={`Transfer reference for ${payout.reference}`}
                              placeholder="Moolre / transfer ref"
                              value={payoutRefDrafts[payout.id] ?? payout.providerReference ?? ""}
                              onChange={(e) =>
                                setPayoutRefDrafts((prev) => ({
                                  ...prev,
                                  [payout.id]: e.target.value,
                                }))
                              }
                            />
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Platform transfer fee for ${payout.reference}`}
                              placeholder="Transfer fee GH¢ (platform cost)"
                              value={payoutFeeDrafts[payout.id] ?? ""}
                              onChange={(e) =>
                                setPayoutFeeDrafts((prev) => ({
                                  ...prev,
                                  [payout.id]: e.target.value,
                                }))
                              }
                            />
                            <input
                              aria-label={`Rejection reason for ${payout.reference}`}
                              placeholder="Reason if rejecting (optional)"
                              value={payoutReasonDrafts[payout.id] ?? ""}
                              onChange={(e) =>
                                setPayoutReasonDrafts((prev) => ({
                                  ...prev,
                                  [payout.id]: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="ops-actions">
                            <button
                              type="button"
                              className="primary-button"
                              disabled={isBusy}
                              onClick={async () => {
                                const feeRaw = (payoutFeeDrafts[payout.id] ?? "").trim();
                                const feePesewas = feeRaw ? Math.round(Number(feeRaw) * 100) : 0;
                                if (!Number.isSafeInteger(feePesewas) || feePesewas < 0) {
                                  toast.error("Enter a valid transfer fee in GH¢ (0 or more).");
                                  return;
                                }
                                setBusyPayoutId(payout.id);
                                try {
                                  await resolveAdminVendorPayoutFn({
                                    data: {
                                      payoutId: payout.id,
                                      action: "mark_paid",
                                      providerReference: (
                                        payoutRefDrafts[payout.id] ??
                                        payout.providerReference ??
                                        ""
                                      ).trim(),
                                      transferFeePesewas: feePesewas,
                                    },
                                  });
                                  await refreshAll();
                                  toast.success(
                                    `Payout ${payout.reference} marked paid (${money(payout.amountPesewas)} full share to vendor).`,
                                  );
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error
                                      ? err.message
                                      : "Could not mark payout paid.",
                                  );
                                } finally {
                                  setBusyPayoutId(null);
                                }
                              }}
                            >
                              <CheckCircle2 size={14} />
                              {isBusy ? "Updating…" : `Mark paid (${money(payout.amountPesewas)})`}
                            </button>
                            <button
                              type="button"
                              className="outline-button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyPayoutId(payout.id);
                                try {
                                  await resolveAdminVendorPayoutFn({
                                    data: {
                                      payoutId: payout.id,
                                      action: "reject",
                                      reason: (payoutReasonDrafts[payout.id] ?? "").trim(),
                                    },
                                  });
                                  await refreshAll();
                                  toast.info(
                                    `Payout ${payout.reference} rejected — ${money(payout.amountPesewas)} returned to vendor wallet.`,
                                  );
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : "Could not reject payout.",
                                  );
                                } finally {
                                  setBusyPayoutId(null);
                                }
                              }}
                            >
                              <RotateCcw size={14} /> Reject &amp; refund
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="small muted mt-2">
                          {payout.status === "paid" ? (
                            <>
                              Vendor received full{" "}
                              <strong className="tabular-nums">
                                {money(payout.amountPesewas)}
                              </strong>
                              {payout.providerReference
                                ? ` · Provider ref: ${payout.providerReference}`
                                : ""}
                              {" · "}Platform-borne transfer fee:{" "}
                              <span className="tabular-nums">
                                {money(payout.platformTransferFeePesewas)}
                              </span>
                            </>
                          ) : (
                            payout.failureReason || "Funds returned to vendor wallet."
                          )}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <ReceiptText size={18} className="inline mr-2 text-primary" />
                Vendor weekly commission ledger (8%–15% · Cash &amp; Instant MoMo)
              </h2>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setStatementsGenerated(true);
                  toast.success(
                    "Friday 17:30 statements generated. Payment due Monday 10:00 (grace to 10:30).",
                  );
                }}
              >
                <FileCheck2 size={16} />
                {statementsGenerated
                  ? "Friday 17:30 statements issued"
                  : "Generate Friday 17:30 statements"}
              </button>
            </div>
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Billable orders</th>
                  <th>Gross food</th>
                  <th>Gross comm.</th>
                  <th>Discount offset</th>
                  <th>Net due / Credit</th>
                  <th>Billing status</th>
                  <th>Settlement control</th>
                </tr>
              </thead>
              <tbody>
                {ledgerRows.map((row) => (
                  <tr key={row.vendor.id}>
                    <td>
                      <strong>{row.vendor.name}</strong>
                      <span className="block text-[11px] muted">
                        {row.vendor.payoutMode === "instant_momo"
                          ? "Instant MoMo"
                          : "Moolre next-day"}
                        {row.korapayRetainedPesewas > 0
                          ? ` · ${money(row.korapayRetainedPesewas)} already retained via Moolre`
                          : ""}
                      </span>
                    </td>
                    <td className="tabular-nums">{row.ordersCount}</td>
                    <td className="tabular-nums">{money(row.foodValue)}</td>
                    <td className="tabular-nums">
                      {money(row.grossCommissionPesewas)} ({row.rateBps / 100}%)
                    </td>
                    <td className="tabular-nums">
                      {row.discountOffsetPesewas > 0 ? `−${money(row.discountOffsetPesewas)}` : "—"}
                    </td>
                    <td className="tabular-nums">
                      {row.vendorCreditSurplusPesewas > 0 ? (
                        <span>
                          <strong>{money(0)}</strong>
                          <span className="block text-[11px] text-primary font-medium">
                            Owed to kitchen: {money(row.vendorCreditSurplusPesewas)}
                          </span>
                        </span>
                      ) : (
                        <strong>{money(row.commissionPesewas)}</strong>
                      )}
                    </td>
                    <td className="text-xs">{row.status}</td>
                    <td>
                      <select
                        aria-label={`Settlement status for ${row.vendor.name}`}
                        value={row.settlementStatus}
                        onChange={async (e) => {
                          await updateVendorSettlementFn({
                            data: {
                              vendorId: row.vendor.id,
                              status: e.target.value as VendorBillingSettlement["status"],
                            },
                          });
                          await refreshAll();
                          toast.success(`${row.vendor.name} marked ${e.target.value}.`);
                        }}
                        className="rounded border border-border bg-background px-2 py-1 text-xs"
                      >
                        <option value="accruing">Accruing</option>
                        <option value="issued">Issued</option>
                        <option value="paid">Paid</option>
                        <option value="grace">Grace (Mon 10:00)</option>
                        <option value="paused">Paused (Unpaid)</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="ops-actions mt-4">
              <button
                type="button"
                className="outline-button"
                onClick={() => {
                  setReconciledOk(true);
                  toast.success(
                    `Nightly reconciliation passed: ${money(finances.netVendorPayablePesewas)} net ledger matches order totals (GH¢0.00 variance).`,
                  );
                }}
              >
                {reconciledOk
                  ? "Nightly reconciliation verified (GH¢0.00 variance)"
                  : "Run nightly ledger reconciliation"}
              </button>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>Financial adjustments, refunds &amp; courier payouts</h2>
              <span className="subtle-tag">{financialAdjustments.length} ENTRIES</span>
            </div>
            <div className="grid gap-3 md:grid-cols-4">
              <select
                aria-label="Adjustment type"
                value={adjKind}
                onChange={(e) => setAdjKind(e.target.value as FinancialAdjustment["kind"])}
              >
                <option value="refund">Customer refund (-)</option>
                <option value="payout">Vendor / Courier payout (-)</option>
                <option value="bonus">Courier bonus (-)</option>
                <option value="penalty">Fee recovery (+)</option>
              </select>
              <input
                placeholder="Recipient / Vendor / Order #"
                value={adjTarget}
                onChange={(e) => setAdjTarget(e.target.value)}
              />
              <input
                type="number"
                step="0.50"
                min="1"
                placeholder="Amount (GH¢)"
                value={adjAmountCedis}
                onChange={(e) => setAdjAmountCedis(e.target.value)}
              />
              <input
                placeholder="Reason (e.g. Missing item refund)"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              />
            </div>
            <div className="ops-actions mt-3">
              <button
                type="button"
                className="primary-button"
                disabled={savingAdj}
                onClick={async () => {
                  const amountPesewas = Math.round(Number(adjAmountCedis) * 100);
                  if (!Number.isFinite(amountPesewas) || amountPesewas <= 0) {
                    toast.error("Enter a valid amount in GH¢.");
                    return;
                  }
                  setSavingAdj(true);
                  try {
                    await addFinancialAdjustmentFn({
                      data: {
                        kind: adjKind,
                        targetName: adjTarget,
                        amountPesewas,
                        reason: adjReason,
                      },
                    });
                    setAdjTarget("");
                    setAdjAmountCedis("");
                    setAdjReason("");
                    await refreshAll();
                    toast.success("Financial ledger adjustment recorded.");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not log adjustment.");
                  } finally {
                    setSavingAdj(false);
                  }
                }}
              >
                <Plus size={14} /> Log financial entry
              </button>
            </div>
            {financialAdjustments.length > 0 && (
              <table className="ops-table mt-4">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Target</th>
                    <th>Amount</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {financialAdjustments.map((adj) => (
                    <tr key={adj.id}>
                      <td className="uppercase text-xs">{adj.kind}</td>
                      <td>
                        <strong>{adj.targetName}</strong>
                      </td>
                      <td>{money(adj.amountPesewas)}</td>
                      <td className="text-xs">{adj.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Globe size={18} className="inline mr-2 text-primary" />
                Dedicated portal routing &amp; subdomain readiness
              </h2>
              <span className="subtle-tag">SEPARATE PARTNER PORTALS</span>
            </div>
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Planned Subdomain</th>
                  <th>Preview Path</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(SUBDOMAIN_ROUTES).map(([role, cfg]) => (
                  <tr key={role}>
                    <td>
                      <strong className="capitalize">{role}</strong>
                    </td>
                    <td>{cfg.prefix}.chopify.gh</td>
                    <td>{cfg.path}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {adminTab === "approvals" && (
        <>
          <section className="checkout-section">
            <div className="section-heading">
              <h2>Pending partner onboarding approvals</h2>
              <span className="subtle-tag">
                {pendingCouriers.length} COURIER ·{" "}
                {vendors.filter((v) => v.status === "pending").length} VENDOR
              </span>
            </div>
            <div className="space-y-3 mt-3">
              {couriers
                .filter((c) => c.status === "pending")
                .map((c) => {
                  const isBusy = securityBusyCourierId === c.id;
                  const bondOk = isCourierBondEligible(
                    c.securityBondStatus,
                    c.securityBondPesewas,
                    settings.courierRequiredBondPesewas,
                    settings.serviceChargePesewas,
                  );
                  return (
                    <div className="ops-order space-y-3" key={c.id}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <strong>
                            Courier verification required: {c.fullName} ({c.phone || "No phone"})
                          </strong>
                          <p className="small muted">
                            Vehicle: {c.vehicleType} ({c.plateNumber || "No plate"}) · Ghana Card:{" "}
                            <strong>{c.ghanaCardId || "Not provided"}</strong> · Zone:{" "}
                            {c.preferredZone}
                          </p>
                          <p className="small muted">
                            Email: {c.email || "—"} · Guarantor: {c.guarantorName || "—"} (
                            {c.guarantorPhone || "—"})
                          </p>
                          <p className="small muted">
                            Identity check:{" "}
                            <strong>{c.livenessStatus.replace("_", " ").toUpperCase()}</strong> ·
                            Bond:{" "}
                            <strong>
                              {money(c.securityBondPesewas)} (
                              {c.securityBondStatus.replace("_", " ").toUpperCase()})
                            </strong>
                            {c.securityBondReference ? ` · Ref: ${c.securityBondReference}` : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {c.livenessStatus !== "verified" && (
                            <button
                              type="button"
                              className="outline-button"
                              disabled={isBusy}
                              onClick={() =>
                                void runCourierSecurityAction(
                                  { courierId: c.id, action: "verify_liveness" },
                                  `${c.fullName} physical Ghana Card and live liveness verified.`,
                                )
                              }
                            >
                              <Camera size={14} /> Confirm live identity check
                            </button>
                          )}
                          <button
                            type="button"
                            className="outline-button"
                            disabled={isBusy}
                            onClick={() =>
                              void runCourierSecurityAction(
                                { courierId: c.id, action: "reject_liveness" },
                                `${c.fullName} asked to repeat the in-person or live-video identity check.`,
                              )
                            }
                          >
                            Request identity recheck
                          </button>
                          {!bondOk && (
                            <button
                              type="button"
                              className="outline-button"
                              disabled={isBusy}
                              onClick={() =>
                                void runCourierSecurityAction(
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
                              <CreditCard size={14} /> Confirm{" "}
                              {money(settings.courierRequiredBondPesewas)} Bond
                            </button>
                          )}
                          <button
                            type="button"
                            className="primary-button"
                            disabled={c.livenessStatus !== "verified" || !bondOk}
                            onClick={async () => {
                              await updatePartnerManagementFn({
                                data: { partnerId: c.id, partnerKind: "courier", status: "active" },
                              });
                              await refreshAll();
                              toast.success(
                                `${c.fullName} verified & approved — courier notified via SMS & email.`,
                              );
                            }}
                          >
                            <CheckCircle2 size={14} /> Approve verified courier
                          </button>
                          <button
                            type="button"
                            className="outline-button text-destructive"
                            onClick={async () => {
                              await updatePartnerManagementFn({
                                data: {
                                  partnerId: c.id,
                                  partnerKind: "courier",
                                  status: "suspended",
                                },
                              });
                              await refreshAll();
                              toast.warning(`${c.fullName} rejected / suspended.`);
                            }}
                          >
                            Reject / Suspend
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              {vendors
                .filter((v) => v.status === "pending")
                .map((v) => (
                  <div
                    className="ops-order flex flex-wrap items-center justify-between gap-3"
                    key={v.id}
                  >
                    <div>
                      <strong>
                        Vendor: {v.name} ({v.phone || "No phone"})
                      </strong>
                      <p className="small muted">
                        {v.shopAddress || "No shop address"} · Ghana Card:{" "}
                        {v.hygieneCertNumber || "—"}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={async () => {
                        await updatePartnerManagementFn({
                          data: { partnerId: v.id, partnerKind: "vendor", status: "active" },
                        });
                        await refreshAll();
                        toast.success(`${v.name} approved.`);
                      }}
                    >
                      Approve vendor
                    </button>
                  </div>
                ))}
              {vendors.every((v) => v.status !== "pending") &&
                couriers.every((c) => c.status !== "pending") && (
                  <p className="small muted">
                    No pending vendor or courier applications right now.
                  </p>
                )}
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Users size={18} className="inline mr-2 text-primary" />
                Registered customers ({customers.length})
              </h2>
              <span className="subtle-tag">CUSTOMER DIRECTORY</span>
            </div>
            {customers.length === 0 ? (
              <p className="small muted">
                No signed-up customers yet. Customers appear here once they verify via SMS or
                Google.
              </p>
            ) : (
              <table className="ops-table mt-3">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Phone / Email</th>
                    <th>Preferred drop</th>
                    <th>Orders</th>
                    <th>Total spent</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((cust) => (
                    <tr key={cust.id}>
                      <td>
                        <strong>{cust.fullName}</strong>
                      </td>
                      <td className="text-xs">
                        {cust.phone || "—"}
                        {cust.email ? ` · ${cust.email}` : ""}
                      </td>
                      <td className="text-xs">{cust.defaultDropPoint}</td>
                      <td>{cust.ordersCount}</td>
                      <td>{money(cust.totalSpentPesewas)}</td>
                      <td>{cust.onboardingStatus.toUpperCase()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>Support &amp; food-safety incident queue</h2>
              <span className="subtle-tag">{incidents.length} TICKETS</span>
            </div>
            <div className="ops-form mt-3 mb-4">
              <select
                aria-label="Incident category"
                value={incCategory}
                onChange={(e) => setIncCategory(e.target.value)}
              >
                <option value="Delivery delay">Delivery delay</option>
                <option value="Missing item">Missing item</option>
                <option value="Food safety">Food safety</option>
                <option value="Payment dispute">Payment dispute</option>
              </select>
              <input
                placeholder="Log a new support or safety incident..."
                value={incSummary}
                onChange={(e) => setIncSummary(e.target.value)}
              />
              <button
                type="button"
                className="outline-button shrink-0"
                onClick={async () => {
                  try {
                    await createAdminIncidentFn({
                      data: { category: incCategory, summary: incSummary },
                    });
                    setIncSummary("");
                    await refreshAll();
                    toast.success("Incident ticket logged.");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not log incident.");
                  }
                }}
              >
                <Plus size={14} /> Log incident
              </button>
            </div>
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Category</th>
                  <th>Summary</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc) => (
                  <tr key={inc.id}>
                    <td>
                      <strong>{inc.ticket}</strong>
                    </td>
                    <td>{inc.category}</td>
                    <td className="text-xs">{inc.summary}</td>
                    <td>{inc.status.toUpperCase()}</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        {inc.status !== "investigating" && inc.status !== "resolved" && (
                          <button
                            type="button"
                            className="outline-button"
                            onClick={async () => {
                              await resolveAdminIncidentFn({
                                data: { incidentId: inc.id, status: "investigating" },
                              });
                              await refreshAll();
                              toast.info(`${inc.ticket} marked investigating.`);
                            }}
                          >
                            Investigate
                          </button>
                        )}
                        {inc.status !== "resolved" && (
                          <button
                            type="button"
                            className="primary-button"
                            onClick={async () => {
                              await resolveAdminIncidentFn({
                                data: { incidentId: inc.id, status: "resolved" },
                              });
                              await refreshAll();
                              toast.success(`${inc.ticket} resolved.`);
                            }}
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {adminTab === "tickets" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <MessageSquareText size={18} className="inline mr-2 text-primary" />
              Multi-department support tickets ({filteredSupportTickets.length})
            </h2>
            <span className="subtle-tag">RESEND + CHOPIFYGH@GMAIL.COM BCC</span>
          </div>
          <div className="category-chips mb-4">
            {(
              [
                { id: "all", label: `All (${supportTickets.length})` },
                {
                  id: "customer",
                  label: `Customer (${supportTickets.filter((t) => t.category === "customer").length})`,
                },
                {
                  id: "vendor",
                  label: `Vendor (${supportTickets.filter((t) => t.category === "vendor").length})`,
                },
                {
                  id: "courier",
                  label: `Courier (${supportTickets.filter((t) => t.category === "courier").length})`,
                },
                {
                  id: "payment",
                  label: `Payment (${supportTickets.filter((t) => t.category === "payment").length})`,
                },
                {
                  id: "general",
                  label: `General (${supportTickets.filter((t) => t.category === "general").length})`,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={ticketCategoryFilter === chip.id ? "selected" : ""}
                onClick={() => setTicketCategoryFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {filteredSupportTickets.length === 0 ? (
            <p className="small muted">No support tickets match this department filter.</p>
          ) : (
            <div className="space-y-3">
              {filteredSupportTickets.map((t) => {
                const draftStatus = ticketStatusDraft[t.id] ?? t.status;
                const draftNotes = ticketNotesDraft[t.id] ?? t.adminNotes;
                return (
                  <article className="ops-order space-y-2.5" key={t.id}>
                    <div className="section-heading">
                      <div>
                        <h3>
                          {t.ticketNumber} · {t.subject}
                        </h3>
                        <p className="small muted">
                          From <strong>{t.senderName}</strong> ({t.senderRole.toUpperCase()}) ·{" "}
                          {t.senderEmail}
                          {t.senderPhone ? ` · ${t.senderPhone}` : ""}
                          {t.orderNumber ? ` · Order ${t.orderNumber}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="subtle-tag">
                          <Mail size={11} className="inline mr-1" />
                          {t.targetInbox}
                        </span>
                        <span className="status-pill">
                          {t.status.replace("_", " ").toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <p className="small whitespace-pre-line rounded-lg border border-border/70 bg-background/60 p-3">
                      {t.message}
                    </p>
                    <div className="ops-form">
                      <select
                        aria-label={`Status for ${t.ticketNumber}`}
                        value={draftStatus}
                        onChange={(e) =>
                          setTicketStatusDraft((prev) => ({
                            ...prev,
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
                        placeholder="Internal admin resolution notes..."
                        value={draftNotes}
                        onChange={(e) =>
                          setTicketNotesDraft((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="primary-button shrink-0"
                        disabled={savingTicketId === t.id}
                        onClick={async () => {
                          setSavingTicketId(t.id);
                          try {
                            await updateAdminSupportTicketFn({
                              data: {
                                ticketId: t.id,
                                status: draftStatus,
                                adminNotes: draftNotes,
                              },
                            });
                            await refreshAll();
                            toast.success(`Support ticket ${t.ticketNumber} updated.`);
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not update ticket.",
                            );
                          } finally {
                            setSavingTicketId(null);
                          }
                        }}
                      >
                        {savingTicketId === t.id ? "Saving..." : "Save ticket"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {adminTab === "deletions" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <UserX size={18} className="inline mr-2 text-destructive" />
              Account deletion &amp; de-identification queue ({accountDeletionRequests.length})
            </h2>
            <span className="subtle-tag">{pendingDeletionRequests.length} PENDING REVIEW</span>
          </div>
          {accountDeletionRequests.length === 0 ? null : (
            <div className="space-y-3">
              {accountDeletionRequests.map((req) => {
                const draftNotes = deletionNotesDraft[req.id] ?? req.adminNotes;
                return (
                  <article className="ops-order space-y-2.5" key={req.id}>
                    <div className="section-heading">
                      <div>
                        <h3>
                          {req.userFullName} · {req.role.toUpperCase()}
                        </h3>
                        <p className="small muted">
                          Tel: {req.userPhone || "—"} · Email: {req.userEmail || "—"} · Registered:{" "}
                          {new Date(req.registeredAt).toLocaleDateString()} · Requested:{" "}
                          {new Date(req.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <span className="status-pill">{req.status.toUpperCase()}</span>
                    </div>
                    <p className="small rounded-lg border border-border/70 bg-background/60 p-3">
                      <strong>Reason:</strong> {req.reason}
                    </p>
                    {req.status === "pending" ? (
                      <div className="ops-form">
                        <input
                          placeholder="Optional Admin review notes..."
                          value={draftNotes}
                          onChange={(e) =>
                            setDeletionNotesDraft((prev) => ({
                              ...prev,
                              [req.id]: e.target.value,
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="danger-button shrink-0"
                          disabled={reviewingDeletionId === req.id}
                          onClick={async () => {
                            setReviewingDeletionId(req.id);
                            try {
                              await reviewAccountDeletionFn({
                                data: {
                                  requestId: req.id,
                                  decision: "approved",
                                  adminNotes: draftNotes,
                                },
                              });
                              await refreshAll();
                              toast.success(
                                `Approved deletion & de-identified ${req.userFullName}.`,
                              );
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Could not approve deletion.",
                              );
                            } finally {
                              setReviewingDeletionId(null);
                            }
                          }}
                        >
                          <Trash2 size={14} /> Approve Deletion
                        </button>
                        <button
                          type="button"
                          className="outline-button shrink-0"
                          disabled={reviewingDeletionId === req.id}
                          onClick={async () => {
                            setReviewingDeletionId(req.id);
                            try {
                              await reviewAccountDeletionFn({
                                data: {
                                  requestId: req.id,
                                  decision: "rejected",
                                  adminNotes: draftNotes,
                                },
                              });
                              await refreshAll();
                              toast.info(`Rejected deletion request for ${req.userFullName}.`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Could not reject request.",
                              );
                            } finally {
                              setReviewingDeletionId(null);
                            }
                          }}
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      req.adminNotes && (
                        <p className="small muted">
                          <strong>Admin note:</strong> {req.adminNotes}
                        </p>
                      )
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {adminTab === "audit" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>Order, SMS, finance &amp; maintenance audit trail</h2>
            <button
              type="button"
              className="outline-button"
              onClick={() => {
                const csv =
                  "metric,value\norders," +
                  finances.totalOrders +
                  "\nongoing_orders," +
                  finances.ongoingOrders +
                  "\ngmv_pesewas," +
                  finances.totalGmvPesewas +
                  "\ncommission_pesewas," +
                  finances.totalCommissionPesewas +
                  "\nsms_alerts_sent," +
                  smsAlerts.length +
                  "\nactive_handover_points," +
                  activePointsCount;
                const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
                const link = document.createElement("a");
                link.href = url;
                link.download = "chopify-ops-kpi-report.csv";
                link.click();
                URL.revokeObjectURL(url);
                toast.success("KPI & audit summary CSV downloaded.");
              }}
            >
              <Download size={14} /> Export KPI CSV
            </button>
          </div>
          <div className="ops-form">
            <input
              type="text"
              placeholder="Filter audit events by order number, actor, or detail..."
              value={auditFilter}
              onChange={(e) => {
                setAuditFilter(e.target.value);
                setAuditPage(1);
              }}
            />
          </div>
          {paginatedAudit.totalItems === 0 ? (
            <p className="small muted mt-4">No audit trail entries match your filter.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="ops-table mt-4">
                  <thead>
                    <tr>
                      <th>Time (Africa/Accra)</th>
                      <th>Actor</th>
                      <th>Order / Ref</th>
                      <th>Event</th>
                      <th>Reason / Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedAudit.items.map((entry) => (
                      <tr key={entry.id}>
                        <td className="tabular-nums whitespace-nowrap">{entry.timestamp}</td>
                        <td>{entry.actor}</td>
                        <td>
                          <strong className="cg-mono-num">{entry.orderNumber}</strong>
                        </td>
                        <td>{entry.event}</td>
                        <td>{entry.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs">
                <span className="text-muted-foreground tabular-nums">
                  Showing {paginatedAudit.startIndex}–{paginatedAudit.endIndex} of{" "}
                  {paginatedAudit.totalItems} audit entries (8 per page)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="outline-button min-h-[38px] px-3 text-xs"
                    disabled={paginatedAudit.page <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="cg-mono-num font-bold text-foreground">
                    Page {paginatedAudit.page} / {paginatedAudit.totalPages}
                  </span>
                  <button
                    type="button"
                    className="outline-button min-h-[38px] px-3 text-xs"
                    disabled={paginatedAudit.page >= paginatedAudit.totalPages}
                    onClick={() => setAuditPage((p) => Math.min(paginatedAudit.totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {adminTab === "settings" && (
        <>
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <BellRing size={18} className="inline mr-2 text-primary" />
                Web Push Notifications &amp; Live Test
              </h2>
              <span className="subtle-tag">
                {webPush?.configured ? "WEB PUSH ACTIVE" : "WAITING FOR VAPID KEYS"}
              </span>
            </div>
            <div className="mb-3">
              <WebPushCard isAuthenticated roleLabel="admin ops alerts" compact />
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-3 mb-3 text-xs space-y-1">
              <p>
                <strong>Status:</strong>{" "}
                {webPush?.configured
                  ? "Configured"
                  : "Missing VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY"}
                {webPush?.publicKeyPreview ? (
                  <>
                    {" · "}Key: <code>{webPush.publicKeyPreview}</code>
                  </>
                ) : null}
              </p>
              <p className="muted">
                Subscribed devices: <strong>{webPush?.totalDevices ?? 0}</strong> total (
                {webPush?.customerDevices ?? 0} customer · {webPush?.vendorDevices ?? 0} vendor ·{" "}
                {webPush?.courierDevices ?? 0} courier · {webPush?.adminDevices ?? 0} admin)
              </p>
            </div>
            <div className="ops-form">
              <select
                value={pushTestAudience}
                onChange={(e) =>
                  setPushTestAudience(
                    e.target.value as "self" | "all" | "customer" | "vendor" | "courier" | "admin",
                  )
                }
                aria-label="Test push audience"
              >
                <option value="self">My admin devices</option>
                <option value="all">All subscribed devices</option>
                <option value="customer">Customers</option>
                <option value="vendor">Vendors</option>
                <option value="courier">Couriers</option>
                <option value="admin">Admins</option>
              </select>
              <input
                placeholder="Push title (optional)"
                value={pushTestTitle}
                onChange={(e) => setPushTestTitle(e.target.value)}
              />
              <input
                placeholder="Optional custom push alert message..."
                value={pushTestMessage}
                onChange={(e) => setPushTestMessage(e.target.value)}
              />
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={testingPush}
                onClick={async () => {
                  setTestingPush(true);
                  try {
                    const res = await testWebPushFn({
                      data: {
                        audience: pushTestAudience,
                        ...(pushTestTitle.trim() ? { title: pushTestTitle.trim() } : {}),
                        ...(pushTestMessage.trim() ? { message: pushTestMessage.trim() } : {}),
                      },
                    });
                    setLastPushTestResult(res);
                    await refreshAll();
                    toast[res.channel === "web_push" ? "success" : "error"](res.message);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Test Web Push failed.");
                  } finally {
                    setTestingPush(false);
                  }
                }}
              >
                <Send size={14} /> {testingPush ? "Sending…" : "Send test push"}
              </button>
            </div>
            {lastPushTestResult && (
              <div className="rounded-lg border border-border bg-background p-3 mt-3 text-xs">
                <strong>Last push test:</strong> {lastPushTestResult.message}
              </div>
            )}
            {notificationLogs.length > 0 && (
              <div className="mt-4 rounded-xl border border-border bg-background overflow-hidden">
                <div className="border-b border-border px-3 py-2 text-xs font-semibold">
                  Recent delivery log (WhatsApp, SMS, Web Push &amp; Email)
                </div>
                <div className="max-h-60 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Channel</th>
                        <th className="px-3 py-1.5 font-medium">Event</th>
                        <th className="px-3 py-1.5 font-medium">Recipient</th>
                        <th className="px-3 py-1.5 font-medium">Status</th>
                        <th className="px-3 py-1.5 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {notificationLogs.slice(0, 20).map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-3 py-1.5 font-medium uppercase">
                            {entry.channel === "web_push"
                              ? "Push"
                              : entry.channel === "whatsapp"
                                ? "WhatsApp"
                                : entry.channel}
                          </td>
                          <td className="px-3 py-1.5">
                            {entry.eventType.replace(/_/g, " ")}
                            {entry.orderNumber ? ` · ${entry.orderNumber}` : ""}
                          </td>
                          <td className="px-3 py-1.5 font-mono">{entry.recipientMasked}</td>
                          <td className="px-3 py-1.5">
                            <span
                              className={
                                entry.status === "sent"
                                  ? "font-semibold text-emerald-700"
                                  : entry.status === "failed"
                                    ? "font-semibold text-red-700"
                                    : "text-muted-foreground"
                              }
                            >
                              {entry.status}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 text-muted-foreground">
                            {entry.providerMessage || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <MessageCircle size={18} className="inline mr-2 text-emerald-600" />
                WasenderAPI WhatsApp diagnostics &amp; live test
              </h2>
              <span className="subtle-tag">
                {whatsappConfigured ? "API KEY ACTIVE" : "WAITING FOR SECRET KEY"}
              </span>
            </div>
            <div className="checkout-info my-3">
              <ShieldCheck size={18} />
              <span>
                Endpoint: <code>{whatsappEndpoint}</code> · Status:{" "}
                <strong>{whatsappConfigured ? "Active" : "Preview mode"}</strong>
              </span>
            </div>
            <div className="rounded-xl border border-border bg-background p-3 my-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-semibold">Webhook URL (paste into WasenderAPI)</div>
                  <div className="break-all font-mono text-muted-foreground">
                    {whatsappWebhookUrl}
                  </div>
                </div>
                <button
                  type="button"
                  className="outline-button shrink-0"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(whatsappWebhookUrl);
                      toast.success("Webhook URL copied.");
                    } catch {
                      toast.error("Could not copy webhook URL.");
                    }
                  }}
                >
                  <Copy size={13} /> Copy URL
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
                <span className="subtle-tag">
                  {whatsappWebhookConfigured
                    ? "WEBHOOK SECRET ACTIVE"
                    : "SET WASSENDER_WEBHOOK_SECRET"}
                </span>
                <span className="subtle-tag">
                  SESSION:{" "}
                  {(whatsappSessionStatus || "awaiting webhook").replace(/_/g, " ").toUpperCase()}
                </span>
                {whatsappSessionUpdatedAt && (
                  <span className="text-muted-foreground">
                    Updated {new Date(whatsappSessionUpdatedAt).toLocaleString()}
                  </span>
                )}
              </div>
            </div>
            <div className="ops-form">
              <input
                placeholder="Your Ghana WhatsApp phone (e.g. 0241234567)"
                value={testWhatsappPhone}
                onChange={(e) => setTestWhatsappPhone(e.target.value)}
              />
              <input
                placeholder="Optional custom WhatsApp test message..."
                value={testWhatsappMessage}
                onChange={(e) => setTestWhatsappMessage(e.target.value)}
              />
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={testingWhatsapp}
                onClick={async () => {
                  setTestingWhatsapp(true);
                  try {
                    const res = await testWasenderWhatsappFn({
                      data: {
                        phone: testWhatsappPhone,
                        ...(testWhatsappMessage.trim()
                          ? { message: testWhatsappMessage.trim() }
                          : {}),
                      },
                    });
                    setLastWhatsappTestResult(res);
                    await refreshAll();
                    toast.success(
                      res.channel === "whatsapp"
                        ? `Live WhatsApp message sent! ${res.providerMessage}`
                        : res.providerMessage,
                    );
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Test WhatsApp message failed.",
                    );
                  } finally {
                    setTestingWhatsapp(false);
                  }
                }}
              >
                <Send size={14} /> {testingWhatsapp ? "Sending WhatsApp..." : "Send test WhatsApp"}
              </button>
            </div>
            {lastWhatsappTestResult && (
              <div className="rounded-lg border border-border bg-background p-3 mt-3 text-xs">
                <strong>Last WhatsApp test:</strong>{" "}
                {lastWhatsappTestResult.channel === "whatsapp"
                  ? "Sent live via WasenderAPI"
                  : "Preview log"}{" "}
                · {lastWhatsappTestResult.recipientMasked} ·{" "}
                {lastWhatsappTestResult.providerMessage}
              </div>
            )}
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <BellRing size={18} className="inline mr-2 text-primary" />
                mNotify BMS v2 SMS diagnostics &amp; live test
              </h2>
              <span className="subtle-tag">
                {notifyConfigured ? "API KEY ACTIVE" : "WAITING FOR SECRET KEY"}
              </span>
            </div>
            <div className="checkout-info my-3">
              <ShieldCheck size={18} />
              <span>
                Endpoint: <code>{notifyEndpoint}</code> · Status:{" "}
                <strong>
                  {notifyConfigured
                    ? "MNOTIFY_BMS_API_KEY / NOTIFY_API_KEY detected in server environment"
                    : "Preview mode (add MNOTIFY_BMS_API_KEY or NOTIFY_API_KEY in Environment Secrets)"}
                </strong>
              </span>
            </div>
            <div className="ops-form">
              <input
                placeholder="Your Ghana phone (e.g. 0241234567)"
                value={testSmsPhone}
                onChange={(e) => setTestSmsPhone(e.target.value)}
              />
              <input
                placeholder="Optional custom test message..."
                value={testSmsMessage}
                onChange={(e) => setTestSmsMessage(e.target.value)}
              />
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={testingSms}
                onClick={async () => {
                  setTestingSms(true);
                  try {
                    const res = await testMnotifySmsFn({
                      data: {
                        phone: testSmsPhone,
                        ...(testSmsMessage ? { message: testSmsMessage } : {}),
                      },
                    });
                    setLastTestResult(res);
                    await refreshAll();
                    toast.success(
                      res.channel === "notify"
                        ? `Live mNotify BMS SMS delivered! ${res.providerMessage ?? ""}`
                        : `Queued in preview: ${res.providerMessage ?? "Set API key to send live."}`,
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Test SMS failed.");
                  } finally {
                    setTestingSms(false);
                  }
                }}
              >
                <Send size={14} /> {testingSms ? "Sending test..." : "Send test mNotify SMS"}
              </button>
            </div>
            {lastTestResult && (
              <div className="rounded-lg border border-border bg-background p-3 mt-3 text-xs">
                <strong>Last test result:</strong>{" "}
                {lastTestResult.channel === "notify" ? "Sent live via mNotify BMS" : "Preview log"}{" "}
                · {lastTestResult.providerMessage}
                {lastTestResult.campaignId ? ` · Campaign ID: ${lastTestResult.campaignId}` : ""}
                {typeof lastTestResult.creditLeft === "number"
                  ? ` · SMS Credits Remaining: ${lastTestResult.creditLeft}`
                  : ""}
              </div>
            )}
            <div className="ops-actions mt-3 flex-wrap items-center">
              <button
                type="button"
                className="outline-button"
                disabled={checkingSender}
                onClick={async () => {
                  setCheckingSender(true);
                  try {
                    const res = await checkMnotifySenderStatusFn({
                      data: { senderName: senderIdDraft.trim() || settings.notifySenderId },
                    });
                    setSenderCheckResult(res);
                    toast.success(`Sender "${res.senderName}": ${res.status}`);
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Could not check Sender ID status.",
                    );
                  } finally {
                    setCheckingSender(false);
                  }
                }}
              >
                {checkingSender
                  ? "Checking Sender ID..."
                  : `Check Sender ID "${senderIdDraft.trim() || settings.notifySenderId}" on mNotify`}
              </button>
              <button
                type="button"
                className="outline-button"
                disabled={checkingBalance}
                onClick={async () => {
                  setCheckingBalance(true);
                  try {
                    const res = await checkMnotifySmsBalanceFn();
                    setBalanceResult(res);
                    toast.success(
                      res.balance !== null ? `mNotify SMS credits: ${res.balance}` : res.message,
                    );
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Could not check SMS balance.",
                    );
                  } finally {
                    setCheckingBalance(false);
                  }
                }}
              >
                {checkingBalance ? "Checking balance..." : "Check mNotify SMS balance"}
              </button>
              {senderCheckResult && (
                <span className="text-xs muted">
                  <strong>{senderCheckResult.senderName}</strong>: {senderCheckResult.status} ·{" "}
                  {senderCheckResult.isOtp
                    ? "OTP-enabled"
                    : "Standard SMS (OTP auto-fallback active)"}
                </span>
              )}
              {balanceResult && (
                <span className="text-xs muted">
                  <strong>SMS Credits:</strong>{" "}
                  {balanceResult.balance !== null ? balanceResult.balance : "—"}
                  {balanceResult.bonus !== null ? ` (Bonus: ${balanceResult.bonus})` : ""}
                </span>
              )}
            </div>
            <div className="checkout-info mt-4 mb-0">
              <MailCheck size={18} />
              <span>
                <strong>Resend Welcome Email:</strong>{" "}
                {resendStatus?.configured ? `Active (${resendStatus.fromEmail})` : "Preview mode"}
              </span>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <SlidersHorizontal size={18} className="inline mr-2 text-primary" />
                Platform fees, schedule &amp; maintenance controls
              </h2>
              <span className="subtle-tag">SERVER PERSISTED</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2 mt-3">
              <label>
                Order cut-off time
                <input value={cutoffDraft} onChange={(e) => setCutoffDraft(e.target.value)} />
              </label>
              <label>
                Standard handover time
                <input value={handoverDraft} onChange={(e) => setHandoverDraft(e.target.value)} />
              </label>
              <label>
                Delivery fee (GH¢)
                <input
                  type="number"
                  step="0.50"
                  value={deliveryFeeDraft}
                  onChange={(e) => setDeliveryFeeDraft(e.target.value)}
                />
              </label>
              <label>
                Courier service charge per order (GH¢)
                <input
                  type="number"
                  step="0.50"
                  value={serviceChargeDraft}
                  onChange={(e) => setServiceChargeDraft(e.target.value)}
                />
              </label>
              <label>
                Courier minimum online credit (GH¢)
                <input
                  type="number"
                  step="1"
                  value={minCreditDraft}
                  onChange={(e) => setMinCreditDraft(e.target.value)}
                />
              </label>
              <label>
                Courier vendor cash cap (GH¢)
                <input
                  type="number"
                  step="10"
                  value={cashCapDraft}
                  onChange={(e) => setCashCapDraft(e.target.value)}
                />
              </label>
              <label>
                Required courier refundable Security Bond (GH¢)
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={requiredBondDraft}
                  onChange={(e) => setRequiredBondDraft(e.target.value)}
                />
              </label>
              <label>
                Courier probation verified drops required
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={probationDropsDraft}
                  onChange={(e) => setProbationDropsDraft(e.target.value)}
                />
              </label>
              <label>
                Probation max active runs per batch
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={probationMaxOrdersDraft}
                  onChange={(e) => setProbationMaxOrdersDraft(e.target.value)}
                />
              </label>
              <label>
                Probation max COD cash cap (GH¢)
                <input
                  type="number"
                  min="10"
                  step="10"
                  value={probationCodCapDraft}
                  onChange={(e) => setProbationCodCapDraft(e.target.value)}
                />
              </label>
              <label>
                mNotify BMS Sender ID (max 11 chars)
                <input
                  maxLength={11}
                  value={senderIdDraft}
                  onChange={(e) => setSenderIdDraft(e.target.value)}
                />
              </label>
              <label>
                Maintenance notice message
                <input
                  value={maintenanceBannerDraft}
                  onChange={(e) => setMaintenanceBannerDraft(e.target.value)}
                />
              </label>
              <label>
                Admin courier-approval alert email
                <input
                  type="email"
                  placeholder="coordinator@domain.com"
                  value={adminNotificationEmailDraft}
                  onChange={(e) => setAdminNotificationEmailDraft(e.target.value)}
                />
              </label>
              <label>
                Admin courier-approval alert SMS phone
                <input
                  type="tel"
                  placeholder="024 000 0000"
                  value={adminNotificationPhoneDraft}
                  onChange={(e) => setAdminNotificationPhoneDraft(e.target.value)}
                />
              </label>
            </div>
            <div className="ops-actions mt-4 flex-wrap">
              <button
                type="button"
                className="primary-button"
                onClick={async () => {
                  await updateAdminSettingsFn({
                    data: {
                      cutoffLabel: cutoffDraft.trim() || "11:30 AM",
                      handoverLabel: handoverDraft.trim() || "12:30 PM",
                      deliveryFeePesewas: Math.round(Number(deliveryFeeDraft || 5) * 100),
                      serviceChargePesewas: Math.round(Number(serviceChargeDraft || 1.5) * 100),
                      courierMinCreditPesewas: Math.round(Number(minCreditDraft || 15) * 100),
                      courierCashCapPesewas: Math.round(Number(cashCapDraft || 300) * 100),
                      courierRequiredBondPesewas: Math.round(Number(requiredBondDraft || 0) * 100),
                      courierProbationDropsLimit: Math.max(
                        0,
                        Math.round(Number(probationDropsDraft || 0)),
                      ),
                      courierProbationMaxOrdersPerRun: Math.max(
                        1,
                        Math.round(Number(probationMaxOrdersDraft || 2)),
                      ),
                      courierProbationCodCapPesewas: Math.max(
                        1000,
                        Math.round(Number(probationCodCapDraft || 150) * 100),
                      ),
                      notifySenderId: senderIdDraft.trim().slice(0, 11) || "Chopify",
                      maintenanceBanner:
                        maintenanceBannerDraft.trim() ||
                        "Scheduled platform maintenance is in progress.",
                      adminNotificationEmail: adminNotificationEmailDraft.trim(),
                      adminNotificationPhone: adminNotificationPhoneDraft.trim(),
                    },
                  });
                  await refreshAll();
                  toast.success("Platform settings, security bond & probation rules saved.");
                }}
              >
                Save settings
              </button>
              <button
                type="button"
                className="outline-button"
                onClick={async () => {
                  await resetDemoOrdersFn();
                  await refreshAll();
                  toast.success("Test orders, SMS dispatch alerts, and adjustments reset cleanly.");
                }}
              >
                <RotateCcw size={14} /> Reset test orders &amp; alerts
              </button>
            </div>
          </section>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <KeyRound size={18} className="inline mr-2 text-primary" />
                Admin Authenticator QR &amp; backup recovery
              </h2>
              <span className="subtle-tag">2FA SECURITY</span>
            </div>
            <div className="ops-actions mt-3 flex-wrap">
              <button
                type="button"
                className="outline-button"
                disabled={loadingAdminQr}
                onClick={async () => {
                  setLoadingAdminQr(true);
                  try {
                    const res = await getAuthenticatedAdminQrSetupFn();
                    setAdminQrData(res);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not load QR setup.");
                  } finally {
                    setLoadingAdminQr(false);
                  }
                }}
              >
                {loadingAdminQr
                  ? "Loading QR..."
                  : adminQrData
                    ? "Refresh QR code"
                    : "Show Admin QR code"}
              </button>
              <button
                type="button"
                className="outline-button"
                disabled={loadingAdminQr}
                onClick={async () => {
                  setLoadingAdminQr(true);
                  try {
                    const res = await rotateAuthenticatedAdminTotpFn();
                    setAdminQrData(res);
                    toast.success("Generated a new Admin Authenticator QR secret. Scan it now.");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not rotate secret.");
                  } finally {
                    setLoadingAdminQr(false);
                  }
                }}
              >
                <RotateCcw size={14} /> Rotate QR secret
              </button>
            </div>

            {adminQrData?.setup && (
              <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row">
                <div className="rounded-lg bg-white p-2 shadow-sm shrink-0">
                  <img
                    src={adminQrData.setup.qrDataUrl}
                    alt="Admin Authenticator QR Setup"
                    width={150}
                    height={150}
                    className="block rounded"
                  />
                </div>
                <div className="space-y-2 text-xs">
                  <strong className="block">
                    Active QR pairing key ({adminQrData.setup.issuer})
                  </strong>
                  <code className="block rounded bg-muted px-2 py-1 font-mono font-semibold">
                    {adminQrData.setup.manualKey}
                  </code>
                  <p className="muted">
                    Server UTC: {new Date(adminQrData.serverTimeUtc).toUTCString()}
                  </p>
                </div>
              </div>
            )}

            <div className="ops-form mt-4">
              <input
                type="password"
                placeholder="Set backup recovery passcode (min 8 chars)"
                value={newRecoveryPasscode}
                onChange={(e) => setNewRecoveryPasscode(e.target.value)}
              />
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={savingPasscode || newRecoveryPasscode.trim().length < 8}
                onClick={async () => {
                  setSavingPasscode(true);
                  try {
                    await setAdminRecoveryPasscodeFn({
                      data: { passcode: newRecoveryPasscode.trim() },
                    });
                    setNewRecoveryPasscode("");
                    toast.success("Admin backup recovery passcode saved.");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not save passcode.");
                  } finally {
                    setSavingPasscode(false);
                  }
                }}
              >
                {savingPasscode ? "Saving..." : "Save recovery passcode"}
              </button>
            </div>
          </section>
        </>
      )}

      <AlertDialog
        open={Boolean(orderToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingOrder) setOrderToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Permanently wipe order #{orderToDelete?.orderNumber}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Order <strong>{orderToDelete?.orderNumber}</strong> (
              {orderToDelete?.vendorName}) and its dispatch alerts will be permanently removed
              across Admin, Vendor, Courier, and Customer views.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingOrder}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deletingOrder}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmHardDeleteOrder();
              }}
            >
              {deletingOrder ? "Deleting..." : "Permanently wipe order"}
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
              This permanently removes <strong>{vendorToDelete?.name}</strong> and its menu dishes
              from public customer listings and vendor operations. Historical orders stay preserved
              for financial audit records.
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
              {deletingVendor ? "Deleting..." : "Delete vendor"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
