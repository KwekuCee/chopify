import { createFileRoute } from "@tanstack/react-router";
import { Headphones, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
import { submitSupportTicketFn } from "@/lib/ops.functions";

export const Route = createFileRoute("/help")({
  head: () =>
    pageHead(
      "A little help with lunch",
      `Answers about lunch slots, gate collection, shop prices and the ${BRAND_NAME} pilot preview.`,
    ),
  component: Help,
});

function Help() {
  const { account, user, openSupportModal } = useChopGate();
  const [category, setCategory] = useState("customer");
  const [senderName, setSenderName] = useState(account?.fullName ?? "");
  const [senderPhone, setSenderPhone] = useState(account?.phone ?? "");
  const [senderEmail, setSenderEmail] = useState(account?.email ?? user?.email ?? "");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (account) {
      setSenderName((prev) => prev || account.fullName);
      setSenderPhone((prev) => prev || account.phone);
      setSenderEmail((prev) => prev || account.email);
    } else if (user?.email) {
      setSenderEmail((prev) => prev || user.email || "");
    }
  }, [account, user]);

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
            "Submit a support ticket below or click Contact Support from any portal — tickets route to support@chopify.shop, vendor@chopify.shop, or courier@chopify.shop.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <section className="checkout-section">
        <div className="section-heading">
          <h2>Submit a support ticket</h2>
          <button
            type="button"
            className="outline-button"
            onClick={() => openSupportModal("customer")}
          >
            <Headphones size={15} />
            Open quick support modal
          </button>
        </div>
        <div className="ops-form">
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="customer">Customer Orders &amp; Delivery</option>
            <option value="vendor">Vendor Kitchen Partner</option>
            <option value="courier">Courier Dispatch &amp; Bond</option>
            <option value="payment">Payment / MoMo / KoraPay</option>
            <option value="general">General</option>
          </select>
          <input
            placeholder="Your name"
            value={senderName}
            onChange={(event) => setSenderName(event.target.value)}
          />
          <input
            placeholder="Phone (e.g. 024 000 0000)"
            value={senderPhone}
            onChange={(event) => setSenderPhone(event.target.value)}
          />
          <input
            type="email"
            placeholder="Reply email address *"
            value={senderEmail}
            onChange={(event) => setSenderEmail(event.target.value)}
          />
          <input
            placeholder="Subject *"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={2000}
            placeholder="Tell us what happened (at least 10 characters)"
          />
        </div>
        <div className="ops-actions">
          <button
            type="button"
            className="primary-button"
            disabled={
              submitting || !senderEmail.trim() || !subject.trim() || description.trim().length < 10
            }
            onClick={async () => {
              setSubmitting(true);
              try {
                const res = await submitSupportTicketFn({
                  data: {
                    senderName: senderName.trim(),
                    senderPhone: senderPhone.trim(),
                    senderEmail: senderEmail.trim(),
                    category,
                    subject: subject.trim(),
                    message: description.trim(),
                  },
                });
                setSubject("");
                setDescription("");
                toast.success(res.message);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not submit ticket.");
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <Send size={15} />
            {submitting ? "Sending..." : "Submit ticket"}
          </button>
        </div>
      </section>
    </div>
  );
}
