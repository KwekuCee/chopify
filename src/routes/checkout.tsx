import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CreditCard,
  Banknote,
  Smartphone,
  Copy,
  CheckCircle2,
  MapPin,
  Building2,
  BellRing,
  BookmarkPlus,
  Clock3,
  AlertCircle,
  Tag,
  LocateFixed,
  Footprints,
  Bike,
  Wallet,
} from "lucide-react";
import { useChopGate } from "@/components/chopgate/provider";
import { DataLoadGate } from "@/components/chopgate/loading-veil";
import { Basket } from "@/components/chopgate/cart";
import { DirectMomoStkBox } from "@/components/chopgate/direct-momo-stk-box";
import { ActiveDeliveryCard } from "@/components/chopgate/delivery-tracker";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import {
  VendorLocationPicker,
  type VendorLocationValue,
} from "@/components/chopgate/vendor-location-picker";
import { DeliveryPinpointModal } from "@/components/chopgate/delivery-pinpoint-modal";
import {
  DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS,
  DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS,
  DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS,
  SUPPORTED_INSTITUTIONS,
  detectInstitutionFromCoords,
  getInstitutionById,
  type DispatchTier,
} from "@/lib/two-tier-dispatch";
import {
  calculateDistanceDeliveryFeePesewas,
  DEFAULT_DISTANCE_PRICING_PRESET_ID,
  toValidLatLng,
} from "@/lib/live-tracking";
import {
  BRAND_NAME,
  catalogOptions,
  getLunchSlotOpen,
  getVendorMomoNumber,
  PILOT_SITE,
  pageHead,
  type PreviewOrder,
} from "@/lib/catalog";
import {
  canPayCash,
  DELIVERY_FEE_PESEWAS,
  foodSubtotal,
  isTimeInBreakWindow,
  money,
  outsideBreakDeliveryFeePesewas,
  resolveKorapayOrderCharge,
  type DeliveryWindow,
} from "@/lib/money";
import {
  formatSavedOfficeAddress,
  formatSavedOfficeDetails,
  getPrimarySavedDeliverySpot,
  resolveCheckoutPrefillFromSavedOffice,
} from "@/lib/delivery-office";
import { selectSingleOrderDiscount, type SavedDeliverySpot } from "@/lib/growth";
import {
  beginCustomerOrderKorapayFn,
  checkKorapayOrderPaymentStatusFn,
  getCustomerWalletFn,
  getMyReferralSummaryFn,
  getMySavedDeliverySpotsFn,
  getPublicOpsConfigFn,
  placeConnectedOrderAndNotifyFn,
  previewPromoOrReferralFn,
  saveMyDeliverySpotFn,
  submitCustomerMomoReferenceFn,
  uploadOrderPaymentScreenshotFn,
} from "@/lib/ops.functions";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "@/lib/form-draft";
import { useIdempotencyKey } from "@/lib/idempotency";
import type { OrderPaymentProvider, SmsDispatchAlert } from "@/lib/ops-types";
import { reportAndFormatError } from "@/lib/user-errors";
import { toast } from "sonner";
import { z } from "zod";

const CHECKOUT_DRAFT_ID = "checkout_form_v1";

type CheckoutDraft = {
  deliveryWindow?: DeliveryWindow;
  requestedDeliveryTime?: string;
  deliveryType?: "handover_point" | "office";
  selectedHandoverId?: string;
  officeAddress?: string;
  deliveryContactPhone?: string;
  mode?: "wallet" | "momo" | "cash";
  deliveryFeePaymentMode?: "moolre" | "cash_on_delivery";
  korapayEmail?: string;
  promoInput?: string;
};

const trackingItemsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    quantity: z.number(),
    price_pesewas: z.number(),
  }),
);

export const Route = createFileRoute("/checkout")({
  head: () =>
    pageHead(
      "Your lunch checkout",
      "Choose a handover point or enter your office floor and contact, review your lunch, and place your order.",
      undefined,
      "/checkout",
      { noindex: true },
    ),
  component: Checkout,
});

function Checkout() {
  const {
    cart,
    notes,
    setNotes,
    user,
    account,
    openAuthForRole,
    updateAccountProfile,
    signOutSession,
    clear,
  } = useChopGate();
  const { data: catalog } = useQuery(catalogOptions);
  const { data: publicOps, isPending: publicOpsPending } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
  });

  const activeHandoverPoints = useMemo(
    () => publicOps?.handoverPoints ?? [],
    [publicOps?.handoverPoints],
  );
  const allowOfficeDelivery = publicOps?.settings.allowOfficeDelivery ?? true;
  const slotOpen = publicOps ? publicOps.settings.slotOpen : getLunchSlotOpen();
  const standardBreakFeePesewas = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const outsideBreakOrdersToday = publicOps?.outsideBreakOrdersToday ?? 0;
  const outsideBreakFeePesewas =
    publicOps?.outsideBreakFeePesewas ??
    outsideBreakDeliveryFeePesewas(outsideBreakOrdersToday + 1);

  const [deliveryWindow, setDeliveryWindow] = useState<DeliveryWindow>("break");
  const [requestedDeliveryTime, setRequestedDeliveryTime] = useState("1:30 PM");
  const [dispatchTier, setDispatchTier] = useState<DispatchTier>("institutional_two_tier");
  const [selectedInstitutionId, setSelectedInstitutionId] = useState<string>(
    SUPPORTED_INSTITUTIONS[0]!.id,
  );
  const [selectedGateId, setSelectedGateId] = useState<string>(
    SUPPORTED_INSTITUTIONS[0]!.gates[0]!.id,
  );
  const [outsideLocation, setOutsideLocation] = useState<VendorLocationValue>({
    address: "",
    placeId: "",
    lat: null,
    lng: null,
  });
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsStatusNote, setGpsStatusNote] = useState<string | null>(null);
  const [pinpointOpen, setPinpointOpen] = useState(false);

  const outsideTimeInvalid =
    deliveryWindow === "outside_break" &&
    Boolean(requestedDeliveryTime.trim()) &&
    isTimeInBreakWindow(requestedDeliveryTime);
  const outsideBreakTimeInvalid = outsideTimeInvalid;

  const maintenanceMode = publicOps?.settings.maintenanceMode ?? false;
  const maintenanceBanner =
    publicOps?.settings.maintenanceBanner || "Platform maintenance is in progress.";

  const initialPrefill = resolveCheckoutPrefillFromSavedOffice({
    spots: account?.customerPreferences?.savedDeliverySpots,
    primarySpotId: account?.customerPreferences?.primaryDeliverySpotId,
    legacySavedOfficeAddress: account?.customerPreferences?.savedOfficeAddress,
  });
  const [deliveryType, setDeliveryType] = useState<"handover_point" | "office">(
    initialPrefill?.deliveryType ??
      account?.customerPreferences?.defaultDeliveryType ??
      "handover_point",
  );
  const [selectedHandoverId, setSelectedHandoverId] = useState<string>(
    initialPrefill?.handoverPointId ?? account?.customerPreferences?.defaultHandoverPointId ?? "",
  );
  const [officeAddress, setOfficeAddress] = useState(
    initialPrefill?.officeAddress ?? account?.customerPreferences?.savedOfficeAddress ?? "",
  );
  const [selectedSavedSpot, setSelectedSavedSpot] = useState<SavedDeliverySpot | null>(() =>
    getPrimarySavedDeliverySpot(
      account?.customerPreferences?.savedDeliverySpots,
      account?.customerPreferences?.primaryDeliverySpotId,
    ),
  );
  const userEditedDestinationRef = useRef(false);
  const [deliveryContactPhone, setDeliveryContactPhone] = useState(account?.phone ?? "");

  const configuredOutsideFeePesewas =
    publicOps?.settings.outsideDeliveryFeePesewas ?? DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS;
  const footBreakFeePesewas =
    publicOps?.settings.footCourierBreakFeePesewas ?? DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS;
  const footOffBreakFeePesewas =
    publicOps?.settings.footCourierOffBreakFeePesewas ?? DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS;
  const cartVendorId = cart[0]?.vendor_id ?? "";
  const cartVendorSummary = publicOps?.extraVendors.find((v) => v.id === cartVendorId);
  const vendorOriginCoords = useMemo(
    () =>
      toValidLatLng(cartVendorSummary?.shopLat, cartVendorSummary?.shopLng) ?? {
        lat: 5.5602,
        lng: -0.1818,
      },
    [cartVendorSummary?.shopLat, cartVendorSummary?.shopLng],
  );
  const pinnedCustomerCoords = useMemo(
    () => toValidLatLng(outsideLocation.lat, outsideLocation.lng),
    [outsideLocation.lat, outsideLocation.lng],
  );
  const distanceFeeEstimate = useMemo(() => {
    if (dispatchTier !== "direct_outside" || !pinnedCustomerCoords) return null;
    return calculateDistanceDeliveryFeePesewas({
      origin: vendorOriginCoords,
      destination: pinnedCustomerCoords,
      presetId: DEFAULT_DISTANCE_PRICING_PRESET_ID,
    });
  }, [dispatchTier, pinnedCustomerCoords, vendorOriginCoords]);
  const effectiveOutsideFeePesewas = distanceFeeEstimate
    ? distanceFeeEstimate.feePesewas
    : configuredOutsideFeePesewas;
  const deliveryFeePesewas =
    dispatchTier === "direct_outside"
      ? effectiveOutsideFeePesewas
      : deliveryType === "office"
        ? configuredOutsideFeePesewas
        : deliveryWindow === "outside_break"
          ? outsideBreakFeePesewas
          : standardBreakFeePesewas;
  const activeInstitution = getInstitutionById(selectedInstitutionId) ?? SUPPORTED_INSTITUTIONS[0]!;
  const activeGate =
    activeInstitution.gates.find((g) => g.id === selectedGateId) ?? activeInstitution.gates[0]!;
  const windowFootFeePesewas =
    deliveryWindow === "outside_break" ? footOffBreakFeePesewas : footBreakFeePesewas;

  const handleDetectLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error(
        "GPS location detection is not supported on this browser. Select manually below.",
      );
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const match = detectInstitutionFromCoords(latitude, longitude);
        if (match.inside) {
          setDispatchTier("institutional_two_tier");
          setSelectedInstitutionId(match.institution.id);
          setSelectedGateId(match.nearestGate.id);
          setGpsStatusNote(
            `Inside ${match.institution.name} (~${Math.round(match.distanceMeters)}m) · Nearest gate: ${match.nearestGate.name}`,
          );
          toast.success(
            `Detected ${match.institution.name}! Nearest gate: ${match.nearestGate.name}.`,
          );
        } else {
          setDispatchTier("direct_outside");
          setDeliveryType("office");
          setOutsideLocation((prev) => ({
            ...prev,
            lat: latitude,
            lng: longitude,
            address: prev.address || "Current device location pinned",
          }));
          const feeEst = calculateDistanceDeliveryFeePesewas({
            origin: vendorOriginCoords,
            destination: { lat: latitude, lng: longitude },
            presetId: DEFAULT_DISTANCE_PRICING_PRESET_ID,
          });
          setGpsStatusNote(
            `Exact device location locked · ${feeEst.distanceKm.toFixed(1)} km from kitchen (${money(feeEst.feePesewas)} delivery).`,
          );
          toast.info(
            `Exact location locked (${feeEst.distanceKm.toFixed(1)} km · ${money(feeEst.feePesewas)} delivery).`,
          );
        }
        setDetectingGps(false);
      },
      () => {
        setDetectingGps(false);
        toast.error("Could not read GPS permission. You can pick your location manually below.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
    );
  };

  const [mode, setMode] = useState<"wallet" | "momo" | "cash">("momo");
  const { data: customerWallet } = useQuery({
    queryKey: ["customer-wallet", account?.id],
    queryFn: () => getCustomerWalletFn(),
    enabled: Boolean(account?.id && account.role === "customer"),
    staleTime: 10_000,
  });
  const walletBalancePesewas = customerWallet?.balancePesewas ?? 0;
  const [deliveryFeePaymentMode, setDeliveryFeePaymentMode] = useState<
    "moolre" | "cash_on_delivery"
  >("moolre");
  const [korapayEmail, setKorapayEmail] = useState(account?.email ?? user?.email ?? "");
  const [order, setOrder] = useState<PreviewOrder | null>(null);
  const [placedIsCustomPendingQuote, setPlacedIsCustomPendingQuote] = useState(false);
  const [placedPayableFoodPesewas, setPlacedPayableFoodPesewas] = useState<number | null>(null);
  const [placedDeliveryPrepaid, setPlacedDeliveryPrepaid] = useState(false);
  const [placedMomoConfirmed, setPlacedMomoConfirmed] = useState(false);
  const [placedKorapayReference, setPlacedKorapayReference] = useState<string | undefined>(
    undefined,
  );
  const [placedPaymentProvider, setPlacedPaymentProvider] = useState<OrderPaymentProvider>("cash");
  const [placedVendorMomo, setPlacedVendorMomo] = useState("");
  const [placedVendorMomoName, setPlacedVendorMomoName] = useState("");
  const [momoRefInput, setMomoRefInput] = useState("");
  const [markedPaidAt, setMarkedPaidAt] = useState<string | null>(null);
  const [korapayError, setKorapayError] = useState<string | null>(null);
  const [korapayRedirecting, setKorapayRedirecting] = useState(false);
  const [smsDispatchInfo, setSmsDispatchInfo] = useState<SmsDispatchAlert | null>(null);
  const [consent, setConsent] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    label: string;
    discountPesewas: number;
  } | null>(null);
  const [promoFeedback, setPromoFeedback] = useState<string | null>(null);
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [applyReferralCredit, setApplyReferralCredit] = useState(false);
  const [savingSpot, setSavingSpot] = useState(false);
  const [officeAddressError, setOfficeAddressError] = useState<string | null>(null);
  const [deliveryPhoneError, setDeliveryPhoneError] = useState<string | null>(null);
  const [orderSubmitError, setOrderSubmitError] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const orderIdempotency = useIdempotencyKey("place_order");
  const korapayIdempotency = useIdempotencyKey("order_moolre");
  const qc = useQueryClient();
  const subtotal = foodSubtotal(cart);
  const vendorId = cart[0]?.vendor_id ?? "";
  const selectedVendorSummary = publicOps?.extraVendors.find((v) => v.id === vendorId);
  const vendorPayoutMode = selectedVendorSummary?.payoutMode ?? "korapay_next_day";
  const isInstantMomoVendor = vendorPayoutMode === "instant_momo";
  const vendorName =
    selectedVendorSummary?.name ??
    catalog?.vendors.find((v) => v.id === vendorId)?.name ??
    "your selected kitchen";
  const isSignedIn = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");

  const { data: fetchedSavedSpots } = useQuery({
    queryKey: ["my-saved-delivery-spots", account?.id ?? "guest"],
    queryFn: () => getMySavedDeliverySpotsFn(),
    enabled: isSignedIn && Boolean(account?.id),
    staleTime: 0,
  });
  const savedSpots = useMemo(
    () => fetchedSavedSpots ?? account?.customerPreferences?.savedDeliverySpots ?? [],
    [fetchedSavedSpots, account?.customerPreferences?.savedDeliverySpots],
  );
  const { data: referralSummary } = useQuery({
    queryKey: ["my-referral-summary", account?.id ?? "guest"],
    queryFn: () => getMyReferralSummaryFn(),
    enabled: isSignedIn && Boolean(account?.id),
  });
  const availableCreditPesewas = referralSummary?.creditBalancePesewas ?? 0;
  const welcomeReferral =
    (referralSummary?.pendingWelcomeDiscountPesewas ?? 0) > 0 &&
    referralSummary?.pendingReferralCode
      ? {
          code: referralSummary.pendingReferralCode,
          rewardPesewas: referralSummary.pendingWelcomeDiscountPesewas,
        }
      : null;
  const chosenDiscount = selectSingleOrderDiscount({
    foodTotalPesewas: subtotal,
    promo: appliedPromo,
    useReferralCredit: applyReferralCredit,
    availableCreditPesewas,
    welcomeReferral,
  });
  const estimatedCreditUsedPesewas =
    chosenDiscount.kind === "referral_credit" ? chosenDiscount.referralCreditUsedPesewas : 0;
  const totalDiscountPesewas =
    chosenDiscount.discountPesewas + chosenDiscount.referralCreditUsedPesewas;
  const effectiveFoodTotalPesewas = Math.max(0, subtotal - totalDiscountPesewas);

  useEffect(() => {
    if (!selectedHandoverId && activeHandoverPoints.length > 0) {
      setSelectedHandoverId(activeHandoverPoints[0]!.id);
    }
  }, [activeHandoverPoints, selectedHandoverId]);

  useEffect(() => {
    if (userEditedDestinationRef.current) return;
    const prefill = resolveCheckoutPrefillFromSavedOffice({
      spots: savedSpots,
      primarySpotId: account?.customerPreferences?.primaryDeliverySpotId,
      legacySavedOfficeAddress: account?.customerPreferences?.savedOfficeAddress,
      handoverPoints: activeHandoverPoints,
    });
    if (!prefill) return;
    if (prefill.deliveryType === "office" && allowOfficeDelivery) {
      setDeliveryType("office");
      setOfficeAddress(prefill.officeAddress);
      setSelectedSavedSpot(
        getPrimarySavedDeliverySpot(
          savedSpots,
          account?.customerPreferences?.primaryDeliverySpotId,
        ),
      );
    } else if (prefill.deliveryType === "handover_point") {
      setDeliveryType("handover_point");
      if (prefill.handoverPointId) {
        setSelectedHandoverId(prefill.handoverPointId);
      }
      setSelectedSavedSpot(
        getPrimarySavedDeliverySpot(
          savedSpots,
          account?.customerPreferences?.primaryDeliverySpotId,
        ),
      );
    }
  }, [
    savedSpots,
    account?.customerPreferences?.primaryDeliverySpotId,
    account?.customerPreferences?.savedOfficeAddress,
    activeHandoverPoints,
    allowOfficeDelivery,
  ]);

  useEffect(() => {
    const saved = loadFormDraft<CheckoutDraft>(CHECKOUT_DRAFT_ID);
    if (saved) {
      if (saved.deliveryWindow) setDeliveryWindow(saved.deliveryWindow);
      if (saved.requestedDeliveryTime) setRequestedDeliveryTime(saved.requestedDeliveryTime);
      if (saved.deliveryType) {
        userEditedDestinationRef.current = true;
        setDeliveryType(saved.deliveryType);
      }
      if (saved.selectedHandoverId) setSelectedHandoverId(saved.selectedHandoverId);
      if (saved.officeAddress) {
        userEditedDestinationRef.current = true;
        setOfficeAddress(saved.officeAddress);
      }
      if (saved.deliveryContactPhone) setDeliveryContactPhone(saved.deliveryContactPhone);
      if (saved.mode) setMode(saved.mode);
      if (saved.deliveryFeePaymentMode) setDeliveryFeePaymentMode(saved.deliveryFeePaymentMode);
      if (saved.korapayEmail) setKorapayEmail(saved.korapayEmail);
      if (saved.promoInput) setPromoInput(saved.promoInput);
    }
    setDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (!draftLoaded || order) return;
    saveFormDraft(CHECKOUT_DRAFT_ID, {
      deliveryWindow,
      requestedDeliveryTime,
      deliveryType,
      selectedHandoverId,
      officeAddress,
      deliveryContactPhone,
      mode,
      deliveryFeePaymentMode,
      korapayEmail,
      promoInput,
    });
  }, [
    draftLoaded,
    order,
    deliveryWindow,
    requestedDeliveryTime,
    deliveryType,
    selectedHandoverId,
    officeAddress,
    deliveryContactPhone,
    mode,
    deliveryFeePaymentMode,
    korapayEmail,
    promoInput,
  ]);

  useEffect(() => {
    if (account?.phone && !deliveryContactPhone) {
      setDeliveryContactPhone(account.phone);
    }
    const accountEmail = account?.email ?? user?.email ?? "";
    if (accountEmail && !korapayEmail) {
      setKorapayEmail(accountEmail);
    }
  }, [account?.phone, account?.email, user?.email, deliveryContactPhone, korapayEmail]);

  // Auto-verify a Moolre payment when returning to this tab after paying on Moolre or approving USSD.
  useEffect(() => {
    if (!order || placedPaymentProvider !== "korapay" || placedMomoConfirmed) return;
    let cancelled = false;
    const verifyNow = async () => {
      try {
        const res = await checkKorapayOrderPaymentStatusFn({
          data: {
            orderId: order.id,
            ...(placedKorapayReference ? { reference: placedKorapayReference } : {}),
          },
        });
        if (!cancelled && res.settled) {
          setPlacedMomoConfirmed(true);
          setOrder((prev) => (prev ? { ...prev, status: "placed" } : prev));
          toast.success(res.message || "Payment verified!");
          await Promise.all([
            qc.invalidateQueries({ queryKey: ["orders"] }),
            qc.invalidateQueries({ queryKey: ["connected-orders"] }),
            qc.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
            qc.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
            qc.invalidateQueries({ queryKey: ["courier-portal-data"] }),
          ]);
        }
      } catch {
        // Silent background check
      }
    };
    const onReturn = () => {
      if (document.visibilityState === "visible") {
        void verifyNow();
      }
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [order, placedPaymentProvider, placedMomoConfirmed, placedKorapayReference, qc]);

  const selectedHandover =
    activeHandoverPoints.find((hp) => hp.id === selectedHandoverId) ?? activeHandoverPoints[0];

  const mutation = useMutation({
    mutationFn: async () => {
      if (deliveryType === "office") {
        let hasFieldErr = false;
        if (officeAddress.trim().length < 4) {
          setOfficeAddressError(
            "Enter your office building, floor, and room (e.g. Job 600, 4th Floor).",
          );
          hasFieldErr = true;
        } else {
          setOfficeAddressError(null);
        }
        if (deliveryContactPhone.replace(/\D/g, "").length < 9) {
          setDeliveryPhoneError(
            "Enter your delivery contact phone number so the courier can reach you.",
          );
          hasFieldErr = true;
        } else {
          setDeliveryPhoneError(null);
        }
        if (hasFieldErr) {
          throw new Error("Check the highlighted delivery details above and try again.");
        }
      }
      if (outsideBreakTimeInvalid) {
        throw new Error(
          "Selected time is inside the 12:00 PM – 1:00 PM break. Choose the standard break slot instead.",
        );
      }

      setOrderSubmitError(null);

      const requestedProvider: OrderPaymentProvider =
        mode === "wallet"
          ? "wallet"
          : mode === "cash"
            ? "cash"
            : isInstantMomoVendor
              ? "manual_momo"
              : "korapay";
      const effectiveDeliveryType: "handover_point" | "office" =
        dispatchTier === "direct_outside" ? "office" : deliveryType;
      const effectiveOfficeAddress =
        dispatchTier === "direct_outside"
          ? (outsideLocation.address || officeAddress).trim()
          : officeAddress.trim();

      const connectedRes = await placeConnectedOrderAndNotifyFn({
        data: {
          vendorId,
          items: cart.map((i) => ({
            id: i.id,
            name: i.name,
            quantity: i.quantity,
            price_pesewas: i.price_pesewas,
            ...(i.isCustom ? { isCustom: true } : {}),
          })),
          paymentMode: mode === "cash" ? "cash" : "momo",
          paymentProvider: requestedProvider,
          deliveryFeePaymentMode:
            mode === "wallet"
              ? "moolre"
              : mode === "momo" && !isInstantMomoVendor
                ? deliveryFeePaymentMode
                : "cash_on_delivery",
          notes,
          deliveryType: effectiveDeliveryType,
          dispatchTier,
          ...(dispatchTier === "institutional_two_tier"
            ? {
                institutionId: activeInstitution.id,
                institutionName: activeInstitution.name,
                gateId: activeGate.id,
                gateName: activeGate.name,
                customerLat: outsideLocation.lat ?? activeGate.lat,
                customerLng: outsideLocation.lng ?? activeGate.lng,
                ...(outsideLocation.placeId ? { customerPlaceId: outsideLocation.placeId } : {}),
              }
            : {
                customerLat: outsideLocation.lat,
                customerLng: outsideLocation.lng,
                customerPlaceId: outsideLocation.placeId,
              }),
          deliveryWindow,
          requestedDeliveryTime:
            deliveryWindow === "outside_break"
              ? requestedDeliveryTime.trim()
              : (publicOps?.settings.handoverLabel ?? "12:30 PM"),
          handoverPointId:
            effectiveDeliveryType === "handover_point" ? (selectedHandover?.id ?? null) : null,
          officeAddress: effectiveDeliveryType === "office" ? effectiveOfficeAddress : "",
          deliveryContactPhone: deliveryContactPhone.trim(),
          customerName: account?.fullName || user?.email || "Customer",
          ...(chosenDiscount.kind === "promo" ? { promoCode: chosenDiscount.code } : {}),
          ...(chosenDiscount.kind === "referral_credit" ? { applyReferralCredit: true } : {}),
          idempotencyKey: orderIdempotency.getKey(),
        },
      });

      const resolvedOrder: PreviewOrder = {
        id: connectedRes.order.id,
        user_id: account?.id ?? "connected-customer",
        vendor_id: connectedRes.order.vendorId,
        order_number: connectedRes.order.orderNumber,
        items: connectedRes.order.items,
        food_total_pesewas: connectedRes.order.foodTotalPesewas,
        delivery_fee_pesewas: connectedRes.order.deliveryFeePesewas,
        payment_mode: connectedRes.order.paymentMode,
        notes: connectedRes.order.notes,
        drop_point: connectedRes.order.dropPoint,
        handover_code: connectedRes.order.handoverCode,
        status: connectedRes.order.status,
        created_at: connectedRes.order.createdAt,
      };

      const paymentProvider: OrderPaymentProvider =
        connectedRes.order.paymentProvider ?? requestedProvider;
      const isCustomPendingQuote = Boolean(
        connectedRes.order.isCustomOrder &&
        connectedRes.order.customQuoteStatus === "pending_vendor",
      );

      return {
        order: resolvedOrder,
        connectedOrder: connectedRes.order,
        isCustomPendingQuote,
        paymentProvider,
        vendorMomo: selectedVendorSummary?.momoNumber || getVendorMomoNumber(vendorId),
        vendorMomoName: selectedVendorSummary?.momoAccountName || vendorName,
        smsAlert: connectedRes.smsAlert,
      };
    },
    onSuccess: ({
      order: placedOrder,
      connectedOrder,
      isCustomPendingQuote,
      paymentProvider,
      vendorMomo,
      vendorMomoName,
      smsAlert,
    }) => {
      const resolvedCharge = resolveKorapayOrderCharge(connectedOrder);
      const payableFoodPesewas = resolvedCharge.payable
        ? resolvedCharge.chargePesewas
        : Math.max(
            0,
            connectedOrder.foodTotalPesewas -
              (connectedOrder.discountPesewas ?? 0) -
              (connectedOrder.referralCreditUsedPesewas ?? 0),
          );

      setOrder(placedOrder);
      setPlacedIsCustomPendingQuote(isCustomPendingQuote);
      setPlacedPayableFoodPesewas(payableFoodPesewas);
      setPlacedDeliveryPrepaid(Boolean(connectedOrder.deliveryFeePrepaid));
      setPlacedMomoConfirmed(Boolean(connectedOrder.momoConfirmed));
      setPlacedKorapayReference(connectedOrder.korapayReference);
      setPlacedPaymentProvider(paymentProvider);
      setPlacedVendorMomo(vendorMomo);
      setPlacedVendorMomoName(vendorMomoName);
      setMarkedPaidAt(null);
      setMomoRefInput("");
      setSmsDispatchInfo(smsAlert);
      setKorapayError(null);
      setOrderSubmitError(null);
      orderIdempotency.rotateKey();
      clearFormDraft(CHECKOUT_DRAFT_ID);
      clear();
      void qc.invalidateQueries({ queryKey: ["orders"] });
      void qc.invalidateQueries({ queryKey: ["connected-orders"] });
      void qc.invalidateQueries({ queryKey: ["customer-wallet"] });
      void qc.invalidateQueries({ queryKey: ["my-referral-summary"] });
      void qc.invalidateQueries({ queryKey: ["public-ops-config"] });
      void qc.invalidateQueries({ queryKey: ["courier-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard-data"] });

      if (isCustomPendingQuote) {
        toast.success(
          `Custom order ${placedOrder.order_number} sent to ${vendorName}! You can pay once the kitchen sets your price in Orders.`,
        );
        return;
      }

      if (paymentProvider === "wallet") {
        toast.success(
          `Order ${placedOrder.order_number} placed & paid from your Chopify Wallet! The kitchen has been notified.`,
        );
        return;
      }

      if (paymentProvider === "korapay") {
        toast.success(
          `Order ${placedOrder.order_number} saved! Complete payment below — the kitchen receives your order as soon as payment is confirmed.`,
        );
        return;
      }

      if (paymentProvider === "manual_momo") {
        toast.success(
          `Order ${placedOrder.order_number} sent to ${vendorName}! Send MoMo to their number below and tap Mark as paid.`,
        );
        return;
      }

      toast.success(`Order ${placedOrder.order_number} placed. The kitchen has been notified.`);
      if (smsAlert.channel !== "notify") {
        toast.warning(
          `Kitchen SMS delivery could not be confirmed: ${smsAlert.providerMessage || "Check the SMS configuration."}`,
        );
      }
    },
    onError: (error) => {
      const friendly = reportAndFormatError(
        "checkout-place-order",
        error,
        "We couldn't place your order right now. Check your details and connection, then try again.",
        "order",
      );
      setOrderSubmitError(friendly);
    },
  });

  const retryKorapayMutation = useMutation({
    mutationFn: async (emailOverride?: string) => {
      if (!order) throw new Error("Place the order before starting online checkout.");
      const resolvedEmail = (
        emailOverride ||
        korapayEmail ||
        account?.email ||
        user?.email ||
        ""
      ).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
        throw new Error("Enter a valid receipt email address to continue to payment.");
      }
      return beginCustomerOrderKorapayFn({
        data: {
          orderId: order.id,
          customerEmail: resolvedEmail,
          idempotencyKey: korapayIdempotency.getKey(),
        },
      });
    },
    onSuccess: (checkout) => {
      korapayIdempotency.rotateKey();
      setPlacedKorapayReference(checkout.reference);
      setKorapayError(null);
      setKorapayRedirecting(true);
      toast.success("Redirecting to secure checkout…");
      window.location.assign(checkout.checkoutUrl);
    },
    onError: (error) => {
      const message = reportAndFormatError(
        "checkout-moolre-start",
        error,
        "We couldn't open online checkout right now. Check your internet connection and tap to try again.",
        "payment",
      );
      setKorapayError(message);
    },
  });

  const markDirectMomoPaidMutation = useMutation({
    mutationFn: async () => {
      if (!order) throw new Error("Order not found.");
      const trimmedRef = momoRefInput.trim();
      return submitCustomerMomoReferenceFn({
        data: trimmedRef ? { orderId: order.id, reference: trimmedRef } : { orderId: order.id },
      });
    },
    onSuccess: (res) => {
      setMarkedPaidAt(res.customerMarkedPaidAt);
      void qc.invalidateQueries({ queryKey: ["connected-orders"] });
      void qc.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      toast.success("Marked as paid. The vendor will confirm receipt and start preparing.");
    },
    onError: (err) => {
      const friendly = reportAndFormatError(
        "checkout-mark-momo-paid",
        err,
        "We couldn't record your payment confirmation yet. Check your connection and try again.",
        "payment",
      );
      setKorapayError(friendly);
    },
  });

  if (order) {
    const payableFoodPesewas = placedPayableFoodPesewas ?? order.food_total_pesewas;
    const totalPesewas = payableFoodPesewas + order.delivery_fee_pesewas;
    const confirmedVendor =
      catalog?.vendors.find((v) => v.id === order.vendor_id)?.name ?? vendorName;
    const isAwaitingCustomQuote = placedIsCustomPendingQuote && order.status === "awaiting_payment";
    const isAwaitingKorapay =
      !isAwaitingCustomQuote &&
      placedPaymentProvider === "korapay" &&
      !placedMomoConfirmed &&
      order.status === "awaiting_payment";
    const isAwaitingDirectMomo =
      !isAwaitingCustomQuote &&
      placedPaymentProvider === "manual_momo" &&
      order.status === "awaiting_payment";
    return (
      <div className="simple-page confirmation">
        <span className="confirmation-icon">
          {isAwaitingCustomQuote ? (
            <Clock3 size={42} />
          ) : isAwaitingKorapay ? (
            <CreditCard size={42} />
          ) : isAwaitingDirectMomo && !markedPaidAt ? (
            <Smartphone size={42} />
          ) : (
            <CheckCircle2 size={42} />
          )}
        </span>
        <span className="eyebrow">
          {isAwaitingCustomQuote
            ? "CUSTOM ORDER SENT · WAITING FOR KITCHEN PRICE"
            : isAwaitingKorapay
              ? "ORDER SAVED · PAY TO SEND TO KITCHEN"
              : isAwaitingDirectMomo
                ? markedPaidAt
                  ? "MARKED PAID · AWAITING VENDOR APPROVAL"
                  : "ORDER SENT TO VENDOR · PAY INSTANT MOMO"
                : "ORDER SAVED · KITCHEN NOTIFIED"}
        </span>
        <h1>
          {isAwaitingCustomQuote
            ? "Waiting for kitchen to price your items."
            : isAwaitingKorapay
              ? `Complete payment for ${confirmedVendor}.`
              : isAwaitingDirectMomo && !markedPaidAt
                ? `Send Instant MoMo to ${confirmedVendor}.`
                : isAwaitingDirectMomo && markedPaidAt
                  ? "Payment marked — waiting on vendor approval."
                  : "Your lunch order is placed."}
        </h1>

        {smsDispatchInfo && !isAwaitingKorapay && !isAwaitingDirectMomo && (
          <div className="checkout-info w-full max-w-xl text-left">
            <BellRing size={19} />
            <span>
              <strong>Kitchen SMS:</strong>{" "}
              {smsDispatchInfo.channel === "notify"
                ? `Sent to the kitchen SMS provider for ${smsDispatchInfo.recipientCount} number(s).`
                : `Delivery could not be confirmed. ${smsDispatchInfo.providerMessage || "Check the SMS configuration."}`}
            </span>
          </div>
        )}

        {isAwaitingCustomQuote ? (
          <div className="pay-vendor-card">
            <span className="eyebrow">CUSTOM ORDER · ITEMIZED QUOTE COMING SOON</span>
            <h2 className="tabular-nums">Estimate: {money(order.food_total_pesewas)}</h2>
          </div>
        ) : isAwaitingKorapay ? (
          <div className="pay-vendor-card">
            <span className="eyebrow">
              {placedDeliveryPrepaid
                ? "VERIFIED CHECKOUT · FOOD + DELIVERY INCLUDED"
                : "VERIFIED CHECKOUT · FOOD ONLY"}
            </span>
            <h2 className="tabular-nums">{money(payableFoodPesewas)}</h2>
            {placedDeliveryPrepaid && (
              <p className="small muted">Nothing owed to the courier at handover.</p>
            )}
            <DirectMomoStkBox
              purpose="customer_order"
              targetId={order.id}
              orderIdForStatusCheck={order.id}
              existingReference={placedKorapayReference}
              amountPesewas={payableFoodPesewas}
              vendorName={confirmedVendor}
              vendorMomoNumber={placedVendorMomo}
              vendorMomoName={placedVendorMomoName}
              isInstantVendorPayout={false}
              defaultName={account?.fullName ?? ""}
              defaultPhone={deliveryContactPhone || account?.phone || ""}
              defaultEmail={korapayEmail || account?.email || user?.email || ""}
              showEmailInput={!account?.email && !user?.email}
              onEmailChange={setKorapayEmail}
              korapayError={korapayError}
              fallbackPending={retryKorapayMutation.isPending || korapayRedirecting}
              fallbackLabel={`Pay ${money(payableFoodPesewas)} online`}
              onFallbackCheckout={(email) => retryKorapayMutation.mutate(email)}
              onSettled={async () => {
                setPlacedMomoConfirmed(true);
                setOrder((prev) => (prev ? { ...prev, status: "placed" } : prev));
                await Promise.all([
                  qc.invalidateQueries({ queryKey: ["orders"] }),
                  qc.invalidateQueries({ queryKey: ["connected-orders"] }),
                  qc.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                  qc.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
                  qc.invalidateQueries({ queryKey: ["courier-portal-data"] }),
                ]);
              }}
            />
          </div>
        ) : isAwaitingDirectMomo ? (
          <div className="pay-vendor-card">
            <span className="eyebrow">INSTANT MOMO · DIRECT TO VENDOR (VENDOR APPROVES)</span>
            <h2 className="tabular-nums">{money(payableFoodPesewas)}</h2>
            <p className="small muted break-words">
              Ref: <strong className="break-all">{order.order_number}</strong>
            </p>
            <div className="mt-3 w-full max-w-full min-w-0 space-y-3 rounded-xl border border-border bg-background/80 p-3.5 text-left">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 p-3 min-w-0">
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Vendor MoMo number
                  </span>
                  <strong className="block break-all font-mono text-base font-bold tabular-nums text-foreground">
                    {placedVendorMomo || "Contact vendor"}
                  </strong>
                  {placedVendorMomoName && (
                    <span className="text-xs text-muted-foreground">{placedVendorMomoName}</span>
                  )}
                </div>
                {placedVendorMomo && (
                  <button
                    type="button"
                    className="outline-button text-xs"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(placedVendorMomo);
                        toast.success("Vendor MoMo number copied.");
                      } catch {
                        toast.info(`MoMo number: ${placedVendorMomo}`);
                      }
                    }}
                  >
                    <Copy size={13} /> Copy number
                  </button>
                )}
              </div>

              {markedPaidAt ? (
                <div className="checkout-info my-0 text-left">
                  <CheckCircle2 size={18} />
                  <span>
                    <strong>Marked paid.</strong> Vendor will confirm.
                  </span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="auth-phone-label block" htmlFor="direct-momo-ref">
                    MoMo transaction ID / reference (optional)
                  </label>
                  <input
                    id="direct-momo-ref"
                    className="auth-text-input"
                    maxLength={80}
                    placeholder="e.g. 2418920341"
                    value={momoRefInput}
                    onChange={(e) => setMomoRefInput(e.target.value)}
                  />
                  <label className="auth-phone-label block pt-1" htmlFor="direct-momo-screenshot">
                    Upload MoMo screenshot (optional)
                  </label>
                  <input
                    id="direct-momo-screenshot"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const prepared = await prepareLowDataWebpUpload(file, {
                          maxDimension: 900,
                          quality: 0.72,
                        });
                        await uploadOrderPaymentScreenshotFn({
                          data: {
                            orderId: order.id,
                            screenshotUrl: prepared.base64Data,
                            ...(momoRefInput.trim() ? { reference: momoRefInput.trim() } : {}),
                          },
                        });
                        setMarkedPaidAt(new Date().toISOString());
                        toast.success("Payment screenshot uploaded! Kitchen notified to confirm.");
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not upload screenshot.",
                        );
                      } finally {
                        e.target.value = "";
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="primary-button min-h-[46px] w-full"
                    disabled={markDirectMomoPaidMutation.isPending}
                    onClick={() => markDirectMomoPaidMutation.mutate()}
                  >
                    <CheckCircle2 size={16} />
                    {markDirectMomoPaidMutation.isPending
                      ? "Marking as paid…"
                      : "I have sent the MoMo — Mark as paid"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null}
        <div className="confirmation-card">
          <span>
            {order.order_number} · {confirmedVendor}
          </span>
          <h3>Handover code</h3>
          <strong className="handover-code tabular-nums">{order.handover_code}</strong>
          <p>
            <MapPin size={16} />
            {order.drop_point}
          </p>
          <span>
            Food {money(payableFoodPesewas)}
            {payableFoodPesewas < order.food_total_pesewas
              ? ` (from ${money(order.food_total_pesewas)})`
              : ""}{" "}
            (
            {placedPaymentProvider === "wallet"
              ? "Paid via Chopify Wallet"
              : placedPaymentProvider === "korapay"
                ? "Verified online checkout"
                : placedPaymentProvider === "manual_momo"
                  ? "Instant MoMo to vendor"
                  : "Cash to courier"}
            ) · Delivery{" "}
            {placedDeliveryPrepaid
              ? `${money(order.delivery_fee_pesewas)} prepaid`
              : `${money(order.delivery_fee_pesewas)} cash to courier`}{" "}
            · Total {money(totalPesewas)}
          </span>
        </div>
        <div className="w-full max-w-xl text-left">
          <ActiveDeliveryCard
            order={{
              id: order.id,
              orderNumber: order.order_number,
              vendorId: order.vendor_id,
              vendorName: confirmedVendor,
              items: trackingItemsSchema.safeParse(order.items).data ?? [],
              foodTotalPesewas: order.food_total_pesewas,
              deliveryFeePesewas: order.delivery_fee_pesewas,
              paymentMode: order.payment_mode,
              paymentProvider: placedPaymentProvider,
              momoConfirmed: placedMomoConfirmed,
              dropPoint: order.drop_point,
              handoverCode: order.handover_code,
              status: order.status,
              createdAt: order.created_at,
            }}
            catalogItems={catalog?.items}
          />
        </div>
        <div className="w-full max-w-xl text-left">
          <WebPushCard
            isAuthenticated={Boolean(account || user)}
            roleLabel="live pinned order tracking"
            compact
          />
        </div>
        <Link to="/orders" search={{ order: order.order_number }} className="primary-button">
          Track live delivery
          <ArrowRight size={18} />
        </Link>
      </div>
    );
  }

  if (!cart.length) {
    return (
      <div className="simple-page cg-empty-basket-page">
        <div className="cg-empty-basket-stage">
          <div className="cg-empty-basket-icon-wrap" aria-hidden="true">
            <motion.span
              className="cg-empty-basket-halo"
              animate={{ scale: [0.94, 1.07, 0.94], opacity: [0.45, 0.85, 0.45] }}
              transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
            />
            <motion.svg
              viewBox="0 0 96 96"
              fill="none"
              className="cg-empty-basket-svg"
              animate={{ y: [0, -5, 0], rotate: [-2.2, 2.2, -2.2] }}
              transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
            >
              {/* Subtle floating empty-air puffs above the open basket */}
              <motion.path
                d="M36 22C36 18 39 16 39 13"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="text-primary/40"
                animate={{ y: [3, -4, 3], opacity: [0.2, 0.75, 0.2] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.path
                d="M48 19C48 14 51 12 51 8"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="text-amber-500/60"
                animate={{ y: [4, -5, 4], opacity: [0.25, 0.85, 0.25] }}
                transition={{ duration: 2.9, delay: 0.35, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.path
                d="M60 22C60 18 63 16 63 13"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="text-primary/40"
                animate={{ y: [3, -4, 3], opacity: [0.2, 0.75, 0.2] }}
                transition={{ duration: 2.7, delay: 0.7, repeat: Infinity, ease: "easeInOut" }}
              />
              {/* Basket handle */}
              <path
                d="M31 44C31 32.5 38.6 25 48 25C57.4 25 65 32.5 65 44"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeLinecap="round"
                className="text-primary"
              />
              {/* Open basket rim */}
              <rect
                x="18"
                y="42"
                width="60"
                height="9"
                rx="4.5"
                className="fill-primary/15 stroke-primary"
                strokeWidth="3"
              />
              {/* Hollow empty basket body */}
              <path
                d="M23 51L28.5 76C29.2 79.2 32 81.5 35.3 81.5H60.7C64 81.5 66.8 79.2 67.5 76L73 51H23Z"
                className="fill-card stroke-primary"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              {/* Dashed empty interior lines */}
              <motion.path
                d="M36 60V72M48 59V73M60 60V72"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray="3 5"
                className="text-primary/45"
                animate={{ opacity: [0.35, 0.85, 0.35] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
              />
            </motion.svg>
          </div>
          <p className="cg-empty-basket-text">Your lunch basket is empty</p>
          <Link to="/" className="cg-empty-basket-cta">
            Explore kitchens
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="customer-layout checkout-layout cg-app-checkout">
      <section className="home-content">
        <div className="cg-checkout-top-header">
          <div className="flex items-center gap-3">
            <Link to="/" className="cg-checkout-back-btn" aria-label="Back to kitchens">
              <ArrowLeft size={17} />
            </Link>
            <div className="min-w-0">
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-primary">
                Checkout · {vendorName}
              </span>
              <h1 className="m-0 text-[22px] sm:text-[26px] font-extrabold tracking-tight text-foreground leading-tight">
                Your lunch, your way.
              </h1>
            </div>
          </div>

          <div className="cg-checkout-steps-strip" aria-label="Checkout progress">
            <span className="cg-checkout-step is-active">
              <b>1</b> Delivery
            </span>
            <span className="cg-checkout-step is-active">
              <b>2</b> Payment
            </span>
            <span className={`cg-checkout-step ${consent ? "is-active" : ""}`}>
              <b>3</b> Confirm
            </span>
          </div>
        </div>
        {!slotOpen && (
          <div className="preview-alert">
            <strong>Lunch slots are closed for Recess / Holiday.</strong>
          </div>
        )}
        <DataLoadGate
          loading={publicOpsPending && !publicOps}
          label="Loading delivery options & handover points…"
        >
          <section className="checkout-section">
            <h2>1. Where and when</h2>
            <div className="space-y-2.5">
              <span className="auth-phone-label block">Delivery window &amp; rate</span>
              <button
                type="button"
                className={`payment-choice ${deliveryWindow === "break" ? "selected" : ""}`}
                onClick={() => setDeliveryWindow("break")}
                disabled={!slotOpen}
              >
                <Clock3 size={22} />
                <span>
                  <strong>
                    Break time (12:00 PM – 1:00 PM) · {money(standardBreakFeePesewas)}
                  </strong>
                  <small>
                    {slotOpen
                      ? `${publicOps?.settings.handoverLabel ?? "12:30 PM"} lunch run`
                      : "Closed"}
                  </small>
                </span>
                <span className="radio-dot" />
              </button>

              <button
                type="button"
                className={`payment-choice ${deliveryWindow === "outside_break" ? "selected" : ""}`}
                onClick={() => setDeliveryWindow("outside_break")}
                disabled={!slotOpen}
              >
                <Clock3 size={22} />
                <span>
                  <strong>
                    Outside break time · {money(outsideBreakFeePesewas)} each right now
                  </strong>
                  <small>{outsideBreakOrdersToday} active · GH¢8 / GH¢7 / GH¢6 pooled</small>
                </span>
                <span className="radio-dot" />
              </button>
            </div>

            {deliveryWindow === "outside_break" && (
              <div className="mt-4 space-y-2">
                <label htmlFor="checkout-outside-break-time">
                  Preferred delivery time (outside 12:00 PM – 1:00 PM)
                  <select
                    id="checkout-outside-break-time"
                    value={requestedDeliveryTime}
                    onChange={(e) => setRequestedDeliveryTime(e.target.value)}
                  >
                    <option value="10:30 AM">10:30 AM (Before break)</option>
                    <option value="11:00 AM">11:00 AM (Before break)</option>
                    <option value="11:30 AM">11:30 AM (Before break)</option>
                    <option value="1:30 PM">1:30 PM (After break)</option>
                    <option value="2:00 PM">2:00 PM (After break)</option>
                    <option value="2:30 PM">2:30 PM (After break)</option>
                    <option value="3:00 PM">3:00 PM (After break)</option>
                    <option value="4:00 PM">4:00 PM (After break)</option>
                  </select>
                </label>
                {outsideBreakTimeInvalid && (
                  <p className="small text-destructive">Pick outside 12–1 PM.</p>
                )}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-border bg-muted/35 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="auth-phone-label block">Dispatch mode</span>
                <button
                  type="button"
                  className="outline-button min-h-[34px] px-2.5 text-xs"
                  disabled={detectingGps}
                  onClick={handleDetectLocation}
                >
                  <LocateFixed size={13} />
                  {detectingGps ? "Detecting…" : "Detect Location"}
                </button>
              </div>

              {gpsStatusNote && (
                <p className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                  {gpsStatusNote}
                </p>
              )}

              <div
                className="grid gap-2 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Dispatch mode"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={dispatchTier === "institutional_two_tier"}
                  onClick={() => {
                    userEditedDestinationRef.current = true;
                    setDispatchTier("institutional_two_tier");
                  }}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                    dispatchTier === "institutional_two_tier"
                      ? "border-primary bg-background ring-1 ring-primary/25"
                      : "border-border bg-background/70 hover:border-foreground/30"
                  }`}
                >
                  <Footprints size={16} className="shrink-0 text-primary" />
                  <span className="min-w-0">
                    <strong className="block text-xs font-extrabold text-foreground">
                      Institutional Office
                    </strong>
                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                      2-Tier · {money(windowFootFeePesewas)} foot incl.
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={dispatchTier === "direct_outside"}
                  onClick={() => {
                    userEditedDestinationRef.current = true;
                    setDispatchTier("direct_outside");
                    setDeliveryType("office");
                  }}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                    dispatchTier === "direct_outside"
                      ? "border-primary bg-background ring-1 ring-primary/25"
                      : "border-border bg-background/70 hover:border-foreground/30"
                  }`}
                >
                  <Bike size={16} className="shrink-0 text-primary" />
                  <span className="min-w-0">
                    <strong className="block text-xs font-extrabold text-foreground">
                      Outside Direct
                    </strong>
                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                      {distanceFeeEstimate
                        ? `${distanceFeeEstimate.distanceKm.toFixed(1)} km · ${money(distanceFeeEstimate.feePesewas)}`
                        : `Distance-based · from ${money(1200)}`}
                    </span>
                  </span>
                </button>
              </div>

              {dispatchTier === "institutional_two_tier" && (
                <div className="grid gap-2.5 sm:grid-cols-2 pt-1">
                  <label className="text-xs font-semibold text-foreground space-y-1">
                    <span>Institution / Complex</span>
                    <select
                      aria-label="Institution"
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs"
                      value={selectedInstitutionId}
                      onChange={(e) => {
                        const nextInstId = e.target.value;
                        setSelectedInstitutionId(nextInstId);
                        const inst = getInstitutionById(nextInstId);
                        if (inst?.gates[0]) setSelectedGateId(inst.gates[0].id);
                      }}
                    >
                      {SUPPORTED_INSTITUTIONS.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-foreground space-y-1">
                    <span>Gate for outside rider handoff</span>
                    <select
                      aria-label="Handoff gate"
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs"
                      value={selectedGateId}
                      onChange={(e) => setSelectedGateId(e.target.value)}
                    >
                      {activeInstitution.gates.map((gate) => (
                        <option key={gate.id} value={gate.id}>
                          {gate.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>

            {dispatchTier === "institutional_two_tier" && (
              <div className="mt-4 space-y-2.5">
                <span className="auth-phone-label block">Delivery destination</span>
                <button
                  type="button"
                  className={`payment-choice ${deliveryType === "handover_point" ? "selected" : ""}`}
                  onClick={() => {
                    userEditedDestinationRef.current = true;
                    setDeliveryType("handover_point");
                    setSelectedSavedSpot(null);
                  }}
                >
                  <MapPin size={22} />
                  <span>
                    <strong>Campus Handover Gate</strong>
                    <small>{activeHandoverPoints.length} active gates</small>
                  </span>
                  <span className="radio-dot" />
                </button>

                {allowOfficeDelivery && (
                  <button
                    type="button"
                    className={`payment-choice ${deliveryType === "office" ? "selected" : ""}`}
                    onClick={() => {
                      userEditedDestinationRef.current = true;
                      setDeliveryType("office");
                    }}
                  >
                    <Building2 size={22} />
                    <span>
                      <strong>Deliver to my office</strong>
                      <small>{activeGate.name} → Office drop</small>
                    </span>
                    <span className="radio-dot" />
                  </button>
                )}
              </div>
            )}

            {dispatchTier === "direct_outside" ? (
              <div className="mt-4 space-y-3">
                <div>
                  <span className="auth-phone-label block mb-1.5">
                    Search your Accra house / street address (Google Maps)
                  </span>
                  <VendorLocationPicker
                    value={outsideLocation}
                    placeholder="e.g. East Legon, Cantonments, Osu, Spintex..."
                    selectedLabel="Selected direct delivery address"
                    onChange={(next) => {
                      userEditedDestinationRef.current = true;
                      setOutsideLocation(next);
                      setOfficeAddress(next.address);
                      if (officeAddressError) setOfficeAddressError(null);
                    }}
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPinpointOpen(true)}
                      className="outline-button min-h-[38px] px-3 text-xs font-bold"
                    >
                      <MapPin size={14} className="text-[#166534]" />
                      {outsideLocation.lat != null && outsideLocation.lng != null
                        ? "Adjust pinpoint on map"
                        : "Pinpoint exact location on map"}
                    </button>
                    {outsideLocation.lat != null && outsideLocation.lng != null && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        {distanceFeeEstimate
                          ? `${distanceFeeEstimate.breakdownLabel} · ${money(distanceFeeEstimate.feePesewas)}`
                          : "Exact map pin locked"}
                      </span>
                    )}
                  </div>
                  {distanceFeeEstimate && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-600/25 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100">
                      <span className="font-semibold">
                        Distance delivery rate ({distanceFeeEstimate.distanceKm.toFixed(1)} km from{" "}
                        {vendorName})
                      </span>
                      <strong className="tabular-nums font-extrabold">
                        {money(distanceFeeEstimate.feePesewas)}
                      </strong>
                    </div>
                  )}
                  {officeAddressError && (
                    <p id="checkout-office-error" className="cg-field-error" role="alert">
                      {officeAddressError}
                    </p>
                  )}
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="checkout-delivery-phone">
                    Delivery contact phone (rider calls on arrival)
                  </label>
                  <input
                    id="checkout-delivery-phone"
                    aria-invalid={Boolean(deliveryPhoneError)}
                    aria-describedby={deliveryPhoneError ? "checkout-phone-error" : undefined}
                    className="auth-text-input mt-1.5"
                    type="tel"
                    placeholder="024 000 0000"
                    value={deliveryContactPhone}
                    onChange={(e) => {
                      setDeliveryContactPhone(e.target.value);
                      if (deliveryPhoneError) setDeliveryPhoneError(null);
                    }}
                  />
                  {deliveryPhoneError && (
                    <p id="checkout-phone-error" className="cg-field-error" role="alert">
                      {deliveryPhoneError}
                    </p>
                  )}
                </div>
              </div>
            ) : deliveryType === "handover_point" ? (
              <div className="mt-4 space-y-2">
                <label htmlFor="checkout-handover-point">
                  Select handover point
                  <select
                    id="checkout-handover-point"
                    value={selectedHandover?.id ?? ""}
                    onChange={(e) => {
                      userEditedDestinationRef.current = true;
                      setSelectedHandoverId(e.target.value);
                    }}
                  >
                    {activeHandoverPoints.length > 0 ? (
                      activeHandoverPoints.map((hp) => (
                        <option key={hp.id} value={hp.id}>
                          {hp.name} ({hp.area})
                        </option>
                      ))
                    ) : (
                      <option value="">{PILOT_SITE}</option>
                    )}
                  </select>
                </label>
                {selectedHandover && <p className="small muted">{selectedHandover.instructions}</p>}
              </div>
            ) : (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="auth-phone-label" htmlFor="checkout-office-address">
                    Office building, department, floor &amp; room ({activeInstitution.shortName})
                  </label>
                  <input
                    id="checkout-office-address"
                    aria-invalid={Boolean(officeAddressError)}
                    aria-describedby={officeAddressError ? "checkout-office-error" : undefined}
                    className="auth-text-input mt-1.5"
                    placeholder="e.g. Job 600, Public Affairs Dept, 4th Floor, Room 412"
                    value={officeAddress}
                    onChange={(e) => {
                      userEditedDestinationRef.current = true;
                      setOfficeAddress(e.target.value);
                      setSelectedSavedSpot(null);
                      if (officeAddressError) setOfficeAddressError(null);
                    }}
                  />
                  {officeAddressError && (
                    <p id="checkout-office-error" className="cg-field-error" role="alert">
                      {officeAddressError}
                    </p>
                  )}
                  {selectedSavedSpot && selectedSavedSpot.deliveryType === "office" && (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      Courier destination:{" "}
                      <strong className="text-foreground">
                        {formatSavedOfficeDetails(selectedSavedSpot)}
                      </strong>
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPinpointOpen(true)}
                      className="outline-button min-h-[36px] px-3 text-xs font-bold"
                    >
                      <MapPin size={14} className="text-[#166534]" />
                      {outsideLocation.lat != null && outsideLocation.lng != null
                        ? "Adjust pinpoint on map"
                        : "Pinpoint building on map"}
                    </button>
                    {outsideLocation.lat != null && outsideLocation.lng != null && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Exact building pin locked
                      </span>
                    )}
                  </div>
                </div>
                <div className="md:col-span-2">
                  <label className="auth-phone-label" htmlFor="checkout-delivery-phone">
                    Delivery contact phone (courier calls on arrival)
                  </label>
                  <input
                    id="checkout-delivery-phone"
                    aria-invalid={Boolean(deliveryPhoneError)}
                    aria-describedby={deliveryPhoneError ? "checkout-phone-error" : undefined}
                    className="auth-text-input mt-1.5"
                    type="tel"
                    placeholder="024 000 0000"
                    value={deliveryContactPhone}
                    onChange={(e) => {
                      setDeliveryContactPhone(e.target.value);
                      if (deliveryPhoneError) setDeliveryPhoneError(null);
                    }}
                  />
                  {deliveryPhoneError && (
                    <p id="checkout-phone-error" className="cg-field-error" role="alert">
                      {deliveryPhoneError}
                    </p>
                  )}
                </div>
                {isSignedIn && officeAddress.trim().length >= 4 && (
                  <div className="md:col-span-2 flex justify-end">
                    <button
                      type="button"
                      className="outline-button min-h-[40px] text-xs"
                      disabled={savingSpot}
                      onClick={async () => {
                        setSavingSpot(true);
                        try {
                          const nextSpots = await saveMyDeliverySpotFn({
                            data: {
                              label: officeAddress.trim().slice(0, 32),
                              deliveryType: "office",
                              dropPoint: officeAddress.trim(),
                            },
                          });
                          qc.setQueryData(
                            ["my-saved-delivery-spots", account?.id ?? "guest"],
                            nextSpots,
                          );
                          if (account) {
                            const primary = nextSpots[0];
                            updateAccountProfile({
                              ...account,
                              customerPreferences: {
                                ...(account.customerPreferences ?? {}),
                                savedDeliverySpots: nextSpots,
                                ...(primary
                                  ? {
                                      primaryDeliverySpotId: primary.id,
                                      defaultDeliveryType: primary.deliveryType,
                                      savedOfficeAddress: formatSavedOfficeAddress(primary),
                                    }
                                  : {}),
                              },
                            });
                          }
                          await qc.invalidateQueries({
                            queryKey: ["my-saved-delivery-spots", account?.id ?? "guest"],
                          });
                          toast.success("Office saved for 1-tap checkout!");
                        } catch (err) {
                          toast.error(
                            reportAndFormatError(
                              "checkout-save-office",
                              err,
                              "We couldn't save that office right now. Try again in a moment.",
                              "profile",
                            ),
                          );
                        } finally {
                          setSavingSpot(false);
                        }
                      }}
                    >
                      <BookmarkPlus size={14} /> {savingSpot ? "Saving…" : "Save this office"}
                    </button>
                  </div>
                )}
              </div>
            )}
            {savedSpots.length > 0 && (
              <div className="mt-4 border-t border-border pt-3 space-y-2">
                <div className="text-xs font-semibold text-muted-foreground">
                  Quick pick saved office
                </div>
                <div className="flex flex-wrap gap-2">
                  {savedSpots.map((spot) => {
                    const showDeptOnChip =
                      Boolean(spot.department?.trim()) &&
                      !spot.label.toLowerCase().includes(spot.department!.trim().toLowerCase());
                    return (
                      <button
                        key={spot.id}
                        type="button"
                        className={`outline-button min-h-[38px] px-3 text-xs ${
                          selectedSavedSpot?.id === spot.id ? "border-primary bg-primary/10" : ""
                        }`}
                        onClick={() => {
                          userEditedDestinationRef.current = true;
                          setDeliveryType(spot.deliveryType);
                          setSelectedSavedSpot(spot);
                          if (spot.deliveryType === "office") {
                            setOfficeAddress(formatSavedOfficeAddress(spot));
                          } else {
                            const match = activeHandoverPoints.find((hp) =>
                              hp.name.toLowerCase().includes(spot.dropPoint.toLowerCase()),
                            );
                            if (match) setSelectedHandoverId(match.id);
                          }
                          toast.success(`Selected ${spot.label}.`);
                        }}
                      >
                        <MapPin size={12} /> {spot.label}
                        {showDeptOnChip ? ` · ${spot.department}` : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </DataLoadGate>

        <section className="checkout-section">
          <h2>2. How you’ll pay for food</h2>
          {isSignedIn && (
            <div className="mb-2.5">
              <button
                type="button"
                className={`payment-choice ${mode === "wallet" ? "selected" : ""}`}
                disabled={walletBalancePesewas < effectiveFoodTotalPesewas + deliveryFeePesewas}
                onClick={() => setMode("wallet")}
              >
                <Wallet size={22} />
                <span>
                  <strong className="inline-flex flex-wrap items-center gap-2">
                    Chopify Wallet
                    <span className="subtle-tag tabular-nums">
                      Balance: {money(walletBalancePesewas)}
                    </span>
                  </strong>
                  <small>
                    {walletBalancePesewas >= effectiveFoodTotalPesewas + deliveryFeePesewas
                      ? `Instant checkout · Food + delivery ${money(effectiveFoodTotalPesewas + deliveryFeePesewas)} · GH¢0 cash`
                      : `Need ${money(Math.max(0, effectiveFoodTotalPesewas + deliveryFeePesewas - walletBalancePesewas))} more to cover food + delivery`}
                  </small>
                </span>
                <span className="radio-dot" />
              </button>
              {walletBalancePesewas < effectiveFoodTotalPesewas + deliveryFeePesewas && (
                <div className="mt-1.5 flex items-center justify-end">
                  <Link
                    to="/wallet"
                    className="text-xs font-semibold text-primary underline underline-offset-2"
                  >
                    Deposit to Chopify Wallet →
                  </Link>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className={`payment-choice ${mode === "momo" ? "selected" : ""}`}
            onClick={() => setMode("momo")}
          >
            <Smartphone size={22} />
            <span>
              <strong className="inline-flex flex-wrap items-center gap-2">
                {isInstantMomoVendor ? `Instant MoMo to ${vendorName}` : `Mobile Money / Card`}
                <span className="subtle-tag">
                  {isInstantMomoVendor ? "Instant MoMo · Vendor approves" : "Verified checkout"}
                </span>
              </strong>
              <small>
                {isInstantMomoVendor
                  ? `Direct MoMo · Delivery ${money(deliveryFeePesewas)} cash`
                  : deliveryFeePaymentMode === "moolre"
                    ? `Online checkout · Food + delivery ${money(effectiveFoodTotalPesewas + deliveryFeePesewas)}`
                    : `MoMo prompt · Delivery ${money(deliveryFeePesewas)} cash at drop`}
              </small>
            </span>
            <span className="radio-dot" />
          </button>

          {mode === "momo" && !isInstantMomoVendor && (
            <div className="mt-2.5 space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-[11px] font-bold uppercase tracking-wide text-foreground">
                  Protected Escrow
                </span>
                <span className="text-[10.5px] font-semibold text-primary tabular-nums">
                  {money(effectiveFoodTotalPesewas + deliveryFeePesewas)} total
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setDeliveryFeePaymentMode("moolre")}
                  className={`rounded-lg border px-3 py-2 text-left transition ${
                    deliveryFeePaymentMode === "moolre"
                      ? "border-primary bg-background shadow-xs ring-1 ring-primary/30"
                      : "border-border bg-background/70 hover:bg-background"
                  }`}
                >
                  <strong className="block text-xs font-bold text-foreground">
                    Pay all online
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground tabular-nums">
                    {money(effectiveFoodTotalPesewas + deliveryFeePesewas)} · GH¢0 cash
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryFeePaymentMode("cash_on_delivery")}
                  className={`rounded-lg border px-3 py-2 text-left transition ${
                    deliveryFeePaymentMode === "cash_on_delivery"
                      ? "border-primary bg-background shadow-xs ring-1 ring-primary/30"
                      : "border-border bg-background/70 hover:bg-background"
                  }`}
                >
                  <strong className="block text-xs font-bold text-foreground">
                    Cash delivery fee
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground tabular-nums">
                    {money(effectiveFoodTotalPesewas)} online · {money(deliveryFeePesewas)} cash
                  </span>
                </button>
              </div>
            </div>
          )}
          <button
            type="button"
            className={`payment-choice ${mode === "cash" ? "selected" : ""}`}
            disabled={!canPayCash(effectiveFoodTotalPesewas)}
            onClick={() => setMode("cash")}
          >
            <Banknote size={22} />
            <span>
              <strong>Cash at delivery</strong>
              <small>
                {canPayCash(effectiveFoodTotalPesewas)
                  ? `Total ${money(effectiveFoodTotalPesewas + deliveryFeePesewas)} cash`
                  : "Max GH¢300 cash."}
              </small>
            </span>
            <span className="radio-dot" />
          </button>

          {isSignedIn && (
            <div className="mt-4 space-y-3 rounded-xl border border-border bg-muted/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Tag size={15} className="text-primary" />
                  <strong className="text-sm text-foreground">Promo code</strong>
                </div>
              </div>

              {chosenDiscount.kind === "welcome_referral" && welcomeReferral && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
                  <span>
                    <strong>Welcome referral discount</strong> ({welcomeReferral.code}) applied
                    automatically to your first order
                  </span>
                  <strong className="tabular-nums">−{money(chosenDiscount.discountPesewas)}</strong>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <input
                  className="auth-text-input min-w-0 w-full flex-1 uppercase placeholder:normal-case sm:w-auto sm:min-w-[180px]"
                  placeholder="e.g. LUNCH5"
                  value={promoInput}
                  onChange={(e) => {
                    setPromoInput(e.target.value);
                    setPromoFeedback(null);
                  }}
                />
                {appliedPromo ? (
                  <button
                    type="button"
                    className="outline-button min-h-[44px]"
                    onClick={() => {
                      setAppliedPromo(null);
                      setPromoInput("");
                      setPromoFeedback(null);
                    }}
                  >
                    Remove promo
                  </button>
                ) : (
                  <button
                    type="button"
                    className="outline-button min-h-[44px]"
                    disabled={applyingPromo || !promoInput.trim()}
                    onClick={async () => {
                      if (applyingPromo) return;
                      setApplyingPromo(true);
                      try {
                        const res = await previewPromoOrReferralFn({
                          data: { code: promoInput, foodTotalPesewas: subtotal },
                        });
                        if (!res.ok) {
                          setAppliedPromo(null);
                          setPromoFeedback(res.message ?? "Promo code could not be applied.");
                          return;
                        }
                        setApplyReferralCredit(false);
                        setAppliedPromo({
                          code: res.code,
                          label: res.label,
                          discountPesewas: res.discountPesewas,
                        });
                        setPromoFeedback(
                          `Applied ${res.label} (−${money(res.discountPesewas)}). Replaces referral discounts for this order.`,
                        );
                      } catch (err) {
                        setAppliedPromo(null);
                        setPromoFeedback(
                          reportAndFormatError(
                            "checkout-apply-promo",
                            err,
                            "We couldn't check that promo code right now. Try again in a moment.",
                            "order",
                          ),
                        );
                      } finally {
                        setApplyingPromo(false);
                      }
                    }}
                  >
                    {applyingPromo ? "Checking…" : "Apply promo"}
                  </button>
                )}
              </div>
              {promoFeedback && (
                <p className="text-xs font-medium text-foreground">{promoFeedback}</p>
              )}
              {availableCreditPesewas > 0 && (
                <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyReferralCredit}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setApplyReferralCredit(next);
                      if (next && appliedPromo) {
                        setAppliedPromo(null);
                        setPromoFeedback(
                          "Switched to referral wallet credit (only one discount applies per order).",
                        );
                      }
                    }}
                  />
                  Use my referral credit ({money(availableCreditPesewas)} available)
                </label>
              )}
              {totalDiscountPesewas > 0 && (
                <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-2 text-xs font-semibold tabular-nums text-foreground">
                  <span>Estimated food payable after discount</span>
                  <span>
                    {money(effectiveFoodTotalPesewas)}{" "}
                    <span className="text-muted-foreground font-normal">
                      (saved {money(totalDiscountPesewas)})
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="checkout-section">
          <h2>3. Anything for the kitchen?</h2>
          <label className="sr-only" htmlFor="notes">
            Notes for the kitchen
          </label>
          <textarea
            id="notes"
            maxLength={140}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="A little less pepper? Let the kitchen know."
          />
          <span className="notes-count">{notes.length}/140</span>
        </section>

        <label className="consent-line">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I confirm my handover point / office address and delivery details are accurate.
        </label>
        {maintenanceMode && (
          <div className="preview-alert">
            <strong>Maintenance in progress</strong>
            <p>{maintenanceBanner}</p>
          </div>
        )}
        {orderSubmitError && (
          <div className="cg-payment-error-banner mb-3" role="alert">
            <strong>Could not place order</strong>
            <p>{orderSubmitError}</p>
          </div>
        )}
        <button
          className="primary-button place-order"
          disabled={
            !consent ||
            !slotOpen ||
            maintenanceMode ||
            outsideBreakTimeInvalid ||
            mutation.isPending
          }
          onClick={async () => {
            if (isSignedIn) {
              mutation.mutate();
              return;
            }
            if (isWrongRole) {
              await signOutSession();
            }
            openAuthForRole("customer");
          }}
        >
          {mutation.isPending
            ? mode === "wallet"
              ? "Paying from Chopify Wallet…"
              : mode === "momo" && !isInstantMomoVendor
                ? "Saving order for checkout…"
                : "Placing order…"
            : maintenanceMode
              ? "Paused for maintenance"
              : !slotOpen
                ? "Slot closed"
                : isSignedIn
                  ? mode === "wallet"
                    ? `Pay ${money(effectiveFoodTotalPesewas + deliveryFeePesewas)} with Chopify Wallet`
                    : mode === "momo"
                      ? isInstantMomoVendor
                        ? `Place order & pay ${money(effectiveFoodTotalPesewas)} via MoMo`
                        : deliveryFeePaymentMode === "moolre"
                          ? `Place order & pay ${money(effectiveFoodTotalPesewas + deliveryFeePesewas)}`
                          : `Place order & pay ${money(effectiveFoodTotalPesewas)}`
                      : "Place cash order"
                  : isWrongRole
                    ? "Switch to Customer account to order"
                    : "Sign in to place lunch order"}
          <ArrowRight size={18} />
        </button>
      </section>
      <Basket
        checkout
        deliveryFeePesewas={deliveryFeePesewas}
        isOutsideBreak={deliveryWindow === "outside_break"}
        destinationLabel={
          dispatchTier === "direct_outside"
            ? outsideLocation.address || "Outside Direct Delivery · Accra"
            : `${activeInstitution.shortName} · ${activeGate.name}`
        }
        deliveryFeePaymentLabel={
          mode === "wallet"
            ? "Chopify Wallet"
            : mode === "momo" && !isInstantMomoVendor && deliveryFeePaymentMode === "moolre"
              ? "Prepaid online"
              : "Cash to courier"
        }
        handoverLabel={
          deliveryWindow === "outside_break"
            ? requestedDeliveryTime
            : (publicOps?.settings.handoverLabel ?? "12:30 PM")
        }
      />
      <DeliveryPinpointModal
        open={pinpointOpen}
        onOpenChange={setPinpointOpen}
        value={outsideLocation}
        onConfirm={(next) => {
          userEditedDestinationRef.current = true;
          setOutsideLocation(next);
          if (next.address.trim()) {
            setOfficeAddress(next.address);
          }
          if (officeAddressError) setOfficeAddressError(null);
        }}
      />
    </div>
  );
}
