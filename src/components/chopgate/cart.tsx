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
  isOutsideBreak = false,
}: {
  checkout?: boolean;
  deliveryFeePesewas?: number;
  handoverLabel?: string;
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
      <div className="basket-card">
        <div className="basket-title">
          <h2>Your lunch basket</h2>
          <span className="count-badge">{count}</span>
        </div>
        {cart.length === 0 ? (
          <div className="empty-basket">
            <div className="basket-illustration">
              <ShoppingBag size={40} strokeWidth={1.3} />
              <Leaf size={18} className="basket-leaf" />
            </div>
            <h3>Something good is missing.</h3>
            <p>
              Your next favourite lunch is just
              <br />a few taps away.
            </p>
            <span>Pick a kitchen to get started</span>
          </div>
        ) : (
          <div className="cart-lines">
            {cart.map((line) => {
              const lineKey = getCartLineKey(line);
              const optionsSummary = (line.options ?? []).filter(Boolean).join(" · ");
              return (
                <div className="cart-line" key={lineKey}>
                  <img
                    src={resolveDishImage(line.image_key)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <div>
                    <strong>{line.name}</strong>
                    <small>{money(line.price_pesewas)}</small>
                    {(optionsSummary || line.itemNotes) && (
                      <small className="mt-0.5 block text-[11px] text-muted-foreground">
                        {[optionsSummary, line.itemNotes].filter(Boolean).join(" — ")}
                      </small>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <div className="stepper mt-0">
                        <button
                          type="button"
                          aria-label={
                            line.quantity === 1
                              ? `Remove ${line.name}`
                              : `Decrease ${line.name} quantity`
                          }
                          onClick={() => change(lineKey, -1)}
                        >
                          {line.quantity === 1 ? <Trash2 size={13} /> : <Minus size={13} />}
                        </button>
                        <span className="tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Add one ${line.name}`}
                          onClick={() => change(lineKey, 1)}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="cart-remove-btn"
                        aria-label={`Remove ${line.name} from basket`}
                        onClick={() => remove(lineKey)}
                      >
                        <Trash2 size={12} />
                        Remove
                      </button>
                    </div>
                  </div>
                  <b className="tabular-nums">{money(line.price_pesewas * line.quantity)}</b>
                </div>
              );
            })}
            <button
              type="button"
              className="text-button inline-flex items-center gap-1.5"
              onClick={clear}
            >
              <Trash2 size={13} />
              Clear basket
            </button>
          </div>
        )}
        <div className="basket-slot">
          <span className="soft-icon">
            <Clock3 size={19} />
          </span>
          <div>
            <small>{isOutsideBreak ? "OUTSIDE BREAK DELIVERY" : "LUNCH HANDOVER"}</small>
            <strong>
              {slotTimeLabel}{" "}
              <span>· {isOutsideBreak ? "Outside 12–1 PM break" : "Next open slot"}</span>
            </strong>
          </div>
        </div>
        <div className="basket-point">
          <MapPin size={16} />
          <span>Parliament House · Main gate</span>
        </div>
        <div className="basket-totals">
          <div>
            <span>Food subtotal</span>
            <strong>{money(subtotal)}</strong>
          </div>
          <div>
            <span>
              Delivery fee{" "}
              <span className="cash-label">
                {isOutsideBreak ? "Outside break · Cash" : "Cash to courier"}
              </span>
            </span>
            <strong>{money(activeDeliveryFee)}</strong>
          </div>
          {count > 0 && (
            <div className="grand-total">
              <strong>Total to pay</strong>
              <strong>{money(subtotal + activeDeliveryFee)}</strong>
            </div>
          )}
        </div>
        {checkout ? null : count > 0 ? (
          <Link className="primary-button basket-checkout" to="/checkout">
            Continue to checkout
            <ArrowRight size={18} />
          </Link>
        ) : (
          <button className="primary-button basket-checkout" disabled>
            Add something delicious
            <ArrowRight size={18} />
          </button>
        )}
        <div className="basket-footnote">
          <ShieldCheck size={15} />
          <span>Shop prices. No platform fees.</span>
        </div>
      </div>
    </aside>
  );
}
