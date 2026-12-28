import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  MapPin,
  UserRound,
  LogOut,
  ArrowRight,
  Store,
  Bike,
  BadgeCheck,
  Building2,
  Camera,
  Headphones,
  MessageCircle,
  Trash2,
  AlertTriangle,
  Heart,
  Gift,
  Package,
} from "lucide-react";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
import {
  formatSavedOfficeAddress,
  formatSavedOfficeDetails,
  getPrimarySavedDeliverySpot,
} from "@/lib/delivery-office";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { useChopGate } from "@/components/chopgate/provider";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { DashboardHero } from "@/components/chopgate/dashboard";
import { ProfilePhotoCropDialog } from "@/components/chopgate/profile-photo-crop-dialog";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { BlueGateBookingSection } from "@/components/chopgate/blue-gate-booking";
import {
  ReferralsSection,
  SavedOfficesSection,
} from "@/components/chopgate/saved-offices-and-referrals";
import { CustomerFavouritesPanel } from "@/components/chopgate/customer-modern-widgets";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import {
  getMyAccountDeletionRequestFn,
  getMyConnectedOrdersFn,
  getMySavedDeliverySpotsFn,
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
      `Manage your ${BRAND_NAME} account settings and saved delivery office.`,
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

  const isCustomerAccount = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");
  const isSignedIn = isCustomerAccount;
  const isTemporary = account ? account.onboardingStatus === "temporary" : false;

  const canRequestDeletion = Boolean(account && activeRole !== "admin");
  const { data: deletionRequest, refetch: refetchDeletion } = useQuery({
    queryKey: ["my-account-deletion-request", account?.id],
    queryFn: () => getMyAccountDeletionRequestFn(),
    enabled: canRequestDeletion,
    staleTime: 10_000,
  });

  const { data: fetchedSavedSpots } = useQuery({
    queryKey: ["my-saved-delivery-spots", account?.id],
    queryFn: () => getMySavedDeliverySpotsFn(),
    enabled: Boolean(isSignedIn && account?.id),
    staleTime: 0,
  });

  const savedSpots = fetchedSavedSpots ?? account?.customerPreferences?.savedDeliverySpots ?? [];
  const activeDeliveryOffice = getPrimarySavedDeliverySpot(
    savedSpots,
    account?.customerPreferences?.primaryDeliverySpotId,
  );
  const activeOfficeAddress = activeDeliveryOffice
    ? formatSavedOfficeAddress(activeDeliveryOffice)
    : (account?.customerPreferences?.savedOfficeAddress ?? "");

  const [consent, setConsent] = useState(false);

  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [email, setEmail] = useState(account?.email ?? user?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(
    account?.customerPreferences?.profilePhotoUrl ?? "",
  );
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletionReason, setDeletionReason] = useState("");
  const [deletionConfirmChecked, setDeletionConfirmChecked] = useState(false);
  const [submittingDeletion, setSubmittingDeletion] = useState(false);

  useEffect(() => {
    if (account) {
      setFullName(account.fullName);
      setPhone(account.phone);
      setEmail(account.email);
      setProfilePhotoUrl(account.customerPreferences?.profilePhotoUrl ?? "");
    } else if (user?.email) {
      setEmail(user.email);
    }
  }, [account, user]);

  const handleSaveProfile = async () => {
    if (!account) {
      toast.info("Register or sign in first to save your account credentials.");
      return;
    }
    if (fullName.trim().length < 2) {
      toast.error("Please enter your full name.");
      return;
    }
    if (!email.trim()) {
      toast.error("Enter your email address to activate permanent access.");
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
          fullName: fullName.trim(),
          phone,
          email: email.trim(),
          newPassword: password || undefined,
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      setPassword("");
      setConfirmPassword("");
      toast.success("Account settings saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadProfilePhoto = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Profile photo must be under 10 MB.");
      return;
    }
    setUploadingPhoto(true);
    try {
      const prepared = await prepareLowDataWebpUpload(file, { maxDimension: 480, quality: 0.82 });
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
      setCropFile(null);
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
        avatarUrl={isSignedIn ? profilePhotoUrl || undefined : undefined}
        avatarAlt={account?.fullName || "Profile photo"}
        eyebrow="MY CHOPIFY · LUNCH, YOUR WAY"
        title={isSignedIn && account?.fullName ? `Hello, ${account.fullName}` : "My account"}
        badge={
          isSignedIn ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/12 px-2.5 py-1 text-xs font-bold tracking-wide text-white">
                <BadgeCheck size={14} className="shrink-0 text-[var(--dashboard-gold)]" />
                Chopify Verified
              </span>
              {account?.phone && (
                <span className="text-xs font-medium text-white/80">{account.phone}</span>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="dashboard-hero-actions">
          {!ready && !isSignedIn && !isWrongRole ? (
            <span className="text-xs font-medium text-white/80">Restoring your account…</span>
          ) : isWrongRole && account ? (
            <>
              <Link
                to={account.role === "vendor" ? "/vendor" : "/courier"}
                className="primary-button"
              >
                {account.role === "vendor" ? <Store size={16} /> : <Bike size={16} />}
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
            </>
          ) : !isSignedIn ? (
            <>
              <button
                type="button"
                className="primary-button"
                onClick={() => openAuthForRole("customer", "signin")}
              >
                Sign in
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                className="outline-button"
                onClick={() => openAuthForRole("customer", "register")}
              >
                Register new account
              </button>
            </>
          ) : (
            <>
              <Link to="/orders" className="outline-button">
                My orders <ArrowRight size={15} />
              </Link>
              <button
                type="button"
                className="outline-button"
                onClick={async () => {
                  await signOutSession();
                  toast.success("You’re signed out.");
                }}
              >
                <LogOut size={15} />
                Sign out
              </button>
            </>
          )}
        </div>
      </DashboardHero>

      {isSignedIn && account && (
        <nav
          aria-label="Account sections"
          className="mt-4 flex items-center justify-between sm:justify-start gap-1 sm:gap-1.5 overflow-hidden rounded-2xl border border-border bg-card p-1 sm:p-1.5"
        >
          {(
            [
              { key: "setup", label: "Account", icon: UserRound },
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
                aria-label={item.label}
                title={item.label}
                aria-current={active ? "page" : undefined}
                data-active={active ? "true" : "false"}
                onClick={() => setAccountSection(item.key)}
                className={`inline-flex h-10 sm:h-11 shrink-0 items-center justify-center rounded-xl px-2.5 sm:px-3.5 text-xs font-bold transition-colors duration-300 ease-out motion-reduce:transition-none ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                }`}
              >
                <Icon size={17} className="shrink-0" />
                <span
                  aria-hidden={!active}
                  className={`grid transition-[grid-template-columns,opacity,margin] duration-300 ease-out motion-reduce:transition-none ${
                    active
                      ? "ml-1.5 sm:ml-2 grid-cols-[1fr] opacity-100"
                      : "ml-0 grid-cols-[0fr] opacity-0"
                  }`}
                >
                  <span className="overflow-hidden whitespace-nowrap">{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {account && account.role === "customer" && accountSection === "setup" && (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>Account Settings</h2>
            <span className="subtle-tag">
              {account.passwordSet ? "PASSWORD SET" : "FINISH SETUP"}
            </span>
          </div>
          {isTemporary && (
            <div className="preview-alert mt-0 mb-4">
              <strong>Temporary access active</strong>
            </div>
          )}
          {account && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 p-3.5 sm:p-4">
              <div className="flex min-w-[160px] flex-1 items-center gap-3">
                <div className="h-12 w-12 sm:h-14 sm:w-14 overflow-hidden rounded-full border-2 border-primary/30 bg-secondary flex items-center justify-center shrink-0">
                  {profilePhotoUrl ? (
                    <img
                      src={profilePhotoUrl}
                      alt={account.fullName || "Customer avatar"}
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <UserRound size={22} className="text-primary" />
                  )}
                </div>
                <strong className="text-sm font-semibold whitespace-nowrap">Profile photo</strong>
              </div>
              <label className="outline-button cursor-pointer shrink-0 whitespace-nowrap">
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
                    if (file) {
                      if (file.size > 10 * 1024 * 1024) {
                        toast.error("Profile photo must be under 10 MB.");
                      } else {
                        setCropFile(file);
                      }
                    }
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          )}

          <IdentityFields
            fullName={fullName}
            onFullNameChange={setFullName}
            fullNameLocked={false}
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

          <div className="ops-actions flex-wrap mt-5">
            <button
              type="button"
              className="primary-button"
              disabled={saving}
              onClick={handleSaveProfile}
            >
              {saving ? "Saving..." : "Save account settings"}
            </button>
          </div>
        </section>
      )}

      <ProfilePhotoCropDialog
        file={cropFile}
        uploading={uploadingPhoto}
        onCancel={() => setCropFile(null)}
        onConfirm={(croppedFile) => handleUploadProfilePhoto(croppedFile)}
      />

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
          defaultDestination={activeOfficeAddress}
        />
      )}

      {isSignedIn && account && accountSection === "referrals" && (
        <ReferralsSection accountId={account.id} />
      )}

      {(!isSignedIn || accountSection === "setup") && (
        <>
          <div className="account-quick-grid">
            <div className="account-row flex-wrap">
              {activeDeliveryOffice?.deliveryType === "handover_point" ? <MapPin /> : <Building2 />}
              <div className="min-w-0 flex-1">
                <strong>Your delivery office</strong>
                <p>
                  {activeDeliveryOffice
                    ? `${activeDeliveryOffice.label} · ${formatSavedOfficeDetails(activeDeliveryOffice)}`
                    : activeOfficeAddress
                      ? activeOfficeAddress
                      : "Not set yet — set your office in Faster Checkout so checkout is prefilled automatically."}
                </p>
              </div>
              {isSignedIn && account ? (
                <button
                  type="button"
                  className="outline-button min-h-[40px] shrink-0 text-xs"
                  onClick={() => setAccountSection("checkout")}
                >
                  {activeDeliveryOffice || activeOfficeAddress
                    ? "Change in Faster Checkout"
                    : "Set in Faster Checkout"}
                </button>
              ) : (
                <span className="subtle-tag">FASTER CHECKOUT</span>
              )}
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
                  I accept the{" "}
                  <Link
                    to="/privacy"
                    className="underline underline-offset-2 text-foreground font-medium"
                  >
                    Privacy Policy
                  </Link>{" "}
                  and{" "}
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
                  <strong>Deletion request pending review</strong>
                  <p>
                    {new Date(deletionRequest.createdAt).toLocaleDateString()} ·{" "}
                    <em>{deletionRequest.reason}</em>
                  </p>
                </div>
              ) : (
                <>
                  {deletionRequest && deletionRequest.status === "rejected" && (
                    <div className="checkout-info my-2">
                      <span>
                        Previous request rejected
                        {deletionRequest.adminNotes ? `: ${deletionRequest.adminNotes}` : ""}
                      </span>
                    </div>
                  )}
                  <textarea
                    rows={3}
                    maxLength={1000}
                    className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                    placeholder="Reason for deletion"
                    value={deletionReason}
                    onChange={(e) => setDeletionReason(e.target.value)}
                  />
                  <label className="consent-line mt-3">
                    <input
                      type="checkbox"
                      checked={deletionConfirmChecked}
                      onChange={(e) => setDeletionConfirmChecked(e.target.checked)}
                    />
                    <span>I confirm permanent account removal.</span>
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
