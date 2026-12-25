import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bike,
  Wallet,
  KeyRound,
  ShieldAlert,
  CheckCircle2,
  Banknote,
  AlertTriangle,
  MapPin,
  Headphones,
  UserCheck,
  BellRing,
  Building2,
  Phone,
  Smartphone,
  PackageCheck,
  ShieldCheck,
  Lock,
  Award,
  Camera,
  Upload,
  Star,
  Check,
  Volume2,
  VolumeX,
  FileText,
} from "lucide-react";
import { catalogOptions, SLOT_HANDOVER_LABEL } from "@/lib/catalog";
import {
  COURIER_PROBATION_COD_CAP_PESEWAS,
  COURIER_PROBATION_DROPS_LIMIT,
  COURIER_PROBATION_MAX_ORDERS_PER_RUN,
  COURIER_REQUIRED_BOND_PESEWAS,
  canAcceptRun,
  canAssignCodRun,
  computeRiderLedgerBalance,
  customerFoodPayablePesewas,
  DELIVERY_FEE_PESEWAS,
  grossCourierDeliveryEarnings,
  isCourierBondEligible,
  isCourierFullyVerified,
  money,
  refundFee,
  RIDER_CASH_CAP_PESEWAS,
  RIDER_CREDIT_CAP_PESEWAS,
  RIDER_MIN_ONLINE_PESEWAS,
  RIDER_MIN_TOPUP_PESEWAS,
  RIDER_SERVICE_CHARGE_PESEWAS,
  riderRunServiceCharge,
  type RiderLedgerEntry,
} from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import { useCourierLiveAlert } from "@/components/chopgate/courier-live-alert-monitor";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { CourierLivenessCheck } from "@/components/chopgate/courier-liveness-check";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import {
  advanceCourierOrderStatusFn,
  beginCourierBondPaymentFn,
  beginCourierCreditTopupFn,
  claimBlueGatePickupFn,
  claimCourierOrderFn,
  getCourierPortalDataFn,
  markCourierOrderDeliveredFn,
  setCourierOnlineStatusFn,
  updateBlueGatePickupStatusFn,
  uploadCourierProfilePhotoFn,
  uploadDeliveryProofPhotoFn,
  verifyCourierBondPaymentFn,
  verifyCourierHandoverFn,
} from "@/lib/ops.functions";
import type { DeliveryProofMethod, OrderPaymentProvider } from "@/lib/ops-types";
import { toast } from "sonner";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import { DashboardHero, DashboardMetric } from "@/components/chopgate/dashboard";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { ProofOfDeliveryBadge } from "@/components/chopgate/delivery-tracker";
import {
  CourierGateArrivalTimer,
  CourierRouteSheetPanel,
  CourierShiftCockpitBar,
  SlideToConfirmControl,
  type CourierShiftMode,
} from "@/components/chopgate/courier-modern-panels";
import { buildGoogleMapsNavUrl, deriveKitchenPickupPin } from "@/lib/portal-modernization";
import { CourierBondReceiptModal } from "@/components/chopgate/courier-bond-receipt-modal";
import { isDownloadableBondDepositEntry, type CourierBondReceiptData } from "@/lib/bond-receipt";

type CourierOrderState = "pending" | "delivered" | "locked" | "noshow";

type CourierDropOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  vendorName: string;
  vendorAddress: string;
  vendorLat: number | null;
  vendorLng: number | null;
  customerName: string;
  customerPhone: string;
  deliveryType: "handover_point" | "office";
  dropPoint: string;
  officeAddress: string;
  itemsSummary: string;
  paymentMode: "momo" | "cash";
  paymentProvider?: OrderPaymentProvider | undefined;
  momoConfirmed?: boolean | undefined;
  foodCashPesewas: number;
  deliveryFeePesewas: number;
  deliveryWindow: "break" | "outside_break";
  requestedDeliveryTime: string;
  expectedCode: string;
  liveStatus: string;
  state: CourierOrderState;
  assignedCourierId: string | null;
  assignedCourierName: string | null;
  deliveryProofMethod?: DeliveryProofMethod | null | undefined;
  deliveryProofPhotoUrl?: string | null | undefined;
  deliveryProofNote?: string | undefined;
  source: "connected";
};

export function CourierPortal() {
  const {
    user,
    account,
    ready,
    openAuthForRole,
    openSupportModal,
    updateAccountProfile,
    signOutSession,
    courierTab,
    setCourierTab,
  } = useChopGate();
  const queryClient = useQueryClient();
  const courierAlert = useCourierLiveAlert();
  const [ledger, setLedger] = useState<RiderLedgerEntry[]>([]);
  const [online, setOnline] = useState(false);
  const [shiftMode, setShiftMode] = useState<CourierShiftMode>("offline");
  const [bagCapacity, setBagCapacity] = useState<number>(6);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [runFilter, setRunFilter] = useState<"all" | "alerts" | "mine" | "delivered">("all");
  const [orderStates, setOrderStates] = useState<Record<string, CourierOrderState>>({});
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [proofModeByOrder, setProofModeByOrder] = useState<Record<string, "pin" | "photo">>({});
  const [proofPhotoByOrder, setProofPhotoByOrder] = useState<Record<string, string>>({});
  const [proofNoteByOrder, setProofNoteByOrder] = useState<Record<string, string>>({});
  const [uploadingProofOrderId, setUploadingProofOrderId] = useState<string | null>(null);
  const [cashSettledWithVendors, setCashSettledWithVendors] = useState(false);
  const [offerSeconds, setOfferSeconds] = useState(0);
  const [noShowSeconds, setNoShowSeconds] = useState<number | null>(null);

  const isCourierAccount = account?.role === "courier";
  const needsOnboarding = isCourierAccount && !account.profileCompleted;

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
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(
    account?.courierProfile?.profilePhotoUrl ?? "",
  );
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [bondAmountCedis, setBondAmountCedis] = useState(
    String(COURIER_REQUIRED_BOND_PESEWAS / 100),
  );
  const [submittingBond, setSubmittingBond] = useState(false);
  const [verifyingBondReturn, setVerifyingBondReturn] = useState(false);
  const [pendingBondRef, setPendingBondRef] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.sessionStorage.getItem("chopify_pending_moolre_bond_ref");
    } catch {
      return null;
    }
  });
  const [submittingTopup, setSubmittingTopup] = useState(false);
  const [activeBondReceipt, setActiveBondReceipt] = useState<CourierBondReceiptData | null>(null);
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const verifiedBondRef = useRef<string | null>(null);

  useQuery(catalogOptions);

  const { data: courierData } = useQuery({
    queryKey: ["courier-portal-data", account?.id ?? "guest"],
    enabled: isCourierAccount,
    queryFn: () => getCourierPortalDataFn(),
    refetchInterval: isCourierAccount ? 5_000 : false,
  });

  useEffect(() => {
    if (typeof courierData?.isOnline === "boolean") {
      setOnline(courierData.isOnline);
    }
  }, [courierData?.isOnline]);

  const verifyMoolreBondRef = useCallback(
    async (reference: string) => {
      const cleanRef = reference.trim();
      if (!cleanRef) return;
      setVerifyingBondReturn(true);
      try {
        const res = await verifyCourierBondPaymentFn({
          data: { reference: cleanRef },
        });
        await queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
        if (res.ok && res.status === "success") {
          try {
            window.sessionStorage.removeItem("chopify_pending_moolre_bond_ref");
          } catch {
            // ignore storage errors
          }
          setPendingBondRef(null);
          toast.success(`${res.message} Bond held is now ${money(res.securityBondPesewas)}.`, {
            duration: 7000,
          });
          if (res.amountPesewas > 0) {
            const vehicleSummary = [
              account?.courierProfile?.vehicleType || vehicleType,
              account?.courierProfile?.plateNumber || plateNumber,
            ]
              .filter(Boolean)
              .join(" · ");
            setActiveBondReceipt({
              id: `BOND-${res.reference.slice(-8).toUpperCase()}`,
              reference: res.reference,
              amountPesewas: res.amountPesewas,
              balanceAfterPesewas: res.securityBondPesewas,
              requiredBondPesewas:
                courierData?.settings.courierRequiredBondPesewas ?? COURIER_REQUIRED_BOND_PESEWAS,
              serviceChargePerDropPesewas: courierData?.settings.serviceChargePesewas ?? 150,
              note: res.message,
              createdAt: new Date().toISOString(),
              courierName: account?.fullName || fullName || "Registered Courier",
              courierPhone: account?.phone || phone || "",
              ...(account?.email || email ? { courierEmail: account?.email || email } : {}),
              ...(account?.courierProfile?.ghanaCardId || ghanaCardId
                ? { ghanaCardId: account?.courierProfile?.ghanaCardId || ghanaCardId }
                : {}),
              ...(vehicleSummary ? { vehicleLabel: vehicleSummary } : {}),
              paymentProvider: "Moolre",
            });
          }
        } else if (res.status === "failed") {
          try {
            window.sessionStorage.removeItem("chopify_pending_moolre_bond_ref");
          } catch {
            // ignore storage errors
          }
          setPendingBondRef(null);
          toast.error(res.message || "Moolre did not confirm this security bond deposit.");
        } else {
          setPendingBondRef(cleanRef);
          toast.info(res.message || "Your Moolre bond deposit is still confirming…");
        }
      } catch (err) {
        setPendingBondRef(cleanRef);
        toast.error(
          err instanceof Error ? err.message : "Could not verify your Moolre bond deposit yet.",
        );
      } finally {
        setVerifyingBondReturn(false);
      }
    },
    [
      account?.courierProfile?.ghanaCardId,
      account?.courierProfile?.plateNumber,
      account?.courierProfile?.vehicleType,
      account?.email,
      account?.fullName,
      account?.phone,
      courierData?.settings.courierRequiredBondPesewas,
      courierData?.settings.serviceChargePesewas,
      email,
      fullName,
      ghanaCardId,
      phone,
      plateNumber,
      queryClient,
      vehicleType,
    ],
  );

  useEffect(() => {
    if (!isCourierAccount || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const urlRef = (
      params.get("bond_ref") ||
      params.get("reference") ||
      params.get("externalref") ||
      ""
    ).trim();
    let storedRef = "";
    try {
      storedRef = (window.sessionStorage.getItem("chopify_pending_moolre_bond_ref") || "").trim();
    } catch {
      storedRef = "";
    }
    const serverRef = (courierData?.pendingBondReference || "").trim();
    const refToVerify = urlRef || storedRef || serverRef;
    if (!refToVerify) return;
    if (verifiedBondRef.current === refToVerify) return;
    verifiedBondRef.current = refToVerify;

    if (urlRef) {
      const cleanUrl = `${window.location.pathname}${window.location.hash || ""}`;
      window.history.replaceState({}, "", cleanUrl);
    }
    setCourierTab("wallet");
    void verifyMoolreBondRef(refToVerify);
  }, [courierData?.pendingBondReference, isCourierAccount, setCourierTab, verifyMoolreBondRef]);

  useEffect(() => {
    if (!isCourierAccount || !account?.id) return;
    const channel = supabase
      .channel(`courier-order-events:${account.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chopgate_order_events",
          filter: "event_type=eq.ready_for_delivery",
        },
        () => {
          void queryClient.invalidateQueries({
            queryKey: ["courier-portal-data", account.id],
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isCourierAccount, account?.id, queryClient]);

  useEffect(() => {
    const alerts = courierData?.smsAlerts ?? [];
    if (!alerts.length) return;
    if (seenAlertIdsRef.current.size === 0) {
      alerts.forEach((a) => seenAlertIdsRef.current.add(a.id));
      return;
    }
    for (const a of alerts) {
      if (!seenAlertIdsRef.current.has(a.id)) {
        seenAlertIdsRef.current.add(a.id);
        toast.info(`SMS Dispatch Alert: ${a.title}`, { duration: 6000 });
      }
    }
  }, [courierData?.smsAlerts]);

  useEffect(() => {
    if (!account) return;
    setFullName(account.fullName);
    setPhone(account.phone);
    setEmail(account.email);
    if (account.role === "courier" && !account.profileCompleted) {
      setCourierTab("profile");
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
      setProfilePhotoUrl(account.courierProfile.profilePhotoUrl ?? "");
    }
  }, [account, setCourierTab]);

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

  const walletLedger: RiderLedgerEntry[] =
    courierData?.creditLedger?.map((entry) => ({
      id: entry.id,
      type: entry.entryType,
      amountPesewas: entry.amountPesewas,
      balanceAfterPesewas: entry.balanceAfterPesewas,
      referenceId: entry.referenceId,
      reason: entry.reason,
      createdAt: entry.createdAt,
    })) ?? ledger;
  const balancePesewas =
    courierData?.creditBalancePesewas ?? computeRiderLedgerBalance(walletLedger);
  const vendorLookup = new Map((courierData?.vendors ?? []).map((v) => [v.id, v]));

  const connectedRunOrders: CourierDropOrder[] = (courierData?.orders ?? [])
    .filter((o) => o.status !== "cancelled")
    .map((o) => {
      const vMeta = vendorLookup.get(o.vendorId);
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        vendorId: o.vendorId,
        vendorName: o.vendorName,
        vendorAddress: vMeta?.shopAddress ?? "Osu / Parliament Catchment, Accra",
        vendorLat: vMeta?.shopLat ?? null,
        vendorLng: vMeta?.shopLng ?? null,
        customerName: o.customerName,
        customerPhone: o.deliveryContactPhone || o.customerPhone,
        deliveryType: o.deliveryType,
        dropPoint: o.dropPoint,
        officeAddress: o.officeAddress,
        itemsSummary: o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ") || "Lunch order",
        paymentMode: o.paymentMode,
        paymentProvider: o.paymentProvider,
        momoConfirmed: o.momoConfirmed,
        foodCashPesewas: o.paymentMode === "cash" ? customerFoodPayablePesewas(o) : 0,
        deliveryFeePesewas: o.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS,
        deliveryWindow: o.deliveryWindow ?? "break",
        requestedDeliveryTime: o.requestedDeliveryTime ?? "",
        expectedCode: o.handoverCode,
        liveStatus: o.status,
        state:
          orderStates[o.id] ??
          (o.status === "delivered" ? "delivered" : o.status === "locked" ? "locked" : "pending"),
        assignedCourierId: o.assignedCourierId,
        assignedCourierName: o.assignedCourierName,
        deliveryProofMethod: o.deliveryProofMethod,
        deliveryProofPhotoUrl: o.deliveryProofPhotoUrl,
        deliveryProofNote: o.deliveryProofNote,
        source: "connected",
      };
    });

  const runOrders: CourierDropOrder[] = connectedRunOrders;
  const courierStatus =
    courierData?.courierStatus ??
    (isCourierAccount && account?.profileCompleted ? "pending" : undefined);
  const isPendingApproval =
    isCourierAccount && Boolean(account?.profileCompleted) && courierStatus === "pending";
  const isSuspendedCourier = isCourierAccount && courierStatus === "suspended";

  const sec = courierData?.courierSecurity;
  const serviceChargePerDrop =
    courierData?.settings.serviceChargePesewas ?? RIDER_SERVICE_CHARGE_PESEWAS;
  const requiredBondPesewas =
    courierData?.settings.courierRequiredBondPesewas ?? COURIER_REQUIRED_BOND_PESEWAS;
  const bondPostedPesewas = sec?.securityBondPesewas ?? 0;
  const bondOutstandingPesewas = Math.max(0, requiredBondPesewas - bondPostedPesewas);
  const bondStatus = sec?.securityBondStatus ?? "unpaid";
  const bondSatisfied = isCourierBondEligible(
    bondStatus,
    bondPostedPesewas,
    requiredBondPesewas,
    serviceChargePerDrop,
  );
  const isCourierVerifiedBadge = isCourierFullyVerified({
    status: courierStatus,
    livenessStatus: sec?.livenessStatus,
  });
  const needsBondGate = isCourierAccount && courierStatus === "active" && !bondSatisfied;
  const runsUnlocked = !isCourierAccount || (isCourierVerifiedBadge && bondSatisfied);
  const probationCompletedDrops = sec?.probationCompletedDrops ?? 0;
  const probationLimitDrops =
    sec?.probationLimitDrops ??
    courierData?.settings.courierProbationDropsLimit ??
    COURIER_PROBATION_DROPS_LIMIT;
  const probationGraduated = sec?.probationGraduated ?? false;
  const effectiveMaxActiveRuns =
    sec?.effectiveMaxActiveRuns ??
    courierData?.settings.courierProbationMaxOrdersPerRun ??
    COURIER_PROBATION_MAX_ORDERS_PER_RUN;
  const effectiveCodCapPesewas =
    sec?.effectiveCodCapPesewas ??
    courierData?.settings.courierProbationCodCapPesewas ??
    COURIER_PROBATION_COD_CAP_PESEWAS;
  const activeClaimedCount = sec?.activeClaimedCount ?? 0;

  const unclaimedConnectedOrders = connectedRunOrders.filter(
    (o) =>
      o.liveStatus === "ready" &&
      !o.assignedCourierId &&
      o.state === "pending" &&
      (!isCourierAccount || probationGraduated || o.deliveryType !== "office"),
  );
  const pendingOrders = runOrders.filter((o) => o.state === "pending");
  const activeClaimedOrders = pendingOrders.filter(
    (order) => order.assignedCourierId === account?.id,
  );
  const deliveredOrders = runOrders.filter((o) => o.state === "delivered");
  const totalRunDeliveryCashPesewas = runOrders.reduce((s, o) => s + o.deliveryFeePesewas, 0);
  const deliveredGrossEarningsPesewas = grossCourierDeliveryEarnings(deliveredOrders);
  const visibleRunOrders = runOrders.filter((o) => {
    if (runFilter === "alerts") return o.liveStatus === "ready" && !o.assignedCourierId;
    if (runFilter === "mine") {
      return o.state === "pending" && o.assignedCourierId === account?.id;
    }
    if (runFilter === "delivered") return o.state === "delivered";
    return Boolean(o.assignedCourierId) || o.liveStatus === "ready";
  });

  const reservedPesewas = riderRunServiceCharge(activeClaimedOrders.length);
  const availablePesewas = Math.max(0, balancePesewas - reservedPesewas);

  const canGoOnline = bondSatisfied || canAcceptRun(availablePesewas, 1);
  const shortfallPesewas = Math.max(0, RIDER_MIN_ONLINE_PESEWAS - availablePesewas);
  const lowBalance = availablePesewas < RIDER_MIN_ONLINE_PESEWAS * 2;
  const lowBond = bondSatisfied && bondPostedPesewas < serviceChargePerDrop * 2;

  useEffect(() => {
    if (bondOutstandingPesewas > 0) {
      setBondAmountCedis((bondOutstandingPesewas / 100).toFixed(2));
    }
  }, [bondOutstandingPesewas]);

  const handleSelectShiftMode = async (mode: CourierShiftMode) => {
    setShiftMode(mode);
    const shouldBeOnline = mode === "online";
    if (shouldBeOnline === online) {
      toast.info(
        mode === "on_break"
          ? "Shift set to On Break — SMS alerts stay paused."
          : mode === "offline"
            ? "Shift set to Offline."
            : "You are Online and receiving dispatch alerts.",
      );
      return;
    }
    setTogglingOnline(true);
    try {
      const res = await setCourierOnlineStatusFn({ data: { isOnline: shouldBeOnline } });
      const resolved = typeof res?.isOnline === "boolean" ? res.isOnline : shouldBeOnline;
      setOnline(resolved);
      if (resolved) setShiftMode("online");
      await queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
      toast.success(
        resolved
          ? "You are Online — you will now receive SMS delivery alerts."
          : mode === "on_break"
            ? "On Break — SMS alerts paused until you resume."
            : "You are Offline — SMS alerts paused until you go online.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update shift status.");
    } finally {
      setTogglingOnline(false);
    }
  };

  const handleToggleOnline = async () => {
    await handleSelectShiftMode(online ? "offline" : "online");
  };

  const rawCourierOrders = courierData?.orders ?? [];
  const myRawActiveOrders = rawCourierOrders.filter(
    (o) =>
      o.assignedCourierId === account?.id &&
      o.status !== "delivered" &&
      o.status !== "cancelled" &&
      o.status !== "locked",
  );
  const vendorAddressById: Record<
    string,
    { address?: string; lat?: number | null; lng?: number | null }
  > = Object.fromEntries(
    (courierData?.vendors ?? []).map((v) => [
      v.id,
      { address: v.shopAddress, lat: v.shopLat ?? null, lng: v.shopLng ?? null },
    ]),
  );

  const vendorFoodCashCollected = cashSettledWithVendors
    ? 0
    : deliveredOrders.reduce((s, o) => s + o.foodCashPesewas, 0);
  const cashCapRatio = Math.min(
    100,
    Math.round((vendorFoodCashCollected / Math.max(1, effectiveCodCapPesewas)) * 100),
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
      openAuthForRole("courier", "signin");
      return;
    }
    if (!email.trim()) {
      toast.error(
        "Enter your email address to activate permanent access and receive your welcome email.",
      );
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
    const cleanedCard = ghanaCardId.trim().toUpperCase();
    if (!/^GHA-\d{9}-\d$/.test(cleanedCard)) {
      toast.error("Enter a valid Ghana Card ID in format GHA-XXXXXXXXX-X.");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await saveAccountOnboardingFn({
        data: {
          ...(account.fullNameLocked ? {} : { fullName }),
          phone,
          email: email.trim(),
          ...(password ? { newPassword: password } : {}),
          courierProfile: {
            vehicleType,
            plateNumber: plateNumber.trim(),
            ghanaCardId: cleanedCard,
            momoNumber: momoNumber.trim(),
            guarantorName: guarantorName.trim(),
            guarantorPhone: guarantorPhone.trim(),
            preferredZone: preferredZone.trim(),
            orientationAccepted,
            ...(profilePhotoUrl ? { profilePhotoUrl } : {}),
          },
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      setPassword("");
      setConfirmPassword("");
      await queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
      setCourierTab("runs");
      if (res.welcomeEmail?.sent) {
        toast.success(
          `Courier registration submitted for Admin verification & welcome email sent to ${res.welcomeEmail.to}.`,
        );
      } else if (res.welcomeEmail?.attempted && !res.welcomeEmail.sent) {
        toast.warning(res.welcomeEmail.message);
      } else {
        toast.success(
          "Courier registration submitted! An admin will verify you in person before activating delivery runs & SMS alerts.",
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save courier profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleTopUp = async (amountPesewas: number) => {
    if (amountPesewas < RIDER_MIN_TOPUP_PESEWAS) {
      toast.error(`Minimum top-up is ${money(RIDER_MIN_TOPUP_PESEWAS)}.`);
      return;
    }
    if (balancePesewas + amountPesewas > RIDER_CREDIT_CAP_PESEWAS) {
      toast.error(`Balance cannot exceed the ${money(RIDER_CREDIT_CAP_PESEWAS)} cap.`);
      return;
    }
    setSubmittingTopup(true);
    try {
      const checkout = await beginCourierCreditTopupFn({ data: { amountPesewas } });
      window.location.assign(checkout.checkoutUrl);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not start Courier Credit top-up.",
      );
      setSubmittingTopup(false);
    }
  };

  const handleClaimRun = async (order: CourierDropOrder) => {
    try {
      await claimCourierOrderFn({ data: { orderId: order.id } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      toast.success(`Accepted ${order.orderNumber}! Head to ${order.vendorName} for pickup.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not accept run.");
    }
  };

  const handleUploadProfilePhoto = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Profile photo must be under 10 MB.");
      return;
    }
    setUploadingPhoto(true);
    try {
      const prepared = await prepareLowDataWebpUpload(file, { maxDimension: 480, quality: 0.78 });
      const res = await uploadCourierProfilePhotoFn({
        data: {
          fileName: prepared.fileName,
          contentType: prepared.contentType,
          base64Data: prepared.base64Data,
        },
      });
      setProfilePhotoUrl(res.photoUrl);
      if (res.account) {
        updateAccountProfile(res.account);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
      ]);
      toast.success(
        "Profile photo optimized to WebP! Customers can see your face clearly even on low data.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload profile photo.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleStageTransition = async (order: CourierDropOrder, next: "picked_up" | "at_gate") => {
    setBusyOrderId(order.id);
    try {
      const res = await advanceCourierOrderStatusFn({
        data: { orderId: order.id, status: next },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      if (next === "picked_up") {
        toast.success(`${order.orderNumber} marked Picked Up. Head to ${order.dropPoint}.`);
      } else {
        toast.success(
          res.customerSmsSent
            ? `${order.orderNumber} marked At Drop. Arrival SMS + PIN sent to customer!`
            : `${order.orderNumber} marked At Drop. Verify the 4-digit PIN or upload a delivery photo to complete.`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update delivery stage.");
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleUploadDeliveryProofPhoto = async (order: CourierDropOrder, file: File | null) => {
    if (!file) return;
    setUploadingProofOrderId(order.id);
    try {
      const prepared = await prepareLowDataWebpUpload(file, { maxDimension: 720, quality: 72 });
      const uploaded = await uploadDeliveryProofPhotoFn({
        data: {
          orderId: order.id,
          fileName: prepared.fileName,
          contentType: prepared.contentType,
          base64Data: prepared.base64Data,
        },
      });
      setProofPhotoByOrder((prev) => ({ ...prev, [order.id]: uploaded.photoUrl }));
      toast.success(`Delivery proof photo ready for ${order.orderNumber}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload delivery proof photo.");
    } finally {
      setUploadingProofOrderId(null);
    }
  };

  const handleSubmitPhotoProofDelivery = async (order: CourierDropOrder) => {
    if (order.state !== "pending") return;
    const photoUrl = proofPhotoByOrder[order.id];
    if (!photoUrl) {
      toast.error("Capture or upload a delivery proof photo first.");
      return;
    }
    const note = (proofNoteByOrder[order.id] ?? "").trim();
    setBusyOrderId(order.id);
    try {
      const result = await markCourierOrderDeliveredFn({
        data: {
          orderId: order.id,
          deliveryProofPhotoUrl: photoUrl,
          ...(note ? { deliveryProofNote: note } : {}),
        },
      });
      setOrderStates((prev) => ({ ...prev, [order.id]: "delivered" }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      toast.success(
        result.serviceChargeRecorded
          ? `${order.orderNumber} delivered with photo proof. ${money(serviceChargePerDrop)} deducted from Security Bond.`
          : `${order.orderNumber} marked delivered with photo proof.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not complete delivery with photo.");
    } finally {
      setBusyOrderId(null);
    }
  };

  const verifySingleOrder = async (order: CourierDropOrder, entered: string): Promise<boolean> => {
    if (order.source === "connected") {
      try {
        const res = await verifyCourierHandoverFn({
          data: { orderId: order.id, code: entered },
        });
        if (res.ok) {
          setOrderStates((prev) => ({ ...prev, [order.id]: "delivered" }));
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
            queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
            queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
          ]);
          toast.success(
            res.serviceChargeRecorded
              ? `${order.orderNumber} delivered. ${money(serviceChargePerDrop)} deducted from Security Bond.`
              : `${order.orderNumber} marked delivered.`,
          );
          return true;
        }
        if (res.locked) {
          setOrderStates((prev) => ({ ...prev, [order.id]: "locked" }));
          toast.error(`3 wrong attempts on ${order.orderNumber}. Handover locked.`);
        } else {
          setAttempts((prev) => ({ ...prev, [order.id]: 3 - res.attemptsLeft }));
          toast.error(`Wrong code. ${res.attemptsLeft} attempt(s) left before lockout.`);
        }
        return false;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Handover verification failed.");
        return false;
      }
    }

    if (entered === order.expectedCode) {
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

    await verifySingleOrder(order, entered);
  };

  const handleNoShow = (order: CourierDropOrder) => {
    setOrderStates((prev) => ({ ...prev, [order.id]: "noshow" }));
    toast.info(
      `${order.orderNumber} marked Customer no-show. Follow the five-minute wait and two-call process.`,
    );
  };

  const smsAlerts = courierData?.smsAlerts ?? [];

  if (!ready && !isCourierAccount) {
    return (
      <div className="simple-page dashboard-page dashboard-courier">
        <div className="checkout-section flex min-h-[220px] items-center justify-center text-center">
          <div>
            <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="text-sm font-medium text-muted-foreground">Opening courier workspace…</p>
          </div>
        </div>
      </div>
    );
  }

  if (!isCourierAccount) {
    return (
      <div className="simple-page dashboard-page dashboard-courier">
        <DashboardHero
          tone="courier"
          icon={Bike}
          eyebrow="COURIER PORTAL · SIGN IN REQUIRED"
          title="Courier Dispatch Portal"
          description="Sign in with your courier account to view live order alerts, claim gate or office delivery runs, verify 4-digit handover codes, and manage your Courier Credit."
        />

        <section className="checkout-section mt-6">
          <div className="section-heading">
            <h2>
              <Bike size={18} className="inline mr-2 text-primary" />
              {account ? `Signed in as ${account.role}` : "Sign in to access courier dispatch"}
            </h2>
            <span className="subtle-tag">PRIVATE COURIER WORKSPACE</span>
          </div>
          <p className="small muted mb-4">
            {account
              ? `You are currently signed in as a ${account.role}. Sign out and switch to a Courier account to access dispatch runs and alerts.`
              : "Live delivery runs, customer phone numbers, and courier payouts are only accessible after signing in to your courier account."}
          </p>
          <div className="ops-actions">
            {account ? (
              <button
                type="button"
                className="outline-button"
                onClick={async () => {
                  await signOutSession();
                  openAuthForRole("courier", "signin");
                }}
              >
                Switch to Courier account
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => openAuthForRole("courier", "signin")}
                >
                  Sign in as Courier
                </button>
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => openAuthForRole("courier", "register")}
                >
                  Register as Courier
                </button>
              </>
            )}
            <Link to="/" className="outline-button">
              Back to home
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="simple-page dashboard-page dashboard-courier">
      <DashboardHero
        tone="courier"
        icon={Bike}
        eyebrow="COURIER DISPATCH · PARLIAMENT HOUSE"
        title={
          courierTab === "runs"
            ? "Live alerts & delivery runs"
            : courierTab === "alerts"
              ? "Mobile SMS alert inbox"
              : courierTab === "wallet"
                ? "Courier Credit & ledger"
                : "Courier profile & vehicle"
        }
        description={`${SLOT_HANDOVER_LABEL} gate and office deliveries. Earn ${money(courierData?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS)} per drop · ${money(serviceChargePerDrop)} service charge deducted from your Security Bond.`}
      >
        <div className="ops-controls">
          {(courierData?.ratingCount ?? 0) > 0 && courierData?.ratingAverage != null && (
            <span className="status-pill tabular-nums" aria-label="Your courier rating">
              <Star size={14} fill="currentColor" />
              {courierData.ratingAverage.toFixed(1)} ({courierData.ratingCount})
            </span>
          )}
          <button
            type="button"
            className="outline-button"
            onClick={() => openSupportModal("courier")}
          >
            <Headphones size={15} />
            Contact Support
          </button>
          <button
            type="button"
            className={online && runsUnlocked ? "primary-button" : "outline-button"}
            disabled={
              togglingOnline ||
              !canGoOnline ||
              !runsUnlocked ||
              isPendingApproval ||
              isSuspendedCourier ||
              !bondSatisfied
            }
            onClick={() => void handleToggleOnline()}
          >
            <Bike size={17} />
            {togglingOnline
              ? "Updating..."
              : isSuspendedCourier
                ? "Account suspended"
                : !runsUnlocked
                  ? "Verification required"
                  : online
                    ? "Online · Taking runs"
                    : "Go Online"}
          </button>
        </div>
      </DashboardHero>

      {needsOnboarding && (
        <div className="preview-alert">
          <strong>
            Temporary courier access — finish registration &amp; request identity review
          </strong>
          <p>
            Set your password, email, Ghana Card ID, and guarantor details in Courier profile. Admin
            will verify your physical card during an in-person or live-video check; do not upload
            identity photos.
          </p>
        </div>
      )}

      {isPendingApproval && (
        <div className="preview-alert border-amber-500/50 bg-amber-50/70" role="status">
          <strong>
            <ShieldAlert size={15} className="inline mr-1 text-amber-700" />
            Account pending Admin verification (Approval required)
          </strong>
          <p>
            Your registration is with the Admin team. Request an identity review and present your
            physical Ghana Card during an in-person or live-video check; do not upload ID photos.
          </p>
        </div>
      )}

      {needsBondGate && (
        <div className="portal-auth-banner border-amber-500/50 bg-amber-50/70" role="alert">
          <div>
            <strong>
              <Lock size={15} className="inline mr-1.5 text-amber-700" />
              {bondStatus === "pending_review"
                ? "Security Bond deposit awaiting Admin confirmation"
                : `Post your refundable ${money(requiredBondPesewas)} Security Bond to unlock runs`}
            </strong>
            <p>
              {bondStatus === "pending_review"
                ? `MoMo Ref ${sec?.securityBondReference || "—"} is under Admin review. Ready-for-delivery SMS alerts unlock as soon as confirmed.`
                : `For food & cash safety, approved couriers must hold a refundable ${money(requiredBondPesewas)} Security Bond before receiving SMS job alerts or claiming orders.`}
            </p>
          </div>
          <button
            type="button"
            className="primary-button shrink-0"
            onClick={() => setCourierTab("wallet")}
          >
            {bondStatus === "pending_review" ? "View bond status" : "Post Security Bond"}
          </button>
        </div>
      )}

      {isCourierAccount && courierStatus === "active" && bondSatisfied && !probationGraduated && (
        <div className="checkout-info my-3" role="status">
          <Award size={18} className="text-primary shrink-0" />
          <div className="flex-1">
            <strong>
              Probation Cap Active ({probationCompletedDrops}/{probationLimitDrops} verified drops)
            </strong>
            <p className="small muted">
              Gate handovers only (no office drops); limited to{" "}
              <strong>{effectiveMaxActiveRuns} active run(s)</strong> per batch and{" "}
              <strong>{money(effectiveCodCapPesewas)}</strong> COD food cash until you complete{" "}
              {probationLimitDrops} verified 4-digit handover deliveries.
            </p>
          </div>
        </div>
      )}

      {isSuspendedCourier && (
        <div className="preview-alert border-destructive/50" role="alert">
          <strong>
            <ShieldAlert size={15} className="inline mr-1 text-destructive" />
            Courier account suspended
          </strong>
          <p>
            Your courier access is currently paused. Contact the coordinator to reactivate your
            account.
          </p>
        </div>
      )}

      {courierTab === "profile" && account && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <UserCheck size={18} className="inline mr-2 text-primary" />
              Courier onboarding, SMS alert phone &amp; vehicle
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {(courierData?.ratingCount ?? 0) > 0 && courierData?.ratingAverage != null && (
                <span className="courier-rating-inline tabular-nums">
                  <Star size={13} fill="currentColor" />
                  {courierData.ratingAverage.toFixed(1)} ({courierData.ratingCount})
                </span>
              )}
              <span className="subtle-tag">
                {account.onboardingStatus === "temporary"
                  ? "TEMPORARY ACCESS"
                  : isPendingApproval
                    ? "PENDING ADMIN APPROVAL"
                    : isSuspendedCourier
                      ? "SUSPENDED"
                      : "APPROVED COURIER"}
              </span>
            </div>
          </div>
          <p className="small muted mb-4">
            Once an admin verifies your Ghana Card and details in person and activates your account,
            your phone receives mNotify BMS SMS alerts whenever an order is marked Ready for
            delivery.
          </p>

          <div className="mb-5 flex flex-wrap items-center gap-4 rounded-xl border border-border bg-background p-4">
            <div className="cg-avatar-ring-wrap">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-primary/20 bg-muted flex items-center justify-center">
                {profilePhotoUrl ? (
                  <img
                    src={profilePhotoUrl}
                    alt={account.fullName || "Courier profile"}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Camera size={26} className="text-muted-foreground" />
                )}
              </div>
              {isCourierVerifiedBadge && (
                <span
                  className="cg-avatar-verified-badge"
                  title="Verified Chopify courier"
                  aria-label="Verified courier"
                >
                  <Check size={11} strokeWidth={3} />
                </span>
              )}
            </div>
            <div className="min-w-[200px] flex-1 space-y-1">
              <strong className="block text-sm">Delivery profile photo (shown to customers)</strong>
              <p className="small muted">
                Upload a clear photo of your face so customers know who is bringing their lunch at
                handover. Photos are automatically converted to compact WebP for low-data viewing.
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <label className="outline-button cursor-pointer inline-flex items-center gap-1.5">
                  <Upload size={15} />
                  {uploadingPhoto
                    ? "Converting & uploading..."
                    : profilePhotoUrl
                      ? "Change profile photo"
                      : "Upload profile photo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="sr-only"
                    disabled={uploadingPhoto}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadProfilePhoto(file);
                      e.target.value = "";
                    }}
                  />
                </label>
                {profilePhotoUrl && (
                  <span className="status-pill">
                    <CheckCircle2 size={13} /> Photo visible to customers
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mb-5">
            <WebPushCard
              isAuthenticated={Boolean(account)}
              roleLabel="ready-for-delivery dispatch alerts"
            />
          </div>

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
          <CourierLivenessCheck
            livenessStatus={sec?.livenessStatus ?? "not_submitted"}
            onSubmitted={() => {
              void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
            }}
          />

          <label className="consent-line mt-4">
            <input
              type="checkbox"
              checked={orientationAccepted}
              onChange={(e) => setOrientationAccepted(e.target.checked)}
            />
            <span>
              I accept courier orientation, Security Bond terms, probation drop limits, the{" "}
              <Link
                to="/terms"
                className="underline underline-offset-2 text-foreground font-medium"
              >
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link
                to="/privacy"
                className="underline underline-offset-2 text-foreground font-medium"
              >
                Privacy Policy
              </Link>
              .
            </span>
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

      {courierTab === "alerts" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <Smartphone size={18} className="inline mr-2 text-primary" />
              Mobile SMS order alert inbox ({smsAlerts.length})
            </h2>
            <span className="subtle-tag">MNOTIFY BMS SMS FEED</span>
          </div>
          <p className="small muted mb-4">
            Approved couriers marked Online receive instant WhatsApp, SMS, and loud Chopify Courier
            alerts as soon as a kitchen marks an order Ready for delivery.
          </p>
          {courierAlert.eligible && (
            <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-50/70 p-4 dark:bg-emerald-950/25">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    <BellRing size={16} className="shrink-0" />
                    <span>
                      {courierAlert.standbyActive
                        ? "Chopify Courier · Looking for orders (standby pinned)"
                        : "Persistent standby & loud courier alarm"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-emerald-800/80 dark:text-emerald-300/80">
                    Keeps Chopify Courier active on your phone and rings loudly until you claim or
                    mute ready runs.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => void courierAlert.toggleSound()}
                  >
                    {courierAlert.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                    {courierAlert.soundEnabled ? "Alarm ON" : "Alarm Muted"}
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => void courierAlert.testChime()}
                  >
                    <BellRing size={14} />
                    Test ringtone
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => void courierAlert.toggleStandbyNotification()}
                  >
                    {courierAlert.standbyEnabled ? "Standby ON" : "Standby OFF"}
                  </button>
                  {courierAlert.wakeLockSupported && (
                    <button
                      type="button"
                      className="outline-button"
                      onClick={() => courierAlert.toggleKeepAwake()}
                    >
                      {courierAlert.keepAwake
                        ? courierAlert.wakeLockActive
                          ? "Screen Awake"
                          : "Awake Ready"
                        : "Allow Sleep"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {isCourierAccount && courierStatus === "active" && bondSatisfied && !online && (
            <div
              className="preview-alert mb-4 flex flex-wrap items-center justify-between gap-3"
              role="status"
            >
              <div>
                <strong>You are currently Offline</strong>
                <p>
                  Your phone will not receive SMS delivery alerts until you mark yourself Online.
                </p>
              </div>
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={togglingOnline || !canGoOnline}
                onClick={() => void handleToggleOnline()}
              >
                <Bike size={15} />
                {togglingOnline ? "Updating..." : "Go Online"}
              </button>
            </div>
          )}
          {smsAlerts.length === 0 ? (
            <p className="small muted">
              {isPendingApproval
                ? "Your courier account is pending in-person Admin approval. Dispatch SMS alerts unlock once approved."
                : isCourierAccount
                  ? "No ready-for-delivery SMS alerts yet. When a kitchen finishes an order and marks it Ready for delivery, it pushes to your phone and appears here."
                  : "Sign in as an approved Courier to inspect live SMS order alerts."}
            </p>
          ) : (
            <div className="space-y-3">
              {smsAlerts.map((alert) => (
                <article className="ops-order" key={alert.id}>
                  <div className="section-heading">
                    <div>
                      <h3>{alert.title}</h3>
                      <p className="small muted">
                        Sent to {alert.recipientCount} recipient(s) via{" "}
                        {alert.channel === "notify" ? "mNotify BMS Live" : "Dispatch Alert Queue"}
                        {alert.campaignId ? ` · Campaign #${alert.campaignId}` : ""}
                      </p>
                    </div>
                    <span className="subtle-tag">
                      {new Date(alert.createdAt).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "UTC",
                      })}
                    </span>
                  </div>
                  <p className="mt-2 rounded-lg border border-border bg-background p-3 text-xs font-medium text-foreground">
                    “{alert.message}”
                  </p>
                  <div className="ops-actions mt-3">
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => setCourierTab("runs")}
                    >
                      View &amp; accept run
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {courierTab === "wallet" && (
        <>
          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <ShieldCheck size={18} className="inline mr-2 text-primary" />
                Refundable Security Bond &amp; Probation Cap
              </h2>
              <span className="status-pill">{bondStatus.replaceAll("_", " ").toUpperCase()}</span>
            </div>
            <div className="metric-grid mt-3">
              <div className="metric-card">
                <span>Required Security Bond</span>
                <b className="tabular-nums">{money(requiredBondPesewas)}</b>
                <p>
                  {money(serviceChargePerDrop)} per completed delivery is deducted from your
                  Security Bond; remaining balance is refundable on exit.
                </p>
              </div>
              <div className="metric-card">
                <span>Your Bond Held</span>
                <b className="tabular-nums">{money(bondPostedPesewas)}</b>
                <p>
                  {sec?.securityBondReference
                    ? `Ref: ${sec.securityBondReference}`
                    : "Pay or top up via Moolre below"}
                  {` · ${money(serviceChargePerDrop)}/drop deducted automatically`}
                </p>
                {(() => {
                  const latestDeposit = (sec?.bondLedger ?? []).find(
                    isDownloadableBondDepositEntry,
                  );
                  if (!latestDeposit && !(bondPostedPesewas > 0 && sec?.securityBondReference)) {
                    return null;
                  }
                  const vehicleSummary = [
                    account?.courierProfile?.vehicleType || vehicleType,
                    account?.courierProfile?.plateNumber || plateNumber,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <button
                      type="button"
                      className="outline-button mt-2 min-h-[34px] px-2.5 text-xs"
                      onClick={() =>
                        setActiveBondReceipt({
                          id: latestDeposit?.id ?? `BOND-${sec!.securityBondReference!.slice(-8)}`,
                          reference: latestDeposit?.reference ?? sec!.securityBondReference!,
                          amountPesewas: latestDeposit?.amountPesewas ?? bondPostedPesewas,
                          balanceAfterPesewas:
                            latestDeposit?.balanceAfterPesewas ?? bondPostedPesewas,
                          requiredBondPesewas,
                          serviceChargePerDropPesewas: serviceChargePerDrop,
                          note:
                            latestDeposit?.note ||
                            "Moolre-verified refundable courier security bond deposit.",
                          createdAt: latestDeposit?.createdAt ?? new Date().toISOString(),
                          courierName: account?.fullName || fullName || "Registered Courier",
                          courierPhone: account?.phone || phone || "",
                          ...(account?.email || email
                            ? { courierEmail: account?.email || email }
                            : {}),
                          ...(sec?.ghanaCardId || ghanaCardId
                            ? { ghanaCardId: sec?.ghanaCardId || ghanaCardId }
                            : {}),
                          ...(vehicleSummary ? { vehicleLabel: vehicleSummary } : {}),
                          paymentProvider: "Moolre",
                        })
                      }
                    >
                      <FileText size={13} /> Receipt / PDF
                    </button>
                  );
                })()}
              </div>
              <div className="metric-card">
                <span>Probation Progress</span>
                <b>
                  {probationGraduated
                    ? "GRADUATED"
                    : `${probationCompletedDrops} / ${probationLimitDrops} drops`}
                </b>
                <p>
                  Active batch cap: {activeClaimedCount}/{effectiveMaxActiveRuns} runs · COD cap{" "}
                  {money(effectiveCodCapPesewas)}
                </p>
              </div>
            </div>

            {verifyingBondReturn && (
              <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs font-semibold text-foreground">
                Verifying your Moolre Security Bond deposit and updating your balance…
              </div>
            )}

            {pendingBondRef && !verifyingBondReturn && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 p-3.5 text-xs">
                <span>
                  Pending Moolre bond deposit <strong>{pendingBondRef}</strong>
                </span>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void verifyMoolreBondRef(pendingBondRef)}
                >
                  Check Moolre deposit
                </button>
              </div>
            )}

            {isCourierAccount && (
              <div className="mt-4 rounded-xl border border-border bg-background p-4 space-y-3">
                <strong className="text-xs block">
                  {bondSatisfied
                    ? "Top up Security Bond via Moolre"
                    : "Pay Refundable Security Bond via Moolre"}
                </strong>
                <p className="small muted">
                  {bondSatisfied
                    ? `Your bond currently holds ${money(bondPostedPesewas)}. Top up any amount via Moolre (MoMo or Card) and the deposited amount will reflect here immediately.`
                    : `Pay at least the outstanding ${money(bondOutstandingPesewas)} via Moolre (Ghana MoMo or Card). Once paid, the deposited amount is credited and shown on your platform immediately.`}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="number"
                    min={bondSatisfied ? 1 : Math.max(1, bondOutstandingPesewas / 100)}
                    step="0.01"
                    aria-label="Security Bond amount in Ghana cedis"
                    placeholder={`Amount GH¢ (min ${money(bondSatisfied ? 100 : bondOutstandingPesewas)})`}
                    value={bondAmountCedis}
                    onChange={(e) => setBondAmountCedis(e.target.value)}
                  />
                  <button
                    type="button"
                    className="primary-button"
                    disabled={submittingBond || verifyingBondReturn}
                    onClick={async () => {
                      setSubmittingBond(true);
                      try {
                        const pesewas = Math.round(Number(bondAmountCedis || 0) * 100);
                        const checkout = await beginCourierBondPaymentFn({
                          data: { amountPesewas: pesewas },
                        });
                        try {
                          window.sessionStorage.setItem(
                            "chopify_pending_moolre_bond_ref",
                            checkout.reference,
                          );
                        } catch {
                          // ignore storage errors
                        }
                        setPendingBondRef(checkout.reference);
                        window.location.assign(checkout.checkoutUrl);
                      } catch (err) {
                        toast.error(
                          err instanceof Error
                            ? err.message
                            : "Could not start Moolre bond payment.",
                        );
                        setSubmittingBond(false);
                      }
                    }}
                  >
                    {submittingBond
                      ? "Opening Moolre…"
                      : bondSatisfied
                        ? "Top up Security Bond (Moolre)"
                        : "Pay Security Bond (Moolre)"}
                  </button>
                </div>
              </div>
            )}

            {(sec?.bondLedger?.length ?? 0) > 0 && (
              <table className="ops-table mt-4">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Reference</th>
                    <th>Amount</th>
                    <th>Bond Held After</th>
                    <th>Note</th>
                    <th>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {sec!.bondLedger.map((entry) => {
                    const canDownloadReceipt = isDownloadableBondDepositEntry(entry);
                    const vehicleSummary = [
                      account?.courierProfile?.vehicleType || vehicleType,
                      account?.courierProfile?.plateNumber || plateNumber,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr key={entry.id}>
                        <td className="uppercase text-xs">{entry.kind.replaceAll("_", " ")}</td>
                        <td>
                          <strong>{entry.reference}</strong>
                        </td>
                        <td className="tabular-nums">
                          {entry.amountPesewas >= 0 ? "+" : "-"}
                          {money(Math.abs(entry.amountPesewas))}
                        </td>
                        <td className="tabular-nums">
                          <strong>{money(entry.balanceAfterPesewas)}</strong>
                        </td>
                        <td className="text-xs muted">{entry.note}</td>
                        <td>
                          {canDownloadReceipt ? (
                            <button
                              type="button"
                              className="outline-button min-h-[32px] px-2.5 text-xs whitespace-nowrap"
                              aria-label={`Open receipt for ${entry.reference}`}
                              onClick={() =>
                                setActiveBondReceipt({
                                  id: entry.id,
                                  reference: entry.reference,
                                  amountPesewas: entry.amountPesewas,
                                  balanceAfterPesewas: entry.balanceAfterPesewas,
                                  requiredBondPesewas,
                                  serviceChargePerDropPesewas: serviceChargePerDrop,
                                  note: entry.note,
                                  createdAt: entry.createdAt,
                                  courierName:
                                    account?.fullName || fullName || "Registered Courier",
                                  courierPhone: account?.phone || phone || "",
                                  ...(account?.email || email
                                    ? { courierEmail: account?.email || email }
                                    : {}),
                                  ...(sec?.ghanaCardId || ghanaCardId
                                    ? { ghanaCardId: sec?.ghanaCardId || ghanaCardId }
                                    : {}),
                                  ...(vehicleSummary ? { vehicleLabel: vehicleSummary } : {}),
                                  paymentProvider: "Moolre",
                                })
                              }
                            >
                              <FileText size={13} /> Receipt / PDF
                            </button>
                          ) : (
                            <span className="text-xs muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {lowBond && (
            <div className="preview-alert">
              <strong>Low Security Bond balance.</strong>
              <p>
                You have {money(bondPostedPesewas)} left in your Security Bond (
                {money(serviceChargePerDrop)} is deducted per delivered order). Top up above to stay
                eligible for runs.
              </p>
            </div>
          )}

          {!bondSatisfied && isCourierAccount && (
            <div className="preview-alert">
              <strong>Go Online disabled.</strong>
              <p>
                Your Security Bond must be active with at least {money(serviceChargePerDrop)} to go
                online and receive SMS alerts.
                {!canGoOnline && shortfallPesewas > 0
                  ? ` Add ${money(bondOutstandingPesewas || requiredBondPesewas)} to restore it.`
                  : ""}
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
              <h2>Courier Credit top-up &amp; refund</h2>
              <span className="subtle-tag">CAP {money(RIDER_CREDIT_CAP_PESEWAS)}</span>
            </div>
            <p className="small muted">
              Min top-up {money(RIDER_MIN_TOPUP_PESEWAS)} · Non-transferable · Unspent available
              credit is refundable (5% admin fee, min GH¢2.00, max GH¢15.00) when no run is active.
            </p>
            <div className="ops-actions flex-wrap">
              {[1000, 1500, 5000, 10000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="outline-button"
                  disabled={submittingTopup}
                  onClick={() => void handleTopUp(amt)}
                >
                  {submittingTopup ? "Opening Moolre…" : `+ Top up ${money(amt)}`}
                </button>
              ))}
              <button
                type="button"
                className="outline-button"
                disabled={activeClaimedOrders.length > 0 || availablePesewas < 200}
                onClick={async () => {
                  const fee = refundFee(availablePesewas);
                  const net = Math.max(0, availablePesewas - fee);
                  const courierRow = user
                    ? await supabase
                        .from("riders")
                        .select("id")
                        .eq("user_id", user.id)
                        .maybeSingle()
                    : { data: null, error: null };
                  if (courierRow.error || !courierRow.data) {
                    toast.info(
                      `Refund calculated: ${money(net)} net; live courier record required.`,
                    );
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
                {activeClaimedOrders.length > 0
                  ? "Refund blocked (run in progress)"
                  : `Preview refund (fee ${money(refundFee(availablePesewas))})`}
              </button>
            </div>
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
                {walletLedger.map((entry) => (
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
        </>
      )}

      {courierTab === "runs" && (
        <div>
          <CourierShiftCockpitBar
            rawOrders={rawCourierOrders}
            online={online}
            shiftMode={shiftMode}
            onSelectShiftMode={handleSelectShiftMode}
            togglingOnline={togglingOnline}
            canToggleOnline={
              canGoOnline &&
              runsUnlocked &&
              !isPendingApproval &&
              !isSuspendedCourier &&
              bondSatisfied
            }
            bagCapacity={bagCapacity}
            onBagCapacityChange={setBagCapacity}
            bondPostedPesewas={bondPostedPesewas}
            serviceChargePerDrop={serviceChargePerDrop}
            availableCreditPesewas={availablePesewas}
          />

          {runsUnlocked && myRawActiveOrders.length > 0 && (
            <CourierRouteSheetPanel
              activeOrders={myRawActiveOrders}
              vendorAddressById={vendorAddressById}
            />
          )}

          <div className="metric-grid">
            <DashboardMetric
              icon={BellRing}
              label="Available delivery alerts"
              value={`${unclaimedConnectedOrders.length} open`}
              detail={
                isCourierAccount
                  ? `Probation: ${probationCompletedDrops}/${probationLimitDrops} drops · Max ${effectiveMaxActiveRuns} active run(s)`
                  : `${smsAlerts.length} SMS alert(s) dispatched to couriers`
              }
            />
            <DashboardMetric
              icon={ShieldCheck}
              tone="gold"
              label="Security Bond & Credit"
              value={`${money(bondPostedPesewas)} bond`}
              detail={`${bondStatus.replaceAll("_", " ").toUpperCase()} (${money(serviceChargePerDrop)}/drop deducted from bond) · Credit ${money(availablePesewas)}`}
            />
            <DashboardMetric
              icon={Banknote}
              tone="neutral"
              label="Net earnings & tips"
              value={money(
                deliveredGrossEarningsPesewas + (courierData?.courierTipsTotalPesewas ?? 0),
              )}
              detail={`Delivery fees ${money(deliveredGrossEarningsPesewas)} · Tips ${money(courierData?.courierTipsTotalPesewas ?? 0)} · ${cashCapRatio}% COD cap`}
            />
          </div>

          {!runsUnlocked && isCourierAccount && (
            <div className="preview-alert mb-4 border-amber-500/50 bg-amber-50/70" role="alert">
              <strong>
                <Lock size={15} className="inline mr-1.5 text-amber-700" />
                Delivery runs &amp; Blue Gate pickups are locked
              </strong>
              <p>
                {!isCourierVerifiedBadge
                  ? "Admin must confirm your Ghana Card / live identity verification AND approve your courier account before delivery runs unlock."
                  : `Post your refundable ${money(requiredBondPesewas)} Security Bond in Courier Credit & Bond before claiming orders.`}
              </p>
            </div>
          )}

          {runsUnlocked && (courierData?.blueGatePickups?.length ?? 0) > 0 && (
            <section
              className="checkout-section mb-4 space-y-3"
              aria-label="Blue Gate outside pickups"
            >
              <div className="section-heading mb-0">
                <div>
                  <h2>Blue Gate outside pickups</h2>
                  <p>Flat GH¢7.00 fee per pickup from Parliament&apos;s Blue Gate.</p>
                </div>
                <span className="status-pill tabular-nums">
                  {courierData?.blueGatePickups?.filter(
                    (p) => p.status !== "delivered" && p.status !== "cancelled",
                  ).length ?? 0}{" "}
                  active
                </span>
              </div>
              <div className="space-y-2.5">
                {(courierData?.blueGatePickups ?? [])
                  .filter((p) => p.status !== "cancelled")
                  .map((pickup) => {
                    const isMine = pickup.assignedCourierId === account?.id;
                    return (
                      <div
                        key={pickup.id}
                        className="rounded-xl border border-border bg-card p-4 text-sm space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <strong className="tabular-nums">{pickup.bookingNumber}</strong>{" "}
                            <span className="text-xs text-muted-foreground capitalize">
                              · {pickup.status.replace("_", " ")}
                            </span>
                            <p className="mt-1 font-semibold text-foreground">
                              {pickup.itemDescription}
                            </p>
                          </div>
                          <strong className="tabular-nums text-foreground">
                            {money(pickup.deliveryFeePesewas)} fee
                          </strong>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Blue Gate → {pickup.deliveryDestination}
                          {pickup.outsideRiderName ? ` · Rider: ${pickup.outsideRiderName}` : ""}
                          {pickup.outsideRiderPhone ? ` (${pickup.outsideRiderPhone})` : ""}
                          {" · "}
                          <strong className="text-foreground">
                            {pickup.feePaymentStatus === "paid"
                              ? "Fee prepaid online (no cash to collect)"
                              : "Collect GH¢7.00 cash on delivery"}
                          </strong>
                        </p>
                        {pickup.pickupProofPhotoUrl && (
                          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                            <img
                              src={pickup.pickupProofPhotoUrl}
                              alt={`Pickup proof for ${pickup.bookingNumber}`}
                              className="h-10 w-10 rounded object-cover"
                            />
                            <span>Pickup proof photo saved.</span>
                          </div>
                        )}
                        {pickup.status === "open" && !pickup.assignedCourierId && (
                          <button
                            type="button"
                            className="primary-button min-h-[42px]"
                            onClick={async () => {
                              try {
                                await claimBlueGatePickupFn({ data: { pickupId: pickup.id } });
                                await queryClient.invalidateQueries({
                                  queryKey: ["courier-portal-data"],
                                });
                                toast.success(`Claimed Blue Gate pickup ${pickup.bookingNumber}.`);
                              } catch (err) {
                                toast.error(
                                  err instanceof Error
                                    ? err.message
                                    : "Could not claim Blue Gate pickup.",
                                );
                              }
                            }}
                          >
                            <Bike size={15} /> Claim Blue Gate pickup · GH¢7.00
                          </button>
                        )}
                        {isMine && pickup.status === "accepted" && (
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="outline-button min-h-[42px] cursor-pointer text-xs">
                              <Camera size={14} /> Upload pickup photo &amp; mark picked up
                              <input
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="sr-only"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  try {
                                    const prepared = await prepareLowDataWebpUpload(file, {
                                      maxDimension: 900,
                                      quality: 0.72,
                                    });
                                    await updateBlueGatePickupStatusFn({
                                      data: {
                                        pickupId: pickup.id,
                                        status: "picked_up",
                                        pickupProofPhotoUrl: prepared.base64Data,
                                      },
                                    });
                                    await queryClient.invalidateQueries({
                                      queryKey: ["courier-portal-data"],
                                    });
                                    toast.success("Pickup proof uploaded and marked picked up!");
                                  } catch (err) {
                                    toast.error(
                                      err instanceof Error
                                        ? err.message
                                        : "Could not upload pickup photo.",
                                    );
                                  } finally {
                                    e.target.value = "";
                                  }
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              className="primary-button min-h-[42px]"
                              onClick={async () => {
                                try {
                                  await updateBlueGatePickupStatusFn({
                                    data: { pickupId: pickup.id, status: "picked_up" },
                                  });
                                  await queryClient.invalidateQueries({
                                    queryKey: ["courier-portal-data"],
                                  });
                                  toast.success("Marked picked up from Blue Gate.");
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : "Could not update pickup.",
                                  );
                                }
                              }}
                            >
                              <PackageCheck size={15} /> Mark picked up (no photo)
                            </button>
                          </div>
                        )}
                        {isMine && pickup.status === "picked_up" && (
                          <form
                            className="flex flex-wrap items-center gap-2"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const formData = new FormData(e.currentTarget);
                              const code = String(formData.get("handoverCode") ?? "");
                              try {
                                await updateBlueGatePickupStatusFn({
                                  data: {
                                    pickupId: pickup.id,
                                    status: "delivered",
                                    handoverCode: code,
                                  },
                                });
                                await queryClient.invalidateQueries({
                                  queryKey: ["courier-portal-data"],
                                });
                                toast.success(
                                  pickup.feePaymentStatus === "paid"
                                    ? "Blue Gate delivery completed! Fee was prepaid online."
                                    : "Blue Gate delivery completed! Collect GH¢7.00.",
                                );
                              } catch (err) {
                                toast.error(
                                  err instanceof Error ? err.message : "Invalid handover PIN.",
                                );
                              }
                            }}
                          >
                            <input
                              name="handoverCode"
                              maxLength={4}
                              inputMode="numeric"
                              placeholder="4-digit PIN"
                              className="auth-text-input w-32 tabular-nums"
                              required
                            />
                            <button type="submit" className="primary-button min-h-[42px]">
                              <CheckCircle2 size={15} /> Complete delivery
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {isCourierAccount && courierStatus === "active" && bondSatisfied && !online && (
            <div
              className="preview-alert mb-4 flex flex-wrap items-center justify-between gap-3"
              role="status"
            >
              <div>
                <strong>You are Offline — SMS delivery alerts are paused.</strong>
                <p>Tap Go Online to receive instant SMS alerts when kitchens mark orders ready.</p>
              </div>
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={togglingOnline || !canGoOnline}
                onClick={() => void handleToggleOnline()}
              >
                <Bike size={15} />
                {togglingOnline ? "Updating..." : "Go Online"}
              </button>
            </div>
          )}

          {online && offerSeconds > 0 && (
            <div className="run-offer-card">
              <div>
                <span className="eyebrow">
                  NEW RUN OFFER · EXPIRES IN {Math.floor(offerSeconds / 60)}:
                  {String(offerSeconds % 60).padStart(2, "0")}
                </span>
                <h2>Parliament House &amp; Office Drop Batch · 12:30 PM</h2>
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

          <div className="category-chips mb-4">
            {[
              { id: "all" as const, label: `All runs (${runOrders.length})` },
              {
                id: "alerts" as const,
                label: `Available alerts (${unclaimedConnectedOrders.length})`,
              },
              {
                id: "mine" as const,
                label: `Active drops (${runOrders.filter((o) => o.state === "pending").length})`,
              },
              { id: "delivered" as const, label: `Delivered (${deliveredOrders.length})` },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={runFilter === chip.id ? "selected" : ""}
                onClick={() => setRunFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {!profilePhotoUrl && (
            <div className="portal-auth-banner mb-4">
              <div>
                <strong>Upload your courier profile photo</strong>
                <p>
                  Add a clear portrait photo of your face so customers can recognize you before
                  handover.
                </p>
              </div>
              <button
                type="button"
                className="outline-button shrink-0"
                onClick={() => setCourierTab("profile")}
              >
                <Camera size={15} />
                Upload photo
              </button>
            </div>
          )}

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <MapPin size={18} className="inline mr-2 text-primary" />
                Live delivery runs &amp; incoming order alerts
              </h2>
              <span className="status-pill">
                {pendingOrders.length} pending · {money(totalRunDeliveryCashPesewas)} fees
              </span>
            </div>

            {!runsUnlocked && isCourierAccount ? (
              <p className="small muted mt-3">
                Delivery runs are locked until Admin verifies your live identity &amp; Ghana Card,
                activates your account, and your refundable {money(requiredBondPesewas)} Security
                Bond is active.
              </p>
            ) : visibleRunOrders.length === 0 ? (
              <p className="small muted mt-3">
                {isPendingApproval
                  ? "Delivery runs are locked until Admin verifies your physical Ghana Card and live identity check, then approves your registration."
                  : needsBondGate
                    ? `Delivery runs are locked until your refundable ${money(requiredBondPesewas)} Security Bond is posted and confirmed by Admin in Courier Credit & Bond.`
                    : "No active delivery runs yet. Approved bonded couriers receive an SMS alert whenever a vendor marks an order Ready for delivery."}
              </p>
            ) : (
              visibleRunOrders.map((order) => {
                const usedAttempts = attempts[order.id] ?? 0;
                const totalCashAtGate =
                  order.deliveryFeePesewas +
                  (order.paymentMode === "cash" ? order.foodCashPesewas : 0);
                const needsClaim = !order.assignedCourierId;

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
                        {needsClaim
                          ? order.liveStatus === "ready"
                            ? "READY FOR PICKUP · UNCLAIMED"
                            : "NEW ALERT · UNCLAIMED"
                          : `${order.liveStatus.replace("_", " ").toUpperCase()}`}
                      </span>
                    </div>

                    <div className="mt-2 rounded-lg border border-border bg-background p-3 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="muted">
                          <strong>Pickup kitchen:</strong> {order.vendorName} ({order.vendorAddress}
                          )
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-semibold text-foreground">
                        {order.deliveryType === "office" ? (
                          <Building2 size={14} className="text-primary" />
                        ) : (
                          <MapPin size={14} className="text-primary" />
                        )}
                        <span>
                          {order.deliveryType === "office" ? "Office Delivery:" : "Handover Point:"}{" "}
                          {order.dropPoint}
                          {order.deliveryWindow === "outside_break"
                            ? ` · Outside break (${order.requestedDeliveryTime || "Outside 12–1 PM"})`
                            : ""}
                        </span>
                      </div>
                      {order.customerPhone && (
                        <div className="flex items-center gap-1.5 muted">
                          <Phone size={13} />
                          <span>
                            Customer contact:{" "}
                            <a
                              href={`tel:${order.customerPhone}`}
                              className="underline font-medium"
                            >
                              {order.customerPhone}
                            </a>
                          </span>
                        </div>
                      )}
                      {order.assignedCourierName && (
                        <div className="muted">Assigned courier: {order.assignedCourierName}</div>
                      )}
                    </div>

                    <p className="small mt-2">
                      Collect at drop: <strong>{money(totalCashAtGate)} cash</strong> (
                      {money(order.deliveryFeePesewas)}{" "}
                      {order.deliveryWindow === "outside_break"
                        ? "outside-break delivery fee"
                        : "delivery fee"}
                      {order.paymentMode === "cash"
                        ? ` + ${money(order.foodCashPesewas)} vendor food cash`
                        : order.paymentProvider === "korapay"
                          ? " · food paid via Moolre"
                          : " · food paid via MoMo"}
                      )
                    </p>

                    {needsClaim ? (
                      <div className="ops-actions mt-3">
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => handleClaimRun(order)}
                        >
                          <BellRing size={15} />
                          Accept &amp; claim delivery run
                        </button>
                      </div>
                    ) : (
                      order.state === "pending" && (
                        <div className="space-y-3 mt-3">
                          {order.liveStatus !== "picked_up" && order.liveStatus !== "at_gate" ? (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                                  <KeyRound size={14} className="text-primary" />
                                  Kitchen Pickup PIN:{" "}
                                  <strong className="cg-mono-num text-sm tracking-widest">
                                    {deriveKitchenPickupPin(order.orderNumber)}
                                  </strong>
                                </span>
                                <a
                                  href={buildGoogleMapsNavUrl(
                                    order.vendorAddress || order.vendorName,
                                    order.vendorLat,
                                    order.vendorLng,
                                  )}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="outline-button min-h-[34px] px-2.5 text-xs whitespace-nowrap"
                                >
                                  <MapPin size={13} />
                                  Navigate to kitchen
                                </a>
                              </div>
                              <SlideToConfirmControl
                                label="Slide to confirm package picked up →"
                                busyLabel="Marking picked up..."
                                disabled={busyOrderId === order.id}
                                onConfirm={() => handleStageTransition(order, "picked_up")}
                              />
                              <p className="small muted">
                                Confirm the 4-digit Kitchen Pickup PIN with {order.vendorName}, then
                                slide above once the bag is secured.
                              </p>
                            </>
                          ) : (
                            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-3">
                              {order.liveStatus === "at_gate" && (
                                <CourierGateArrivalTimer
                                  orderNumber={order.orderNumber}
                                  customerPhone={order.customerPhone}
                                  onMarkNoShow={() => handleNoShow(order)}
                                />
                              )}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                                  <ShieldCheck size={14} className="text-primary" />
                                  Proof of delivery required
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <a
                                    href={buildGoogleMapsNavUrl(order.dropPoint)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="outline-button text-xs py-1 px-2.5 whitespace-nowrap"
                                  >
                                    <MapPin size={13} />
                                    Maps
                                  </a>
                                  {order.liveStatus !== "at_gate" && (
                                    <button
                                      type="button"
                                      className="outline-button text-xs py-1 px-2.5"
                                      disabled={busyOrderId === order.id}
                                      onClick={() => handleStageTransition(order, "at_gate")}
                                    >
                                      <BellRing size={14} />
                                      Arrived at drop (SMS customer)
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div
                                className="cg-proof-toggle"
                                role="tablist"
                                aria-label="Choose proof of delivery method"
                              >
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={(proofModeByOrder[order.id] ?? "pin") === "pin"}
                                  className={
                                    (proofModeByOrder[order.id] ?? "pin") === "pin"
                                      ? "selected"
                                      : ""
                                  }
                                  onClick={() =>
                                    setProofModeByOrder((prev) => ({ ...prev, [order.id]: "pin" }))
                                  }
                                >
                                  <KeyRound size={14} />
                                  4-digit PIN
                                </button>
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={proofModeByOrder[order.id] === "photo"}
                                  className={
                                    proofModeByOrder[order.id] === "photo" ? "selected" : ""
                                  }
                                  onClick={() =>
                                    setProofModeByOrder((prev) => ({
                                      ...prev,
                                      [order.id]: "photo",
                                    }))
                                  }
                                >
                                  <Camera size={14} />
                                  Delivery photo fallback
                                </button>
                              </div>

                              {(proofModeByOrder[order.id] ?? "pin") === "pin" ? (
                                <div className="ops-form">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={4}
                                    aria-label={`4-digit handover code for ${order.orderNumber}`}
                                    placeholder="Enter customer's 4-digit PIN"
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
                                    disabled={
                                      busyOrderId === order.id ||
                                      (codeInputs[order.id] ?? "").length !== 4
                                    }
                                    onClick={() => void handleVerifyCode(order)}
                                  >
                                    <KeyRound size={15} />
                                    Verify PIN &amp; deliver
                                  </button>
                                </div>
                              ) : (
                                <div className="space-y-2.5">
                                  <p className="small muted">
                                    Use only if the customer is away or cannot read their PIN.
                                    Capture a clear photo of the handover or drop-off desk.
                                  </p>
                                  <div className="flex flex-wrap items-center gap-3">
                                    <label className="outline-button cursor-pointer text-xs">
                                      <Camera size={14} />
                                      {uploadingProofOrderId === order.id
                                        ? "Compressing & uploading…"
                                        : proofPhotoByOrder[order.id]
                                          ? "Retake / replace photo"
                                          : "Take or choose photo"}
                                      <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        capture="environment"
                                        className="sr-only"
                                        disabled={uploadingProofOrderId === order.id}
                                        onChange={(e) => {
                                          const picked = e.target.files?.[0] ?? null;
                                          e.target.value = "";
                                          void handleUploadDeliveryProofPhoto(order, picked);
                                        }}
                                      />
                                    </label>
                                    {proofPhotoByOrder[order.id] && (
                                      <img
                                        src={proofPhotoByOrder[order.id]}
                                        alt={`Uploaded proof preview for ${order.orderNumber}`}
                                        className="h-14 w-14 rounded-lg border border-border object-cover"
                                      />
                                    )}
                                  </div>
                                  <div className="ops-form">
                                    <input
                                      type="text"
                                      maxLength={180}
                                      aria-label={`Optional delivery proof note for ${order.orderNumber}`}
                                      placeholder="e.g. Left with receptionist at 4th floor"
                                      value={proofNoteByOrder[order.id] ?? ""}
                                      onChange={(e) =>
                                        setProofNoteByOrder((prev) => ({
                                          ...prev,
                                          [order.id]: e.target.value,
                                        }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="primary-button shrink-0"
                                      disabled={
                                        busyOrderId === order.id ||
                                        uploadingProofOrderId === order.id ||
                                        !proofPhotoByOrder[order.id]
                                      }
                                      onClick={() => void handleSubmitPhotoProofDelivery(order)}
                                    >
                                      <CheckCircle2 size={15} />
                                      {busyOrderId === order.id
                                        ? "Completing..."
                                        : "Submit photo & deliver"}
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/70">
                                <span className="text-[11px] text-muted-foreground">
                                  3 wrong PIN attempts lock handover for coordinator review.
                                </span>
                                <button
                                  type="button"
                                  className="outline-button text-xs py-1 px-2.5 shrink-0"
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
                            </div>
                          )}
                        </div>
                      )
                    )}

                    {order.state === "delivered" && order.deliveryProofMethod && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <ProofOfDeliveryBadge
                          method={order.deliveryProofMethod}
                          photoUrl={order.deliveryProofPhotoUrl}
                          note={order.deliveryProofNote}
                          orderNumber={order.orderNumber}
                        />
                      </div>
                    )}

                    {usedAttempts > 0 && order.state === "pending" && (
                      <p className="small text-destructive mt-2">
                        Warning: {usedAttempts}/3 failed code attempts. 3 wrong attempts lock
                        handover and notify the coordinator.
                      </p>
                    )}

                    {order.state === "locked" && (
                      <div className="preview-alert mt-3">
                        <strong>
                          <ShieldAlert size={15} className="inline mr-1" />
                          Handover locked after 3 wrong code attempts.
                        </strong>
                        <p>
                          The coordinator has been notified. Do not release the meal until the
                          coordinator verifies the customer.
                        </p>
                      </div>
                    )}
                  </article>
                );
              })
            )}

            {vendorFoodCashCollected > 0 && (
              <div className="ops-actions mt-4">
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
        </div>
      )}

      <CourierBondReceiptModal
        receipt={activeBondReceipt}
        onClose={() => setActiveBondReceipt(null)}
      />
    </div>
  );
}
