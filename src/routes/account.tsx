import { createFileRoute, Link } from "@tanstack/react-router";
import { MapPin, UserRound, LogOut, ArrowRight, ShieldCheck } from "lucide-react";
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
  const { user, setAuthOpen, clear } = useChopGate();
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
            ? "Your account is connected."
            : "Sign in to keep your basket and preview orders together."}
        </p>
        {!user ? (
          <button className="primary-button" onClick={() => setAuthOpen(true)}>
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
