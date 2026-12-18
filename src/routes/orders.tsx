import { createFileRoute, Link } from "@tanstack/react-router";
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
} from "lucide-react";
import { catalogOptions, pageHead, PILOT_SITE } from "@/lib/catalog";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import {
  cancelCustomerConnectedOrderFn,
  getMyConnectedOrdersFn,
  rateCustomerConnectedOrderFn,
  rateOrderCourierFn,
  submitCustomerMomoReferenceFn,
} from "@/lib/ops.functions";
import {
  ActiveDeliveryCard,
  DeliveryDetailsPanel,
  LiveRouteMapView,
  RecentDeliveryCard,
  type TrackingOrderView,
} from "@/components/chopgate/delivery-tracker";
import { useEffect, useState } from "react";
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
    ),
  component: Orders,
});

function Orders() {
  const { user, account, openAuthForRole, signOutSession, add } = useChopGate();
  const routeSearch = Route.useSearch();
  const isCustomerSession = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");
  const queryClient = useQueryClient();

  const [rating, setRating] = useState<Record<string, number>>({});
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [courierRatingDraft, setCourierRatingDraft] = useState<Record<string, number>>({});
  const [courierCommentDraft, setCourierCommentDraft] = useState<Record<string, string>>({});
  const [submittingCourierRatingId, setSubmittingCourierRatingId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<"all" | "active" | "completed">("all");
  const [searchQuery, setSearchQuery] = useState(routeSearch.q ?? "");
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string>(routeSearch.order ?? "");
  const [momoReferenceDrafts, setMomoReferenceDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (routeSearch.order) setSelectedOrderNumber(routeSearch.order);
  }, [routeSearch.order]);

  useEffect(() => {
    if (routeSearch.q !== undefined) setSearchQuery(routeSearch.q);
  }, [routeSearch.q]);

  const { data: catalog } = useQuery(catalogOptions);
  const { data: connectedOrders } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerSession,
    queryFn: () => getMyConnectedOrdersFn(),
    refetchInterval: 5_000,
  });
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
        courierRating: connected?.courierRating,
        courierRatingComment: connected?.courierRatingComment,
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
          deliveryFeePesewas: co.deliveryFeePesewas,
          paymentMode: co.paymentMode,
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
          courierRating: co.courierRating,
          courierRatingComment: co.courierRatingComment,
        });
      }
    }

    return Array.from(byNumber.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  })();

  const activeCount = mergedOrders.filter(
    (o) => !["delivered", "cancelled", "locked"].includes(o.status),
  ).length;
  const deliveredCount = mergedOrders.filter((o) => o.status === "delivered").length;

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
      o.courierRating == null,
  );
  const promptCourierOrder = unratedCourierOrders[0] ?? null;

  const focusedOrder = selectedOrderNumber
    ? (visibleOrders.find((o) => o.orderNumber === selectedOrderNumber) ??
      mergedOrders.find((o) => o.orderNumber === selectedOrderNumber) ??
      null)
    : null;

  const focusedConnected = focusedOrder
    ? connectedByNumber.get(focusedOrder.orderNumber)
    : undefined;
  const focusedRating = focusedOrder
    ? (rating[focusedOrder.id] ?? focusedConnected?.customerRating ?? 0)
    : 0;

  const toggleSelectOrder = (orderNumber: string) => {
    setSelectedOrderNumber((prev) => (prev === orderNumber ? "" : orderNumber));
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
      toast.error(err instanceof Error ? err.message : "Could not save courier rating.");
    } finally {
      setSubmittingCourierRatingId(null);
    }
  };
  const momoReferenceMutation = useMutation({
    mutationFn: (input: { orderId: string; reference: string }) =>
      submitCustomerMomoReferenceFn({ data: input }),
    onSuccess: async ({ orderId, reference }) => {
      setMomoReferenceDrafts((drafts) => ({ ...drafts, [orderId]: reference }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      toast.success("Payment reference sent to the vendor for confirmation.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not submit payment reference."),
  });

  return (
    <div className="simple-page dashboard-page cg-orders-page">
      <div className="cg-orders-header">
        <div>
          <span className="eyebrow">LIVE DELIVERY TRACKER</span>
          <h1>
            Track your lunch<span className="heading-dot">.</span>
          </h1>
          <p className="page-intro">
            Follow live route progress, contact your dispatch courier, and view your 4-digit
            handover code.
          </p>
        </div>
        {isCustomerSession && mergedOrders.length > 0 && (
          <div className="cg-orders-stats">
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

      {!isCustomerSession ? (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>
            {isWrongRole && account
              ? `Signed in as ${account.role}`
              : "Track every lunch drop live."}
          </h2>
          <p>
            {isWrongRole && account
              ? `Order tracking is for Customer accounts. Switch to a Customer account or return to your ${account.role} portal.`
              : "Sign in as a customer to see live route tracking, courier photos, and your 4-digit handover code."}
          </p>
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
      ) : isLoading && !connectedOrders ? (
        <div className="checkout-section">
          <p className="muted">Loading your live orders and courier routes…</p>
        </div>
      ) : error && !connectedOrders?.length ? (
        <div className="preview-alert">
          Your orders could not load. Please refresh to try again.
        </div>
      ) : mergedOrders.length ? (
        <div className="space-y-6">
          {/* Search & Filter Toolbar */}
          <div className="cg-tracker-toolbar">
            <div className="search-field mb-0 flex-1">
              <Search size={18} />
              <input
                aria-label="Track by order number, kitchen, or dish"
                placeholder="Track order #CH-..., kitchen, or dish..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="category-chips my-0">
              {[
                { id: "all" as const, label: `All (${mergedOrders.length})` },
                { id: "active" as const, label: `Ongoing (${activeCount})` },
                { id: "completed" as const, label: `Completed (${completedCount})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={filterMode === tab.id ? "selected" : ""}
                  onClick={() => setFilterMode(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Inline prompt for unrated delivered orders with an assigned courier */}
          {promptCourierOrder && (
            <section className="cg-rate-prompt" aria-label="Rate your recent courier">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {promptCourierOrder.assignedCourierPhotoUrl ? (
                    <img
                      src={promptCourierOrder.assignedCourierPhotoUrl}
                      alt={promptCourierOrder.assignedCourierName || "Your courier"}
                      className="h-11 w-11 shrink-0 rounded-full object-cover border border-border"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="cg-details-icon" aria-hidden="true">
                      <Bike size={18} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <strong className="block text-sm">
                      Rate your courier:{" "}
                      {promptCourierOrder.assignedCourierName || "Dispatch rider"}
                    </strong>
                    <span className="block text-xs text-muted-foreground truncate">
                      Order #{promptCourierOrder.orderNumber} · {promptCourierOrder.vendorName}
                    </span>
                  </div>
                </div>
                {unratedCourierOrders.length > 1 && (
                  <span className="subtle-tag tabular-nums">
                    +{unratedCourierOrders.length - 1} more to rate
                  </span>
                )}
              </div>
              <div className="cg-rate-prompt-controls">
                <div className="rating-row" aria-label="Rate your courier from 1 to 5 stars">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const selectedStars = courierRatingDraft[promptCourierOrder.id] ?? 0;
                    return (
                      <button
                        key={star}
                        type="button"
                        className={star <= selectedStars ? "selected" : ""}
                        aria-label={`Rate courier ${star} out of 5 stars`}
                        onClick={() =>
                          setCourierRatingDraft((prev) => ({
                            ...prev,
                            [promptCourierOrder.id]: star,
                          }))
                        }
                      >
                        <Star size={19} fill={star <= selectedStars ? "currentColor" : "none"} />
                      </button>
                    );
                  })}
                </div>
                <input
                  className="auth-text-input flex-1 min-w-[180px]"
                  aria-label="Optional courier feedback"
                  placeholder="Optional comment about this delivery..."
                  maxLength={240}
                  value={courierCommentDraft[promptCourierOrder.id] ?? ""}
                  onChange={(e) =>
                    setCourierCommentDraft((prev) => ({
                      ...prev,
                      [promptCourierOrder.id]: e.target.value,
                    }))
                  }
                />
                <button
                  type="button"
                  className="primary-button shrink-0"
                  disabled={
                    submittingCourierRatingId === promptCourierOrder.id ||
                    (courierRatingDraft[promptCourierOrder.id] ?? 0) < 1
                  }
                  onClick={() => void submitCourierRating(promptCourierOrder)}
                >
                  {submittingCourierRatingId === promptCourierOrder.id
                    ? "Submitting..."
                    : "Submit rating"}
                </button>
              </div>
            </section>
          )}

          {/* Clickable Active & Recent Deliveries (ABOVE tracking details) */}
          <section className="space-y-4">
            <div className="section-heading mb-1">
              <h2>Active &amp; recent deliveries</h2>
              <span className="small muted">
                {focusedOrder
                  ? `Showing #${focusedOrder.orderNumber} below · tap again to collapse`
                  : "Tap any order to inspect live tracking & details"}
              </span>
            </div>
            {visibleOrders.length > 0 ? (
              <div className="space-y-4">
                {activeOrders.length > 0 && (
                  <div className="space-y-2.5">
                    {recentOrders.length > 0 && (
                      <h3 className="cg-orders-subhead">Active ({activeOrders.length})</h3>
                    )}
                    <div className="cg-track-grid">
                      {activeOrders.map((order) => (
                        <ActiveDeliveryCard
                          key={order.id}
                          order={order}
                          catalogItems={catalog?.items}
                          selected={focusedOrder?.orderNumber === order.orderNumber}
                          onSelect={() => toggleSelectOrder(order.orderNumber)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {recentOrders.length > 0 && (
                  <div className="space-y-2.5">
                    {activeOrders.length > 0 && (
                      <h3 className="cg-orders-subhead">Recent ({recentOrders.length})</h3>
                    )}
                    <div className="cg-recent-stack">
                      {recentOrders.map((order) => (
                        <RecentDeliveryCard
                          key={order.id}
                          order={order}
                          catalogItems={catalog?.items}
                          selected={focusedOrder?.orderNumber === order.orderNumber}
                          onSelect={() => toggleSelectOrder(order.orderNumber)}
                        />
                      ))}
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

          {/* Tracking Split View: Revealed BELOW only when an order is selected */}
          {focusedOrder && (
            <div className="space-y-3">
              <div className="cg-tracker-panel-head">
                <h3 className="text-sm font-bold tabular-nums">
                  Tracking details · #{focusedOrder.orderNumber}
                </h3>
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => setSelectedOrderNumber("")}
                >
                  <X size={15} />
                  Close details
                </button>
              </div>
              <section
                className="cg-tracker-split"
                aria-label={`Live tracking for ${focusedOrder.orderNumber}`}
              >
                <LiveRouteMapView order={focusedOrder} catalogItems={catalog?.items} />

                <DeliveryDetailsPanel
                  order={focusedOrder}
                  extraActions={
                    <>
                      {focusedConnected?.paymentMode === "momo" &&
                        !focusedConnected.momoConfirmed &&
                        !["cancelled", "delivered"].includes(focusedConnected.status) && (
                          <div className="cg-kv-card space-y-2">
                            <strong className="block text-xs">
                              Confirm your direct MoMo payment
                            </strong>
                            <p className="small">
                              Send the food amount to the vendor, then submit the transaction
                              reference. The vendor must still confirm receipt.
                            </p>
                            <input
                              aria-label="MoMo transaction reference"
                              placeholder="MoMo transaction reference"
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
                            <button
                              type="button"
                              className="outline-button w-full"
                              disabled={
                                momoReferenceMutation.isPending ||
                                !(
                                  momoReferenceDrafts[focusedConnected.id] ??
                                  focusedConnected.momoPaymentReference ??
                                  ""
                                ).trim()
                              }
                              onClick={() =>
                                momoReferenceMutation.mutate({
                                  orderId: focusedConnected.id,
                                  reference:
                                    momoReferenceDrafts[focusedConnected.id] ??
                                    focusedConnected.momoPaymentReference ??
                                    "",
                                })
                              }
                            >
                              {momoReferenceMutation.isPending
                                ? "Sending reference…"
                                : focusedConnected.momoPaymentReference
                                  ? "Update payment reference"
                                  : "Submit payment reference"}
                            </button>
                          </div>
                        )}
                      {["preview", "placed", "awaiting_payment", "accepted"].includes(
                        focusedOrder.status,
                      ) && (
                        <button
                          type="button"
                          className="outline-button w-full"
                          onClick={async () => {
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
                                queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
                                queryClient.invalidateQueries({ queryKey: ["orders"] }),
                                queryClient.invalidateQueries({
                                  queryKey: ["admin-dashboard-data"],
                                }),
                                queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                                queryClient.invalidateQueries({
                                  queryKey: ["courier-portal-data"],
                                }),
                              ]);
                              toast.success(`${focusedOrder.orderNumber} cancelled.`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Could not cancel order.",
                              );
                            }
                          }}
                        >
                          <XCircle size={15} /> Cancel order
                        </button>
                      )}

                      {focusedOrder.status === "delivered" &&
                        focusedOrder.assignedCourierId &&
                        focusedOrder.assignedCourierId !== "admin" && (
                          <div className="cg-kv-card space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="block text-xs font-semibold">
                                Rate your courier
                                {focusedOrder.assignedCourierName
                                  ? ` · ${focusedOrder.assignedCourierName}`
                                  : ""}
                              </span>
                              {focusedOrder.courierRating != null && (
                                <span className="courier-rating-inline text-xs tabular-nums">
                                  <Star size={12} fill="currentColor" />
                                  {focusedOrder.courierRating} / 5
                                </span>
                              )}
                            </div>
                            {focusedOrder.courierRating != null ? (
                              <p className="small muted">
                                You rated this delivery{" "}
                                <strong>{focusedOrder.courierRating} star(s)</strong>.
                                {focusedOrder.courierRatingComment
                                  ? ` “${focusedOrder.courierRatingComment}”`
                                  : ""}
                              </p>
                            ) : (
                              <>
                                <div className="rating-row" aria-label="Rate your courier">
                                  {[1, 2, 3, 4, 5].map((star) => {
                                    const draft = courierRatingDraft[focusedOrder.id] ?? 0;
                                    return (
                                      <button
                                        type="button"
                                        key={star}
                                        className={star <= draft ? "selected" : ""}
                                        onClick={() =>
                                          setCourierRatingDraft((prev) => ({
                                            ...prev,
                                            [focusedOrder.id]: star,
                                          }))
                                        }
                                        aria-label={`${star} courier stars`}
                                      >
                                        <Star
                                          size={19}
                                          fill={star <= draft ? "currentColor" : "none"}
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="ops-form mt-2">
                                  <input
                                    aria-label="Optional courier feedback"
                                    placeholder="Optional comment for your courier..."
                                    maxLength={240}
                                    value={courierCommentDraft[focusedOrder.id] ?? ""}
                                    onChange={(e) =>
                                      setCourierCommentDraft((prev) => ({
                                        ...prev,
                                        [focusedOrder.id]: e.target.value,
                                      }))
                                    }
                                  />
                                  <button
                                    type="button"
                                    className="outline-button shrink-0"
                                    disabled={
                                      submittingCourierRatingId === focusedOrder.id ||
                                      (courierRatingDraft[focusedOrder.id] ?? 0) < 1
                                    }
                                    onClick={() => void submitCourierRating(focusedOrder)}
                                  >
                                    {submittingCourierRatingId === focusedOrder.id
                                      ? "Saving..."
                                      : "Submit"}
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}

                      {focusedOrder.status === "delivered" && (
                        <div className="cg-kv-card space-y-2">
                          <span className="block text-xs font-semibold">
                            Rate your meal / order
                          </span>
                          <div className="rating-row" aria-label="Rate this order">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                type="button"
                                key={star}
                                className={star <= focusedRating ? "selected" : ""}
                                onClick={async () => {
                                  setRating((current) => ({ ...current, [focusedOrder.id]: star }));
                                  try {
                                    const ratingComment =
                                      commentDraft[focusedOrder.id] ??
                                      focusedConnected?.ratingComment;
                                    await rateCustomerConnectedOrderFn({
                                      data: {
                                        orderId: focusedConnected?.id ?? focusedOrder.id,
                                        orderNumber: focusedOrder.orderNumber,
                                        rating: star,
                                        ...(ratingComment !== undefined
                                          ? { comment: ratingComment }
                                          : {}),
                                      },
                                    });
                                    await queryClient.invalidateQueries({
                                      queryKey: ["connected-orders"],
                                    });
                                    toast.success(`Thanks — ${star}-star rating saved.`);
                                  } catch {
                                    toast.success(`Thanks — ${star}-star rating noted.`);
                                  }
                                }}
                                aria-label={`${star} stars`}
                              >
                                <Star
                                  size={19}
                                  fill={star <= focusedRating ? "currentColor" : "none"}
                                />
                              </button>
                            ))}
                          </div>
                          {!focusedConnected?.ratingComment ? (
                            <div className="ops-form mt-2">
                              <input
                                placeholder="Optional feedback for kitchen or courier..."
                                value={commentDraft[focusedOrder.id] ?? ""}
                                onChange={(e) =>
                                  setCommentDraft((prev) => ({
                                    ...prev,
                                    [focusedOrder.id]: e.target.value,
                                  }))
                                }
                              />
                              <button
                                type="button"
                                className="outline-button shrink-0"
                                onClick={async () => {
                                  const stars = focusedRating || 5;
                                  await rateCustomerConnectedOrderFn({
                                    data: {
                                      orderId: focusedConnected?.id ?? focusedOrder.id,
                                      orderNumber: focusedOrder.orderNumber,
                                      rating: stars,
                                      comment: commentDraft[focusedOrder.id] ?? "",
                                    },
                                  });
                                  await queryClient.invalidateQueries({
                                    queryKey: ["connected-orders"],
                                  });
                                  toast.success("Feedback submitted.");
                                }}
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <p className="small muted">
                              Your feedback: “{focusedConnected.ratingComment}”
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        {focusedOrder.items.map((item) => (
                          <button
                            type="button"
                            className="outline-button flex-1"
                            key={item.id}
                            onClick={() => {
                              const catalogItem = catalog?.items.find(
                                (entry) => entry.id === item.id,
                              );
                              if (catalogItem) add(catalogItem);
                            }}
                          >
                            <RotateCcw size={14} /> Reorder {item.name}
                          </button>
                        ))}
                        <a
                          className="outline-button flex-1"
                          href={`https://wa.me/233000000000?text=${encodeURIComponent(
                            `Chopify support - ${focusedOrder.orderNumber}`,
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <MessageCircle size={14} /> WhatsApp support
                        </a>
                      </div>
                    </>
                  }
                />
              </section>
            </div>
          )}
        </div>
      ) : (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>Your first favourite is waiting.</h2>
          <p>Explore a kitchen and place your lunch order to start live tracking.</p>
          <Link to="/" className="primary-button">
            Find my lunch
            <ArrowRight size={18} />
          </Link>
        </div>
      )}
    </div>
  );
}
