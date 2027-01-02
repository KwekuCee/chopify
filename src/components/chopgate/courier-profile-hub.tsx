import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Copy,
  FileText,
  Headphones,
  Laptop,
  LogOut,
  MessageCircle,
  PackageCheck,
  ReceiptText,
  Settings,
  ShieldCheck,
  Upload,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import type { AccountProfile } from "@/lib/auth-types";
import type {
  CourierLivenessStatus,
  CourierSecuritySnapshot,
  DeliveryProofMethod,
} from "@/lib/ops-types";
import { BRAND_NAME } from "@/lib/catalog";
import { isCourierBondEligible, money, type RiderLedgerEntry } from "@/lib/money";
import { isDownloadableBondDepositEntry, type CourierBondReceiptData } from "@/lib/bond-receipt";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import { getCourierOnboardingSteps } from "@/lib/courier-dashboard-ui";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { CourierTierProfileFields } from "@/components/chopgate/courier-two-tier-panels";
import type { CourierTier } from "@/lib/two-tier-dispatch";
import { AccountPasswordPanel } from "@/components/chopgate/account-password-panel";
import { AccountDevicesPanel } from "@/components/chopgate/account-devices-panel";
import { CourierLivenessCheck } from "@/components/chopgate/courier-liveness-check";
import { WebPushCard } from "@/components/chopgate/web-push-controls";

export type CourierProfileSection =
  "hub" | "edit" | "devices" | "verification" | "notifications" | "audits";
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
  courierTier: CourierTier;
  setCourierTier: (tier: CourierTier) => void;
  assignedInstitutionId: string;
  setAssignedInstitutionId: (id: string) => void;
  assignedGateIds: string[];
  setAssignedGateIds: (ids: string[]) => void;
  institutionAccessNote: string;
  setInstitutionAccessNote: (note: string) => void;
  operatingZones: string[];
  setOperatingZones: (zones: string[]) => void;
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
    courierTier,
    setCourierTier,
    assignedInstitutionId,
    setAssignedInstitutionId,
    assignedGateIds,
    setAssignedGateIds,
    institutionAccessNote,
    setInstitutionAccessNote,
    operatingZones,
    setOperatingZones,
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
  const bondSatisfied = isCourierBondEligible(
    sec?.securityBondStatus ?? "unpaid",
    sec?.securityBondPesewas ?? 0,
    requiredBondPesewas,
    serviceChargePerDrop,
  );
  const onboardingProgress = getCourierOnboardingSteps({
    profileCompleted: Boolean(account.profileCompleted),
    livenessStatus,
    courierStatus,
    bondSatisfied,
  });

  const openAudit = (tab: CourierAuditTab) => {
    setAuditTab(tab);
    setSection("audits");
  };

  const displayGhanaCard = sec?.ghanaCardId || ghanaCardId || "";

  if (section === "hub") {
    return (
      <div className="space-y-4">
        {/* Account & Settings */}
        <section aria-label="Manage">
          <h2 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Account &amp; Verification
          </h2>
          <div className="cg-courier-menu-group">
            <button
              type="button"
              onClick={() => setSection("edit")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <Settings size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  Profile &amp; Vehicle
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Photo, vehicle, Ghana Card, MoMo &amp; password
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => setSection("verification")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <ShieldCheck size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <strong className="text-[13px] font-bold text-foreground">
                    Verification &amp; Compliance
                  </strong>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ${
                      courierStatus === "active"
                        ? "bg-emerald-500/15 text-emerald-700"
                        : "bg-secondary text-primary"
                    }`}
                  >
                    {courierStatus === "active" ? "Approved" : courierStatus.replaceAll("_", " ")}
                  </span>
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Ghana Card, NIA review &amp; probation standing
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => setSection("devices")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <Laptop size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  Signed-in Devices
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Active sessions &amp; remote sign-out
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => setSection("notifications")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <Bell size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  Push &amp; Alert Settings
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Browser push &amp; SMS dispatch notifications
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>
          </div>
        </section>

        {/* Audit Logs */}
        <section aria-label="Audit Logs">
          <h2 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Audit Logs &amp; Receipts
          </h2>
          <div className="cg-courier-menu-group">
            <button
              type="button"
              onClick={() => openAudit("credit")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <ReceiptText size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  Credit Audit
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Service charges &amp; balance ledger
                </span>
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-foreground tabular-nums">
                {walletLedger.length}
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => openAudit("orders")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <ClipboardList size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">Order Audit</strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Completed runs, proofs &amp; delivery fees
                </span>
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-foreground tabular-nums">
                {runOrders.length}
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => openAudit("topups")}
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <Wallet size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  Top-ups &amp; Bond Receipts
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Credit deposits &amp; security bond PDFs
                </span>
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-foreground tabular-nums">
                {totalTopupRecords}
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>
          </div>
        </section>

        {/* Support */}
        <section aria-label={`More on ${BRAND_NAME}`}>
          <h2 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Support
          </h2>
          <div className="cg-courier-menu-group">
            <button type="button" onClick={onOpenSupport} className="cg-courier-menu-row">
              <span className="cg-courier-menu-icon">
                <Headphones size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  Contact Dispatch Support
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Bond queries, verification or route issues
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </button>

            <a
              href={buildSupportWhatsappUrl("Hi Chopify Dispatch, I need courier support.")}
              target="_blank"
              rel="noreferrer"
              className="cg-courier-menu-row"
            >
              <span className="cg-courier-menu-icon">
                <MessageCircle size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-foreground">
                  WhatsApp Dispatch
                </strong>
                <span className="block truncate text-[11px] text-muted-foreground">
                  Direct coordinator chat
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
            </a>
          </div>
        </section>

        <button type="button" onClick={() => void onSignOut()} className="cg-courier-signout-btn">
          <LogOut size={16} />
          Sign Out
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setSection("hub")}
        className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-bold text-foreground shadow-xs border border-border transition hover:border-primary/35"
      >
        <ArrowLeft size={14} />
        Back to Profile
      </button>

      {section === "edit" && (
        <section className="cg-courier-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-foreground">
              Profile &amp; Vehicle Details
            </h2>
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[10px] font-bold text-primary">
              EDIT
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-muted/40 p-3.5">
            <div className="cg-avatar-ring-wrap">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-primary/25 bg-card">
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
            hidePasswordFields={Boolean(account.passwordSet || account.socialLoginEnabled)}
          />

          <div className="grid gap-3 md:grid-cols-2">
            <CourierTierProfileFields
              idPrefix="hub-courier"
              courierTier={courierTier}
              setCourierTier={setCourierTier}
              vehicleType={vehicleType}
              setVehicleType={setVehicleType}
              assignedInstitutionId={assignedInstitutionId}
              setAssignedInstitutionId={setAssignedInstitutionId}
              assignedGateIds={assignedGateIds}
              setAssignedGateIds={setAssignedGateIds}
              institutionAccessNote={institutionAccessNote}
              setInstitutionAccessNote={setInstitutionAccessNote}
              operatingZones={operatingZones}
              setOperatingZones={setOperatingZones}
            />
            {courierTier === "outside_rider" && (
              <>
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
              </>
            )}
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

      {section === "edit" && <AccountPasswordPanel />}

      {section === "devices" && <AccountDevicesPanel />}

      {section === "verification" && (
        <section className="cg-courier-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-foreground">
              Verification &amp; Compliance
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                isCourierVerifiedBadge
                  ? "bg-emerald-500/15 text-emerald-700"
                  : "bg-secondary text-primary"
              }`}
            >
              {isCourierVerifiedBadge ? "Verified" : courierStatus.replaceAll("_", " ")}
            </span>
          </div>

          <div className="cg-courier-steps-grid">
            {onboardingProgress.steps.map((step, idx) => (
              <div key={step.id} className={`cg-courier-step is-${step.state}`}>
                <span className="cg-courier-step-dot">
                  {step.state === "done" ? <Check size={11} strokeWidth={3} /> : idx + 1}
                </span>
                <div className="min-w-0">
                  <strong className="block truncate text-[11px] font-bold">{step.label}</strong>
                  <span className="block truncate text-[10px] opacity-80">{step.caption}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="cg-courier-stat-tile">
              <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                Approval
              </span>
              <strong className="mt-0.5 block truncate text-[12px] font-bold text-foreground capitalize">
                {courierStatus === "active" ? "Approved" : courierStatus.replaceAll("_", " ")}
              </strong>
            </div>
            <div className="cg-courier-stat-tile">
              <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                NIA / ID
              </span>
              <strong className="mt-0.5 block truncate text-[12px] font-bold text-foreground capitalize">
                {livenessStatus.replaceAll("_", " ")}
              </strong>
            </div>
            <div className="cg-courier-stat-tile">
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

          <div className="rounded-2xl border border-border bg-muted/40 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                  Ghana Card ID
                </span>
                <strong className="font-mono text-foreground select-all">
                  {displayGhanaCard || "Not set"}
                </strong>
              </div>
              {displayGhanaCard && (
                <button
                  type="button"
                  className="outline-button min-h-[32px] px-2.5 text-[11px]"
                  onClick={() => {
                    void navigator.clipboard?.writeText(displayGhanaCard);
                    toast.success("Ghana Card ID copied");
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
              )}
            </div>
            <div className="border-t border-border/70 pt-2">
              <span className="text-muted-foreground">Vehicle: </span>
              <strong className="capitalize text-foreground">{vehicleSummary || "Not set"}</strong>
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
        <section className="cg-courier-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-foreground">Push &amp; Alert Settings</h2>
            <button type="button" className="cg-courier-cta-sm" onClick={onOpenAlertsTab}>
              Open Alerts
            </button>
          </div>
          <WebPushCard
            isAuthenticated={Boolean(account)}
            roleLabel="ready-for-delivery dispatch alerts"
          />
        </section>
      )}

      {section === "audits" && (
        <section className="space-y-3">
          <div className="cg-courier-card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-foreground">Audit Logs</h2>
                <p className="text-[11px] text-muted-foreground">
                  Balance {money(balancePesewas)} · {runOrders.length} runs
                </p>
              </div>
              <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[10px] font-bold text-primary">
                VERIFIED LEDGER
              </span>
            </div>

            <div className="cg-courier-segmented" role="tablist" aria-label="Audit log views">
              {(
                [
                  { id: "credit" as const, label: "Credit", count: walletLedger.length },
                  { id: "orders" as const, label: "Orders", count: runOrders.length },
                  { id: "topups" as const, label: "Bond & Top-ups", count: totalTopupRecords },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={auditTab === tab.id}
                  onClick={() => setAuditTab(tab.id)}
                  className={`cg-courier-seg-btn ${auditTab === tab.id ? "is-active" : ""}`}
                >
                  <span>{tab.label}</span>
                  <span className="opacity-70 tabular-nums">{tab.count}</span>
                </button>
              ))}
            </div>
          </div>

          {auditTab === "credit" && (
            <div className="space-y-2">
              {walletLedger.length === 0 ? (
                <div className="cg-courier-card py-7 text-center text-xs text-muted-foreground">
                  No credit ledger entries yet.
                </div>
              ) : (
                walletLedger.map((entry) => {
                  const isPositive = entry.amountPesewas >= 0;
                  return (
                    <div key={entry.id} className="cg-courier-audit-row">
                      <span
                        className={`cg-courier-audit-icon ${isPositive ? "is-positive" : "is-debit"}`}
                      >
                        {isPositive ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate text-xs font-bold text-foreground">
                            {entry.reason || entry.type}
                          </strong>
                          <strong
                            className={`shrink-0 text-xs font-extrabold tabular-nums ${
                              isPositive ? "text-emerald-700" : "text-primary"
                            }`}
                          >
                            {isPositive ? "+" : "−"}
                            {money(Math.abs(entry.amountPesewas))}
                          </strong>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className="truncate font-mono">{entry.referenceId}</span>
                          <span className="shrink-0 tabular-nums">
                            Bal {money(entry.balanceAfterPesewas)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {auditTab === "orders" && (
            <div className="space-y-2">
              {runOrders.length === 0 ? (
                <div className="cg-courier-card py-7 text-center text-xs text-muted-foreground">
                  No deliveries logged yet.
                </div>
              ) : (
                runOrders.map((order) => (
                  <div key={order.id} className="cg-courier-audit-row">
                    <span
                      className={`cg-courier-audit-icon ${
                        order.state === "delivered" ? "is-positive" : "is-neutral"
                      }`}
                    >
                      <PackageCheck size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="truncate text-xs font-bold text-foreground tabular-nums">
                          {order.orderNumber} · {order.vendorName}
                        </strong>
                        <strong className="shrink-0 text-xs font-extrabold text-primary tabular-nums">
                          {money(order.deliveryFeePesewas)}
                        </strong>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {order.customerName} · {order.dropPoint}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase">
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-primary">
                          {order.liveStatus.replaceAll("_", " ")}
                        </span>
                        {order.deliveryProofMethod && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                            Proof: {order.deliveryProofMethod}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {auditTab === "topups" && (
            <div className="space-y-3">
              {bondEntries.length > 0 && (
                <div className="space-y-2">
                  <h3 className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Security Bond Ledger ({bondEntries.length})
                  </h3>
                  {bondEntries.map((entry) => {
                    const canDownloadReceipt = isDownloadableBondDepositEntry(entry);
                    const isPositive = entry.amountPesewas >= 0;
                    return (
                      <div key={entry.id} className="cg-courier-audit-row">
                        <span
                          className={`cg-courier-audit-icon ${
                            isPositive ? "is-positive" : "is-debit"
                          }`}
                        >
                          <ShieldCheck size={16} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <strong className="truncate text-xs font-bold text-foreground capitalize">
                              {entry.kind.replaceAll("_", " ")}
                            </strong>
                            <strong
                              className={`shrink-0 text-xs font-extrabold tabular-nums ${
                                isPositive ? "text-emerald-700" : "text-primary"
                              }`}
                            >
                              {isPositive ? "+" : "−"}
                              {money(Math.abs(entry.amountPesewas))}
                            </strong>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span className="truncate font-mono">{entry.reference}</span>
                            <span className="shrink-0 tabular-nums">
                              Held {money(entry.balanceAfterPesewas)}
                            </span>
                          </div>
                          {canDownloadReceipt && (
                            <div className="mt-2">
                              <button
                                type="button"
                                className="outline-button min-h-[30px] px-2.5 text-[11px]"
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
                                    paymentProvider: "Verified Payment",
                                  })
                                }
                              >
                                <FileText size={12} /> Download Receipt PDF
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2">
                <h3 className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Courier Credit Top-ups ({topUpEntries.length})
                </h3>
                {topUpEntries.length === 0 ? (
                  <div className="cg-courier-card py-6 text-center text-xs text-muted-foreground">
                    No credit top-ups recorded yet.
                  </div>
                ) : (
                  topUpEntries.map((entry) => (
                    <div key={entry.id} className="cg-courier-audit-row">
                      <span className="cg-courier-audit-icon is-positive">
                        <Wallet size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate font-mono text-xs font-bold text-foreground">
                            {entry.referenceId}
                          </strong>
                          <strong className="shrink-0 text-xs font-extrabold text-emerald-700 tabular-nums">
                            +{money(Math.abs(entry.amountPesewas))}
                          </strong>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className="truncate">{entry.reason || entry.createdAt}</span>
                          <span className="shrink-0 tabular-nums">
                            Bal {money(entry.balanceAfterPesewas)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
