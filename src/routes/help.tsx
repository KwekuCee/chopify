import { createFileRoute } from "@tanstack/react-router";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
import { useState } from "react";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import { toast } from "sonner";
export const Route = createFileRoute("/help")({
  head: () =>
    pageHead(
      "A little help with lunch",
      `Answers about lunch slots, gate collection, shop prices and the ${BRAND_NAME} pilot preview.`,
    ),
  component: Help,
});
function Help() {
  const { user } = useChopGate();
  const [category, setCategory] = useState("payment");
  const [description, setDescription] = useState("");
  return (
    <div className="simple-page">
      <span className="eyebrow">WE’RE HERE TO MAKE LUNCH EASY</span>
      <h1>Need a hand?</h1>
      <p className="page-intro">A few things worth knowing before your first lunch.</p>
      <div className="faq-list">
        {[
          [
            `Is ${BRAND_NAME} taking real orders?`,
            "Not yet. This version lets you explore sample kitchens and save preview orders. No money is collected, and no vendor or courier is notified.",
          ],
          [
            "What time do I collect my lunch?",
            "The planned lunch handover is 12:30 PM, with orders closing at 11:30 AM. Live opening dates and slot availability will be confirmed for the pilot.",
          ],
          [
            "Who do I pay?",
            "Food is paid directly to the vendor by MoMo, or in cash to the courier where offered. Delivery is GH¢5.00 cash to your courier during the 12:00 PM – 1:00 PM break. Deliveries outside break time use pooled per-person rates (1–3 orders: GH¢8.00 each, 4–6 orders: GH¢7.00 each, 7+ orders: GH¢6.00 each). There is no customer platform fee.",
          ],
          [
            "Where do I meet my courier?",
            "The planned pilot handover point is Parliament House main gate, subject to administration and security approval.",
          ],
          [
            "Can I order from two kitchens?",
            "Each order is from one kitchen. Clear your basket before choosing a different one.",
          ],
          [
            "How can I contact support?",
            "A verified support number and WhatsApp service will be added before live launch. Please do not send payment to any sample kitchen.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <section className="checkout-section">
        <h2>Submit a support ticket</h2>
        <div className="ops-form">
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="missing_item">Missing item</option>
            <option value="wrong_order">Wrong order</option>
            <option value="food_safety">Food safety</option>
            <option value="late_run">Late run</option>
            <option value="payment">Payment</option>
            <option value="other">Other</option>
          </select>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={1000}
            placeholder="Tell us what happened"
          />
          <input type="file" accept="image/*" aria-label="Photo evidence" />
        </div>
        <div className="ops-actions">
          <button
            type="button"
            className="primary-button"
            disabled={!user || !description.trim()}
            onClick={async () => {
              const { error } = await supabase.from("support_tickets").insert({
                user_id: user!.id,
                category,
                description: description.trim(),
              });
              if (error) toast.error(error.message);
              else {
                setDescription("");
                toast.success("Support ticket submitted.");
              }
            }}
          >
            Submit ticket
          </button>
          <a
            className="outline-button"
            href={`https://wa.me/233000000000?text=${encodeURIComponent("Chopify support")}`}
            target="_blank"
            rel="noreferrer"
          >
            WhatsApp support
          </a>
        </div>
      </section>
    </div>
  );
}
