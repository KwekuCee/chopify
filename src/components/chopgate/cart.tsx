import {
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  Clock3,
  MapPin,
  ShieldCheck,
  ArrowRight,
  Leaf,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useChopGate } from "./provider";
import { DELIVERY_FEE_PESEWAS, money, foodSubtotal } from "@/lib/money";
import { resolveDishImage } from "@/lib/catalog";
import { getCartLineKey } from "@/lib/cart-utils";
import { getPublicOpsConfigFn } from "@/lib/ops.functions";

export function Basket({
  checkout = false,
  deliveryFeePesewas,
  handoverLabel,
  destinationLabel,
  deliveryFeePaymentLabel,
  isOutsideBreak = false,
}: {
  checkout?: boolean;
  deliveryFeePesewas?: number;
  handoverLabel?: string;
  destinationLabel?: string;
  deliveryFeePaymentLabel?: string;
  isOutsideBreak?: boolean;
}) {
  const { cart, change, remove, clear } = useChopGate();
  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
  });
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = foodSubtotal(cart);
  const standardFee = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const activeDeliveryFee = deliveryFeePesewas ?? standardFee;
  const slotTimeLabel = handoverLabel || publicOps?.settings.handoverLabel || "12:30 PM";

  return (
    <aside className="basket-column">
      <div className="basket-card cg-app-basket-card">
        <div className="basket-title">
          <div className="flex items-center gap-2">
            <span className="cg-basket-head-icon" aria-hidden="true">
              <ShoppingBag size={16} />
            </span>
            <h2>Your lunch basket</h2>
          </div>
          <span className="count-badge tabular-nums">{count}</span>
        </div>

        {cart.length === 0 ? (
          <div className="empty-basket">
            <div className="basket-illustration">
              <ShoppingBag size={36} strokeWidth={1.4} />
              <Leaf size={16} className="basket-leaf" />
            </div>
            <h3>Something good is missing.</h3>
            <p>
              Tap any dish to customize pepper,
              <br />
              add-ons, and pack quantity.
            </p>
          </div>
        ) : (
          <div className="cart-lines">
            {cart.map((line) => {
              const lineKey = getCartLineKey(line);
              const optionsSummary = (line.options ?? []).filter(Boolean).join(" · ");
              return (
                <div className="cart-line cg-app-cart-line" key={lineKey}>
                  <img
                    src={resolveDishImage(line.image_key)}
                    alt={line.name}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="min-w-0">
                    <strong className="truncate block">{line.name}</strong>
                    <small className="tabular-nums">{money(line.price_pesewas)} each</small>
                    {(optionsSummary || line.itemNotes) && (
                      <small className="mt-0.5 block text-[11px] text-muted-foreground">
                        {[optionsSummary, line.itemNotes].filter(Boolean).join(" — ")}
                      </small>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <div className="cg-tactile-stepper">
                        <button
                          type="button"
                          aria-label={
                            line.quantity === 1
                              ? `Remove ${line.name}`
                              : `Decrease ${line.name} quantity`
                          }
                          onClick={() => change(lineKey, -1)}
                        >
                          {line.quantity === 1 ? <Trash2 size={12} /> : <Minus size={12} />}
                        </button>
                        <span className="tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          className="is-plus"
                          aria-label={`Add one ${line.name}`}
                          onClick={() => change(lineKey, 1)}
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                      {line.quantity > 1 && (
                        <button
                          type="button"
                          className="cart-remove-btn"
                          aria-label={`Remove ${line.name} from basket`}
                          onClick={() => remove(lineKey)}
                        >
                          <Trash2 size={12} />
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <b className="tabular-nums">{money(line.price_pesewas * line.quantity)}</b>
                </div>
              );
            })}
            <button
              type="button"
              className="text-button inline-flex items-center gap-1.5 self-start text-xs"
              onClick={clear}
            >
              <Trash2 size={12} />
              Clear basket
            </button>
          </div>
        )}

        <div className="cg-basket-meta-box">
          <div className="flex items-center gap-2.5">
            <span className="cg-basket-meta-icon" aria-hidden="true">
              <Clock3 size={15} />
            </span>
            <div className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                {isOutsideBreak ? "Outside break delivery" : "Lunch handover"}
              </span>
              <strong className="block text-xs font-extrabold text-foreground truncate">
                {slotTimeLabel} · {isOutsideBreak ? "Outside 12–1 PM" : "Next open slot"}
              </strong>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground pt-2 border-t border-border/70">
            <MapPin size={14} className="text-primary shrink-0" />
            <span className="truncate">{destinationLabel || "Parliament House · Blue Gate"}</span>
          </div>
        </div>

        <div className="basket-totals">
          <div>
            <span>Food subtotal</span>
            <strong className="tabular-nums">{money(subtotal)}</strong>
          </div>
          <div>
            <span>
              Delivery fee{" "}
              <span className="cash-label">
                {deliveryFeePaymentLabel ||
                  (isOutsideBreak ? "Outside break · Prepaid" : "Prepaid online")}
              </span>
            </span>
            <strong className="tabular-nums">{money(activeDeliveryFee)}</strong>
          </div>
          {count > 0 && (
            <div className="grand-total">
              <strong>Total to pay</strong>
              <strong className="tabular-nums text-primary">
                {money(subtotal + activeDeliveryFee)}
              </strong>
            </div>
          )}
        </div>

        {checkout ? null : count > 0 ? (
          <Link className="primary-button basket-checkout rounded-2xl min-h-[48px]" to="/checkout">
            Continue to checkout
            <ArrowRight size={18} />
          </Link>
        ) : (
          <button className="primary-button basket-checkout rounded-2xl min-h-[48px]" disabled>
            Add something delicious
            <ArrowRight size={18} />
          </button>
        )}
        <div className="basket-footnote">
          <ShieldCheck size={14} className="text-primary" />
          <span>Shop prices. No platform fees.</span>
        </div>
      </div>
    </aside>
  );
}
