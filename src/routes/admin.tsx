import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery } from "@tanstack/react-query";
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
  LogOut,
  Lock,
} from "lucide-react";
import {
  catalogOptions,
  getLunchSlotOpen,
  pageHead,
  PILOT_SITE,
  setLunchSlotOpen,
  SLOT_CUTOFF_LABEL,
  SLOT_HANDOVER_LABEL,
} from "@/lib/catalog";
import { commission, computeRiderLedgerBalance, money } from "@/lib/money";
import { SUBDOMAIN_ROUTES } from "@/lib/portal";
import { supabase } from "@/integrations/supabase/client";
import { useChopGate } from "@/components/chopgate/provider";
import { getAdminTotpStatusFn, verifyAdminTotpFn } from "@/lib/auth.functions";
import type { AdminTotpStatus } from "@/lib/auth-types";
import { toast } from "sonner";

type AuditEntry = {
  id: string;
  timestamp: string;
  actor: string;
  orderNumber: string;
  event: string;
  reason: string;
};

const BASE_AUDIT_LOG: AuditEntry[] = [
  {
    id: "aud-1",
    timestamp: "11:30 GMT",
    actor: "System (close-slot)",
    orderNumber: "SLOT-1230",
    event: "Lunch slot closed at cut-off",
    reason: "Scheduled 11:30 AM cut-off reached; grouped into 1 batch run.",
  },
  {
    id: "aud-2",
    timestamp: "11:35 GMT",
    actor: "System (runs-offer)",
    orderNumber: "RUN-01",
    event: "Batch run offered & accepted by Yaw",
    reason: "GH¢4.50 service charge reserved on Courier Credit ledger.",
  },
  {
    id: "aud-3",
    timestamp: "11:42 GMT",
    actor: "Auntie Efua’s Kitchen",
    orderNumber: "CH-1043",
    event: "Order marked Accepted",
    reason: "Direct MoMo reference CH-1043 verified by vendor.",
  },
  {
    id: "aud-4",
    timestamp: "12:16 GMT",
    actor: "Yaw (Courier)",
    orderNumber: "CH-1045",
    event: "Picked up from Mama’s Chop Bar",
    reason: "Vendor pickup checklist completed.",
  },
];

export const Route = createFileRoute("/admin")({
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogOptions),
  head: () =>
    pageHead(
      "Coordinator operations dashboard",
      "Admin 2FA sign-in, lunch slot controls, live run board, vendor commission ledger, and order audit trail.",
    ),
  component: AdminRouteGate,
});

function AdminLoginGate() {
  const { applyAuthSession } = useChopGate();
  const [username, setUsername] = useState("admin");
  const [code, setCode] = useState("");
  const [totpStatus, setTotpStatus] = useState<AdminTotpStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAdminTotpStatusFn()
      .then((res) => {
        if (!cancelled) setTotpStatus(res);
      })
      .catch(() => {
        if (!cancelled) toast.error("Could not load admin authenticator status.");
      })
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleVerifyAuthenticator = async () => {
    const cleanCode = code.replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      toast.error("Enter the 6-digit code from Google or Microsoft Authenticator.");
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
      toast.error(error instanceof Error ? error.message : "Invalid authenticator code.");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="simple-page max-w-xl">
      <div className="checkout-section">
        <div className="flex items-center gap-3 mb-4">
          <span className="brand-icon">
            <Lock size={20} />
          </span>
          <div>
            <span className="eyebrow mb-1">RESTRICTED OPERATIONS ACCESS</span>
            <h1>Admin Sign In</h1>
          </div>
        </div>
        <p className="small muted mb-5">
          Admin access requires your username and a 6-digit verification code from Google
          Authenticator or Microsoft Authenticator.
        </p>

        {loadingStatus ? (
          <p className="small muted">Checking authenticator registration...</p>
        ) : (
          <div className="space-y-4">
            {!totpStatus?.enrolled && totpStatus?.setup ? (
              <div className="rounded-xl border border-border bg-background p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-xs">First-time Authenticator Setup</strong>
                  <span className="subtle-tag">SCAN ONCE</span>
                </div>
                <p className="small muted">
                  Scan this QR code with <strong>Google Authenticator</strong> or{" "}
                  <strong>Microsoft Authenticator</strong>, then enter the 6-digit code below to
                  complete registration.
                </p>
                <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-4">
                  <img
                    src={totpStatus.setup.qrDataUrl}
                    alt="Admin 2FA QR Code for Google or Microsoft Authenticator"
                    width={190}
                    height={190}
                    className="rounded-md"
                  />
                  <div className="text-center">
                    <span className="small muted block">Manual setup key</span>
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
              <div className="checkout-info my-0">
                <ShieldCheck size={18} />
                <span>
                  Authenticator 2FA is active for <strong>admin</strong>. Open Google Authenticator
                  or Microsoft Authenticator to get your current 6-digit code.
                </span>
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
                maxLength={6}
                autoComplete="one-time-code"
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && code.length === 6) {
                    void handleVerifyAuthenticator();
                  }
                }}
              />
            </div>

            <button
              type="button"
              className="primary-button w-full"
              disabled={verifying || !username.trim() || code.length !== 6}
              onClick={handleVerifyAuthenticator}
            >
              <KeyRound size={16} />
              {verifying ? "Verifying..." : "Verify with Google / Microsoft Authenticator"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function AdminRouteGate() {
  const { adminAuthenticated } = useChopGate();
  if (!adminAuthenticated) {
    return <AdminLoginGate />;
  }
  return <AdminDashboard />;
}

function AdminDashboard() {
  const { data: catalog } = useSuspenseQuery(catalogOptions);
  const { user, signOutSession } = useChopGate();
  const [tab, setTab] = useState<
    "board" | "ledger" | "audit" | "approvals" | "support" | "settings" | "reports"
  >("board");
  const [slotOpen, setSlotOpen] = useState(true);
  const [maxOrdersPerRun, setMaxOrdersPerRun] = useState(20);
  const [maxOrdersPerSlot, setMaxOrdersPerSlot] = useState(60);
  const [ratesBps, setRatesBps] = useState<Record<string, number>>({});
  const [statementsGenerated, setStatementsGenerated] = useState(false);
  const [reconciledOk, setReconciledOk] = useState(false);
  const [auditFilter, setAuditFilter] = useState("");

  useEffect(() => {
    setSlotOpen(getLunchSlotOpen());
  }, []);

  const { data: userOrders } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const result = await supabase
        .from("preview_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (result.error) throw result.error;
      return result.data;
    },
  });

  const sampleBoardOrders = [
    {
      orderNumber: "CH-1042",
      vendor: "Auntie Efua’s Kitchen",
      courier: "Yaw",
      totalPesewas: 11400,
      column: "prep" as const,
      status: "Awaiting MoMo",
    },
    {
      orderNumber: "CH-1043",
      vendor: "Auntie Efua’s Kitchen",
      courier: "Yaw",
      totalPesewas: 4400,
      column: "prep" as const,
      status: "Preparing",
    },
    {
      orderNumber: "CH-1044",
      vendor: "The Waakye Spot",
      courier: "Yaw",
      totalPesewas: 9900,
      column: "gate" as const,
      status: "At gate · Code 7309",
    },
    {
      orderNumber: "CH-1045",
      vendor: "Mama’s Chop Bar",
      courier: "Kwesi",
      totalPesewas: 9400,
      column: "done" as const,
      status: "Delivered",
    },
  ];

  const userBoardOrders = (userOrders ?? []).map((o) => ({
    orderNumber: o.order_number,
    vendor: catalog.vendors.find((v) => v.id === o.vendor_id)?.name ?? o.vendor_id,
    courier: "Unassigned (Preview)",
    totalPesewas: o.food_total_pesewas + o.delivery_fee_pesewas,
    column: "prep" as const,
    status: `Preview · Code ${o.handover_code}`,
  }));

  const allBoardOrders = [...userBoardOrders, ...sampleBoardOrders];

  const ledgerRows = catalog.vendors.map((v, idx) => {
    const sampleWeekFood = [185000, 142000, 118000, 95000][idx] ?? 100000;
    const extraUserFood = (userOrders ?? [])
      .filter((o) => o.vendor_id === v.id)
      .reduce((s, o) => s + o.food_total_pesewas, 0);
    const foodValue = sampleWeekFood + extraUserFood;
    const rate = ratesBps[v.id] ?? v.commission_bps;
    const fee = commission(foodValue, rate);
    return {
      vendor: v,
      ordersCount: 28 + idx * 4 + (userOrders ?? []).filter((o) => o.vendor_id === v.id).length,
      foodValue,
      rateBps: rate,
      commissionPesewas: fee,
      status: statementsGenerated
        ? "Statement issued (Due Mon 10:00)"
        : v.billing_status.toUpperCase(),
    };
  });

  const totalCommissionReceivable = ledgerRows.reduce((s, r) => s + r.commissionPesewas, 0);
  const sampleCourierLedgerLiability = computeRiderLedgerBalance([
    { amountPesewas: 25000 },
    { amountPesewas: -500 },
  ]);

  const combinedAudit: AuditEntry[] = [
    ...(userOrders ?? []).map((o) => ({
      id: `aud-${o.id}`,
      timestamp:
        new Date(o.created_at).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "UTC",
        }) + " GMT",
      actor: user?.email ?? "Customer",
      orderNumber: o.order_number,
      event: `Preview order saved (${o.payment_mode})`,
      reason: `Food ${money(o.food_total_pesewas)} + GH¢4.00 cash delivery at ${o.drop_point}.`,
    })),
    ...BASE_AUDIT_LOG,
  ].filter(
    (entry) =>
      !auditFilter ||
      `${entry.orderNumber} ${entry.actor} ${entry.event} ${entry.reason}`
        .toLowerCase()
        .includes(auditFilter.toLowerCase()),
  );

  return (
    <div className="simple-page">
      <div className="ops-heading">
        <div>
          <span className="eyebrow">COORDINATOR &amp; OPERATIONS DASHBOARD · PILOT PREVIEW</span>
          <h1>
            Daily rhythm &amp; ledger<span className="heading-dot">.</span>
          </h1>
          <p className="page-intro">
            {PILOT_SITE} · Single board for slots, runs, vendor commission, and immutable audit log.
          </p>
        </div>
        <div className="ops-controls">
          <span className="status-pill">
            <LayoutDashboard size={14} />
            {slotOpen ? "Sitting day · Slot open" : "Recess · Slots closed"}
          </span>
          <button
            type="button"
            className="outline-button"
            onClick={async () => {
              await signOutSession();
              toast.success("Admin session locked.");
            }}
          >
            <LogOut size={15} />
            Lock admin
          </button>
        </div>
      </div>

      <div className="preview-alert">
        <strong>
          <AlertTriangle size={15} className="inline mr-1" />
          Exceptions strip
        </strong>
        <p>
          1 order awaiting MoMo confirmation (CH-1042) · 0 late runs (&gt;20m) · 0 cash
          discrepancies.
        </p>
      </div>

      <div className="metric-grid">
        <div className="metric-card">
          <span>Active slot orders</span>
          <b>
            {allBoardOrders.length} / {maxOrdersPerSlot}
          </b>
          <p>
            Cut-off {SLOT_CUTOFF_LABEL} · Handover {SLOT_HANDOVER_LABEL}
          </p>
        </div>
        <div className="metric-card">
          <span>Weekly commission receivable</span>
          <b>{money(totalCommissionReceivable)}</b>
          <p>{statementsGenerated ? "Friday 17:30 statements issued" : "Closes Friday 17:30"}</p>
        </div>
        <div className="metric-card">
          <span>Courier Credit liability (ring-fenced)</span>
          <b>{money(sampleCourierLedgerLiability)}</b>
          <p>Sum of ledger deltas matches cached balances · Daily reconcile OK</p>
        </div>
      </div>

      <div className="ops-tabs flex-wrap">
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "board" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("board")}
        >
          Run board &amp; lunch slots
        </button>
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "ledger" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("ledger")}
        >
          Vendor commission ledger
        </button>
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "audit" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("audit")}
        >
          Order audit trail ({combinedAudit.length})
        </button>
        {(["approvals", "support", "settings", "reports"] as const).map((key) => (
          <button
            type="button"
            key={key}
            className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
              tab === key ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
            }`}
            onClick={() => setTab(key)}
          >
            {key === "approvals"
              ? "Approvals & disputes"
              : key === "support"
                ? "Support & incidents"
                : key === "settings"
                  ? "PRD settings"
                  : "KPI & reports"}
          </button>
        ))}
      </div>

      {tab === "board" && (
        <>
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <Calendar size={18} className="inline mr-2 text-primary" />
                Lunch slot management
              </h2>
              <button
                type="button"
                className="outline-button"
                onClick={() => {
                  const next = !slotOpen;
                  setSlotOpen(next);
                  setLunchSlotOpen(next);
                  toast.info(
                    next
                      ? "Sitting day active: 12:30 PM slot open until 11:30 AM."
                      : "Recess / Holiday mode: checkout blocked for customers and no statements generated.",
                  );
                }}
              >
                {slotOpen ? "Close slot (Recess / Holiday)" : "Re-open sitting day slot"}
              </button>
            </div>
            <div className="metric-grid">
              <div className="metric-card">
                <span>
                  <Clock3 size={14} className="inline mr-1" />
                  Schedule
                </span>
                <b>
                  {SLOT_CUTOFF_LABEL} → {SLOT_HANDOVER_LABEL}
                </b>
                <p>{PILOT_SITE}</p>
              </div>
              <div className="metric-card">
                <span>Max orders per run</span>
                <b>{maxOrdersPerRun}</b>
                <div className="ops-actions">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => setMaxOrdersPerRun((n) => Math.max(5, n - 5))}
                  >
                    -5
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => setMaxOrdersPerRun((n) => Math.min(40, n + 5))}
                  >
                    +5
                  </button>
                </div>
              </div>
              <div className="metric-card">
                <span>Max orders per slot</span>
                <b>{maxOrdersPerSlot}</b>
                <div className="ops-actions">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => setMaxOrdersPerSlot((n) => Math.max(20, n - 10))}
                  >
                    -10
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => setMaxOrdersPerSlot((n) => Math.min(120, n + 10))}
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
              {allBoardOrders
                .filter((o) => o.column === "prep")
                .map((o) => (
                  <div className="ops-order" key={o.orderNumber}>
                    <h3>{o.orderNumber}</h3>
                    <p>
                      {o.vendor} · Courier: {o.courier}
                    </p>
                    <p>Total: {money(o.totalPesewas)}</p>
                    <span className="status-pill">{o.status}</span>
                  </div>
                ))}
            </div>
            <div className="run-column">
              <h2>Picked Up &amp; At Gate</h2>
              {allBoardOrders
                .filter((o) => o.column === "gate")
                .map((o) => (
                  <div className="ops-order" key={o.orderNumber}>
                    <h3>{o.orderNumber}</h3>
                    <p>
                      {o.vendor} · Courier: {o.courier}
                    </p>
                    <p>Total: {money(o.totalPesewas)}</p>
                    <span className="status-pill">{o.status}</span>
                  </div>
                ))}
            </div>
            <div className="run-column">
              <h2>Delivered &amp; Resolved</h2>
              {allBoardOrders
                .filter((o) => o.column === "done")
                .map((o) => (
                  <div className="ops-order" key={o.orderNumber}>
                    <h3>{o.orderNumber}</h3>
                    <p>
                      {o.vendor} · Courier: {o.courier}
                    </p>
                    <p>Total: {money(o.totalPesewas)}</p>
                    <span className="status-pill">{o.status}</span>
                  </div>
                ))}
            </div>
          </div>
        </>
      )}

      {tab === "ledger" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <ReceiptText size={18} className="inline mr-2 text-primary" />
              Vendor commission ledger (10%–15%)
            </h2>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setStatementsGenerated(true);
                toast.success(
                  "Friday 17:30 statements generated. Vendors notified; payment due Monday 10:00 (grace to 10:30).",
                );
              }}
            >
              <FileCheck2 size={16} />
              {statementsGenerated
                ? "Friday 17:30 statements issued"
                : "Generate Friday 17:30 statements"}
            </button>
          </div>
          <p className="small muted mb-4">
            Rate in force at order time is snapshotted on each order (allowed range 1000–1500 bps /
            10%–15%). Adjusting a rate applies to new orders only.
          </p>
          <table className="ops-table">
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Orders</th>
                <th>Food subtotal</th>
                <th>Rate</th>
                <th>Commission</th>
                <th>Billing status</th>
              </tr>
            </thead>
            <tbody>
              {ledgerRows.map((row) => (
                <tr key={row.vendor.id}>
                  <td>
                    <strong>{row.vendor.name}</strong>
                  </td>
                  <td>{row.ordersCount}</td>
                  <td>{money(row.foodValue)}</td>
                  <td>
                    <select
                      aria-label={`Commission rate for ${row.vendor.name}`}
                      value={row.rateBps}
                      onChange={(e) =>
                        setRatesBps((prev) => ({
                          ...prev,
                          [row.vendor.id]: Number(e.target.value),
                        }))
                      }
                      className="rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      <option value={1000}>10% (1000 bps)</option>
                      <option value={1200}>12% (1200 bps)</option>
                      <option value={1500}>15% (1500 bps)</option>
                    </select>
                  </td>
                  <td>
                    <strong>{money(row.commissionPesewas)}</strong>
                  </td>
                  <td>{row.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="checkout-info">
            <ShieldCheck size={19} />
            <span>
              Billing cycle: Monday 00:00 to Friday 17:00. Statements issue Friday 17:30; unpaid
              vendors move to Grace Monday 10:00 and Paused at Monday 10:30.
            </span>
          </div>

          <div className="ops-actions">
            <button
              type="button"
              className="outline-button"
              onClick={() => {
                setReconciledOk(true);
                toast.success(
                  `Nightly reconciliation passed: ${money(sampleCourierLedgerLiability)} ledger total matches cached courier balances (GH¢0.00 variance).`,
                );
              }}
            >
              {reconciledOk
                ? "Nightly reconciliation verified (GH¢0.00 variance)"
                : "Run nightly ledger reconciliation"}
            </button>
          </div>

          <div className="checkout-section mt-6">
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
          </div>
        </section>
      )}

      {tab === "approvals" && (
        <section className="checkout-section">
          <h2>Vendor, courier &amp; refund approvals</h2>
          <div className="ops-actions flex-wrap">
            {[
              "Approve Auntie Efua vendor",
              "Suspend courier Yaw",
              "Approve GH¢45 refund",
              "Resolve vendor dispute",
            ].map((action) => (
              <button
                key={action}
                type="button"
                className="outline-button"
                onClick={() => toast.success(`${action} recorded with audit trail.`)}
              >
                {action}
              </button>
            ))}
          </div>
          <p className="small muted">
            Credit adjustments above GH¢50 require a mandatory reason and second approver.
          </p>
        </section>
      )}

      {tab === "support" && (
        <section className="checkout-section">
          <h2>Support &amp; food-safety incident queue</h2>
          <table className="ops-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Category</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>SUP-1042</td>
                <td>Missing item</td>
                <td>Open</td>
                <td>
                  <button
                    className="outline-button"
                    onClick={() => toast.success("Incident assigned.")}
                  >
                    Investigate
                  </button>
                </td>
              </tr>
              <tr>
                <td>SUP-1044</td>
                <td>Food safety</td>
                <td>Open</td>
                <td>
                  <button
                    className="outline-button"
                    onClick={() => toast.success("Vendor paused pending review.")}
                  >
                    Pause vendor
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {tab === "settings" && (
        <section className="checkout-section">
          <h2>PRD Section 11 settings</h2>
          <div className="ops-form">
            <label>
              Cut-off <input defaultValue={SLOT_CUTOFF_LABEL} />
            </label>
            <label>
              Handover <input defaultValue={SLOT_HANDOVER_LABEL} />
            </label>
            <label>
              Delivery fee <input defaultValue="GH¢4.00" />
            </label>
            <label>
              Courier minimum credit <input defaultValue="GH¢20.00" />
            </label>
            <label>
              Vendor commission <input defaultValue="10–15%" />
            </label>
          </div>
          <button
            type="button"
            className="primary-button"
            onClick={() => toast.success("Settings submitted for persistence in admin_settings.")}
          >
            Save settings
          </button>
        </section>
      )}

      {tab === "reports" && (
        <section className="checkout-section">
          <h2>KPI, finance &amp; leakage reports</h2>
          <p className="small muted">
            Orders, completed runs, cash variance, cancellations, disputes and reconciliation
            mismatch.
          </p>
          <button
            type="button"
            className="outline-button"
            onClick={() => {
              const csv =
                "metric,value\ncompleted_orders," +
                allBoardOrders.length +
                "\ncommission," +
                totalCommissionReceivable;
              const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
              const link = document.createElement("a");
              link.href = url;
              link.download = "chopify-kpi-report.csv";
              link.click();
              URL.revokeObjectURL(url);
              toast.success("CSV report downloaded.");
            }}
          >
            Export CSV
          </button>
        </section>
      )}

      {tab === "audit" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>Order &amp; financial audit trail</h2>
            <span className="subtle-tag">APPEND-ONLY · READ ONLY</span>
          </div>
          <div className="ops-form">
            <input
              type="text"
              placeholder="Filter audit events by order number, actor, or reason..."
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
            />
          </div>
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
              {combinedAudit.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.timestamp}</td>
                  <td>{entry.actor}</td>
                  <td>
                    <strong>{entry.orderNumber}</strong>
                  </td>
                  <td>{entry.event}</td>
                  <td>{entry.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
