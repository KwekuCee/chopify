import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ReceiptText,
  ArrowRight,
  Search,
  Star,
  XCircle,
  MessageCircle,
  RotateCcw,
} from "lucide-react";
import { catalogOptions, pageHead, PILOT_SITE } from "@/lib/catalog";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import {
  cancelCustomerConnectedOrderFn,
  getMyConnectedOrdersFn,
  rateCustomerConnectedOrderFn,
  submitCustomerMomoReferenceFn,
} from "@/lib/ops.functions";
import {
  ActiveDeliveryCard,
  DeliveryDetailsPanel,
  LiveRouteMapView,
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
        assignedCourierName: connected?.assignedCourierName,
        assignedCourierPhone: connected?.assignedCourierPhone,
        assignedCourierPhotoUrl: connected?.assignedCourierPhotoUrl,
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
          assignedCourierName: co.assignedCourierName,
          assignedCourierPhone: co.assignedCourierPhone,
          assignedCourierPhotoUrl: co.assignedCourierPhotoUrl,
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

  const focusedOrder =
    visibleOrders.find((o) => o.orderNumber === selectedOrderNumber) ??
    mergedOrders.find((o) => o.orderNumber === selectedOrderNumber) ??
    visibleOrders[0] ??
    mergedOrders[0] ??
    null;

  const focusedConnected = focusedOrder
    ? connectedByNumber.get(focusedOrder.orderNumber)
    : undefined;
  const focusedRating = focusedOrder
    ? (rating[focusedOrder.id] ?? focusedConnected?.customerRating ?? 0)
    : 0;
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
                { id: "completed" as const, label: `Completed (${deliveredCount})` },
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

          {/* Primary Split View: Live Map + Courier Strip (Left) & Milestone Timeline Details (Right) */}
          {focusedOrder && (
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
                          <strong className="block text-xs">Confirm your direct MoMo payment</strong>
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
                              queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
                              queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                              queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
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

                    {focusedOrder.status === "delivered" && (
                      <div className="cg-kv-card space-y-2">
                        <span className="block text-xs font-semibold">Rate your delivery</span>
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
          )}

          {/* Clickable Active & Recent Deliveries Grid (Image 1 style horizontal cards) */}
          <section className="space-y-3">
            <div className="section-heading mb-2">
              <h2>Active &amp; recent deliveries</h2>
              <span className="small muted">Tap any order to switch live map</span>
            </div>
            {visibleOrders.length > 0 ? (
              <div className="cg-track-grid">
                {visibleOrders.map((order) => (
                  <ActiveDeliveryCard
                    key={order.id}
                    order={order}
                    catalogItems={catalog?.items}
                    selected={focusedOrder?.orderNumber === order.orderNumber}
                    onSelect={() => setSelectedOrderNumber(order.orderNumber)}
                  />
                ))}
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
