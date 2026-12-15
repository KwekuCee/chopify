import { createFileRoute, Link } from "@tanstack/react-router";
import {
  MapPin,
  UserRound,
  LogOut,
  ArrowRight,
  ShieldCheck,
  Store,
  Bike,
  LayoutDashboard,
} from "lucide-react";
import { BRAND_NAME, pageHead, PILOT_SITE } from "@/lib/catalog";
import { useChopGate } from "@/components/chopgate/provider";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
export const Route = createFileRoute("/account")({
  head: () =>
    pageHead(
      "My account",
      `Manage your ${BRAND_NAME} account and Parliament House handover point.`,
    ),
  component: Account,
});
function Account() {
  const { user, activeRole, openAuthForRole, clear, setActiveRole } = useChopGate();
  return (
    <div className="simple-page">
      <span className="eyebrow">A LITTLE ABOUT YOU</span>
      <h1>My account.</h1>
      <p className="page-intro">Your own little corner of {BRAND_NAME}.</p>
      <div className="account-card">
        <span className="account-icon">
          <UserRound size={32} />
        </span>
        <h2>{user?.email ?? "Welcome, lunch lover."}</h2>
        <p>
          {user
            ? `Your account is connected (${activeRole} mode).`
            : "Sign in as a customer, vendor, rider, or coordinator."}
        </p>
        {!user ? (
          <button className="primary-button" onClick={() => openAuthForRole("customer")}>
            Sign in
            <ArrowRight size={18} />
          </button>
        ) : (
          <button
            className="outline-button"
            onClick={async () => {
              const { error } = await supabase.auth.signOut();
              if (error) toast.error("Sign-out failed. Please retry.");
              else {
                setActiveRole("customer");
                clear();
                toast.success("You’re signed out.");
              }
            }}
          >
            <LogOut size={17} />
            Sign out
          </button>
        )}
      </div>

      <section className="checkout-section">
        <div className="section-heading">
          <h2>Partner &amp; operations login</h2>
          <span className="subtle-tag">VENDOR · RIDER · ADMIN</span>
        </div>
        <p className="small muted">
          Are you a kitchen partner, dispatch rider, or operations coordinator? Open your portal or
          sign in with your role below.
        </p>
        <div className="ops-actions flex-wrap">
          {user ? (
            <>
              <Link to="/vendor" className="outline-button">
                <Store size={16} />
                Open Vendor portal
              </Link>
              <Link to="/rider" className="outline-button">
                <Bike size={16} />
                Open Rider portal
              </Link>
              <Link to="/admin" className="outline-button">
                <LayoutDashboard size={16} />
                Open Admin dashboard
              </Link>
            </>
          ) : (
            <>
              <button
                type="button"
                className="outline-button"
                onClick={() => openAuthForRole("vendor")}
              >
                <Store size={16} />
                Vendor login
              </button>
              <button
                type="button"
                className="outline-button"
                onClick={() => openAuthForRole("rider")}
              >
                <Bike size={16} />
                Rider login
              </button>
              <button
                type="button"
                className="outline-button"
                onClick={() => openAuthForRole("admin")}
              >
                <LayoutDashboard size={16} />
                Admin login
              </button>
            </>
          )}
        </div>
      </section>

      <div className="account-row">
        <MapPin />
        <div>
          <strong>Your handover point</strong>
          <p>{PILOT_SITE}</p>
        </div>
        <span className="subtle-tag">PILOT SITE</span>
      </div>
      <div className="account-row">
        <ShieldCheck />
        <div>
          <strong>Your privacy</strong>
          <p>Your basket and orders are private to your signed-in account.</p>
        </div>
      </div>
      <Link to="/help" className="back-link">
        Have a question? Get help
        <ArrowRight size={17} />
      </Link>
    </div>
  );
}
