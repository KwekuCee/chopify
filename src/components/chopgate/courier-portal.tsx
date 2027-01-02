import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Bike,
  Wallet,
  KeyRound,
  ShieldAlert,
  CheckCircle2,
  MapPin,
  Headphones,
  UserCheck,
  BellRing,
  Smartphone,
  PackageCheck,
  ShieldCheck,
  Award,
  Camera,
  Star,
  Volume2,
  VolumeX,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { catalogOptions, SLOT_HANDOVER_LABEL } from "@/lib/catalog";
import {
  COURIER_PROBATION_COD_CAP_PESEWAS,
  COURIER_PROBATION_DROPS_LIMIT,
  COURIER_PROBATION_MAX_ORDERS_PER_RUN,
  COURIER_REQUIRED_BOND_PESEWAS,
  canAcceptRun,
  computeRiderLedgerBalance,
  customerFoodPayablePesewas,
  DELIVERY_FEE_PESEWAS,
  grossCourierDeliveryEarnings,
  isCourierBondEligible,
  isCourierFullyVerified,
  money,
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
import { DataLoadGate, PageFieldsBlurPlaceholder } from "@/components/chopgate/loading-veil";
import { useCourierLiveAlert } from "@/components/chopgate/courier-live-alert-monitor";
import { CourierOnboardingWizard } from "@/components/chopgate/courier-onboarding-wizard";
import {
  InstitutionalGateHandoffFeed,
  OutsideRiderGateAndGpsControls,
} from "@/components/chopgate/courier-two-tier-panels";
import {
  DEFAULT_COURIER_COMMISSION_BPS,
  DEFAULT_EOD_UNLOCK_HOUR_GHANA,
  SUPPORTED_INSTITUTIONS,
  getInstitutionById,
  resolveCourierTier,
  type CourierTier,
} from "@/lib/two-tier-dispatch";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import {
  advanceCourierOrderStatusFn,
  beginCourierCreditTopupFn,
  claimBlueGatePickupFn,
  claimCourierOrderFn,
  getCourierPortalDataFn,
  markCourierOrderDeliveredFn,
  releaseBlueGatePickupFn,
  releaseCourierOrderFn,
  setCourierOnSiteCheckInFn,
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
import { DashboardHero } from "@/components/chopgate/dashboard";
import {
  CourierProfileHub,
  type CourierAuditTab,
  type CourierProfileSection,
} from "@/components/chopgate/courier-profile-hub";
import { ProofOfDeliveryBadge } from "@/components/chopgate/delivery-tracker";
import { LiveDeliveryMap } from "@/components/chopgate/live-delivery-map";
import { OrderPrepCountdownStrip } from "@/components/chopgate/prep-countdown-strip";
import type { LatLngLiteral } from "@/lib/live-tracking";
import {
  CourierGateArrivalTimer,
  CourierRouteSheetPanel,
  CourierShiftCockpitBar,
  SlideToConfirmControl,
  type CourierShiftMode,
} from "@/components/chopgate/courier-modern-panels";
import { buildGoogleMapsNavUrl, deriveKitchenPickupPin } from "@/lib/portal-modernization";
import { CourierBondReceiptModal } from "@/components/chopgate/courier-bond-receipt-modal";
import type { CourierBondReceiptData } from "@/lib/bond-receipt";
import {
  CourierCashSettlementLog,
  CourierEarningsBreakdownCard,
  CourierMoolreWithdrawalCard,
  CourierRunOpsTools,
} from "@/components/chopgate/courier-earnings-and-ops-panels";
import { recordCourierCashSettlementFn } from "@/lib/ops.functions";
import { createClientIdempotencyKey, useActionLock } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";
import { withAvatarCacheKey } from "@/lib/account-sync";
import { filterCourierRuns } from "@/lib/courier-dashboard-ui";
import {
  CourierCurvedHeader,
  CourierMiniRouteMap,
  CourierRunRouteTrack,
  CourierVerificationStepper,
} from "@/components/chopgate/courier-delivery-visuals";
import {
  CourierMoolreCheckoutDialog,
  type CourierMoolreCheckoutSession,
} from "@/components/chopgate/courier-moolre-checkout-dialog";

import { lazyWithRetry } from "@/lib/lazy-with-retry";

const CourierWalletPanel = lazyWithRetry(() =>
  import("@/components/chopgate/courier-wallet-panel").then((m) => ({
    default: m.CourierWalletPanel,
  })),
);

type CourierOrderState = "pending" | "delivered" | "locked" | "noshow";

type CourierDropOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  vendorName: string;
  vendorAddress: string;
  vendorLandmarkNote?: string | undefined;
  vendorHandoverInstructions?: string | undefined;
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
  deliveryFeePrepaid?: boolean | undefined;
  deliveryWindow: "break" | "outside_break";
  requestedDeliveryTime: string;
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
  const actionLock = useActionLock();
  const [ledger] = useState<RiderLedgerEntry[]>([]);
  const [online, setOnline] = useState(false);
  const [shiftMode, setShiftMode] = useState<CourierShiftMode>("offline");
  const [bagCapacity, setBagCapacity] = useState<number>(6);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [togglingOnSite, setTogglingOnSite] = useState(false);
  const [runFilter, setRunFilter] = useState<"all" | "alerts" | "mine" | "delivered">("all");
  const [runSearch, setRunSearch] = useState("");
  const [walletSubTab, setWalletSubTab] = useState<"bond" | "withdraw" | "cash">("bond");
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});
  const [profileNavRequest, setProfileNavRequest] = useState<{
    section: CourierProfileSection;
    auditTab?: CourierAuditTab;
    signal: number;
  }>({ section: "hub", signal: 0 });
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
  const [courierTier, setCourierTier] = useState<CourierTier>(() =>
    resolveCourierTier(account?.courierProfile),
  );
  const [assignedInstitutionId, setAssignedInstitutionId] = useState<string>(
    account?.courierProfile?.assignedInstitutionId || SUPPORTED_INSTITUTIONS[0]!.id,
  );
  const [assignedGateIds, setAssignedGateIds] = useState<string[]>(
    account?.courierProfile?.assignedGateIds?.length
      ? account.courierProfile.assignedGateIds
      : SUPPORTED_INSTITUTIONS[0]!.gates.map((g) => g.id),
  );
  const [institutionAccessNote, setInstitutionAccessNote] = useState<string>(
    account?.courierProfile?.institutionAccessNote ?? "",
  );
  const [operatingZones, setOperatingZones] = useState<string[]>(
    account?.courierProfile?.operatingZones?.length
      ? account.courierProfile.operatingZones
      : ["Osu / Labone", "Ridge / Ministries"],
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
  const [activeMoolreCheckout, setActiveMoolreCheckout] =
    useState<CourierMoolreCheckoutSession | null>(null);
  const [verifyingMoolreCheckout, setVerifyingMoolreCheckout] = useState(false);
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const verifiedBondRef = useRef<string | null>(null);

  useQuery(catalogOptions);

  const { data: courierData, isPending: courierDataPending } = useQuery({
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
    async (reference: string): Promise<boolean> => {
      const cleanRef = reference.trim();
      if (!cleanRef) return false;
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
              paymentProvider: "Verified Payment",
            });
          }
          return true;
        } else if (res.status === "failed") {
          try {
            window.sessionStorage.removeItem("chopify_pending_moolre_bond_ref");
          } catch {
            // ignore storage errors
          }
          setPendingBondRef(null);
          toast.error(res.message || "Could not confirm this security bond deposit.");
          return false;
        } else {
          setPendingBondRef(cleanRef);
          toast.info(res.message || "Your bond deposit is still confirming…");
          return false;
        }
      } catch (err) {
        setPendingBondRef(cleanRef);
        toast.error(err instanceof Error ? err.message : "Could not verify your bond deposit yet.");
        return false;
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
      setCourierTier(resolveCourierTier(account.courierProfile));
      if (account.courierProfile.assignedInstitutionId) {
        setAssignedInstitutionId(account.courierProfile.assignedInstitutionId);
      }
      if (account.courierProfile.assignedGateIds?.length) {
        setAssignedGateIds(account.courierProfile.assignedGateIds);
      }
      setInstitutionAccessNote(account.courierProfile.institutionAccessNote ?? "");
      if (account.courierProfile.operatingZones?.length) {
        setOperatingZones(account.courierProfile.operatingZones);
      }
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

  const [courierViewerCoords, setCourierViewerCoords] = useState<LatLngLiteral | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    let watchId: number | null = null;
    const startWatch = () => {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          setCourierViewerCoords({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
        },
        () => {
          // Non-fatal if permission not yet granted
        },
        { enableHighAccuracy: true, maximumAge: 2_000, timeout: 10_000 },
      );
    };
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "geolocation" as PermissionName })
        .then((res) => {
          if (res.state === "granted") startWatch();
        })
        .catch(() => {
          // Fallback silently
        });
    }
    return () => {
      if (watchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, []);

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
        vendorLandmarkNote: vMeta?.landmarkNote,
        vendorHandoverInstructions: vMeta?.handoverInstructions,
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
        deliveryFeePrepaid: o.deliveryFeePrepaid,
        deliveryWindow: o.deliveryWindow ?? "break",
        requestedDeliveryTime: o.requestedDeliveryTime ?? "",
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
  const isCourierApproved = courierStatus === "active" || isCourierVerifiedBadge;
  const needsBondGate = isCourierAccount && courierStatus === "active" && !bondSatisfied;
  const runsUnlocked = !isCourierAccount || (isCourierApproved && bondSatisfied);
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
      !o.assignedCourierId &&
      o.state === "pending" &&
      (o.liveStatus === "placed" ||
        o.liveStatus === "accepted" ||
        o.liveStatus === "preparing" ||
        o.liveStatus === "ready"),
  );
  const pendingOrders = runOrders.filter((o) => o.state === "pending");
  const activeClaimedOrders = pendingOrders.filter(
    (order) => order.assignedCourierId === account?.id,
  );
  const deliveredOrders = runOrders.filter((o) => o.state === "delivered");
  const totalRunDeliveryCashPesewas = runOrders.reduce((s, o) => s + o.deliveryFeePesewas, 0);
  const deliveredGrossEarningsPesewas = grossCourierDeliveryEarnings(deliveredOrders);
  const visibleRunOrders = filterCourierRuns(runOrders, {
    filter: runFilter,
    query: runSearch,
    accountId: account?.id,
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

  const isOnSiteToday = Boolean(courierData?.isOnSiteToday);
  const onSiteExpiresAt = courierData?.onSiteExpiresAt ?? "";

  const handleToggleOnSite = async (next: boolean) => {
    setTogglingOnSite(true);
    try {
      const res = await setCourierOnSiteCheckInFn({ data: { onSite: next } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
      ]);
      toast.success(
        res.isOnSiteToday ? "Checked in on site until 23:59 GMT." : "On-site check-in cleared.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update on-site check-in.");
    } finally {
      setTogglingOnSite(false);
    }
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
    if (!account.passwordSet && !account.socialLoginEnabled && password.length < 8) {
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
          ...(fullName.trim() ? { fullName: fullName.trim() } : {}),
          phone,
          email: email.trim(),
          ...(password ? { newPassword: password } : {}),
          courierProfile: {
            vehicleType: courierTier === "institutional_foot" ? "foot" : vehicleType,
            courierTier,
            plateNumber:
              courierTier === "institutional_foot" ? "On-Foot Campus Courier" : plateNumber.trim(),
            ghanaCardId: cleanedCard,
            momoNumber: momoNumber.trim(),
            guarantorName: guarantorName.trim(),
            guarantorPhone: guarantorPhone.trim(),
            preferredZone: preferredZone.trim(),
            ...(courierTier === "institutional_foot"
              ? {
                  assignedInstitutionId,
                  assignedInstitutionName:
                    getInstitutionById(assignedInstitutionId)?.name ?? "Parliament House",
                  assignedGateIds,
                  institutionAccessNote: institutionAccessNote.trim(),
                }
              : {
                  operatingZones,
                }),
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
      const alreadyCompleted = Boolean(
        account.profileCompleted || isCourierVerifiedBadge || courierStatus === "active",
      );
      await queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
      if (alreadyCompleted) {
        toast.success("Profile details updated.");
      } else {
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
      }
    } catch (error) {
      toast.error(
        reportAndFormatError(
          "courier.save-profile",
          error,
          "We couldn't save your courier profile right now. Please try again.",
          "profile",
        ),
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleTopUp = async (amountPesewas: number) => {
    if (submittingTopup) return;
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
      const checkout = await beginCourierCreditTopupFn({
        data: {
          amountPesewas,
          idempotencyKey: createClientIdempotencyKey("courier_topup"),
        },
      });
      setActiveMoolreCheckout({
        kind: "credit",
        amountPesewas,
        reference: checkout.reference,
        checkoutUrl: checkout.checkoutUrl,
      });
    } catch (error) {
      toast.error(
        reportAndFormatError(
          "courier.credit-topup",
          error,
          "We couldn't start your Courier Credit top-up right now. Please try again.",
          "payment",
        ),
      );
    } finally {
      setSubmittingTopup(false);
    }
  };

  const handleVerifyMoolreCheckout = async (session: CourierMoolreCheckoutSession) => {
    if (verifyingMoolreCheckout) return;
    setVerifyingMoolreCheckout(true);
    try {
      if (session.kind === "bond") {
        const verified = await verifyMoolreBondRef(session.reference);
        if (verified) {
          setActiveMoolreCheckout(null);
        }
      } else {
        await queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
        await queryClient.refetchQueries({ queryKey: ["courier-portal-data"] });
        toast.success(
          "Wallet refreshed. Once your MoMo prompt is confirmed, your credit updates automatically.",
        );
        setActiveMoolreCheckout(null);
      }
    } finally {
      setVerifyingMoolreCheckout(false);
    }
  };

  const handleClaimRun = async (order: CourierDropOrder) => {
    await actionLock.runLocked(`claim-run:${order.id}`, async () => {
      try {
        await claimCourierOrderFn({ data: { orderId: order.id } });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
        ]);
        toast.success(`Accepted ${order.orderNumber}! Head to ${order.vendorName} for pickup.`);
      } catch (err) {
        toast.error(
          reportAndFormatError(
            "courier.claim-run",
            err,
            "We couldn't claim this delivery run right now. Refresh and try again.",
            "order",
          ),
        );
      }
    });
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
            ? `${order.orderNumber} marked At Drop. Arrival alert sent to customer.`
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
        <DataLoadGate loading={true} label="Opening courier workspace…">
          <PageFieldsBlurPlaceholder rows={4} />
        </DataLoadGate>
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
        />

        <section className="checkout-section mt-6">
          <div className="section-heading">
            <h2>
              <Bike size={18} className="inline mr-2 text-primary" />
              {account ? `Signed in as ${account.role}` : "Sign in to access courier dispatch"}
            </h2>
            <span className="subtle-tag">PRIVATE COURIER WORKSPACE</span>
          </div>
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
    <DataLoadGate
      loading={courierDataPending && !courierData}
      label="Loading live courier runs & wallet…"
    >
      <div className="simple-page dashboard-page dashboard-courier cg-courier-shell">
        {(courierTab === "runs" || courierTab === "profile") && (
          <CourierCurvedHeader
            fullName={account?.fullName || fullName || "Courier"}
            headingMode={courierTab === "profile" ? "full_name" : "greeting"}
            avatarUrl={
              withAvatarCacheKey(
                profilePhotoUrl || account?.courierProfile?.profilePhotoUrl || "",
                account?.updatedAt,
              ) || null
            }
            verified={isCourierApproved}
            zoneLabel={preferredZone || "Parliament House"}
            vehicleLabel={[
              account?.courierProfile?.vehicleType || vehicleType,
              account?.courierProfile?.plateNumber || plateNumber,
            ]
              .filter(Boolean)
              .join(" · ")}
            online={online}
            togglingOnline={togglingOnline}
            canToggleOnline={
              canGoOnline &&
              runsUnlocked &&
              !isPendingApproval &&
              !isSuspendedCourier &&
              bondSatisfied
            }
            runsUnlocked={runsUnlocked}
            isSuspended={isSuspendedCourier}
            bondPostedPesewas={bondPostedPesewas}
            unreadAlertCount={unclaimedConnectedOrders.length + smsAlerts.length}
            searchQuery={runSearch}
            onSearchChange={setRunSearch}
            showSearch={courierTab === "runs"}
            onToggleOnline={() => void handleToggleOnline()}
            onOpenWallet={() => setCourierTab("wallet")}
            onOpenAlerts={() => setCourierTab("alerts")}
            onOpenSupport={() => openSupportModal("courier")}
            onOpenProfile={() => setCourierTab("profile")}
            activeTabLabel={courierTab === "runs" ? "Active Delivery" : "Courier Profile"}
          />
        )}

        <div
          className={`cg-courier-body ${
            courierTab === "alerts" || courierTab === "wallet" ? "is-top-flush" : ""
          }`}
        >
          {isSuspendedCourier && (
            <div
              className="cg-courier-alert-banner is-danger mb-4 flex-col items-start gap-1"
              role="alert"
            >
              <div className="flex items-center gap-2">
                <ShieldAlert size={16} className="shrink-0" />
                <strong>
                  {courierData?.rejectionReason
                    ? "Registration rejected / account suspended"
                    : "Courier account suspended — contact support to resolve."}
                </strong>
              </div>
              {courierData?.rejectionReason && (
                <p className="text-xs font-medium opacity-95 pl-6">
                  Reason from Admin: {courierData.rejectionReason}
                </p>
              )}
            </div>
          )}

          {!isSuspendedCourier && courierTab === "runs" && (
            <CourierVerificationStepper
              profileCompleted={Boolean(account?.profileCompleted)}
              livenessStatus={sec?.livenessStatus}
              courierStatus={courierStatus ?? "pending"}
              bondSatisfied={bondSatisfied}
              requiredBondPesewas={requiredBondPesewas}
              onOpenProfile={() => setCourierTab("profile")}
              onOpenWallet={() => setCourierTab("wallet")}
            />
          )}

          {courierTab !== "profile" &&
            isCourierAccount &&
            courierStatus === "active" &&
            bondSatisfied &&
            !probationGraduated && (
              <div className="cg-courier-probation-strip mb-4" role="status">
                <Award size={15} className="text-primary shrink-0" />
                <span className="truncate">
                  <strong>
                    Probation {probationCompletedDrops}/{probationLimitDrops} drops
                  </strong>{" "}
                  · Max {effectiveMaxActiveRuns} run · {money(effectiveCodCapPesewas)} COD cap
                </span>
              </div>
            )}

          {courierTab === "profile" &&
            account &&
            (account.profileCompleted || isCourierVerifiedBadge || courierStatus === "active" ? (
              <CourierProfileHub
                account={account}
                sec={sec}
                courierStatus={courierStatus ?? "pending"}
                isCourierVerifiedBadge={isCourierVerifiedBadge}
                ratingAverage={courierData?.ratingAverage ?? null}
                ratingCount={courierData?.ratingCount ?? 0}
                probationGraduated={probationGraduated}
                probationCompletedDrops={probationCompletedDrops}
                probationLimitDrops={probationLimitDrops}
                requiredBondPesewas={requiredBondPesewas}
                serviceChargePerDrop={serviceChargePerDrop}
                balancePesewas={balancePesewas}
                walletLedger={walletLedger}
                runOrders={runOrders}
                onOpenBondReceipt={setActiveBondReceipt}
                fullName={fullName}
                setFullName={setFullName}
                phone={phone}
                setPhone={setPhone}
                email={email}
                setEmail={setEmail}
                password={password}
                setPassword={setPassword}
                confirmPassword={confirmPassword}
                setConfirmPassword={setConfirmPassword}
                vehicleType={vehicleType}
                setVehicleType={setVehicleType}
                courierTier={courierTier}
                setCourierTier={setCourierTier}
                assignedInstitutionId={assignedInstitutionId}
                setAssignedInstitutionId={setAssignedInstitutionId}
                assignedGateIds={assignedGateIds}
                setAssignedGateIds={setAssignedGateIds}
                institutionAccessNote={institutionAccessNote}
                setInstitutionAccessNote={setInstitutionAccessNote}
                operatingZones={operatingZones}
                setOperatingZones={setOperatingZones}
                plateNumber={plateNumber}
                setPlateNumber={setPlateNumber}
                ghanaCardId={ghanaCardId}
                setGhanaCardId={setGhanaCardId}
                momoNumber={momoNumber}
                setMomoNumber={setMomoNumber}
                guarantorName={guarantorName}
                setGuarantorName={setGuarantorName}
                guarantorPhone={guarantorPhone}
                setGuarantorPhone={setGuarantorPhone}
                preferredZone={preferredZone}
                setPreferredZone={setPreferredZone}
                profilePhotoUrl={withAvatarCacheKey(
                  profilePhotoUrl || account?.courierProfile?.profilePhotoUrl || "",
                  account?.updatedAt,
                )}
                uploadingPhoto={uploadingPhoto}
                onUploadPhoto={(file) => {
                  void handleUploadProfilePhoto(file);
                }}
                livenessStatus={sec?.livenessStatus ?? "not_submitted"}
                onLivenessSubmitted={() => {
                  void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
                }}
                savingProfile={savingProfile}
                onSave={handleSaveCourierProfile}
                onOpenAlertsTab={() => setCourierTab("alerts")}
                onOpenSupport={() => openSupportModal("courier")}
                onSignOut={async () => {
                  await signOutSession();
                  toast.success("You're signed out.");
                }}
                initialSection={profileNavRequest.section}
                {...(profileNavRequest.auditTab ? { initialAuditTab: profileNavRequest.auditTab } : {})}
                navigationSignal={profileNavRequest.signal}
              />
            ) : (
              <section className="checkout-section space-y-4">
                <div className="section-heading">
                  <h2>
                    <UserCheck size={16} className="inline mr-1.5 text-primary" />
                    Courier onboarding &amp; vehicle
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
                            : "SETUP REQUIRED"}
                    </span>
                  </div>
                </div>
                <CourierOnboardingWizard
                  account={account}
                  fullName={fullName}
                  setFullName={setFullName}
                  phone={phone}
                  setPhone={setPhone}
                  email={email}
                  setEmail={setEmail}
                  password={password}
                  setPassword={setPassword}
                  confirmPassword={confirmPassword}
                  setConfirmPassword={setConfirmPassword}
                  vehicleType={vehicleType}
                  setVehicleType={setVehicleType}
                  courierTier={courierTier}
                  setCourierTier={setCourierTier}
                  assignedInstitutionId={assignedInstitutionId}
                  setAssignedInstitutionId={setAssignedInstitutionId}
                  assignedGateIds={assignedGateIds}
                  setAssignedGateIds={setAssignedGateIds}
                  institutionAccessNote={institutionAccessNote}
                  setInstitutionAccessNote={setInstitutionAccessNote}
                  operatingZones={operatingZones}
                  setOperatingZones={setOperatingZones}
                  plateNumber={plateNumber}
                  setPlateNumber={setPlateNumber}
                  ghanaCardId={ghanaCardId}
                  setGhanaCardId={setGhanaCardId}
                  momoNumber={momoNumber}
                  setMomoNumber={setMomoNumber}
                  guarantorName={guarantorName}
                  setGuarantorName={setGuarantorName}
                  guarantorPhone={guarantorPhone}
                  setGuarantorPhone={setGuarantorPhone}
                  preferredZone={preferredZone}
                  setPreferredZone={setPreferredZone}
                  orientationAccepted={orientationAccepted}
                  setOrientationAccepted={setOrientationAccepted}
                  profilePhotoUrl={withAvatarCacheKey(
                    profilePhotoUrl || account?.courierProfile?.profilePhotoUrl || "",
                    account?.updatedAt,
                  )}
                  uploadingPhoto={uploadingPhoto}
                  onUploadPhoto={(file) => {
                    void handleUploadProfilePhoto(file);
                  }}
                  livenessStatus={sec?.livenessStatus ?? "not_submitted"}
                  onLivenessSubmitted={() => {
                    void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
                  }}
                  isCourierVerifiedBadge={isCourierVerifiedBadge}
                  savingProfile={savingProfile}
                  onSave={handleSaveCourierProfile}
                />
              </section>
            ))}

          {courierTab === "alerts" && (
            <div className="space-y-4">
              <section className="cg-courier-crimson-card" aria-label="Dispatch alerts status">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                      Live Dispatch Feed
                    </span>
                    <h2 className="mt-0.5 text-lg font-extrabold text-white">
                      {online ? "Listening for ready runs" : "Alerts paused (Offline)"}
                    </h2>
                  </div>
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white tabular-nums">
                    {smsAlerts.length} alert{smsAlerts.length === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                    <span className="block text-[10px] font-semibold text-white/70">SMS Line</span>
                    <strong className="mt-0.5 block truncate text-xs font-bold text-white tabular-nums">
                      {account?.phone || phone || "Not set"}
                    </strong>
                  </div>
                  <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                    <span className="block text-[10px] font-semibold text-white/70">Zone</span>
                    <strong className="mt-0.5 block truncate text-xs font-bold text-white">
                      {preferredZone || "Parliament"}
                    </strong>
                  </div>
                  <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                    <span className="block text-[10px] font-semibold text-white/70">Channel</span>
                    <strong className="mt-0.5 block truncate text-xs font-bold text-[var(--dashboard-gold)]">
                      SMS + Push
                    </strong>
                  </div>
                </div>

                {isCourierAccount && courierStatus === "active" && bondSatisfied && !online && (
                  <button
                    type="button"
                    className="cg-courier-gold-btn mt-3.5 w-full"
                    disabled={togglingOnline || !canGoOnline}
                    onClick={() => void handleToggleOnline()}
                  >
                    <Bike size={16} />
                    {togglingOnline ? "Updating..." : "Go Online to Receive Alerts"}
                  </button>
                )}
              </section>

              {courierAlert.eligible && (
                <section className="cg-courier-card space-y-2.5" aria-label="Alert sound controls">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-foreground">Ringtone &amp; standby</h3>
                    <span className="text-[11px] font-semibold text-primary">
                      {courierAlert.standbyActive ? "Standby active" : "Instant ping"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void courierAlert.toggleSound()}
                      className={`cg-courier-toggle-tile ${
                        courierAlert.soundEnabled ? "is-on" : ""
                      }`}
                    >
                      {courierAlert.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
                      <span>{courierAlert.soundEnabled ? "Loud Alarm ON" : "Alarm Muted"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void courierAlert.testChime()}
                      className="cg-courier-toggle-tile"
                    >
                      <BellRing size={17} />
                      <span>Test Ringtone</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void courierAlert.toggleStandbyNotification()}
                      className={`cg-courier-toggle-tile ${
                        courierAlert.standbyEnabled ? "is-on" : ""
                      }`}
                    >
                      <Smartphone size={17} />
                      <span>{courierAlert.standbyEnabled ? "Standby ON" : "Standby OFF"}</span>
                    </button>
                    {courierAlert.wakeLockSupported && (
                      <button
                        type="button"
                        onClick={() => courierAlert.toggleKeepAwake()}
                        className={`cg-courier-toggle-tile ${courierAlert.keepAwake ? "is-on" : ""}`}
                      >
                        <ShieldCheck size={17} />
                        <span>
                          {courierAlert.keepAwake
                            ? courierAlert.wakeLockActive
                              ? "Screen Awake"
                              : "Awake Ready"
                            : "Allow Sleep"}
                        </span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              <section className="space-y-2.5" aria-label="Incoming dispatch alerts">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-sm font-bold text-foreground">Recent dispatches</h3>
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                    {smsAlerts.length} total
                  </span>
                </div>

                {smsAlerts.length === 0 ? (
                  <div className="cg-courier-card text-center py-8 space-y-2">
                    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary">
                      <BellRing size={22} />
                    </span>
                    <p className="text-sm font-bold text-foreground">No alerts yet</p>
                    <p className="mx-auto max-w-xs text-xs text-muted-foreground">
                      Stay Online with your Security Bond funded to get instant ready-for-pickup
                      alerts here and via SMS.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {smsAlerts.map((alert) => (
                      <article className="cg-courier-card space-y-3" key={alert.id}>
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-secondary text-primary">
                              <BellRing size={18} />
                            </span>
                            <div className="min-w-0">
                              <h4 className="truncate text-sm font-bold text-foreground">
                                {alert.title}
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                {alert.channel === "notify" ? "Live SMS" : "Dispatch Queue"} ·{" "}
                                {alert.recipientCount} rider{alert.recipientCount === 1 ? "" : "s"}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] font-bold text-muted-foreground tabular-nums">
                            {(() => {
                              const d = alert.createdAt ? new Date(alert.createdAt) : null;
                              return d && !Number.isNaN(d.getTime())
                                ? d.toLocaleTimeString("en-GB", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    timeZone: "UTC",
                                  })
                                : "Just now";
                            })()}
                          </span>
                        </div>

                        <p className="rounded-xl bg-muted/65 px-3 py-2.5 text-xs font-medium leading-relaxed text-foreground">
                          {alert.message}
                        </p>

                        <button
                          type="button"
                          className="primary-button w-full min-h-[44px]"
                          onClick={() => setCourierTab("runs")}
                        >
                          <Bike size={15} />
                          Open Runs &amp; Claim
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {courierTab === "wallet" && (
            <Suspense
              fallback={
                <div className="cg-courier-card text-xs text-muted-foreground">Loading wallet…</div>
              }
            >
              <div className="space-y-4">
                <div
                  className="cg-courier-seg-tabs"
                  role="tablist"
                  aria-label="Courier wallet sections"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={walletSubTab === "bond"}
                    onClick={() => setWalletSubTab("bond")}
                    className={`cg-courier-seg-btn ${walletSubTab === "bond" ? "is-active" : ""}`}
                  >
                    Bond &amp; Credit
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={walletSubTab === "withdraw"}
                    onClick={() => setWalletSubTab("withdraw")}
                    className={`cg-courier-seg-btn ${walletSubTab === "withdraw" ? "is-active" : ""}`}
                  >
                    Withdraw
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={walletSubTab === "cash"}
                    onClick={() => setWalletSubTab("cash")}
                    className={`cg-courier-seg-btn ${walletSubTab === "cash" ? "is-active" : ""}`}
                  >
                    Vendor Cash
                    {vendorFoodCashCollected > 0 ? ` (${money(vendorFoodCashCollected)})` : ""}
                  </button>
                </div>

                {walletSubTab === "bond" && (
                  <CourierWalletPanel
                    account={account}
                    user={user}
                    sec={sec}
                    isCourierAccount={isCourierAccount}
                    isApprovedCourier={isCourierApproved}
                    fullName={fullName}
                    phone={phone}
                    email={email}
                    ghanaCardId={ghanaCardId}
                    vehicleType={vehicleType}
                    plateNumber={plateNumber}
                    requiredBondPesewas={requiredBondPesewas}
                    bondPostedPesewas={bondPostedPesewas}
                    bondOutstandingPesewas={bondOutstandingPesewas}
                    bondStatus={bondStatus}
                    bondSatisfied={bondSatisfied}
                    serviceChargePerDrop={serviceChargePerDrop}
                    courierCommissionBps={
                      courierData?.settings.courierCommissionBps ?? DEFAULT_COURIER_COMMISSION_BPS
                    }
                    onMutated={() =>
                      void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] })
                    }
                    probationGraduated={probationGraduated}
                    probationCompletedDrops={probationCompletedDrops}
                    probationLimitDrops={probationLimitDrops}
                    activeClaimedCount={activeClaimedCount}
                    activeClaimedOrdersCount={activeClaimedOrders.length}
                    effectiveMaxActiveRuns={effectiveMaxActiveRuns}
                    effectiveCodCapPesewas={effectiveCodCapPesewas}
                    verifyingBondReturn={verifyingBondReturn}
                    pendingBondRef={pendingBondRef}
                    onVerifyBondRef={async (ref) => {
                      await verifyMoolreBondRef(ref);
                    }}
                    bondAmountCedis={bondAmountCedis}
                    onBondAmountCedisChange={setBondAmountCedis}
                    submittingBond={submittingBond}
                    onSubmittingBondChange={setSubmittingBond}
                    onPendingBondRefChange={setPendingBondRef}
                    onOpenMoolreCheckout={setActiveMoolreCheckout}
                    onOpenBondReceipt={setActiveBondReceipt}
                    onOpenAuditLogs={() => {
                      setProfileNavRequest({
                        section: "audits",
                        auditTab: "credit",
                        signal: Date.now(),
                      });
                      setCourierTab("profile");
                    }}
                    lowBond={lowBond}
                    canGoOnline={canGoOnline}
                    shortfallPesewas={shortfallPesewas}
                    lowBalance={lowBalance}
                    overCashCap={overCashCap}
                    availablePesewas={availablePesewas}
                    balancePesewas={balancePesewas}
                    submittingTopup={submittingTopup}
                    onTopUp={handleTopUp}
                  />
                )}

                {walletSubTab === "withdraw" && isCourierAccount && account?.id && (
                  <CourierMoolreWithdrawalCard
                    courierId={account.id}
                    orders={rawCourierOrders}
                    tips={courierData?.courierTips ?? []}
                    payouts={courierData?.courierPayouts ?? []}
                    momoNumber={account.courierProfile?.momoNumber || account.phone || ""}
                    momoNetwork={courierData?.momoNetwork ?? ""}
                    courierCommissionBps={
                      courierData?.settings.courierCommissionBps ?? DEFAULT_COURIER_COMMISSION_BPS
                    }
                    unlockHourGhana={
                      courierData?.settings.eodWithdrawalUnlockHourGhana ??
                      DEFAULT_EOD_UNLOCK_HOUR_GHANA
                    }
                    onEditMomo={() => setCourierTab("profile")}
                    onMutated={() =>
                      void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] })
                    }
                  />
                )}

                {walletSubTab === "cash" && isCourierAccount && account?.id && (
                  <CourierCashSettlementLog
                    unsettledCashPesewas={vendorFoodCashCollected}
                    settlements={courierData?.cashSettlements ?? []}
                    onMutated={() =>
                      void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] })
                    }
                  />
                )}
              </div>
            </Suspense>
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
                isOnSiteToday={isOnSiteToday}
                onSiteExpiresAt={onSiteExpiresAt}
                togglingOnSite={togglingOnSite}
                onToggleOnSite={handleToggleOnSite}
              />

              {runsUnlocked && account?.id && (
                <InstitutionalGateHandoffFeed
                  courierId={account.id}
                  orders={rawCourierOrders}
                  onMutated={() =>
                    void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] })
                  }
                />
              )}

              {runsUnlocked && myRawActiveOrders.length > 0 && (
                <CourierRouteSheetPanel
                  activeOrders={myRawActiveOrders}
                  vendorAddressById={vendorAddressById}
                />
              )}

              {runsUnlocked && (courierData?.blueGatePickups?.length ?? 0) > 0 && (
                <section
                  className="cg-courier-card mb-4 space-y-3"
                  aria-label="Blue Gate outside pickups"
                >
                  <div className="section-heading mb-0">
                    <h2>Blue Gate outside pickups</h2>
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
                              {pickup.outsideRiderName
                                ? ` · Rider: ${pickup.outsideRiderName}`
                                : ""}
                              {pickup.outsideRiderPhone ? ` (${pickup.outsideRiderPhone})` : ""}
                              {" · "}
                              <strong className="text-foreground">
                                {pickup.feePaymentStatus === "paid"
                                  ? "Fee prepaid online (no cash to collect)"
                                  : "Collect GH¢7.00 cash on delivery"}
                              </strong>
                            </p>
                            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                              {typeof pickup.outsideRiderEtaMinutes === "number" && (
                                <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-foreground tabular-nums">
                                  ETA ~{pickup.outsideRiderEtaMinutes}m
                                </span>
                              )}
                              {pickup.status === "open" &&
                                !pickup.initialAlertSentAt &&
                                pickup.alertScheduledAt && (
                                  <span className="rounded-md border border-border bg-background px-2 py-0.5 text-muted-foreground tabular-nums">
                                    Alert{" "}
                                    {new Date(pickup.alertScheduledAt).toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                )}
                              {pickup.realertSentAt && (
                                <span className="rounded-md border border-amber-500/40 bg-amber-50 px-2 py-0.5 text-amber-800">
                                  Re-alerted (3m)
                                </span>
                              )}
                              {pickup.backupAlertSentAt && (
                                <span className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-destructive">
                                  Backup called (7m)
                                </span>
                              )}
                              {(pickup.releaseCount ?? 0) > 0 && (
                                <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-muted-foreground tabular-nums">
                                  Released ×{pickup.releaseCount}
                                </span>
                              )}
                            </div>
                            {pickup.pickupProofPhotoUrl && (
                              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                                <img
                                  src={pickup.pickupProofPhotoUrl}
                                  alt={`Pickup proof for ${pickup.bookingNumber}`}
                                  className="h-10 w-10 rounded object-cover"
                                />
                                <span>Pickup proof</span>
                              </div>
                            )}
                            {pickup.status === "open" && !pickup.assignedCourierId && (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  className="primary-button min-h-[42px]"
                                  disabled={actionLock.isBusy(`bg-claim:${pickup.id}`)}
                                  onClick={() =>
                                    void actionLock.runLocked(`bg-claim:${pickup.id}`, async () => {
                                      try {
                                        await claimBlueGatePickupFn({
                                          data: { pickupId: pickup.id },
                                        });
                                        await queryClient.invalidateQueries({
                                          queryKey: ["courier-portal-data"],
                                        });
                                        toast.success(
                                          `Claimed Blue Gate pickup ${pickup.bookingNumber}.`,
                                        );
                                      } catch (err) {
                                        toast.error(
                                          reportAndFormatError(
                                            "courier.bg-claim",
                                            err,
                                            "We couldn't claim this Blue Gate pickup right now. Please try again.",
                                            "order",
                                          ),
                                        );
                                      }
                                    })
                                  }
                                >
                                  <Bike size={15} />
                                  {actionLock.isBusy(`bg-claim:${pickup.id}`)
                                    ? "Claiming…"
                                    : "Claim Blue Gate pickup · GH¢7.00"}
                                </button>
                                {!isOnSiteToday && (
                                  <span className="text-xs font-medium text-amber-700">
                                    Tap &ldquo;I&apos;m on site&rdquo; above to claim.
                                  </span>
                                )}
                              </div>
                            )}
                            {isMine && pickup.status === "accepted" && (
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="outline-button min-h-[42px] cursor-pointer text-xs">
                                  <Camera size={14} />
                                  {actionLock.isBusy(`bg-proof:${pickup.id}`)
                                    ? "Uploading photo…"
                                    : "Upload pickup photo & mark picked up"}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    className="sr-only"
                                    disabled={actionLock.isBusy(`bg-proof:${pickup.id}`)}
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      e.target.value = "";
                                      if (!file) return;
                                      void actionLock.runLocked(
                                        `bg-proof:${pickup.id}`,
                                        async () => {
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
                                            toast.success(
                                              "Pickup proof uploaded and marked picked up!",
                                            );
                                          } catch (err) {
                                            toast.error(
                                              reportAndFormatError(
                                                "courier.bg-upload-proof",
                                                err,
                                                "We couldn't upload the pickup photo. Try a smaller image.",
                                                "upload",
                                              ),
                                            );
                                          }
                                        },
                                      );
                                    }}
                                  />
                                </label>
                                <button
                                  type="button"
                                  className="primary-button min-h-[42px]"
                                  disabled={actionLock.isBusy(`bg-picked:${pickup.id}`)}
                                  onClick={() =>
                                    void actionLock.runLocked(
                                      `bg-picked:${pickup.id}`,
                                      async () => {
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
                                            reportAndFormatError(
                                              "courier.bg-picked",
                                              err,
                                              "We couldn't update this pickup right now. Please try again.",
                                              "order",
                                            ),
                                          );
                                        }
                                      },
                                    )
                                  }
                                >
                                  <PackageCheck size={15} />
                                  {actionLock.isBusy(`bg-picked:${pickup.id}`)
                                    ? "Updating…"
                                    : "Mark picked up (no photo)"}
                                </button>
                                <button
                                  type="button"
                                  className="outline-button min-h-[42px] text-xs"
                                  disabled={actionLock.isBusy(`bg-release:${pickup.id}`)}
                                  onClick={() =>
                                    void actionLock.runLocked(
                                      `bg-release:${pickup.id}`,
                                      async () => {
                                        try {
                                          await releaseBlueGatePickupFn({
                                            data: { pickupId: pickup.id },
                                          });
                                          await Promise.all([
                                            queryClient.invalidateQueries({
                                              queryKey: ["courier-portal-data"],
                                            }),
                                            queryClient.invalidateQueries({
                                              queryKey: ["admin-dashboard-data"],
                                            }),
                                          ]);
                                          toast.success(
                                            `Released ${pickup.bookingNumber} back to on-site couriers.`,
                                          );
                                        } catch (err) {
                                          toast.error(
                                            reportAndFormatError(
                                              "courier.bg-release",
                                              err,
                                              "We couldn't hand back this pickup right now. Please try again.",
                                              "order",
                                            ),
                                          );
                                        }
                                      },
                                    )
                                  }
                                >
                                  <RotateCcw size={14} />
                                  {actionLock.isBusy(`bg-release:${pickup.id}`)
                                    ? "Releasing…"
                                    : "Hand back"}
                                </button>
                              </div>
                            )}
                            {isMine && pickup.status === "picked_up" && (
                              <form
                                className="flex flex-wrap items-center gap-2"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const formData = new FormData(e.currentTarget);
                                  const code = String(formData.get("handoverCode") ?? "").trim();
                                  void actionLock.runLocked(`bg-deliver:${pickup.id}`, async () => {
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
                                        reportAndFormatError(
                                          "courier.bg-deliver",
                                          err,
                                          "Invalid handover PIN. Ask the customer for their 4-digit code and try again.",
                                          "order",
                                        ),
                                      );
                                    }
                                  });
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
                                <button
                                  type="submit"
                                  className="primary-button min-h-[42px]"
                                  disabled={actionLock.isBusy(`bg-deliver:${pickup.id}`)}
                                >
                                  <CheckCircle2 size={15} />
                                  {actionLock.isBusy(`bg-deliver:${pickup.id}`)
                                    ? "Verifying…"
                                    : "Complete delivery"}
                                </button>
                              </form>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </section>
              )}

              {online && offerSeconds > 0 && (
                <div className="run-offer-card mb-4">
                  <div>
                    <span className="eyebrow">
                      NEW RUN OFFER · EXPIRES IN {Math.floor(offerSeconds / 60)}:
                      {String(offerSeconds % 60).padStart(2, "0")}
                    </span>
                    <h2>Parliament House &amp; Office Drop Batch · 12:30 PM</h2>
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

              {!profilePhotoUrl && (
                <div className="cg-courier-card mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                      <Camera size={16} />
                    </span>
                    <div className="min-w-0">
                      <strong className="block truncate text-xs font-bold text-foreground">
                        Add your courier photo
                      </strong>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        Helps customers &amp; security recognize you fast
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cg-courier-cta-sm shrink-0"
                    onClick={() => {
                      setProfileNavRequest({ section: "edit", signal: Date.now() });
                      setCourierTab("profile");
                    }}
                  >
                    Upload photo
                  </button>
                </div>
              )}

              <section className="space-y-3" aria-label="Active delivery runs">
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                  <div>
                    <h2 className="text-base font-extrabold tracking-tight text-foreground">
                      Active delivery
                    </h2>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {pendingOrders.length} active · {money(totalRunDeliveryCashPesewas)} fees
                    </p>
                  </div>
                  <span className="text-xs font-bold text-primary tabular-nums">
                    {unclaimedConnectedOrders.length} open
                  </span>
                </div>

                <div
                  className="cg-courier-filter-row"
                  role="tablist"
                  aria-label="Filter delivery runs"
                >
                  {(
                    [
                      { id: "all" as const, label: "All", count: runOrders.length },
                      {
                        id: "alerts" as const,
                        label: "Open",
                        count: unclaimedConnectedOrders.length,
                      },
                      { id: "mine" as const, label: "Mine", count: pendingOrders.length },
                      {
                        id: "delivered" as const,
                        label: "Done",
                        count: deliveredOrders.length,
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={runFilter === opt.id}
                      onClick={() => setRunFilter(opt.id)}
                      className={`cg-courier-filter-btn ${runFilter === opt.id ? "active" : ""}`}
                    >
                      <span>{opt.label}</span>
                      <span className="tabular-nums opacity-75">{opt.count}</span>
                    </button>
                  ))}
                </div>

                {!runsUnlocked && isCourierAccount ? null : visibleRunOrders.length === 0 ? (
                  <div className="cg-courier-card text-center py-8 space-y-1.5">
                    <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary text-primary">
                      <Bike size={20} />
                    </span>
                    <p className="text-sm font-bold text-foreground">
                      {isPendingApproval
                        ? "Pending Admin approval"
                        : needsBondGate
                          ? `Deposit ${money(requiredBondPesewas)} bond to unlock runs`
                          : runSearch.trim()
                            ? "No runs match your search"
                            : "No runs in this view yet"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {needsBondGate
                        ? "Go to Credits & Bond to deposit your refundable security bond."
                        : "Stay Online — ready lunch drops appear here automatically."}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {[...visibleRunOrders]
                      .sort((a, b) => {
                        const rank = (o: typeof a) =>
                          o.state === "delivered" ? 2 : !o.assignedCourierId ? 0 : 1;
                        return rank(a) - rank(b);
                      })
                      .map((order) => {
                        const usedAttempts = attempts[order.id] ?? 0;
                        const totalCashAtGate =
                          (order.deliveryFeePrepaid ? 0 : order.deliveryFeePesewas) +
                          (order.paymentMode === "cash" ? order.foodCashPesewas : 0);
                        const needsClaim = !order.assignedCourierId;
                        const isDelivered = order.state === "delivered";
                        const isExpanded = Boolean(expandedRunIds[order.id]);
                        const compactStatus = needsClaim
                          ? "Available"
                          : isDelivered
                            ? "Delivered"
                            : order.state === "locked"
                              ? "Locked"
                              : order.liveStatus === "at_gate"
                                ? "At drop"
                                : order.liveStatus === "picked_up"
                                  ? "In transit"
                                  : "Pickup";

                        return (
                          <article className="cg-courier-delivery-card" key={order.id}>
                            {isDelivered && !isExpanded ? (
                              <div className="flex items-center justify-between gap-2.5 py-0.5">
                                <strong className="truncate text-[13px] font-extrabold text-foreground tabular-nums">
                                  ID: {order.orderNumber}
                                </strong>
                                <span className="shrink-0 text-xs font-extrabold text-emerald-700">
                                  Delivered
                                </span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedRunIds((prev) => ({
                                    ...prev,
                                    [order.id]: !prev[order.id],
                                  }))
                                }
                                className="w-full text-left space-y-3"
                              >
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                      className={`cg-courier-order-avatar ${
                                        isDelivered
                                          ? "is-done"
                                          : needsClaim
                                            ? "is-open"
                                            : "is-active"
                                      }`}
                                    >
                                      {isDelivered ? (
                                        <CheckCircle2 size={18} />
                                      ) : (
                                        <PackageCheck size={18} />
                                      )}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <strong className="truncate text-[13px] font-extrabold text-foreground tabular-nums">
                                          ID: {order.orderNumber}
                                        </strong>
                                        <span
                                          className={`text-[10.5px] font-bold ${
                                            isDelivered
                                              ? "text-emerald-700"
                                              : needsClaim
                                                ? "text-amber-700"
                                                : order.state === "locked"
                                                  ? "text-destructive"
                                                  : "text-primary"
                                          }`}
                                        >
                                          · {compactStatus}
                                        </span>
                                      </div>
                                      <p className="truncate text-xs font-medium text-muted-foreground">
                                        {order.customerName} · {order.itemsSummary}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 flex-col items-end">
                                    <strong className="text-xs font-extrabold text-foreground tabular-nums">
                                      {money(order.deliveryFeePesewas)}
                                    </strong>
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-muted-foreground">
                                      {order.deliveryFeePrepaid ? "Prepaid" : "Cash fee"}
                                      {isExpanded ? (
                                        <ChevronUp size={13} />
                                      ) : (
                                        <ChevronDown size={13} />
                                      )}
                                    </span>
                                  </div>
                                </div>

                                <CourierRunRouteTrack
                                  vendorName={order.vendorName}
                                  dropPoint={order.dropPoint}
                                  assignedCourierId={order.assignedCourierId}
                                  liveStatus={order.liveStatus}
                                  state={order.state}
                                />
                              </button>
                            )}

                            {!isExpanded && needsClaim && (
                              <div className="mt-3 pt-2.5 border-t border-border/70">
                                <button
                                  type="button"
                                  className="primary-button w-full min-h-[42px]"
                                  onClick={() => handleClaimRun(order)}
                                >
                                  <BellRing size={15} />
                                  Accept run · {money(order.deliveryFeePesewas)}
                                </button>
                              </div>
                            )}

                            {isExpanded && (
                              <div className="mt-3 pt-3 border-t border-border/70 space-y-3">
                                {(() => {
                                  const fullConnectedOrder = rawCourierOrders.find(
                                    (r) => r.id === order.id,
                                  );
                                  if (!fullConnectedOrder || order.state === "delivered") {
                                    return null;
                                  }
                                  return (
                                    <div className="space-y-2.5">
                                      <OrderPrepCountdownStrip
                                        orderId={fullConnectedOrder.id}
                                        orderNumber={fullConnectedOrder.orderNumber}
                                        status={fullConnectedOrder.status}
                                        createdAt={fullConnectedOrder.createdAt}
                                        updatedAt={fullConnectedOrder.updatedAt}
                                        prepMinutes={fullConnectedOrder.vendorPrepMinutes}
                                        perspective="courier"
                                      />
                                      <LiveDeliveryMap
                                        perspective="courier"
                                        viewerCoords={courierViewerCoords}
                                        heightClassName="h-[250px] sm:h-[300px]"
                                        order={{
                                          id: fullConnectedOrder.id,
                                          orderNumber: fullConnectedOrder.orderNumber,
                                          vendorName: fullConnectedOrder.vendorName,
                                          vendorAddress:
                                            fullConnectedOrder.vendorAddress ?? order.vendorAddress,
                                          dropPoint: fullConnectedOrder.dropPoint,
                                          status: fullConnectedOrder.status,
                                          dispatchTier: fullConnectedOrder.dispatchTier,
                                          institutionId: fullConnectedOrder.institutionId,
                                          institutionName:
                                            fullConnectedOrder.institutionName ?? undefined,
                                          gateId: fullConnectedOrder.gateId,
                                          gateName: fullConnectedOrder.gateName ?? undefined,
                                          handoffStage: fullConnectedOrder.handoffStage,
                                          assignedCourierName:
                                            fullConnectedOrder.assignedCourierName,
                                          footCourierName: fullConnectedOrder.footCourierName,
                                          footCourierPhone: fullConnectedOrder.footCourierPhone,
                                          vendorLat:
                                            fullConnectedOrder.vendorLat ?? order.vendorLat,
                                          vendorLng:
                                            fullConnectedOrder.vendorLng ?? order.vendorLng,
                                          customerLat: fullConnectedOrder.customerLat,
                                          customerLng: fullConnectedOrder.customerLng,
                                          courierLiveLat: fullConnectedOrder.courierLiveLat,
                                          courierLiveLng: fullConnectedOrder.courierLiveLng,
                                          courierLocationUpdatedAt:
                                            fullConnectedOrder.courierLocationUpdatedAt,
                                        }}
                                      />
                                    </div>
                                  );
                                })()}

                                <CourierMiniRouteMap
                                  vendorName={order.vendorName}
                                  vendorAddress={order.vendorAddress}
                                  dropPoint={order.dropPoint}
                                  customerName={order.customerName}
                                  customerPhone={order.customerPhone}
                                  mapsUrl={buildGoogleMapsNavUrl(order.dropPoint)}
                                  kitchenMapsUrl={buildGoogleMapsNavUrl(
                                    order.vendorAddress || order.vendorName,
                                    order.vendorLat,
                                    order.vendorLng,
                                  )}
                                  isDelivered={order.state === "delivered"}
                                />

                                {(order.vendorLandmarkNote || order.vendorHandoverInstructions) && (
                                  <div className="rounded-xl border border-[#d1fae5] bg-[#ecfdf5] px-3 py-2 text-xs text-[#14532d] space-y-0.5">
                                    <strong className="block text-[10.5px] uppercase tracking-wide text-[#166534]">
                                      Kitchen pickup instructions
                                    </strong>
                                    {order.vendorLandmarkNote && (
                                      <p>Landmark: {order.vendorLandmarkNote}</p>
                                    )}
                                    {order.vendorHandoverInstructions && (
                                      <p>Handover: {order.vendorHandoverInstructions}</p>
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/70 px-3 py-2 text-xs">
                                  <span className="font-semibold text-muted-foreground">
                                    Collect at drop
                                  </span>
                                  {order.deliveryFeePrepaid ? (
                                    <strong className="text-emerald-700 tabular-nums">
                                      GH¢0.00 (Prepaid online)
                                    </strong>
                                  ) : (
                                    <strong className="text-foreground tabular-nums">
                                      {money(totalCashAtGate)} cash{" "}
                                      <span className="font-normal text-muted-foreground">
                                        (
                                        {order.paymentMode === "cash"
                                          ? `fee + ${money(order.foodCashPesewas)} food`
                                          : "delivery fee only"}
                                        )
                                      </span>
                                    </strong>
                                  )}
                                </div>

                                {!needsClaim &&
                                  order.state === "pending" &&
                                  (() => {
                                    const fullConnectedOrder = rawCourierOrders.find(
                                      (r) => r.id === order.id,
                                    );
                                    return fullConnectedOrder ? (
                                      <div className="space-y-3">
                                        <OutsideRiderGateAndGpsControls
                                          order={fullConnectedOrder}
                                          onMutated={() =>
                                            void queryClient.invalidateQueries({
                                              queryKey: ["courier-portal-data"],
                                            })
                                          }
                                        />
                                        <CourierRunOpsTools
                                          order={fullConnectedOrder}
                                          onMutated={() =>
                                            void queryClient.invalidateQueries({
                                              queryKey: ["courier-portal-data"],
                                            })
                                          }
                                        />
                                      </div>
                                    ) : null;
                                  })()}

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
                                      {order.liveStatus !== "picked_up" &&
                                      order.liveStatus !== "at_gate" ? (
                                        <>
                                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                                            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                                              <KeyRound size={14} className="text-primary" />
                                              Kitchen Pickup PIN:{" "}
                                              <strong className="cg-mono-num text-sm tracking-widest">
                                                {deriveKitchenPickupPin(order.orderNumber)}
                                              </strong>
                                            </span>
                                          </div>
                                          <SlideToConfirmControl
                                            label="Slide to confirm package picked up →"
                                            busyLabel="Marking picked up..."
                                            disabled={busyOrderId === order.id}
                                            onConfirm={() =>
                                              handleStageTransition(order, "picked_up")
                                            }
                                          />
                                          <div className="flex justify-end">
                                            <button
                                              type="button"
                                              className="outline-button min-h-[38px] text-xs"
                                              disabled={busyOrderId === order.id}
                                              onClick={async () => {
                                                setBusyOrderId(order.id);
                                                try {
                                                  await releaseCourierOrderFn({
                                                    data: { orderId: order.id },
                                                  });
                                                  await Promise.all([
                                                    queryClient.invalidateQueries({
                                                      queryKey: ["courier-portal-data"],
                                                    }),
                                                    queryClient.invalidateQueries({
                                                      queryKey: ["admin-dashboard-data"],
                                                    }),
                                                    queryClient.invalidateQueries({
                                                      queryKey: ["vendor-portal-data"],
                                                    }),
                                                  ]);
                                                  toast.success(
                                                    `Handed ${order.orderNumber} back to available runs.`,
                                                  );
                                                } catch (err) {
                                                  toast.error(
                                                    err instanceof Error
                                                      ? err.message
                                                      : "Could not hand back job.",
                                                  );
                                                } finally {
                                                  setBusyOrderId(null);
                                                }
                                              }}
                                            >
                                              <RotateCcw size={13} /> Hand back job
                                            </button>
                                          </div>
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
                                                  onClick={() =>
                                                    handleStageTransition(order, "at_gate")
                                                  }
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
                                              aria-selected={
                                                (proofModeByOrder[order.id] ?? "pin") === "pin"
                                              }
                                              className={
                                                (proofModeByOrder[order.id] ?? "pin") === "pin"
                                                  ? "selected"
                                                  : ""
                                              }
                                              onClick={() =>
                                                setProofModeByOrder((prev) => ({
                                                  ...prev,
                                                  [order.id]: "pin",
                                                }))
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
                                                proofModeByOrder[order.id] === "photo"
                                                  ? "selected"
                                                  : ""
                                              }
                                              onClick={() =>
                                                setProofModeByOrder((prev) => ({
                                                  ...prev,
                                                  [order.id]: "photo",
                                                }))
                                              }
                                            >
                                              <Camera size={14} />
                                              Photo proof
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
                                                    [order.id]: e.target.value
                                                      .replace(/\D/g, "")
                                                      .slice(0, 4),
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
                                                      void handleUploadDeliveryProofPhoto(
                                                        order,
                                                        picked,
                                                      );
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
                                                  onClick={() =>
                                                    void handleSubmitPhotoProofDelivery(order)
                                                  }
                                                >
                                                  <CheckCircle2 size={15} />
                                                  {busyOrderId === order.id
                                                    ? "Completing..."
                                                    : "Submit photo & deliver"}
                                                </button>
                                              </div>
                                            </div>
                                          )}

                                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-border/70">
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
                                    Warning: {usedAttempts}/3 failed code attempts. 3 wrong attempts
                                    lock handover and notify the coordinator.
                                  </p>
                                )}

                                {order.state === "locked" && (
                                  <div className="preview-alert mt-3">
                                    <strong>
                                      <ShieldAlert size={15} className="inline mr-1" />
                                      Handover locked after 3 wrong code attempts.
                                    </strong>
                                  </div>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })}
                  </div>
                )}

                {vendorFoodCashCollected > 0 && (
                  <div className="ops-actions mt-4">
                    <button
                      type="button"
                      className="primary-button"
                      disabled={actionLock.isBusy("courier-cash-settlement")}
                      onClick={() =>
                        void actionLock.runLocked("courier-cash-settlement", async () => {
                          try {
                            const rec = await recordCourierCashSettlementFn({
                              data: {
                                note: "Settled vendor food cash from active run panel.",
                                idempotencyKey: createClientIdempotencyKey("cash_settle"),
                              },
                            });
                            setCashSettledWithVendors(true);
                            await queryClient.invalidateQueries({
                              queryKey: ["courier-portal-data"],
                            });
                            toast.success(
                              `Logged settlement ${rec.reference}: ${money(rec.amountPesewas)} vendor food cash.`,
                            );
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "courier.cash-settlement",
                                err,
                                "We couldn't record this cash settlement right now. Please try again.",
                                "payment",
                              ),
                            );
                          }
                        })
                      }
                    >
                      {actionLock.isBusy("courier-cash-settlement")
                        ? "Logging settlement…"
                        : `Settle ${money(vendorFoodCashCollected)} food cash with vendors`}
                    </button>
                  </div>
                )}
              </section>
              {isCourierAccount && account?.id && (
                <div className="mt-4">
                  <CourierEarningsBreakdownCard
                    courierId={account.id}
                    orders={rawCourierOrders}
                    tips={courierData?.courierTips ?? []}
                    ledger={courierData?.creditLedger ?? []}
                    serviceChargePerDropPesewas={serviceChargePerDrop}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <CourierBondReceiptModal
          receipt={activeBondReceipt}
          onClose={() => setActiveBondReceipt(null)}
        />

        <CourierMoolreCheckoutDialog
          session={activeMoolreCheckout}
          verifying={verifyingMoolreCheckout}
          onClose={() => setActiveMoolreCheckout(null)}
          onVerifyPayment={handleVerifyMoolreCheckout}
        />
      </div>
    </DataLoadGate>
  );
}
