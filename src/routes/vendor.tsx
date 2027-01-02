import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Clock3,
  CheckCircle2,
  Printer,
  Smartphone,
  Banknote,
  ReceiptText,
  ChefHat,
  ShieldCheck,
  AlertCircle,
  UtensilsCrossed,
  Store,
  Bike,
  Phone,
  PauseCircle,
  PlayCircle,
  Search,
  Mail,
  Upload,
  CalendarDays,
  ChevronDown,
  BellRing,
  Star,
  Volume2,
  VolumeX,
  Headphones,
  Wallet,
  CreditCard,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  Trash2,
  RefreshCw,
} from "lucide-react";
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
import { useVendorLiveAlert } from "@/components/chopgate/vendor-live-alert-monitor";
import {
  VendorKdsBoard,
  VendorKitchenInsightsCard,
  VendorPayoutReceiptModal,
  VendorQuickControlBar,
} from "@/components/chopgate/vendor-modern-panels";
import type { VendorPayoutRecord } from "@/lib/ops-types";
import {
  ALL_WEEKDAYS,
  BRAND_NAME,
  catalogOptions,
  EMPTY_CATALOG,
  getCutOffCountdown,
  getGhanaWeekdayKey,
  getVendorMenuMode,
  getVendorMomoNumber,
  getWeekdayLabel,
  isItemScheduledForDay,
  pageHead,
  PILOT_SITE,
  resolveDishImage,
  setVendorMenuMode,
  SLOT_CUTOFF_LABEL,
  SLOT_HANDOVER_LABEL,
  WEEKDAYS,
  WORKING_WEEKDAYS,
  type VendorMenuMode,
  type WeekdayKey,
} from "@/lib/catalog";
import { customerFoodPayablePesewas, isPriceParityWarning, money } from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import { DataLoadGate, PageFieldsBlurPlaceholder } from "@/components/chopgate/loading-veil";
import { VendorOnboardingWizard } from "@/components/chopgate/vendor-onboarding-wizard";
import { VendorShopHub } from "@/components/chopgate/vendor-shop-hub";
import { VendorSettingsHub } from "@/components/chopgate/vendor-settings-hub";
import { AccountPasswordPanel } from "@/components/chopgate/account-password-panel";
import { AccountDevicesPanel } from "@/components/chopgate/account-devices-panel";
import type { VendorLocationValue } from "@/components/chopgate/vendor-location-picker";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import {
  checkKorapayOrderPaymentStatusFn,
  createVendorMenuItemFn,
  deleteVendorMenuItemFn,
  beginVendorCommissionPaymentFn,
  getVendorPortalDataFn,
  requestVendorPayoutFn,
  saveVendorTechSurveyFn,
  sendVendorA6TicketEmailFn,
  setVendorDashboardModeFn,
  toggleVendorOwnOpenStatusFn,
  updateVendorConnectedOrderFn,
  updateVendorMenuItemFn,
  updateVendorMenuScheduleFn,
  updateVendorPayoutModeFn,
  uploadVendorDishImageFn,
} from "@/lib/ops.functions";
import { buildCsvDocument, downloadCsvFile, pesewasToCsvGhs } from "@/lib/csv-export";
import {
  VENDOR_FILTERED_ORDERS_CSV_HEADERS,
  buildVendorFilteredOrdersCsvRows,
  computeAllVendorWithdrawalBuckets,
  computeVendorAutoPayoutSchedule,
  computeVendorDashboardFinancials,
  type VendorWithdrawalPeriod,
} from "@/lib/vendor-withdrawal";
import {
  VendorSimpleDashboard,
  VendorTechSurveyModal,
} from "@/components/chopgate/vendor-simple-dashboard";
import { VendorCustomQuoteComposer } from "@/components/chopgate/vendor-custom-quote-composer";
import {
  FloatingPrepCountdownCircle,
  OrderPrepCountdownStrip,
} from "@/components/chopgate/prep-countdown-strip";
import {
  ThermalKitchenReceipt,
  VendorInsightsCard,
  VendorKitchenControlBar,
  VendorKitchenPrepTicketCard,
  VendorReconciliationCard,
  VendorSoldOutQuickList,
} from "@/components/chopgate/vendor-ops-enhancements";
import {
  computeVendorSimpleSummary,
  mergeVendorOrdersForSimpleView,
} from "@/lib/vendor-simple-summary";
import { paginateItems } from "@/lib/portal-modernization";
import type {
  ConnectedOrder,
  ConnectedOrderStatus,
  CustomQuoteBreakdownItem,
  DeliveryProofMethod,
  MomoNetwork,
  OrderPaymentProvider,
  VendorPayoutMode,
  VendorPortalData,
} from "@/lib/ops-types";
import { toast } from "sonner";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import { DashboardHero } from "@/components/chopgate/dashboard";
import {
  VendorCurvedHeader,
  VendorOrderStageTrack,
} from "@/components/chopgate/vendor-curved-header";
import { ProofOfDeliveryBadge } from "@/components/chopgate/delivery-tracker";
import { clearFormDraft, loadFormDraft, useFormDraftPersistence } from "@/lib/form-draft";
import { createClientIdempotencyKey, useActionLock, useIdempotencyKey } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";

const VENDOR_NEW_DISH_DRAFT_ID = "vendor_new_dish_v1";

type VendorNewDishDraft = {
  name: string;
  price: string;
  category: string;
  description: string;
  days: WeekdayKey[];
};

import {
  resolveVendorOrderDisplayStatus,
  type VendorPortalOrderStatus,
} from "@/lib/vendor-simple-summary";

type VendorOrderStatus = VendorPortalOrderStatus;
type WritableVendorOrderStatus =
  "awaiting_payment" | "placed" | "accepted" | "preparing" | "ready" | "rejected";

type BatchOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  customerLabel: string;
  momoPaymentReference?: string | undefined;
  paymentScreenshotUrl?: string | null | undefined;
  isCustomOrder?: boolean | undefined;
  customQuotePesewas?: number | undefined;
  customQuoteBreakdown?: CustomQuoteBreakdownItem[] | undefined;
  customQuoteNote?: string | undefined;
  customQuoteStatus?: "pending_vendor" | "quoted" | "approved" | "declined" | undefined;
  customerMarkedPaidAt?: string | undefined;
  customerEmailRegistered?: boolean | undefined;
  dropPoint?: string;
  assignedCourierName?: string | null;
  assignedCourierPhone?: string | null;
  assignedCourierPhotoUrl?: string | null;
  assignedCourierRating?: number | null;
  assignedCourierRatingCount?: number;
  items: { id: string; name: string; quantity: number; price_pesewas: number }[];
  foodTotalPesewas: number;
  paymentMode: "momo" | "cash";
  paymentProvider?: OrderPaymentProvider | undefined;
  korapayReference?: string | undefined;
  korapayPaidAt?: string | undefined;
  commissionPesewas?: number | undefined;
  vendorNetPesewas?: number | undefined;
  commissionDeductedAtSource?: boolean | undefined;
  settlesAt?: string | undefined;
  vendorPayoutStatus?: "paid" | "processing" | "queued" | "failed" | undefined;
  vendorPayoutReference?: string | undefined;
  vendorPayoutDestination?: string | undefined;
  momoConfirmed: boolean;
  vendorCashSettled?: boolean;
  deliveryProofMethod?: DeliveryProofMethod | null | undefined;
  deliveryProofPhotoUrl?: string | null | undefined;
  deliveryProofNote?: string | undefined;
  notes: string;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  vendorPrepMinutes?: number | null | undefined;
  status: VendorOrderStatus;
  rawStatus?: ConnectedOrderStatus | undefined;
  source: "connected" | "live_preview";
};

export const Route = createFileRoute("/vendor")({
  loader: ({ context }) => {
    if (typeof window !== "undefined") {
      void context.queryClient.prefetchQuery(catalogOptions).catch(() => EMPTY_CATALOG);
      return context.queryClient.getQueryData(catalogOptions.queryKey);
    }
    return context.queryClient.ensureQueryData(catalogOptions).catch(() => EMPTY_CATALOG);
  },
  head: () =>
    pageHead(
      "Vendor kitchen portal",
      "Manage incoming lunch batch orders, shop profile & location autocomplete, weekly/daily menus, A6 tickets, and weekly commission statements.",
      undefined,
      "/vendor",
      { noindex: true },
    ),
  component: VendorPortal,
});

function VendorPortal() {
  const loaderCatalog = Route.useLoaderData();
  const { data: catalogData } = useQuery({
    ...catalogOptions,
    ...(loaderCatalog ? { initialData: loaderCatalog } : {}),
  });
  const catalog = catalogData ?? EMPTY_CATALOG;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const {
    user,
    account,
    ready,
    openAuthForRole,
    openSupportModal,
    updateAccountProfile,
    signOutSession,
    vendorTab: tab,
    setVendorTab: setTab,
    vendorStatementsSection,
    setVendorStatementsSection,
  } = useChopGate();

  const isSignedInVendor = account?.role === "vendor";
  const wasSignedInVendorRef = useRef(isSignedInVendor);

  useEffect(() => {
    if (isSignedInVendor) {
      wasSignedInVendorRef.current = true;
    } else if (wasSignedInVendorRef.current) {
      wasSignedInVendorRef.current = false;
      void navigate({ to: "/" });
    }
  }, [isSignedInVendor, navigate]);

  const vendorId = isSignedInVendor ? account.id : "";
  const isIncompleteVendor = isSignedInVendor && !account.profileCompleted;

  const [showTicket, setShowTicket] = useState(false);
  const [ticketOrderId, setTicketOrderId] = useState<string | null>(null);
  const [emailingTicketTo, setEmailingTicketTo] = useState<"vendor" | "customer" | null>(null);
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const pendingPrintRef = useRef(false);

  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  const [statusOverrides, setStatusOverrides] = useState<Record<string, VendorOrderStatus>>({});
  const [confirmedMomoIds, setConfirmedMomoIds] = useState<Record<string, boolean>>({});
  const [settledCashIds, setSettledCashIds] = useState<Record<string, boolean>>({});
  const [verifyingMoolreOrderId, setVerifyingMoolreOrderId] = useState<string | null>(null);
  const lastVendorMoolreVerifyAtRef = useRef<Record<string, number>>({});
  const [payoutsCardOpen, setPayoutsCardOpen] = useState(true);
  const [orderFilter, setOrderFilter] = useState<
    "all" | "action" | "cooking" | "ready" | "delivered"
  >("all");
  const [orderQuery, setOrderQuery] = useState("");
  const {
    soundEnabled,
    keepAwake,
    wakeLockSupported,
    wakeLockActive,
    audioBlocked: audioBlockedNotice,
    toggleSound,
    toggleKeepAwake,
    testChime,
    unlockAudioAndRing,
    clearOrderAlertNow,
  } = useVendorLiveAlert();
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [menuMode, setMenuMode] = useState<VendorMenuMode>(() =>
    vendorId
      ? (account?.vendorProfile?.menuMode ?? getVendorMenuMode(vendorId, catalog.vendorSchedules))
      : "daily",
  );
  const [savingMenuMode, setSavingMenuMode] = useState(false);
  const [switchingDashboardMode, setSwitchingDashboardMode] = useState(false);

  const actionLock = useActionLock();
  const dishIdempotency = useIdempotencyKey("vendor_dish");
  const [payoutError, setPayoutError] = useState<string | null>(null);

  // Add dish state (persisted locally until added or logged out)
  const initialDishDraft = useMemo(
    () => loadFormDraft<VendorNewDishDraft>(VENDOR_NEW_DISH_DRAFT_ID),
    [],
  );
  const [newItemName, setNewItemName] = useState(initialDishDraft?.name ?? "");
  const [newItemPrice, setNewItemPrice] = useState(initialDishDraft?.price ?? "");
  const [newItemCategory, setNewItemCategory] = useState(
    initialDishDraft?.category ?? "Local dishes",
  );
  const [newItemDescription, setNewItemDescription] = useState(initialDishDraft?.description ?? "");
  const [newItemDays, setNewItemDays] = useState<WeekdayKey[]>(
    Array.isArray(initialDishDraft?.days) && initialDishDraft.days.length > 0
      ? initialDishDraft.days
      : WORKING_WEEKDAYS,
  );
  const [newItemImageUrl, setNewItemImageUrl] = useState("");
  const [newItemImageName, setNewItemImageName] = useState("");
  const [uploadingNewImage, setUploadingNewImage] = useState(false);
  const [creatingDish, setCreatingDish] = useState(false);
  const [menuCategoryFilter, setMenuCategoryFilter] = useState("All");

  const newDishDraftPayload = useMemo<VendorNewDishDraft>(
    () => ({
      name: newItemName,
      price: newItemPrice,
      category: newItemCategory,
      description: newItemDescription,
      days: newItemDays,
    }),
    [newItemName, newItemPrice, newItemCategory, newItemDescription, newItemDays],
  );
  useFormDraftPersistence(VENDOR_NEW_DISH_DRAFT_ID, newDishDraftPayload, isSignedInVendor);

  // Per-dish edits
  const [slotCapacity, setSlotCapacity] = useState<Record<string, number>>({});
  const [itemDayDrafts, setItemDayDrafts] = useState<Record<string, WeekdayKey[]>>({});
  const [savingItemDaysId, setSavingItemDaysId] = useState<string | null>(null);
  const [uploadingDishImageId, setUploadingDishImageId] = useState<string | null>(null);

  // Vendor onboarding & shop location state
  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [email, setEmail] = useState(account?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [shopName, setShopName] = useState(account?.vendorProfile?.shopName ?? "");
  const [shopDescription, setShopDescription] = useState(
    account?.vendorProfile?.shopDescription ?? "",
  );
  const [cuisine, setCuisine] = useState(account?.vendorProfile?.cuisine ?? "Ghanaian local");
  const [momoNumber, setMomoNumber] = useState(account?.vendorProfile?.momoNumber ?? "");
  const [momoAccountName, setMomoAccountName] = useState(
    account?.vendorProfile?.momoAccountName ?? "",
  );
  const [momoNetwork, setMomoNetwork] = useState<MomoNetwork | "">(
    account?.vendorProfile?.momoNetwork ?? "",
  );
  const [shopPayoutMode, setShopPayoutMode] = useState<VendorPayoutMode>(
    account?.vendorProfile?.payoutMode ?? "korapay_next_day",
  );
  const [withdrawPeriod, setWithdrawPeriod] = useState<VendorWithdrawalPeriod>("daily");
  const [withdrawNetwork, setWithdrawNetwork] = useState<MomoNetwork>(
    account?.vendorProfile?.momoNetwork || "mtn",
  );
  const [savingPayoutMode, setSavingPayoutMode] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [shopMenuMode, setShopMenuMode] = useState<"daily" | "weekly">(
    account?.vendorProfile?.menuMode ?? "daily",
  );
  const [dailyCapacity, setDailyCapacity] = useState(account?.vendorProfile?.dailyCapacity ?? 40);
  const [openingHours, setOpeningHours] = useState(
    account?.vendorProfile?.openingHours ?? "08:00 – 15:00",
  );
  const [ghanaCardId, setGhanaCardId] = useState(account?.vendorProfile?.ghanaCardId ?? "");
  const [hygieneCertNumber, setHygieneCertNumber] = useState(
    account?.vendorProfile?.hygieneCertNumber ?? "",
  );
  const [hygieneCertExpiry, setHygieneCertExpiry] = useState(
    account?.vendorProfile?.hygieneCertExpiry ?? "",
  );
  const [priceParityDeclared, setPriceParityDeclared] = useState(
    account?.vendorProfile?.priceParityDeclared ?? false,
  );
  const [shopLocation, setShopLocation] = useState<VendorLocationValue>({
    address: account?.vendorProfile?.shopAddress ?? "",
    placeId: account?.vendorProfile?.shopPlaceId ?? "",
    lat: account?.vendorProfile?.shopLat ?? null,
    lng: account?.vendorProfile?.shopLng ?? null,
  });
  const [savingShop, setSavingShop] = useState(false);
  const [savingSurvey, setSavingSurvey] = useState(false);
  const [busySimpleOrderId, setBusySimpleOrderId] = useState<string | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptPreviewOrderNumber, setReceiptPreviewOrderNumber] = useState<string>("");
  const [dishToDelete, setDishToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deletingDish, setDeletingDish] = useState(false);

  const lastSyncedAccountKeyRef = useRef<string>("");
  useEffect(() => {
    if (!account) return;
    const syncKey = `${account.id}:${account.updatedAt}:${catalog.vendorSchedules?.[account.id] ?? ""}`;
    if (lastSyncedAccountKeyRef.current === syncKey) return;
    lastSyncedAccountKeyRef.current = syncKey;
    setFullName(account.fullName);
    setPhone(account.phone);
    setEmail(account.email);
    if (account.role === "vendor" && !account.profileCompleted) {
      setTab("profile");
    }
    if (account.vendorProfile) {
      setShopName(account.vendorProfile.shopName);
      setShopDescription(account.vendorProfile.shopDescription);
      setCuisine(account.vendorProfile.cuisine);
      setMomoNumber(account.vendorProfile.momoNumber);
      setMomoAccountName(account.vendorProfile.momoAccountName);
      const nextNet = account.vendorProfile.momoNetwork ?? "";
      setMomoNetwork(nextNet);
      if (nextNet) setWithdrawNetwork(nextNet);
      setShopPayoutMode(account.vendorProfile.payoutMode ?? "korapay_next_day");
      setShopMenuMode(account.vendorProfile.menuMode);
      setMenuMode(
        catalog.vendorSchedules?.[account.id] ?? account.vendorProfile.menuMode ?? "daily",
      );
      setDailyCapacity(account.vendorProfile.dailyCapacity);
      setOpeningHours(account.vendorProfile.openingHours);
      setGhanaCardId(account.vendorProfile.ghanaCardId);
      setHygieneCertNumber(account.vendorProfile.hygieneCertNumber);
      setHygieneCertExpiry(account.vendorProfile.hygieneCertExpiry);
      setPriceParityDeclared(account.vendorProfile.priceParityDeclared);
      setShopLocation({
        address: account.vendorProfile.shopAddress,
        placeId: account.vendorProfile.shopPlaceId,
        lat: account.vendorProfile.shopLat,
        lng: account.vendorProfile.shopLng,
      });
    }
  }, [account, catalog.vendorSchedules, setTab]);

  useEffect(() => {
    if (vendorId) {
      setMenuMode(
        catalog.vendorSchedules?.[vendorId] ??
          account?.vendorProfile?.menuMode ??
          getVendorMenuMode(vendorId, catalog.vendorSchedules),
      );
    }
  }, [vendorId, catalog.vendorSchedules, account?.vendorProfile?.menuMode]);

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const savedNetwork = account?.vendorProfile?.momoNetwork;
    if (savedNetwork === "mtn" || savedNetwork === "telecel" || savedNetwork === "airteltigo") {
      setWithdrawNetwork(savedNetwork);
    }
  }, [account?.vendorProfile?.momoNetwork]);

  const [kdsMode, setKdsMode] = useState(false);
  const [togglingKitchenQuick, setTogglingKitchenQuick] = useState(false);
  const [togglingQuickItemId, setTogglingQuickItemId] = useState<string | null>(null);
  const [kdsBusyOrderId, setKdsBusyOrderId] = useState<string | null>(null);
  const [selectedReceiptPayout, setSelectedReceiptPayout] = useState<VendorPayoutRecord | null>(
    null,
  );
  const [vendorAuditSearch, setVendorAuditSearch] = useState("");
  const [vendorAuditPage, setVendorAuditPage] = useState(1);
  const [localSurveyDone, setLocalSurveyDone] = useState(false);

  useEffect(() => {
    if (!vendorId || typeof window === "undefined") {
      setLocalSurveyDone(false);
      return;
    }
    try {
      const done =
        window.localStorage.getItem(`chopify_vendor_tech_survey_done:${vendorId}`) === "1";
      setLocalSurveyDone(done);
    } catch {
      setLocalSurveyDone(false);
    }
  }, [vendorId]);

  useEffect(() => {
    if (!showTicket || !pendingPrintRef.current) return;
    pendingPrintRef.current = false;
    const handleAfterPrint = () => setShowTicket(false);
    window.addEventListener("afterprint", handleAfterPrint, { once: true });
    const frame = window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.print();
      }, 60);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [showTicket, ticketOrderId]);

  const { data: userOrders } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user && isSignedInVendor,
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

  const {
    data: vendorPortalData,
    isLoading: vendorPortalLoading,
    isFetching: vendorPortalFetching,
    isError: vendorPortalError,
    error: vendorPortalErrorObj,
    refetch: refetchVendorPortal,
  } = useQuery({
    queryKey: ["vendor-portal-data", vendorId || "guest"],
    enabled: isSignedInVendor,
    queryFn: () => getVendorPortalDataFn(),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: false,
    retry: 2,
    placeholderData: (previousData) => previousData,
  });
  const hasResolvedVendorPortalRef = useRef(false);
  if (vendorPortalData || vendorPortalError) {
    hasResolvedVendorPortalRef.current = true;
  }
  const showInitialVendorBlur =
    isSignedInVendor &&
    !hasResolvedVendorPortalRef.current &&
    !vendorPortalData &&
    vendorPortalLoading;
  const commissionPaymentMutation = useMutation({
    mutationFn: () => beginVendorCommissionPaymentFn(),
    onSuccess: ({ checkoutUrl }) => window.location.assign(checkoutUrl),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not start online checkout."),
  });

  useEffect(() => {
    if (
      !isSignedInVendor ||
      !vendorPortalData?.authenticated ||
      vendorPortalData.dashboardMode !== "simple" ||
      !vendorPortalData.techSurveyCompletedAt ||
      switchingDashboardMode ||
      (tab !== "menu" && tab !== "statements" && tab !== "profile")
    ) {
      return;
    }
    const queryKey = ["vendor-portal-data", vendorId || "guest"] as const;
    const prev = queryClient.getQueryData<typeof vendorPortalData>(queryKey);
    let cancelled = false;
    setSwitchingDashboardMode(true);
    if (prev) {
      queryClient.setQueryData(queryKey, { ...prev, dashboardMode: "full" });
    }
    void setVendorDashboardModeFn({ data: { mode: "full" } })
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
        if (!cancelled) {
          toast.success("Switched to Full View.");
        }
      })
      .catch((err) => {
        if (prev) {
          queryClient.setQueryData(queryKey, prev);
        }
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : "Could not change dashboard view.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSwitchingDashboardMode(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Continuous loud chime, persistent notifications, and realtime sync are
  // managed globally by VendorLiveAlertProvider so alerts fire on every route.

  const pendingVendorMoolreKey = (vendorPortalData?.orders ?? [])
    .filter(
      (o) =>
        o.vendorId === vendorId &&
        o.paymentMode === "momo" &&
        !o.momoConfirmed &&
        Boolean(o.korapayReference) &&
        !["cancelled", "delivered"].includes(o.status),
    )
    .map((o) => `${o.id}:${o.korapayReference ?? ""}`)
    .sort()
    .join("|");

  const vendorOrdersRef = useRef<ConnectedOrder[]>([]);
  vendorOrdersRef.current = vendorPortalData?.orders ?? [];

  useEffect(() => {
    if (!isSignedInVendor || !pendingVendorMoolreKey) return;
    let cancelled = false;

    const verifyVendorPending = async () => {
      const candidates = vendorOrdersRef.current.filter(
        (o) =>
          o.vendorId === vendorId &&
          o.paymentMode === "momo" &&
          !o.momoConfirmed &&
          Boolean(o.korapayReference) &&
          !["cancelled", "delivered"].includes(o.status),
      );
      let anySettled = false;
      for (const candidate of candidates.slice(0, 3)) {
        if (cancelled) return;
        const refKey = `${candidate.id}:${candidate.korapayReference ?? ""}`;
        const lastAt = lastVendorMoolreVerifyAtRef.current[refKey] ?? 0;
        if (Date.now() - lastAt < 15_000) continue;
        lastVendorMoolreVerifyAtRef.current[refKey] = Date.now();
        try {
          const res = await checkKorapayOrderPaymentStatusFn({
            data: {
              orderId: candidate.id,
              ...(candidate.korapayReference ? { reference: candidate.korapayReference } : {}),
            },
          });
          if (!cancelled && res.settled) {
            anySettled = true;
          }
        } catch {
          // Silent background check; vendor can still tap Verify Moolre payment
        }
      }
      if (!cancelled && anySettled) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        ]);
      }
    };

    void verifyVendorPending();
    return () => {
      cancelled = true;
    };
  }, [isSignedInVendor, pendingVendorMoolreKey, vendorId, queryClient]);

  if (!ready && !isSignedInVendor) {
    return (
      <div className="simple-page dashboard-page dashboard-vendor cg-vendor-shell">
        <div className="cg-vendor-body">
          <DataLoadGate loading={true} label="Opening kitchen workspace…">
            <PageFieldsBlurPlaceholder rows={4} />
          </DataLoadGate>
        </div>
      </div>
    );
  }

  // Strict Vendor Auth Gate — never expose vendor menu/orders/controls when logged out
  if (!isSignedInVendor) {
    return (
      <div className="simple-page dashboard-page dashboard-vendor cg-vendor-shell">
        <div className="cg-vendor-body space-y-5">
          <DashboardHero
            tone="vendor"
            icon={Store}
            eyebrow="VENDOR PORTAL · SIGN IN REQUIRED"
            title="Vendor Kitchen Portal"
          />

          <section className="cg-vendor-card space-y-4">
            <div className="section-heading mb-0">
              <h2>
                <Store size={18} className="inline mr-2 text-primary" />
                {account ? `Signed in as ${account.role}` : "Sign in to manage your kitchen"}
              </h2>
              <span className="subtle-tag">PRIVATE KITCHEN</span>
            </div>
            <div className="ops-actions">
              {account ? (
                <button
                  type="button"
                  className="outline-button"
                  onClick={async () => {
                    await signOutSession();
                    openAuthForRole("vendor", "signin");
                  }}
                >
                  Switch to Vendor account
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => openAuthForRole("vendor", "signin")}
                  >
                    Sign in as Vendor
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    onClick={() => openAuthForRole("vendor", "register")}
                  >
                    Register kitchen
                  </button>
                </>
              )}
              <Link to="/" className="outline-button">
                Back to home
              </Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const vendor = catalog.vendors.find((v) => v.id === vendorId);
  const mergedVendorRecord = vendorPortalData?.vendors.find((v) => v.id === vendorId);
  const vendorIsPending = mergedVendorRecord?.status === "pending";
  const vendorIsActive = mergedVendorRecord ? mergedVendorRecord.status === "active" : false;
  const vendorSettlement = vendorPortalData?.vendorSettlements[vendorId];
  const vendorItems =
    vendorPortalData?.myMenuItems ?? catalog.items.filter((item) => item.vendor_id === vendorId);
  const vendorMomo = account.vendorProfile?.momoNumber || getVendorMomoNumber(vendorId);
  const kitchenTitle =
    account.vendorProfile?.shopName || vendor?.name || account.fullName || "Kitchen portal";
  const todayKey = getGhanaWeekdayKey();

  const connectedVendorOrders: BatchOrder[] = (vendorPortalData?.orders ?? [])
    .filter((o) => {
      if (o.vendorId !== vendorId) return false;
      // Defense-in-depth: never show unpaid Moolre orders until payment is verified & confirmed.
      if (
        o.paymentMode === "momo" &&
        o.paymentProvider === "korapay" &&
        !o.momoConfirmed &&
        !(o.isCustomOrder && o.customQuoteStatus === "pending_vendor")
      ) {
        return false;
      }
      return true;
    })
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      vendorId: o.vendorId,
      customerLabel: `${o.customerName}${o.deliveryContactPhone ? ` · ${o.deliveryContactPhone}` : ""}`,
      customerEmailRegistered: Boolean(o.customerEmailRegistered),
      momoPaymentReference: o.momoPaymentReference,
      customerMarkedPaidAt: o.customerMarkedPaidAt,
      dropPoint: o.dropPoint,
      assignedCourierName: o.assignedCourierName,
      assignedCourierPhone: o.assignedCourierPhone,
      assignedCourierPhotoUrl: o.assignedCourierPhotoUrl ?? null,
      assignedCourierRating: o.assignedCourierRating ?? null,
      assignedCourierRatingCount: o.assignedCourierRatingCount ?? 0,
      paymentScreenshotUrl: o.paymentScreenshotUrl ?? null,
      isCustomOrder: o.isCustomOrder,
      customQuotePesewas: o.customQuotePesewas,
      customQuoteBreakdown: o.customQuoteBreakdown,
      customQuoteNote: o.customQuoteNote,
      customQuoteStatus: o.customQuoteStatus,
      items: o.items,
      foodTotalPesewas: o.foodTotalPesewas,
      paymentMode: o.paymentMode,
      paymentProvider: o.paymentProvider,
      korapayReference: o.korapayReference,
      korapayPaidAt: o.korapayPaidAt,
      commissionPesewas: o.commissionPesewas,
      vendorNetPesewas: o.vendorNetPesewas,
      commissionDeductedAtSource: o.commissionDeductedAtSource,
      settlesAt: o.settlesAt,
      vendorPayoutStatus: o.vendorPayoutStatus,
      vendorPayoutReference: o.vendorPayoutReference,
      vendorPayoutDestination: o.vendorPayoutDestination,
      momoConfirmed:
        o.paymentProvider === "korapay"
          ? o.momoConfirmed
          : o.momoConfirmed || Boolean(confirmedMomoIds[o.id]),
      vendorCashSettled: o.vendorCashSettled || Boolean(settledCashIds[o.id]),
      deliveryProofMethod: o.deliveryProofMethod,
      deliveryProofPhotoUrl: o.deliveryProofPhotoUrl,
      deliveryProofNote: o.deliveryProofNote,
      notes: o.notes,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      vendorPrepMinutes: o.vendorPrepMinutes,
      rawStatus: o.status,
      status: resolveVendorOrderDisplayStatus(o.status, statusOverrides[o.id]),
      source: "connected",
    }));

  const liveOrders: BatchOrder[] = (userOrders ?? [])
    .filter(
      (o) =>
        o.vendor_id === vendorId &&
        !(
          o.payment_mode === "momo" &&
          (vendorPortalData?.payoutMode ?? mergedVendorRecord?.payoutMode ?? "korapay_next_day") !==
            "instant_momo" &&
          !confirmedMomoIds[o.id]
        ) &&
        !connectedVendorOrders.some((co) => co.orderNumber === o.order_number),
    )
    .map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      vendorId: o.vendor_id,
      customerLabel: "Your preview order",
      dropPoint: o.drop_point,
      items: Array.isArray(o.items) ? (o.items as unknown as BatchOrder["items"]) : [],
      foodTotalPesewas: o.food_total_pesewas,
      paymentMode: o.payment_mode === "cash" ? "cash" : "momo",
      momoConfirmed: o.payment_mode === "cash" || Boolean(confirmedMomoIds[o.id]),
      notes: o.notes,
      createdAt: o.created_at,
      status: statusOverrides[o.id] ?? (o.payment_mode === "momo" ? "awaiting_payment" : "placed"),
      source: "live_preview",
    }));

  const batchOrders = [...connectedVendorOrders, ...liveOrders];
  const activeBatchOrders = batchOrders.filter((o) => o.status !== "rejected");
  const ticketOrders = ticketOrderId
    ? activeBatchOrders.filter((o) => o.id === ticketOrderId)
    : activeBatchOrders;

  const filteredBatchOrders = batchOrders.filter((o) => {
    const matchesSearch =
      !orderQuery ||
      `${o.orderNumber} ${o.customerLabel} ${o.dropPoint ?? ""}`
        .toLowerCase()
        .includes(orderQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (orderFilter === "action") {
      return o.status === "placed" || o.status === "awaiting_payment";
    }
    if (orderFilter === "cooking") {
      return o.status === "accepted" || o.status === "preparing";
    }
    if (orderFilter === "ready") {
      return o.status === "ready" || o.status === "picked_up" || o.status === "at_gate";
    }
    if (orderFilter === "delivered") {
      return o.status === "delivered";
    }
    return true;
  });

  const prepCounts = new Map<string, { name: string; quantity: number }>();
  const dropCounts = new Map<string, number>();
  for (const order of activeBatchOrders) {
    const dropKey = order.dropPoint || PILOT_SITE;
    dropCounts.set(dropKey, (dropCounts.get(dropKey) ?? 0) + 1);
    for (const item of order.items) {
      const existing = prepCounts.get(item.id);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        prepCounts.set(item.id, { name: item.name, quantity: item.quantity });
      }
    }
  }

  const commissionStatement = vendorPortalData?.commissionStatement;
  const rateBps =
    mergedVendorRecord?.commissionBps ??
    commissionStatement?.commissionBps ??
    vendor?.commission_bps ??
    800;
  const weeklyOrdersCount = commissionStatement?.orderCount ?? 0;
  const batchFoodPesewas = activeBatchOrders.reduce(
    (total, order) => total + order.foodTotalPesewas,
    0,
  );
  const unlockHourGhana = vendorPortalData?.settings.eodWithdrawalUnlockHourGhana ?? 18;
  const vendorFinancials = computeVendorDashboardFinancials({
    orders: (vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId),
    commissionBps: rateBps,
    vendorId,
    unlockHourGhana,
  });
  const autoPayoutSchedule =
    vendorPortalData?.autoPayoutSchedule ??
    computeVendorAutoPayoutSchedule({
      frequency: vendorPortalData?.kitchenControls?.payoutFrequency ?? "daily",
      cycleAnchorIso: vendorPortalData?.kitchenControls?.payoutCycleAnchorIso ?? null,
      lastAutoPayoutPeriodKey: vendorPortalData?.kitchenControls?.lastAutoPayoutPeriodKey ?? null,
      unlockHourGhana,
    });
  const weeklyFoodPesewas = commissionStatement?.foodSubtotalPesewas ?? 0;
  const weeklyCommissionPesewas = commissionStatement?.amountDuePesewas ?? 0;
  const weeklyGrossCommissionPesewas =
    commissionStatement?.grossCommissionPesewas ?? weeklyCommissionPesewas;
  const weeklyDiscountOffsetPesewas = commissionStatement?.discountReimbursementPesewas ?? 0;
  const weeklySurplusCreditPesewas = commissionStatement?.vendorCreditSurplusPesewas ?? 0;
  const statementStatus = commissionStatement?.status ?? vendorSettlement?.status ?? "accruing";
  const isPaidStatement = statementStatus === "paid" || vendorSettlement?.status === "paid";
  const activePayoutMode: VendorPayoutMode =
    vendorPortalData?.payoutMode ?? mergedVendorRecord?.payoutMode ?? shopPayoutMode;
  const walletSummary = vendorPortalData?.walletSummary;
  const walletEntries = vendorPortalData?.walletEntries ?? [];
  const vendorPayouts = vendorPortalData?.payouts ?? [];
  const moolreBucketAll = vendorPortalData?.moolreWithdrawalBuckets?.all;
  // Single source of truth for Pending Payouts & Revenue across Orders and Payouts tabs:
  const walletAvailablePesewas = vendorFinancials.readyNowPesewas;
  const walletPendingPesewas =
    vendorFinancials.lockedUntilWindowPesewas + vendorFinancials.inEscrowPesewas;
  const totalPendingPayoutPesewas = vendorFinancials.totalPendingPayoutPesewas;
  const walletCommissionRetainedPesewas = vendorFinancials.commissionPesewas;
  const ratePct = Number((rateBps / 100).toFixed(2));
  const keepPct = Number((100 - ratePct).toFixed(2));
  const showWalletSection =
    activePayoutMode === "korapay_next_day" ||
    totalPendingPayoutPesewas > 0 ||
    vendorPayouts.length > 0;

  const openAndPrintA6Ticket = (singleOrderId: string) => {
    pendingPrintRef.current = true;
    setTicketOrderId(singleOrderId);
    setShowTicket(true);
  };

  const toggleOrderExpanded = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const handleEmailA6Ticket = async (recipientType: "vendor" | "customer", orderId: string) => {
    const targetOrder = activeBatchOrders.find((o) => o.id === orderId);
    if (!targetOrder) {
      toast.error("Select an order to email its A6 ticket.");
      return;
    }

    setEmailingTicketTo(recipientType);
    try {
      const res = await sendVendorA6TicketEmailFn({
        data: {
          vendorId,
          recipientType,
          orderId: targetOrder.id,
          fallbackOrders: [targetOrder].map((o) => ({
            orderNumber: o.orderNumber,
            customerLabel: o.customerLabel,
            dropPoint: o.dropPoint || PILOT_SITE,
            itemsSummary: o.items.map((i) => `${i.quantity}x ${i.name}`).join(", "),
            notes: o.notes,
            paymentSummary:
              o.paymentMode === "momo"
                ? o.momoConfirmed
                  ? "MoMo Paid"
                  : "MoMo Pending"
                : "Cash on delivery",
            foodTotalPesewas: o.foodTotalPesewas,
          })),
        },
      });
      if (res.sent) {
        toast.success(`A6 ticket emailed to ${res.to}.`);
      } else {
        toast.info(res.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not email A6 ticket.");
    } finally {
      setEmailingTicketTo(null);
    }
  };

  const handleMenuModeSwitch = async (nextMode: VendorMenuMode) => {
    setSavingMenuMode(true);
    setMenuMode(nextMode);
    setShopMenuMode(nextMode);
    setVendorMenuMode(vendorId, nextMode);
    try {
      const res = await updateVendorMenuScheduleFn({
        data: { vendorId, menuMode: nextMode },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      toast.success(
        nextMode === "daily"
          ? "One-time / Daily menu active — customers see Today's menu."
          : `Weekly menu active — customers only see dishes scheduled for ${getWeekdayLabel(todayKey)}.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update menu schedule.");
    } finally {
      setSavingMenuMode(false);
    }
  };

  const handleUploadNewDishPhoto = async (file: File) => {
    setUploadingNewImage(true);
    try {
      const prepared = await prepareLowDataWebpUpload(file, { maxDimension: 960, quality: 0.78 });
      const res = await uploadVendorDishImageFn({
        data: {
          vendorId,
          fileName: prepared.fileName,
          contentType: prepared.contentType,
          base64Data: prepared.base64Data,
        },
      });
      setNewItemImageUrl(res.imageUrl);
      setNewItemImageName(prepared.fileName);
      toast.success(
        res.storage === "supabase"
          ? "Dish photo converted to WebP and uploaded to Supabase."
          : "Dish photo converted to lightweight WebP.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not upload dish photo.");
    } finally {
      setUploadingNewImage(false);
    }
  };

  const handleReplaceDishPhoto = async (itemId: string, itemName: string, file: File) => {
    setUploadingDishImageId(itemId);
    try {
      const prepared = await prepareLowDataWebpUpload(file, { maxDimension: 960, quality: 0.78 });
      const uploaded = await uploadVendorDishImageFn({
        data: {
          vendorId,
          fileName: prepared.fileName,
          contentType: prepared.contentType,
          base64Data: prepared.base64Data,
        },
      });
      await updateVendorMenuItemFn({
        data: { itemId, imageKey: uploaded.imageUrl },
      });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(`Updated low-data WebP photo for ${itemName}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update dish photo.");
    } finally {
      setUploadingDishImageId(null);
    }
  };

  const updateOrderStatus = async (
    order: BatchOrder,
    next: WritableVendorOrderStatus,
    label: string,
  ) => {
    if (order.isCustomOrder && order.customQuoteStatus !== "approved" && next !== "rejected") {
      toast.error(
        order.customQuoteStatus === "quoted"
          ? "Wait for the customer to pay your price quote before accepting this custom order."
          : "Set item prices and wait for customer payment before accepting this custom order.",
      );
      return;
    }
    if (order.paymentProvider === "korapay" && !order.momoConfirmed && next !== "rejected") {
      toast.error("Wait for this customer's online payment to be verified before preparing it.");
      return;
    }
    const previousOverride = statusOverrides[order.id];
    setStatusOverrides((prev) => ({ ...prev, [order.id]: next }));
    if (order.source === "connected") {
      try {
        const mappedStatus: ConnectedOrderStatus = next === "rejected" ? "cancelled" : next;
        await updateVendorConnectedOrderFn({
          data: { orderId: order.id, status: mappedStatus },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
          queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        ]);
        setStatusOverrides((prev) => {
          if (!(order.id in prev)) return prev;
          const copy = { ...prev };
          delete copy[order.id];
          return copy;
        });
      } catch (err) {
        setStatusOverrides((prev) => {
          const copy = { ...prev };
          if (previousOverride === undefined) delete copy[order.id];
          else copy[order.id] = previousOverride;
          return copy;
        });
        toast.error(err instanceof Error ? err.message : "Could not sync kitchen status.");
        return;
      }
    }
    if (["accepted", "preparing", "ready", "rejected"].includes(next)) {
      void clearOrderAlertNow(order.orderNumber);
    }
    toast.success(label);
  };

  const confirmMomo = async (order: BatchOrder) => {
    if (order.isCustomOrder && order.customQuoteStatus !== "approved") {
      toast.error(
        order.customQuoteStatus === "quoted"
          ? "Wait for the customer to approve and pay your custom price quote first."
          : "Send the itemized price quote to the customer first.",
      );
      return;
    }
    if (order.paymentProvider === "korapay" || order.paymentProvider === "wallet") {
      toast.error("Online and wallet orders are verified automatically when payment settles.");
      return;
    }
    setConfirmedMomoIds((prev) => ({ ...prev, [order.id]: true }));
    setStatusOverrides((prev) => ({ ...prev, [order.id]: "accepted" }));
    if (order.source === "connected") {
      try {
        await updateVendorConnectedOrderFn({
          data: { orderId: order.id, status: "accepted", momoConfirmed: true },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        ]);
      } catch (err) {
        setConfirmedMomoIds((prev) => {
          const copy = { ...prev };
          delete copy[order.id];
          return copy;
        });
        toast.error(err instanceof Error ? err.message : "Could not sync MoMo confirmation.");
        return;
      }
    }
    void clearOrderAlertNow(order.orderNumber);
    toast.success(`MoMo confirmed for ${order.orderNumber} — moved to Accepted.`);
  };

  const confirmCourierCashSettled = async (order: BatchOrder) => {
    setSettledCashIds((prev) => ({ ...prev, [order.id]: true }));
    if (order.source === "connected") {
      try {
        await updateVendorConnectedOrderFn({
          data: { orderId: order.id, vendorCashSettled: true },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        ]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not confirm cash settlement.");
        return;
      }
    }
    toast.success(`Food cash settled for ${order.orderNumber}.`);
  };

  const toggleItemAvailability = async (itemId: string, nextAvailable: boolean, name: string) => {
    try {
      await updateVendorMenuItemFn({
        data: { itemId, available: nextAvailable },
      });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(`${name} is now ${nextAvailable ? "Available" : "Sold out"} to customers.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update dish availability.");
    }
  };

  const updateItemPrice = async (itemId: string, oldPricePesewas: number, name: string) => {
    const raw = (priceDrafts[itemId] ?? "").trim();
    const parsedCedis = Number(raw);
    if (!Number.isFinite(parsedCedis) || parsedCedis <= 0) {
      toast.error("Enter a valid shop price in cedis.");
      return;
    }
    const nextPesewas = Math.round(parsedCedis * 100);
    try {
      await updateVendorMenuItemFn({
        data: { itemId, pricePesewas: nextPesewas },
      });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      if (isPriceParityWarning(oldPricePesewas, nextPesewas)) {
        toast.warning(
          `Price updated to ${money(nextPesewas)} (>10% weekly jump). Parity warning sent to coordinator.`,
        );
      } else {
        toast.success(`${name} price updated to ${money(nextPesewas)}.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update dish price.");
    }
  };

  const handleSaveVendorShop = async () => {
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
      toast.error("Set a password of at least 8 characters to finish temporary access.");
      return;
    }
    if (!shopName.trim()) {
      toast.error("Enter your shop or kitchen name.");
      return;
    }
    if (!shopLocation.address.trim()) {
      toast.error("Select or enter your shop location.");
      return;
    }

    setSavingShop(true);
    try {
      const res = await saveAccountOnboardingFn({
        data: {
          fullName: fullName.trim() || undefined,
          phone,
          email: email.trim(),
          newPassword: password || undefined,
          vendorProfile: {
            shopName: shopName.trim(),
            shopDescription: shopDescription.trim(),
            cuisine: cuisine.trim(),
            momoNumber: momoNumber.trim(),
            momoAccountName: momoAccountName.trim(),
            momoNetwork,
            payoutMode: shopPayoutMode,
            menuMode: shopMenuMode,
            dailyCapacity: Number(dailyCapacity) || 40,
            openingHours: openingHours.trim(),
            ghanaCardId: ghanaCardId.trim(),
            hygieneCertNumber: hygieneCertNumber.trim(),
            hygieneCertExpiry,
            shopAddress: shopLocation.address,
            shopPlaceId: shopLocation.placeId,
            shopLat: shopLocation.lat,
            shopLng: shopLocation.lng,
            priceParityDeclared,
          },
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      setMenuMode(shopMenuMode);
      setVendorMenuMode(vendorId, shopMenuMode);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      setPassword("");
      setConfirmPassword("");
      if (res.welcomeEmail?.sent) {
        toast.success(`Vendor shop saved & welcome email sent to ${res.welcomeEmail.to}.`);
      } else if (res.welcomeEmail?.attempted && !res.welcomeEmail.sent) {
        toast.warning(res.welcomeEmail.message);
      } else {
        toast.success("Vendor shop profile, email, password, and shop location saved.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save vendor profile.");
    } finally {
      setSavingShop(false);
    }
  };

  const serverConfirmedSurveyIncomplete =
    vendorPortalData?.authenticated === true &&
    vendorPortalData?.viewerRole === "vendor" &&
    vendorPortalData.techSurveyCompletedAt === null;
  const needsTechSurvey = Boolean(
    isSignedInVendor &&
    serverConfirmedSurveyIncomplete &&
    !account.vendorProfile?.techSurveyCompletedAt &&
    !localSurveyDone,
  );
  const currentDashboardMode: "simple" | "full" =
    vendorPortalData?.dashboardMode ?? account.vendorProfile?.dashboardMode ?? "full";
  const previewOrdersAsConnected: ConnectedOrder[] = liveOrders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    vendorId: o.vendorId,
    vendorName: kitchenTitle,
    customerName: o.customerLabel,
    customerPhone: "",
    deliveryType: "handover_point",
    handoverPointId: null,
    dropPoint: o.dropPoint || PILOT_SITE,
    officeAddress: "",
    deliveryContactPhone: "",
    items: o.items,
    foodTotalPesewas: o.foodTotalPesewas,
    deliveryFeePesewas: 0,
    paymentMode: o.paymentMode,
    momoConfirmed: o.momoConfirmed,
    vendorCashSettled: Boolean(o.vendorCashSettled),
    status: (o.status === "rejected" ? "cancelled" : o.status) as ConnectedOrderStatus,
    notes: o.notes ?? "",
    handoverCode: "",
    assignedCourierId: null,
    assignedCourierName: null,
    assignedCourierPhone: null,
    failedHandoverAttempts: 0,
    createdAt: "",
  }));
  const mergedOrdersForSimple = mergeVendorOrdersForSimpleView({
    connectedOrders: vendorPortalData?.orders ?? [],
    livePreviewOrders: previewOrdersAsConnected,
    vendorId,
    accountId: account.id,
    statusOverrides,
    confirmedMomoIds,
    settledCashIds,
  });
  const simpleSummary = computeVendorSimpleSummary({
    orders: mergedOrdersForSimple,
    walletSummary,
    walletEntries,
    commissionStatement,
  });

  const handleSaveTechSurvey = async (score: number) => {
    setSavingSurvey(true);
    const queryKey = ["vendor-portal-data", vendorId || "guest"] as const;
    try {
      const res = await saveVendorTechSurveyFn({ data: { score, vendorId } });
      setLocalSurveyDone(true);
      try {
        if (vendorId && typeof window !== "undefined") {
          window.localStorage.setItem(`chopify_vendor_tech_survey_done:${vendorId}`, "1");
        }
      } catch {
        // Ignore storage errors
      }
      const prev = queryClient.getQueryData<typeof vendorPortalData>(queryKey);
      if (prev) {
        queryClient.setQueryData(queryKey, {
          ...prev,
          techExperienceScore: res.techExperienceScore,
          dashboardMode: res.dashboardMode,
          techSurveyCompletedAt: res.techSurveyCompletedAt,
        });
      }
      if (res.account) {
        updateAccountProfile(res.account);
      } else if (account.vendorProfile) {
        updateAccountProfile({
          ...account,
          vendorProfile: {
            ...account.vendorProfile,
            techExperienceScore: res.techExperienceScore,
            dashboardMode: res.dashboardMode,
            techSurveyCompletedAt: res.techSurveyCompletedAt,
          },
        });
      }
      await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      toast.success(
        res.dashboardMode === "simple"
          ? "Simple View enabled — big, clear buttons for orders and money."
          : "Full View enabled — you can switch to Simple View anytime.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save survey response.");
    } finally {
      setSavingSurvey(false);
    }
  };

  const handleSwitchDashboardMode = async (mode: "simple" | "full") => {
    const queryKey = ["vendor-portal-data", vendorId || "guest"] as const;
    await queryClient.cancelQueries({ queryKey: ["vendor-portal-data"] });
    const prev = queryClient.getQueryData<typeof vendorPortalData>(queryKey);
    setSwitchingDashboardMode(true);
    if (mode === "simple") {
      setTab("orders");
    }
    if (prev) {
      queryClient.setQueryData(queryKey, { ...prev, dashboardMode: mode });
    }
    try {
      const res = await setVendorDashboardModeFn({ data: { mode, vendorId } });
      setLocalSurveyDone(true);
      try {
        if (vendorId && typeof window !== "undefined") {
          window.localStorage.setItem(`chopify_vendor_tech_survey_done:${vendorId}`, "1");
        }
      } catch {
        // Ignore storage errors
      }
      if (res.account) {
        updateAccountProfile(res.account);
      }
      await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      await refetchVendorPortal();
      toast.success(mode === "simple" ? "Switched to Simple View." : "Switched to Full View.");
    } catch (err) {
      if (prev) {
        queryClient.setQueryData(queryKey, prev);
      }
      toast.error(err instanceof Error ? err.message : "Could not change dashboard view.");
    } finally {
      setSwitchingDashboardMode(false);
    }
  };

  if (
    isSignedInVendor &&
    vendorPortalData?.authenticated &&
    currentDashboardMode === "simple" &&
    !needsTechSurvey
  ) {
    return (
      <div className="simple-page dashboard-page dashboard-vendor cg-vendor-shell">
        <div className="cg-vendor-body">
          <VendorSimpleDashboard
            vendorName={kitchenTitle}
            summary={simpleSummary}
            rateBps={rateBps}
            busyOrderId={busySimpleOrderId}
            isLoading={showInitialVendorBlur}
            isFetching={vendorPortalFetching}
            switchingMode={switchingDashboardMode}
            onRefresh={() => {
              void refetchVendorPortal();
            }}
            onAcceptOrder={async (order) => {
              setBusySimpleOrderId(order.id);
              try {
                await updateVendorConnectedOrderFn({
                  data: {
                    orderId: order.id,
                    status: "accepted",
                    ...(order.paymentMode === "momo" && order.paymentProvider !== "korapay"
                      ? { momoConfirmed: true }
                      : {}),
                  },
                });
                void clearOrderAlertNow(order.orderNumber);
                await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                toast.success(`${order.orderNumber} accepted!`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not accept order.");
              } finally {
                setBusySimpleOrderId(null);
              }
            }}
            onMarkReady={async (order) => {
              setBusySimpleOrderId(order.id);
              try {
                await updateVendorConnectedOrderFn({
                  data: { orderId: order.id, status: "ready" },
                });
                await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                toast.success(`${order.orderNumber} marked ready — couriers alerted!`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not mark order ready.");
              } finally {
                setBusySimpleOrderId(null);
              }
            }}
            onSwitchToFull={() => void handleSwitchDashboardMode("full")}
          />
          <div className="mx-auto max-w-2xl space-y-4 pb-12">
            <VendorKitchenControlBar
              controls={
                vendorPortalData?.kitchenControls ?? {
                  prepMinutes: 25,
                  ordersPaused: false,
                  maxPlatesPerBatch: null,
                  soldOutItemIds: [],
                  cutoffReminderMinutes: 15,
                }
              }
              orders={(vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId)}
              cutoffLabel={vendorPortalData?.settings.cutoffLabel || "10:30 AM"}
              onMutated={() =>
                void queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] })
              }
            />
            <VendorKitchenPrepTicketCard
              vendorName={kitchenTitle}
              orders={(vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId)}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <DataLoadGate loading={showInitialVendorBlur} label="Loading kitchen orders & menu…">
      <div className="simple-page dashboard-page dashboard-vendor cg-vendor-shell">
        <VendorTechSurveyModal
          open={needsTechSurvey}
          submitting={savingSurvey}
          onSubmit={(score) => void handleSaveTechSurvey(score)}
        />
        {tab !== "statements" && (
          <VendorCurvedHeader
            kitchenTitle={kitchenTitle}
            ownerName={account.fullName}
            verified={vendorIsActive}
            isPending={vendorIsPending}
            cuisineLabel={account.vendorProfile?.cuisine || vendor?.cuisine}
            slotLabel={vendorPortalData?.settings.handoverLabel ?? SLOT_HANDOVER_LABEL}
            ratingAverage={vendorPortalData?.ratingAverage ?? null}
            ratingCount={vendorPortalData?.ratingCount ?? 0}
            soundEnabled={soundEnabled}
            onToggleSound={() => void toggleSound()}
            togglingKitchen={actionLock.isBusy("vendor-toggle-open")}
            onToggleKitchen={() => {
              if (vendorIsPending) {
                toast.info(
                  "Your kitchen is awaiting Admin approval before going live to customers.",
                );
                return;
              }
              void actionLock.runLocked("vendor-toggle-open", async () => {
                try {
                  const res = await toggleVendorOwnOpenStatusFn({
                    data: { vendorId, active: !vendorIsActive },
                  });
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                    queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
                    queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                  ]);
                  toast.success(
                    res.status === "active"
                      ? "Kitchen is now OPEN to customers."
                      : "Kitchen paused for today's slot.",
                  );
                } catch (err) {
                  toast.error(
                    reportAndFormatError(
                      "vendor.toggle-kitchen",
                      err,
                      "We couldn't update your kitchen status right now. Please try again.",
                      "general",
                    ),
                  );
                }
              });
            }}
            walletDisplayPesewas={totalPendingPayoutPesewas}
            walletLabel={walletAvailablePesewas > 0 ? "Pending payouts · Ready" : "Pending payouts"}
            pendingOrdersCount={
              batchOrders.filter((o) => o.status === "placed" || o.status === "awaiting_payment")
                .length
            }
            searchQuery={orderQuery}
            onSearchChange={setOrderQuery}
            showSearch={tab === "orders"}
            onOpenWallet={() => setTab("statements")}
            onOpenOrders={() => setTab("orders")}
            onOpenSupport={() => openSupportModal("vendor")}
            onOpenProfile={() => setTab("profile")}
            activeTabLabel={
              tab === "orders"
                ? "Live Orders"
                : tab === "menu"
                  ? "Shop & Menu"
                  : tab === "profile"
                    ? "Settings"
                    : "Audit Trail"
            }
          />
        )}

        <div className="cg-vendor-body space-y-4">
          {vendorPortalError && !vendorPortalData && (
            <div className="cg-vendor-alert-banner flex-wrap justify-between gap-3" role="alert">
              <div className="flex items-center gap-2">
                <AlertCircle size={16} className="shrink-0" />
                <strong>
                  Could not refresh kitchen data.
                  {vendorPortalErrorObj instanceof Error && vendorPortalErrorObj.message
                    ? ` ${vendorPortalErrorObj.message}`
                    : ""}
                </strong>
              </div>
              <button
                type="button"
                className="cg-vendor-cta-sm shrink-0"
                onClick={() => void refetchVendorPortal()}
              >
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          )}

          {vendorPortalData?.rejectionReason && (
            <div
              className="rounded-2xl border border-red-300 bg-red-50/90 p-3.5 text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
              role="alert"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
                <div className="min-w-0 flex-1 space-y-1">
                  <strong className="block text-xs font-extrabold uppercase tracking-wide">
                    Registration requires attention
                  </strong>
                  <p className="text-xs leading-relaxed">
                    <span className="font-semibold">Reason from Admin:</span>{" "}
                    {vendorPortalData.rejectionReason}
                  </p>
                  <p className="text-[11px] opacity-85">
                    Update your details in Settings or contact Chopify Support so your kitchen can
                    be approved.
                  </p>
                </div>
              </div>
            </div>
          )}

          {vendorIsPending && !vendorPortalData?.rejectionReason && (
            <div className="cg-vendor-alert-banner" role="status">
              <ShieldCheck size={16} className="shrink-0" />
              <strong>Pending Admin approval — your kitchen is not public yet</strong>
            </div>
          )}

          {audioBlockedNotice && soundEnabled && (
            <div className="cg-vendor-alert-banner flex-wrap justify-between gap-3">
              <strong>Enable loud looping kitchen order alarm</strong>
              <button
                type="button"
                className="cg-vendor-cta-sm shrink-0"
                onClick={() => void unlockAudioAndRing()}
              >
                <Volume2 size={15} /> Enable sound
              </button>
            </div>
          )}

          {isIncompleteVendor && (
            <div className="cg-vendor-alert-banner">
              <AlertCircle size={16} className="shrink-0" />
              <strong>Temporary vendor access — finish your shop &amp; location setup</strong>
            </div>
          )}

          {tab === "orders" && showTicket && ticketOrders.length > 0 && (
            <section
              id="printable-a6-ticket"
              className="a6-ticket-card rounded-2xl border border-border bg-card/95 p-4 space-y-3"
              aria-label="Kitchen thermal receipt preview"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div>
                  <strong className="text-sm font-extrabold text-foreground">
                    Kitchen Receipt Preview
                  </strong>
                  <p className="text-[11px] text-muted-foreground">
                    Thermal paper format · {ticketOrders.length}{" "}
                    {ticketOrders.length === 1 ? "order" : "orders"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="primary-button !min-h-[34px] !py-1.5 !px-3 text-xs"
                    onClick={() => window.print()}
                  >
                    <Printer size={13} /> Print receipt
                  </button>
                  <button
                    type="button"
                    className="outline-button !min-h-[34px] !py-1.5 !px-3 text-xs"
                    onClick={() => {
                      setShowTicket(false);
                      setTicketOrderId(null);
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
              <ThermalKitchenReceipt
                kitchenName={kitchenTitle}
                slotLabel={`Handover ${SLOT_HANDOVER_LABEL} · Cut-off ${SLOT_CUTOFF_LABEL}`}
                orders={ticketOrders.map((o) => ({
                  id: o.id,
                  orderNumber: o.orderNumber,
                  customerLabel: o.customerLabel,
                  dropPoint: o.dropPoint || PILOT_SITE,
                  items: o.items,
                  foodTotalPesewas: o.foodTotalPesewas,
                  notes: o.notes,
                  paymentMode: o.paymentMode,
                  momoConfirmed: o.momoConfirmed,
                  vendorCashSettled: o.vendorCashSettled,
                  createdAt: o.createdAt,
                }))}
              />
            </section>
          )}

          {tab === "profile" ? (
            <div className="space-y-4">
              <VendorSettingsHub
                vendorId={vendorId}
                isPending={vendorIsPending}
                controls={
                  vendorPortalData?.kitchenControls ?? {
                    prepMinutes: 25,
                    ordersPaused: false,
                    maxPlatesPerBatch: null,
                    soldOutItemIds: [],
                    cutoffReminderMinutes: 15,
                  }
                }
                openingHours={openingHours}
                onOpeningHoursChange={setOpeningHours}
                momoNumber={momoNumber || vendorMomo}
                momoNetwork={momoNetwork}
                momoAccountName={momoAccountName}
                payoutModeLabel={
                  activePayoutMode === "instant_momo" ? "Instant MoMo" : "Auto-Verified"
                }
                commissionBps={rateBps}
                dashboardMode={vendorPortalData?.dashboardMode === "simple" ? "simple" : "full"}
                switchingDashboardMode={switchingDashboardMode}
                onSwitchDashboardMode={(mode) => void handleSwitchDashboardMode(mode)}
                soundEnabled={soundEnabled}
                onToggleSound={() => void toggleSound()}
                onTestChime={() => void testChime()}
                wakeLockSupported={wakeLockSupported}
                keepAwake={keepAwake}
                wakeLockActive={wakeLockActive}
                onToggleKeepAwake={toggleKeepAwake}
                ghanaCardId={ghanaCardId}
                hygieneCertNumber={hygieneCertNumber}
                hygieneCertExpiry={hygieneCertExpiry}
                onOpenPayouts={() => setTab("statements")}
                onOpenSupport={() => openSupportModal("vendor")}
                shopLocation={shopLocation}
                onShopLocationChange={setShopLocation}
                onSaveShopLocation={handleSaveVendorShop}
                onMutated={() =>
                  void queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] })
                }
              />

              <section className="checkout-section space-y-5">
                <div className="section-heading">
                  <h2>
                    <Store size={18} className="inline mr-2 text-primary" />
                    Shop details, location &amp; MoMo
                  </h2>
                  <span className="subtle-tag">
                    {vendorIsPending
                      ? "PENDING APPROVAL"
                      : account.profileCompleted
                        ? "ACTIVE KITCHEN"
                        : "ONBOARDING SETUP"}
                  </span>
                </div>

                <VendorOnboardingWizard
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
                  shopName={shopName}
                  setShopName={setShopName}
                  cuisine={cuisine}
                  setCuisine={setCuisine}
                  shopDescription={shopDescription}
                  setShopDescription={setShopDescription}
                  shopMenuMode={shopMenuMode}
                  setShopMenuMode={setShopMenuMode}
                  dailyCapacity={dailyCapacity}
                  setDailyCapacity={setDailyCapacity}
                  openingHours={openingHours}
                  setOpeningHours={setOpeningHours}
                  momoNumber={momoNumber}
                  setMomoNumber={setMomoNumber}
                  momoAccountName={momoAccountName}
                  setMomoAccountName={setMomoAccountName}
                  momoNetwork={momoNetwork}
                  onMomoNetworkChange={(next) => {
                    setMomoNetwork(next);
                    if (next) setWithdrawNetwork(next);
                  }}
                  shopPayoutMode={shopPayoutMode}
                  setShopPayoutMode={setShopPayoutMode}
                  ghanaCardId={ghanaCardId}
                  setGhanaCardId={setGhanaCardId}
                  hygieneCertNumber={hygieneCertNumber}
                  setHygieneCertNumber={setHygieneCertNumber}
                  hygieneCertExpiry={hygieneCertExpiry}
                  setHygieneCertExpiry={setHygieneCertExpiry}
                  shopLocation={shopLocation}
                  setShopLocation={setShopLocation}
                  priceParityDeclared={priceParityDeclared}
                  setPriceParityDeclared={setPriceParityDeclared}
                  savingShop={savingShop}
                  isVerified={Boolean(account.profileCompleted && !vendorIsPending)}
                  onSave={handleSaveVendorShop}
                />
              </section>

              <AccountPasswordPanel />
              <AccountDevicesPanel />
            </div>
          ) : tab === "orders" ? (
            <div className="space-y-4">
              <VendorKitchenControlBar
                controls={
                  vendorPortalData?.kitchenControls ?? {
                    prepMinutes: 25,
                    ordersPaused: false,
                    maxPlatesPerBatch: null,
                    soldOutItemIds: [],
                    cutoffReminderMinutes: 15,
                  }
                }
                orders={(vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId)}
                cutoffLabel={vendorPortalData?.settings.cutoffLabel || "10:30 AM"}
                onMutated={() =>
                  void queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] })
                }
              />
              <VendorKitchenPrepTicketCard
                vendorName={kitchenTitle}
                orders={(vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId)}
              />
              <VendorQuickControlBar
                isKitchenOpen={vendorIsActive}
                togglingKitchen={togglingKitchenQuick}
                onToggleKitchenOpen={async () => {
                  if (vendorIsPending) {
                    toast.info("Your kitchen is awaiting Admin approval before going live.");
                    return;
                  }
                  setTogglingKitchenQuick(true);
                  try {
                    const res = await toggleVendorOwnOpenStatusFn({
                      data: { vendorId, active: !vendorIsActive },
                    });
                    await Promise.all([
                      queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                      queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
                      queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                    ]);
                    toast.success(
                      res.status === "active"
                        ? "Kitchen resumed and open to customers."
                        : "Kitchen paused for incoming orders.",
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not toggle kitchen.");
                  } finally {
                    setTogglingKitchenQuick(false);
                  }
                }}
                kdsMode={kdsMode}
                onToggleKdsMode={() => setKdsMode((prev) => !prev)}
                menuItems={vendorItems}
                togglingItemId={togglingQuickItemId}
                onToggleDishAvailability={async (item) => {
                  setTogglingQuickItemId(item.id);
                  try {
                    await toggleItemAvailability(item.id, !item.available, item.name);
                    await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                  } finally {
                    setTogglingQuickItemId(null);
                  }
                }}
              />

              {kdsMode && (
                <VendorKdsBoard
                  orders={vendorPortalData?.orders ?? []}
                  busyOrderId={kdsBusyOrderId}
                  onAdvanceStatus={async (orderId, nextStatus) => {
                    setKdsBusyOrderId(orderId);
                    try {
                      await updateVendorConnectedOrderFn({
                        data: { orderId, status: nextStatus },
                      });
                      await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                      toast.success(
                        nextStatus === "ready"
                          ? "Order marked Ready for courier pickup!"
                          : "Order moved to Preparing.",
                      );
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not update order.");
                    } finally {
                      setKdsBusyOrderId(null);
                    }
                  }}
                />
              )}

              <section
                className="cg-vendor-card space-y-3"
                aria-label="Kitchen performance summary"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                      <ReceiptText size={16} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-extrabold text-foreground">
                        Kitchen overview &amp; payouts
                      </h2>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {vendorPortalData?.settings.handoverLabel ?? SLOT_HANDOVER_LABEL} · Keep{" "}
                        {keepPct}% ({ratePct}% fee)
                      </p>
                    </div>
                  </div>
                  <span className="cutoff-pill">
                    <Clock3 size={13} />
                    {countdown.label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="cg-vendor-stat-tile">
                    <span className="block text-[10.5px] font-semibold text-muted-foreground">
                      Orders · Plates
                    </span>
                    <strong className="mt-0.5 block text-lg font-extrabold text-foreground tabular-nums">
                      {activeBatchOrders.length}{" "}
                      <span className="text-xs font-bold text-muted-foreground">
                        ({[...prepCounts.values()].reduce((s, x) => s + x.quantity, 0)} pl)
                      </span>
                    </strong>
                  </div>
                  <div className="cg-vendor-stat-tile">
                    <span className="block text-[10.5px] font-semibold text-muted-foreground">
                      Gross Sales
                    </span>
                    <strong className="mt-0.5 block text-lg font-extrabold text-foreground tabular-nums">
                      {money(
                        vendorFinancials.grossRevenuePesewas > 0
                          ? vendorFinancials.grossRevenuePesewas
                          : batchFoodPesewas,
                      )}
                    </strong>
                  </div>
                  <div className="cg-vendor-stat-tile">
                    <span className="block text-[10.5px] font-semibold text-muted-foreground">
                      Net Revenue ({keepPct}%)
                    </span>
                    <strong className="mt-0.5 block text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {money(vendorFinancials.netRevenuePesewas)}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("statements")}
                    className="cg-vendor-stat-tile text-left transition hover:border-primary/50"
                  >
                    <span className="block text-[10.5px] font-semibold text-muted-foreground">
                      Pending Payouts
                    </span>
                    <strong className="mt-0.5 block text-lg font-extrabold text-primary tabular-nums">
                      {money(totalPendingPayoutPesewas)}
                    </strong>
                  </button>
                </div>
              </section>

              <section className="checkout-section batch-section-band">
                <div className="section-heading">
                  <h2>
                    <ChefHat size={18} className="inline mr-2 text-primary" />
                    Item prep &amp; drop-bag labelling summary
                  </h2>
                  <span className="subtle-tag">SINGLE BATCH PREP</span>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="min-w-0 overflow-x-auto">
                    <h3 className="text-xs font-semibold mb-2">Dishes to cook</h3>
                    {prepCounts.size === 0 ? (
                      <p className="muted small">No active dishes in this batch yet.</p>
                    ) : (
                      <table className="ops-table">
                        <thead>
                          <tr>
                            <th>Dish</th>
                            <th>Qty</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...prepCounts.entries()].map(([id, entry]) => (
                            <tr key={id}>
                              <td>{entry.name}</td>
                              <td>
                                <strong className="tabular-nums">{entry.quantity}</strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div className="min-w-0 overflow-x-auto">
                    <h3 className="text-xs font-semibold mb-2">Drop points to label bags</h3>
                    {dropCounts.size === 0 ? (
                      <p className="muted small">No drop bags yet.</p>
                    ) : (
                      <table className="ops-table">
                        <thead>
                          <tr>
                            <th>Handover / Office</th>
                            <th>Orders</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...dropCounts.entries()].map(([drop, count]) => (
                            <tr key={drop}>
                              <td className="text-xs">{drop}</td>
                              <td>
                                <strong className="tabular-nums">{count}</strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </section>

              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 pt-2">
                <div>
                  <h2 className="text-base font-extrabold tracking-tight text-foreground">
                    Incoming orders
                  </h2>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {filteredBatchOrders.length} shown · {activeBatchOrders.length} active
                  </p>
                </div>
                <button
                  type="button"
                  className="outline-button min-h-[36px] px-3 text-xs shrink-0"
                  disabled={filteredBatchOrders.length === 0}
                  onClick={() => {
                    const csv = buildCsvDocument(
                      VENDOR_FILTERED_ORDERS_CSV_HEADERS,
                      buildVendorFilteredOrdersCsvRows(filteredBatchOrders),
                    );
                    const dateStamp = new Date().toISOString().slice(0, 10);
                    downloadCsvFile(`chopify-orders-${orderFilter}-${dateStamp}.csv`, csv);
                    toast.success(
                      `Exported ${filteredBatchOrders.length} filtered order${filteredBatchOrders.length === 1 ? "" : "s"} to CSV.`,
                    );
                  }}
                >
                  <Download size={13} /> Export CSV
                </button>
              </div>

              <div
                className="cg-vendor-filter-row"
                role="tablist"
                aria-label="Filter incoming orders"
              >
                {(
                  [
                    { id: "all" as const, label: "All", count: batchOrders.length },
                    {
                      id: "action" as const,
                      label: "Action",
                      count: batchOrders.filter(
                        (o) => o.status === "placed" || o.status === "awaiting_payment",
                      ).length,
                    },
                    {
                      id: "cooking" as const,
                      label: "Cooking",
                      count: batchOrders.filter(
                        (o) => o.status === "accepted" || o.status === "preparing",
                      ).length,
                    },
                    {
                      id: "ready" as const,
                      label: "Ready",
                      count: batchOrders.filter(
                        (o) =>
                          o.status === "ready" ||
                          o.status === "picked_up" ||
                          o.status === "at_gate",
                      ).length,
                    },
                    {
                      id: "delivered" as const,
                      label: "Done",
                      count: batchOrders.filter((o) => o.status === "delivered").length,
                    },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={orderFilter === chip.id}
                    className={`cg-vendor-filter-btn ${orderFilter === chip.id ? "active" : ""}`}
                    onClick={() => setOrderFilter(chip.id)}
                  >
                    <span>{chip.label}</span>
                    <span className="tabular-nums opacity-80">{chip.count}</span>
                  </button>
                ))}
              </div>

              {filteredBatchOrders.length === 0 ? (
                <div className="cg-vendor-card text-center py-8 space-y-1.5">
                  <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary text-primary">
                    <ChefHat size={20} />
                  </span>
                  <p className="text-sm font-bold text-foreground">No orders in this view yet</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredBatchOrders.map((order) => {
                    const isExpanded = Boolean(expandedOrderIds[order.id]);
                    const customerShort =
                      order.customerLabel.split(" · ")[0] || order.customerLabel;
                    const totalItems = order.items.reduce((sum, item) => sum + item.quantity, 0);
                    const firstDish = order.items[0]
                      ? `${order.items[0].quantity}× ${order.items[0].name}${
                          order.items.length > 1 ? ` +${order.items.length - 1} more` : ""
                        }`
                      : "Lunch order";
                    const statusTone =
                      order.status === "delivered" ||
                      order.status === "ready" ||
                      order.status === "picked_up" ||
                      order.status === "at_gate"
                        ? "tone-ready"
                        : order.status === "accepted" || order.status === "preparing"
                          ? "tone-cooking"
                          : order.status === "rejected"
                            ? "tone-danger"
                            : "tone-action";
                    const avatarTone =
                      order.status === "delivered"
                        ? "is-done"
                        : order.status === "ready" ||
                            order.status === "picked_up" ||
                            order.status === "at_gate"
                          ? "is-ready"
                          : order.status === "accepted" || order.status === "preparing"
                            ? "is-cooking"
                            : "is-new";
                    const courierRatingCount = order.assignedCourierRatingCount ?? 0;

                    return (
                      <article className="cg-vendor-order-card" key={order.id}>
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleOrderExpanded(order.id)}
                          className="w-full text-left space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`cg-vendor-order-avatar ${avatarTone}`}>
                                {order.status === "delivered" ? (
                                  <CheckCircle2 size={18} />
                                ) : (
                                  <ChefHat size={18} />
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <strong className="truncate text-[13px] font-extrabold text-foreground tabular-nums">
                                    ID: {order.orderNumber}
                                  </strong>
                                  <span
                                    className={`status-pill !py-0.5 !px-2 !text-[10px] ${statusTone}`}
                                  >
                                    {order.status === "awaiting_payment" && (
                                      <AlertCircle size={10} />
                                    )}
                                    {order.status.replaceAll("_", " ").toUpperCase()}
                                  </span>
                                </div>
                                <p className="truncate text-xs font-medium text-muted-foreground mt-0.5">
                                  {customerShort} · {firstDish} ({totalItems}{" "}
                                  {totalItems === 1 ? "pack" : "packs"})
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-col items-end">
                              <strong className="text-xs font-extrabold text-foreground tabular-nums">
                                {money(order.foodTotalPesewas)}
                              </strong>
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-muted-foreground mt-0.5">
                                {order.paymentMode === "momo"
                                  ? order.momoConfirmed
                                    ? "Paid"
                                    : "MoMo"
                                  : "Cash"}
                                <ChevronDown
                                  size={13}
                                  className={`transition-transform duration-150 ${isExpanded ? "rotate-180" : ""}`}
                                />
                              </span>
                            </div>
                          </div>

                          <VendorOrderStageTrack
                            status={order.status}
                            dropPoint={order.dropPoint}
                          />
                        </button>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          {order.paymentMode === "momo" &&
                          order.paymentProvider !== "korapay" &&
                          !order.momoConfirmed &&
                          (order.customerMarkedPaidAt || order.momoPaymentReference) ? (
                            <span className="text-[11px] font-bold text-primary">
                              Customer marked paid
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              Tap card for actions
                            </span>
                          )}
                          {order.status !== "rejected" && (
                            <button
                              type="button"
                              className="outline-button !min-h-[32px] !py-1 !px-2.5 !text-xs"
                              aria-label={`Print ticket for ${order.orderNumber}`}
                              title="Print A6 ticket"
                              onClick={() => openAndPrintA6Ticket(order.id)}
                            >
                              <Printer size={13} />
                              Print ticket
                            </button>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="ops-order-details-body">
                            <p className="small">
                              <strong>Customer:</strong> {order.customerLabel}
                            </p>
                            <p className="small">
                              <strong>Items:</strong>{" "}
                              {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} · Food{" "}
                              <strong className="tabular-nums">
                                {money(order.foodTotalPesewas)}
                              </strong>
                            </p>
                            {order.dropPoint && (
                              <p className="small muted">Delivery destination: {order.dropPoint}</p>
                            )}

                            {order.assignedCourierName && (
                              <p className="small flex flex-wrap items-center gap-2">
                                {order.assignedCourierPhotoUrl ? (
                                  <img
                                    src={order.assignedCourierPhotoUrl}
                                    alt={order.assignedCourierName}
                                    className="h-7 w-7 shrink-0 rounded-full object-cover border border-border"
                                  />
                                ) : (
                                  <Bike size={14} className="text-primary" />
                                )}
                                <span>
                                  Courier: <strong>{order.assignedCourierName}</strong>
                                  {courierRatingCount > 0 &&
                                    order.assignedCourierRating != null && (
                                      <span className="courier-rating-inline ml-1.5 tabular-nums">
                                        <Star size={12} fill="currentColor" />
                                        {order.assignedCourierRating.toFixed(1)} (
                                        {courierRatingCount})
                                      </span>
                                    )}
                                  {order.assignedCourierPhone && (
                                    <>
                                      {" · "}
                                      <a
                                        href={`tel:${order.assignedCourierPhone}`}
                                        className="inline-flex items-center gap-1 underline"
                                      >
                                        <Phone size={12} /> {order.assignedCourierPhone}
                                      </a>
                                    </>
                                  )}
                                </span>
                              </p>
                            )}

                            {order.notes && <p className="small">Kitchen note: “{order.notes}”</p>}

                            <p className="small">
                              {order.paymentMode === "momo" ? (
                                order.paymentProvider === "korapay" ||
                                order.paymentProvider === "wallet" ? (
                                  <>
                                    <ShieldCheck size={14} className="inline mr-1 text-primary" />
                                    <strong>
                                      {order.paymentProvider === "wallet"
                                        ? "Chopify Wallet"
                                        : "Verified checkout"}
                                    </strong>{" "}
                                    ·{" "}
                                    {order.momoConfirmed
                                      ? order.vendorNetPesewas != null
                                        ? order.vendorPayoutStatus === "paid" ||
                                          order.vendorPayoutStatus === "processing"
                                          ? `Verified · Net ${money(order.vendorNetPesewas)} sent to your MoMo${order.vendorPayoutDestination ? ` (${order.vendorPayoutDestination})` : ""} (${money(order.commissionPesewas ?? 0)} commission retained; fees borne by Chopify)`
                                          : order.settlesAt &&
                                              order.korapayPaidAt &&
                                              order.settlesAt <= order.korapayPaidAt
                                            ? `Verified · Net ${money(order.vendorNetPesewas)} available in your Kitchen Wallet (${money(order.commissionPesewas ?? 0)} commission retained; fees borne by Chopify)`
                                            : `Verified · Net ${money(order.vendorNetPesewas)} credited to your Kitchen Wallet (${money(order.commissionPesewas ?? 0)} commission retained; fees borne by Chopify)`
                                        : "Food verified & settled via Chopify"
                                      : "Awaiting verified customer payment"}
                                    {order.korapayReference ? (
                                      <span className="muted"> (ref {order.korapayReference})</span>
                                    ) : null}
                                    {!order.momoConfirmed && order.korapayReference && (
                                      <button
                                        type="button"
                                        className="outline-button ml-2 inline-flex min-h-[30px] items-center gap-1 px-2.5 py-1 text-xs"
                                        disabled={verifyingMoolreOrderId === order.id}
                                        onClick={async () => {
                                          setVerifyingMoolreOrderId(order.id);
                                          try {
                                            const res = await checkKorapayOrderPaymentStatusFn({
                                              data: {
                                                orderId: order.id,
                                                ...(order.korapayReference
                                                  ? { reference: order.korapayReference }
                                                  : {}),
                                              },
                                            });
                                            if (res.settled) {
                                              toast.success(
                                                res.message ||
                                                  "Payment verified and credited to your Kitchen Wallet!",
                                              );
                                              await Promise.all([
                                                queryClient.invalidateQueries({
                                                  queryKey: ["vendor-portal-data"],
                                                }),
                                                queryClient.invalidateQueries({
                                                  queryKey: ["connected-orders"],
                                                }),
                                                queryClient.invalidateQueries({
                                                  queryKey: ["admin-dashboard-data"],
                                                }),
                                              ]);
                                            } else {
                                              toast.info(
                                                res.message ||
                                                  "This payment has not been confirmed yet.",
                                              );
                                            }
                                          } catch (err) {
                                            toast.error(
                                              err instanceof Error
                                                ? err.message
                                                : "Could not verify payment yet.",
                                            );
                                          } finally {
                                            setVerifyingMoolreOrderId(null);
                                          }
                                        }}
                                      >
                                        <RefreshCw
                                          size={12}
                                          className={
                                            verifyingMoolreOrderId === order.id
                                              ? "animate-spin"
                                              : ""
                                          }
                                        />
                                        {verifyingMoolreOrderId === order.id
                                          ? "Checking payment…"
                                          : "Verify payment"}
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <Smartphone size={14} className="inline mr-1" />
                                    Direct MoMo to vendor{" "}
                                    {order.momoConfirmed ? (
                                      "· Payment confirmed"
                                    ) : order.customerMarkedPaidAt || order.momoPaymentReference ? (
                                      <>
                                        · <strong>Customer marked as paid</strong>
                                        {order.momoPaymentReference
                                          ? ` (ref ${order.momoPaymentReference})`
                                          : ""}
                                        {" — verify on your phone, then confirm below."}
                                      </>
                                    ) : (
                                      "· Waiting for customer to send MoMo & mark paid"
                                    )}
                                  </>
                                )
                              ) : (
                                <>
                                  <Banknote size={14} className="inline mr-1" />
                                  {(() => {
                                    const cashFoodDue = customerFoodPayablePesewas(order);
                                    const discountAbsorbed = Math.max(
                                      0,
                                      order.foodTotalPesewas - cashFoodDue,
                                    );
                                    return discountAbsorbed > 0 ? (
                                      <>
                                        Cash on delivery · Courier collects {money(cashFoodDue)}{" "}
                                        food + delivery fee (Chopify offsets{" "}
                                        {money(discountAbsorbed)} on your weekly commission so you
                                        keep {money(order.foodTotalPesewas)})
                                      </>
                                    ) : (
                                      <>
                                        Cash on delivery · Courier collects{" "}
                                        {money(order.foodTotalPesewas)} food + delivery fee
                                      </>
                                    );
                                  })()}
                                  {order.vendorCashSettled
                                    ? " · Settled with kitchen"
                                    : " · Pending courier cash return"}
                                </>
                              )}
                            </p>

                            {order.isCustomOrder && (
                              <VendorCustomQuoteComposer
                                orderId={order.id}
                                orderNumber={order.orderNumber}
                                items={order.items}
                                currentFoodTotalPesewas={order.foodTotalPesewas}
                                existingBreakdown={order.customQuoteBreakdown}
                                existingNote={order.customQuoteNote}
                                customQuoteStatus={order.customQuoteStatus}
                                customQuotePesewas={order.customQuotePesewas}
                                onSuccess={async () => {
                                  await queryClient.invalidateQueries({
                                    queryKey: ["vendor-portal-data"],
                                  });
                                }}
                              />
                            )}

                            {order.paymentScreenshotUrl && (
                              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 p-2">
                                <img
                                  src={order.paymentScreenshotUrl}
                                  alt={`Payment screenshot for ${order.orderNumber}`}
                                  className="h-12 w-12 rounded object-cover"
                                />
                                <button
                                  type="button"
                                  className="outline-button text-xs"
                                  onClick={() => {
                                    setReceiptPreviewUrl(order.paymentScreenshotUrl ?? null);
                                    setReceiptPreviewOrderNumber(order.orderNumber);
                                  }}
                                >
                                  View payment screenshot
                                </button>
                              </div>
                            )}

                            {order.deliveryProofMethod && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="small muted">Delivery proof:</span>
                                <ProofOfDeliveryBadge
                                  method={order.deliveryProofMethod}
                                  photoUrl={order.deliveryProofPhotoUrl}
                                  note={order.deliveryProofNote}
                                  orderNumber={order.orderNumber}
                                />
                              </div>
                            )}

                            <div className="ops-actions flex-wrap">
                              {order.paymentMode === "momo" &&
                                order.paymentProvider !== "korapay" &&
                                !order.momoConfirmed &&
                                order.status !== "rejected" &&
                                !(
                                  order.isCustomOrder && order.customQuoteStatus !== "approved"
                                ) && (
                                  <button
                                    type="button"
                                    className="primary-button"
                                    onClick={() => confirmMomo(order)}
                                  >
                                    Confirm MoMo received
                                  </button>
                                )}
                              {(order.status === "placed" ||
                                order.status === "awaiting_payment") && (
                                <>
                                  <button
                                    type="button"
                                    className="primary-button"
                                    disabled={
                                      (order.paymentMode === "momo" && !order.momoConfirmed) ||
                                      Boolean(
                                        order.isCustomOrder &&
                                        order.customQuoteStatus !== "approved",
                                      )
                                    }
                                    title={
                                      order.isCustomOrder && order.customQuoteStatus !== "approved"
                                        ? order.customQuoteStatus === "quoted"
                                          ? "Waiting for customer to pay your price quote."
                                          : "Send itemized prices to the customer first."
                                        : order.paymentProvider === "korapay" &&
                                            !order.momoConfirmed
                                          ? "Unlocked automatically when customer payment is confirmed."
                                          : order.paymentMode === "momo" && !order.momoConfirmed
                                            ? "Tap Confirm MoMo received first once you verify payment on your phone."
                                            : undefined
                                    }
                                    onClick={() =>
                                      void updateOrderStatus(
                                        order,
                                        "accepted",
                                        `${order.orderNumber} accepted`,
                                      )
                                    }
                                  >
                                    {order.isCustomOrder && order.customQuoteStatus !== "approved"
                                      ? order.customQuoteStatus === "quoted"
                                        ? "Waiting for customer payment"
                                        : "Send price above first"
                                      : "Accept order"}
                                  </button>
                                  <button
                                    type="button"
                                    className="outline-button"
                                    onClick={() =>
                                      void updateOrderStatus(
                                        order,
                                        "rejected",
                                        `${order.orderNumber} rejected`,
                                      )
                                    }
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {order.status === "accepted" && (
                                <button
                                  type="button"
                                  className="outline-button"
                                  onClick={() =>
                                    void updateOrderStatus(
                                      order,
                                      "preparing",
                                      `${order.orderNumber} cooking`,
                                    )
                                  }
                                >
                                  Mark preparing
                                </button>
                              )}
                              {(order.status === "accepted" || order.status === "preparing") && (
                                <div className="w-full space-y-2">
                                  <OrderPrepCountdownStrip
                                    orderId={order.id}
                                    orderNumber={order.orderNumber}
                                    status={order.status}
                                    createdAt={order.createdAt ?? new Date().toISOString()}
                                    updatedAt={order.updatedAt}
                                    prepMinutes={
                                      order.vendorPrepMinutes ??
                                      vendorPortalData?.kitchenControls?.prepMinutes ??
                                      25
                                    }
                                    perspective="vendor"
                                    onCountdownComplete={() => {
                                      void updateOrderStatus(
                                        order,
                                        "ready",
                                        `${order.orderNumber} prep countdown finished — couriers alerted for pickup!`,
                                      );
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="primary-button w-full sm:w-auto"
                                    onClick={() =>
                                      void updateOrderStatus(
                                        order,
                                        "ready",
                                        `${order.orderNumber} marked ready for delivery — online approved couriers alerted via SMS!`,
                                      )
                                    }
                                  >
                                    <BellRing size={14} />
                                    Mark ready for delivery &amp; alert couriers
                                  </button>
                                </div>
                              )}
                              {order.paymentMode === "cash" &&
                                !order.vendorCashSettled &&
                                order.status !== "rejected" && (
                                  <button
                                    type="button"
                                    className="outline-button"
                                    onClick={() => void confirmCourierCashSettled(order)}
                                  >
                                    <Banknote size={14} /> Confirm courier settled cash
                                  </button>
                                )}
                              {order.status !== "rejected" && (
                                <>
                                  <button
                                    type="button"
                                    className="outline-button"
                                    disabled={emailingTicketTo !== null}
                                    onClick={() => void handleEmailA6Ticket("vendor", order.id)}
                                  >
                                    <Mail size={13} />
                                    {emailingTicketTo === "vendor"
                                      ? "Sending..."
                                      : "Email vendor ticket"}
                                  </button>
                                  <button
                                    type="button"
                                    className="outline-button"
                                    disabled={emailingTicketTo !== null}
                                    onClick={() => void handleEmailA6Ticket("customer", order.id)}
                                  >
                                    <Mail size={13} />
                                    {emailingTicketTo === "customer"
                                      ? "Sending..."
                                      : "Email customer ticket"}
                                  </button>
                                </>
                              )}
                              {order.status === "ready" && (
                                <span className="small muted">
                                  Ready for delivery · Online couriers alerted
                                </span>
                              )}
                              {(order.status === "picked_up" || order.status === "at_gate") && (
                                <span className="small muted">With courier · Out for delivery</span>
                              )}
                              {order.status === "delivered" && (
                                <span className="small font-semibold text-emerald-700 dark:text-emerald-400">
                                  Delivered to customer
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : tab === "menu" ? (
            <VendorShopHub
              vendorId={vendorId}
              shopName={kitchenTitle}
              cuisine={account.vendorProfile?.cuisine || vendor?.cuisine || "Ghanaian local"}
              shopDescription={account.vendorProfile?.shopDescription || ""}
              verified={vendorIsActive}
              isPending={vendorIsPending}
              togglingOpen={togglingKitchenQuick}
              controls={
                vendorPortalData?.kitchenControls ?? {
                  prepMinutes: 25,
                  ordersPaused: false,
                  maxPlatesPerBatch: null,
                  soldOutItemIds: [],
                  cutoffReminderMinutes: 15,
                }
              }
              items={vendorItems}
              ratingAverage={vendorPortalData?.ratingAverage ?? null}
              ratingCount={vendorPortalData?.ratingCount ?? 0}
              recentReviews={vendorPortalData?.recentReviews ?? []}
              dishRatings={vendorPortalData?.dishRatings ?? []}
              onToggleOpen={async (active) => {
                setTogglingKitchenQuick(true);
                try {
                  await toggleVendorOwnOpenStatusFn({ data: { vendorId, active } });
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                    queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
                    queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                  ]);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not toggle kitchen.");
                } finally {
                  setTogglingKitchenQuick(false);
                }
              }}
              onEditIdentity={() => setTab("profile")}
              onMutated={async () => {
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                  queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
                  queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                ]);
              }}
            >
              <VendorSoldOutQuickList
                items={vendorItems}
                soldOutItemIds={vendorPortalData?.kitchenControls?.soldOutItemIds ?? []}
                onMutated={() =>
                  void queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] })
                }
              />
              <section className="checkout-section">
                <div className="section-heading">
                  <h2>
                    <UtensilsCrossed size={18} className="inline mr-2 text-primary" />
                    Menu schedule, food photos &amp; price parity
                  </h2>
                  <span className="subtle-tag">
                    {menuMode === "daily"
                      ? "ONE-TIME / DAILY MENU"
                      : `WEEKLY MENU · ${getWeekdayLabel(todayKey).toUpperCase()}`}
                  </span>
                </div>

                {/* Menu Schedule Mode segmented toggle */}
                <div className="mb-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                      <CalendarDays size={16} className="text-primary" />
                      Menu schedule mode
                    </h3>
                    <span className="text-[11px] font-bold text-primary">
                      {savingMenuMode ? "Saving..." : menuMode === "weekly" ? "Weekly" : "Daily"}
                    </span>
                  </div>
                  <div
                    className="cg-vendor-seg-tabs"
                    role="tablist"
                    aria-label="Menu schedule mode"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={menuMode === "daily"}
                      disabled={savingMenuMode}
                      className={`cg-vendor-seg-btn ${menuMode === "daily" ? "is-active" : ""}`}
                      onClick={() => void handleMenuModeSwitch("daily")}
                    >
                      <UtensilsCrossed size={15} />
                      Daily menu
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={menuMode === "weekly"}
                      disabled={savingMenuMode}
                      className={`cg-vendor-seg-btn ${menuMode === "weekly" ? "is-active" : ""}`}
                      onClick={() => void handleMenuModeSwitch("weekly")}
                    >
                      <CalendarDays size={15} />
                      Weekly menu
                    </button>
                  </div>
                </div>

                <div className="checkout-section">
                  <h3>Add a dish</h3>
                  <div className="grid gap-3 md:grid-cols-2 mt-3">
                    <input
                      className="auth-text-input"
                      value={newItemName}
                      onChange={(event) => setNewItemName(event.target.value)}
                      placeholder="Dish name (e.g. Waakye & Grilled Chicken)"
                      aria-label="New dish name"
                    />
                    <input
                      className="auth-text-input"
                      value={newItemPrice}
                      onChange={(event) => setNewItemPrice(event.target.value)}
                      placeholder="Price in GH¢ (e.g. 35)"
                      inputMode="decimal"
                      aria-label="New dish price"
                    />
                    <select
                      value={newItemCategory}
                      onChange={(e) => setNewItemCategory(e.target.value)}
                      aria-label="Dish category"
                    >
                      <option value="Local dishes">Local dishes</option>
                      <option value="Rice dishes">Rice dishes</option>
                      <option value="Grills">Grills</option>
                      <option value="Waakye">Waakye</option>
                      <option value="Sides">Sides</option>
                      <option value="Drinks">Drinks</option>
                      <option value="Combos">Combos</option>
                    </select>
                    <input
                      className="auth-text-input"
                      value={newItemDescription}
                      onChange={(event) => setNewItemDescription(event.target.value)}
                      placeholder="Short dish description (optional)"
                      aria-label="New dish description"
                    />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <label className="outline-button h-10 cursor-pointer mt-0">
                      <Upload size={14} />
                      {uploadingNewImage
                        ? "Uploading to bucket..."
                        : newItemImageName
                          ? `Photo: ${newItemImageName}`
                          : "Upload dish photo"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="hidden"
                        aria-label="Dish photo"
                        disabled={uploadingNewImage}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void handleUploadNewDishPhoto(file);
                          }
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {newItemImageUrl && (
                      <div className="flex items-center gap-2">
                        <img
                          src={newItemImageUrl}
                          alt="Uploaded dish preview"
                          className="h-10 w-10 rounded-md object-cover border border-border"
                          loading="lazy"
                          decoding="async"
                        />
                        <button
                          type="button"
                          className="text-xs text-muted-foreground underline"
                          onClick={() => {
                            setNewItemImageUrl("");
                            setNewItemImageName("");
                          }}
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  {menuMode === "weekly" && (
                    <div className="mt-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold">Days served on weekly menu:</span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="text-xs underline text-primary"
                            onClick={() => setNewItemDays([...WORKING_WEEKDAYS])}
                          >
                            Mon–Fri
                          </button>
                          <button
                            type="button"
                            className="text-xs underline text-primary"
                            onClick={() => setNewItemDays([...ALL_WEEKDAYS])}
                          >
                            All days
                          </button>
                        </div>
                      </div>
                      <div className="weekday-chip-row">
                        {WEEKDAYS.map((day) => {
                          const selected = newItemDays.includes(day.key);
                          return (
                            <button
                              key={day.key}
                              type="button"
                              className={`weekday-chip ${selected ? "selected" : ""}`}
                              onClick={() =>
                                setNewItemDays((prev) =>
                                  prev.includes(day.key)
                                    ? prev.filter((d) => d !== day.key)
                                    : [...prev, day.key],
                                )
                              }
                            >
                              {day.short}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="ops-actions mt-4">
                    <button
                      type="button"
                      className="primary-button"
                      disabled={creatingDish || uploadingNewImage}
                      onClick={async () => {
                        if (creatingDish) return;
                        const price = Math.round(Number(newItemPrice) * 100);
                        if (!newItemName.trim() || !Number.isFinite(price) || price <= 0) {
                          toast.error("Enter a dish name and valid price.");
                          return;
                        }
                        if (menuMode === "weekly" && newItemDays.length === 0) {
                          toast.error("Select at least one weekday for a weekly menu dish.");
                          return;
                        }
                        setCreatingDish(true);
                        try {
                          await createVendorMenuItemFn({
                            data: {
                              vendorId,
                              name: newItemName.trim(),
                              pricePesewas: price,
                              description:
                                newItemDescription.trim() || "Freshly prepared kitchen dish",
                              category: newItemCategory,
                              imageKey: newItemImageUrl || "jollof",
                              ...(menuMode === "weekly" ? { availableDays: newItemDays } : {}),
                              idempotencyKey: dishIdempotency.getKey(),
                            },
                          });
                          dishIdempotency.rotateKey();
                          clearFormDraft(VENDOR_NEW_DISH_DRAFT_ID);
                          setNewItemName("");
                          setNewItemPrice("");
                          setNewItemDescription("");
                          setNewItemImageUrl("");
                          setNewItemImageName("");
                          setNewItemDays(WORKING_WEEKDAYS);
                          await Promise.all([
                            queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                            queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                          ]);
                          toast.success("Dish added to the menu.");
                        } catch (error) {
                          toast.error(
                            reportAndFormatError(
                              "vendor.create-dish",
                              error,
                              "We couldn't add this dish right now. Check the details and try again.",
                              "general",
                            ),
                          );
                        } finally {
                          setCreatingDish(false);
                        }
                      }}
                    >
                      {creatingDish ? "Adding dish..." : "Add item"}
                    </button>
                  </div>
                </div>

                <div
                  className="cg-vendor-filter-row mb-3"
                  role="tablist"
                  aria-label="Filter dishes by category"
                >
                  {[
                    "All",
                    "Local dishes",
                    "Rice dishes",
                    "Grills",
                    "Waakye",
                    "Sides",
                    "Drinks",
                    "Combos",
                  ].map((cat) => {
                    const count =
                      cat === "All"
                        ? vendorItems.length
                        : vendorItems.filter((it) => (it.category || "Local dishes") === cat)
                            .length;
                    if (cat !== "All" && count === 0) return null;
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="tab"
                        aria-selected={menuCategoryFilter === cat}
                        className={`cg-vendor-filter-btn ${menuCategoryFilter === cat ? "active" : ""}`}
                        onClick={() => setMenuCategoryFilter(cat)}
                      >
                        <span>{cat}</span>
                        <span className="tabular-nums opacity-80">{count}</span>
                      </button>
                    );
                  })}
                </div>

                {vendorItems
                  .filter(
                    (it) =>
                      menuCategoryFilter === "All" ||
                      (it.category || "Local dishes") === menuCategoryFilter,
                  )
                  .map((item) => {
                    const draftValue =
                      priceDrafts[item.id] ?? (item.price_pesewas / 100).toFixed(2);
                    const draftPesewas = Math.round(Number(draftValue || 0) * 100);
                    const willWarnParity =
                      Number.isFinite(draftPesewas) &&
                      isPriceParityWarning(item.price_pesewas, draftPesewas);
                    const currentDays =
                      itemDayDrafts[item.id] ?? catalog.itemDays?.[item.id] ?? ALL_WEEKDAYS;
                    const visibleToday = isItemScheduledForDay({
                      menuMode,
                      itemDays: currentDays,
                      dayKey: todayKey,
                    });

                    return (
                      <article className="cg-vendor-order-card mb-3" key={item.id}>
                        <div className="section-heading">
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={resolveDishImage(item.image_key)}
                              alt={item.name}
                              className="h-14 w-14 rounded-lg object-cover border border-border shrink-0"
                              loading="lazy"
                              decoding="async"
                            />
                            <div className="min-w-0">
                              <h3>{item.name}</h3>
                              <p>
                                Current shop price: <strong>{money(item.price_pesewas)}</strong> ·{" "}
                                {item.available ? "Available" : "Hidden (Sold out)"}
                                {menuMode === "weekly" && (
                                  <span>
                                    {" "}
                                    ·{" "}
                                    {visibleToday
                                      ? `Showing today (${getWeekdayLabel(todayKey)})`
                                      : `Off today (${getWeekdayLabel(todayKey)})`}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <label className="outline-button h-10 cursor-pointer mt-0">
                              <Upload size={14} />
                              {uploadingDishImageId === item.id ? "Uploading..." : "Change photo"}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/gif"
                                className="hidden"
                                disabled={uploadingDishImageId === item.id}
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    void handleReplaceDishPhoto(item.id, item.name, file);
                                  }
                                  e.target.value = "";
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              className={item.available ? "outline-button" : "primary-button"}
                              onClick={() =>
                                toggleItemAvailability(item.id, !item.available, item.name)
                              }
                            >
                              {item.available ? "Mark Sold out" : "Mark Available"}
                            </button>
                            <button
                              type="button"
                              className="danger-button inline-flex items-center gap-1.5 text-xs"
                              aria-label={`Delete ${item.name}`}
                              onClick={() => setDishToDelete({ id: item.id, name: item.name })}
                            >
                              <Trash2 size={14} />
                              Delete
                            </button>
                          </div>
                        </div>

                        {menuMode === "weekly" && (
                          <div className="mt-3 pt-3 border-t border-border space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-medium muted">
                                Weekly schedule days for {item.name}:
                              </span>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  className="text-xs underline text-primary"
                                  onClick={() =>
                                    setItemDayDrafts((prev) => ({
                                      ...prev,
                                      [item.id]: [...WORKING_WEEKDAYS],
                                    }))
                                  }
                                >
                                  Mon–Fri
                                </button>
                                <button
                                  type="button"
                                  className="text-xs underline text-primary"
                                  onClick={() =>
                                    setItemDayDrafts((prev) => ({
                                      ...prev,
                                      [item.id]: [...ALL_WEEKDAYS],
                                    }))
                                  }
                                >
                                  All days
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="weekday-chip-row">
                                {WEEKDAYS.map((day) => {
                                  const selected = currentDays.includes(day.key);
                                  return (
                                    <button
                                      key={day.key}
                                      type="button"
                                      className={`weekday-chip ${selected ? "selected" : ""}`}
                                      onClick={() =>
                                        setItemDayDrafts((prev) => {
                                          const existing =
                                            prev[item.id] ??
                                            catalog.itemDays?.[item.id] ??
                                            ALL_WEEKDAYS;
                                          const next = existing.includes(day.key)
                                            ? existing.filter((d) => d !== day.key)
                                            : [...existing, day.key];
                                          return { ...prev, [item.id]: next };
                                        })
                                      }
                                    >
                                      {day.short}
                                    </button>
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                className="outline-button h-9 px-3 text-xs shrink-0"
                                disabled={savingItemDaysId === item.id}
                                onClick={async () => {
                                  setSavingItemDaysId(item.id);
                                  try {
                                    await updateVendorMenuItemFn({
                                      data: { itemId: item.id, availableDays: currentDays },
                                    });
                                    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
                                    toast.success(`Weekly schedule saved for ${item.name}.`);
                                  } catch (error) {
                                    toast.error(
                                      error instanceof Error
                                        ? error.message
                                        : "Could not save weekly schedule days.",
                                    );
                                  } finally {
                                    setSavingItemDaysId(null);
                                  }
                                }}
                              >
                                {savingItemDaysId === item.id ? "Saving..." : "Save schedule days"}
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="ops-form">
                          <input
                            type="number"
                            step="0.50"
                            min="1"
                            aria-label={`Price in cedis for ${item.name}`}
                            value={draftValue}
                            onChange={(e) =>
                              setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="outline-button shrink-0"
                            onClick={() => updateItemPrice(item.id, item.price_pesewas, item.name)}
                          >
                            Update shop price (GH¢)
                          </button>
                        </div>
                        <div className="ops-form">
                          <input
                            type="number"
                            min="0"
                            value={slotCapacity[item.id] ?? item.stock_limit ?? ""}
                            onChange={(event) =>
                              setSlotCapacity((prev) => ({
                                ...prev,
                                [item.id]: Number(event.target.value),
                              }))
                            }
                            aria-label={`Daily slot capacity for ${item.name}`}
                          />
                          <button
                            type="button"
                            className="outline-button"
                            disabled={actionLock.isBusy(`slot:${item.id}`)}
                            onClick={() => {
                              const stockLimit = slotCapacity[item.id];
                              if (stockLimit === undefined) return;
                              void actionLock.runLocked(`slot:${item.id}`, async () => {
                                try {
                                  await updateVendorMenuItemFn({
                                    data: { itemId: item.id, stockLimit },
                                  });
                                  await queryClient.invalidateQueries({ queryKey: ["catalog"] });
                                  toast.success(`Daily slot capacity set to ${stockLimit}.`);
                                } catch (error) {
                                  toast.error(
                                    reportAndFormatError(
                                      "vendor.stock-limit",
                                      error,
                                      "We couldn't save the daily slot capacity right now. Please try again.",
                                      "general",
                                    ),
                                  );
                                }
                              });
                            }}
                          >
                            {actionLock.isBusy(`slot:${item.id}`)
                              ? "Saving…"
                              : "Save daily slot capacity"}
                          </button>
                        </div>
                        {willWarnParity && (
                          <p className="small text-destructive mt-2">
                            Heads up: increasing by more than 10% flags a coordinator price-parity
                            review.
                          </p>
                        )}
                      </article>
                    );
                  })}
              </section>
            </VendorShopHub>
          ) : tab === "statements" ? (
            <div className="space-y-4 pt-2">
              {/* 1. Kitchen Wallet Card (replaces top banner on Payouts tab) */}
              {showWalletSection && (
                <section className="cg-vendor-wallet-hero" aria-label="Kitchen Wallet">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                        Pending Payouts · Keep {keepPct}% ({ratePct}% fee)
                      </span>
                      <div className="mt-1 text-3xl sm:text-4xl font-extrabold text-white tabular-nums tracking-tight">
                        {money(totalPendingPayoutPesewas)}
                      </div>
                      <span className="mt-1 block text-xs font-medium text-[var(--vendor-yellow)]">
                        {autoPayoutSchedule.frequency === "weekly"
                          ? `Weekly auto-payout · Next: ${autoPayoutSchedule.nextAutoPayoutLabel}`
                          : walletAvailablePesewas > 0
                            ? `${money(walletAvailablePesewas)} ready now · Daily window 6:00 PM – 10:00 PM GMT`
                            : `Daily auto-payout at 6:00 PM GMT · Window 6:00 PM – 10:00 PM GMT`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        className="rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20 transition"
                        onClick={() => setTab("profile")}
                      >
                        {autoPayoutSchedule.frequency === "weekly" ? "Weekly" : "Daily"} schedule
                      </button>
                      <button
                        type="button"
                        className="cg-vendor-cta-gold-sm shrink-0"
                        onClick={() => {
                          const csv = buildCsvDocument(
                            [
                              "Order Number",
                              "Date",
                              "Entry Type",
                              "Gross Food (GHS)",
                              "Commission (GHS)",
                              "Net Vendor Share (GHS)",
                              "Reference",
                              "Note",
                            ],
                            (vendorPortalData?.walletEntries ?? []).map((entry) => [
                              entry.orderNumber,
                              entry.createdAt,
                              entry.entryType,
                              pesewasToCsvGhs(entry.grossFoodPesewas),
                              pesewasToCsvGhs(entry.commissionPesewas),
                              pesewasToCsvGhs(entry.netAmountPesewas),
                              entry.reference,
                              entry.note,
                            ]),
                          );
                          downloadCsvFile(
                            `chopify-vendor-earnings-${new Date().toISOString().slice(0, 10)}.csv`,
                            csv,
                          );
                          toast.success("Vendor earnings CSV exported.");
                        }}
                      >
                        <Download size={14} /> Export CSV
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                      <span className="block text-[10px] font-semibold text-white/70">
                        Ready to withdraw
                      </span>
                      <strong className="mt-0.5 block truncate text-xs sm:text-sm font-extrabold text-white tabular-nums">
                        {money(walletAvailablePesewas)}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                      <span className="block text-[10px] font-semibold text-white/70">
                        Locked / In progress
                      </span>
                      <strong className="mt-0.5 block truncate text-xs sm:text-sm font-extrabold text-white tabular-nums">
                        {money(walletPendingPesewas)}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                      <span className="block text-[10px] font-semibold text-white/70">
                        Commission ({ratePct}%)
                      </span>
                      <strong className="mt-0.5 block truncate text-xs sm:text-sm font-extrabold text-[var(--vendor-yellow)] tabular-nums">
                        {money(walletCommissionRetainedPesewas)}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-xs">
                      <span className="block text-[10px] font-semibold text-white/70">
                        Withdrawn
                      </span>
                      <strong className="mt-0.5 block truncate text-xs sm:text-sm font-extrabold text-white tabular-nums">
                        {money(walletSummary?.totalWithdrawnPesewas ?? 0)}
                      </strong>
                    </div>
                  </div>
                </section>
              )}

              {/* 2. Collapsible Payouts Card (with Today / 7 Days / All on one horizontal line) */}
              {showWalletSection && (
                <section className="cg-vendor-card" aria-label="Payouts">
                  {(() => {
                    const unlockHourGhana =
                      vendorPortalData?.settings.eodWithdrawalUnlockHourGhana ?? 18;
                    const buckets =
                      vendorPortalData?.moolreWithdrawalBuckets ??
                      computeAllVendorWithdrawalBuckets(
                        vendorPortalData?.orders ?? [],
                        rateBps,
                        new Date().toISOString(),
                        vendorId,
                        { enforceEodEscrow: true, unlockHourGhana },
                      );
                    const activeBucket = buckets[withdrawPeriod];
                    const feePct = Math.round((activeBucket.commissionBps / 100) * 10) / 10;
                    const keepPctLabel =
                      Math.round(((10000 - activeBucket.commissionBps) / 100) * 10) / 10;
                    const unlockLabel =
                      unlockHourGhana > 12
                        ? `${unlockHourGhana - 12}:00 PM`
                        : `${unlockHourGhana}:00 AM`;
                    const isWindowOpen = activeBucket.eodUnlockedForToday;
                    const canWithdrawNow =
                      isWindowOpen && activeBucket.netWithdrawablePesewas >= 100;
                    const displayOrderCount = isWindowOpen
                      ? activeBucket.orderCount
                      : (activeBucket.lockedDeliveredOrderCount ?? activeBucket.orderCount);
                    const displayGrossPesewas = isWindowOpen
                      ? activeBucket.grossFoodPesewas
                      : (activeBucket.lockedDeliveredGrossPesewas ?? activeBucket.grossFoodPesewas);
                    const displayCommissionPesewas = isWindowOpen
                      ? activeBucket.commissionPesewas
                      : (activeBucket.lockedDeliveredCommissionPesewas ??
                        activeBucket.commissionPesewas);
                    const displayNetPesewas = isWindowOpen
                      ? activeBucket.netWithdrawablePesewas
                      : activeBucket.earnedTodayLockedUntilEodPesewas;

                    return (
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/35 p-3.5 sm:p-4 dark:bg-emerald-950/15">
                        <button
                          type="button"
                          onClick={() => setPayoutsCardOpen((open) => !open)}
                          aria-expanded={payoutsCardOpen}
                          className="flex w-full items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="text-sm font-extrabold text-foreground">
                                Payouts
                              </strong>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                  isWindowOpen
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                }`}
                              >
                                {isWindowOpen
                                  ? "Open · 6 PM – 10 PM GMT"
                                  : `Opens ${unlockLabel} GMT`}
                              </span>
                              <span className="rounded-full bg-secondary px-2 py-0.5 text-[10.5px] font-semibold text-muted-foreground">
                                {autoPayoutSchedule.frequency === "weekly"
                                  ? `Weekly auto · Day ${autoPayoutSchedule.cycleDayNumber ?? 1}/7`
                                  : "Daily auto · 6:00 PM"}
                              </span>
                            </div>
                            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                              {account.vendorProfile?.momoNumber || account.phone || "MoMo not set"}
                              {account.vendorProfile?.momoAccountName
                                ? ` · ${account.vendorProfile.momoAccountName}`
                                : ""}
                            </span>
                          </div>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
                            <ChevronDown
                              size={16}
                              className={`transition-transform duration-200 ${
                                payoutsCardOpen ? "rotate-180" : ""
                              }`}
                            />
                          </span>
                        </button>

                        {payoutsCardOpen && (
                          <div className="mt-3.5 space-y-3.5">
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="rounded-lg border border-border bg-card px-3 py-2 flex items-center justify-between gap-1">
                                <span className="text-muted-foreground">In Escrow</span>
                                <strong className="tabular-nums text-foreground">
                                  {money(activeBucket.escrowInProgressPesewas)}
                                </strong>
                              </div>
                              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 flex items-center justify-between gap-1">
                                <span className="text-amber-900 dark:text-amber-200">
                                  {isWindowOpen ? "Ready Now" : `Locked (${unlockLabel})`}
                                </span>
                                <strong className="tabular-nums text-amber-900 dark:text-amber-200">
                                  {money(
                                    isWindowOpen
                                      ? activeBucket.netWithdrawablePesewas
                                      : activeBucket.earnedTodayLockedUntilEodPesewas,
                                  )}
                                </strong>
                              </div>
                            </div>

                            {/* Today / 7 Days / All on ONE horizontal line */}
                            <div
                              className="grid grid-cols-3 gap-1.5 sm:gap-2"
                              role="group"
                              aria-label="Withdrawal period"
                            >
                              {[
                                { id: "daily" as const, label: "Today", data: buckets.daily },
                                { id: "weekly" as const, label: "7 Days", data: buckets.weekly },
                                { id: "all" as const, label: "All", data: buckets.all },
                              ].map((opt) => {
                                const selected = withdrawPeriod === opt.id;
                                const unlockedOrLocked = opt.data.eodUnlockedForToday
                                  ? opt.data.netWithdrawablePesewas
                                  : opt.data.earnedTodayLockedUntilEodPesewas;
                                const bucketAmt =
                                  unlockedOrLocked > 0
                                    ? unlockedOrLocked
                                    : opt.data.escrowInProgressPesewas;
                                const bucketOrders = opt.data.eodUnlockedForToday
                                  ? opt.data.orderCount
                                  : (opt.data.lockedDeliveredOrderCount ?? opt.data.orderCount);
                                const showingEscrowOnly =
                                  unlockedOrLocked === 0 && opt.data.escrowInProgressPesewas > 0;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setWithdrawPeriod(opt.id)}
                                    className={`min-w-0 rounded-xl border px-2.5 py-2 text-left transition ${
                                      selected
                                        ? "border-[#14532d] bg-[#14532d] text-white shadow-sm"
                                        : "border-[#e2ebe5] bg-white text-[#0f172a] hover:border-[#16a34a]/50 hover:bg-[#f4f8f5]"
                                    }`}
                                  >
                                    <span
                                      className={`block text-[10px] font-bold uppercase tracking-wide ${
                                        selected ? "text-[var(--vendor-yellow)]" : "text-[#64748b]"
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                    <strong className="mt-0.5 block truncate text-xs sm:text-sm font-extrabold tabular-nums">
                                      {money(bucketAmt)}
                                    </strong>
                                    <span
                                      className={`block truncate text-[10px] ${
                                        selected ? "text-white/80" : "text-[#64748b]"
                                      }`}
                                    >
                                      {showingEscrowOnly
                                        ? "In escrow"
                                        : `${bucketOrders} ${bucketOrders === 1 ? "order" : "orders"}`}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            {/* Orders / Gross Sales / Platform Fee / You Withdraw directly underneath */}
                            <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border bg-card p-3 text-xs sm:grid-cols-4">
                              <div>
                                <span className="block text-[11px] text-muted-foreground">
                                  Orders
                                </span>
                                <strong className="text-sm tabular-nums">
                                  {displayOrderCount}
                                </strong>
                              </div>
                              <div>
                                <span className="block text-[11px] text-muted-foreground">
                                  Gross Sales
                                </span>
                                <strong className="text-sm tabular-nums">
                                  {money(displayGrossPesewas)}
                                </strong>
                              </div>
                              <div>
                                <span className="block text-[11px] text-muted-foreground">
                                  Platform Fee ({feePct}%)
                                </span>
                                <strong className="text-sm tabular-nums text-[#854d0e]">
                                  −{money(displayCommissionPesewas)}
                                </strong>
                              </div>
                              <div>
                                <span className="block text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                                  You Withdraw ({keepPctLabel}%)
                                </span>
                                <strong className="text-sm sm:text-base font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                  {money(displayNetPesewas)}
                                </strong>
                              </div>
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                              <div>
                                <label
                                  className="auth-phone-label"
                                  htmlFor="vendor-withdraw-network"
                                >
                                  MoMo network
                                </label>
                                <select
                                  id="vendor-withdraw-network"
                                  className="auth-text-input mt-1"
                                  value={withdrawNetwork}
                                  onChange={(e) =>
                                    setWithdrawNetwork(e.target.value as MomoNetwork)
                                  }
                                >
                                  <option value="mtn">MTN MoMo</option>
                                  <option value="telecel">Telecel Cash</option>
                                  <option value="airteltigo">AT Money (AirtelTigo)</option>
                                </select>
                              </div>
                              <div className="flex items-end">
                                <button
                                  type="button"
                                  className="primary-button w-full !bg-[#14532d] hover:!bg-[#0f3f22]"
                                  disabled={!canWithdrawNow || requestingPayout}
                                  onClick={async () => {
                                    if (requestingPayout) return;
                                    if (!canWithdrawNow) {
                                      setPayoutError(
                                        "Minimum withdrawal is GH¢1.00 from verified paid orders.",
                                      );
                                      return;
                                    }
                                    setPayoutError(null);
                                    setRequestingPayout(true);
                                    try {
                                      const payout = await requestVendorPayoutFn({
                                        data: {
                                          vendorId,
                                          momoNetwork: withdrawNetwork,
                                          period: withdrawPeriod,
                                          withdrawAll: true,
                                          idempotencyKey:
                                            createClientIdempotencyKey("vendor_payout"),
                                        },
                                      });
                                      queryClient.setQueriesData<VendorPortalData>(
                                        { queryKey: ["vendor-portal-data"] },
                                        (prev) => {
                                          if (!prev) return prev;
                                          const existing = prev.payouts ?? [];
                                          if (existing.some((item) => item.id === payout.id))
                                            return prev;
                                          return { ...prev, payouts: [payout, ...existing] };
                                        },
                                      );
                                      await Promise.all([
                                        queryClient.invalidateQueries({
                                          queryKey: ["vendor-portal-data"],
                                        }),
                                        queryClient.invalidateQueries({
                                          queryKey: ["admin-dashboard-data"],
                                        }),
                                      ]);
                                      if (payout.status === "paid") {
                                        toast.success(
                                          `Sent ${money(payout.amountPesewas)} straight to ${payout.destinationMomoNumber} (ref ${payout.reference})!`,
                                        );
                                      } else if (payout.status === "processing") {
                                        if (payout.failureReason) {
                                          toast.warning(
                                            `${money(payout.amountPesewas)} pending check (${payout.reference}): ${payout.failureReason}`,
                                          );
                                        } else {
                                          toast.success(
                                            `Withdrawing ${money(payout.amountPesewas)} to ${payout.destinationMomoNumber} (ref ${payout.reference}).`,
                                          );
                                        }
                                      } else {
                                        toast.warning(
                                          payout.failureReason
                                            ? `Withdrawal ${payout.reference} queued: ${payout.failureReason}`
                                            : `Withdrawal for ${money(payout.amountPesewas)} queued for release (ref ${payout.reference}).`,
                                        );
                                      }
                                    } catch (err) {
                                      await queryClient.invalidateQueries({
                                        queryKey: ["vendor-portal-data"],
                                      });
                                      const msg = reportAndFormatError(
                                        "vendor.request-payout",
                                        err,
                                        "We couldn't complete your withdrawal right now. Check your payout history before trying again.",
                                        "payment",
                                      );
                                      setPayoutError(msg);
                                      toast.error(msg);
                                    } finally {
                                      setRequestingPayout(false);
                                    }
                                  }}
                                >
                                  <ArrowUpRight size={16} />
                                  {requestingPayout
                                    ? "Sending payout…"
                                    : canWithdrawNow
                                      ? `Withdraw ${money(activeBucket.netWithdrawablePesewas)}`
                                      : !isWindowOpen
                                        ? `Locked · Opens ${unlockLabel} GMT`
                                        : activeBucket.orderCount === 0
                                          ? "Nothing withdrawable yet"
                                          : `Min GH¢1.00 (${money(activeBucket.netWithdrawablePesewas)})`}
                                </button>
                              </div>
                            </div>

                            {payoutError && (
                              <div className="cg-payment-error-banner mt-2" role="alert">
                                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                                <div>
                                  <strong>Withdrawal didn&apos;t go through</strong>
                                  <p className="mt-0.5">{payoutError}</p>
                                </div>
                              </div>
                            )}

                            {/* Compact Payout Method toggle inside Payouts card */}
                            <div className="border-t border-border/70 pt-3 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                                  <Wallet size={14} className="text-primary" />
                                  Payout method
                                </span>
                                <span className="rounded-full bg-[var(--vendor-yellow)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--vendor-yellow-ink)]">
                                  {activePayoutMode === "instant_momo"
                                    ? "INSTANT MOMO"
                                    : "AUTO-VERIFIED"}
                                </span>
                              </div>
                              <div
                                className="cg-vendor-seg-tabs"
                                role="tablist"
                                aria-label="Payout method"
                              >
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={activePayoutMode === "korapay_next_day"}
                                  disabled={savingPayoutMode}
                                  className={`cg-vendor-seg-btn ${activePayoutMode === "korapay_next_day" ? "is-active" : ""}`}
                                  onClick={async () => {
                                    if (activePayoutMode === "korapay_next_day") return;
                                    setSavingPayoutMode(true);
                                    try {
                                      await updateVendorPayoutModeFn({
                                        data: { vendorId, payoutMode: "korapay_next_day" },
                                      });
                                      setShopPayoutMode("korapay_next_day");
                                      await Promise.all([
                                        queryClient.invalidateQueries({
                                          queryKey: ["vendor-portal-data"],
                                        }),
                                        queryClient.invalidateQueries({
                                          queryKey: ["public-ops-config"],
                                        }),
                                        queryClient.invalidateQueries({
                                          queryKey: ["admin-dashboard-data"],
                                        }),
                                      ]);
                                      toast.success(
                                        "Switched to Auto-Verified payouts. Orders appear on your dashboard as soon as payment is confirmed.",
                                      );
                                    } catch (err) {
                                      toast.error(
                                        err instanceof Error
                                          ? err.message
                                          : "Could not update payout mode.",
                                      );
                                    } finally {
                                      setSavingPayoutMode(false);
                                    }
                                  }}
                                >
                                  <CreditCard size={15} />
                                  Auto-Verified
                                </button>
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={activePayoutMode === "instant_momo"}
                                  disabled={savingPayoutMode}
                                  className={`cg-vendor-seg-btn ${activePayoutMode === "instant_momo" ? "is-active" : ""}`}
                                  onClick={async () => {
                                    if (activePayoutMode === "instant_momo") return;
                                    setSavingPayoutMode(true);
                                    try {
                                      await updateVendorPayoutModeFn({
                                        data: { vendorId, payoutMode: "instant_momo" },
                                      });
                                      setShopPayoutMode("instant_momo");
                                      await Promise.all([
                                        queryClient.invalidateQueries({
                                          queryKey: ["vendor-portal-data"],
                                        }),
                                        queryClient.invalidateQueries({
                                          queryKey: ["public-ops-config"],
                                        }),
                                        queryClient.invalidateQueries({
                                          queryKey: ["admin-dashboard-data"],
                                        }),
                                      ]);
                                      toast.success(
                                        "Switched to Instant MoMo. Customers pay straight to your MoMo and you confirm payment received on your dashboard.",
                                      );
                                    } catch (err) {
                                      toast.error(
                                        err instanceof Error
                                          ? err.message
                                          : "Could not update payout mode.",
                                      );
                                    } finally {
                                      setSavingPayoutMode(false);
                                    }
                                  }}
                                >
                                  <Smartphone size={15} />
                                  Instant MoMo
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </section>
              )}

              {/* 3. Top dishes & repeat customer insights (Payout reconciliation moved to Audit Trail) */}
              <VendorInsightsCard
                orders={(vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId)}
                dishRatings={vendorPortalData?.dishRatings ?? []}
              />

              {/* 5. Withdrawal history & settlement entries */}
              {showWalletSection && (
                <section className="cg-vendor-card">
                  <div className="rounded-2xl border border-[#e2ebe5] bg-[#f6faf7] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="cg-vendor-seg-tabs flex-1 min-w-[240px]" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={vendorStatementsSection === "withdrawals"}
                          className={`cg-vendor-seg-btn ${vendorStatementsSection === "withdrawals" ? "is-active" : ""}`}
                          onClick={() => setVendorStatementsSection("withdrawals")}
                        >
                          Withdrawals ({vendorPayouts.length})
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={vendorStatementsSection === "settlements"}
                          className={`cg-vendor-seg-btn ${vendorStatementsSection === "settlements" ? "is-active" : ""}`}
                          onClick={() => setVendorStatementsSection("settlements")}
                        >
                          Settlements ({walletEntries.length})
                        </button>
                      </div>
                      <button
                        type="button"
                        className="outline-button !min-h-[38px] !py-1.5 !px-3 !text-xs"
                        onClick={async () => {
                          await queryClient.invalidateQueries({
                            queryKey: ["vendor-portal-data"],
                          });
                          toast.success("Refreshed payout and settlement records.");
                        }}
                      >
                        <RefreshCw size={12} /> Refresh
                      </button>
                    </div>

                    {vendorStatementsSection === "withdrawals" ? (
                      <div className="mt-4">
                        <h3 className="text-sm font-bold mb-2">Withdrawal history</h3>
                        {vendorPayouts.length === 0 ? (
                          <p className="small muted rounded-lg border border-border bg-card px-3 py-2.5">
                            No withdrawals yet.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="ops-table">
                              <thead>
                                <tr>
                                  <th>Reference</th>
                                  <th>Destination</th>
                                  <th>Amount (full share)</th>
                                  <th>Status</th>
                                  <th>Requested</th>
                                  <th className="text-right">Receipt</th>
                                </tr>
                              </thead>
                              <tbody>
                                {vendorPayouts.map((p) => {
                                  const badgeClass =
                                    p.status === "paid"
                                      ? "status-pill !bg-[#dcfce7] !text-[#14532d]"
                                      : p.status === "failed" || p.status === "cancelled"
                                        ? "status-pill !bg-[#f1f5f9] !text-[#475569]"
                                        : p.status === "processing"
                                          ? "status-pill !bg-[#fef9c3] !text-[#1a2e05]"
                                          : "status-pill";
                                  return (
                                    <tr key={p.id}>
                                      <td className="font-mono text-xs">{p.reference}</td>
                                      <td className="text-xs">
                                        {p.destinationMomoNumber}
                                        {p.destinationNetwork
                                          ? ` · ${p.destinationNetwork.toUpperCase()}`
                                          : ""}
                                      </td>
                                      <td className="tabular-nums font-semibold">
                                        {money(p.amountPesewas)}
                                      </td>
                                      <td>
                                        <span className={badgeClass}>{p.status.toUpperCase()}</span>
                                        {p.failureReason && (
                                          <span className="block text-[11px] text-amber-800 mt-0.5 max-w-xs">
                                            {p.failureReason}
                                          </span>
                                        )}
                                      </td>
                                      <td className="text-xs muted">
                                        {new Date(p.requestedAt).toLocaleDateString("en-GB", {
                                          day: "numeric",
                                          month: "short",
                                          timeZone: "UTC",
                                        })}
                                      </td>
                                      <td className="text-right">
                                        <button
                                          type="button"
                                          className="outline-button !py-1 !px-2.5 !text-xs whitespace-nowrap"
                                          onClick={() => setSelectedReceiptPayout(p)}
                                        >
                                          View receipt
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="mt-4">
                        <h3 className="text-sm font-bold mb-2">Recent settlement entries</h3>
                        {walletEntries.length === 0 ? (
                          <p className="small muted rounded-lg border border-border bg-card px-3 py-2.5">
                            No settlements yet.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="ops-table">
                              <thead>
                                <tr>
                                  <th>Entry</th>
                                  <th>Gross food</th>
                                  <th>Commission</th>
                                  <th>Net wallet</th>
                                  <th>Availability</th>
                                </tr>
                              </thead>
                              <tbody>
                                {walletEntries.slice(0, 20).map((entry) => {
                                  const isSettled = Date.parse(entry.settlesAt) <= Date.now();
                                  return (
                                    <tr key={entry.id}>
                                      <td className="text-xs">
                                        <strong>
                                          {entry.entryType === "order_credit"
                                            ? `Order ${entry.orderNumber || entry.reference}`
                                            : entry.entryType === "payout_debit"
                                              ? `Withdrawal ${entry.reference}`
                                              : `Refund ${entry.reference}`}
                                        </strong>
                                        <span className="block text-[11px] muted">
                                          {entry.note}
                                        </span>
                                      </td>
                                      <td className="tabular-nums text-xs">
                                        {entry.entryType === "order_credit"
                                          ? money(entry.grossFoodPesewas)
                                          : "—"}
                                      </td>
                                      <td className="tabular-nums text-xs">
                                        {entry.entryType === "order_credit"
                                          ? `-${money(entry.commissionPesewas)} (${Number((entry.commissionBps / 100).toFixed(2))}%)`
                                          : "—"}
                                      </td>
                                      <td className="tabular-nums font-semibold text-xs">
                                        {entry.netAmountPesewas >= 0 ? "+" : "-"}
                                        {money(Math.abs(entry.netAmountPesewas))}
                                      </td>
                                      <td className="text-xs">
                                        {entry.entryType !== "order_credit"
                                          ? "Posted"
                                          : isSettled
                                            ? "Available"
                                            : `Settles ${new Date(entry.settlesAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <VendorPayoutReceiptModal
                    payout={selectedReceiptPayout}
                    walletEntries={walletEntries}
                    vendorName={kitchenTitle}
                    onClose={() => setSelectedReceiptPayout(null)}
                  />
                </section>
              )}

              {/* 6. Dish performance */}
              {showWalletSection && (
                <section className="cg-vendor-card">
                  <VendorKitchenInsightsCard
                    orders={vendorPortalData?.orders ?? []}
                    commissionBps={rateBps}
                  />
                </section>
              )}

              {/* 7. Weekly commission statement */}
              <section className="checkout-section">
                <div className="section-heading">
                  <h2>
                    <ReceiptText size={18} className="inline mr-2 text-primary" />
                    Weekly commission statement
                  </h2>
                  <span className="status-pill">
                    {isPaidStatement ? "PAID · ACTIVE" : statementStatus.toUpperCase()}
                  </span>
                </div>
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Orders</th>
                      <th>Gross food</th>
                      <th>Gross comm.</th>
                      <th>Discount offset</th>
                      <th>Net due / Credit</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        {commissionStatement
                          ? `${commissionStatement.periodStart}–${commissionStatement.periodEnd}`
                          : "Current week (Mon–Fri)"}
                      </td>
                      <td className="tabular-nums">{weeklyOrdersCount}</td>
                      <td className="tabular-nums">{money(weeklyFoodPesewas)}</td>
                      <td className="tabular-nums">
                        {money(weeklyGrossCommissionPesewas)} ({rateBps / 100}%)
                      </td>
                      <td className="tabular-nums">
                        {weeklyDiscountOffsetPesewas > 0
                          ? `−${money(weeklyDiscountOffsetPesewas)}`
                          : "—"}
                      </td>
                      <td className="tabular-nums">
                        {weeklySurplusCreditPesewas > 0 ? (
                          <span>
                            <strong>{money(0)}</strong>
                            <span className="block text-[11px] text-primary font-medium">
                              Credit owed: {money(weeklySurplusCreditPesewas)}
                            </span>
                          </span>
                        ) : (
                          <strong>{money(weeklyCommissionPesewas)}</strong>
                        )}
                      </td>
                      <td>
                        {isPaidStatement
                          ? "Paid"
                          : statementStatus === "accruing"
                            ? "Accruing (issues Fri 17:30)"
                            : statementStatus.toUpperCase()}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="checkout-info">
                  <ShieldCheck size={19} />
                  <span>
                    <strong>Payment instructions:</strong>{" "}
                    {weeklySurplusCreditPesewas > 0
                      ? `You owe GH¢0.00 this week. Chopify owes your kitchen ${money(weeklySurplusCreditPesewas)} in excess promo/referral reimbursement credit.`
                      : `Statements are issued Friday at 17:30 and available here. Pay ${money(weeklyCommissionPesewas)} online before Monday 10:00 (grace period until Monday 10:30) to stay open for the next week.`}
                  </span>
                </div>

                <div className="ops-actions">
                  <button
                    className="primary-button"
                    disabled={
                      isPaidStatement ||
                      weeklyCommissionPesewas <= 0 ||
                      statementStatus === "accruing" ||
                      commissionPaymentMutation.isPending
                    }
                    onClick={() => commissionPaymentMutation.mutate()}
                  >
                    {isPaidStatement
                      ? "Weekly statement paid"
                      : commissionPaymentMutation.isPending
                        ? "Opening checkout…"
                        : `Pay ${money(weeklyCommissionPesewas)} online`}
                  </button>
                  <button
                    className="outline-button"
                    onClick={() =>
                      toast.info(
                        "Disputes can be flagged within 48 hours of statement issue; coordinator decides within 2 working days.",
                      )
                    }
                  >
                    Dispute a line (48h window)
                  </button>
                </div>
              </section>
            </div>
          ) : tab === "audit" ? (
            (() => {
              const allVendorAudit = vendorPortalData?.auditTrail ?? [];
              const q = vendorAuditSearch.trim().toLowerCase();
              const filteredVendorAudit = q
                ? allVendorAudit.filter((entry) =>
                    `${entry.orderNumber} ${entry.event} ${entry.actor} ${entry.reason} ${entry.timestamp}`
                      .toLowerCase()
                      .includes(q),
                  )
                : allVendorAudit;
              const pagedVendorAudit = paginateItems(filteredVendorAudit, vendorAuditPage, 8);
              return (
                <div className="space-y-4">
                  <VendorReconciliationCard
                    orders={(vendorPortalData?.orders ?? []).filter((o) => o.vendorId === vendorId)}
                    commissionBps={rateBps}
                  />
                  <section className="cg-vendor-card space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="cg-vendor-audit-icon">
                          <FileSpreadsheet size={16} />
                        </div>
                        <h2 className="text-base font-extrabold text-[#0f172a]">
                          Kitchen audit trail
                        </h2>
                      </div>
                      <span className="status-pill">{filteredVendorAudit.length} events</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[220px]">
                        <Search
                          size={15}
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#64748b]"
                        />
                        <input
                          type="search"
                          value={vendorAuditSearch}
                          onChange={(e) => {
                            setVendorAuditSearch(e.target.value);
                            setVendorAuditPage(1);
                          }}
                          placeholder="Filter by order number, status, actor, or note…"
                          aria-label="Filter kitchen audit trail"
                          className="w-full rounded-xl border border-[#e2ebe5] bg-[#f4f8f5] py-2 pl-9 pr-3 text-sm focus:border-[#14532d] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        className="outline-button !py-2 !px-3 !text-xs whitespace-nowrap"
                        onClick={async () => {
                          await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                          toast.success("Kitchen audit trail refreshed.");
                        }}
                      >
                        <RefreshCw size={13} /> Refresh
                      </button>
                    </div>

                    {pagedVendorAudit.items.length === 0 ? (
                      <div className="rounded-xl border border-[#e2ebe5] bg-[#f4f8f5] p-6 text-center">
                        <p className="text-sm font-semibold text-[#0f172a]">
                          {q ? "No matching audit events" : "No kitchen audit events recorded yet"}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="divide-y divide-[#eef3ef]">
                          {pagedVendorAudit.items.map((entry) => (
                            <div key={entry.id} className="cg-vendor-audit-row">
                              <div className="cg-vendor-audit-icon">
                                <FileSpreadsheet size={15} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <strong className="text-sm font-bold text-[#0f172a]">
                                    {entry.event}
                                  </strong>
                                  <span className="font-mono text-[11px] font-bold text-[#14532d]">
                                    {entry.orderNumber}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs text-[#475569]">{entry.reason}</p>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#64748b] tabular-nums">
                                  <span>{entry.actor}</span>
                                  <span>·</span>
                                  <span>{entry.timestamp}</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        {pagedVendorAudit.totalPages > 1 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e2ebe5]">
                            <span className="small muted tabular-nums">
                              Showing {pagedVendorAudit.startIndex}–{pagedVendorAudit.endIndex} of{" "}
                              {pagedVendorAudit.totalItems} events (8 per page)
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                className="outline-button !py-1.5 !px-3 !text-xs"
                                disabled={pagedVendorAudit.page <= 1}
                                onClick={() =>
                                  setVendorAuditPage(Math.max(1, pagedVendorAudit.page - 1))
                                }
                              >
                                Previous
                              </button>
                              <span className="text-xs font-semibold tabular-nums">
                                Page {pagedVendorAudit.page} of {pagedVendorAudit.totalPages}
                              </span>
                              <button
                                type="button"
                                className="outline-button !py-1.5 !px-3 !text-xs"
                                disabled={pagedVendorAudit.page >= pagedVendorAudit.totalPages}
                                onClick={() =>
                                  setVendorAuditPage(
                                    Math.min(
                                      pagedVendorAudit.totalPages,
                                      pagedVendorAudit.page + 1,
                                    ),
                                  )
                                }
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </section>
                </div>
              );
            })()
          ) : null}
          {receiptPreviewUrl && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
              role="dialog"
              aria-modal="true"
              aria-label={`Payment screenshot for ${receiptPreviewOrderNumber}`}
              onClick={() => setReceiptPreviewUrl(null)}
            >
              <div
                className="max-w-md w-full space-y-3 rounded-2xl bg-card p-5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-sm font-extrabold">
                    Receipt · {receiptPreviewOrderNumber}
                  </strong>
                  <button
                    type="button"
                    className="outline-button text-xs"
                    onClick={() => setReceiptPreviewUrl(null)}
                  >
                    Close
                  </button>
                </div>
                <img
                  src={receiptPreviewUrl}
                  alt={`Payment screenshot for ${receiptPreviewOrderNumber}`}
                  className="max-h-[70vh] w-full rounded-xl border border-border object-contain"
                />
              </div>
            </div>
          )}
          <AlertDialog
            open={Boolean(dishToDelete)}
            onOpenChange={(open) => {
              if (!open && !deletingDish) setDishToDelete(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete “{dishToDelete?.name}” from your menu?</AlertDialogTitle>
                <AlertDialogDescription>
                  This permanently removes <strong>{dishToDelete?.name}</strong> from your kitchen
                  menu and hides it from customers immediately. Past order history stays intact.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deletingDish}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-white hover:bg-destructive/90"
                  disabled={deletingDish}
                  onClick={async (e) => {
                    e.preventDefault();
                    if (!dishToDelete) return;
                    setDeletingDish(true);
                    try {
                      await deleteVendorMenuItemFn({ data: { itemId: dishToDelete.id } });
                      await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                      ]);
                      toast.success(`${dishToDelete.name} deleted from your menu.`);
                      setDishToDelete(null);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not delete dish.");
                    } finally {
                      setDeletingDish(false);
                    }
                  }}
                >
                  {deletingDish ? "Deleting..." : "Delete dish"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <FloatingPrepCountdownCircle
          orders={activeBatchOrders.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            status: o.status,
            createdAt: o.createdAt ?? new Date().toISOString(),
            updatedAt: o.updatedAt,
            prepMinutes:
              o.vendorPrepMinutes ?? vendorPortalData?.kitchenControls?.prepMinutes ?? 25,
            subtitle: o.customerLabel,
          }))}
          perspective="vendor"
          onOrderCountdownComplete={(completedOrderId) => {
            const target = activeBatchOrders.find((o) => o.id === completedOrderId);
            if (!target || target.status !== "preparing") return;
            void updateOrderStatus(
              target,
              "ready",
              `${target.orderNumber} prep timer hit 00:00 — marked ready for dispatch riders!`,
            );
          }}
        />
      </div>
    </DataLoadGate>
  );
}
