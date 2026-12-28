import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  Headphones,
  LogOut,
  MessageCircle,
  ReceiptText,
  Settings,
  ShieldCheck,
  Star,
  Upload,
  Wallet,
} from "lucide-react";
import type { AccountProfile } from "@/lib/auth-types";
import type {
  CourierLivenessStatus,
  CourierSecuritySnapshot,
  DeliveryProofMethod,
} from "@/lib/ops-types";
import { BRAND_NAME } from "@/lib/catalog";
import { money, type RiderLedgerEntry } from "@/lib/money";
import { isDownloadableBondDepositEntry, type CourierBondReceiptData } from "@/lib/bond-receipt";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { CourierLivenessCheck } from "@/components/chopgate/courier-liveness-check";
import { WebPushCard } from "@/components/chopgate/web-push-controls";

export type CourierProfileSection = "hub" | "edit" | "verification" | "notifications" | "audits";
export type CourierAuditTab = "credit" | "orders" | "topups";

export type CourierOrderAuditItem = {
  id: string;
  orderNumber: string;
  vendorName: string;
  customerName: string;
  dropPoint: string;
  deliveryFeePesewas: number;
  foodCashPesewas: number;
  paymentMode: "momo" | "cash";
  liveStatus: string;
  state: "pending" | "delivered" | "locked" | "noshow";
  deliveryProofMethod?: DeliveryProofMethod | null | undefined;
};

export type CourierProfileHubProps = {
  account: AccountProfile;
  sec: CourierSecuritySnapshot | undefined;
  courierStatus: string;
  isCourierVerifiedBadge: boolean;
  ratingAverage: number | null;
  ratingCount: number;
  probationGraduated: boolean;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  requiredBondPesewas: number;
  serviceChargePerDrop: number;
  balancePesewas: number;
  walletLedger: RiderLedgerEntry[];
  runOrders: CourierOrderAuditItem[];
  onOpenBondReceipt: (receipt: CourierBondReceiptData) => void;
  fullName: string;
  setFullName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  confirmPassword: string;
  setConfirmPassword: (v: string) => void;
  vehicleType: "motorbike" | "bicycle" | "foot";
  setVehicleType: (v: "motorbike" | "bicycle" | "foot") => void;
  plateNumber: string;
  setPlateNumber: (v: string) => void;
  ghanaCardId: string;
  setGhanaCardId: (v: string) => void;
  momoNumber: string;
  setMomoNumber: (v: string) => void;
  guarantorName: string;
  setGuarantorName: (v: string) => void;
  guarantorPhone: string;
  setGuarantorPhone: (v: string) => void;
  preferredZone: string;
  setPreferredZone: (v: string) => void;
  profilePhotoUrl: string;
  uploadingPhoto: boolean;
  onUploadPhoto: (file: File) => void;
  livenessStatus: CourierLivenessStatus;
  onLivenessSubmitted: () => void;
  savingProfile: boolean;
  onSave: () => Promise<void> | void;
  onOpenAlertsTab: () => void;
  onOpenSupport: () => void;
  onSignOut: () => Promise<void> | void;
  initialSection?: CourierProfileSection;
  initialAuditTab?: CourierAuditTab;
  navigationSignal?: number;
};

export function CourierProfileHub(props: CourierProfileHubProps) {
  const {
    account,
    sec,
    courierStatus,
    isCourierVerifiedBadge,
    ratingAverage,
    ratingCount,
    probationGraduated,
    probationCompletedDrops,
    probationLimitDrops,
    requiredBondPesewas,
    serviceChargePerDrop,
    balancePesewas,
    walletLedger,
    runOrders,
    onOpenBondReceipt,
    fullName,
    setFullName,
    phone,
    setPhone,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    vehicleType,
    setVehicleType,
    plateNumber,
    setPlateNumber,
    ghanaCardId,
    setGhanaCardId,
    momoNumber,
    setMomoNumber,
    guarantorName,
    setGuarantorName,
    guarantorPhone,
    setGuarantorPhone,
    preferredZone,
    setPreferredZone,
    profilePhotoUrl,
    uploadingPhoto,
    onUploadPhoto,
    livenessStatus,
    onLivenessSubmitted,
    savingProfile,
    onSave,
    onOpenAlertsTab,
    onOpenSupport,
    onSignOut,
    initialSection,
    initialAuditTab,
    navigationSignal,
  } = props;

  const [section, setSection] = useState<CourierProfileSection>(initialSection ?? "hub");
  const [auditTab, setAuditTab] = useState<CourierAuditTab>(initialAuditTab ?? "credit");

  useEffect(() => {
    if (navigationSignal && initialSection) {
      setSection(initialSection);
      if (initialAuditTab) setAuditTab(initialAuditTab);
    }
  }, [navigationSignal, initialSection, initialAuditTab]);

  const vehicleSummary = [
    account.courierProfile?.vehicleType || vehicleType,
    account.courierProfile?.plateNumber || plateNumber,
  ]
    .filter(Boolean)
    .join(" · ");

  const topUpEntries = walletLedger.filter((entry) => entry.type === "topup");
  const bondEntries = sec?.bondLedger ?? [];
  const totalTopupRecords = topUpEntries.length + bondEntries.length;

  const openAudit = (tab: CourierAuditTab) => {
    setAuditTab(tab);
    setSection("audits");
  };

  if (section === "hub") {
    return (
      <div className="mt-3 space-y-4">
        {/* Compact Courier Identity Strip */}
        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-card px-3 py-2.5">
          <div className="cg-avatar-ring-wrap shrink-0">
            <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-border bg-muted">
              {profilePhotoUrl ? (
                <img
                  src={profilePhotoUrl}
                  alt={account.fullName || "Courier profile"}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Camera size={18} className="text-muted-foreground" />
              )}
            </div>
            {isCourierVerifiedBadge && (
              <span className="cg-avatar-verified-badge" aria-label="Verified courier">
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <strong className="truncate text-[12.5px] font-bold text-foreground">
                {account.fullName || fullName || "Registered Courier"}
              </strong>
              {isCourierVerifiedBadge && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <BadgeCheck size={10} /> Verified
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-muted-foreground">
              {vehicleSummary && <span className="capitalize">{vehicleSummary}</span>}
              {ratingCount > 0 && ratingAverage != null && (
                <span className="inline-flex items-center gap-0.5 font-semibold text-foreground tabular-nums">
                  <Star size={10} fill="currentColor" className="text-amber-500" />
                  {ratingAverage.toFixed(1)} ({ratingCount})
                </span>
              )}
              <span>
                {probationGraduated
                  ? "Probation graduated"
                  : `${probationCompletedDrops}/${probationLimitDrops} probation drops`}
              </span>
            </div>
          </div>
        </div>

        {/* Manage section */}
        <section aria-label="Manage">
          <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">Manage</h2>
          <div className="divide-y divide-border border-t border-b border-border/80">
            <button
              type="button"
              onClick={() => setSection("edit")}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <Settings size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  Profile &amp; Vehicle Details
                </strong>
                <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                  Photo, name, vehicle, Ghana Card, MoMo &amp; password
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>

            <button
              type="button"
              onClick={() => setSection("verification")}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <ShieldCheck size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <strong className="text-[12px] font-semibold text-foreground">
                    Verification &amp; Compliance
                  </strong>
                  <span className="rounded bg-secondary px-1.5 py-0.5 text-[9.5px] font-semibold text-primary">
                    {courierStatus === "active" ? "Approved" : courierStatus.replaceAll("_", " ")}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                  Ghana Card, liveness check &amp; probation standing
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>

            <button
              type="button"
              onClick={() => setSection("notifications")}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <Bell size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  Push &amp; Alert Settings
                </strong>
                <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                  Browser push notifications &amp; SMS dispatch feed
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>
          </div>
        </section>

        {/* Audit Logs section */}
        <section aria-label="Audit Logs">
          <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">
            Audit Logs
          </h2>
          <div className="divide-y divide-border border-t border-b border-border/80">
            <button
              type="button"
              onClick={() => openAudit("credit")}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <ReceiptText size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  Credit audit
                </strong>
                <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                  Service charges, adjustments &amp; balance ledger ({walletLedger.length})
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>

            <button
              type="button"
              onClick={() => openAudit("orders")}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <ClipboardList size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  Order audit
                </strong>
                <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                  Delivery runs, handover proofs &amp; earnings ({runOrders.length})
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>

            <button
              type="button"
              onClick={() => openAudit("topups")}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <Wallet size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  Courier credit top-up
                </strong>
                <span className="mt-0.5 block truncate text-[10.5px] leading-snug text-muted-foreground">
                  Credit top-ups, Security Bond deposits &amp; receipts ({totalTopupRecords})
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>
          </div>
        </section>

        {/* More on Chopify section */}
        <section aria-label={`More on ${BRAND_NAME}`}>
          <h2 className="mb-1 text-[12.5px] font-bold tracking-tight text-foreground">
            More on {BRAND_NAME}
          </h2>
          <div className="divide-y divide-border border-t border-b border-border/80">
            <button
              type="button"
              onClick={onOpenSupport}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <Headphones size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  Contact Support Desk
                </strong>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                  Dispatch help, bond queries or route issues
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>

            <a
              href={buildSupportWhatsappUrl("Hi Chopify Dispatch, I need courier support.")}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-foreground">
                <MessageCircle size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-foreground">
                  WhatsApp Support
                </strong>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                  Chat directly with dispatch coordinators
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </a>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center text-destructive">
                <LogOut size={15} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12px] font-semibold text-destructive">
                  Sign out
                </strong>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                  Log out of your courier session on this device
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground/70" />
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-3">
      <button
        type="button"
        onClick={() => setSection("hub")}
        className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft size={14} />
        Back to My Profile
      </button>

      {section === "edit" && (
        <section className="checkout-section space-y-4">
          <div className="section-heading">
            <h2>Profile &amp; Vehicle Details</h2>
            <span className="subtle-tag">EDIT PROFILE</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-3.5">
            <div className="cg-avatar-ring-wrap">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-primary/20 bg-muted">
                {profilePhotoUrl ? (
                  <img
                    src={profilePhotoUrl}
                    alt={account.fullName || "Courier profile"}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Camera size={22} className="text-muted-foreground" />
                )}
              </div>
              {isCourierVerifiedBadge && (
                <span className="cg-avatar-verified-badge" aria-label="Verified courier">
                  <Check size={10} strokeWidth={3} />
                </span>
              )}
            </div>
            <div className="min-w-0 sm:min-w-[180px] flex-1 space-y-1.5">
              <strong className="block text-xs">Delivery profile photo</strong>
              <div className="flex flex-wrap items-center gap-2">
                <label className="outline-button inline-flex cursor-pointer items-center gap-1.5 text-xs">
                  <Upload size={14} />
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
                      if (file) onUploadPhoto(file);
                      e.target.value = "";
                    }}
                  />
                </label>
                {profilePhotoUrl && (
                  <span className="status-pill">
                    <CheckCircle2 size={12} /> Photo ready
                  </span>
                )}
              </div>
            </div>
          </div>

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

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="auth-phone-label" htmlFor="hub-courier-vehicle">
                Vehicle type
              </label>
              <select
                id="hub-courier-vehicle"
                value={vehicleType}
                onChange={(e) =>
                  setVehicleType(
                    e.target.value === "bicycle"
                      ? "bicycle"
                      : e.target.value === "foot"
                        ? "foot"
                        : "motorbike",
                  )
                }
              >
                <option value="motorbike">Motorbike / Dispatch Okada</option>
                <option value="bicycle">Bicycle / E-bike</option>
                <option value="foot">On foot (Nearby zone)</option>
              </select>
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="hub-courier-plate">
                Registration / Plate number
              </label>
              <input
                id="hub-courier-plate"
                className="auth-text-input mt-1"
                placeholder="e.g. M-24-GR 4812"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="hub-courier-ghana-card">
                Ghana Card / National ID
              </label>
              <input
                id="hub-courier-ghana-card"
                className="auth-text-input mt-1"
                placeholder="GHA-XXXXXXXXX-X"
                value={ghanaCardId}
                onChange={(e) => setGhanaCardId(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="hub-courier-momo">
                Courier MoMo number
              </label>
              <input
                id="hub-courier-momo"
                className="auth-text-input mt-1"
                placeholder="024 000 0000"
                value={momoNumber}
                onChange={(e) => setMomoNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="hub-courier-guarantor-name">
                Guarantor full name
              </label>
              <input
                id="hub-courier-guarantor-name"
                className="auth-text-input mt-1"
                placeholder="Next-of-kin or guarantor"
                value={guarantorName}
                onChange={(e) => setGuarantorName(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="hub-courier-guarantor-phone">
                Guarantor phone number
              </label>
              <input
                id="hub-courier-guarantor-phone"
                className="auth-text-input mt-1"
                placeholder="020 000 0000"
                value={guarantorPhone}
                onChange={(e) => setGuarantorPhone(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <label className="auth-phone-label" htmlFor="hub-courier-zone">
                Preferred pickup &amp; handover zone
              </label>
              <input
                id="hub-courier-zone"
                className="auth-text-input mt-1"
                placeholder="Parliament House · Osu / Ridge"
                value={preferredZone}
                onChange={(e) => setPreferredZone(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              className="primary-button"
              disabled={savingProfile}
              onClick={() => void onSave()}
            >
              {savingProfile ? "Saving…" : "Save changes"}
            </button>
          </div>
        </section>
      )}

      {section === "verification" && (
        <section className="checkout-section space-y-4">
          <div className="section-heading">
            <h2>Verification &amp; Compliance</h2>
            <span className="subtle-tag">
              {isCourierVerifiedBadge
                ? "VERIFIED"
                : courierStatus.replaceAll("_", " ").toUpperCase()}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-border bg-background p-2.5">
              <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                Account
              </span>
              <strong className="mt-0.5 block truncate text-[12px] font-bold text-foreground capitalize">
                {courierStatus.replaceAll("_", " ")}
              </strong>
            </div>
            <div className="rounded-xl border border-border bg-background p-2.5">
              <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                Liveness
              </span>
              <strong className="mt-0.5 block truncate text-[12px] font-bold text-foreground capitalize">
                {livenessStatus.replaceAll("_", " ")}
              </strong>
            </div>
            <div className="rounded-xl border border-border bg-background p-2.5">
              <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                Probation
              </span>
              <strong className="mt-0.5 block truncate text-[12px] font-bold text-foreground">
                {probationGraduated
                  ? "Graduated"
                  : `${probationCompletedDrops}/${probationLimitDrops}`}
              </strong>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background p-3 text-xs space-y-1">
            <div>
              <span className="text-muted-foreground">Ghana Card: </span>
              <strong>{sec?.ghanaCardId || ghanaCardId || "Not set"}</strong>
            </div>
            <div>
              <span className="text-muted-foreground">Vehicle: </span>
              <strong className="capitalize">{vehicleSummary || "Not set"}</strong>
            </div>
          </div>

          {livenessStatus !== "verified" && (
            <CourierLivenessCheck
              livenessStatus={livenessStatus}
              onSubmitted={onLivenessSubmitted}
            />
          )}
        </section>
      )}

      {section === "notifications" && (
        <section className="checkout-section space-y-3">
          <div className="section-heading">
            <h2>Push &amp; Alert Settings</h2>
            <button type="button" className="outline-button text-xs" onClick={onOpenAlertsTab}>
              Open SMS Inbox
            </button>
          </div>
          <WebPushCard
            isAuthenticated={Boolean(account)}
            roleLabel="ready-for-delivery dispatch alerts"
          />
        </section>
      )}

      {section === "audits" && (
        <section className="checkout-section space-y-3">
          <div className="section-heading">
            <h2>Audit Logs</h2>
            <span className="subtle-tag">APPEND-ONLY</span>
          </div>

          <div
            className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/70 p-1"
            role="tablist"
            aria-label="Audit log views"
          >
            {(
              [
                { id: "credit" as const, label: "Credit audit" },
                { id: "orders" as const, label: "Order audit" },
                { id: "topups" as const, label: "Credit top-up" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={auditTab === tab.id}
                onClick={() => setAuditTab(tab.id)}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  auditTab === tab.id
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {auditTab === "credit" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Immutable Courier Credit ledger</span>
                <strong className="tabular-nums text-foreground">
                  Balance {money(balancePesewas)}
                </strong>
              </div>
              {walletLedger.length === 0 ? (
                <p className="small muted py-3">No credit ledger entries recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Type</th>
                        <th>Reference</th>
                        <th>Reason</th>
                        <th>Delta</th>
                        <th>Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {walletLedger.map((entry) => (
                        <tr key={entry.id}>
                          <td className="text-xs">{entry.createdAt}</td>
                          <td className="text-xs uppercase">{entry.type}</td>
                          <td>
                            <strong className="text-xs">{entry.referenceId}</strong>
                          </td>
                          <td className="text-xs">{entry.reason}</td>
                          <td className="tabular-nums text-xs">
                            {entry.amountPesewas >= 0 ? "+" : "-"}
                            {money(Math.abs(entry.amountPesewas))}
                          </td>
                          <td className="tabular-nums text-xs">
                            <strong>{money(entry.balanceAfterPesewas)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {auditTab === "orders" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Order delivery &amp; handover audit</span>
                <strong className="tabular-nums text-foreground">{runOrders.length} orders</strong>
              </div>
              {runOrders.length === 0 ? (
                <p className="small muted py-3">No orders in your courier audit log yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Kitchen</th>
                        <th>Customer / Drop</th>
                        <th>Status</th>
                        <th>Proof</th>
                        <th>Fee</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runOrders.map((order) => (
                        <tr key={order.id}>
                          <td>
                            <strong className="text-xs">{order.orderNumber}</strong>
                          </td>
                          <td className="text-xs">{order.vendorName}</td>
                          <td className="text-xs">
                            <span className="font-medium text-foreground">
                              {order.customerName}
                            </span>
                            <span className="block text-[10.5px] text-muted-foreground">
                              {order.dropPoint}
                            </span>
                          </td>
                          <td className="text-xs uppercase">
                            {order.liveStatus.replaceAll("_", " ")}
                          </td>
                          <td className="text-xs uppercase">{order.deliveryProofMethod ?? "—"}</td>
                          <td className="tabular-nums text-xs font-semibold">
                            {money(order.deliveryFeePesewas)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {auditTab === "topups" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground">Courier Credit top-ups</span>
                  <span className="tabular-nums">{topUpEntries.length} record(s)</span>
                </div>
                {topUpEntries.length === 0 ? (
                  <p className="small muted">No courier credit top-ups recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Reference</th>
                          <th>Amount</th>
                          <th>Balance After</th>
                          <th>Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topUpEntries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="text-xs">{entry.createdAt}</td>
                            <td>
                              <strong className="text-xs">{entry.referenceId}</strong>
                            </td>
                            <td className="tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              +{money(Math.abs(entry.amountPesewas))}
                            </td>
                            <td className="tabular-nums text-xs">
                              <strong>{money(entry.balanceAfterPesewas)}</strong>
                            </td>
                            <td className="text-xs muted">{entry.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    Security Bond deposits &amp; ledger
                  </span>
                  <span className="tabular-nums">{bondEntries.length} record(s)</span>
                </div>
                {bondEntries.length === 0 ? (
                  <p className="small muted">No security bond transactions recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Reference</th>
                          <th>Amount</th>
                          <th>Bond Held</th>
                          <th>Note</th>
                          <th>Receipt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bondEntries.map((entry) => {
                          const canDownloadReceipt = isDownloadableBondDepositEntry(entry);
                          return (
                            <tr key={entry.id}>
                              <td className="text-xs uppercase">
                                {entry.kind.replaceAll("_", " ")}
                              </td>
                              <td>
                                <strong className="text-xs">{entry.reference}</strong>
                              </td>
                              <td className="tabular-nums text-xs">
                                {entry.amountPesewas >= 0 ? "+" : "-"}
                                {money(Math.abs(entry.amountPesewas))}
                              </td>
                              <td className="tabular-nums text-xs">
                                <strong>{money(entry.balanceAfterPesewas)}</strong>
                              </td>
                              <td className="text-xs muted">{entry.note}</td>
                              <td>
                                {canDownloadReceipt ? (
                                  <button
                                    type="button"
                                    className="outline-button min-h-[30px] px-2 text-xs whitespace-nowrap"
                                    aria-label={`Open receipt for ${entry.reference}`}
                                    onClick={() =>
                                      onOpenBondReceipt({
                                        id: entry.id,
                                        reference: entry.reference,
                                        amountPesewas: entry.amountPesewas,
                                        balanceAfterPesewas: entry.balanceAfterPesewas,
                                        requiredBondPesewas,
                                        serviceChargePerDropPesewas: serviceChargePerDrop,
                                        note: entry.note,
                                        createdAt: entry.createdAt,
                                        courierName:
                                          account.fullName || fullName || "Registered Courier",
                                        courierPhone: account.phone || phone || "",
                                        ...(account.email || email
                                          ? { courierEmail: account.email || email }
                                          : {}),
                                        ...(sec?.ghanaCardId || ghanaCardId
                                          ? { ghanaCardId: sec?.ghanaCardId || ghanaCardId }
                                          : {}),
                                        ...(vehicleSummary ? { vehicleLabel: vehicleSummary } : {}),
                                        paymentProvider: "Moolre",
                                      })
                                    }
                                  >
                                    <FileText size={12} /> Receipt
                                  </button>
                                ) : (
                                  <span className="text-xs muted">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
