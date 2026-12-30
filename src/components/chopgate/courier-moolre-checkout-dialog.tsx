import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, ExternalLink, Loader2, ShieldCheck, X } from "lucide-react";
import { money } from "@/lib/money";

export type CourierMoolreCheckoutSession = {
  kind: "bond" | "credit";
  amountPesewas: number;
  reference: string;
  checkoutUrl: string;
};

export function CourierMoolreCheckoutDialog({
  session,
  verifying,
  onClose,
  onVerifyPayment,
}: {
  session: CourierMoolreCheckoutSession | null;
  verifying: boolean;
  onClose: () => void;
  onVerifyPayment: (session: CourierMoolreCheckoutSession) => Promise<void> | void;
}) {
  const [iframeLoaded, setIframeLoaded] = useState(false);

  useEffect(() => {
    setIframeLoaded(false);
  }, [session?.checkoutUrl]);

  useEffect(() => {
    if (!session || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [session]);

  if (!session || typeof document === "undefined") return null;

  const title =
    session.kind === "bond" ? "Security Bond · Moolre Checkout" : "Courier Credit · Moolre Top-up";

  return createPortal(
    <div
      className="cg-moolre-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="courier-moolre-checkout-dialog"
    >
      <div className="cg-moolre-modal-sheet">
        <header className="cg-moolre-modal-header">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--dashboard-gold)]">
              <ShieldCheck size={12} />
              Secured by Moolre
            </span>
            <h2 className="truncate text-sm font-extrabold text-white">
              {title} · {money(session.amountPesewas)}
            </h2>
            <p className="truncate font-mono text-[10.5px] text-white/75">
              Ref {session.reference}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Moolre checkout"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
          >
            <X size={18} />
          </button>
        </header>

        <div className="cg-moolre-modal-frame-wrap">
          {!iframeLoaded && (
            <div className="cg-moolre-modal-loader" role="status">
              <Loader2 size={24} className="animate-spin text-primary" />
              <span className="text-xs font-semibold text-muted-foreground">
                Loading Moolre payment gateway…
              </span>
            </div>
          )}
          <iframe
            key={session.checkoutUrl}
            src={session.checkoutUrl}
            title="Moolre Mobile Money Checkout"
            allow="payment *"
            referrerPolicy="no-referrer-when-downgrade"
            onLoad={() => setIframeLoaded(true)}
            className="h-full w-full border-0 bg-white"
          />
        </div>

        <footer className="cg-moolre-modal-footer">
          <button
            type="button"
            disabled={verifying}
            onClick={() => void onVerifyPayment(session)}
            className="primary-button flex-1 min-h-[42px] justify-center text-xs"
          >
            <CheckCircle2 size={15} />
            {verifying ? "Checking payment…" : "I've paid — Verify now"}
          </button>
          <a
            href={session.checkoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="outline-button min-h-[42px] px-3 text-xs shrink-0"
            title="Open payment gateway in a separate browser tab if blocked"
          >
            <ExternalLink size={14} />
            Browser
          </a>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
