import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  MapPin,
  UserRound,
  LogOut,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Store,
  Bike,
  Building2,
  Camera,
  Headphones,
  MessageCircle,
  Trash2,
  AlertTriangle,
  Heart,
  Gift,
  Package,
  Settings,
  Bell,
  Shield,
  HelpCircle,
  Laptop,
  Wallet,
} from "lucide-react";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
import { money } from "@/lib/money";
import {
  formatSavedOfficeAddress,
  formatSavedOfficeDetails,
  getPrimarySavedDeliverySpot,
} from "@/lib/delivery-office";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { useChopGate } from "@/components/chopgate/provider";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { DashboardHero } from "@/components/chopgate/dashboard";
import { DataLoadGate, PageFieldsBlurPlaceholder } from "@/components/chopgate/loading-veil";
import { MotionTabPanel } from "@/components/chopgate/motion";
import { ProfilePhotoCropDialog } from "@/components/chopgate/profile-photo-crop-dialog";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { BlueGateBookingSection } from "@/components/chopgate/blue-gate-booking";
import {
  ReferralsSection,
  SavedOfficesSection,
} from "@/components/chopgate/saved-offices-and-referrals";
import { CustomerFavouritesPanel } from "@/components/chopgate/customer-modern-widgets";
import { CustomerWalletCard } from "@/components/chopgate/customer-wallet-card";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import { prepareLowDataWebpUpload } from "@/lib/image-upload";
import {
  getCustomerWalletFn,
  getMyAccountDeletionRequestFn,
  getMyConnectedOrdersFn,
  getMySavedDeliverySpotsFn,
  requestAccountDeletionFn,
  uploadCustomerProfilePhotoFn,
} from "@/lib/ops.functions";
import { AccountPasswordPanel } from "@/components/chopgate/account-password-panel";
import { AccountDevicesPanel } from "@/components/chopgate/account-devices-panel";
import { withAvatarCacheKey } from "@/lib/account-sync";
import { clearFormDraft, loadFormDraft, useFormDraftPersistence } from "@/lib/form-draft";
import { reportAndFormatError } from "@/lib/user-errors";
import { supabase } from "@/lib/supabase-client";
import { toast } from "sonner";
import { useEffect, useMemo, useState } from "react";

const ACCOUNT_PROFILE_DRAFT_ID = "account_profile_v1";
const ACCOUNT_DELETION_DRAFT_ID = "account_deletion_v1";

type AccountProfileDraft = {
  fullName: string;
  phone: string;
  email: string;
};

type AccountDeletionDraft = {
  deletionReason: string;
};

export const Route = createFileRoute("/account")({
  head: () =>
    pageHead(
      "MyChopify",
      `Manage your ${BRAND_NAME} account settings and saved delivery office.`,
      undefined,
      "/account",
      { noindex: true },
    ),
  component: Account,
});

type AccountSection =
  | "hub"
  | "wallet"
  | "setup"
  | "devices"
  | "reorder"
  | "checkout"
  | "pickup"
  | "referrals"
  | "notifications"
  | "privacy";

function Account() {
  const [accountSection, setAccountSection] = useState<AccountSection>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.has("walletRef") || params.get("section") === "wallet") {
        return "wallet";
      }
    }
    return "hub";
  });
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

  const { data: fetchedSavedSpots, isFetching: spotsFetching } = useQuery({
    queryKey: ["my-saved-delivery-spots", account?.id],
    queryFn: () => getMySavedDeliverySpotsFn(),
    enabled: Boolean(isSignedIn && account?.id),
    staleTime: 0,
  });

  const { data: customerWallet } = useQuery({
    queryKey: ["customer-wallet", account?.id],
    queryFn: () => getCustomerWalletFn(),
    enabled: Boolean(isSignedIn && account?.id),
    staleTime: 10_000,
  });

  const savedSpots = fetchedSavedSpots ?? account?.customerPreferences?.savedDeliverySpots ?? [];
  const activeDeliveryOffice = getPrimarySavedDeliverySpot(
    savedSpots,
    account?.customerPreferences?.primaryDeliverySpotId,
  );
  const activeOfficeAddress = activeDeliveryOffice
    ? formatSavedOfficeAddress(activeDeliveryOffice)
    : (account?.customerPreferences?.savedOfficeAddress ?? "");
  const customerDepartment = activeDeliveryOffice?.department?.trim() || "";

  const [consent, setConsent] = useState(false);

  const initialProfileDraft = useMemo(
    () => loadFormDraft<AccountProfileDraft>(ACCOUNT_PROFILE_DRAFT_ID),
    [],
  );
  const initialDeletionDraft = useMemo(
    () => loadFormDraft<AccountDeletionDraft>(ACCOUNT_DELETION_DRAFT_ID),
    [],
  );

  const [profileDirty, setProfileDirty] = useState(Boolean(initialProfileDraft));
  const [fullName, setFullName] = useState(
    initialProfileDraft?.fullName ?? account?.fullName ?? "",
  );
  const [phone, setPhone] = useState(initialProfileDraft?.phone ?? account?.phone ?? "");
  const [email, setEmail] = useState(
    initialProfileDraft?.email ?? account?.email ?? user?.email ?? "",
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(
    account?.customerPreferences?.profilePhotoUrl ?? "",
  );
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [deletionReason, setDeletionReason] = useState(initialDeletionDraft?.deletionReason ?? "");
  const [deletionConfirmChecked, setDeletionConfirmChecked] = useState(false);
  const [submittingDeletion, setSubmittingDeletion] = useState(false);
  const [deletionError, setDeletionError] = useState<string | null>(null);

  const resolvedPhotoUrl = useMemo(
    () =>
      withAvatarCacheKey(
        profilePhotoUrl || account?.customerPreferences?.profilePhotoUrl || "",
        account?.updatedAt,
      ),
    [profilePhotoUrl, account?.customerPreferences?.profilePhotoUrl, account?.updatedAt],
  );

  const profileDraftPayload = useMemo<AccountProfileDraft>(
    () => ({ fullName, phone, email }),
    [fullName, phone, email],
  );
  useFormDraftPersistence(
    ACCOUNT_PROFILE_DRAFT_ID,
    profileDraftPayload,
    Boolean(isSignedIn && account && profileDirty),
  );

  const deletionDraftPayload = useMemo<AccountDeletionDraft>(
    () => ({ deletionReason }),
    [deletionReason],
  );
  useFormDraftPersistence(ACCOUNT_DELETION_DRAFT_ID, deletionDraftPayload, canRequestDeletion);

  useEffect(() => {
    if (account) {
      setProfilePhotoUrl(account.customerPreferences?.profilePhotoUrl ?? "");
      if (!profileDirty) {
        setFullName(account.fullName);
        setPhone(account.phone);
        setEmail(account.email);
      }
    } else if (user?.email && !profileDirty) {
      setEmail(user.email);
    }
  }, [account, user, profileDirty]);

  const handleSaveProfile = async () => {
    if (saving) return;
    if (!account) {
      toast.info("Register or sign in first to save your account credentials.");
      return;
    }
    if (fullName.trim().length < 2) {
      setProfileError("Please enter your full name (at least 2 characters).");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setProfileError("Enter a valid email address to activate permanent access.");
      return;
    }
    if (password && password !== confirmPassword) {
      setProfileError("Passwords do not match. Check both fields and try again.");
      return;
    }
    if (!account.passwordSet && !account.socialLoginEnabled && password.length < 8) {
      setProfileError("Set a password of at least 8 characters to finish temporary access.");
      return;
    }
    setProfileError(null);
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
      clearFormDraft(ACCOUNT_PROFILE_DRAFT_ID);
      setProfileDirty(false);
      setPassword("");
      setConfirmPassword("");
      toast.success("Account settings saved.");
    } catch (error) {
      const msg = reportAndFormatError(
        "account.save-profile",
        error,
        "We couldn't save your account settings right now. Please try again.",
        "profile",
      );
      setProfileError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadProfilePhoto = async (file: File) => {
    if (uploadingPhoto) return;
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
      toast.error(
        reportAndFormatError(
          "account.upload-photo",
          error,
          "We couldn't upload your profile photo. Try a smaller JPG or PNG image.",
          "upload",
        ),
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  return (
    <div className="simple-page dashboard-page dashboard-account">
      <DashboardHero
        tone="account"
        icon={UserRound}
        hideLeadingVisual={!isSignedIn}
        avatarUrl={resolvedPhotoUrl || null}
        avatarAlt={account?.fullName || "Customer avatar"}
        identityName={isSignedIn && account?.fullName ? account.fullName : "MyChopify"}
        verified={isSignedIn}
        verifiedLabel="Verified"
        badge={
          isSignedIn && customerDepartment ? (
            <span className="text-[12px] font-medium text-white/90">{customerDepartment}</span>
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

      {!ready && !isSignedIn && !isWrongRole && (
        <div className="mt-4">
          <DataLoadGate loading={true} label="Restoring your account…">
            <PageFieldsBlurPlaceholder rows={4} />
          </DataLoadGate>
        </div>
      )}

      <MotionTabPanel panelKey={accountSection}>
        {isSignedIn && account && accountSection === "hub" && (
          <DataLoadGate
            loading={spotsFetching && savedSpots.length === 0}
            label="Refreshing your saved delivery office…"
            className="mt-4"
          >
            <div>
              {/* Chopify Wallet quick balance card */}
              <button
                type="button"
                onClick={() => setAccountSection("wallet")}
                className="mb-4 flex w-full items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#064e3b] via-[#065f46] to-[#047857] p-4 text-left text-white shadow-sm transition hover:brightness-105"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
                    <Wallet size={20} />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[10.5px] font-bold uppercase tracking-[0.1em] text-emerald-200/90">
                      Chopify Wallet
                    </span>
                    <strong className="mt-0.5 block text-xl font-extrabold tracking-tight tabular-nums text-white">
                      {money(customerWallet?.balancePesewas ?? 0)}
                    </strong>
                    <span className="block text-[11px] text-emerald-100/90">
                      Deposit funds &amp; pay for orders or deliveries
                    </span>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white">
                  Deposit
                  <ChevronRight size={14} />
                </span>
              </button>

              {/* Manage section */}
              <section aria-label="Manage">
                <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">
                  Manage
                </h2>
                <div className="divide-y divide-border border-t border-b border-border/80">
                  <button
                    type="button"
                    onClick={() => setAccountSection("setup")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Settings size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <strong className="text-[12px] font-semibold text-foreground">
                          Account Settings
                        </strong>
                        {isTemporary ? (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[9.5px] font-semibold text-primary">
                            Finish setup
                          </span>
                        ) : account.socialLoginEnabled && !account.phone ? (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[9.5px] font-semibold text-primary">
                            Add phone
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Profile photo, name, email &amp; password
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountSection("devices")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Laptop size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Signed-in devices
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        See active sessions &amp; sign out other devices
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountSection("checkout")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      {activeDeliveryOffice?.deliveryType === "handover_point" ? (
                        <MapPin size={15} strokeWidth={1.9} />
                      ) : (
                        <Building2 size={15} strokeWidth={1.9} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Your delivery office
                      </strong>
                      <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                        {activeDeliveryOffice
                          ? `${activeDeliveryOffice.label} · ${formatSavedOfficeDetails(activeDeliveryOffice)}`
                          : activeOfficeAddress
                            ? activeOfficeAddress
                            : "Not set yet - Set in Faster Checkout"}
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountSection("notifications")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Bell size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Notifications
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Live push alerts for your lunch drops
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountSection("privacy")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Shield size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Privacy &amp; data
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Export your data or request account deletion
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>
                </div>
              </section>

              {/* More on Chopify section */}
              <section className="mt-4" aria-label="More on Chopify">
                <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">
                  More on {BRAND_NAME}
                </h2>
                <div className="divide-y divide-border border-t border-b border-border/80">
                  <button
                    type="button"
                    onClick={() => setAccountSection("reorder")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Heart size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        1-Tap Reorder
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Reorder your favourite dishes in one tap
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountSection("pickup")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Package size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Outside Pickup
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Schedule a gate handover for outside riders
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountSection("referrals")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Gift size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Refer friends, unlock perks
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Share your code with colleagues at work
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <button
                    type="button"
                    onClick={() => openSupportModal("customer")}
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <Headphones size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Contact Support Desk
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Send a message directly to Chopify operations
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </button>

                  <a
                    href={buildSupportWhatsappUrl(
                      "Hi Chopify Support, I need help with my account.",
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <MessageCircle size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        WhatsApp Support
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Chat directly with our support team
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </a>

                  <Link
                    to="/help"
                    className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                      <HelpCircle size={15} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[12px] font-semibold text-foreground">
                        Help FAQ
                      </strong>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        Common questions about ordering &amp; drops
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                  </Link>
                </div>
              </section>
            </div>
          </DataLoadGate>
        )}

        {isSignedIn && account && accountSection !== "hub" && (
          <div className="mt-3.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setAccountSection("hub")}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted/60"
            >
              <ArrowLeft size={13} />
              Back to MyChopify
            </button>
          </div>
        )}

        {isSignedIn && account && accountSection === "wallet" && (
          <div className="mt-3">
            <CustomerWalletCard
              accountId={account.id}
              defaultEmail={account.email || user?.email || ""}
            />
          </div>
        )}

        {account && account.role === "customer" && accountSection === "setup" && (
          <>
            <section className="checkout-section">
              <div className="section-heading">
                <h2>Account Settings</h2>
                <span className="subtle-tag">
                  {account.socialLoginEnabled
                    ? "GOOGLE SIGN-IN"
                    : account.passwordSet
                      ? "PASSWORD SET"
                      : "FINISH SETUP"}
                </span>
              </div>
              {isTemporary && (
                <div className="preview-alert mt-0 mb-4">
                  <strong>Temporary access active</strong>
                </div>
              )}
              {account && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 p-3.5 sm:p-4">
                  <div className="flex min-w-0 sm:min-w-[160px] flex-1 items-center gap-3">
                    <div className="h-12 w-12 sm:h-14 sm:w-14 overflow-hidden rounded-full border-2 border-primary/30 bg-secondary flex items-center justify-center shrink-0">
                      {resolvedPhotoUrl ? (
                        <img
                          src={resolvedPhotoUrl}
                          alt={account.fullName || "Customer avatar"}
                          className="h-full w-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <UserRound size={22} className="text-primary" />
                      )}
                    </div>
                    <strong className="text-sm font-semibold whitespace-nowrap">
                      Profile photo
                    </strong>
                  </div>
                  <label className="outline-button cursor-pointer shrink-0 whitespace-nowrap">
                    <Camera size={15} />
                    {uploadingPhoto
                      ? "Uploading..."
                      : resolvedPhotoUrl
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
                onFullNameChange={(val) => {
                  setProfileDirty(true);
                  setFullName(val);
                }}
                fullNameLocked={false}
                phone={phone}
                onPhoneChange={(val) => {
                  setProfileDirty(true);
                  setPhone(val);
                }}
                email={email}
                onEmailChange={(val) => {
                  setProfileDirty(true);
                  setEmail(val);
                }}
                password={password}
                onPasswordChange={setPassword}
                confirmPassword={confirmPassword}
                onConfirmPasswordChange={setConfirmPassword}
                passwordAlreadySet={account.passwordSet}
                hidePasswordFields={Boolean(account.passwordSet || account.socialLoginEnabled)}
              />

              {profileError && (
                <div className="preview-alert mt-4 mb-0" role="alert">
                  <strong>Check your account details</strong>
                  <p>{profileError}</p>
                </div>
              )}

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

            <AccountPasswordPanel />
          </>
        )}

        {isSignedIn && account && accountSection === "devices" && <AccountDevicesPanel />}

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

        {isSignedIn && account && accountSection === "notifications" && (
          <section className="checkout-section">
            <WebPushCard isAuthenticated roleLabel="order status alerts" compact />
          </section>
        )}

        {isSignedIn && account && accountSection === "privacy" && (
          <>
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
                  disabled={exportingData}
                  onClick={async () => {
                    if (exportingData) return;
                    setExportingData(true);
                    try {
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
                    } catch (err) {
                      toast.error(
                        reportAndFormatError(
                          "account.export-data",
                          err,
                          "We couldn't export your account data right now. Please try again.",
                          "general",
                        ),
                      );
                    } finally {
                      setExportingData(false);
                    }
                  }}
                >
                  {exportingData ? "Exporting..." : "Export my data"}
                </button>
                <button
                  type="button"
                  className="outline-button"
                  disabled={signingOut}
                  onClick={async () => {
                    if (signingOut) return;
                    setSigningOut(true);
                    try {
                      await signOutSession();
                      toast.success("Signed out and session cleared.");
                    } finally {
                      setSigningOut(false);
                    }
                  }}
                >
                  {signingOut ? "Signing out..." : "Sign out & revoke session"}
                </button>
              </div>
            </section>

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
                      onChange={(e) => {
                        setDeletionReason(e.target.value);
                        if (deletionError) setDeletionError(null);
                      }}
                    />
                    <label className="consent-line mt-3">
                      <input
                        type="checkbox"
                        checked={deletionConfirmChecked}
                        onChange={(e) => setDeletionConfirmChecked(e.target.checked)}
                      />
                      <span>I confirm permanent account removal.</span>
                    </label>
                    {deletionError && (
                      <p className="cg-field-error mt-2" role="alert">
                        {deletionError}
                      </p>
                    )}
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
                          if (submittingDeletion) return;
                          setDeletionError(null);
                          setSubmittingDeletion(true);
                          try {
                            await requestAccountDeletionFn({
                              data: { reason: deletionReason.trim() },
                            });
                            clearFormDraft(ACCOUNT_DELETION_DRAFT_ID);
                            setDeletionReason("");
                            setDeletionConfirmChecked(false);
                            await refetchDeletion();
                            toast.success(
                              "Account deletion request submitted. Operations has been notified.",
                            );
                          } catch (err) {
                            const msg = reportAndFormatError(
                              "account.request-deletion",
                              err,
                              "We couldn't submit your deletion request right now. Please try again.",
                              "profile",
                            );
                            setDeletionError(msg);
                            toast.error(msg);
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

        {!isSignedIn && (
          <div className="mt-4">
            <section aria-label="Manage">
              <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">
                Manage
              </h2>
              <div className="divide-y divide-border border-t border-b border-border/80">
                <button
                  type="button"
                  onClick={() => openAuthForRole("customer", "signin")}
                  className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                    <Building2 size={15} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-[12px] font-semibold text-foreground">
                      Your delivery office
                    </strong>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                      Not set yet - Set in Faster Checkout
                    </span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                </button>
              </div>
            </section>

            <section className="mt-4" aria-label="Support and help">
              <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">
                More on {BRAND_NAME}
              </h2>
              <div className="divide-y divide-border border-t border-b border-border/80">
                <button
                  type="button"
                  onClick={() => openSupportModal("customer")}
                  className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                    <Headphones size={15} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-[12px] font-semibold text-foreground">
                      Contact Support Desk
                    </strong>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                      Send a message directly to Chopify operations
                    </span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                </button>

                <a
                  href={buildSupportWhatsappUrl("Hi Chopify Support, I need help with my account.")}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                    <MessageCircle size={15} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-[12px] font-semibold text-foreground">
                      WhatsApp Support
                    </strong>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                      Chat directly with our support team
                    </span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                </a>

                <Link
                  to="/help"
                  className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 px-1 rounded-lg"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                    <HelpCircle size={15} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-[12px] font-semibold text-foreground">
                      Help FAQ
                    </strong>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                      Common questions about ordering &amp; drops
                    </span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
                </Link>
              </div>
            </section>
          </div>
        )}
      </MotionTabPanel>
    </div>
  );
}
