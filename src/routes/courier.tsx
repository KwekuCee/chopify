import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Bike,
  Wallet,
  KeyRound,
  ShieldAlert,
  CheckCircle2,
  Banknote,
  AlertTriangle,
  MapPin,
  Eye,
  EyeOff,
  WifiOff,
  UserCheck,
} from "lucide-react";
import { catalogOptions, pageHead, PILOT_SITE, SLOT_HANDOVER_LABEL } from "@/lib/catalog";
import {
  canAcceptRun,
  canAssignCodRun,
  computeRiderLedgerBalance,
  DELIVERY_FEE_PESEWAS,
  money,
  refundFee,
  RIDER_CASH_CAP_PESEWAS,
  RIDER_CREDIT_CAP_PESEWAS,
  RIDER_MIN_ONLINE_PESEWAS,
  RIDER_MIN_TOPUP_PESEWAS,
  RIDER_SERVICE_CHARGE_PESEWAS,
  riderNetEarnings,
  riderRunDeliveryCash,
  riderRunServiceCharge,
  type RiderLedgerEntry,
} from "@/lib/money";
import { supabase } from "@/integrations/supabase/client";
import { useChopGate } from "@/components/chopgate/provider";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import { toast } from "sonner";

type CourierOrderState = "pending" | "delivered" | "locked" | "noshow";

type CourierDropOrder = {
  id: string;
  orderNumber: string;
  vendorName: string;
  customerName: string;
  itemsSummary: string;
  paymentMode: "momo" | "cash";
  foodCashPesewas: number;
  expectedCode: string;
  state: CourierOrderState;
  source: "live_preview" | "sample";
};

const INITIAL_LEDGER: RiderLedgerEntry[] = [
  {
    id: "led-init",
    type: "topup",
    amountPesewas: 5000,
    balanceAfterPesewas: 5000,
    referenceId: "MOMO-INIT-01",
    reason: "Opening Courier Credit balance (MoMo top-up)",
    createdAt: "08:15 GMT",
  },
];

const SAMPLE_RUN_ORDERS: CourierDropOrder[] = [
  {
    id: "run-1042",
    orderNumber: "CH-1042",
    vendorName: "Auntie Efua’s Kitchen",
    customerName: "Ama (Committee Clerk)",
    itemsSummary: "2× Jollof & grilled chicken",
    paymentMode: "momo",
    foodCashPesewas: 0,
    expectedCode: "4821",
    state: "pending",
    source: "sample",
  },
  {
    id: "run-1044",
    orderNumber: "CH-1044",
    vendorName: "The Waakye Spot",
    customerName: "Esi (Hansard)",
    itemsSummary: "2× Waakye special, 1× Waakye & egg",
    paymentMode: "cash",
    foodCashPesewas: 9500,
    expectedCode: "7309",
    state: "pending",
    source: "sample",
  },
  {
    id: "run-1046",
    orderNumber: "CH-1046",
    vendorName: "Osu Grill House",
    customerName: "Abena (Legal)",
    itemsSummary: "1× Banku & grilled tilapia",
    paymentMode: "cash",
    foodCashPesewas: 5500,
    expectedCode: "1954",
    state: "pending",
    source: "sample",
  },
];

export const Route = createFileRoute("/courier")({
  head: () =>
    pageHead(
      "Courier dispatch portal",
      "Preview assigned Parliament House gate runs, 4-digit handover verification, Courier Credit, and cash limits.",
    ),
  component: CourierPortal,
});

export function CourierPortal() {
  const { user, account, openAuthForRole, updateAccountProfile } = useChopGate();
  const queryClient = useQueryClient();
  const { data: catalog } = useQuery(catalogOptions);
  const [ledger, setLedger] = useState<RiderLedgerEntry[]>(INITIAL_LEDGER);
  const [online, setOnline] = useState(false);
  const [orderStates, setOrderStates] = useState<Record<string, CourierOrderState>>({});
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [revealedCodes, setRevealedCodes] = useState<Record<string, boolean>>({});
  const [offlineMode, setOfflineMode] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<
    Array<{ order: CourierDropOrder; code: string }>
  >([]);
  const [cashSettledWithVendors, setCashSettledWithVendors] = useState(false);
  const [offerSeconds, setOfferSeconds] = useState(180);
  const [noShowSeconds, setNoShowSeconds] = useState<number | null>(null);

  const isCourierAccount = account?.role === "courier";
  const needsOnboarding = isCourierAccount && !account.profileCompleted;
  const [showOnboarding, setShowOnboarding] = useState(needsOnboarding);

  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [email, setEmail] = useState(account?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [vehicleType, setVehicleType] = useState<"motorbike" | "bicycle" | "foot">(
    account?.courierProfile?.vehicleType ?? "motorbike",
  );
  const [plateNumber, setPlateNumber] = useState(account?.courierProfile?.plateNumber ?? "");
  const [ghanaCardId, setGhanaCardId] = useState(account?.courierProfile?.ghanaCardId ?? "");
  const [momoNumber, setMomoNumber] = useState(account?.courierProfile?.momoNumber ?? "");
  const [guarantorName, setGuarantorName] = useState(account?.courierProfile?.guarantorName ?? "");
  const [guarantorPhone, setGuarantorPhone] = useState(
    account?.courierProfile?.guarantorPhone ?? "",
  );
  const [preferredZone, setPreferredZone] = useState(
    account?.courierProfile?.preferredZone ?? "Parliament House · Osu / Ridge",
  );
  const [orientationAccepted, setOrientationAccepted] = useState(
    account?.courierProfile?.orientationAccepted ?? false,
  );
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!account) return;
    setFullName(account.fullName);
    setPhone(account.phone);
    setEmail(account.email);
    if (account.role === "courier" && !account.profileCompleted) {
      setShowOnboarding(true);
    }
    if (account.courierProfile) {
      setVehicleType(account.courierProfile.vehicleType);
      setPlateNumber(account.courierProfile.plateNumber);
      setGhanaCardId(account.courierProfile.ghanaCardId);
      setMomoNumber(account.courierProfile.momoNumber);
      setGuarantorName(account.courierProfile.guarantorName);
      setGuarantorPhone(account.courierProfile.guarantorPhone);
      setPreferredZone(account.courierProfile.preferredZone);
      setOrientationAccepted(account.courierProfile.orientationAccepted);
    }
  }, [account]);

  useEffect(() => {
    if (!online || offerSeconds <= 0) return;
    const timer = window.setInterval(
      () => setOfferSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [online, offerSeconds]);

  useEffect(() => {
    if (noShowSeconds === null || noShowSeconds <= 0) return;
    const timer = window.setInterval(
      () => setNoShowSeconds((seconds) => (seconds === null ? null : Math.max(0, seconds - 1))),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [noShowSeconds]);

  const balancePesewas = computeRiderLedgerBalance(ledger);

  const { data: userOrders } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const result = await supabase
        .from("preview_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(10);
      if (result.error) throw result.error;
      return result.data;
    },
  });

  const userRunOrders: CourierDropOrder[] = (userOrders ?? []).map((o) => {
    const items = Array.isArray(o.items)
      ? (o.items as unknown as { name: string; quantity: number }[])
      : [];
    const vendorName = catalog?.vendors.find((v) => v.id === o.vendor_id)?.name ?? o.vendor_id;
    return {
      id: o.id,
      orderNumber: o.order_number,
      vendorName,
      customerName: account?.fullName || user?.email || "Preview Customer",
      itemsSummary: items.map((i) => `${i.quantity}× ${i.name}`).join(", ") || "Preview lunch",
      paymentMode: o.payment_mode === "cash" ? "cash" : "momo",
      foodCashPesewas: o.payment_mode === "cash" ? o.food_total_pesewas : 0,
      expectedCode: o.handover_code,
      state: orderStates[o.id] ?? (o.status === "delivered" ? "delivered" : "pending"),
      source: "live_preview",
    };
  });

  const runOrders = [
    ...userRunOrders,
    ...SAMPLE_RUN_ORDERS.map((o) => ({
      ...o,
      state: orderStates[o.id] ?? o.state,
    })),
  ];

  const pendingOrders = runOrders.filter((o) => o.state === "pending");
  const deliveredOrders = runOrders.filter((o) => o.state === "delivered");
  const reservedPesewas = riderRunServiceCharge(pendingOrders.length);
  const availablePesewas = Math.max(0, balancePesewas - reservedPesewas);

  const canGoOnline = canAcceptRun(availablePesewas, 1);
  const shortfallPesewas = Math.max(0, RIDER_MIN_ONLINE_PESEWAS - availablePesewas);
  const lowBalance = availablePesewas < RIDER_MIN_ONLINE_PESEWAS * 2;

  const deliveryCashCollected = riderRunDeliveryCash(deliveredOrders.length);
  const vendorFoodCashCollected = cashSettledWithVendors
    ? 0
    : deliveredOrders.reduce((s, o) => s + o.foodCashPesewas, 0);
  const cashCapRatio = Math.min(
    100,
    Math.round((vendorFoodCashCollected / RIDER_CASH_CAP_PESEWAS) * 100),
  );
  const overCashCap = vendorFoodCashCollected > RIDER_CASH_CAP_PESEWAS;

  const appendLedgerEntry = (
    type: RiderLedgerEntry["type"],
    amountPesewas: number,
    referenceId: string,
    reason: string,
  ) => {
    setLedger((prev) => {
      const nextBalance = Math.max(0, computeRiderLedgerBalance(prev) + amountPesewas);
      const entry: RiderLedgerEntry = {
        id: `led-${Date.now()}-${prev.length}`,
        type,
        amountPesewas,
        balanceAfterPesewas: nextBalance,
        referenceId,
        reason,
        createdAt:
          new Date().toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "UTC",
          }) + " GMT",
      };
      return [entry, ...prev];
    });
  };

  const handleSaveCourierProfile = async () => {
    if (!account) {
      openAuthForRole("courier");
      return;
    }
    if (password && password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    if (!account.passwordSet && password.length < 8) {
      toast.error("Set a password of at least 8 characters.");
      return;
    }
    if (!ghanaCardId.trim()) {
      toast.error("Enter your Ghana Card / national ID.");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await saveAccountOnboardingFn({
        data: {
          fullName: account.fullNameLocked ? undefined : fullName,
          phone,
          email,
          newPassword: password || undefined,
          courierProfile: {
            vehicleType,
            plateNumber: plateNumber.trim(),
            ghanaCardId: ghanaCardId.trim(),
            momoNumber: momoNumber.trim(),
            guarantorName: guarantorName.trim(),
            guarantorPhone: guarantorPhone.trim(),
            preferredZone: preferredZone.trim(),
            orientationAccepted,
          },
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      setPassword("");
      setConfirmPassword("");
      setShowOnboarding(false);
      toast.success("Courier profile and password saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save courier profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleTopUp = (amountPesewas: number) => {
    if (amountPesewas < RIDER_MIN_TOPUP_PESEWAS) {
      toast.error(`Minimum top-up is ${money(RIDER_MIN_TOPUP_PESEWAS)}.`);
      return;
    }
    if (balancePesewas + amountPesewas > RIDER_CREDIT_CAP_PESEWAS) {
      toast.error(`Balance cannot exceed the ${money(RIDER_CREDIT_CAP_PESEWAS)} cap.`);
      return;
    }
    appendLedgerEntry(
      "topup",
      amountPesewas,
      `MOMO-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      "MoMo credit top-up",
    );
    toast.success(`Preview top-up of ${money(amountPesewas)} added to Courier Credit ledger.`);
  };

  const verifySingleOrder = async (order: CourierDropOrder, entered: string): Promise<boolean> => {
    if (order.source === "live_preview") {
      const { data, error } = await supabase.rpc("verify_handover", {
        p_order_id: order.id,
        p_code: entered,
      });
      if (error) {
        toast.error(error.message);
        return false;
      }
      const res = data as { ok?: boolean; locked?: boolean } | null;
      if (res?.ok) {
        if (
          order.paymentMode === "cash" &&
          !canAssignCodRun(vendorFoodCashCollected, order.foodCashPesewas)
        ) {
          toast.warning(
            `Collecting this order exceeds the ${money(RIDER_CASH_CAP_PESEWAS)} vendor cash cap. Settle immediately.`,
          );
        }
        setOrderStates((prev) => ({ ...prev, [order.id]: "delivered" }));
        appendLedgerEntry(
          "delivery_settle",
          -RIDER_SERVICE_CHARGE_PESEWAS,
          order.orderNumber,
          `Handover settled (${order.orderNumber})`,
        );
        await queryClient.invalidateQueries({ queryKey: ["orders", user?.id] });
        toast.success(
          `${order.orderNumber} delivered! ${money(RIDER_SERVICE_CHARGE_PESEWAS)} service charge settled.`,
        );
        return true;
      }
    }

    if (entered === order.expectedCode) {
      if (
        order.paymentMode === "cash" &&
        !canAssignCodRun(vendorFoodCashCollected, order.foodCashPesewas)
      ) {
        toast.warning(
          `Collecting this order exceeds the ${money(RIDER_CASH_CAP_PESEWAS)} vendor cash cap. Settle with vendors immediately after drop.`,
        );
      }
      setOrderStates((prev) => ({ ...prev, [order.id]: "delivered" }));
      appendLedgerEntry(
        "delivery_settle",
        -RIDER_SERVICE_CHARGE_PESEWAS,
        order.orderNumber,
        `Handover settled (${order.orderNumber})`,
      );
      toast.success(
        `${order.orderNumber} delivered! ${money(RIDER_SERVICE_CHARGE_PESEWAS)} service charge settled.`,
      );
      return true;
    }

    const nextAttempts = (attempts[order.id] ?? 0) + 1;
    setAttempts((prev) => ({ ...prev, [order.id]: nextAttempts }));
    if (nextAttempts >= 3) {
      setOrderStates((prev) => ({ ...prev, [order.id]: "locked" }));
      toast.error(
        `3 wrong attempts on ${order.orderNumber}. Order locked and coordinator notified.`,
      );
    } else {
      toast.error(`Wrong code. ${3 - nextAttempts} attempt(s) left before lockout.`);
    }
    return false;
  };

  const handleVerifyCode = async (order: CourierDropOrder) => {
    if (order.state !== "pending") return;
    const entered = (codeInputs[order.id] ?? "").trim();
    if (!/^\d{4}$/.test(entered)) {
      toast.error("Enter the customer’s 4-digit handover code.");
      return;
    }

    if (offlineMode) {
      setOfflineQueue((prev) => [...prev, { order, code: entered }]);
      setOrderStates((prev) => ({ ...prev, [order.id]: "delivered" }));
      toast.info(
        `${order.orderNumber} cached offline for idempotent handover sync once connection returns.`,
      );
      return;
    }

    await verifySingleOrder(order, entered);
  };

  const syncOfflineQueue = async () => {
    const items = [...offlineQueue];
    setOfflineMode(false);
    setOfflineQueue([]);
    for (const item of items) {
      await verifySingleOrder(item.order, item.code);
    }
    toast.success(`Synced ${items.length} queued handover(s).`);
  };

  const handleNoShow = (order: CourierDropOrder) => {
    setOrderStates((prev) => ({ ...prev, [order.id]: "noshow" }));
    appendLedgerEntry(
      "reserve_release",
      0,
      order.orderNumber,
      `No-show release (${order.orderNumber})`,
    );
    toast.info(
      `${order.orderNumber} marked Customer no-show (5m wait + 2 calls). ${money(RIDER_SERVICE_CHARGE_PESEWAS)} reserve released.`,
    );
  };

  return (
    <div className="simple-page">
      <div className="ops-heading">
        <div>
          <span className="eyebrow">COURIER DISPATCH PORTAL · PILOT PREVIEW</span>
          <h1>
            Gate run &amp; Courier Credit<span className="heading-dot">.</span>
          </h1>
          <p className="page-intro">
            Assigned {SLOT_HANDOVER_LABEL} run to {PILOT_SITE}. Earn {money(DELIVERY_FEE_PESEWAS)}{" "}
            cash per drop minus {money(RIDER_SERVICE_CHARGE_PESEWAS)} service charge.
          </p>
        </div>
        <div className="ops-controls">
          {account && (
            <button
              type="button"
              className="outline-button"
              onClick={() => setShowOnboarding((prev) => !prev)}
            >
              <UserCheck size={15} />
              {showOnboarding ? "Hide profile" : "Courier profile"}
            </button>
          )}
          <button
            type="button"
            className="outline-button"
            onClick={() => setOfflineMode(!offlineMode)}
          >
            <WifiOff size={15} />
            {offlineMode ? "Gate signal: Offline" : "Gate signal: Online"}
          </button>
          <button
            type="button"
            className={online ? "primary-button" : "outline-button"}
            disabled={!canGoOnline}
            onClick={() => {
              setOnline(!online);
              toast.success(!online ? "You are Online for lunch runs." : "You are Offline.");
            }}
          >
            <Bike size={17} />
            {online ? "Online · Taking runs" : "Go Online"}
          </button>
        </div>
      </div>

      {showOnboarding && account && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>Courier onboarding &amp; profile</h2>
            <span className="subtle-tag">
              {account.onboardingStatus === "temporary" ? "TEMPORARY ACCESS" : "VERIFIED COURIER"}
            </span>
          </div>
          <p className="small muted mb-4">
            Complete your courier contact, password, vehicle, and guarantor details to activate your
            dispatch account.
          </p>
          <IdentityFields
            fullName={fullName}
            onFullNameChange={setFullName}
            fullNameLocked={account.fullNameLocked}
            phone={phone}
            onPhoneChange={setPhone}
            email={email}
            onEmailChange={setEmail}
            password={password}
            onPasswordChange={setPassword}
            confirmPassword={confirmPassword}
            onConfirmPasswordChange={setConfirmPassword}
            passwordAlreadySet={account.passwordSet}
          />
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label className="auth-phone-label" htmlFor="courier-vehicle">
                Vehicle type
              </label>
              <select
                id="courier-vehicle"
                value={vehicleType}
                onChange={(e) =>
                  setVehicleType(
                    e.target.value === "bicycle"
                      ? "bicycle"
                      : e.target.value === "foot"
                        ? "foot"
                        : "motorbike",
                  )
                }
              >
                <option value="motorbike">Motorbike / Dispatch Okada</option>
                <option value="bicycle">Bicycle / E-bike</option>
                <option value="foot">On foot (Nearby zone)</option>
              </select>
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="courier-plate">
                Registration / Plate number
              </label>
              <input
                id="courier-plate"
                className="auth-text-input mt-1.5"
                placeholder="e.g. M-24-GR 4812"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="courier-ghana-card">
                Ghana Card / National ID
              </label>
              <input
                id="courier-ghana-card"
                className="auth-text-input mt-1.5"
                placeholder="GHA-XXXXXXXXX-X"
                value={ghanaCardId}
                onChange={(e) => setGhanaCardId(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="courier-momo">
                Courier MoMo number
              </label>
              <input
                id="courier-momo"
                className="auth-text-input mt-1.5"
                placeholder="024 000 0000"
                value={momoNumber}
                onChange={(e) => setMomoNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="courier-guarantor-name">
                Guarantor full name
              </label>
              <input
                id="courier-guarantor-name"
                className="auth-text-input mt-1.5"
                placeholder="Next-of-kin or guarantor"
                value={guarantorName}
                onChange={(e) => setGuarantorName(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="courier-guarantor-phone">
                Guarantor phone number
              </label>
              <input
                id="courier-guarantor-phone"
                className="auth-text-input mt-1.5"
                placeholder="020 000 0000"
                value={guarantorPhone}
                onChange={(e) => setGuarantorPhone(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <label className="auth-phone-label" htmlFor="courier-zone">
                Preferred pickup &amp; handover zone
              </label>
              <input
                id="courier-zone"
                className="auth-text-input mt-1.5"
                placeholder="Parliament House · Osu / Ridge"
                value={preferredZone}
                onChange={(e) => setPreferredZone(e.target.value)}
              />
            </div>
          </div>
          <label className="consent-line mt-4">
            <input
              type="checkbox"
              checked={orientationAccepted}
              onChange={(e) => setOrientationAccepted(e.target.checked)}
            />
            I accept courier orientation and a shadowed pilot run.
          </label>
          <div className="ops-actions">
            <button
              type="button"
              className="primary-button"
              disabled={savingProfile}
              onClick={handleSaveCourierProfile}
            >
              {savingProfile ? "Saving..." : "Save courier profile"}
            </button>
          </div>
        </section>
      )}

      {offlineQueue.length > 0 && (
        <div className="portal-auth-banner">
          <div>
            <strong>{offlineQueue.length} cached gate handover(s) awaiting signal</strong>
            <p>Verified codes are saved locally and settle idempotently when connection returns.</p>
          </div>
          <button type="button" className="primary-button shrink-0" onClick={syncOfflineQueue}>
            Sync {offlineQueue.length} handover(s)
          </button>
        </div>
      )}

      {!user && !account && (
        <div className="portal-auth-banner">
          <div>
            <strong>Courier sign-in required for assigned runs</strong>
            <p>
              Sign in with your approved courier account to accept Parliament House runs and manage
              your Courier Credit balance.
            </p>
          </div>
          <button
            type="button"
            className="primary-button shrink-0"
            onClick={() => openAuthForRole("courier")}
          >
            Sign in as Courier
          </button>
        </div>
      )}

      {!canGoOnline && (
        <div className="preview-alert">
          <strong>Go Online disabled.</strong>
          <p>
            You need {money(RIDER_MIN_ONLINE_PESEWAS)} available credit to go online. Add{" "}
            {money(shortfallPesewas)} to start.
          </p>
        </div>
      )}

      {canGoOnline && lowBalance && (
        <div className="preview-alert">
          <strong>Low Courier Credit warning.</strong>
          <p>
            Available credit ({money(availablePesewas)}) is below{" "}
            {money(RIDER_MIN_ONLINE_PESEWAS * 2)}. Top up before the next slot.
          </p>
        </div>
      )}

      {online && offerSeconds > 0 && (
        <div className="run-offer-card">
          <div>
            <span className="eyebrow">
              NEW RUN OFFER · EXPIRES IN {Math.floor(offerSeconds / 60)}:
              {String(offerSeconds % 60).padStart(2, "0")}
            </span>
            <h2>Parliament House gate · 12:30 PM</h2>
            <p>20 orders maximum · 3-minute acceptance window</p>
          </div>
          <div className="ops-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setOfferSeconds(0);
                toast.success("Run accepted. Pickup checklist is now unlocked.");
              }}
            >
              Accept run
            </button>
            <button
              type="button"
              className="outline-button"
              onClick={() => {
                setOfferSeconds(0);
                toast.info("Run declined.");
              }}
            >
              Decline
            </button>
          </div>
        </div>
      )}

      <div className="metric-grid">
        <div className="metric-card">
          <span>
            <Wallet size={14} className="inline mr-1" />
            Available Courier Credit
          </span>
          <b>{money(availablePesewas)}</b>
          <p>
            Total {money(balancePesewas)} · Reserved {money(reservedPesewas)} (
            {pendingOrders.length} × {money(RIDER_SERVICE_CHARGE_PESEWAS)})
          </p>
        </div>
        <div className="metric-card">
          <span>Run net earnings</span>
          <b>{money(riderNetEarnings(deliveredOrders.length))}</b>
          <p>
            {deliveredOrders.length} delivered · Potential{" "}
            {money(riderNetEarnings(runOrders.length))} for {runOrders.length} orders
          </p>
        </div>
        <div className="metric-card">
          <span>
            <Banknote size={14} className="inline mr-1" />
            Vendor cash held (GH¢300 cap)
          </span>
          <b>{money(vendorFoodCashCollected)}</b>
          <p>
            {cashCapRatio}% of {money(RIDER_CASH_CAP_PESEWAS)} carrying limit · Plus{" "}
            {money(deliveryCashCollected)} your delivery cash
          </p>
        </div>
      </div>

      {overCashCap && (
        <div className="preview-alert">
          <strong>
            <AlertTriangle size={15} className="inline mr-1" />
            Cash carrying cap exceeded!
          </strong>
          <p>
            No courier may hold more than {money(RIDER_CASH_CAP_PESEWAS)} of vendor cash. Settle
            with vendors immediately before accepting more COD orders.
          </p>
        </div>
      )}

      <section className="checkout-section">
        <div className="section-heading">
          <h2>Courier Credit top-up &amp; refund preview</h2>
          <span className="subtle-tag">CAP {money(RIDER_CREDIT_CAP_PESEWAS)}</span>
        </div>
        <p className="small muted">
          Min top-up {money(RIDER_MIN_TOPUP_PESEWAS)} · Non-transferable · Unspent available credit
          is refundable (5% admin fee, min GH¢2.00, max GH¢15.00) when no run is active.
        </p>
        <div className="ops-actions flex-wrap">
          {[1000, 2000, 5000, 10000].map((amt) => (
            <button
              key={amt}
              type="button"
              className="outline-button"
              onClick={() => handleTopUp(amt)}
            >
              + Top up {money(amt)}
            </button>
          ))}
          <button
            type="button"
            className="outline-button"
            disabled={pendingOrders.length > 0 || availablePesewas < 200}
            onClick={async () => {
              const fee = refundFee(availablePesewas);
              const net = Math.max(0, availablePesewas - fee);
              const courierRow = user
                ? await supabase.from("riders").select("id").eq("user_id", user.id).maybeSingle()
                : { data: null, error: null };
              if (courierRow.error || !courierRow.data) {
                toast.info(`Refund calculated: ${money(net)} net; live courier record required.`);
                return;
              }
              const { error } = await supabase.from("rider_credit_refunds").insert({
                rider_id: courierRow.data.id,
                requested_pesewas: availablePesewas,
                admin_fee_pesewas: fee,
                net_pesewas: net,
                status: "requested",
              });
              if (error) toast.error(error.message);
              else toast.success(`Refund request submitted: ${money(net)} net to MoMo.`);
            }}
          >
            {pendingOrders.length > 0
              ? "Refund blocked (run in progress)"
              : `Preview refund (fee ${money(refundFee(availablePesewas))})`}
          </button>
        </div>
      </section>

      <section className="checkout-section">
        <div className="section-heading">
          <h2>
            <MapPin size={18} className="inline mr-2 text-primary" />
            Assigned batch run · {PILOT_SITE}
          </h2>
          <span className="status-pill">
            {pendingOrders.length} pending · {money(riderRunDeliveryCash(runOrders.length))} fees
          </span>
        </div>

        {runOrders.map((order) => {
          const usedAttempts = attempts[order.id] ?? 0;
          const totalCashAtGate =
            DELIVERY_FEE_PESEWAS + (order.paymentMode === "cash" ? order.foodCashPesewas : 0);

          return (
            <article className="ops-order" key={order.id}>
              <div className="section-heading">
                <div>
                  <h3>
                    {order.orderNumber} · {order.customerName}
                  </h3>
                  <p>
                    {order.vendorName} — {order.itemsSummary}
                  </p>
                </div>
                <span className="status-pill">
                  {order.state === "delivered" && <CheckCircle2 size={13} />}
                  {order.state === "locked" && <ShieldAlert size={13} />}
                  {order.state.toUpperCase()}
                </span>
              </div>

              <p className="small">
                Collect at gate: <strong>{money(totalCashAtGate)} cash</strong> (
                {money(DELIVERY_FEE_PESEWAS)} delivery fee
                {order.paymentMode === "cash"
                  ? ` + ${money(order.foodCashPesewas)} vendor food cash`
                  : " · food paid via MoMo"}
                ){" "}
                <button
                  type="button"
                  className="text-button ml-2 inline-flex items-center gap-1"
                  onClick={() =>
                    setRevealedCodes((prev) => ({
                      ...prev,
                      [order.id]: !prev[order.id],
                    }))
                  }
                >
                  {revealedCodes[order.id] ? <EyeOff size={12} /> : <Eye size={12} />}
                  {revealedCodes[order.id]
                    ? `Preview code: ${order.expectedCode}`
                    : "Show preview test code"}
                </button>
              </p>

              {order.state === "pending" && (
                <div className="ops-form">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    aria-label={`4-digit handover code for ${order.orderNumber}`}
                    placeholder="Enter 4-digit customer code"
                    value={codeInputs[order.id] ?? ""}
                    onChange={(e) =>
                      setCodeInputs((prev) => ({
                        ...prev,
                        [order.id]: e.target.value.replace(/\D/g, "").slice(0, 4),
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="primary-button shrink-0"
                    onClick={() => handleVerifyCode(order)}
                  >
                    <KeyRound size={16} />
                    Verify handover
                  </button>
                  <button
                    type="button"
                    className="outline-button shrink-0"
                    onClick={() => {
                      if (noShowSeconds === 0) handleNoShow(order);
                      else {
                        setNoShowSeconds(300);
                        toast.info(
                          "No-show countdown started. Make two calls before marking no-show.",
                        );
                      }
                    }}
                  >
                    {noShowSeconds && noShowSeconds > 0
                      ? `No-show in ${Math.floor(noShowSeconds / 60)}:${String(noShowSeconds % 60).padStart(2, "0")}`
                      : "No-show (5m)"}
                  </button>
                </div>
              )}

              {usedAttempts > 0 && order.state === "pending" && (
                <p className="small text-destructive mt-2">
                  Warning: {usedAttempts}/3 failed code attempts. 3 wrong attempts lock handover and
                  notify the coordinator.
                </p>
              )}

              {order.state === "locked" && (
                <div className="preview-alert mt-3">
                  <strong>
                    <ShieldAlert size={15} className="inline mr-1" />
                    Handover locked after 3 wrong code attempts.
                  </strong>
                  <p>
                    The coordinator has been notified. Do not release the meal until the coordinator
                    verifies the customer.
                  </p>
                </div>
              )}
            </article>
          );
        })}

        {vendorFoodCashCollected > 0 && (
          <div className="ops-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setCashSettledWithVendors(true);
                toast.success(
                  `Settled ${money(vendorFoodCashCollected)} vendor food cash. Vendor confirmation recorded.`,
                );
              }}
            >
              Settle {money(vendorFoodCashCollected)} food cash with vendors
            </button>
          </div>
        )}
      </section>

      <section className="checkout-section">
        <div className="section-heading">
          <h2>Immutable Courier Credit ledger</h2>
          <span className="subtle-tag">APPEND-ONLY · BALANCE {money(balancePesewas)}</span>
        </div>
        <table className="ops-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Type</th>
              <th>Reference</th>
              <th>Reason</th>
              <th>Delta</th>
              <th>Balance after</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.createdAt}</td>
                <td>{entry.type}</td>
                <td>
                  <strong>{entry.referenceId}</strong>
                </td>
                <td>{entry.reason}</td>
                <td>
                  {entry.amountPesewas >= 0 ? "+" : "-"}
                  {money(Math.abs(entry.amountPesewas))}
                </td>
                <td>
                  <strong>{money(entry.balanceAfterPesewas)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
