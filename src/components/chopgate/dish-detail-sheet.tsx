import { useEffect, useState } from "react";
import { Clock3, Heart, Minus, Plus, ShieldCheck, Star, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { resolveDishImage, type MenuItem } from "@/lib/catalog";
import { computeDishLineTotalPesewas } from "@/lib/home-discovery";
import { DELIVERY_FEE_PESEWAS, money } from "@/lib/money";

const PEPPER_OPTIONS = [
  { value: "Normal", label: "Normal pepper", hint: "Kitchen standard" },
  { value: "Less pepper", label: "Less pepper", hint: "Mild heat" },
  { value: "No pepper", label: "No pepper", hint: "Zero spice" },
  { value: "Extra pepper", label: "Extra pepper", hint: "Spicy shito" },
] as const;

const PROTEIN_OPTIONS = [
  { value: "", label: "Standard portion", hint: "As listed on menu" },
  { value: "Extra egg", label: "Extra egg", hint: "Kitchen request" },
  { value: "Extra chicken", label: "Extra chicken", hint: "Kitchen request" },
  { value: "Extra fish", label: "Extra fish", hint: "Kitchen request" },
] as const;

export function DishDetailSheet({
  item,
  vendorName,
  rating,
  ratingCount,
  deliveryFeePesewas = DELIVERY_FEE_PESEWAS,
  handoverLabel = "12:30 PM",
  isFavourite = false,
  onToggleFavourite,
  onClose,
  onAddToBasket,
}: {
  item: MenuItem | null;
  vendorName?: string | undefined;
  rating?: number | null | undefined;
  ratingCount?: number | undefined;
  deliveryFeePesewas?: number | undefined;
  handoverLabel?: string | undefined;
  isFavourite?: boolean | undefined;
  onToggleFavourite?: (() => void) | undefined;
  onClose: () => void;
  onAddToBasket: (payload: {
    item: MenuItem;
    quantity: number;
    options: string[];
    itemNotes: string;
  }) => void;
}) {
  const [pepper, setPepper] = useState<string>("Normal");
  const [extraProtein, setExtraProtein] = useState<string>("");
  const [itemNotes, setItemNotes] = useState<string>("");
  const [quantity, setQuantity] = useState<number>(1);

  useEffect(() => {
    if (!item) return;
    setPepper("Normal");
    setExtraProtein("");
    setItemNotes("");
    setQuantity(1);
  }, [item]);

  if (!item) return null;

  const totalPesewas = computeDishLineTotalPesewas(item.price_pesewas, quantity);
  const imgUrl = resolveDishImage(item.image_key);

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        hideCloseButton
        className="cg-dish-sheet-dialog p-0 overflow-hidden gap-0"
        data-testid="dish-detail-sheet"
      >
        <div className="cg-dish-sheet-scroll">
          <div className="cg-dish-sheet-hero">
            <img
              src={imgUrl}
              alt={item.name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="cg-dish-sheet-hero-scrim" />
            <div className="cg-dish-sheet-top-actions">
              <button
                type="button"
                className="cg-sheet-circle-btn"
                onClick={onClose}
                aria-label="Close dish details"
              >
                <X size={18} />
              </button>
              {onToggleFavourite && (
                <button
                  type="button"
                  className={`cg-sheet-circle-btn ${isFavourite ? "is-loved" : ""}`}
                  onClick={onToggleFavourite}
                  aria-label={isFavourite ? "Remove from favourites" : "Save to favourites"}
                >
                  <Heart size={17} fill={isFavourite ? "currentColor" : "none"} />
                </button>
              )}
            </div>
            <span className="cg-dish-sheet-price-tag tabular-nums">
              {money(item.price_pesewas)}
            </span>
          </div>

          <div className="cg-dish-sheet-body">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <DialogTitle className="text-[20px] font-extrabold leading-tight tracking-tight text-foreground">
                  {item.name}
                </DialogTitle>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {vendorName && (
                    <span className="font-semibold text-foreground">{vendorName}</span>
                  )}
                  {vendorName && <span aria-hidden="true">·</span>}
                  <span>{item.category || "Lunch special"}</span>
                  {rating != null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-bold text-foreground tabular-nums">
                        <Star size={12} className="text-primary" fill="currentColor" />
                        {rating.toFixed(1)}
                        {ratingCount ? ` (${ratingCount})` : ""}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="cg-dish-sheet-meta-strip">
              <span>
                <Clock3 size={13} className="text-primary" />
                {handoverLabel} drop
              </span>
              <span>
                <ShieldCheck size={13} className="text-primary" />
                Shop price · {money(deliveryFeePesewas)} delivery
              </span>
            </div>

            {item.description ? (
              <DialogDescription className="text-[13px] leading-relaxed text-muted-foreground">
                {item.description}
              </DialogDescription>
            ) : (
              <DialogDescription className="sr-only">
                Customize your lunch pack before adding it to your basket.
              </DialogDescription>
            )}

            {/* Variation block 1: Pepper level */}
            <div className="cg-dish-variation-card">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                  Pepper level
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground">Pick 1</span>
              </div>
              <div className="cg-dish-radio-list" role="radiogroup" aria-label="Pepper level">
                {PEPPER_OPTIONS.map((opt) => {
                  const selected = pepper === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`cg-dish-radio-row ${selected ? "is-selected" : ""}`}
                      onClick={() => setPepper(opt.value)}
                    >
                      <span className="cg-dish-radio-dot" aria-hidden="true" />
                      <span className="flex-1 text-left font-semibold text-foreground">
                        {opt.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Variation block 2: Extra protein */}
            <div className="cg-dish-variation-card">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                  Add-on preference
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground">Optional</span>
              </div>
              <div className="cg-dish-radio-list" role="radiogroup" aria-label="Extra protein">
                {PROTEIN_OPTIONS.map((opt) => {
                  const selected = extraProtein === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`cg-dish-radio-row ${selected ? "is-selected" : ""}`}
                      onClick={() => setExtraProtein(opt.value)}
                    >
                      <span className="cg-dish-radio-dot" aria-hidden="true" />
                      <span className="flex-1 text-left font-semibold text-foreground">
                        {opt.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional kitchen note */}
            <div className="space-y-1.5">
              <label htmlFor="dish-sheet-note" className="block text-xs font-bold text-foreground">
                Kitchen note (optional)
              </label>
              <input
                id="dish-sheet-note"
                type="text"
                maxLength={80}
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                placeholder="e.g. stew on the side, extra gari..."
                className="auth-text-input"
              />
            </div>
          </div>
        </div>

        {/* Sticky Crimson Bottom Action Pill Bar with integrated quantity stepper */}
        <footer className="cg-dish-sheet-footer">
          <div className="cg-dish-sheet-cta-bar">
            <button
              type="button"
              className="cg-dish-sheet-add-trigger"
              disabled={!item.available}
              onClick={() => {
                const options = [pepper, extraProtein].filter(Boolean);
                onAddToBasket({
                  item,
                  quantity,
                  options,
                  itemNotes: itemNotes.trim(),
                });
                onClose();
              }}
            >
              <span>{item.available ? "Add to basket" : "Sold out"}</span>
              <strong className="tabular-nums">{money(totalPesewas)}</strong>
            </button>

            <div className="cg-dish-sheet-qty-box" aria-label="Pack quantity">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                <Minus size={14} />
              </button>
              <span className="tabular-nums">{quantity}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
