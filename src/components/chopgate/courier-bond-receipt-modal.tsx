import { useEffect } from "react";
import { CheckCircle2, Copy, Download, Printer, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import {
  buildBondReceiptFilename,
  buildBondReceiptPdf,
  buildBondReceiptText,
  formatBondReceiptTimestamp,
  type CourierBondReceiptData,
} from "@/lib/bond-receipt";
import { money } from "@/lib/money";

export function CourierBondReceiptModal({
  receipt,
  onClose,
}: {
  receipt: CourierBondReceiptData | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!receipt) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [receipt, onClose]);

  if (!receipt) return null;

  const handleDownloadPdf = () => {
    try {
      const pdfBytes = buildBondReceiptPdf(receipt);
      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = buildBondReceiptFilename(receipt.reference);
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
      toast.success("Downloaded Security Bond PDF receipt.");
    } catch {
      toast.error("Could not generate PDF receipt. Try Print Receipt instead.");
    }
  };

  const handlePrint = () => {
    try {
      window.print();
    } catch {
      toast.error("Could not open print dialog on this device.");
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildBondReceiptText(receipt));
      toast.success("Bond deposit receipt copied to clipboard.");
    } catch {
      toast.error("Could not copy receipt text.");
    }
  };

  return (
    <div
      className="cg-cmdk-backdrop cg-bond-receipt-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="courier-bond-receipt-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="printable-bond-receipt"
        className="cg-cmdk-dialog max-w-xl overflow-hidden bg-card p-0"
      >
        <div className="bg-primary px-5 py-4 text-primary-foreground border-b-4 border-[#f4b400]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary-foreground/80 block">
                CHOPIFY · MOOLRE SECURITY BOND RECEIPT
              </span>
              <h2
                id="courier-bond-receipt-title"
                className="mt-1 flex items-center gap-2 text-lg font-extrabold tracking-tight text-primary-foreground"
              >
                <ShieldCheck size={18} />
                <span className="cg-mono-num">{receipt.reference}</span>
              </h2>
              <p className="mt-0.5 text-xs text-primary-foreground/85">
                {formatBondReceiptTimestamp(receipt.createdAt)}
              </p>
            </div>
            <button
              type="button"
              className="no-print inline-flex h-9 w-9 items-center justify-center rounded-lg border border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/20"
              aria-label="Close security bond receipt"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
            <CheckCircle2 size={13} />
            Verified via {receipt.paymentProvider || "Moolre"}
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:grid-cols-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground block">
                Amount deposited
              </span>
              <strong className="cg-mono-num mt-0.5 block text-2xl font-extrabold text-primary tabular-nums">
                {money(receipt.amountPesewas)}
              </strong>
              <span className="text-[11px] text-muted-foreground">
                Credited immediately to bond balance
              </span>
            </div>
            <div className="sm:border-l sm:border-border sm:pl-4">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground block">
                Updated bond held
              </span>
              <strong className="cg-mono-num mt-0.5 block text-2xl font-extrabold text-foreground tabular-nums">
                {money(receipt.balanceAfterPesewas)}
              </strong>
              <span className="text-[11px] text-muted-foreground">
                Required minimum: {money(receipt.requiredBondPesewas)}
              </span>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
            <div className="border-b border-border/70 pb-2">
              <dt className="text-muted-foreground">Courier name</dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {receipt.courierName || "Registered Courier"}
              </dd>
            </div>
            <div className="border-b border-border/70 pb-2">
              <dt className="text-muted-foreground">Registered phone</dt>
              <dd className="mt-0.5 font-semibold cg-mono-num text-foreground">
                {receipt.courierPhone || "On file"}
              </dd>
            </div>
            <div className="border-b border-border/70 pb-2">
              <dt className="text-muted-foreground">Moolre reference</dt>
              <dd className="mt-0.5 font-semibold cg-mono-num text-foreground break-all">
                {receipt.reference}
              </dd>
            </div>
            <div className="border-b border-border/70 pb-2">
              <dt className="text-muted-foreground">Receipt ID</dt>
              <dd className="mt-0.5 font-semibold cg-mono-num text-foreground">{receipt.id}</dd>
            </div>
            {receipt.ghanaCardId && (
              <div className="border-b border-border/70 pb-2">
                <dt className="text-muted-foreground">Ghana Card ID</dt>
                <dd className="mt-0.5 font-semibold cg-mono-num text-foreground">
                  {receipt.ghanaCardId}
                </dd>
              </div>
            )}
            {receipt.vehicleLabel && (
              <div className="border-b border-border/70 pb-2">
                <dt className="text-muted-foreground">Vehicle / Plate</dt>
                <dd className="mt-0.5 font-semibold text-foreground">{receipt.vehicleLabel}</dd>
              </div>
            )}
          </dl>

          {receipt.note && (
            <div className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
              <strong className="text-foreground">Ledger note:</strong> {receipt.note}
            </div>
          )}

          <p className="rounded-xl border border-border/80 bg-muted/30 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
            <strong className="text-foreground">Refundable bond terms:</strong>{" "}
            {money(receipt.serviceChargePerDropPesewas)} is deducted automatically per completed
            delivery. Remaining balance is refundable to your registered Mobile Money wallet upon
            account exit · Official electronic receipt by <strong>chopify.shop</strong>.
          </p>

          <div className="no-print flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" className="outline-button min-h-[42px]" onClick={handleCopy}>
              <Copy size={14} /> Copy
            </button>
            <button type="button" className="outline-button min-h-[42px]" onClick={handlePrint}>
              <Printer size={14} /> Print receipt
            </button>
            <button
              type="button"
              className="primary-button min-h-[42px]"
              onClick={handleDownloadPdf}
            >
              <Download size={14} /> Download PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
