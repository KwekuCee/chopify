import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ReceiptText, ArrowRight, Clock3 } from "lucide-react";
import { pageHead } from "@/lib/catalog";
import { supabase } from "@/integrations/supabase/client";
import { useChopGate } from "@/components/chopgate/provider";
import { money } from "@/lib/money";
export const Route = createFileRoute("/orders")({
  head: () =>
    pageHead("My lunch orders", "Your private lunch order history and gate handover details."),
  component: Orders,
});
function Orders() {
  const { user, setAuthOpen } = useChopGate();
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
          {data.map((order) => (
            <article className="order-card" key={order.id}>
              <div className="section-heading">
                <strong>{order.order_number}</strong>
                <span className="subtle-tag">PREVIEW · NOT DISPATCHED</span>
              </div>
              <p>
                {new Date(order.created_at).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
              <div className="order-row">
                <span>
                  <Clock3 size={17} />
                  12:30 PM · Main gate
                </span>
                <b>{money(order.food_total_pesewas + order.delivery_fee_pesewas)}</b>
              </div>
              <div className="order-code-row">
                Sample code <strong>{order.handover_code}</strong>
                <span>
                  Food: {order.payment_mode === "momo" ? "MoMo to vendor" : "Cash to rider"} ·
                  Delivery: cash to rider
                </span>
              </div>
            </article>
          ))}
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
