import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ReceiptText,
  ArrowRight,
  Clock3,
  MapPin,
  ShieldCheck,
  Star,
  QrCode,
  XCircle,
} from "lucide-react";
import { catalogOptions, pageHead, PILOT_SITE } from "@/lib/catalog";
import { supabase } from "@/integrations/supabase/client";
import { useChopGate } from "@/components/chopgate/provider";
import { money } from "@/lib/money";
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
  at_gate: "At gate",
  delivered: "Delivered",
};

const STEPPER_STAGES = [
  { key: "ordered", label: "Ordered" },
  { key: "accepted", label: "Accepted" },
  { key: "cooking", label: "Cooking" },
  { key: "picked_up", label: "Picked up" },
  { key: "at_gate", label: "At gate" },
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
    pageHead("My lunch orders", "Your private lunch order history and gate handover details."),
  component: Orders,
});

function Orders() {
  const { user, setAuthOpen, add } = useChopGate();
  const [rating, setRating] = useState<Record<string, number>>({});
  const { data: catalog } = useQuery(catalogOptions);
  const { data, error, isLoading } = useQuery({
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

  return (
    <div className="simple-page">
      <span className="eyebrow">YOUR LUNCH DIARY</span>
      <h1>
        My orders<span className="heading-dot">.</span>
      </h1>
      <p className="page-intro">Good lunches are worth coming back to.</p>
      {!user ? (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>Your orders, all in one place.</h2>
          <p>Sign in to see your saved preview orders.</p>
          <button className="primary-button" onClick={() => setAuthOpen(true)}>
            Sign in
            <ArrowRight size={18} />
          </button>
        </div>
      ) : isLoading ? (
        <p>Loading your orders…</p>
      ) : error ? (
        <div className="preview-alert">
          Your orders could not load. Please refresh to try again.
        </div>
      ) : data?.length ? (
        <div className="orders-list">
          {data.map((order) => {
            const items = Array.isArray(order.items)
              ? (order.items as unknown as OrderLineItem[])
              : [];
            const vendorName =
              catalog?.vendors.find((v) => v.id === order.vendor_id)?.name ?? order.vendor_id;
            const statusLabel = STATUS_LABELS[order.status] ?? "Preview · Ordered";
            const activeStep = getStepIndex(order.status);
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
                <p>
                  {new Date(order.created_at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                  {items.length > 0 &&
                    ` · ${items.map((item) => `${item.quantity}× ${item.name}`).join(", ")}`}
                </p>
                {order.notes && <p className="small">Note: “{order.notes}”</p>}
                <div className="order-row">
                  <span>
                    <MapPin size={16} />
                    {order.drop_point || PILOT_SITE}
                  </span>
                  <span>
                    <Clock3 size={16} />
                    12:30 PM handover
                  </span>
                  <b>{money(order.food_total_pesewas + order.delivery_fee_pesewas)}</b>
                </div>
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
                    <QrCode size={54} />
                    <strong>AT THE GATE</strong>
                    <span>Show code {order.handover_code} to your courier</span>
                  </div>
                )}
                {["preview", "placed", "awaiting_payment", "accepted"].includes(order.status) && (
                  <div className="ops-actions">
                    <button
                      type="button"
                      className="outline-button"
                      onClick={async () => {
                        await supabase
                          .from("preview_orders")
                          .update({ status: "cancelled" })
                          .eq("id", order.id);
                        toast.success("Order cancelled before the cut-off.");
                        window.location.reload();
                      }}
                    >
                      <XCircle size={15} /> Cancel order
                    </button>
                  </div>
                )}
                {order.status === "delivered" && (
                  <div className="rating-row" aria-label="Rate this order">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        type="button"
                        key={star}
                        className={star <= (rating[order.id] ?? 0) ? "selected" : ""}
                        onClick={() => {
                          setRating((current) => ({ ...current, [order.id]: star }));
                          toast.success(`Thanks — ${star}-star rating saved.`);
                        }}
                        aria-label={`${star} stars`}
                      >
                        <Star
                          size={18}
                          fill={star <= (rating[order.id] ?? 0) ? "currentColor" : "none"}
                        />
                      </button>
                    ))}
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
      ) : (
        <div className="empty-state">
          <ReceiptText size={40} />
          <h2>Your first favourite is waiting.</h2>
          <p>Explore a kitchen and try a preview order.</p>
          <Link to="/" className="primary-button">
            Find my lunch
            <ArrowRight size={18} />
          </Link>
        </div>
      )}
    </div>
  );
}
