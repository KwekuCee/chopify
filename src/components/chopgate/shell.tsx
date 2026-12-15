import { Link, useRouterState } from "@tanstack/react-router";
import {
  Home,
  ReceiptText,
  UserRound,
  Utensils,
  MapPin,
  ChevronDown,
  ArrowUpRight,
  Headphones,
  ShoppingBag,
} from "lucide-react";
import { useState } from "react";
import { useChopGate } from "./provider";
import { AuthDialog } from "./auth-dialog";
export function Shell({ children }: { children: React.ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user, setAuthOpen, cart } = useChopGate();
  const [location, setLocation] = useState(false);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-icon">
            <Utensils size={22} />
          </span>
          Chop<span>Gate</span>
          <span className="brand-dot">.</span>
        </Link>
        <div className="sidebar-label">YOUR LUNCH, SORTED.</div>
        <nav className="main-nav">
          <Link to="/" className={path === "/" || path.startsWith("/vendors") ? "active" : ""}>
            <Home size={20} />
            Home
          </Link>
          <Link to="/orders" className={path === "/orders" ? "active" : ""}>
            <ReceiptText size={20} />
            My orders
          </Link>
          <Link to="/account" className={path === "/account" ? "active" : ""}>
            <UserRound size={20} />
            My account
          </Link>
        </nav>
        <div className="sidebar-bottom">
          <div className="lunch-note">
            <span className="note-icon">
              <Utensils size={23} />
            </span>
            <h3>
              A little less walking.
              <br />A lot more lunch.
            </h3>
            <p>
              Local favourites.
              <br />
              Right at your gate.
            </p>
            <Link to="/how-it-works">
              How ChopGate works <ArrowUpRight size={15} />
            </Link>
          </div>
          <Link className="support-link" to="/help">
            <Headphones size={19} />
            Need a hand?
            <ArrowUpRight size={15} />
          </Link>
          <span className="sidebar-copy">Made for your lunch break.</span>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="location-wrap">
            <button className="location-button" onClick={() => setLocation(!location)}>
              <span className="location-icon">
                <MapPin size={20} />
              </span>
              <span>
                <small>YOUR HANDOVER POINT</small>
                <strong>
                  Parliament House <span>· Main gate</span>
                </strong>
              </span>
              <ChevronDown size={16} />
            </button>
            {location && (
              <div className="location-popover">
                <strong>Parliament House · Main gate</strong>
                <p>Our pilot has one handover point. Meet your rider here at 12:30 PM.</p>
              </div>
            )}
          </div>
          <div className="topbar-actions">
            <span className="pilot-tag">
              <span />
              PILOT PREVIEW
            </span>
            <Link
              to="/checkout"
              className="top-basket"
              aria-label={`Basket, ${cart.reduce((a, b) => a + b.quantity, 0)} items`}
            >
              <ShoppingBag size={20} />
              {cart.length > 0 && <span>{cart.reduce((a, b) => a + b.quantity, 0)}</span>}
            </Link>
            {user ? (
              <Link to="/account" className="avatar" aria-label="Your account">
                {(user.email ?? "You").slice(0, 1).toUpperCase()}
              </Link>
            ) : (
              <button className="sign-in-button" onClick={() => setAuthOpen(true)}>
                Sign in
                <ArrowUpRight size={16} />
              </button>
            )}
          </div>
        </header>
        <main>{children}</main>
        <footer className="page-footer">
          <span>Good food. Fair prices. A better lunch break.</span>
          <span>ChopGate · Parliament House pilot</span>
        </footer>
      </div>
      <nav className="mobile-nav">
        <Link to="/">
          <Home size={20} />
          Home
        </Link>
        <Link to="/orders">
          <ReceiptText size={20} />
          Orders
        </Link>
        <Link to="/checkout">
          <ShoppingBag size={20} />
          Basket
        </Link>
        <Link to="/account">
          <UserRound size={20} />
          Account
        </Link>
      </nav>
      <AuthDialog />
    </div>
  );
}
