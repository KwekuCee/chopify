import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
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
  Building2,
  MailCheck,
  Navigation,
  Camera,
  Headphones,
  MessageCircle,
  Trash2,
  AlertTriangle,
  Heart,
  Gift,
  Package,
} from "lucide-react";
import { BRAND_NAME, pageHead, PILOT_SITE } from "@/lib/catalog";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { useChopGate } from "@/components/chopgate/provider";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { DashboardHero } from "@/components/chopgate/dashboard";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { BlueGateBookingSection } from "@/components/chopgate/blue-gate-booking";
import {
  ReferralsSection,
  SavedOfficesSection,
} from "@/components/chopgate/saved-offices-and-referrals";
import { CustomerFavouritesPanel } from "@/components/chopgate/customer-modern-widgets";
import { resendWelcomeEmailFn, saveAccountOnboardingFn } from "@/lib/auth.functions";
import type { WelcomeEmailResult } from "@/lib/auth-types";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import {
  getMyAccountDeletionRequestFn,
  getMyConnectedOrdersFn,
  getPublicOpsConfigFn,
  requestAccountDeletionFn,
  uploadCustomerProfilePhotoFn,
} from "@/lib/ops.functions";
import { supabase } from "@/lib/supabase-client";
import { toast } from "sonner";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/account")({
  head: () =>
    pageHead(
      "My account",
      `Manage your ${BRAND_NAME} account, saved handover point, and office delivery preferences.`,
      undefined,
      "/account",
      { noindex: true },
    ),
  component: Account,
});

function Account() {
  const [accountSection, setAccountSection] = useState<
    "setup" | "reorder" | "checkout" | "pickup" | "referrals"
  >("setup");
  const {
    user,
    account,
    ready,
    activeRole,
    openAuthForRole,
    openSupportModal,
    updateAccountProfile,
    signOutSession,
  } = useChopGate();

  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
  });

  const canRequestDeletion = Boolean(account && activeRole !== "admin");
  const { data: deletionRequest, refetch: refetchDeletion } = useQuery({
    queryKey: ["my-account-deletion-request", account?.id],
    queryFn: () => getMyAccountDeletionRequestFn(),
    enabled: canRequestDeletion,
    staleTime: 10_000,
  });

  const handoverPoints = publicOps?.handoverPoints ?? [];
  const [defaultDeliveryType, setDefaultDeliveryType] = useState<"handover_point" | "office">(
    account?.customerPreferences?.defaultDeliveryType ?? "handover_point",
  );
  const [defaultHandoverId, setDefaultHandoverId] = useState(
    account?.customerPreferences?.defaultHandoverPointId ?? handoverPoints[0]?.id ?? "hp-main-gate",
  );
  const [savedOfficeAddress, setSavedOfficeAddress] = useState(
    account?.customerPreferences?.savedOfficeAddress ?? "",
  );
  const [consent, setConsent] = useState(false);

  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [email, setEmail] = useState(account?.email ?? user?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(
    account?.customerPreferences?.profilePhotoUrl ?? "",
  );
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [welcomeNotice, setWelcomeNotice] = useState<WelcomeEmailResult | null>(null);
  const [deletionReason, setDeletionReason] = useState("");
  const [deletionConfirmChecked, setDeletionConfirmChecked] = useState(false);
  const [submittingDeletion, setSubmittingDeletion] = useState(false);

  useEffect(() => {
    if (account) {
      setFullName(account.fullName);
      setPhone(account.phone);
      setEmail(account.email);
      setProfilePhotoUrl(account.customerPreferences?.profilePhotoUrl ?? "");
      if (account.customerPreferences?.defaultDeliveryType) {
        setDefaultDeliveryType(account.customerPreferences.defaultDeliveryType);
      }
      if (account.customerPreferences?.defaultHandoverPointId) {
        setDefaultHandoverId(account.customerPreferences.defaultHandoverPointId);
      }
      if (account.customerPreferences?.savedOfficeAddress) {
        setSavedOfficeAddress(account.customerPreferences.savedOfficeAddress);
      }
    } else if (user?.email) {
      setEmail(user.email);
    }
  }, [account, user]);

  const isCustomerAccount = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");
  const isSignedIn = isCustomerAccount;
  const isTemporary = account ? account.onboardingStatus === "temporary" : false;

  const selectedHandoverName =
    handoverPoints.find((h) => h.id === defaultHandoverId)?.name ??
    account?.customerPreferences?.defaultDropPoint ??
    PILOT_SITE;

  const handleSaveProfile = async () => {
    if (!account) {
      toast.info("Register or sign in first to save your account credentials.");
      return;
    }
    if (!email.trim()) {
      toast.error(
        "Enter your email address to activate permanent access and receive your welcome email.",
      );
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
          email: email.trim(),
          newPassword: password || undefined,
          customerPreferences: {
            defaultDeliveryType,
            defaultHandoverPointId: defaultHandoverId,
            defaultDropPoint: selectedHandoverName,
            savedOfficeAddress: savedOfficeAddress.trim(),
            ...(profilePhotoUrl ? { profilePhotoUrl } : {}),
          },
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      if (res.welcomeEmail) {
        setWelcomeNotice(res.welcomeEmail);
      }
      setPassword("");
      setConfirmPassword("");
      if (res.welcomeEmail?.sent) {
        toast.success(`Permanent access active! Welcome email sent to ${res.welcomeEmail.to}.`);
      } else if (res.welcomeEmail?.attempted && !res.welcomeEmail.sent) {
        toast.warning(res.welcomeEmail.message);
      } else if (res.welcomeEmail?.channel === "preview") {
        toast.success(
          "Account saved! Add RESEND_API_KEY on the server to send live welcome emails.",
        );
      } else {
        toast.success("Account details, delivery preference, and password saved.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleResendWelcomeEmail = async () => {
    setResendingEmail(true);
    try {
      const res = await resendWelcomeEmailFn();
      updateAccountProfile(res.account);
      setWelcomeNotice(res.welcomeEmail);
      if (res.welcomeEmail.sent) {
        toast.success(`Chopify welcome email sent to ${res.welcomeEmail.to}.`);
      } else {
        toast.warning(res.welcomeEmail.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send welcome email.");
    } finally {
      setResendingEmail(false);
    }
  };

  const handleUploadProfilePhoto = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Profile photo must be under 10 MB.");
      return;
    }
    setUploadingPhoto(true);
    try {
      const prepared = await prepareLowDataWebpUpload(file, { maxDimension: 480, quality: 0.78 });
      const res = await uploadCustomerProfilePhotoFn({
        data: {
          fileName: prepared.fileName,
          contentType: prepared.contentType,
          base64Data: prepared.base64Data,
        },
      });
      setProfilePhotoUrl(res.photoUrl);
      if (res.account) {
        updateAccountProfile(res.account);
      }
      toast.success("Profile photo updated!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not upload profile photo.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  return (
    <div className="simple-page dashboard-page dashboard-account">
      <DashboardHero
        tone="account"
        icon={UserRound}
        eyebrow="MY CHOPIFY · LUNCH, YOUR WAY"
        title={account?.fullName ? `Hello, ${account.fullName.split(" ")[0]}` : "My account"}
        description="Your delivery preferences, order history and account details, all in one calm little corner."
      >
        <div className="dashboard-hero-actions">
          <span className="status-pill">
            <Clock3 size={14} />
            12:30 PM handover
          </span>
          <button
            type="button"
            className="outline-button"
            onClick={() => openSupportModal("customer")}
          >
            <Headphones size={15} />
            Contact Support
          </button>
          <Link to="/orders" className="outline-button">
            My orders <ArrowRight size={15} />
          </Link>
        </div>
      </DashboardHero>

      <div className="account-card account-profile-card">
        <span className="account-icon overflow-hidden">
          {profilePhotoUrl ? (
            <img
              src={profilePhotoUrl}
              alt={account?.fullName || "Profile photo"}
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <UserRound size={32} />
          )}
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
          {isWrongRole && account
            ? `You are currently signed in as a ${account.role}. This page is for Customer accounts.`
            : isSignedIn
              ? `Your customer account is connected (${activeRole} mode${account?.phone ? ` · ${account.phone}` : ""}).`
              : "Sign in or register as a customer using your Ghana phone number, email, or Google."}
        </p>
        {!ready && !isSignedIn && !isWrongRole ? (
          <p className="small muted">Restoring your account…</p>
        ) : isWrongRole && account ? (
          <div className="ops-actions mt-0 flex-wrap">
            <Link
              to={account.role === "vendor" ? "/vendor" : "/courier"}
              className="primary-button"
            >
              {account.role === "vendor" ? <Store size={17} /> : <Bike size={17} />}
              Go to {account.role === "vendor" ? "Vendor" : "Courier"} portal
            </Link>
            <button
              type="button"
              className="outline-button"
              onClick={async () => {
                await signOutSession();
                openAuthForRole("customer", "signin");
              }}
            >
              Switch to Customer account
            </button>
          </div>
        ) : !isSignedIn ? (
          <div className="ops-actions mt-0 flex-wrap">
            <button
              type="button"
              className="primary-button"
              onClick={() => openAuthForRole("customer", "signin")}
            >
              Sign in
              <ArrowRight size={18} />
            </button>
            <button
              type="button"
              className="outline-button"
              onClick={() => openAuthForRole("customer", "register")}
            >
              Register new account
            </button>
          </div>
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

      {isSignedIn && account && (
        <nav
          aria-label="Account sections"
          className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center rounded-2xl border border-border bg-card p-2"
        >
          {(
            [
              { key: "setup", label: "Account & Delivery", icon: UserRound },
              { key: "reorder", label: "1-Tap Reorder", icon: Heart },
              { key: "checkout", label: "Faster Checkout", icon: Building2 },
              { key: "pickup", label: "Outside Pickup", icon: Package },
              { key: "referrals", label: "Referrals", icon: Gift },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = accountSection === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setAccountSection(item.key)}
                className={`inline-flex min-h-[42px] items-center justify-center sm:justify-start gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {account && account.role === "customer" && accountSection === "setup" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>Account setup, password &amp; delivery preferences</h2>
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
          {account && (
            <div className="mb-5 flex flex-wrap items-center gap-4 rounded-xl border border-border bg-muted/35 p-4">
              <div className="h-14 w-14 overflow-hidden rounded-full border-2 border-primary/30 bg-secondary flex items-center justify-center shrink-0">
                {profilePhotoUrl ? (
                  <img
                    src={profilePhotoUrl}
                    alt={account.fullName || "Customer avatar"}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <UserRound size={24} className="text-primary" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <strong className="block text-sm font-semibold">Profile photo</strong>
                <p className="small muted m-0">Shown in your top bar alongside your short name.</p>
              </div>
              <label className="outline-button cursor-pointer shrink-0">
                <Camera size={15} />
                {uploadingPhoto
                  ? "Uploading..."
                  : profilePhotoUrl
                    ? "Change photo"
                    : "Upload photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="sr-only"
                  disabled={uploadingPhoto}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadProfilePhoto(file);
                    e.target.value = "";
                  }}
                />
              </label>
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

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div>
              <label className="auth-phone-label" htmlFor="acct-delivery-mode">
                Preferred checkout delivery method
              </label>
              <select
                id="acct-delivery-mode"
                value={defaultDeliveryType}
                onChange={(e) =>
                  setDefaultDeliveryType(e.target.value === "office" ? "office" : "handover_point")
                }
              >
                <option value="handover_point">Handover Point (Gate / Hub)</option>
                <option value="office">Direct Office / Floor Delivery</option>
              </select>
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="acct-handover">
                Default handover point
              </label>
              <select
                id="acct-handover"
                value={defaultHandoverId}
                onChange={(e) => setDefaultHandoverId(e.target.value)}
              >
                {handoverPoints.length ? (
                  handoverPoints.map((hp) => (
                    <option key={hp.id} value={hp.id}>
                      {hp.name}
                    </option>
                  ))
                ) : (
                  <option value="hp-main-gate">{PILOT_SITE}</option>
                )}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="auth-phone-label" htmlFor="acct-office">
                Saved office building, floor &amp; room (optional)
              </label>
              <input
                id="acct-office"
                className="auth-text-input mt-1.5"
                placeholder="e.g. Job 600, 4th Floor, Room 412"
                value={savedOfficeAddress}
                onChange={(e) => setSavedOfficeAddress(e.target.value)}
              />
            </div>
          </div>

          <div className="ops-actions flex-wrap mt-4">
            <button
              type="button"
              className="primary-button"
              disabled={saving}
              onClick={handleSaveProfile}
            >
              {saving ? "Saving..." : "Save account & delivery details"}
            </button>
            {account.profileCompleted && account.email && (
              <button
                type="button"
                className="outline-button"
                disabled={resendingEmail}
                onClick={handleResendWelcomeEmail}
              >
                <MailCheck size={16} />
                {resendingEmail ? "Sending welcome email..." : "Resend welcome email"}
              </button>
            )}
          </div>

          {(welcomeNotice || account.welcomeEmailSentAt) && (
            <div className="checkout-info mt-4 mb-0">
              <MailCheck size={18} />
              <span>
                {welcomeNotice
                  ? welcomeNotice.message
                  : `Chopify welcome email sent to ${account.email}.`}
              </span>
            </div>
          )}
        </section>
      )}

      {isSignedIn && account && accountSection === "reorder" && (
        <CustomerFavouritesPanel accountId={account.id} />
      )}

      {isSignedIn && account && accountSection === "checkout" && (
        <SavedOfficesSection accountId={account.id} />
      )}

      {isSignedIn && account && accountSection === "pickup" && (
        <BlueGateBookingSection
          accountId={account.id}
          defaultPhone={account.phone}
          defaultDestination={account.customerPreferences?.savedOfficeAddress ?? ""}
        />
      )}

      {isSignedIn && account && accountSection === "referrals" && (
        <ReferralsSection accountId={account.id} />
      )}

      {(!isSignedIn || accountSection === "setup") && (
        <>
          <div className="account-quick-grid">
            <Link
              to="/orders"
              className="account-row hover:bg-muted/40 transition-colors px-2 rounded-xl"
            >
              <Navigation />
              <div>
                <strong>Orders &amp; live delivery tracking</strong>
                <p>Follow active checkpoints, courier contact, and 4-digit handover codes.</p>
              </div>
              <ArrowRight size={17} />
            </Link>
            <div className="account-row">
              {defaultDeliveryType === "office" ? <Building2 /> : <MapPin />}
              <div>
                <strong>Your default delivery destination</strong>
                <p>
                  {defaultDeliveryType === "office" && savedOfficeAddress
                    ? `Office · ${savedOfficeAddress}`
                    : selectedHandoverName}
                </p>
              </div>
              <span className="subtle-tag">
                {defaultDeliveryType === "office" ? "OFFICE" : "HANDOVER POINT"}
              </span>
            </div>
            <div className="account-row">
              <ShieldCheck />
              <div>
                <strong>Your privacy</strong>
                <p>Your basket and orders are private to your signed-in account.</p>
              </div>
            </div>
          </div>

          {account && (
            <section className="checkout-section">
              <WebPushCard isAuthenticated roleLabel="order status alerts" compact />
            </section>
          )}

          {isSignedIn && (
            <section className="checkout-section">
              <h2>Privacy &amp; data export</h2>
              <label className="consent-line">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span>
                  I consent to the{" "}
                  <Link
                    to="/privacy"
                    className="underline underline-offset-2 text-foreground font-medium"
                  >
                    Privacy Policy
                  </Link>
                  , order processing, and the{" "}
                  <Link
                    to="/terms"
                    className="underline underline-offset-2 text-foreground font-medium"
                  >
                    Terms of Service
                  </Link>
                  .
                </span>
              </label>
              <div className="ops-actions flex-wrap">
                <button
                  type="button"
                  className="outline-button"
                  onClick={async () => {
                    const connected = await getMyConnectedOrdersFn().catch(() => []);
                    const supaRes = user
                      ? await supabase.from("preview_orders").select("*").eq("user_id", user.id)
                      : { data: [] };
                    const blob = new Blob(
                      [
                        JSON.stringify(
                          {
                            account,
                            connectedOrders: connected,
                            previewOrders: supaRes.data ?? [],
                          },
                          null,
                          2,
                        ),
                      ],
                      { type: "application/json" },
                    );
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "chopify-my-data.json";
                    link.click();
                    URL.revokeObjectURL(url);
                    toast.success("Account and order history exported.");
                  }}
                >
                  Export my data
                </button>
                <button
                  type="button"
                  className="outline-button"
                  onClick={async () => {
                    await signOutSession();
                    toast.success("Signed out and session cleared.");
                  }}
                >
                  Sign out &amp; revoke session
                </button>
              </div>
            </section>
          )}

          {canRequestDeletion && (
            <section className="checkout-section border-destructive/25">
              <div className="section-heading">
                <h2>
                  <AlertTriangle size={18} className="inline mr-2 text-destructive" />
                  Account deletion request
                </h2>
                <span className="subtle-tag">
                  {deletionRequest ? deletionRequest.status.toUpperCase() : "PERMANENT REMOVAL"}
                </span>
              </div>
              {deletionRequest && deletionRequest.status === "pending" ? (
                <div className="preview-alert my-2">
                  <strong>Deletion request pending Coordinator review</strong>
                  <p>
                    Submitted on {new Date(deletionRequest.createdAt).toLocaleString()} — Reason:{" "}
                    <em>{deletionRequest.reason}</em>. Our operations team has been alerted and will
                    complete your review shortly.
                  </p>
                </div>
              ) : (
                <>
                  {deletionRequest && deletionRequest.status === "rejected" && (
                    <div className="checkout-info my-2">
                      <span>
                        Previous request was rejected
                        {deletionRequest.adminNotes ? `: ${deletionRequest.adminNotes}` : "."} You
                        may submit a new request below or contact support.
                      </span>
                    </div>
                  )}
                  <p className="small muted mb-3">
                    Submit a formal request to permanently de-identify and delete your Chopify
                    account. Coordinator Operations receives an immediate alert and clears your
                    personal credentials upon approval.
                  </p>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                    placeholder="Tell us why you would like your account deleted..."
                    value={deletionReason}
                    onChange={(e) => setDeletionReason(e.target.value)}
                  />
                  <label className="consent-line mt-3">
                    <input
                      type="checkbox"
                      checked={deletionConfirmChecked}
                      onChange={(e) => setDeletionConfirmChecked(e.target.checked)}
                    />
                    <span>
                      I understand this permanently removes my sign-in access once approved by
                      Admin.
                    </span>
                  </label>
                  <div className="ops-actions mt-3 flex-wrap">
                    <button
                      type="button"
                      className="danger-button"
                      disabled={
                        submittingDeletion ||
                        !deletionConfirmChecked ||
                        deletionReason.trim().length < 5
                      }
                      onClick={async () => {
                        setSubmittingDeletion(true);
                        try {
                          await requestAccountDeletionFn({
                            data: { reason: deletionReason.trim() },
                          });
                          setDeletionReason("");
                          setDeletionConfirmChecked(false);
                          await refetchDeletion();
                          toast.success(
                            "Account deletion request submitted. Operations has been notified.",
                          );
                        } catch (err) {
                          toast.error(
                            err instanceof Error
                              ? err.message
                              : "Could not submit deletion request.",
                          );
                        } finally {
                          setSubmittingDeletion(false);
                        }
                      }}
                    >
                      <Trash2 size={15} />
                      {submittingDeletion ? "Submitting request..." : "Request Account Deletion"}
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}

      <div className="ops-actions flex-wrap">
        <button
          type="button"
          className="outline-button"
          onClick={() => openSupportModal("customer")}
        >
          <Headphones size={16} />
          Contact Support Desk
        </button>
        <a
          href={buildSupportWhatsappUrl("Hi Chopify Support, I need help with my account.")}
          target="_blank"
          rel="noreferrer"
          className="outline-button"
        >
          <MessageCircle size={16} />
          WhatsApp Support
        </a>
        <Link to="/help" className="back-link">
          Have a question? Get help
          <ArrowRight size={17} />
        </Link>
      </div>
    </div>
  );
}
