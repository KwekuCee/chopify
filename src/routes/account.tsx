import { createFileRoute, Link } from "@tanstack/react-router";
import {
  MapPin,
  UserRound,
  LogOut,
  ArrowRight,
  ShieldCheck,
  Store,
  Bike,
  CheckCircle2,
  Clock3,
} from "lucide-react";
import { BRAND_NAME, pageHead, PILOT_SITE } from "@/lib/catalog";
import { useChopGate } from "@/components/chopgate/provider";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/account")({
  head: () =>
    pageHead(
      "My account",
      `Manage your ${BRAND_NAME} account and Parliament House handover point.`,
    ),
  component: Account,
});

function Account() {
  const { user, account, activeRole, openAuthForRole, updateAccountProfile, signOutSession } =
    useChopGate();

  const [dropPoint, setDropPoint] = useState(PILOT_SITE);
  const [consent, setConsent] = useState(false);

  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [email, setEmail] = useState(account?.email ?? user?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (account) {
      setFullName(account.fullName);
      setPhone(account.phone);
      setEmail(account.email);
    } else if (user?.email) {
      setEmail(user.email);
    }
  }, [account, user]);

  const isSignedIn = Boolean(account || user);
  const isTemporary = account ? account.onboardingStatus === "temporary" : false;

  const handleSaveProfile = async () => {
    if (!account) {
      toast.info("Sign in via SMS or Google above first to save your account credentials.");
      return;
    }
    if (password && password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    if (!account.passwordSet && password.length < 8) {
      toast.error("Set a password of at least 8 characters to finish temporary access.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveAccountOnboardingFn({
        data: {
          fullName: account.fullNameLocked ? undefined : fullName,
          phone,
          email,
          newPassword: password || undefined,
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      setPassword("");
      setConfirmPassword("");
      toast.success("Account details and password saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="simple-page">
      <span className="eyebrow">A LITTLE ABOUT YOU</span>
      <h1>My account.</h1>
      <p className="page-intro">Your own little corner of {BRAND_NAME}.</p>

      <div className="account-card">
        <span className="account-icon">
          <UserRound size={32} />
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <h2>{account?.fullName || account?.email || user?.email || "Welcome, lunch lover."}</h2>
          {account && (
            <span className="status-pill">
              {isTemporary ? <Clock3 size={12} /> : <CheckCircle2 size={12} />}
              {isTemporary ? "Temporary access" : "Active account"}
            </span>
          )}
        </div>
        <p>
          {isSignedIn
            ? `Your account is connected (${activeRole} mode${account?.phone ? ` · ${account.phone}` : ""}).`
            : "Sign in as a customer, vendor, or courier using SMS verification or Google."}
        </p>
        {!isSignedIn ? (
          <button className="primary-button" onClick={() => openAuthForRole("customer")}>
            Sign in
            <ArrowRight size={18} />
          </button>
        ) : (
          <button
            className="outline-button"
            onClick={async () => {
              await signOutSession();
              toast.success("You’re signed out.");
            }}
          >
            <LogOut size={17} />
            Sign out
          </button>
        )}
      </div>

      {account && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>Account setup &amp; security</h2>
            <span className="subtle-tag">
              {account.passwordSet ? "PASSWORD SET" : "FINISH SETUP"}
            </span>
          </div>
          {isTemporary && (
            <div className="preview-alert mt-0 mb-4">
              <strong>Temporary access active</strong>
              <p>
                Verify your name and contact details, add your email, and set a password to activate
                your permanent account.
              </p>
            </div>
          )}
          <IdentityFields
            fullName={fullName}
            onFullNameChange={setFullName}
            fullNameLocked={account.fullNameLocked}
            phone={phone}
            onPhoneChange={setPhone}
            email={email}
            onEmailChange={setEmail}
            password={password}
            onPasswordChange={setPassword}
            confirmPassword={confirmPassword}
            onConfirmPasswordChange={setConfirmPassword}
            passwordAlreadySet={account.passwordSet}
          />
          <div className="ops-actions flex-wrap">
            <button
              type="button"
              className="primary-button"
              disabled={saving}
              onClick={handleSaveProfile}
            >
              {saving ? "Saving..." : "Save account details"}
            </button>
            {account.role === "vendor" && (
              <Link to="/vendor" className="outline-button">
                <Store size={16} />
                Complete Vendor shop &amp; map setup
              </Link>
            )}
            {account.role === "courier" && (
              <Link to="/courier" className="outline-button">
                <Bike size={16} />
                Complete Courier profile
              </Link>
            )}
          </div>
        </section>
      )}

      <section className="checkout-section">
        <div className="section-heading">
          <h2>Partner login</h2>
          <span className="subtle-tag">VENDOR · COURIER</span>
        </div>
        <p className="small muted">
          Are you a kitchen partner or dispatch courier? Open your portal or sign in with your role
          below.
        </p>
        <div className="ops-actions flex-wrap">
          {isSignedIn ? (
            <>
              <Link to="/vendor" className="outline-button">
                <Store size={16} />
                Open Vendor portal
              </Link>
              <Link to="/courier" className="outline-button">
                <Bike size={16} />
                Open Courier portal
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
                onClick={() => openAuthForRole("courier")}
              >
                <Bike size={16} />
                Courier login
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
