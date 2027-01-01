import {
  BadgeCheck,
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock3,
  Headphones,
  PauseCircle,
  PlayCircle,
  Search,
  Store,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from "lucide-react";
import { money } from "@/lib/money";

export type VendorCurvedHeaderProps = {
  kitchenTitle: string;
  ownerName?: string | undefined;
  verified: boolean;
  isPending: boolean;
  cuisineLabel?: string | undefined;
  slotLabel?: string | undefined;
  ratingAverage?: number | null | undefined;
  ratingCount?: number | undefined;
  soundEnabled: boolean;
  onToggleSound: () => void;
  togglingKitchen: boolean;
  onToggleKitchen: () => void;
  walletDisplayPesewas: number;
  walletLabel: string;
  pendingOrdersCount: number;
  searchQuery?: string;
  onSearchChange?: (v: string) => void;
  showSearch?: boolean;
  onOpenWallet: () => void;
  onOpenOrders: () => void;
  onOpenSupport: () => void;
  onOpenProfile: () => void;
  activeTabLabel?: string;
};

export function VendorCurvedHeader({
  kitchenTitle,
  ownerName,
  verified,
  isPending,
  cuisineLabel,
  slotLabel,
  ratingAverage,
  ratingCount = 0,
  soundEnabled,
  onToggleSound,
  togglingKitchen,
  onToggleKitchen,
  walletDisplayPesewas,
  walletLabel,
  pendingOrdersCount,
  searchQuery = "",
  onSearchChange,
  showSearch = false,
  onOpenWallet,
  onOpenOrders,
  onOpenSupport,
  onOpenProfile,
  activeTabLabel,
}: VendorCurvedHeaderProps) {
  const cleanTitle = (kitchenTitle || "My Kitchen").trim() || "My Kitchen";
  const initials = cleanTitle
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const submetaParts = [
    cuisineLabel || ownerName || "",
    ratingCount > 0 && ratingAverage != null
      ? `★ ${ratingAverage.toFixed(1)} (${ratingCount})`
      : "",
  ].filter(Boolean);

  return (
    <header className="cg-vendor-curved-header" aria-label="Vendor kitchen header">
      <div className="cg-vendor-header-top">
        <button
          type="button"
          className="cg-vendor-identity-btn"
          onClick={onOpenProfile}
          aria-label="Open kitchen profile"
        >
          <span className="cg-vendor-avatar-ring">
            <span className="cg-vendor-avatar-initials">{initials || "VN"}</span>
            {verified && (
              <span className="cg-vendor-avatar-badge" aria-label="Verified kitchen">
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </span>
          <span className="min-w-0 text-left">
            <span className="cg-vendor-kicker">
              {activeTabLabel || "Chopify Vendor"} · {slotLabel || "Lunch Slot"}
            </span>
            <strong className="cg-vendor-greeting inline-flex max-w-full items-center gap-1.5">
              <span className="truncate">{cleanTitle}</span>
              {verified && (
                <BadgeCheck
                  size={18}
                  className="shrink-0 text-[var(--vendor-yellow)]"
                  aria-label="Verified kitchen"
                />
              )}
            </strong>
            {submetaParts.length > 0 ? (
              <span className="cg-vendor-submeta">{submetaParts.join(" · ")}</span>
            ) : null}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="cg-vendor-header-icon-btn"
            onClick={onOpenOrders}
            aria-label="View live kitchen orders"
            title="Live orders"
          >
            <BellRing size={18} />
            {pendingOrdersCount > 0 && (
              <span className="cg-vendor-header-badge tabular-nums">
                {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`cg-vendor-header-icon-btn ${soundEnabled ? "is-yellow" : ""}`}
            onClick={onToggleSound}
            aria-label={soundEnabled ? "Mute order alarm" : "Enable order alarm"}
            title={soundEnabled ? "Order alarm ON" : "Order alarm Muted"}
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          <button
            type="button"
            className="cg-vendor-header-icon-btn"
            onClick={onOpenSupport}
            aria-label="Contact vendor support"
            title="Support"
          >
            <Headphones size={18} />
          </button>
        </div>
      </div>

      {showSearch && onSearchChange && (
        <div className="cg-vendor-search-bar">
          <Search size={16} className="shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search order #, customer, or drop point..."
            aria-label="Search batch orders"
            className="cg-vendor-search-input"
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

      <div className="cg-vendor-quick-actions">
        <button
          type="button"
          className={`cg-vendor-action-tile ${verified && !isPending ? "is-live" : ""}`}
          disabled={togglingKitchen || isPending}
          onClick={onToggleKitchen}
        >
          <span
            className={`cg-vendor-action-icon ${verified && !isPending ? "is-green" : "is-yellow"}`}
          >
            {togglingKitchen ? (
              <Clock3 size={17} />
            ) : isPending ? (
              <Store size={17} />
            ) : verified ? (
              <PauseCircle size={17} />
            ) : (
              <PlayCircle size={17} />
            )}
          </span>
          <span className="min-w-0 text-left">
            <strong className="block truncate text-[13px] font-bold text-foreground">
              {togglingKitchen
                ? "Updating..."
                : isPending
                  ? "Pending Approval"
                  : verified
                    ? "Kitchen Live"
                    : "Kitchen Paused"}
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {isPending
                ? "Awaiting admin review"
                : verified
                  ? "Tap to pause orders"
                  : "Tap to open kitchen"}
            </span>
          </span>
        </button>

        <button type="button" className="cg-vendor-action-tile" onClick={onOpenWallet}>
          <span className="cg-vendor-action-icon is-yellow">
            <Wallet size={17} />
          </span>
          <span className="min-w-0 text-left">
            <strong className="block truncate text-[13px] font-bold text-foreground tabular-nums">
              {money(walletDisplayPesewas)}
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">{walletLabel}</span>
          </span>
        </button>
      </div>
    </header>
  );
}

export function VendorOrderStageTrack({
  status,
  dropPoint,
}: {
  status: string;
  dropPoint?: string | undefined;
}) {
  const isDelivered = status === "delivered";
  const isReady = status === "ready" || status === "picked_up" || status === "at_gate";
  const isCooking = status === "accepted" || status === "preparing";
  const isRejected = status === "rejected";

  const stageLabel = isDelivered
    ? "Delivered"
    : status === "at_gate"
      ? "At drop"
      : status === "picked_up"
        ? "With courier"
        : status === "ready"
          ? "Ready for pickup"
          : status === "preparing"
            ? "Cooking"
            : status === "accepted"
              ? "Accepted"
              : isRejected
                ? "Rejected"
                : status === "awaiting_payment"
                  ? "Awaiting pay"
                  : "New order";

  const tone = isDelivered
    ? "is-green"
    : isReady
      ? "is-green"
      : isCooking
        ? "is-yellow"
        : isRejected
          ? "is-muted"
          : "is-yellow";

  const progressPct = isDelivered ? 100 : isReady ? 68 : isCooking ? 36 : isRejected ? 0 : 12;
  const stageIndex = isDelivered ? 3 : isReady ? 2 : isCooking ? 1 : 0;

  return (
    <div className="cg-vendor-route-track" aria-label={`Order stage: ${stageLabel}`}>
      <div className="cg-vendor-route-pill-row">
        <span className={`cg-vendor-stage-tag ${tone}`}>{stageLabel}</span>
      </div>
      <div className="cg-vendor-route-line-wrap">
        <div className="cg-vendor-route-line-bg" />
        <div
          className={`cg-vendor-route-line-fill ${isDelivered || isReady ? "is-green" : "is-yellow"}`}
          style={{ width: `${progressPct}%` }}
        />
        <span className={`cg-vendor-route-node is-start ${stageIndex >= 0 ? "is-done" : ""}`}>
          {stageIndex >= 0 ? <Check size={9} strokeWidth={3} /> : null}
        </span>
        <span
          className={`cg-vendor-route-node is-mid ${
            stageIndex === 1 ? "is-active" : ""
          } ${stageIndex >= 2 ? "is-done" : ""}`}
        >
          {stageIndex >= 2 ? <Check size={9} strokeWidth={3} /> : null}
        </span>
        <span
          className={`cg-vendor-route-node is-end ${isDelivered ? "is-done" : ""} ${
            isReady ? "is-active" : ""
          }`}
        >
          {isDelivered ? <Check size={9} strokeWidth={3} /> : null}
        </span>
      </div>
      <div className="cg-vendor-route-endpoints">
        <span className="inline-flex items-center gap-1 truncate max-w-[44%]">
          <ChefHat size={11} className="shrink-0 text-primary" />
          <span className="truncate">Kitchen</span>
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground shrink-0">
          {isDelivered ? "done" : "to"}
        </span>
        <span className="inline-flex items-center justify-end gap-1 truncate max-w-[44%]">
          <CheckCircle2 size={11} className="shrink-0 text-primary" />
          <span className="truncate">{dropPoint || "Drop point"}</span>
        </span>
      </div>
    </div>
  );
}
