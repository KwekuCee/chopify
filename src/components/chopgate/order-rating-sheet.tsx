import { useEffect, useState } from "react";
import { Bike, Star, Utensils, X } from "lucide-react";
import type { TrackingOrderView } from "@/components/chopgate/delivery-tracker";

export type OrderRatingSheetProps = {
  courierOrder: TrackingOrderView | null;
  vendorOrder: TrackingOrderView | null;
  courierRatingDraft: Record<string, number>;
  setCourierRatingDraft: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  courierCommentDraft: Record<string, string>;
  setCourierCommentDraft: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  submittingCourierRatingId: string | null;
  onSubmitCourierRating: (order: TrackingOrderView) => Promise<void> | void;
  vendorRatingDraft: Record<string, number>;
  setVendorRatingDraft: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  vendorCommentDraft: Record<string, string>;
  setVendorCommentDraft: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  submittingVendorRatingId: string | null;
  onSubmitVendorRating: (order: TrackingOrderView) => Promise<void> | void;
  onDismissCourier: (orderId: string) => void;
  onDismissVendor: (orderId: string) => void;
};

export function OrderRatingSheet({
  courierOrder,
  vendorOrder,
  courierRatingDraft,
  setCourierRatingDraft,
  courierCommentDraft,
  setCourierCommentDraft,
  submittingCourierRatingId,
  onSubmitCourierRating,
  vendorRatingDraft,
  setVendorRatingDraft,
  vendorCommentDraft,
  setVendorCommentDraft,
  submittingVendorRatingId,
  onSubmitVendorRating,
  onDismissCourier,
  onDismissVendor,
}: OrderRatingSheetProps) {
  const activeStep: "courier" | "vendor" | null = courierOrder
    ? "courier"
    : vendorOrder
      ? "vendor"
      : null;

  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!activeStep) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 120);
    return () => window.clearTimeout(timer);
  }, [activeStep, courierOrder?.id, vendorOrder?.id]);

  if (!activeStep || !visible) return null;

  if (activeStep === "courier" && courierOrder) {
    const selectedStars = courierRatingDraft[courierOrder.id] ?? 0;
    const busy = submittingCourierRatingId === courierOrder.id;
    return (
      <div
        className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-3 sm:p-4 pointer-events-none"
        role="dialog"
        aria-modal="false"
        aria-label="Rate your courier"
      >
        <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-emerald-900/15 bg-card p-4 shadow-2xl space-y-3 animate-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {courierOrder.assignedCourierPhotoUrl ? (
                <img
                  src={courierOrder.assignedCourierPhotoUrl}
                  alt={courierOrder.assignedCourierName || "Your courier"}
                  className="h-10 w-10 shrink-0 rounded-full object-cover border border-border"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[#166534]">
                  <Bike size={18} />
                </span>
              )}
              <div className="min-w-0">
                <strong className="block truncate text-sm font-extrabold text-foreground">
                  Rate your courier
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {courierOrder.assignedCourierName || "Dispatch rider"} · #
                  {courierOrder.orderNumber}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close courier rating"
              onClick={() => onDismissCourier(courierOrder.id)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X size={15} />
            </button>
          </div>

          <div
            className="flex items-center justify-center gap-2 py-1"
            aria-label="Rate from 1 to 5 stars"
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`Rate courier ${star} out of 5 stars`}
                onClick={() =>
                  setCourierRatingDraft((prev) => ({ ...prev, [courierOrder.id]: star }))
                }
                className={`p-1 transition-transform hover:scale-110 ${
                  star <= selectedStars ? "text-[#eab308]" : "text-muted-foreground/40"
                }`}
              >
                <Star size={28} fill={star <= selectedStars ? "currentColor" : "none"} />
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <input
              className="auth-text-input !h-10 flex-1 !text-xs"
              placeholder="Optional note…"
              maxLength={240}
              value={courierCommentDraft[courierOrder.id] ?? ""}
              onChange={(e) =>
                setCourierCommentDraft((prev) => ({
                  ...prev,
                  [courierOrder.id]: e.target.value,
                }))
              }
            />
            <button
              type="button"
              className="primary-button !min-h-[40px] !px-4 text-xs font-extrabold shrink-0"
              disabled={busy || selectedStars < 1}
              onClick={() => void onSubmitCourierRating(courierOrder)}
            >
              {busy ? "Saving…" : "Next"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeStep === "vendor" && vendorOrder) {
    const selectedStars = vendorRatingDraft[vendorOrder.id] ?? 0;
    const busy = submittingVendorRatingId === vendorOrder.id;
    return (
      <div
        className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-3 sm:p-4 pointer-events-none"
        role="dialog"
        aria-modal="false"
        aria-label="Rate the vendor"
      >
        <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-emerald-900/15 bg-card p-4 shadow-2xl space-y-3 animate-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
                <Utensils size={18} />
              </span>
              <div className="min-w-0">
                <strong className="block truncate text-sm font-extrabold text-foreground">
                  How was {vendorOrder.vendorName}?
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Order #{vendorOrder.orderNumber} · Rate the kitchen
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close vendor rating"
              onClick={() => onDismissVendor(vendorOrder.id)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X size={15} />
            </button>
          </div>

          <div
            className="flex items-center justify-center gap-2 py-1"
            aria-label="Rate kitchen from 1 to 5 stars"
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`Rate kitchen ${star} out of 5 stars`}
                onClick={() =>
                  setVendorRatingDraft((prev) => ({ ...prev, [vendorOrder.id]: star }))
                }
                className={`p-1 transition-transform hover:scale-110 ${
                  star <= selectedStars ? "text-[#eab308]" : "text-muted-foreground/40"
                }`}
              >
                <Star size={28} fill={star <= selectedStars ? "currentColor" : "none"} />
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <input
              className="auth-text-input !h-10 flex-1 !text-xs"
              placeholder="Optional note…"
              maxLength={280}
              value={vendorCommentDraft[vendorOrder.id] ?? ""}
              onChange={(e) =>
                setVendorCommentDraft((prev) => ({
                  ...prev,
                  [vendorOrder.id]: e.target.value,
                }))
              }
            />
            <button
              type="button"
              className="primary-button !min-h-[40px] !px-4 text-xs font-extrabold shrink-0"
              disabled={busy || selectedStars < 1}
              onClick={() => void onSubmitVendorRating(vendorOrder)}
            >
              {busy ? "Saving…" : "Submit"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
