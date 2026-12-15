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
  Bike,
  Store,
  LayoutDashboard,
  KeyRound,
} from "lucide-react";
import { useState } from "react";
import { useChopGate, type PortalRole } from "./provider";
import { AuthDialog } from "./auth-dialog";
import { BRAND_NAME, PILOT_SITE, splitBrandParts } from "@/lib/catalog";

export function Shell({ children }: { children: React.ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user, cart, openAuthForRole } = useChopGate();
  const [portalsOpen, setPortalsOpen] = useState(false);
  const [location, setLocation] = useState(false);
  const brand = splitBrandParts(BRAND_NAME);
  const basketCount = cart.reduce((a, b) => a + b.quantity, 0);

  const currentPageRole: PortalRole = path.startsWith("/vendor")
    ? "vendor"
    : path.startsWith("/rider")
      ? "rider"
      : path.startsWith("/admin")
        ? "admin"
        : "customer";

  const handlePortalAuth = (role: PortalRole) => {
    setPortalsOpen(false);
    openAuthForRole(role);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-icon">
            <Utensils size={22} />
          </span>
          {brand.primary}
          {brand.accent && <span>{brand.accent}</span>}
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

        <div className="portal-nav">
          <div className="portal-nav-label">PARTNER &amp; OPS PORTALS</div>
          <Link to="/vendor" className={path === "/vendor" ? "active" : ""}>
            <Store size={17} />
            Vendor portal
          </Link>
          <Link to="/rider" className={path === "/rider" ? "active" : ""}>
            <Bike size={17} />
            Rider portal
          </Link>
          <Link to="/admin" className={path === "/admin" ? "active" : ""}>
            <LayoutDashboard size={17} />
            Admin / Ops
          </Link>
        </div>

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
              How {BRAND_NAME} works <ArrowUpRight size={15} />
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
                <strong>{PILOT_SITE}</strong>
                <p>Our pilot has one handover point. Meet your rider here at 12:30 PM.</p>
              </div>
            )}
          </div>
          <div className="topbar-actions">
            <span className="pilot-tag">
              <span />
              PILOT PREVIEW
            </span>
            <div className="portal-login-wrap">
              <button
                type="button"
                className="portal-login-btn"
                aria-expanded={portalsOpen}
                onClick={() => setPortalsOpen(!portalsOpen)}
              >
                <KeyRound size={15} />
                <span>Staff &amp; Partner login</span>
                <ChevronDown size={14} />
              </button>
              {portalsOpen && (
                <div className="portal-login-menu">
                  <div className="portal-menu-heading">Sign in or open portal</div>
                  <Link
                    to="/vendor"
                    className="portal-menu-item"
                    onClick={() => setPortalsOpen(false)}
                  >
                    <Store size={15} />
                    <span>Vendor portal</span>
                  </Link>
                  <Link
                    to="/rider"
                    className="portal-menu-item"
                    onClick={() => setPortalsOpen(false)}
                  >
                    <Bike size={15} />
                    <span>Rider portal</span>
                  </Link>
                  <Link
                    to="/admin"
                    className="portal-menu-item"
                    onClick={() => setPortalsOpen(false)}
                  >
                    <LayoutDashboard size={15} />
                    <span>Admin / Coordinator</span>
                  </Link>
                  {!user && (
                    <div className="portal-menu-divider">
                      <button
                        type="button"
                        className="portal-menu-action"
                        onClick={() => handlePortalAuth("vendor")}
                      >
                        Sign in as Vendor
                      </button>
                      <button
                        type="button"
                        className="portal-menu-action"
                        onClick={() => handlePortalAuth("rider")}
                      >
                        Sign in as Rider
                      </button>
                      <button
                        type="button"
                        className="portal-menu-action"
                        onClick={() => handlePortalAuth("admin")}
                      >
                        Sign in as Admin
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            <Link to="/checkout" className="top-basket" aria-label={`Basket, ${basketCount} items`}>
              <ShoppingBag size={20} />
              {cart.length > 0 && <span>{basketCount}</span>}
            </Link>
            {user ? (
              <Link to="/account" className="avatar" aria-label="Your account">
                {(user.email ?? "You").slice(0, 1).toUpperCase()}
              </Link>
            ) : (
              <button className="sign-in-button" onClick={() => openAuthForRole(currentPageRole)}>
                Sign in
                <ArrowUpRight size={16} />
              </button>
            )}
          </div>
        </header>
        <main>{children}</main>
        <footer className="page-footer">
          <span>Good food. Fair prices. A better lunch break.</span>
          <span>{BRAND_NAME} · Parliament House pilot</span>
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
