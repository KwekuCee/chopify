import { useState } from "react";
import { Plus, ReceiptText, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import { submitVendorCustomOrderQuoteFn } from "@/lib/ops.functions";
import type { CustomQuoteBreakdownItem } from "@/lib/ops-types";

type DraftRow = {
  id: string;
  name: string;
  priceGhs: string;
};

function guessInitialRows(
  items: Array<{ name: string; quantity: number }>,
  defaultTotalPesewas: number,
): DraftRow[] {
  const rawNames = items.map((i) => i.name).join(", ");
  const parts = rawNames
    .split(/,|&|\band\b|\bwith\b|\+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && p.length <= 45);
  if (parts.length >= 2 && parts.length <= 6) {
    return parts.map((name, idx) => ({
      id: `row-${idx}`,
      name,
      priceGhs: "",
    }));
  }
  return [
    {
      id: "row-0",
      name: rawNames.slice(0, 60) || "Custom meal",
      priceGhs: (defaultTotalPesewas / 100).toFixed(2),
    },
  ];
}

export function VendorCustomQuoteComposer({
  orderId,
  orderNumber,
  items,
  currentFoodTotalPesewas,
  existingBreakdown,
  existingNote,
  customQuoteStatus,
  customQuotePesewas,
  compact = false,
  onSuccess,
}: {
  orderId: string;
  orderNumber: string;
  items: Array<{ name: string; quantity: number }>;
  currentFoodTotalPesewas: number;
  existingBreakdown?: CustomQuoteBreakdownItem[] | undefined;
  existingNote?: string | undefined;
  customQuoteStatus?: "pending_vendor" | "quoted" | "approved" | "declined" | undefined;
  customQuotePesewas?: number | undefined;
  compact?: boolean;
  onSuccess?: () => Promise<void> | void;
}) {
  const [rows, setRows] = useState<DraftRow[]>(() =>
    existingBreakdown && existingBreakdown.length > 0
      ? existingBreakdown.map((b, idx) => ({
          id: `row-${idx}`,
          name: b.name,
          priceGhs: (b.pricePesewas / 100).toFixed(2),
        }))
      : guessInitialRows(items, currentFoodTotalPesewas),
  );
  const [note, setNote] = useState(existingNote ?? "");
  const [submitting, setSubmitting] = useState(false);

  const computedTotalPesewas = rows.reduce((sum, row) => {
    const val = Number(row.priceGhs);
    if (!Number.isFinite(val) || val <= 0) return sum;
    return sum + Math.round(val * 100);
  }, 0);

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      { id: `row-${Date.now()}-${prev.length}`, name: "", priceGhs: "" },
    ]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const breakdown: CustomQuoteBreakdownItem[] = [];
    for (const row of rows) {
      const cleanName = row.name.trim();
      const parsed = Number(row.priceGhs);
      if (!cleanName && !row.priceGhs.trim()) continue;
      if (cleanName.length < 2) {
        toast.error("Enter a name for each item or ingredient you are pricing.");
        return;
      }
      if (!Number.isFinite(parsed) || parsed <= 0) {
        toast.error(`Enter a valid GH¢ price for "${cleanName}".`);
        return;
      }
      breakdown.push({ name: cleanName, pricePesewas: Math.round(parsed * 100) });
    }
    const totalPesewas = breakdown.reduce((sum, item) => sum + item.pricePesewas, 0);
    if (breakdown.length === 0 || totalPesewas < 500) {
      toast.error("Set prices totalling at least GH¢5.00 before sending to the customer.");
      return;
    }

    setSubmitting(true);
    try {
      await submitVendorCustomOrderQuoteFn({
        data: {
          orderId,
          quotePesewas: totalPesewas,
          breakdown,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      toast.success(
        `Price ${money(totalPesewas)} sent to customer for ${orderNumber}. Waiting for payment.`,
      );
      if (onSuccess) await onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send custom price quote.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-muted/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
          <ReceiptText size={14} className="text-primary" />
          {customQuoteStatus === "quoted" && customQuotePesewas
            ? `Price sent: ${money(customQuotePesewas)} · Waiting for customer payment`
            : customQuoteStatus === "approved"
              ? "Customer paid/approved custom price"
              : "Set prices for this custom order so customer can pay"}
        </span>
        {computedTotalPesewas > 0 && (
          <strong className="text-xs font-extrabold tabular-nums text-foreground">
            Total: {money(computedTotalPesewas)}
          </strong>
        )}
      </div>

      {customQuoteStatus !== "approved" && (
        <form className="space-y-2" onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-1.5">
            {rows.map((row) => (
              <div key={row.id} className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={80}
                  placeholder="Item (e.g. Plain rice, Sausage, Egg)"
                  value={row.name}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)),
                    )
                  }
                  className={`auth-text-input min-w-0 flex-1 ${compact ? "text-sm" : "text-xs"}`}
                />
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  placeholder="GH¢"
                  aria-label={`Price in GH¢ for ${row.name || "item"}`}
                  value={row.priceGhs}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, priceGhs: e.target.value } : r)),
                    )
                  }
                  className={`auth-text-input w-24 shrink-0 tabular-nums ${compact ? "text-sm" : "text-xs"}`}
                />
                {rows.length > 1 && (
                  <button
                    type="button"
                    aria-label="Remove item row"
                    onClick={() => removeRow(row.id)}
                    className="outline-button min-h-[38px] px-2.5 text-xs"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={addRow} className="outline-button min-h-[36px] text-xs">
              <Plus size={14} /> Add item / material
            </button>
            <input
              type="text"
              maxLength={140}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (e.g. 2 sausages + 1 fried egg)"
              className="auth-text-input min-w-0 w-full flex-1 text-xs sm:w-auto sm:min-w-[160px]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || computedTotalPesewas < 500}
            className="primary-button min-h-[42px] w-full text-xs font-bold"
          >
            <Send size={14} />
            {submitting
              ? "Sending price…"
              : customQuoteStatus === "quoted"
                ? `Update & resend price (${money(computedTotalPesewas)})`
                : `Send price (${money(computedTotalPesewas)}) to customer`}
          </button>
        </form>
      )}
    </div>
  );
}
