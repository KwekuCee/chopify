import { useEffect, useState } from "react";
import { CheckCircle2, Headphones, Mail, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "@/lib/form-draft";
import { useIdempotencyKey } from "@/lib/idempotency";
import { submitSupportTicketFn } from "@/lib/ops.functions";
import type { SupportTicketCategory } from "@/lib/ops-types";
import { reportAndFormatError } from "@/lib/user-errors";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { useChopGate } from "./provider";

const SUPPORT_MODAL_DRAFT_ID = "support_modal_v1";

type SupportModalDraft = {
  category?: SupportTicketCategory;
  senderName?: string;
  senderPhone?: string;
  senderEmail?: string;
  orderNumber?: string;
  subject?: string;
  message?: string;
};

type SupportFieldErrors = {
  senderEmail?: string;
  subject?: string;
  message?: string;
};

const QUICK_TOPICS: Array<{ label: string; subject: string; category?: SupportTicketCategory }> = [
  { label: "Order Issue", subject: "Help with an active lunch order", category: "customer" },
  {
    label: "Payout & Settlement",
    subject: "Payout, bond, or settlement inquiry",
    category: "payment",
  },
  { label: "Account Update", subject: "Account verification or profile update" },
];

function departmentEmailForCategory(category: SupportTicketCategory): string {
  if (category === "vendor") return "vendor@chopify.shop";
  if (category === "courier") return "courier@chopify.shop";
  return "support@chopify.shop";
}

export function ContactSupportModal() {
  const {
    supportOpen,
    setSupportOpen,
    supportDefaultCategory,
    supportDefaultOrderNumber,
    account,
    user,
    activeRole,
  } = useChopGate();

  const resolvedDefaultCategory: SupportTicketCategory =
    supportDefaultCategory ??
    (account?.role === "vendor" || activeRole === "vendor"
      ? "vendor"
      : account?.role === "courier" || activeRole === "courier"
        ? "courier"
        : "customer");

  const [category, setCategory] = useState<SupportTicketCategory>(resolvedDefaultCategory);
  const [senderName, setSenderName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SupportFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<{
    ticketNumber: string;
    targetInbox: string;
  } | null>(null);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const { getKey, rotateKey } = useIdempotencyKey("support_modal");

  useEffect(() => {
    if (supportOpen) {
      const saved = loadFormDraft<SupportModalDraft>(SUPPORT_MODAL_DRAFT_ID);
      setCategory(saved?.category ?? resolvedDefaultCategory);
      setSenderName(saved?.senderName || account?.fullName || "");
      setSenderPhone(saved?.senderPhone || account?.phone || "");
      setSenderEmail(saved?.senderEmail || account?.email || user?.email || "");
      setOrderNumber(supportDefaultOrderNumber || saved?.orderNumber || "");
      setSubject(saved?.subject || "");
      setMessage(saved?.message || "");
      setFieldErrors({});
      setSubmitError(null);
      setSubmittedTicket(null);
      setDraftHydrated(true);
    } else {
      setDraftHydrated(false);
    }
  }, [supportOpen, resolvedDefaultCategory, account, user, supportDefaultOrderNumber]);

  useEffect(() => {
    if (!supportOpen || !draftHydrated || submittedTicket) return;
    saveFormDraft(SUPPORT_MODAL_DRAFT_ID, {
      category,
      senderName,
      senderPhone,
      senderEmail,
      orderNumber,
      subject,
      message,
    });
  }, [
    supportOpen,
    draftHydrated,
    submittedTicket,
    category,
    senderName,
    senderPhone,
    senderEmail,
    orderNumber,
    subject,
    message,
  ]);

  const targetInbox = departmentEmailForCategory(category);
  const whatsappSupportUrl = buildSupportWhatsappUrl(
    orderNumber.trim()
      ? `Hi Chopify Support, I need help with order ${orderNumber.trim()}.`
      : `Hi Chopify Support (${category}), I need assistance.`,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanEmail = senderEmail.trim();
    const nextErrors: SupportFieldErrors = {};
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.senderEmail = "Enter a valid email address so we can reply to your ticket.";
    }
    if (subject.trim().length < 3) {
      nextErrors.subject = "Enter a short subject line (at least 3 characters).";
    }
    if (message.trim().length < 10) {
      nextErrors.message = "Include at least 10 characters explaining how we can help.";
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
          message: message.trim(),
          ...(orderNumber.trim() ? { orderNumber: orderNumber.trim() } : {}),
          idempotencyKey: getKey(),
        },
      });
      rotateKey();
      clearFormDraft(SUPPORT_MODAL_DRAFT_ID);
      setSubmittedTicket({
        ticketNumber: res.ticket.ticketNumber,
        targetInbox: res.ticket.targetInbox,
      });
      setSubject("");
      setMessage("");
      toast.success(res.message);
    } catch (error) {
      const friendly = reportAndFormatError(
        "contact-support-modal",
        error,
        "We couldn't send your support ticket right now. Check your connection and try again, or tap WhatsApp Support above.",
        "support",
      );
      setSubmitError(friendly);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-h-[88dvh] overflow-y-auto rounded-2xl p-4 sm:max-w-lg sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Headphones size={19} className="text-primary" />
            Contact Chopify Support
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-900">Need faster help?</p>
          </div>
          <a
            href={whatsappSupportUrl}
            target="_blank"
            rel="noreferrer"
            className="outline-button inline-flex shrink-0 items-center gap-1.5 border-emerald-600/40 bg-background px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/10"
          >
            <MessageCircle size={14} />
            WhatsApp Support
          </a>
        </div>

        {submittedTicket ? (
          <div className="space-y-4 py-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-emerald-900">
                <CheckCircle2 size={18} />
                Ticket {submittedTicket.ticketNumber} received
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <a
                href={buildSupportWhatsappUrl(
                  `Hi Chopify Support, following up on ticket ${submittedTicket.ticketNumber}.`,
                )}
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
                onClick={() => setSubmittedTicket(null)}
              >
                Send another ticket
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => setSupportOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="space-y-3.5" noValidate onSubmit={(e) => void handleSubmit(e)}>
            {submitError && (
              <div className="preview-alert my-0" role="alert">
                <strong>Could not send ticket</strong>
                <p>{submitError}</p>
              </div>
            )}

            <div>
              <span className="auth-phone-label block mb-1.5">Quick topics</span>
              <div className="flex flex-wrap gap-2">
                {QUICK_TOPICS.map((topic) => (
                  <button
                    key={topic.label}
                    type="button"
                    className="outline-button text-xs py-1.5 px-3"
                    onClick={() => {
                      setSubject(topic.subject);
                      setFieldErrors((prev) =>
                        (() => {
                          const next = { ...prev };
                          delete next.subject;
                          return next;
                        })(),
                      );
                      if (topic.category && !supportDefaultCategory) {
                        setCategory(topic.category);
                      }
                    }}
                  >
                    {topic.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="auth-phone-label" htmlFor="support-category">
                  Department / Category
                </label>
                <select
                  id="support-category"
                  className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                >
                  <option value="customer">Customer Orders &amp; Delivery</option>
                  <option value="vendor">Vendor Kitchen Partner</option>
                  <option value="courier">Courier Dispatch &amp; Bond</option>
                  <option value="payment">MoMo / Wallet / Billing</option>
                  <option value="general">General / Legal / Privacy</option>
                </select>
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="support-order">
                  Order reference (optional)
                </label>
                <input
                  id="support-order"
                  className="auth-text-input mt-1"
                  placeholder="e.g. CHP-1042"
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="auth-phone-label" htmlFor="support-name">
                  Your name
                </label>
                <input
                  id="support-name"
                  className="auth-text-input mt-1"
                  placeholder="Full name"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                />
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="support-phone">
                  Phone number
                </label>
                <input
                  id="support-phone"
                  className="auth-text-input mt-1"
                  placeholder="024 000 0000"
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="support-email">
                Reply-to email address *
              </label>
              <input
                id="support-email"
                type="email"
                required
                aria-invalid={Boolean(fieldErrors.senderEmail)}
                aria-describedby={fieldErrors.senderEmail ? "support-email-error" : undefined}
                className="auth-text-input mt-1"
                placeholder="you@example.com"
                value={senderEmail}
                onChange={(e) => {
                  setSenderEmail(e.target.value);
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
                <p id="support-email-error" className="cg-field-error" role="alert">
                  {fieldErrors.senderEmail}
                </p>
              )}
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="support-subject">
                Subject *
              </label>
              <input
                id="support-subject"
                required
                aria-invalid={Boolean(fieldErrors.subject)}
                aria-describedby={fieldErrors.subject ? "support-subject-error" : undefined}
                className="auth-text-input mt-1"
                placeholder="Briefly summarize your request"
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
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
                <p id="support-subject-error" className="cg-field-error" role="alert">
                  {fieldErrors.subject}
                </p>
              )}
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="support-message">
                Details *
              </label>
              <textarea
                id="support-message"
                required
                rows={4}
                maxLength={2000}
                aria-invalid={Boolean(fieldErrors.message)}
                aria-describedby={fieldErrors.message ? "support-message-error" : undefined}
                className="mt-1 w-full rounded-xl border border-border bg-background p-3 text-sm"
                placeholder="Tell us what happened, any order reference, or what update you need..."
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (fieldErrors.message) {
                    setFieldErrors((prev) =>
                      (() => {
                        const next = { ...prev };
                        delete next.message;
                        return next;
                      })(),
                    );
                  }
                }}
              />
              {fieldErrors.message && (
                <p id="support-message-error" className="cg-field-error" role="alert">
                  {fieldErrors.message}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Mail size={13} />
                Routes to <strong>{targetInbox}</strong>
              </span>
              <button type="submit" className="primary-button" disabled={submitting}>
                <Send size={15} />
                {submitting ? "Sending ticket..." : "Send support ticket"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
