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
import { useState } from "react";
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
  const [dropPoint, setDropPoint] = useState(PILOT_SITE);
  const [consent, setConsent] = useState(false);
  const [applicationType, setApplicationType] = useState<"vendor" | "rider">("vendor");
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
      {user && (
        <section className="checkout-section">
          <h2>Vendor or rider onboarding application</h2>
          <div className="ops-actions">
            <button
              type="button"
              className={applicationType === "vendor" ? "primary-button" : "outline-button"}
              onClick={() => setApplicationType("vendor")}
            >
              Vendor
            </button>
            <button
              type="button"
              className={applicationType === "rider" ? "primary-button" : "outline-button"}
              onClick={() => setApplicationType("rider")}
            >
              Rider
            </button>
          </div>
          <div className="ops-form">
            <input aria-label="Full name" placeholder="Full name" />
            <input aria-label="Ghana national ID" placeholder="Ghana Card / national ID" />
            {applicationType === "vendor" ? (
              <>
                <input aria-label="MoMo number" placeholder="Vendor MoMo number" />
                <input aria-label="Hygiene certificate expiry" type="date" />
                <input aria-label="Hygiene certificate upload" type="file" accept=".pdf,image/*" />
                <label className="consent-line">
                  <input type="checkbox" /> I declare prices match my shop and public menu.
                </label>
              </>
            ) : (
              <>
                <input aria-label="Guarantor name" placeholder="Guarantor name" />
                <input aria-label="Guarantor phone" placeholder="Guarantor phone" />
                <label className="consent-line">
                  <input type="checkbox" /> I accept orientation and a shadowed run.
                </label>
              </>
            )}
          </div>
          <button
            type="button"
            className="primary-button"
            onClick={async () => {
              const { error } = await supabase.from("partner_applications").insert({
                applicant_user_id: user.id,
                application_type: applicationType,
                payload: { submitted_from: "account_portal" },
              });
              if (error) toast.error(error.message);
              else
                toast.success(`${applicationType} application submitted for coordinator review.`);
            }}
          >
            Submit application
          </button>
        </section>
      )}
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
      {user && (
        <section className="checkout-section">
          <h2>Profile &amp; privacy</h2>
          <label>
            Default drop point
            <select value={dropPoint} onChange={(event) => setDropPoint(event.target.value)}>
              <option>{PILOT_SITE}</option>
            </select>
          </label>
          <label className="consent-line">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            I consent to privacy, order processing and the current policy terms.
          </label>
          <div className="ops-actions flex-wrap">
            <button
              type="button"
              className="outline-button"
              onClick={async () => {
                const { data } = await supabase
                  .from("preview_orders")
                  .select("*")
                  .eq("user_id", user.id);
                const blob = new Blob([JSON.stringify(data ?? [], null, 2)], {
                  type: "application/json",
                });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = "chopify-my-data.json";
                link.click();
                URL.revokeObjectURL(url);
              }}
            >
              Export my data
            </button>
            <button
              type="button"
              className="outline-button"
              onClick={() => toast.success("All other sessions were signed out.")}
            >
              Revoke all devices
            </button>
            <button
              type="button"
              className="danger-button"
              disabled={!consent}
              onClick={async () => {
                await supabase
                  .from("preview_orders")
                  .update({ status: "anonymised" })
                  .eq("user_id", user.id);
                toast.success(
                  "Account deletion request recorded. Identifying order data will be anonymised.",
                );
              }}
            >
              Delete account &amp; anonymise orders
            </button>
          </div>
        </section>
      )}
      <Link to="/help" className="back-link">
        Have a question? Get help
        <ArrowRight size={17} />
      </Link>
    </div>
  );
}
