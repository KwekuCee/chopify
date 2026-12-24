import { createFileRoute } from "@tanstack/react-router";
import { Headphones, MessageCircle, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";
import { BRAND_NAME, foodImages, pageHead } from "@/lib/catalog";
import { buildBreadcrumbJsonLd, buildFaqPageJsonLd, CHOPIFY_FAQ_ITEMS } from "@/lib/seo";
import { submitSupportTicketFn } from "@/lib/ops.functions";
import { buildSupportWhatsappUrl, SUPPORT_WHATSAPP_DISPLAY } from "@/lib/whatsapp";

export const Route = createFileRoute("/help")({
  head: () =>
    pageHead(
      `Help & FAQ · ${BRAND_NAME} Accra Lunch Delivery`,
      "Answers on Chopify 11:30 AM cut-off, 12:30 PM Parliament House & Accra office drops, GH¢5.00 delivery fees, MoMo/Moolre payments, and order tracking.",
      foodImages["jollof"],
      "/help",
      {
        jsonLd: [
          buildFaqPageJsonLd(CHOPIFY_FAQ_ITEMS),
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Help & FAQ", path: "/help" },
          ]),
        ],
      },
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
          ...CHOPIFY_FAQ_ITEMS.map((item) => [item.question, item.answer] as const),
          [
            "Can I order from two kitchens?",
            "Each order is from one kitchen. Clear your basket before choosing a different one.",
          ],
          [
            "How can I contact support?",
            `Message Chopify WhatsApp Support directly on ${SUPPORT_WHATSAPP_DISPLAY}, submit a support ticket below, or click Contact Support from any portal — tickets route to support@chopify.shop, vendor@chopify.shop, or courier@chopify.shop.`,
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <section className="checkout-section">
        <div className="section-heading flex-wrap gap-2">
          <h2>Submit a support ticket</h2>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={buildSupportWhatsappUrl("Hi Chopify Support, I need help.")}
              target="_blank"
              rel="noreferrer"
              className="outline-button"
            >
              <MessageCircle size={15} />
              WhatsApp {SUPPORT_WHATSAPP_DISPLAY}
            </a>
            <button
              type="button"
              className="outline-button"
              onClick={() => openSupportModal("customer")}
            >
              <Headphones size={15} />
              Open quick support modal
            </button>
          </div>
        </div>
        <div className="ops-form">
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="customer">Customer Orders &amp; Delivery</option>
            <option value="vendor">Vendor Kitchen Partner</option>
            <option value="courier">Courier Dispatch &amp; Bond</option>
            <option value="payment">Payment / MoMo / Moolre</option>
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
