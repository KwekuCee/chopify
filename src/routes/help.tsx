import { createFileRoute } from "@tanstack/react-router";
import { Headphones, MessageCircle, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";
import { BRAND_NAME, foodImages, pageHead } from "@/lib/catalog";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "@/lib/form-draft";
import { useIdempotencyKey } from "@/lib/idempotency";
import { buildBreadcrumbJsonLd, buildFaqPageJsonLd, CHOPIFY_FAQ_ITEMS } from "@/lib/seo";
import { submitSupportTicketFn } from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";

const HELP_DRAFT_ID = "help_ticket_v1";

type HelpDraft = {
  category?: string;
  senderName?: string;
  senderPhone?: string;
  senderEmail?: string;
  subject?: string;
  description?: string;
};

type HelpFieldErrors = {
  senderEmail?: string;
  subject?: string;
  description?: string;
};

export const Route = createFileRoute("/help")({
  head: () =>
    pageHead(
      `${BRAND_NAME} Help & Delivery Questions`,
      "Get answers about Chopify lunch ordering, delivery fees, payment options and handover codes. Contact support about customer, vendor or courier issues.",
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
  const [fieldErrors, setFieldErrors] = useState<HelpFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const { getKey, rotateKey } = useIdempotencyKey("help_ticket");

  useEffect(() => {
    const saved = loadFormDraft<HelpDraft>(HELP_DRAFT_ID);
    if (saved) {
      if (saved.category) setCategory(saved.category);
      if (saved.senderName) setSenderName(saved.senderName);
      if (saved.senderPhone) setSenderPhone(saved.senderPhone);
      if (saved.senderEmail) setSenderEmail(saved.senderEmail);
      if (saved.subject) setSubject(saved.subject);
      if (saved.description) setDescription(saved.description);
    }
    setDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (!draftLoaded) return;
    saveFormDraft(HELP_DRAFT_ID, {
      category,
      senderName,
      senderPhone,
      senderEmail,
      subject,
      description,
    });
  }, [draftLoaded, category, senderName, senderPhone, senderEmail, subject, description]);

  useEffect(() => {
    if (account) {
      setSenderName((prev) => prev || account.fullName);
      setSenderPhone((prev) => prev || account.phone);
      setSenderEmail((prev) => prev || account.email);
    } else if (user?.email) {
      setSenderEmail((prev) => prev || user.email || "");
    }
  }, [account, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanEmail = senderEmail.trim();
    const nextErrors: HelpFieldErrors = {};
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.senderEmail = "Enter a valid reply email address.";
    }
    if (subject.trim().length < 3) {
      nextErrors.subject = "Enter a short subject (at least 3 characters).";
    }
    if (description.trim().length < 10) {
      nextErrors.description = "Please add at least 10 characters so our team can help.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError(null);
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await submitSupportTicketFn({
        data: {
          senderName: senderName.trim(),
          senderPhone: senderPhone.trim(),
          senderEmail: cleanEmail,
          category,
          subject: subject.trim(),
          message: description.trim(),
          idempotencyKey: getKey(),
        },
      });
      rotateKey();
      clearFormDraft(HELP_DRAFT_ID);
      setSubject("");
      setDescription("");
      toast.success(res.message);
    } catch (err) {
      const friendly = reportAndFormatError(
        "help-support-ticket",
        err,
        "We couldn't submit your ticket right now. Check your connection and try again, or use WhatsApp Support.",
        "support",
      );
      setSubmitError(friendly);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="simple-page">
      <span className="eyebrow">WE’RE HERE TO MAKE LUNCH EASY</span>
      <h1>Need a hand?</h1>
      <div className="faq-list">
        {[
          ...CHOPIFY_FAQ_ITEMS.map((item) => [item.question, item.answer] as const),
          [
            "Can I order from two kitchens?",
            "Each order is from one kitchen. Clear your basket before choosing a different one.",
          ],
          [
            "How can I contact support?",
            "Tap WhatsApp Support below to start a direct chat, submit a support ticket, or click Contact Support from any portal — tickets route to support@chopify.shop, vendor@chopify.shop, or courier@chopify.shop.",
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
              WhatsApp Support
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
        <form noValidate onSubmit={(e) => void handleSubmit(e)}>
          {submitError && (
            <div className="preview-alert mb-3" role="alert">
              <strong>Could not submit ticket</strong>
              <p>{submitError}</p>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <select
              className="auth-text-input w-full"
              aria-label="Support category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="customer">Customer Orders &amp; Delivery</option>
              <option value="vendor">Vendor Kitchen Partner</option>
              <option value="courier">Courier Dispatch &amp; Bond</option>
              <option value="payment">Payment / MoMo / Wallet</option>
              <option value="general">General</option>
            </select>
            <input
              className="auth-text-input w-full"
              aria-label="Your name"
              placeholder="Your name"
              value={senderName}
              onChange={(event) => setSenderName(event.target.value)}
            />
            <input
              className="auth-text-input w-full"
              aria-label="Phone number"
              placeholder="Phone (e.g. 024 000 0000)"
              value={senderPhone}
              onChange={(event) => setSenderPhone(event.target.value)}
            />
            <div>
              <input
                type="email"
                className="auth-text-input w-full"
                aria-label="Reply email address"
                aria-invalid={Boolean(fieldErrors.senderEmail)}
                aria-describedby={fieldErrors.senderEmail ? "help-email-error" : undefined}
                placeholder="Reply email address *"
                value={senderEmail}
                onChange={(event) => {
                  setSenderEmail(event.target.value);
                  if (fieldErrors.senderEmail) {
                    setFieldErrors((prev) =>
                      (() => {
                        const next = { ...prev };
                        delete next.senderEmail;
                        return next;
                      })(),
                    );
                  }
                }}
              />
              {fieldErrors.senderEmail && (
                <p id="help-email-error" className="cg-field-error" role="alert">
                  {fieldErrors.senderEmail}
                </p>
              )}
            </div>
            <div className="md:col-span-2">
              <input
                className="auth-text-input w-full"
                aria-label="Subject"
                aria-invalid={Boolean(fieldErrors.subject)}
                aria-describedby={fieldErrors.subject ? "help-subject-error" : undefined}
                placeholder="Subject *"
                value={subject}
                onChange={(event) => {
                  setSubject(event.target.value);
                  if (fieldErrors.subject) {
                    setFieldErrors((prev) =>
                      (() => {
                        const next = { ...prev };
                        delete next.subject;
                        return next;
                      })(),
                    );
                  }
                }}
              />
              {fieldErrors.subject && (
                <p id="help-subject-error" className="cg-field-error" role="alert">
                  {fieldErrors.subject}
                </p>
              )}
            </div>
            <div className="md:col-span-2">
              <textarea
                className="auth-text-input w-full min-h-[110px]"
                aria-label="Details"
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? "help-desc-error" : undefined}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  if (fieldErrors.description) {
                    setFieldErrors((prev) =>
                      (() => {
                        const next = { ...prev };
                        delete next.description;
                        return next;
                      })(),
                    );
                  }
                }}
                maxLength={2000}
                placeholder="Tell us what happened (at least 10 characters)"
              />
              {fieldErrors.description && (
                <p id="help-desc-error" className="cg-field-error" role="alert">
                  {fieldErrors.description}
                </p>
              )}
            </div>
          </div>
          <div className="ops-actions mt-3">
            <button type="submit" className="primary-button" disabled={submitting}>
              <Send size={15} />
              {submitting ? "Sending..." : "Submit ticket"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
