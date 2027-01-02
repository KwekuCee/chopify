import {
  BadgeCheck,
  BellRing,
  Bike,
  Check,
  CheckCircle2,
  Headphones,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Radio,
  Search,
  ShieldCheck,
  Store,
  Wallet,
  X,
} from "lucide-react";
import { money } from "@/lib/money";
import {
  getCourierFirstName,
  getCourierOnboardingSteps,
  getDeliveryTimelineStage,
} from "@/lib/courier-dashboard-ui";
import { buildWhatsappActionUrl } from "@/lib/whatsapp";
import type { CourierLivenessStatus } from "@/lib/ops-types";

export function CourierCurvedHeader({
  fullName,
  headingMode = "greeting",
  avatarUrl,
  verified,
  zoneLabel,
  vehicleLabel,
  online,
  togglingOnline,
  canToggleOnline,
  runsUnlocked,
  isSuspended,
  bondPostedPesewas,
  unreadAlertCount,
  searchQuery,
  onSearchChange,
  showSearch,
  onToggleOnline,
  onOpenWallet,
  onOpenAlerts,
  onOpenSupport,
  onOpenProfile,
  activeTabLabel,
}: {
  fullName: string;
  headingMode?: "greeting" | "full_name";
  avatarUrl: string | null;
  verified: boolean;
  zoneLabel: string;
  vehicleLabel: string;
  online: boolean;
  togglingOnline: boolean;
  canToggleOnline: boolean;
  runsUnlocked: boolean;
  isSuspended: boolean;
  bondPostedPesewas: number;
  unreadAlertCount: number;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  showSearch: boolean;
  onToggleOnline: () => void;
  onOpenWallet: () => void;
  onOpenAlerts: () => void;
  onOpenSupport: () => void;
  onOpenProfile: () => void;
  activeTabLabel?: string;
}) {
  const cleanFullName = (fullName || "Courier").trim() || "Courier";
  const firstName = getCourierFirstName(cleanFullName);
  const headingText = headingMode === "full_name" ? cleanFullName : `Hello, ${firstName}`;
  const initials = cleanFullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <header className="cg-courier-curved-header" aria-label="Courier header">
      <div className="cg-courier-header-top">
        <button
          type="button"
          className="cg-courier-identity-btn"
          onClick={onOpenProfile}
          aria-label="Open courier profile"
        >
          <span className="cg-courier-avatar-ring">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={cleanFullName}
                referrerPolicy="no-referrer"
                className="h-full w-full rounded-full object-cover"
              />
            ) : (
              <span className="cg-courier-avatar-initials">{initials || "CR"}</span>
            )}
            {verified && (
              <span className="cg-courier-avatar-badge" aria-label="Verified courier">
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </span>
          <span className="min-w-0 text-left">
            <span className="cg-courier-kicker">
              {activeTabLabel || "Chopify Courier"} · {zoneLabel || "Parliament House"}
            </span>
            <strong className="cg-courier-greeting inline-flex max-w-full items-center gap-1.5">
              <span className="truncate">{headingText}</span>
              {verified && (
                <BadgeCheck
                  size={18}
                  className="shrink-0 text-[var(--dashboard-gold)]"
                  aria-label="Verified courier"
                />
              )}
            </strong>
            {vehicleLabel ? (
              <span className="cg-courier-submeta capitalize">{vehicleLabel}</span>
            ) : null}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="cg-courier-header-icon-btn"
            onClick={onOpenAlerts}
            aria-label="Open dispatch alerts"
          >
            <BellRing size={18} />
            {unreadAlertCount > 0 && (
              <span className="cg-courier-header-badge tabular-nums">
                {unreadAlertCount > 9 ? "9+" : unreadAlertCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className="cg-courier-header-icon-btn"
            onClick={onOpenSupport}
            aria-label="Contact courier support"
          >
            <Headphones size={18} />
          </button>
        </div>
      </div>

      {showSearch && (
        <div className="cg-courier-search-bar">
          <Search size={16} className="shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search order ID, kitchen, or drop point..."
            aria-label="Search delivery runs"
            className="cg-courier-search-input"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      <div className="cg-courier-quick-actions">
        <button
          type="button"
          className={`cg-courier-action-tile ${online && runsUnlocked ? "is-live" : ""}`}
          disabled={togglingOnline || !canToggleOnline}
          onClick={onToggleOnline}
        >
          <span
            className={`cg-courier-action-icon ${
              online && runsUnlocked ? "is-emerald" : "is-crimson"
            }`}
          >
            {online && runsUnlocked ? <Radio size={17} /> : <Bike size={17} />}
          </span>
          <span className="min-w-0 text-left">
            <strong className="block truncate text-[13px] font-bold text-foreground">
              {togglingOnline
                ? "Updating..."
                : isSuspended
                  ? "Suspended"
                  : !runsUnlocked
                    ? "Runs Locked"
                    : online
                      ? "You're Online"
                      : "Go Online"}
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {online && runsUnlocked
                ? "Receiving live drops"
                : runsUnlocked
                  ? "Tap to start shift"
                  : "Finish setup below"}
            </span>
          </span>
        </button>

        <button type="button" className="cg-courier-action-tile" onClick={onOpenWallet}>
          <span className="cg-courier-action-icon is-gold">
            <Wallet size={17} />
          </span>
          <span className="min-w-0 text-left">
            <strong className="block truncate text-[13px] font-bold text-foreground tabular-nums">
              {money(bondPostedPesewas)}
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              Bond &amp; credits
            </span>
          </span>
        </button>
      </div>
    </header>
  );
}

export function CourierVerificationStepper({
  profileCompleted,
  livenessStatus,
  courierStatus,
  bondSatisfied,
  requiredBondPesewas,
  onOpenProfile,
  onOpenWallet,
}: {
  profileCompleted: boolean;
  livenessStatus: CourierLivenessStatus | undefined;
  courierStatus: string | undefined;
  bondSatisfied: boolean;
  requiredBondPesewas: number;
  onOpenProfile: () => void;
  onOpenWallet: () => void;
}) {
  const { allReady, steps, nextAction } = getCourierOnboardingSteps({
    profileCompleted,
    livenessStatus,
    courierStatus,
    bondSatisfied,
  });

  if (allReady) return null;

  // Approved couriers are approved for life — when security bond is low, show only a compact
  // deposit shortcut instead of re-displaying profile/ID/admin approval onboarding steps.
  if (courierStatus === "active" && !bondSatisfied) {
    return (
      <section
        className="cg-courier-stepper-card flex flex-wrap items-center justify-between gap-2.5 !py-3"
        aria-label="Security bond low"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <Wallet size={16} />
          </span>
          <div className="min-w-0">
            <strong className="block text-[13px] font-bold text-foreground">
              Security bond below minimum
            </strong>
            <span className="block text-[11px] text-muted-foreground">
              Deposit bond ({money(requiredBondPesewas)} min) to activate delivery runs.
            </span>
          </div>
        </div>
        <button type="button" className="cg-courier-cta-gold-sm shrink-0" onClick={onOpenWallet}>
          Deposit bond
        </button>
      </section>
    );
  }

  return (
    <section className="cg-courier-stepper-card" aria-label="Courier activation progress">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            {nextAction === "deposit_bond" ? <ShieldCheck size={16} /> : <Lock size={15} />}
          </span>
          <div className="min-w-0">
            <strong className="block text-[13px] font-bold text-foreground">
              {nextAction === "complete_profile"
                ? "Complete your courier profile"
                : nextAction === "await_admin"
                  ? "Awaiting Admin NIA verification & approval"
                  : `Approved! Deposit ${money(requiredBondPesewas)} bond to start`}
            </strong>
            <span className="block text-[11px] text-muted-foreground">
              {nextAction === "complete_profile"
                ? "Submit your Ghana Card ID and vehicle details."
                : nextAction === "await_admin"
                  ? "Admin checks your Ghana Card & contacts you before approval."
                  : "Your account is approved. Post your refundable bond to go online."}
            </span>
          </div>
        </div>
        {nextAction === "complete_profile" && (
          <button type="button" className="cg-courier-cta-sm" onClick={onOpenProfile}>
            Finish setup
          </button>
        )}
        {nextAction === "deposit_bond" && (
          <button type="button" className="cg-courier-cta-gold-sm" onClick={onOpenWallet}>
            Deposit bond
          </button>
        )}
      </div>

      <div className="cg-courier-steps-grid">
        {steps.map((step, index) => (
          <div key={step.id} className={`cg-courier-step is-${step.state}`}>
            <span className="cg-courier-step-dot">
              {step.state === "done" ? <Check size={11} strokeWidth={3} /> : index + 1}
            </span>
            <div className="min-w-0">
              <strong className="block truncate text-[11px] font-bold">{step.label}</strong>
              <span className="block truncate text-[10px] opacity-80">{step.caption}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function CourierRunRouteTrack({
  vendorName,
  dropPoint,
  assignedCourierId,
  liveStatus,
  state,
}: {
  vendorName: string;
  dropPoint: string;
  assignedCourierId: string | null;
  liveStatus: string;
  state: "pending" | "delivered" | "locked" | "noshow";
}) {
  const stage = getDeliveryTimelineStage({ assignedCourierId, liveStatus, state });

  return (
    <div className="cg-courier-route-track" aria-label={`Delivery stage: ${stage.centerTag}`}>
      <div className="cg-courier-route-pill-row">
        <span className={`cg-courier-stage-tag is-${stage.tone}`}>{stage.centerTag}</span>
      </div>
      <div className="cg-courier-route-line-wrap">
        <div className="cg-courier-route-line-bg" />
        <div
          className={`cg-courier-route-line-fill is-${stage.tone}`}
          style={{ width: `${stage.progressPct}%` }}
        />
        <span className="cg-courier-route-node is-start is-done">
          <Check size={9} strokeWidth={3} />
        </span>
        <span
          className={`cg-courier-route-node is-mid ${
            stage.stageIndex >= 1 ? "is-active" : ""
          } ${stage.stageIndex >= 3 ? "is-done" : ""}`}
        />
        <span className={`cg-courier-route-node is-end ${stage.stageIndex >= 3 ? "is-done" : ""}`}>
          {stage.stageIndex >= 3 ? <Check size={9} strokeWidth={3} /> : null}
        </span>
      </div>
      <div className="cg-courier-route-endpoints">
        <span className="inline-flex items-center gap-1 truncate max-w-[44%]">
          <Store size={11} className="shrink-0 text-primary" />
          <span className="truncate">{vendorName}</span>
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground shrink-0">
          to
        </span>
        <span className="inline-flex items-center justify-end gap-1 truncate max-w-[44%]">
          <MapPin size={11} className="shrink-0 text-primary" />
          <span className="truncate">{dropPoint}</span>
        </span>
      </div>
    </div>
  );
}

export function CourierMiniRouteMap({
  vendorName,
  vendorAddress,
  dropPoint,
  customerName,
  customerPhone,
  mapsUrl,
  kitchenMapsUrl,
  isDelivered,
}: {
  vendorName: string;
  vendorAddress: string;
  dropPoint: string;
  customerName: string;
  customerPhone?: string;
  mapsUrl: string;
  kitchenMapsUrl: string;
  isDelivered: boolean;
}) {
  const customerInitials = (customerName || "C")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="cg-courier-map-sheet">
      <div className="cg-courier-map-canvas" aria-hidden="true">
        <svg viewBox="0 0 360 112" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <rect width="360" height="112" fill="var(--map-canvas)" />
          <g stroke="var(--map-road)" strokeWidth="6" strokeLinecap="round" fill="none">
            <path d="M-10 26 L370 18" />
            <path d="M-10 74 L370 86" />
            <path d="M78 -10 L66 122" />
            <path d="M188 -10 L204 122" />
            <path d="M294 -10 L282 122" />
          </g>
          <path
            d="M52 28 C110 28, 122 76, 186 72 C240 68, 256 44, 308 58"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="3"
            strokeDasharray="6 5"
            strokeLinecap="round"
          />
          <circle cx="52" cy="28" r="10" fill="var(--primary)" fillOpacity="0.16" />
          <circle cx="52" cy="28" r="5.5" fill="var(--primary)" stroke="#fff" strokeWidth="2" />
          <circle cx="308" cy="58" r="11" fill="var(--dashboard-gold)" fillOpacity="0.28" />
          <circle
            cx="308"
            cy="58"
            r="5.5"
            fill="var(--dashboard-ink-soft)"
            stroke="var(--dashboard-gold)"
            strokeWidth="2.5"
          />
        </svg>
        <div className="cg-courier-map-pin-labels">
          <a href={kitchenMapsUrl} target="_blank" rel="noreferrer" className="cg-courier-map-chip">
            <Store size={11} className="text-primary" />
            <span className="truncate max-w-[130px]">{vendorName}</span>
          </a>
          <a href={mapsUrl} target="_blank" rel="noreferrer" className="cg-courier-map-chip">
            <Navigation size={11} className="text-primary" />
            <span>Open Maps</span>
          </a>
        </div>
      </div>

      <div className="cg-courier-map-split">
        <div className="min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Pickup kitchen
          </span>
          <strong className="block truncate text-xs font-bold text-foreground">{vendorName}</strong>
          <span className="block truncate text-[10.5px] text-muted-foreground">
            {vendorAddress || "Partner kitchen"}
          </span>
        </div>
        <div className="min-w-0 text-right">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Drop-off
          </span>
          <strong className="block truncate text-xs font-bold text-foreground">{dropPoint}</strong>
          <span className="block truncate text-[10.5px] text-muted-foreground">
            {isDelivered ? "Completed drop" : "Parliament / Office drop"}
          </span>
        </div>
      </div>

      <div className="cg-courier-customer-bar">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="cg-courier-customer-avatar">{customerInitials || "CU"}</span>
          <div className="min-w-0">
            <strong className="block truncate text-xs font-bold text-white">
              {customerName || "Customer"}
            </strong>
            <span className="block truncate text-[10.5px] text-white/75 tabular-nums">
              {customerPhone || "Contact in order"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {customerPhone && (
            <>
              <a
                href={`tel:${customerPhone}`}
                className="cg-courier-bar-btn is-white"
                aria-label={`Call ${customerName}`}
                title={`Call ${customerName}`}
              >
                <Phone size={15} />
              </a>
              <a
                href={buildWhatsappActionUrl(
                  customerPhone,
                  `Hello ${customerName || "Customer"}, I'm your Chopify dispatch rider heading to ${dropPoint}.`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="cg-courier-bar-btn !bg-[#16a34a] !text-white"
                aria-label={`WhatsApp ${customerName}`}
                title={`Chat on WhatsApp`}
              >
                <MessageCircle size={15} />
              </a>
            </>
          )}
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="cg-courier-bar-btn is-gold"
            aria-label={`Navigate to ${dropPoint}`}
            title="Navigate"
          >
            <Navigation size={15} />
          </a>
        </div>
      </div>
    </div>
  );
}

export function CourierStatusDot({ live }: { live: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold">
      <CheckCircle2 size={13} className={live ? "text-emerald-600" : "text-muted-foreground"} />
      {live ? "Live" : "Paused"}
    </span>
  );
}
