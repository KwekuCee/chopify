import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Smartphone,
  Banknote,
  ShieldCheck,
  CheckCircle2,
  MapPin,
} from "lucide-react";
import { useChopGate } from "@/components/chopgate/provider";
import { Basket } from "@/components/chopgate/cart";
import { pageHead, type PreviewOrder } from "@/lib/catalog";
import { supabase } from "@/integrations/supabase/client";
import { canPayCash, foodSubtotal, money } from "@/lib/money";
import { toast } from "sonner";
export const Route = createFileRoute("/checkout")({
  head: () =>
    pageHead(
      "Your lunch checkout",
      "Review your lunch, handover point and who you pay. No hidden platform fees.",
    ),
  component: Checkout,
});
function Checkout() {
  const { cart, notes, setNotes, user, setAuthOpen, clear } = useChopGate();
  const [mode, setMode] = useState<"momo" | "cash">("momo");
  const [order, setOrder] = useState<PreviewOrder | null>(null);
  const [consent, setConsent] = useState(false);
  const qc = useQueryClient();
  const subtotal = foodSubtotal(cart);
  const mutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("place_preview_order", {
        p_items: cart.map((i) => ({ id: i.id, quantity: i.quantity })),
        p_notes: notes,
        p_payment_mode: mode,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      setOrder(data);
      clear();
      qc.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (error) => toast.error(error.message),
  });
  if (order)
    return (
      <div className="simple-page confirmation">
        <span className="confirmation-icon">
          <CheckCircle2 size={42} />
        </span>
        <span className="eyebrow">SAVED TO YOUR ACCOUNT</span>
        <h1>Your preview lunch is sorted.</h1>
        <p>This is a test order. No vendor or rider has been notified, and no payment is due.</p>
        <div className="confirmation-card">
          <span>{order.order_number}</span>
          <h3>Sample handover code</h3>
          <strong className="handover-code">{order.handover_code}</strong>
          <p>
            <MapPin size={16} />
            Parliament House · Main gate
          </p>
          <span>
            Food {money(order.food_total_pesewas)} · Delivery {money(400)} cash to rider
          </span>
        </div>
        <Link to="/orders" className="primary-button">
          View my preview orders
          <ArrowRight size={18} />
        </Link>
      </div>
    );
  if (!cart.length)
    return (
      <div className="simple-page">
        <h1>Your lunch basket is empty.</h1>
        <p>Find something delicious before checking out.</p>
        <Link to="/" className="primary-button">
          Explore kitchens
          <ArrowRight size={18} />
        </Link>
      </div>
    );
  return (
    <div className="customer-layout">
      <section className="home-content">
        <Link to="/" className="back-link">
          <ArrowLeft size={17} />
          Back to kitchens
        </Link>
        <span className="eyebrow">ONE LAST THING BEFORE LUNCH</span>
        <h1>Your lunch, your way.</h1>
        <p className="page-intro">A clear total. A simple handover. No surprises.</p>
        <section className="checkout-section">
          <h2>1. Where and when</h2>
          <label>
            Lunch slot
            <select defaultValue="12:30">
              <option value="12:30">Next open slot · 12:30 PM</option>
            </select>
          </label>
          <label>
            Handover point
            <select defaultValue="gate">
              <option value="gate">Parliament House · Main gate</option>
            </select>
          </label>
          <p className="small muted">
            Live slot availability will be enabled after pilot approval.
          </p>
        </section>
        <section className="checkout-section">
          <h2>2. How you’ll pay for food</h2>
          <button
            className={`payment-choice ${mode === "momo" ? "selected" : ""}`}
            onClick={() => setMode("momo")}
          >
            <Smartphone size={22} />
            <span>
              <strong>MoMo, directly to the vendor</strong>
              <small>
                Food {money(subtotal)} to the kitchen. Delivery {money(400)} cash to the rider.
              </small>
            </span>
            <span className="radio-dot" />
          </button>
          <button
            className={`payment-choice ${mode === "cash" ? "selected" : ""}`}
            disabled={!canPayCash(subtotal)}
            onClick={() => setMode("cash")}
          >
            <Banknote size={22} />
            <span>
              <strong>Cash at the gate</strong>
              <small>
                {canPayCash(subtotal)
                  ? `Pay ${money(subtotal + 400)} to your rider, including food and delivery.`
                  : "Food orders above GH¢300.00 cannot be paid in cash."}
              </small>
            </span>
            <span className="radio-dot" />
          </button>
          <div className="checkout-info">
            <ShieldCheck size={19} />
            <span>
              ChopGate never collects your food or delivery money. You pay the shop price, with no
              platform fee.
            </span>
          </div>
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
        <div className="preview-alert">
          <strong>This is a preview order.</strong>
          <p>No payment is taken, and no real lunch is dispatched.</p>
        </div>
        <label className="consent-line">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I understand this is a test order, not a real delivery.
        </label>
        <button
          className="primary-button place-order"
          disabled={!consent || mutation.isPending}
          onClick={() => (user ? mutation.mutate() : setAuthOpen(true))}
        >
          {mutation.isPending
            ? "Saving your preview…"
            : user
              ? "Save preview order"
              : "Sign in to save preview order"}
          <ArrowRight size={18} />
        </button>
      </section>
      <Basket checkout />
    </div>
  );
}
