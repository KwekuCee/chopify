import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ReceiptText,
  ArrowRight,
  Search,
  Star,
  X,
  XCircle,
  MessageCircle,
  RotateCcw,
  Bike,
  CreditCard,
  Smartphone,
  Copy,
  CheckCircle2,
  ChevronUp,
  Utensils,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Heart,
  Wallet,
} from "lucide-react";
import { catalogOptions, getVendorMomoNumber, pageHead, PILOT_SITE } from "@/lib/catalog";
import {
  COURIER_TIP_PRESETS_PESEWAS,
  customerFoodPayablePesewas,
  isCourierTipWindowOpen,
  money,
  resolveKorapayOrderCharge,
  validateCourierTipPesewas,
} from "@/lib/money";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import { DirectMomoStkBox } from "@/components/chopgate/direct-momo-stk-box";
import { OrderIssueReportModal } from "@/components/chopgate/customer-modern-widgets";
import { DataLoadGate, PageFieldsBlurPlaceholder } from "@/components/chopgate/loading-veil";
import { loadFavouriteDishes, toggleFavouriteDish } from "@/lib/customer-favourites";
import { clearOrderTrackingNotifications } from "@/hooks/use-web-push";
import {
  beginCourierTipKorapayFn,
  beginCustomerOrderKorapayFn,
  cancelCustomerConnectedOrderFn,
  checkKorapayOrderPaymentStatusFn,
  getCustomerWalletFn,
  getMyConnectedOrdersFn,
  getPublicOpsConfigFn,
  payOrderWithCustomerWalletFn,
  rateOrderCourierFn,
  rateOrderVendorFn,
  respondToCustomOrderQuoteFn,
  submitCustomerMomoReferenceFn,
  uploadOrderPaymentScreenshotFn,
} from "@/lib/ops.functions";
import {
  ActiveDeliveryCard,
  DeliveryDetailsPanel,
  LiveRouteMapView,
  RecentDeliveryCard,
  type TrackingOrderView,
} from "@/components/chopgate/delivery-tracker";
import { OrderRatingSheet } from "@/components/chopgate/order-rating-sheet";
import { FloatingPrepCountdownCircle } from "@/components/chopgate/prep-countdown-strip";
import { createClientIdempotencyKey, useActionLock } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

type OrderLineItem = {
  id: string;
  name: string;
  quantity: number;
  price_pesewas: number;
};

export const Route = createFileRoute("/orders")({
  validateSearch: z.object({
    order: z.string().optional(),
    q: z.string().optional(),
  }),
  head: () =>
    pageHead(
      "Live delivery tracking & orders",
      "Track your Chopify kitchen prep, live courier route, courier contact, and 4-digit handover code.",
      undefined,
      "/orders",
      { noindex: true },
    ),
  component: Orders,
});

function Orders() {
  const navigate = useNavigate();
  const { user, account, ready, openAuthForRole, signOutSession, add } = useChopGate();
  const routeSearch = Route.useSearch();
  const isCustomerSession = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");
  const queryClient = useQueryClient();

  const [vendorRatingDraft, setVendorRatingDraft] = useState<Record<string, number>>({});
  const [vendorCommentDraft, setVendorCommentDraft] = useState<Record<string, string>>({});
  const [dishRatingDraft, setDishRatingDraft] = useState<Record<string, Record<string, number>>>(
    {},
  );
  const [submittingVendorRatingId, setSubmittingVendorRatingId] = useState<string | null>(null);
  const [courierRatingDraft, setCourierRatingDraft] = useState<Record<string, number>>({});
  const [courierCommentDraft, setCourierCommentDraft] = useState<Record<string, string>>({});
  const [submittingCourierRatingId, setSubmittingCourierRatingId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<"all" | "active" | "completed">("all");
  const [searchQuery, setSearchQuery] = useState(routeSearch.q ?? "");
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string>(routeSearch.order ?? "");
  const [momoReferenceDrafts, setMomoReferenceDrafts] = useState<Record<string, string>>({});
  const [tipDraftGhs, setTipDraftGhs] = useState<Record<string, string>>({});
  const [tippingOrderId, setTippingOrderId] = useState<string | null>(null);
  const [issueOrderOpen, setIssueOrderOpen] = useState(false);
  const [favDishIds, setFavDishIds] = useState<string[]>(() =>
    loadFavouriteDishes(account?.id ?? user?.id).map((d) => d.dishId),
  );
  const [openTipStkOrderId, setOpenTipStkOrderId] = useState<string | null>(null);
  const [uploadingReceiptId, setUploadingReceiptId] = useState<string | null>(null);
  const [korapayEmailDrafts, setKorapayEmailDrafts] = useState<Record<string, string>>({});
  const [verifyingMoolreOrderId, setVerifyingMoolreOrderId] = useState<string | null>(null);
  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const [tipErrors, setTipErrors] = useState<Record<string, string>>({});
  const [dismissedCourierRatingIds, setDismissedCourierRatingIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = JSON.parse(window.localStorage.getItem("cg_dismissed_courier_ratings") || "[]");
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const [dismissedVendorRatingIds, setDismissedVendorRatingIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = JSON.parse(window.localStorage.getItem("cg_dismissed_vendor_ratings") || "[]");
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const [dismissedTipOrderIds, setDismissedTipOrderIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = JSON.parse(window.localStorage.getItem("cg_dismissed_tips") || "[]");
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const persistDismissed = (key: string, next: string[]) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(next.slice(-100)));
    } catch {
      // ignore storage errors
    }
  };
  const actionLock = useActionLock();
  const lastMoolreVerifyAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (routeSearch.order) setSelectedOrderNumber(routeSearch.order);
  }, [routeSearch.order]);

  useEffect(() => {
    if (routeSearch.q !== undefined) setSearchQuery(routeSearch.q);
  }, [routeSearch.q]);

  const { data: catalog } = useQuery(catalogOptions);
  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 15_000,
  });
  const {
    data: connectedOrders,
    isPending: connectedOrdersPending,
    isFetching: connectedOrdersFetching,
  } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerSession,
    queryFn: () => getMyConnectedOrdersFn(),
    refetchInterval: (query) => {
      const list = query.state.data ?? [];
      const hasActive = list.some((o) => !["delivered", "cancelled", "locked"].includes(o.status));
      return hasActive ? 2_000 : 30_000;
    },
    refetchOnMount: "always",
  });
  const [ordersVisitSettled, setOrdersVisitSettled] = useState(
    () => !isCustomerSession || !connectedOrdersFetching,
  );
  const [tipClockMs, setTipClockMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTipClockMs(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!isCustomerSession) return;
    if (!connectedOrdersFetching) {
      setOrdersVisitSettled(true);
    }
  }, [isCustomerSession, connectedOrdersFetching]);

  useEffect(() => {
    if (!isCustomerSession) return;
    const channel = supabase
      .channel("chopify-live-orders-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chopgate_live_orders" },
        () => {
          void queryClient.invalidateQueries({
            queryKey: ["connected-orders", account?.id ?? user?.id],
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isCustomerSession, queryClient, account?.id, user?.id]);
  const { data, error, isLoading } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user && isCustomerSession,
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

  const connectedByNumber = new Map((connectedOrders ?? []).map((co) => [co.orderNumber, co]));

  const mergedOrders: TrackingOrderView[] = (() => {
    const byNumber = new Map<string, TrackingOrderView>();

    for (const o of data ?? []) {
      const connected = connectedByNumber.get(o.order_number);
      const items = Array.isArray(o.items) ? (o.items as unknown as OrderLineItem[]) : [];
      const vendorName =
        connected?.vendorName ||
        catalog?.vendors.find((v) => v.id === o.vendor_id)?.name ||
        o.vendor_id;

      byNumber.set(o.order_number, {
        id: o.id,
        orderNumber: o.order_number,
        vendorId: o.vendor_id,
        vendorName,
        customerName: connected?.customerName || account?.fullName || "You",
        items,
        foodTotalPesewas: o.food_total_pesewas,
        deliveryFeePesewas: connected?.deliveryFeePesewas ?? o.delivery_fee_pesewas,
        paymentMode: o.payment_mode,
        paymentProvider: connected?.paymentProvider,
        momoConfirmed: connected?.momoConfirmed,
        korapayReference: connected?.korapayReference,
        korapayPaidAt: connected?.korapayPaidAt,
        momoPaymentReference: connected?.momoPaymentReference,
        notes: o.notes,
        dropPoint: connected?.dropPoint || o.drop_point || PILOT_SITE,
        handoverCode: o.handover_code,
        status: connected?.status ?? o.status,
        createdAt: o.created_at,
        updatedAt: connected?.updatedAt,
        deliveryType: connected?.deliveryType,
        deliveryWindow: connected?.deliveryWindow,
        requestedDeliveryTime: connected?.requestedDeliveryTime,
        assignedCourierId: connected?.assignedCourierId,
        assignedCourierName: connected?.assignedCourierName,
        assignedCourierPhone: connected?.assignedCourierPhone,
        assignedCourierPhotoUrl: connected?.assignedCourierPhotoUrl,
        assignedCourierRating: connected?.assignedCourierRating,
        assignedCourierRatingCount: connected?.assignedCourierRatingCount,
        deliveryProofMethod: connected?.deliveryProofMethod,
        deliveryProofPhotoUrl: connected?.deliveryProofPhotoUrl,
        deliveryProofNote: connected?.deliveryProofNote,
        courierRating: connected?.courierRating,
        courierRatingComment: connected?.courierRatingComment,
        vendorRating: connected?.vendorRating,
        vendorRatingComment: connected?.vendorRatingComment,
        dishRatings: connected?.dishRatings,
        isCustomOrder: connected?.isCustomOrder,
        customOrderBudgetPesewas: connected?.customOrderBudgetPesewas,
        customQuotePesewas: connected?.customQuotePesewas,
        customQuoteBreakdown: connected?.customQuoteBreakdown,
        customQuoteNote: connected?.customQuoteNote,
        customQuoteStatus: connected?.customQuoteStatus,
        dispatchTier: connected?.dispatchTier,
        institutionId: connected?.institutionId,
        institutionName: connected?.institutionName ?? undefined,
        gateId: connected?.gateId,
        gateName: connected?.gateName ?? undefined,
        handoffStage: connected?.handoffStage,
        footCourierName: connected?.footCourierName,
        footCourierPhone: connected?.footCourierPhone,
        vendorAddress: connected?.vendorAddress,
        vendorPrepMinutes: connected?.vendorPrepMinutes,
        vendorLat: connected?.vendorLat,
        vendorLng: connected?.vendorLng,
        customerLat: connected?.customerLat,
        customerLng: connected?.customerLng,
        courierLiveLat: connected?.courierLiveLat,
        courierLiveLng: connected?.courierLiveLng,
        courierLocationUpdatedAt: connected?.courierLocationUpdatedAt,
      });
    }

    for (const co of connectedOrders ?? []) {
      if (!byNumber.has(co.orderNumber)) {
        byNumber.set(co.orderNumber, {
          id: co.id,
          orderNumber: co.orderNumber,
          vendorId: co.vendorId,
          vendorName: co.vendorName,
          customerName: co.customerName,
          items: co.items,
          foodTotalPesewas: co.foodTotalPesewas,
          discountPesewas: co.discountPesewas,
          referralCreditUsedPesewas: co.referralCreditUsedPesewas,
          deliveryFeePesewas: co.deliveryFeePesewas,
          paymentMode: co.paymentMode,
          paymentProvider: co.paymentProvider,
          momoConfirmed: co.momoConfirmed,
          korapayReference: co.korapayReference,
          korapayPaidAt: co.korapayPaidAt,
          momoPaymentReference: co.momoPaymentReference,
          notes: co.notes,
          dropPoint: co.dropPoint || PILOT_SITE,
          handoverCode: co.handoverCode,
          status: co.status,
          createdAt: co.createdAt,
          updatedAt: co.updatedAt,
          deliveryType: co.deliveryType,
          deliveryWindow: co.deliveryWindow,
          requestedDeliveryTime: co.requestedDeliveryTime,
          assignedCourierId: co.assignedCourierId,
          assignedCourierName: co.assignedCourierName,
          assignedCourierPhone: co.assignedCourierPhone,
          assignedCourierPhotoUrl: co.assignedCourierPhotoUrl,
          assignedCourierRating: co.assignedCourierRating,
          assignedCourierRatingCount: co.assignedCourierRatingCount,
          deliveryProofMethod: co.deliveryProofMethod,
          deliveryProofPhotoUrl: co.deliveryProofPhotoUrl,
          deliveryProofNote: co.deliveryProofNote,
          courierRating: co.courierRating,
          courierRatingComment: co.courierRatingComment,
          vendorRating: co.vendorRating,
          vendorRatingComment: co.vendorRatingComment,
          dishRatings: co.dishRatings,
          isCustomOrder: co.isCustomOrder,
          customOrderBudgetPesewas: co.customOrderBudgetPesewas,
          customQuotePesewas: co.customQuotePesewas,
          customQuoteBreakdown: co.customQuoteBreakdown,
          customQuoteNote: co.customQuoteNote,
          customQuoteStatus: co.customQuoteStatus,
          dispatchTier: co.dispatchTier,
          institutionId: co.institutionId,
          institutionName: co.institutionName ?? undefined,
          gateId: co.gateId,
          gateName: co.gateName ?? undefined,
          handoffStage: co.handoffStage,
          footCourierName: co.footCourierName,
          footCourierPhone: co.footCourierPhone,
          vendorAddress: co.vendorAddress,
          vendorPrepMinutes: co.vendorPrepMinutes,
          vendorLat: co.vendorLat,
          vendorLng: co.vendorLng,
          customerLat: co.customerLat,
          customerLng: co.customerLng,
          courierLiveLat: co.courierLiveLat,
          courierLiveLng: co.courierLiveLng,
          courierLocationUpdatedAt: co.courierLocationUpdatedAt,
        });
      }
    }

    return Array.from(byNumber.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  })();

  const activeCount = mergedOrders.filter(
    (o) => !["delivered", "cancelled", "locked"].includes(o.status),
  ).length;
  const deliveredCount = mergedOrders.filter((o) => o.status === "delivered").length;
  const prevStatusByOrderRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const prev = prevStatusByOrderRef.current;
    if (prev.size === 0) {
      mergedOrders.forEach((o) => prev.set(o.orderNumber, o.status));
      return;
    }
    for (const o of mergedOrders) {
      const lastStatus = prev.get(o.orderNumber);
      if (lastStatus && lastStatus !== o.status) {
        if (o.status === "picked_up") {
          toast.success(
            `Order ${o.orderNumber} picked up! ${o.assignedCourierName || "Your rider"} is on the way.`,
            { duration: 6000 },
          );
        } else if (o.status === "at_gate") {
          toast.info(
            `${o.assignedCourierName || "Your delivery rider"} has arrived at ${o.dropPoint}! Show code ${o.handoverCode}.`,
            { duration: 9000 },
          );
        }
      }
      prev.set(o.orderNumber, o.status);
    }
  }, [mergedOrders]);

  const completedOrderNumbersKey = mergedOrders
    .filter((o) => o.status === "delivered" || o.status === "cancelled")
    .map((o) => o.orderNumber)
    .sort()
    .join(",");

  useEffect(() => {
    if (!completedOrderNumbersKey) return;
    void clearOrderTrackingNotifications(completedOrderNumbersKey.split(","));
  }, [completedOrderNumbersKey]);

  const visibleOrders = mergedOrders.filter((o) => {
    const matchesStatus =
      filterMode === "active"
        ? !["delivered", "cancelled", "locked"].includes(o.status)
        : filterMode === "completed"
          ? o.status === "delivered" || o.status === "cancelled" || o.status === "locked"
          : true;
    if (!matchesStatus) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const haystack = [
      o.orderNumber,
      o.vendorName,
      o.dropPoint,
      o.assignedCourierName ?? "",
      ...o.items.map((i) => i.name),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  const completedCount = mergedOrders.filter((o) =>
    ["delivered", "cancelled", "locked"].includes(o.status),
  ).length;
  const activeOrders = visibleOrders.filter(
    (o) => !["delivered", "cancelled", "locked"].includes(o.status),
  );
  const recentOrders = visibleOrders.filter((o) =>
    ["delivered", "cancelled", "locked"].includes(o.status),
  );
  const unratedCourierOrders = mergedOrders.filter(
    (o) =>
      o.status === "delivered" &&
      Boolean(o.assignedCourierId) &&
      o.assignedCourierId !== "admin" &&
      o.courierRating == null &&
      !dismissedCourierRatingIds.includes(o.id),
  );
  const promptCourierOrder = unratedCourierOrders[0] ?? null;
  const unratedVendorOrders = mergedOrders.filter(
    (o) =>
      o.status === "delivered" &&
      o.vendorRating == null &&
      !dismissedVendorRatingIds.includes(o.id),
  );
  const promptVendorOrder = !promptCourierOrder ? (unratedVendorOrders[0] ?? null) : null;

  const userCollapsedOrderRef = useRef(false);
  const firstActiveOrderNumber = activeOrders[0]?.orderNumber ?? "";

  useEffect(() => {
    if (selectedOrderNumber || userCollapsedOrderRef.current || !firstActiveOrderNumber) return;
    setSelectedOrderNumber(firstActiveOrderNumber);
  }, [selectedOrderNumber, firstActiveOrderNumber]);

  const focusedOrder = selectedOrderNumber
    ? (visibleOrders.find((o) => o.orderNumber === selectedOrderNumber) ??
      mergedOrders.find((o) => o.orderNumber === selectedOrderNumber) ??
      null)
    : null;

  const focusedConnected = focusedOrder
    ? connectedByNumber.get(focusedOrder.orderNumber)
    : undefined;
  const focusedConnectedId = focusedConnected?.id;

  // Automatically verify any unpaid Moolre order (especially when returning from Moolre hosted checkout
  // or opening an order in Track) so confirmed payments never get stuck asking to pay again.
  const pendingMoolreTargetsKey = (connectedOrders ?? [])
    .filter(
      (o) =>
        o.paymentMode === "momo" &&
        o.paymentProvider === "korapay" &&
        !o.momoConfirmed &&
        (Boolean(o.korapayReference) || Boolean(o.korapayReferences?.length)) &&
        !["cancelled", "delivered"].includes(o.status),
    )
    .map((o) => `${o.id}:${o.korapayReference ?? o.korapayReferences?.[0] ?? ""}`)
    .sort()
    .join("|");

  useEffect(() => {
    if (!isCustomerSession || !pendingMoolreTargetsKey) return;
    let cancelled = false;

    const verifyPendingOrders = async (force = false) => {
      const candidates = (connectedOrders ?? []).filter(
        (o) =>
          o.paymentMode === "momo" &&
          o.paymentProvider === "korapay" &&
          !o.momoConfirmed &&
          (Boolean(o.korapayReference) || Boolean(o.korapayReferences?.length)) &&
          !["cancelled", "delivered"].includes(o.status),
      );
      if (candidates.length === 0) return;

      // Prioritize the currently focused order if it is pending verification.
      const orderedCandidates = focusedConnectedId
        ? [
            ...candidates.filter((c) => c.id === focusedConnectedId),
            ...candidates.filter((c) => c.id !== focusedConnectedId),
          ]
        : candidates;

      for (const candidate of orderedCandidates.slice(0, 3)) {
        if (cancelled) return;
        const primaryRef = candidate.korapayReference ?? candidate.korapayReferences?.[0] ?? "";
        const refKey = `${candidate.id}:${primaryRef}`;
        const lastAt = lastMoolreVerifyAtRef.current[refKey] ?? 0;
        if (!force && Date.now() - lastAt < 12_000) continue;
        lastMoolreVerifyAtRef.current[refKey] = Date.now();

        if (candidate.id === focusedConnectedId) {
          setVerifyingMoolreOrderId(candidate.id);
        }
        try {
          const res = await checkKorapayOrderPaymentStatusFn({
            data: {
              orderId: candidate.id,
              ...(primaryRef ? { reference: primaryRef } : {}),
            },
          });
          if (cancelled) return;
          if (res.settled) {
            toast.success(res.message || "Payment verified!");
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
              queryClient.invalidateQueries({ queryKey: ["orders"] }),
              queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
              queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
              queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
            ]);
          }
        } catch {
          // Silent background check; user can still tap the manual confirm button
        } finally {
          if (!cancelled && candidate.id === focusedConnectedId) {
            setVerifyingMoolreOrderId((prev) => (prev === candidate.id ? null : prev));
          }
        }
      }
    };

    void verifyPendingOrders(false);

    const onWindowReturn = () => {
      if (document.visibilityState === "visible") {
        void verifyPendingOrders(true);
      }
    };
    window.addEventListener("focus", onWindowReturn);
    document.addEventListener("visibilitychange", onWindowReturn);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onWindowReturn);
      document.removeEventListener("visibilitychange", onWindowReturn);
    };
  }, [
    isCustomerSession,
    pendingMoolreTargetsKey,
    focusedConnectedId,
    connectedOrders,
    queryClient,
  ]);

  const toggleSelectOrder = (orderNumber: string) => {
    setSelectedOrderNumber((prev) => {
      const next = prev === orderNumber ? "" : orderNumber;
      userCollapsedOrderRef.current = next === "";
      return next;
    });
  };

  const submitCourierRating = async (order: TrackingOrderView) => {
    const stars = courierRatingDraft[order.id] ?? 0;
    if (stars < 1 || stars > 5) {
      toast.error("Select a rating from 1 to 5 stars first.");
      return;
    }
    const connected = connectedByNumber.get(order.orderNumber);
    const comment = (courierCommentDraft[order.id] ?? "").trim();
    setSubmittingCourierRatingId(order.id);
    try {
      await rateOrderCourierFn({
        data: {
          orderId: connected?.id ?? order.id,
          orderNumber: order.orderNumber,
          rating: stars,
          ...(comment ? { comment } : {}),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
      ]);
      toast.success(`Thanks — ${stars}-star courier rating saved.`);
    } catch (err) {
      toast.error(
        reportAndFormatError(
          "orders.rate-courier",
          err,
          "We couldn't save your courier rating right now. Please try again.",
          "order",
        ),
      );
    } finally {
      setSubmittingCourierRatingId(null);
    }
  };
  const submitVendorRating = async (order: TrackingOrderView) => {
    const stars = vendorRatingDraft[order.id] ?? 0;
    if (stars < 1 || stars > 5) {
      toast.error("Select a kitchen rating from 1 to 5 stars first.");
      return;
    }
    const connected = connectedByNumber.get(order.orderNumber);
    const comment = (vendorCommentDraft[order.id] ?? "").trim();
    const draftDishes = dishRatingDraft[order.id] ?? {};
    const dishRatings = Object.entries(draftDishes)
      .filter(([, score]) => Number.isInteger(score) && score >= 1 && score <= 5)
      .map(([menuItemId, score]) => ({ menuItemId, rating: score }));
    setSubmittingVendorRatingId(order.id);
    try {
      await rateOrderVendorFn({
        data: {
          orderId: connected?.id ?? order.id,
          orderNumber: order.orderNumber,
          rating: stars,
          ...(comment ? { comment } : {}),
          ...(dishRatings.length > 0 ? { dishRatings } : {}),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
      ]);
      toast.success(`Thanks — ${stars}-star kitchen rating saved.`);
    } catch (err) {
      toast.error(
        reportAndFormatError(
          "orders.rate-vendor",
          err,
          "We couldn't save your kitchen rating right now. Please try again.",
          "order",
        ),
      );
    } finally {
      setSubmittingVendorRatingId(null);
    }
  };

  const { data: customerWallet } = useQuery({
    queryKey: ["customer-wallet", account?.id],
    queryFn: () => getCustomerWalletFn(),
    enabled: Boolean(account?.id && account.role === "customer"),
    staleTime: 10_000,
  });
  const walletBalancePesewas = customerWallet?.balancePesewas ?? 0;

  const payWithWalletMutation = useMutation({
    mutationFn: (orderId: string) => payOrderWithCustomerWalletFn({ data: { orderId } }),
    onSuccess: async (res) => {
      toast.success(`Order ${res.order.orderNumber} paid from your Chopify Wallet!`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["orders"] }),
        queryClient.invalidateQueries({ queryKey: ["customer-wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
      ]);
    },
    onError: (err, orderId) => {
      const msg = reportAndFormatError(
        "orders.wallet-pay",
        err,
        "We couldn't complete Chopify Wallet payment right now. Please try again.",
        "payment",
      );
      setPaymentErrors((prev) => ({ ...prev, [orderId]: msg }));
      toast.error(msg);
    },
  });

  const payKorapayMutation = useMutation({
    mutationFn: async (input: { orderId: string; customerEmail?: string }) => {
      const resolvedEmail = (input.customerEmail || account?.email || user?.email || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
        throw new Error("Enter a valid receipt email address to continue to payment.");
      }
      setPaymentErrors((prev) => {
        if (!prev[input.orderId]) return prev;
        const next = { ...prev };
        delete next[input.orderId];
        return next;
      });
      return beginCustomerOrderKorapayFn({
        data: {
          orderId: input.orderId,
          customerEmail: resolvedEmail,
          idempotencyKey: createClientIdempotencyKey("order_moolre"),
        },
      });
    },
    onSuccess: (checkout) => {
      toast.success("Redirecting to secure checkout…");
      window.location.assign(checkout.checkoutUrl);
    },
    onError: (error, variables) => {
      const msg = reportAndFormatError(
        "orders.moolre-checkout",
        error,
        "We couldn't open online checkout right now. Try again or use the MoMo PIN prompt.",
        "payment",
      );
      setPaymentErrors((prev) => ({ ...prev, [variables.orderId]: msg }));
    },
  });

  const momoReferenceMutation = useMutation({
    mutationFn: (input: { orderId: string; reference?: string }) =>
      submitCustomerMomoReferenceFn({ data: input }),
    onSuccess: async ({ orderId, reference }) => {
      if (reference) {
        setMomoReferenceDrafts((drafts) => ({ ...drafts, [orderId]: reference }));
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      toast.success("Marked as paid. The vendor will confirm receipt and process your order.");
    },
    onError: (error) =>
      toast.error(
        reportAndFormatError(
          "orders.momo-reference",
          error,
          "We couldn't save your MoMo reference right now. Please try again.",
          "payment",
        ),
      ),
  });

  return (
    <div className="simple-page dashboard-page cg-orders-page cg-app-orders">
      <div className="cg-orders-hero-banner">
        <div className="min-w-0">
          <span className="block text-[10.5px] font-bold uppercase tracking-wider text-[var(--dashboard-gold)]">
            Live delivery tracker
          </span>
          <h1 className="mt-1 text-[22px] sm:text-[26px] font-extrabold tracking-tight text-white leading-tight">
            Track your lunch<span className="text-[var(--dashboard-gold)]">.</span>
          </h1>
          <p className="mt-1 text-xs text-white/80">
            Follow kitchen prep, live courier status, and your 4-digit handover PIN.
          </p>
        </div>
        {isCustomerSession && mergedOrders.length > 0 && (
          <div className="cg-orders-hero-stats">
            <div>
              <small>Active</small>
              <strong className="tabular-nums">{activeCount}</strong>
            </div>
            <div>
              <small>Delivered</small>
              <strong className="tabular-nums">{deliveredCount}</strong>
            </div>
            <div>
              <small>Total</small>
              <strong className="tabular-nums">{mergedOrders.length}</strong>
            </div>
          </div>
        )}
      </div>

      {!ready && !isCustomerSession && !isWrongRole ? (
        <DataLoadGate loading={true} label="Loading your orders…">
          <PageFieldsBlurPlaceholder rows={3} />
        </DataLoadGate>
      ) : !isCustomerSession ? (
        <div className="empty-state">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary text-primary">
            <ReceiptText size={28} />
          </div>
          <h2>
            {isWrongRole && account
              ? `Signed in as ${account.role}`
              : "Track every lunch drop live."}
          </h2>
          {!isWrongRole && (
            <p>
              Sign in to follow your courier in real time and view your private 4-digit handover
              PIN.
            </p>
          )}
          {isWrongRole && account ? (
            <div className="ops-actions justify-center">
              <button
                type="button"
                className="primary-button"
                onClick={async () => {
                  await signOutSession();
                  openAuthForRole("customer", "signin");
                }}
              >
                Switch to Customer account
                <ArrowRight size={18} />
              </button>
              <Link
                to={account.role === "vendor" ? "/vendor" : "/courier"}
                className="outline-button"
              >
                Go to {account.role === "vendor" ? "Vendor" : "Courier"} portal
              </Link>
            </div>
          ) : (
            <button className="primary-button" onClick={() => openAuthForRole("customer")}>
              Sign in to track orders
              <ArrowRight size={18} />
            </button>
          )}
        </div>
      ) : ((isLoading || connectedOrdersPending) && !connectedOrders && !data) ||
        (!ordersVisitSettled && connectedOrdersFetching && mergedOrders.length === 0) ? (
        <DataLoadGate loading={true} label="Loading your live orders and courier routes…">
          <PageFieldsBlurPlaceholder rows={3} />
        </DataLoadGate>
      ) : error && !connectedOrders?.length ? (
        <div className="preview-alert">
          Your orders could not load. Please refresh to try again.
        </div>
      ) : mergedOrders.length ? (
        <DataLoadGate
          loading={!ordersVisitSettled && connectedOrdersFetching}
          label="Refreshing live order status…"
        >
          <div className="space-y-6">
            {/* Search & Filter Toolbar */}
            <div className="cg-app-orders-toolbar">
              <div className="cg-app-search-bar mb-0 flex-1">
                <Search size={17} className="shrink-0 text-muted-foreground" />
                <input
                  aria-label="Track by order number, kitchen, or dish"
                  placeholder="Track order #CH-..., kitchen, or dish..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="cg-search-clear"
                    aria-label="Clear order search"
                    onClick={() => setSearchQuery("")}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <div className="cg-vendor-cat-pills my-0" role="tablist" aria-label="Filter orders">
                {[
                  { id: "all" as const, label: `All (${mergedOrders.length})` },
                  { id: "active" as const, label: `Ongoing (${activeCount})` },
                  { id: "completed" as const, label: `Completed (${completedCount})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filterMode === tab.id}
                    className={`cg-pill-tab ${filterMode === tab.id ? "is-active" : ""}`}
                    onClick={() => setFilterMode(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clickable Active & Recent Deliveries with inline expandable details directly beneath the clicked order */}
            {(() => {
              const expandedOrderPanel = focusedOrder ? (
                <div
                  className="relative w-full max-w-full min-w-0 space-y-3 rounded-2xl border border-primary/25 bg-card p-3 sm:p-4 shadow-sm"
                  aria-label={`Live tracking for ${focusedOrder.orderNumber}`}
                >
                  <div className="flex justify-end -mb-1">
                    <button
                      type="button"
                      aria-label="Collapse order details"
                      title="Collapse"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-background text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      onClick={() => {
                        userCollapsedOrderRef.current = true;
                        setSelectedOrderNumber("");
                      }}
                    >
                      <ChevronUp size={16} />
                    </button>
                  </div>
                  <div className="space-y-4">
                    <LiveRouteMapView order={focusedOrder} catalogItems={catalog?.items} />

                    <DeliveryDetailsPanel
                      order={focusedOrder}
                      onClearNotification={() => {
                        void clearOrderTrackingNotifications([focusedOrder.orderNumber]);
                        toast.success(`Notification cleared for ${focusedOrder.orderNumber}.`);
                      }}
                      extraActions={
                        focusedOrder.status === "cancelled" ? undefined : (
                          <>
                            {focusedConnected?.isCustomOrder &&
                              focusedConnected.customQuoteStatus === "pending_vendor" &&
                              !["cancelled", "delivered"].includes(focusedConnected.status) && (
                                <div className="cg-kv-card space-y-2 border-primary/25 bg-primary/5">
                                  <strong className="block text-xs text-foreground">
                                    Waiting for {focusedConnected.vendorName} to set item prices
                                  </strong>
                                </div>
                              )}

                            {focusedConnected?.customQuoteStatus === "quoted" &&
                              focusedConnected.customQuotePesewas &&
                              !["cancelled", "delivered"].includes(focusedConnected.status) && (
                                <div className="cg-kv-card space-y-3 border-primary/35 bg-muted/50">
                                  <div>
                                    <span className="eyebrow">CUSTOM ORDER QUOTE RECEIVED</span>
                                    <strong className="mt-1 block text-base text-foreground tabular-nums">
                                      Kitchen price: {money(focusedConnected.customQuotePesewas)}
                                    </strong>
                                    <span className="text-xs text-muted-foreground">
                                      Your initial estimate:{" "}
                                      <span className="tabular-nums">
                                        {money(
                                          focusedConnected.customOrderBudgetPesewas ??
                                            focusedConnected.foodTotalPesewas,
                                        )}
                                      </span>
                                      {focusedConnected.customQuoteNote
                                        ? ` · "${focusedConnected.customQuoteNote}"`
                                        : ""}
                                    </span>
                                  </div>

                                  {focusedConnected.customQuoteBreakdown &&
                                    focusedConnected.customQuoteBreakdown.length > 0 && (
                                      <ul className="space-y-1 rounded-xl border border-border bg-background p-3 text-xs">
                                        {focusedConnected.customQuoteBreakdown.map((item, idx) => (
                                          <li
                                            key={`${item.name}-${idx}`}
                                            className="flex items-center justify-between gap-2"
                                          >
                                            <span className="text-foreground font-medium">
                                              {item.name}
                                            </span>
                                            <strong className="tabular-nums text-foreground">
                                              {money(item.pricePesewas)}
                                            </strong>
                                          </li>
                                        ))}
                                      </ul>
                                    )}

                                  {focusedConnected.paymentProvider === "korapay" ? (
                                    (() => {
                                      const quoteCharge =
                                        resolveKorapayOrderCharge(focusedConnected);
                                      const quotePayable = quoteCharge.payable
                                        ? quoteCharge.chargePesewas
                                        : (focusedConnected.customQuotePesewas ??
                                          focusedConnected.foodTotalPesewas);
                                      return (
                                        <div className="space-y-2.5">
                                          <DirectMomoStkBox
                                            purpose="customer_order"
                                            targetId={focusedConnected.id}
                                            orderIdForStatusCheck={focusedConnected.id}
                                            existingReference={focusedConnected.korapayReference}
                                            amountPesewas={quotePayable}
                                            defaultName={account?.fullName ?? ""}
                                            defaultPhone={
                                              focusedConnected.deliveryContactPhone ||
                                              account?.phone ||
                                              ""
                                            }
                                            defaultEmail={
                                              korapayEmailDrafts[focusedConnected.id] ??
                                              account?.email ??
                                              user?.email ??
                                              ""
                                            }
                                            showEmailInput={!account?.email && !user?.email}
                                            onEmailChange={(email) =>
                                              setKorapayEmailDrafts((drafts) => ({
                                                ...drafts,
                                                [focusedConnected.id]: email,
                                              }))
                                            }
                                            fallbackPending={payKorapayMutation.isPending}
                                            fallbackLabel={`Pay ${money(quotePayable)} online`}
                                            onFallbackCheckout={(email) =>
                                              payKorapayMutation.mutate({
                                                orderId: focusedConnected.id,
                                                customerEmail: email,
                                              })
                                            }
                                            onSettled={async () => {
                                              await Promise.all([
                                                queryClient.invalidateQueries({
                                                  queryKey: ["connected-orders"],
                                                }),
                                                queryClient.invalidateQueries({
                                                  queryKey: ["orders"],
                                                }),
                                                queryClient.invalidateQueries({
                                                  queryKey: ["vendor-portal-data"],
                                                }),
                                                queryClient.invalidateQueries({
                                                  queryKey: ["admin-dashboard-data"],
                                                }),
                                                queryClient.invalidateQueries({
                                                  queryKey: ["courier-portal-data"],
                                                }),
                                              ]);
                                            }}
                                          />
                                          <button
                                            type="button"
                                            className="outline-button min-h-[44px] w-full text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
                                            disabled={actionLock.isBusy(
                                              `quote:${focusedConnected.id}`,
                                            )}
                                            onClick={() =>
                                              void actionLock.runLocked(
                                                `quote:${focusedConnected.id}`,
                                                async () => {
                                                  try {
                                                    await respondToCustomOrderQuoteFn({
                                                      data: {
                                                        orderId: focusedConnected.id,
                                                        action: "decline",
                                                      },
                                                    });
                                                    await queryClient.invalidateQueries({
                                                      queryKey: ["connected-orders"],
                                                    });
                                                    toast.success(
                                                      "Quote declined and order cancelled.",
                                                    );
                                                  } catch (err) {
                                                    toast.error(
                                                      reportAndFormatError(
                                                        "orders.decline-quote",
                                                        err,
                                                        "We couldn't decline this quote right now. Please try again.",
                                                        "order",
                                                      ),
                                                    );
                                                  }
                                                },
                                              )
                                            }
                                          >
                                            {actionLock.isBusy(`quote:${focusedConnected.id}`)
                                              ? "Declining…"
                                              : "Decline & cancel"}
                                          </button>
                                        </div>
                                      );
                                    })()
                                  ) : (
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        className="primary-button min-h-[44px] flex-1 text-xs"
                                        disabled={actionLock.isBusy(`quote:${focusedConnected.id}`)}
                                        onClick={() =>
                                          void actionLock.runLocked(
                                            `quote:${focusedConnected.id}`,
                                            async () => {
                                              try {
                                                await respondToCustomOrderQuoteFn({
                                                  data: {
                                                    orderId: focusedConnected.id,
                                                    action: "approve",
                                                  },
                                                });
                                                await queryClient.invalidateQueries({
                                                  queryKey: ["connected-orders"],
                                                });
                                                toast.success(
                                                  focusedConnected.paymentMode === "cash"
                                                    ? "Price approved! Kitchen has been alerted to start cooking."
                                                    : "Price approved! Send MoMo below to complete payment.",
                                                );
                                              } catch (err) {
                                                toast.error(
                                                  reportAndFormatError(
                                                    "orders.approve-quote",
                                                    err,
                                                    "We couldn't approve this quote right now. Please try again.",
                                                    "order",
                                                  ),
                                                );
                                              }
                                            },
                                          )
                                        }
                                      >
                                        <CheckCircle2 size={15} />
                                        {actionLock.isBusy(`quote:${focusedConnected.id}`)
                                          ? "Saving…"
                                          : focusedConnected.paymentMode === "cash"
                                            ? `Approve ${money(focusedConnected.customQuotePesewas)} (Cash on delivery)`
                                            : `Approve ${money(focusedConnected.customQuotePesewas)} & pay MoMo below`}
                                      </button>
                                      <button
                                        type="button"
                                        className="outline-button min-h-[44px] flex-1 text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
                                        disabled={actionLock.isBusy(`quote:${focusedConnected.id}`)}
                                        onClick={() =>
                                          void actionLock.runLocked(
                                            `quote:${focusedConnected.id}`,
                                            async () => {
                                              try {
                                                await respondToCustomOrderQuoteFn({
                                                  data: {
                                                    orderId: focusedConnected.id,
                                                    action: "decline",
                                                  },
                                                });
                                                await queryClient.invalidateQueries({
                                                  queryKey: ["connected-orders"],
                                                });
                                                toast.success(
                                                  "Quote declined and order cancelled.",
                                                );
                                              } catch (err) {
                                                toast.error(
                                                  reportAndFormatError(
                                                    "orders.decline-quote",
                                                    err,
                                                    "We couldn't decline this quote right now. Please try again.",
                                                    "order",
                                                  ),
                                                );
                                              }
                                            },
                                          )
                                        }
                                      >
                                        {actionLock.isBusy(`quote:${focusedConnected.id}`)
                                          ? "Working…"
                                          : "Decline & cancel"}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                            {focusedConnected?.paymentMode === "momo" &&
                              focusedConnected.momoConfirmed &&
                              !["cancelled", "delivered"].includes(focusedConnected.status) && (
                                <div className="cg-kv-card flex items-center justify-between gap-2 border-emerald-500/30 bg-emerald-500/10">
                                  <strong className="flex items-center gap-1.5 text-xs text-foreground">
                                    <ShieldCheck
                                      size={15}
                                      className="shrink-0 text-emerald-600 dark:text-emerald-400"
                                    />
                                    Payment confirmed
                                  </strong>
                                  <strong className="text-xs font-bold tabular-nums text-foreground">
                                    {money(customerFoodPayablePesewas(focusedConnected))}
                                  </strong>
                                </div>
                              )}

                            {focusedConnected?.paymentMode === "momo" &&
                              !focusedConnected.momoConfirmed &&
                              !["cancelled", "delivered"].includes(focusedConnected.status) &&
                              !(
                                focusedConnected.isCustomOrder &&
                                focusedConnected.customQuoteStatus === "pending_vendor"
                              ) &&
                              !(
                                focusedConnected.paymentProvider === "korapay" &&
                                focusedConnected.customQuoteStatus === "quoted"
                              ) &&
                              (() => {
                                const isInstantOrder =
                                  focusedConnected.paymentProvider === "manual_momo";
                                const orderCharge = resolveKorapayOrderCharge(focusedConnected);
                                const payablePesewas = orderCharge.payable
                                  ? orderCharge.chargePesewas
                                  : customerFoodPayablePesewas(focusedConnected);
                                const vendorInfo = publicOps?.extraVendors.find(
                                  (v) => v.id === focusedConnected.vendorId,
                                );
                                const vendorMomo =
                                  vendorInfo?.momoNumber ||
                                  getVendorMomoNumber(focusedConnected.vendorId);
                                const alreadyMarked = Boolean(
                                  focusedConnected.customerMarkedPaidAt ||
                                  focusedConnected.momoPaymentReference,
                                );
                                if (isInstantOrder) {
                                  return (
                                    <div className="cg-kv-card space-y-2.5">
                                      <strong className="flex items-center gap-1.5 text-xs">
                                        <Smartphone size={14} />
                                        {alreadyMarked
                                          ? `Marked paid — waiting for ${focusedConnected.vendorName} to confirm`
                                          : `Instant MoMo · Send directly to ${focusedConnected.vendorName}`}
                                      </strong>
                                      <p className="small m-0">
                                        <strong className="tabular-nums">
                                          {money(payablePesewas)}
                                        </strong>{" "}
                                        · <strong>{vendorMomo || "Vendor MoMo"}</strong>
                                        {vendorInfo?.momoAccountName
                                          ? ` (${vendorInfo.momoAccountName})`
                                          : ""}{" "}
                                        · Ref <strong>{focusedConnected.orderNumber}</strong>
                                      </p>
                                      {vendorMomo && (
                                        <button
                                          type="button"
                                          className="outline-button w-full"
                                          onClick={async () => {
                                            try {
                                              await navigator.clipboard.writeText(vendorMomo);
                                              toast.success("Vendor MoMo number copied.");
                                            } catch {
                                              toast.info(`MoMo: ${vendorMomo}`);
                                            }
                                          }}
                                        >
                                          <Copy size={13} /> Copy {vendorMomo}
                                        </button>
                                      )}
                                      <input
                                        className="auth-text-input"
                                        aria-label="Optional MoMo transaction reference"
                                        placeholder="Optional MoMo transaction ID / reference"
                                        maxLength={80}
                                        value={
                                          momoReferenceDrafts[focusedConnected.id] ??
                                          focusedConnected.momoPaymentReference ??
                                          ""
                                        }
                                        onChange={(event) =>
                                          setMomoReferenceDrafts((drafts) => ({
                                            ...drafts,
                                            [focusedConnected.id]: event.target.value,
                                          }))
                                        }
                                      />
                                      <label className="block pt-1 text-xs font-semibold text-foreground">
                                        Upload MoMo screenshot (optional)
                                        <input
                                          type="file"
                                          accept="image/png,image/jpeg,image/webp"
                                          disabled={uploadingReceiptId === focusedConnected.id}
                                          className="mt-1 block w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground"
                                          onChange={async (event) => {
                                            const file = event.target.files?.[0];
                                            if (!file) return;
                                            setUploadingReceiptId(focusedConnected.id);
                                            try {
                                              const prepared = await prepareLowDataWebpUpload(
                                                file,
                                                {
                                                  maxDimension: 900,
                                                  quality: 0.72,
                                                },
                                              );
                                              const refValue = (
                                                momoReferenceDrafts[focusedConnected.id] ??
                                                focusedConnected.momoPaymentReference ??
                                                ""
                                              ).trim();
                                              await uploadOrderPaymentScreenshotFn({
                                                data: {
                                                  orderId: focusedConnected.id,
                                                  screenshotUrl: prepared.base64Data,
                                                  ...(refValue ? { reference: refValue } : {}),
                                                },
                                              });
                                              await queryClient.invalidateQueries({
                                                queryKey: ["connected-orders"],
                                              });
                                              toast.success(
                                                "Payment screenshot uploaded! Kitchen can now verify it.",
                                              );
                                            } catch (err) {
                                              toast.error(
                                                reportAndFormatError(
                                                  "orders.upload-receipt",
                                                  err,
                                                  "We couldn't upload your screenshot. Try a smaller JPG or PNG image.",
                                                  "upload",
                                                ),
                                              );
                                            } finally {
                                              setUploadingReceiptId(null);
                                              event.target.value = "";
                                            }
                                          }}
                                        />
                                      </label>
                                      {focusedConnected.paymentScreenshotUrl && (
                                        <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-xs text-muted-foreground">
                                          <img
                                            src={focusedConnected.paymentScreenshotUrl}
                                            alt="Uploaded payment receipt"
                                            className="h-12 w-12 rounded object-cover"
                                          />
                                          <span>
                                            Receipt screenshot attached for vendor review.
                                          </span>
                                        </div>
                                      )}
                                      <button
                                        type="button"
                                        className={
                                          alreadyMarked
                                            ? "outline-button w-full"
                                            : "primary-button min-h-[44px] w-full"
                                        }
                                        disabled={momoReferenceMutation.isPending}
                                        onClick={() => {
                                          const trimmedRef = (
                                            momoReferenceDrafts[focusedConnected.id] ??
                                            focusedConnected.momoPaymentReference ??
                                            ""
                                          ).trim();
                                          momoReferenceMutation.mutate(
                                            trimmedRef
                                              ? {
                                                  orderId: focusedConnected.id,
                                                  reference: trimmedRef,
                                                }
                                              : { orderId: focusedConnected.id },
                                          );
                                        }}
                                      >
                                        <CheckCircle2 size={14} />
                                        {momoReferenceMutation.isPending
                                          ? "Saving…"
                                          : alreadyMarked
                                            ? "Update payment reference"
                                            : "I have sent the MoMo — Mark as paid"}
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <div className="cg-kv-card space-y-2">
                                    {verifyingMoolreOrderId === focusedConnected.id && (
                                      <div className="checkout-info my-0 text-left">
                                        <RefreshCw size={14} className="shrink-0 animate-spin" />
                                        <span className="text-xs">
                                          Checking payment status automatically…
                                        </span>
                                      </div>
                                    )}
                                    {(() => {
                                      const walletTotal =
                                        customerFoodPayablePesewas(focusedConnected) +
                                        focusedConnected.deliveryFeePesewas;
                                      const canUseWallet = walletBalancePesewas >= walletTotal;
                                      if (!account?.id || account.role !== "customer") return null;
                                      return (
                                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2">
                                          <div className="min-w-0 text-xs">
                                            <strong className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200">
                                              <Wallet size={14} /> Chopify Wallet
                                            </strong>
                                            <span className="text-[11px] text-muted-foreground tabular-nums">
                                              Balance: {money(walletBalancePesewas)}
                                            </span>
                                          </div>
                                          {canUseWallet ? (
                                            <button
                                              type="button"
                                              disabled={payWithWalletMutation.isPending}
                                              onClick={() =>
                                                payWithWalletMutation.mutate(focusedConnected.id)
                                              }
                                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                                            >
                                              <Wallet size={13} />
                                              {payWithWalletMutation.isPending
                                                ? "Paying…"
                                                : `Pay ${money(walletTotal)} with Wallet`}
                                            </button>
                                          ) : (
                                            <Link
                                              to="/wallet"
                                              className="text-xs font-semibold text-emerald-700 underline dark:text-emerald-300"
                                            >
                                              Deposit funds
                                            </Link>
                                          )}
                                        </div>
                                      );
                                    })()}
                                    <strong className="flex items-center gap-1.5 text-xs">
                                      <Smartphone size={14} />
                                      {`Pay ${focusedConnected.vendorName} via Mobile Money / Card`}
                                    </strong>
                                    <DirectMomoStkBox
                                      purpose="customer_order"
                                      targetId={focusedConnected.id}
                                      orderIdForStatusCheck={focusedConnected.id}
                                      existingReference={
                                        focusedConnected.korapayReference ||
                                        focusedConnected.korapayReferences?.[0]
                                      }
                                      amountPesewas={payablePesewas}
                                      vendorName={focusedConnected.vendorName}
                                      vendorMomoNumber={vendorMomo}
                                      vendorMomoName={
                                        vendorInfo?.momoAccountName || focusedConnected.vendorName
                                      }
                                      isInstantVendorPayout={false}
                                      defaultName={account?.fullName ?? ""}
                                      defaultPhone={
                                        focusedConnected.deliveryContactPhone ||
                                        account?.phone ||
                                        ""
                                      }
                                      defaultEmail={
                                        korapayEmailDrafts[focusedConnected.id] ??
                                        account?.email ??
                                        user?.email ??
                                        ""
                                      }
                                      showEmailInput={!account?.email && !user?.email}
                                      onEmailChange={(email) =>
                                        setKorapayEmailDrafts((drafts) => ({
                                          ...drafts,
                                          [focusedConnected.id]: email,
                                        }))
                                      }
                                      fallbackPending={payKorapayMutation.isPending}
                                      fallbackLabel={`Pay ${money(payablePesewas)} online`}
                                      korapayError={paymentErrors[focusedConnected.id] ?? null}
                                      onFallbackCheckout={(email) =>
                                        payKorapayMutation.mutate({
                                          orderId: focusedConnected.id,
                                          customerEmail: email,
                                        })
                                      }
                                      onSettled={async () => {
                                        setPaymentErrors((prev) => {
                                          if (!prev[focusedConnected.id]) return prev;
                                          const next = { ...prev };
                                          delete next[focusedConnected.id];
                                          return next;
                                        });
                                        await Promise.all([
                                          queryClient.invalidateQueries({
                                            queryKey: ["connected-orders"],
                                          }),
                                          queryClient.invalidateQueries({ queryKey: ["orders"] }),
                                          queryClient.invalidateQueries({
                                            queryKey: ["vendor-portal-data"],
                                          }),
                                          queryClient.invalidateQueries({
                                            queryKey: ["admin-dashboard-data"],
                                          }),
                                          queryClient.invalidateQueries({
                                            queryKey: ["courier-portal-data"],
                                          }),
                                        ]);
                                      }}
                                    />
                                  </div>
                                );
                              })()}
                            {["preview", "placed", "awaiting_payment", "accepted"].includes(
                              focusedOrder.status,
                            ) && (
                              <button
                                type="button"
                                className="outline-button w-full"
                                disabled={actionLock.isBusy(`cancel:${focusedOrder.id}`)}
                                onClick={() =>
                                  void actionLock.runLocked(
                                    `cancel:${focusedOrder.id}`,
                                    async () => {
                                      try {
                                        await cancelCustomerConnectedOrderFn({
                                          data: {
                                            orderId: focusedConnected?.id ?? focusedOrder.id,
                                            orderNumber: focusedOrder.orderNumber,
                                          },
                                        });
                                        if (user) {
                                          await supabase
                                            .from("preview_orders")
                                            .update({ status: "cancelled" })
                                            .eq("id", focusedOrder.id);
                                        }
                                        await Promise.all([
                                          queryClient.invalidateQueries({
                                            queryKey: ["connected-orders"],
                                          }),
                                          queryClient.invalidateQueries({ queryKey: ["orders"] }),
                                          queryClient.invalidateQueries({
                                            queryKey: ["admin-dashboard-data"],
                                          }),
                                          queryClient.invalidateQueries({
                                            queryKey: ["vendor-portal-data"],
                                          }),
                                          queryClient.invalidateQueries({
                                            queryKey: ["courier-portal-data"],
                                          }),
                                        ]);
                                        toast.success(`${focusedOrder.orderNumber} cancelled.`);
                                      } catch (err) {
                                        toast.error(
                                          reportAndFormatError(
                                            "orders.cancel",
                                            err,
                                            "We couldn't cancel this order right now. Please try again.",
                                            "order",
                                          ),
                                        );
                                      }
                                    },
                                  )
                                }
                              >
                                <XCircle size={15} />
                                {actionLock.isBusy(`cancel:${focusedOrder.id}`)
                                  ? "Cancelling…"
                                  : "Cancel order"}
                              </button>
                            )}

                            {focusedConnected && focusedOrder.status !== "delivered" && (
                              <div className="cg-kv-card space-y-2">
                                {focusedOrder.status !== "delivered" && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-foreground">
                                      Delivery fee
                                    </span>
                                    {focusedConnected.deliveryFeePrepaid ? (
                                      <span className="inline-flex items-center rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                        {focusedConnected.paymentProvider === "wallet"
                                          ? "Delivery paid via Chopify Wallet · GH¢0 at drop"
                                          : "Delivery prepaid online · GH¢0 at drop"}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                                        Pay {money(focusedConnected.deliveryFeePesewas)} cash at
                                        drop
                                      </span>
                                    )}
                                  </div>
                                )}
                                {Array.isArray(focusedConnected.courierQuickNotes) &&
                                  focusedConnected.courierQuickNotes.length > 0 && (
                                    <div
                                      className={`${focusedOrder.status !== "delivered" ? "border-t border-border pt-2 " : ""}space-y-1`}
                                    >
                                      <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                        Courier updates
                                      </span>
                                      {focusedConnected.courierQuickNotes.slice(-4).map((note) => (
                                        <div
                                          key={note.id}
                                          className="flex items-start justify-between gap-2 text-[11px] text-foreground"
                                        >
                                          <span>{note.text}</span>
                                          <span className="shrink-0 text-[10px] text-muted-foreground">
                                            {new Date(note.createdAt).toLocaleTimeString([], {
                                              hour: "2-digit",
                                              minute: "2-digit",
                                            })}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                              </div>
                            )}

                            {focusedConnected &&
                              !dismissedTipOrderIds.includes(focusedConnected.id) &&
                              isCourierTipWindowOpen(
                                {
                                  status: focusedOrder.status,
                                  updatedAt: focusedConnected.updatedAt ?? focusedOrder.updatedAt,
                                  createdAt: focusedConnected.createdAt ?? focusedOrder.createdAt,
                                },
                                tipClockMs,
                              ) &&
                              focusedConnected.assignedCourierId &&
                              focusedConnected.assignedCourierId !== "admin" && (
                                <div className="cg-kv-card space-y-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-foreground">
                                      Tip your courier (5 min window)
                                      {focusedConnected.assignedCourierName
                                        ? ` · ${focusedConnected.assignedCourierName}`
                                        : ""}
                                    </span>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {focusedConnected.courierTipStatus &&
                                        focusedConnected.courierTipPesewas != null && (
                                          <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                                            {money(focusedConnected.courierTipPesewas)} ·{" "}
                                            {focusedConnected.courierTipStatus === "disbursed"
                                              ? "Sent"
                                              : focusedConnected.courierTipStatus ===
                                                  "paid_pending_payout"
                                                ? "Paid"
                                                : focusedConnected.courierTipStatus ===
                                                    "pending_payment"
                                                  ? "Pending"
                                                  : "Failed"}
                                          </span>
                                        )}
                                      <button
                                        type="button"
                                        aria-label="Close tip card"
                                        onClick={() =>
                                          setDismissedTipOrderIds((prev) => {
                                            const next = Array.from(
                                              new Set([...prev, focusedConnected.id]),
                                            );
                                            persistDismissed("cg_dismissed_tips", next);
                                            return next;
                                          })
                                        }
                                        className="flex h-7 w-7 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {COURIER_TIP_PRESETS_PESEWAS.map((preset) => {
                                      const presetGhs = String(preset / 100);
                                      const selected =
                                        (tipDraftGhs[focusedConnected.id] ?? "5") === presetGhs;
                                      return (
                                        <button
                                          key={preset}
                                          type="button"
                                          onClick={() =>
                                            setTipDraftGhs((prev) => ({
                                              ...prev,
                                              [focusedConnected.id]: presetGhs,
                                            }))
                                          }
                                          className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-bold tabular-nums ${
                                            selected
                                              ? "border-primary bg-primary text-primary-foreground"
                                              : "border-border bg-background text-foreground"
                                          }`}
                                        >
                                          {money(preset)}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="ops-form">
                                    <input
                                      type="number"
                                      min={1}
                                      max={20}
                                      step="0.5"
                                      aria-label="Custom courier tip amount in Ghana cedis (GH¢1 to GH¢20)"
                                      placeholder="Custom GH¢ (max 20)"
                                      value={tipDraftGhs[focusedConnected.id] ?? "5"}
                                      onChange={(e) =>
                                        setTipDraftGhs((prev) => ({
                                          ...prev,
                                          [focusedConnected.id]: e.target.value,
                                        }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="primary-button shrink-0"
                                      disabled={tippingOrderId === focusedConnected.id}
                                      onClick={async () => {
                                        if (tippingOrderId === focusedConnected.id) return;
                                        const raw = Number(tipDraftGhs[focusedConnected.id] ?? "5");
                                        const checked = validateCourierTipPesewas(
                                          Math.round(raw * 100),
                                        );
                                        if (!checked.ok) {
                                          setTipErrors((prev) => ({
                                            ...prev,
                                            [focusedConnected.id]: checked.reason,
                                          }));
                                          return;
                                        }
                                        setTipErrors((prev) => {
                                          if (!prev[focusedConnected.id]) return prev;
                                          const next = { ...prev };
                                          delete next[focusedConnected.id];
                                          return next;
                                        });
                                        setTippingOrderId(focusedConnected.id);
                                        try {
                                          const res = await beginCourierTipKorapayFn({
                                            data: {
                                              orderId: focusedConnected.id,
                                              amountPesewas: checked.amountPesewas,
                                              ...(account?.email
                                                ? { customerEmail: account.email }
                                                : {}),
                                              idempotencyKey:
                                                createClientIdempotencyKey("tip_moolre"),
                                            },
                                          });
                                          window.location.href = res.checkoutUrl;
                                        } catch (err) {
                                          const msg = reportAndFormatError(
                                            "orders.tip-moolre",
                                            err,
                                            "We couldn't start your tip payment right now. Try again or use the MoMo PIN prompt.",
                                            "payment",
                                          );
                                          setTipErrors((prev) => ({
                                            ...prev,
                                            [focusedConnected.id]: msg,
                                          }));
                                        } finally {
                                          setTippingOrderId(null);
                                        }
                                      }}
                                    >
                                      <CreditCard size={14} />
                                      {tippingOrderId === focusedConnected.id
                                        ? "Opening…"
                                        : "Send tip"}
                                    </button>
                                  </div>
                                  {tipErrors[focusedConnected.id] && (
                                    <div className="cg-payment-error-banner" role="alert">
                                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                                      <div>
                                        <strong>Tip payment didn&apos;t start</strong>
                                        <p className="mt-0.5">{tipErrors[focusedConnected.id]}</p>
                                      </div>
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    className="outline-button min-h-[38px] w-full text-xs"
                                    onClick={() =>
                                      setOpenTipStkOrderId((curr) =>
                                        curr === focusedConnected.id ? null : focusedConnected.id,
                                      )
                                    }
                                  >
                                    <Smartphone size={14} />
                                    {openTipStkOrderId === focusedConnected.id
                                      ? "Hide direct MoMo PIN prompt"
                                      : "Or send tip via instant MoMo PIN prompt (no *170#)"}
                                  </button>
                                  {openTipStkOrderId === focusedConnected.id &&
                                    (() => {
                                      const tipChecked = validateCourierTipPesewas(
                                        Math.round(
                                          Number(tipDraftGhs[focusedConnected.id] ?? "5") * 100,
                                        ),
                                      );
                                      const tipPesewas = tipChecked.ok
                                        ? tipChecked.amountPesewas
                                        : 500;
                                      return (
                                        <DirectMomoStkBox
                                          purpose="courier_tip"
                                          targetId={focusedConnected.id}
                                          amountPesewas={tipPesewas}
                                          tipAmountPesewas={tipPesewas}
                                          defaultName={account?.fullName ?? ""}
                                          defaultPhone={
                                            focusedConnected.deliveryContactPhone ||
                                            account?.phone ||
                                            ""
                                          }
                                          defaultEmail={
                                            korapayEmailDrafts[focusedConnected.id] ??
                                            account?.email ??
                                            user?.email ??
                                            ""
                                          }
                                          showEmailInput={!account?.email && !user?.email}
                                          onEmailChange={(email) =>
                                            setKorapayEmailDrafts((drafts) => ({
                                              ...drafts,
                                              [focusedConnected.id]: email,
                                            }))
                                          }
                                          fallbackPending={tippingOrderId === focusedConnected.id}
                                          fallbackLabel={`Send ${money(tipPesewas)} tip online`}
                                          korapayError={tipErrors[focusedConnected.id] ?? null}
                                          onFallbackCheckout={async (email) => {
                                            if (tippingOrderId === focusedConnected.id) return;
                                            setTipErrors((prev) => {
                                              if (!prev[focusedConnected.id]) return prev;
                                              const next = { ...prev };
                                              delete next[focusedConnected.id];
                                              return next;
                                            });
                                            setTippingOrderId(focusedConnected.id);
                                            try {
                                              const res = await beginCourierTipKorapayFn({
                                                data: {
                                                  orderId: focusedConnected.id,
                                                  amountPesewas: tipPesewas,
                                                  ...(email ? { customerEmail: email } : {}),
                                                  idempotencyKey:
                                                    createClientIdempotencyKey("tip_moolre_fb"),
                                                },
                                              });
                                              window.location.href = res.checkoutUrl;
                                            } catch (err) {
                                              const msg = reportAndFormatError(
                                                "orders.tip-moolre-fallback",
                                                err,
                                                "We couldn't start your tip payment right now. Please try again.",
                                                "payment",
                                              );
                                              setTipErrors((prev) => ({
                                                ...prev,
                                                [focusedConnected.id]: msg,
                                              }));
                                            } finally {
                                              setTippingOrderId(null);
                                            }
                                          }}
                                          onSettled={async () => {
                                            setOpenTipStkOrderId(null);
                                            setTipErrors((prev) => {
                                              if (!prev[focusedConnected.id]) return prev;
                                              const next = { ...prev };
                                              delete next[focusedConnected.id];
                                              return next;
                                            });
                                            await Promise.all([
                                              queryClient.invalidateQueries({
                                                queryKey: ["connected-orders"],
                                              }),
                                              queryClient.invalidateQueries({
                                                queryKey: ["courier-portal-data"],
                                              }),
                                            ]);
                                          }}
                                        />
                                      );
                                    })()}
                                </div>
                              )}

                            <div className="flex flex-wrap gap-2 min-w-0">
                              {(() => {
                                const uniqueOrderItems = Array.from(
                                  new Map(
                                    focusedOrder.items.map((item) => [item.id, item]),
                                  ).values(),
                                );
                                const allOrderItemsFav =
                                  uniqueOrderItems.length > 0 &&
                                  uniqueOrderItems.every((item) => favDishIds.includes(item.id));
                                return (
                                  <div className="flex flex-1 basis-full min-w-0 w-full gap-1.5 sm:basis-auto">
                                    <button
                                      type="button"
                                      className="primary-button flex-1 min-w-0 min-h-[44px]"
                                      onClick={() => {
                                        let added = 0;
                                        for (const item of focusedOrder.items) {
                                          const catalogItem = catalog?.items.find(
                                            (entry) => entry.id === item.id,
                                          );
                                          if (catalogItem) {
                                            for (
                                              let c = 0;
                                              c < Math.max(1, item.quantity);
                                              c += 1
                                            ) {
                                              add(catalogItem);
                                              added += 1;
                                            }
                                          }
                                        }
                                        if (added > 0) {
                                          toast.success("Items added to your basket!");
                                          void navigate({ to: "/checkout" });
                                        } else {
                                          toast.error("Those dishes are not on today's live menu.");
                                        }
                                      }}
                                    >
                                      <RotateCcw size={14} /> Reorder full order
                                    </button>
                                    {uniqueOrderItems.length > 0 && (
                                      <button
                                        type="button"
                                        aria-label={
                                          allOrderItemsFav
                                            ? "Remove order dishes from favourites"
                                            : "Save order dishes to favourites"
                                        }
                                        title={
                                          allOrderItemsFav
                                            ? "Saved in favourites"
                                            : "Save for 1-tap reorder"
                                        }
                                        className={`outline-button min-h-[44px] px-3 shrink-0 ${
                                          allOrderItemsFav
                                            ? "border-primary/40 text-primary bg-primary/5"
                                            : ""
                                        }`}
                                        onClick={() => {
                                          const targetItems = allOrderItemsFav
                                            ? uniqueOrderItems
                                            : uniqueOrderItems.filter(
                                                (item) => !favDishIds.includes(item.id),
                                              );
                                          let latestList: string[] = favDishIds;
                                          for (const item of targetItems) {
                                            const res = toggleFavouriteDish(
                                              account?.id ?? user?.id,
                                              {
                                                dishId: item.id,
                                                vendorId: focusedOrder.vendorId,
                                                vendorName: focusedOrder.vendorName,
                                                dishName: item.name,
                                                pricePesewas: item.price_pesewas,
                                                imageKey:
                                                  catalog?.items.find(
                                                    (entry) => entry.id === item.id,
                                                  )?.image_key ?? "jollof",
                                              },
                                            );
                                            latestList = res.list.map((d) => d.dishId);
                                          }
                                          setFavDishIds(latestList);
                                          toast.success(
                                            allOrderItemsFav
                                              ? "Removed from your Account favourites."
                                              : "Saved to your Account favourites.",
                                          );
                                        }}
                                      >
                                        <Heart
                                          size={15}
                                          className={allOrderItemsFav ? "fill-current" : ""}
                                        />
                                      </button>
                                    )}
                                    {focusedOrder.status !== "delivered" && (
                                      <>
                                        <button
                                          type="button"
                                          aria-label="Report an issue"
                                          title="Report an issue"
                                          className="outline-button min-h-[44px] w-11 px-0 shrink-0 text-amber-700 hover:text-amber-800"
                                          onClick={() => setIssueOrderOpen(true)}
                                        >
                                          <AlertTriangle size={15} />
                                        </button>
                                        <a
                                          aria-label="WhatsApp Support"
                                          title="WhatsApp Support"
                                          className="outline-button min-h-[44px] w-11 px-0 shrink-0 text-emerald-700 hover:text-emerald-800"
                                          href={buildSupportWhatsappUrl(
                                            `Chopify support - ${focusedOrder.orderNumber}`,
                                          )}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          <MessageCircle size={15} />
                                        </a>
                                      </>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                            {focusedOrder.status !== "delivered" && (
                              <OrderIssueReportModal
                                open={issueOrderOpen}
                                onClose={() => setIssueOrderOpen(false)}
                                orderNumber={focusedOrder.orderNumber}
                                orderId={focusedConnected?.id}
                                vendorName={focusedOrder.vendorName}
                                customerName={
                                  account?.fullName ||
                                  focusedOrder.customerName ||
                                  "Chopify customer"
                                }
                                customerPhone={
                                  account?.phone || focusedConnected?.customerPhone || ""
                                }
                                customerEmail={account?.email || user?.email || ""}
                              />
                            )}
                          </>
                        )
                      }
                    />
                  </div>
                </div>
              ) : null;

              return (
                <section className="space-y-4">
                  <div className="section-heading mb-1">
                    <h2>Active &amp; recent deliveries</h2>
                  </div>
                  {visibleOrders.length > 0 ? (
                    <div className="space-y-4">
                      {activeOrders.length > 0 && (
                        <div className="space-y-3">
                          {recentOrders.length > 0 && (
                            <h3 className="cg-orders-subhead">Active ({activeOrders.length})</h3>
                          )}
                          <div className="space-y-3">
                            {activeOrders.map((order) => {
                              const isSelected = focusedOrder?.orderNumber === order.orderNumber;
                              return (
                                <div key={order.id} className="space-y-2.5">
                                  <ActiveDeliveryCard
                                    order={order}
                                    catalogItems={catalog?.items}
                                    selected={isSelected}
                                    onSelect={() => toggleSelectOrder(order.orderNumber)}
                                  />
                                  {isSelected && expandedOrderPanel}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {recentOrders.length > 0 && (
                        <div className="space-y-3">
                          {activeOrders.length > 0 && (
                            <h3 className="cg-orders-subhead">Recent ({recentOrders.length})</h3>
                          )}
                          <div className="cg-recent-stack">
                            {recentOrders.map((order) => {
                              const isSelected = focusedOrder?.orderNumber === order.orderNumber;
                              return (
                                <div key={order.id} className="space-y-2.5">
                                  <RecentDeliveryCard
                                    order={order}
                                    catalogItems={catalog?.items}
                                    selected={isSelected}
                                    onSelect={() => toggleSelectOrder(order.orderNumber)}
                                  />
                                  {isSelected && expandedOrderPanel}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="empty-results">
                      <Search size={24} />
                      <h3>No matching deliveries found</h3>
                      <button
                        type="button"
                        className="text-button mt-2"
                        onClick={() => {
                          setSearchQuery("");
                          setFilterMode("all");
                        }}
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                </section>
              );
            })()}
          </div>
        </DataLoadGate>
      ) : (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>Your first favourite is waiting.</h2>
          <Link to="/" className="primary-button">
            Find my lunch
            <ArrowRight size={18} />
          </Link>
        </div>
      )}

      <OrderRatingSheet
        courierOrder={promptCourierOrder}
        vendorOrder={promptVendorOrder}
        courierRatingDraft={courierRatingDraft}
        setCourierRatingDraft={setCourierRatingDraft}
        courierCommentDraft={courierCommentDraft}
        setCourierCommentDraft={setCourierCommentDraft}
        submittingCourierRatingId={submittingCourierRatingId}
        onSubmitCourierRating={submitCourierRating}
        vendorRatingDraft={vendorRatingDraft}
        setVendorRatingDraft={setVendorRatingDraft}
        vendorCommentDraft={vendorCommentDraft}
        setVendorCommentDraft={setVendorCommentDraft}
        submittingVendorRatingId={submittingVendorRatingId}
        onSubmitVendorRating={submitVendorRating}
        onDismissCourier={(orderId) =>
          setDismissedCourierRatingIds((prev) => {
            const next = Array.from(new Set([...prev, orderId]));
            persistDismissed("cg_dismissed_courier_ratings", next);
            return next;
          })
        }
        onDismissVendor={(orderId) =>
          setDismissedVendorRatingIds((prev) => {
            const next = Array.from(new Set([...prev, orderId]));
            persistDismissed("cg_dismissed_vendor_ratings", next);
            return next;
          })
        }
      />

      <FloatingPrepCountdownCircle
        orders={activeOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          status: o.status,
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
          prepMinutes: o.vendorPrepMinutes ?? 25,
          subtitle: o.vendorName || "Kitchen preparing",
        }))}
        perspective="customer"
        onOrderCountdownComplete={() => {
          void queryClient.invalidateQueries({ queryKey: ["customer-connected-orders"] });
        }}
      />
    </div>
  );
}
