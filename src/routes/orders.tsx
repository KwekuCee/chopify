import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ReceiptText,
  ArrowRight,
  Clock3,
  MapPin,
  ShieldCheck,
  Star,
  QrCode,
  XCircle,
  Bike,
  Phone,
  Building2,
} from "lucide-react";
import { catalogOptions, pageHead, PILOT_SITE } from "@/lib/catalog";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import { money } from "@/lib/money";
import {
  cancelCustomerConnectedOrderFn,
  getMyConnectedOrdersFn,
  rateCustomerConnectedOrderFn,
} from "@/lib/ops.functions";
import { useState } from "react";
import { toast } from "sonner";

type OrderLineItem = {
  id: string;
  name: string;
  quantity: number;
  price_pesewas: number;
};

const STATUS_LABELS: Record<string, string> = {
  preview: "Preview · Ordered",
  placed: "Ordered",
  awaiting_payment: "Awaiting MoMo",
  accepted: "Accepted by kitchen",
  preparing: "Cooking",
  ready: "Ready for pickup",
  picked_up: "Picked up by courier",
  at_gate: "Courier arrived",
  delivered: "Delivered",
  cancelled: "Cancelled",
  locked: "Handover locked (Contact support)",
};

const STEPPER_STAGES = [
  { key: "ordered", label: "Ordered" },
  { key: "accepted", label: "Accepted" },
  { key: "cooking", label: "Cooking" },
  { key: "picked_up", label: "Picked up" },
  { key: "at_gate", label: "At drop" },
];

function getStepIndex(status: string): number {
  if (status === "delivered" || status === "at_gate") return 4;
  if (status === "picked_up") return 3;
  if (status === "preparing" || status === "ready") return 2;
  if (status === "accepted") return 1;
  return 0;
}

export const Route = createFileRoute("/orders")({
  head: () =>
    pageHead(
      "My lunch orders",
      "Your private lunch order history, live courier tracking, and handover codes.",
    ),
  component: Orders,
});

function Orders() {
  const { user, account, openAuthForRole, signOutSession, add } = useChopGate();
  const isCustomerSession = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");
  const queryClient = useQueryClient();
  const [rating, setRating] = useState<Record<string, number>>({});
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [filterMode, setFilterMode] = useState<"all" | "active" | "completed">("all");
  const { data: catalog } = useQuery(catalogOptions);
  const { data: connectedOrders } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerSession,
    queryFn: () => getMyConnectedOrdersFn(),
    refetchInterval: 10_000,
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

  const mergedOrders = (() => {
    const byNumber = new Map<string, NonNullable<typeof data>[number]>();
    for (const o of data ?? []) {
      byNumber.set(o.order_number, o);
    }
    for (const co of connectedOrders ?? []) {
      const existing = byNumber.get(co.orderNumber);
      if (existing) {
        byNumber.set(co.orderNumber, {
          ...existing,
          status: co.status,
          drop_point: co.dropPoint,
        });
      } else {
        byNumber.set(co.orderNumber, {
          id: co.id,
          user_id: account?.id ?? "connected",
          vendor_id: co.vendorId,
          order_number: co.orderNumber,
          items: co.items,
          food_total_pesewas: co.foodTotalPesewas,
          delivery_fee_pesewas: co.deliveryFeePesewas,
          payment_mode: co.paymentMode,
          notes: co.notes,
          drop_point: co.dropPoint,
          handover_code: co.handoverCode,
          status: co.status,
          created_at: co.createdAt,
        });
      }
    }
    return Array.from(byNumber.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
  })();

  const activeCount = mergedOrders.filter(
    (o) => !["delivered", "cancelled"].includes(o.status),
  ).length;
  const deliveredCount = mergedOrders.filter((o) => o.status === "delivered").length;

  const visibleOrders = mergedOrders.filter((o) => {
    if (filterMode === "active") return !["delivered", "cancelled"].includes(o.status);
    if (filterMode === "completed") return o.status === "delivered" || o.status === "cancelled";
    return true;
  });

  return (
    <div className="simple-page">
      <span className="eyebrow">YOUR LUNCH DIARY &amp; TRACKER</span>
      <h1>
        My orders<span className="heading-dot">.</span>
      </h1>
      <p className="page-intro">
        Track kitchen preparation, courier assignment, and your 4-digit handover code in real time.
      </p>

      {!isCustomerSession ? (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>
            {isWrongRole && account
              ? `Signed in as ${account.role}`
              : "Your orders, all in one place."}
          </h2>
          <p>
            {isWrongRole && account
              ? `Customer order history is for Customer accounts. Switch to a Customer account or return to your ${account.role} portal.`
              : "Sign in as a customer to see your lunch orders and live courier status."}
          </p>
          {isWrongRole && account ? (
            <div className="ops-actions">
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
              Sign in
              <ArrowRight size={18} />
            </button>
          )}
        </div>
      ) : isLoading && !connectedOrders ? (
        <p>Loading your orders…</p>
      ) : error && !connectedOrders?.length ? (
        <div className="preview-alert">
          Your orders could not load. Please refresh to try again.
        </div>
      ) : mergedOrders.length ? (
        <>
          <div className="metric-grid mb-5">
            <div className="metric-card">
              <span>Total lunch orders</span>
              <b>{mergedOrders.length}</b>
              <p>Connected &amp; synced order history</p>
            </div>
            <div className="metric-card">
              <span>Active / ongoing</span>
              <b>{activeCount}</b>
              <p>Live updates from kitchen and courier</p>
            </div>
            <div className="metric-card">
              <span>Delivered</span>
              <b>{deliveredCount}</b>
              <p>Verified 4-digit handover drops</p>
            </div>
          </div>

          <div className="category-chips mb-4">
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

          <div className="orders-list">
            {visibleOrders.map((order) => {
              const connected = connectedByNumber.get(order.order_number);
              const items = Array.isArray(order.items)
                ? (order.items as unknown as OrderLineItem[])
                : [];
              const vendorName =
                connected?.vendorName ||
                catalog?.vendors.find((v) => v.id === order.vendor_id)?.name ||
                order.vendor_id;
              const statusLabel = STATUS_LABELS[order.status] ?? "Ordered";
              const activeStep = getStepIndex(order.status);
              const currentRating = rating[order.id] ?? connected?.customerRating ?? 0;

              return (
                <article className="order-card" key={order.id}>
                  <div className="section-heading">
                    <div>
                      <strong>{order.order_number}</strong>
                      <span className="small muted ml-2">· {vendorName}</span>
                    </div>
                    <span className="status-pill">
                      <ShieldCheck size={13} />
                      {statusLabel}
                    </span>
                  </div>

                  {order.status !== "cancelled" && (
                    <div className="order-stepper" aria-label="Order progress">
                      {STEPPER_STAGES.map((stage, idx) => (
                        <span
                          key={stage.key}
                          className={`order-step ${idx <= activeStep ? "done" : ""}`}
                        >
                          {stage.label}
                        </span>
                      ))}
                    </div>
                  )}

                  <p>
                    {new Date(order.created_at).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                    {items.length > 0 &&
                      ` · ${items.map((item) => `${item.quantity}× ${item.name}`).join(", ")}`}
                  </p>
                  {order.notes && <p className="small">Note: “{order.notes}”</p>}

                  <div className="order-row">
                    <span>
                      {connected?.deliveryType === "office" ? (
                        <Building2 size={16} />
                      ) : (
                        <MapPin size={16} />
                      )}
                      {order.drop_point || PILOT_SITE}
                    </span>
                    <span>
                      <Clock3 size={16} />
                      {connected?.deliveryWindow === "outside_break"
                        ? `${connected.requestedDeliveryTime || "Outside break"} (Outside break)`
                        : `${connected?.requestedDeliveryTime || "12:30 PM"} handover`}
                    </span>
                    <b>{money(order.food_total_pesewas + order.delivery_fee_pesewas)}</b>
                  </div>

                  {connected?.assignedCourierName && (
                    <div className="checkout-info my-2 items-center">
                      {connected.assignedCourierPhotoUrl ? (
                        <img
                          src={connected.assignedCourierPhotoUrl}
                          alt={connected.assignedCourierName}
                          className="h-12 w-12 shrink-0 rounded-full object-cover border-2 border-primary/25 shadow-sm"
                        />
                      ) : (
                        <div className="h-12 w-12 shrink-0 rounded-full bg-secondary flex items-center justify-center text-primary">
                          <Bike size={20} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <span className="block text-[11px] uppercase tracking-wider muted font-semibold">
                          Your delivery courier
                        </span>
                        <strong className="block text-sm">{connected.assignedCourierName}</strong>
                        {connected.assignedCourierPhone && (
                          <a
                            href={`tel:${connected.assignedCourierPhone}`}
                            className="inline-flex items-center gap-1 underline text-xs font-medium mt-0.5"
                          >
                            <Phone size={12} /> {connected.assignedCourierPhone}
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="order-code-row">
                    Handover code <strong>{order.handover_code}</strong>
                    <span>
                      Food {money(order.food_total_pesewas)} (
                      {order.payment_mode === "momo" ? "MoMo to vendor" : "Cash to courier"}) ·
                      Delivery {money(order.delivery_fee_pesewas)} cash to courier
                    </span>
                  </div>

                  {order.status === "at_gate" && (
                    <div className="at-gate-view">
                      {connected?.assignedCourierPhotoUrl ? (
                        <img
                          src={connected.assignedCourierPhotoUrl}
                          alt={connected.assignedCourierName || "Your courier"}
                          className="h-16 w-16 rounded-full object-cover border-2 border-primary shadow-sm"
                        />
                      ) : (
                        <QrCode size={54} />
                      )}
                      <strong>COURIER AT DROP POINT</strong>
                      <span>
                        Show code <strong>{order.handover_code}</strong> to{" "}
                        {connected?.assignedCourierName || "your courier"}
                      </span>
                    </div>
                  )}

                  {["preview", "placed", "awaiting_payment", "accepted"].includes(order.status) && (
                    <div className="ops-actions">
                      <button
                        type="button"
                        className="outline-button"
                        onClick={async () => {
                          try {
                            await cancelCustomerConnectedOrderFn({
                              data: {
                                orderId: connected?.id ?? order.id,
                                orderNumber: order.order_number,
                              },
                            });
                            if (user) {
                              await supabase
                                .from("preview_orders")
                                .update({ status: "cancelled" })
                                .eq("id", order.id);
                            }
                            await Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["connected-orders"] }),
                              queryClient.invalidateQueries({ queryKey: ["orders"] }),
                              queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
                              queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                              queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
                            ]);
                            toast.success(`${order.order_number} cancelled.`);
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not cancel order.",
                            );
                          }
                        }}
                      >
                        <XCircle size={15} /> Cancel order
                      </button>
                    </div>
                  )}

                  {order.status === "delivered" && (
                    <div className="space-y-2 mt-2">
                      <div className="rating-row" aria-label="Rate this order">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            type="button"
                            key={star}
                            className={star <= currentRating ? "selected" : ""}
                            onClick={async () => {
                              setRating((current) => ({ ...current, [order.id]: star }));
                              try {
                                const ratingComment =
                                  commentDraft[order.id] ?? connected?.ratingComment;
                                await rateCustomerConnectedOrderFn({
                                  data: {
                                    orderId: connected?.id ?? order.id,
                                    orderNumber: order.order_number,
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
                              size={18}
                              fill={star <= currentRating ? "currentColor" : "none"}
                            />
                          </button>
                        ))}
                      </div>
                      {!connected?.ratingComment && (
                        <div className="ops-form">
                          <input
                            placeholder="Optional feedback for the kitchen or courier..."
                            value={commentDraft[order.id] ?? ""}
                            onChange={(e) =>
                              setCommentDraft((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="outline-button shrink-0"
                            onClick={async () => {
                              const stars = currentRating || 5;
                              await rateCustomerConnectedOrderFn({
                                data: {
                                  orderId: connected?.id ?? order.id,
                                  orderNumber: order.order_number,
                                  rating: stars,
                                  comment: commentDraft[order.id] ?? "",
                                },
                              });
                              await queryClient.invalidateQueries({
                                queryKey: ["connected-orders"],
                              });
                              toast.success("Feedback submitted.");
                            }}
                          >
                            Save review
                          </button>
                        </div>
                      )}
                      {connected?.ratingComment && (
                        <p className="small muted">Your feedback: “{connected.ratingComment}”</p>
                      )}
                    </div>
                  )}

                  <div className="ops-actions">
                    {items.map((item) => (
                      <button
                        type="button"
                        className="outline-button"
                        key={item.id}
                        onClick={() => {
                          const catalogItem = catalog?.items.find((entry) => entry.id === item.id);
                          if (catalogItem) add(catalogItem);
                        }}
                      >
                        Reorder {item.name}
                      </button>
                    ))}
                    <a
                      className="outline-button"
                      href={`https://wa.me/233000000000?text=${encodeURIComponent(`Chopify support - ${order.order_number}`)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      WhatsApp support
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>Your first favourite is waiting.</h2>
          <p>Explore a kitchen and place your lunch order.</p>
          <Link to="/" className="primary-button">
            Find my lunch
            <ArrowRight size={18} />
          </Link>
        </div>
      )}
    </div>
  );
}
