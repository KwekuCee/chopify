import {
  ShoppingBag,
  Minus,
  Plus,
  Clock3,
  MapPin,
  ShieldCheck,
  ArrowRight,
  Leaf,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useChopGate } from "./provider";
import { money, foodSubtotal } from "@/lib/money";
import { resolveDishImage } from "@/lib/catalog";
export function Basket({ checkout = false }: { checkout?: boolean }) {
  const { cart, change, clear } = useChopGate();
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = foodSubtotal(cart);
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
            {cart.map((line) => (
              <div className="cart-line" key={line.id}>
                <img
                  src={resolveDishImage(line.image_key)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <div>
                  <strong>{line.name}</strong>
                  <small>{money(line.price_pesewas)}</small>
                  <div className="stepper">
                    <button
                      aria-label={`Remove one ${line.name}`}
                      onClick={() => change(line.id, -1)}
                    >
                      <Minus size={13} />
                    </button>
                    <span>{line.quantity}</span>
                    <button aria-label={`Add one ${line.name}`} onClick={() => change(line.id, 1)}>
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <b>{money(line.price_pesewas * line.quantity)}</b>
              </div>
            ))}
            <button className="text-button" onClick={clear}>
              Clear basket
            </button>
          </div>
        )}
        <div className="basket-slot">
          <span className="soft-icon">
            <Clock3 size={19} />
          </span>
          <div>
            <small>LUNCH HANDOVER</small>
            <strong>
              12:30 PM <span>· Next open slot</span>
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
              Delivery fee <span className="cash-label">Cash to courier</span>
            </span>
            <strong>{money(400)}</strong>
          </div>
          {count > 0 && (
            <div className="grand-total">
              <strong>Total to pay</strong>
              <strong>{money(subtotal + 400)}</strong>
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
      <div className="fair-note">
        <span>
          <ShieldCheck size={22} />
        </span>
        <div>
          <h3>The same price. The shorter walk.</h3>
          <p>
            You pay what you’d pay at the shop.
            <br />
            Just add GH¢4.00 cash for your courier.
          </p>
        </div>
      </div>
    </aside>
  );
}
