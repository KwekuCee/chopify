import { useState } from "react";
import {
  Bike,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Copy,
  KeyRound,
  MapPin,
  MessageCircle,
  Navigation,
  PackageCheck,
  Phone,
  QrCode,
  ShieldCheck,
  Star,
  Store,
  Utensils,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PILOT_SITE, resolveDishImage, vendorImage, type MenuItem } from "@/lib/catalog";
import { customerFoodPayablePesewas, isSafeDeliveryProofUrl, money } from "@/lib/money";
import { buildSupportWhatsappUrl, SUPPORT_WHATSAPP_DISPLAY } from "@/lib/whatsapp";
import type {
  ConnectedOrder,
  CustomQuoteBreakdownItem,
  DeliveryProofMethod,
  OrderPaymentProvider,
} from "@/lib/ops-types";
import { toast } from "sonner";

export type TrackingOrderView = {
  id: string;
  orderNumber: string;
  vendorId: string;
  vendorName: string;
  customerName?: string;
  items: Array<{ id: string; name: string; quantity: number; price_pesewas: number }>;
  foodTotalPesewas: number;
  discountPesewas?: number | undefined;
  referralCreditUsedPesewas?: number | undefined;
  deliveryFeePesewas: number;
  paymentMode: string;
  paymentProvider?: OrderPaymentProvider | undefined;
  momoConfirmed?: boolean | undefined;
  korapayReference?: string | undefined;
  korapayPaidAt?: string | undefined;
  momoPaymentReference?: string | undefined;
  notes?: string;
  dropPoint: string;
  handoverCode: string;
  status: string;
  createdAt: string;
  updatedAt?: string | undefined;
  deliveryType?: "handover_point" | "office" | undefined;
  deliveryWindow?: "break" | "outside_break" | undefined;
  requestedDeliveryTime?: string | undefined;
  assignedCourierId?: string | null | undefined;
  assignedCourierName?: string | null | undefined;
  assignedCourierPhone?: string | null | undefined;
  assignedCourierPhotoUrl?: string | null | undefined;
  assignedCourierRating?: number | null | undefined;
  assignedCourierRatingCount?: number | undefined;
  assignedCourierVerified?: boolean | undefined;
  deliveryProofMethod?: DeliveryProofMethod | null | undefined;
  deliveryProofPhotoUrl?: string | null | undefined;
  deliveryProofNote?: string | undefined;
  courierRating?: number | null | undefined;
  courierRatingComment?: string | undefined;
  vendorRating?: number | null | undefined;
  vendorRatingComment?: string | undefined;
  dishRatings?: Record<string, number> | undefined;
  isCustomOrder?: boolean | undefined;
  customOrderBudgetPesewas?: number | undefined;
  customQuotePesewas?: number | undefined;
  customQuoteBreakdown?: CustomQuoteBreakdownItem[] | undefined;
  customQuoteNote?: string | undefined;
  customQuoteStatus?: "pending_vendor" | "quoted" | "approved" | "declined" | undefined;
};

export type TrackingStageMeta = {
  step: number;
  percent: number;
  shortLabel: string;
  statusTitle: string;
  badgeTone: "active" | "transit" | "arrived" | "done" | "cancelled";
};

export const TRACKING_STAGES = [
  { key: "ordered", label: "Placed" },
  { key: "accepted", label: "Accepted" },
  { key: "ready", label: "Ready" },
  { key: "transit", label: "On the way" },
  { key: "delivered", label: "Delivered" },
] as const;

export function getTrackingMeta(status: string): TrackingStageMeta {
  switch (status) {
    case "delivered":
      return {
        step: 4,
        percent: 100,
        shortLabel: "Delivered",
        statusTitle: "Delivered & handed over",
        badgeTone: "done",
      };
    case "at_gate":
      return {
        step: 3,
        percent: 90,
        shortLabel: "At drop",
        statusTitle: "Courier arrived at drop point",
        badgeTone: "arrived",
      };
    case "picked_up":
      return {
        step: 3,
        percent: 75,
        shortLabel: "On the way",
        statusTitle: "Picked up · En route to you",
        badgeTone: "transit",
      };
    case "ready":
      return {
        step: 2,
        percent: 50,
        shortLabel: "Ready",
        statusTitle: "Packed & waiting for courier",
        badgeTone: "active",
      };
    case "accepted":
    case "preparing":
      return {
        step: 1,
        percent: 25,
        shortLabel: status === "accepted" ? "Accepted" : "Cooking",
        statusTitle: status === "accepted" ? "Accepted by kitchen" : "Kitchen cooking fresh",
        badgeTone: "active",
      };
    case "cancelled":
    case "locked":
      return {
        step: 0,
        percent: 0,
        shortLabel: status === "locked" ? "Locked" : "Cancelled",
        statusTitle: status === "locked" ? "Handover locked · Contact support" : "Order cancelled",
        badgeTone: "cancelled",
      };
    default:
      return {
        step: 0,
        percent: 8,
        shortLabel: status === "awaiting_payment" ? "Awaiting payment" : "Placed",
        statusTitle: status === "awaiting_payment" ? "Awaiting food payment" : "Order received",
        badgeTone: "active",
      };
  }
}

export function ProofOfDeliveryBadge({
  method,
  photoUrl,
  note,
  orderNumber,
  compact = false,
}: {
  method?: DeliveryProofMethod | null | undefined;
  photoUrl?: string | null | undefined;
  note?: string | undefined;
  orderNumber: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!method) return null;

  const safePhotoUrl = photoUrl && isSafeDeliveryProofUrl(photoUrl) ? photoUrl : null;

  if (method === "pin") {
    return (
      <span className="cg-proof-pill tone-pin">
        <KeyRound size={12} aria-hidden="true" />
        PIN verified
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="cg-proof-pill tone-photo">
        <Camera size={12} aria-hidden="true" />
        Photo proof
      </span>
      {safePhotoUrl && !compact && (
        <>
          <button
            type="button"
            className="cg-proof-thumb"
            onClick={() => setOpen(true)}
            aria-label={`View delivery proof photo for order ${orderNumber}`}
          >
            <img
              src={safePhotoUrl}
              alt={`Delivery proof for ${orderNumber}`}
              referrerPolicy="no-referrer"
            />
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-w-lg">
              <DialogTitle>Delivery proof · #{orderNumber}</DialogTitle>
              <DialogDescription>
                {note?.trim()
                  ? note.trim()
                  : "Photo captured by your courier at handover instead of a 4-digit PIN."}
              </DialogDescription>
              <div className="overflow-hidden rounded-xl border border-border bg-muted/30">
                <img
                  src={safePhotoUrl}
                  alt={`Delivery proof photo for order ${orderNumber}`}
                  className="max-h-[65vh] w-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              {note?.trim() && (
                <p className="text-xs text-muted-foreground">Courier note: “{note.trim()}”</p>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}
    </span>
  );
}

function formatShortTime(iso: string, offsetMinutes = 0): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Today";
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  return shifted.toLocaleTimeString("en-GH", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function shortPlaceName(place: string): string {
  const trimmed = (place || PILOT_SITE).trim();
  const [firstPart] = trimmed.split("·");
  const candidate = (firstPart ?? trimmed).trim();
  return candidate.length > 22 ? `${candidate.slice(0, 20)}…` : candidate;
}

export function resolveOrderThumb(
  order: TrackingOrderView,
  catalogItems?: MenuItem[],
): string | null {
  const firstItemId = order.items[0]?.id;
  const matchedItem = catalogItems?.find((item) => item.id === firstItemId);
  if (matchedItem?.image_key) {
    return resolveDishImage(matchedItem.image_key);
  }
  return order.vendorId ? (vendorImage(order.vendorId) ?? null) : null;
}

export function buildTrackingTimeline(order: TrackingOrderView) {
  const status = order.status;
  const isCancelled = status === "cancelled" || status === "locked";
  const courierLabel = order.assignedCourierName || "Chopify dispatch courier";
  const baseDate = formatShortDate(order.createdAt);

  const steps: Array<{
    key: string;
    time: string;
    date: string;
    text: string;
    done: boolean;
  }> = [
    {
      key: "placed",
      time: formatShortTime(order.createdAt, 0),
      date: baseDate,
      text: `Order placed with ${order.vendorName} (${
        order.paymentProvider === "korapay"
          ? order.momoConfirmed
            ? "Moolre verified"
            : "Moolre food checkout"
          : order.paymentMode === "momo"
            ? "MoMo to kitchen"
            : "Cash on delivery"
      }).`,
      done: true,
    },
  ];

  if (isCancelled) {
    steps.push({
      key: "cancelled",
      time: formatShortTime(order.updatedAt || order.createdAt, 2),
      date: formatShortDate(order.updatedAt || order.createdAt),
      text:
        status === "locked"
          ? "Handover locked after multiple invalid code attempts. Contact support."
          : "Order was cancelled before dispatch.",
      done: true,
    });
    return steps;
  }

  const reachedKitchen = [
    "accepted",
    "preparing",
    "ready",
    "picked_up",
    "at_gate",
    "delivered",
  ].includes(status);
  const reachedReady = ["ready", "picked_up", "at_gate", "delivered"].includes(status);
  const reachedPickedUp = ["picked_up", "at_gate", "delivered"].includes(status);
  const reachedAtGate = ["at_gate", "delivered"].includes(status);
  const reachedDelivered = status === "delivered";

  steps.push({
    key: "kitchen",
    time: reachedKitchen ? formatShortTime(order.createdAt, 6) : "Pending",
    date: reachedKitchen ? baseDate : "Next step",
    text: reachedReady
      ? `${order.vendorName} finished cooking & sealed your lunch pack.`
      : reachedKitchen
        ? `${order.vendorName} accepted your order and started cooking.`
        : `Waiting for ${order.vendorName} to confirm your lunch order.`,
    done: reachedKitchen,
  });

  steps.push({
    key: "pickup",
    time: reachedPickedUp ? formatShortTime(order.updatedAt || order.createdAt, 18) : "Pending",
    date: reachedPickedUp ? formatShortDate(order.updatedAt || order.createdAt) : "Next step",
    text: reachedPickedUp
      ? `${courierLabel} picked up your package and is heading to ${order.dropPoint}.`
      : `Courier will collect your order from ${order.vendorName} once packed.`,
    done: reachedPickedUp,
  });

  steps.push({
    key: "arrival",
    time: reachedAtGate ? formatShortTime(order.updatedAt || order.createdAt, 26) : "Pending",
    date: reachedAtGate ? formatShortDate(order.updatedAt || order.createdAt) : "Est. handover",
    text: reachedDelivered
      ? order.deliveryProofMethod === "photo"
        ? `Package delivered at ${order.dropPoint}. Delivery photo proof recorded.`
        : `Package delivered at ${order.dropPoint}. Handover code ${order.handoverCode} verified.`
      : reachedAtGate
        ? `${courierLabel} arrived at ${order.dropPoint}. Show code ${order.handoverCode}.`
        : `Scheduled handover at ${order.dropPoint} (${order.requestedDeliveryTime || "12:30 PM"}).`,
    done: reachedAtGate,
  });

  return steps;
}

export function ActiveDeliveryCard({
  order,
  catalogItems,
  selected = false,
  onSelect,
}: {
  order: TrackingOrderView;
  catalogItems?: MenuItem[] | undefined;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const meta = getTrackingMeta(order.status);
  const thumb = resolveOrderThumb(order, catalogItems);
  const itemSummary =
    order.items.length > 0
      ? order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")
      : order.vendorName;
  const markerLeft = `${Math.max(10, Math.min(90, meta.percent || 14))}%`;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`cg-track-card ${selected ? "selected" : ""}`}
    >
      <div className="cg-track-card-top">
        <div className="cg-track-thumb-wrap">
          {thumb ? (
            <img
              src={thumb}
              alt={order.vendorName}
              className="cg-track-thumb"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="cg-track-thumb cg-track-thumb-fallback">
              <Utensils size={18} />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1 text-left">
          <div className="flex items-center justify-between gap-2">
            <span className="cg-track-id tabular-nums">ID: {order.orderNumber}</span>
            <span className={`cg-track-badge tone-${meta.badgeTone}`}>{meta.shortLabel}</span>
          </div>
          <strong className="cg-track-title">{itemSummary}</strong>
          {order.assignedCourierName &&
            (order.assignedCourierRatingCount ?? 0) > 0 &&
            order.assignedCourierRating != null && (
              <span className="courier-rating-inline mt-0.5 text-[11px] tabular-nums">
                <Star size={11} fill="currentColor" />
                {order.assignedCourierRating.toFixed(1)} ({order.assignedCourierRatingCount}) ·{" "}
                {order.assignedCourierName}
              </span>
            )}
        </div>
        <span className="cg-track-pack-badge" aria-hidden="true">
          <PackageCheck size={18} />
        </span>
      </div>

      <div className="cg-route-progress">
        <div className="cg-route-track">
          <span className="cg-route-track-dashed" />
          <span className="cg-route-track-fill" style={{ width: `${meta.percent}%` }} />
          <span className="cg-route-dot start done" />
          <span className="cg-route-pill-marker" style={{ left: markerLeft }}>
            {meta.shortLabel}
          </span>
          <span className={`cg-route-dot end ${order.status === "delivered" ? "done" : ""}`} />
        </div>
        <div className="cg-route-endpoints">
          <span className="truncate">From · {shortPlaceName(order.vendorName)}</span>
          <span className="cg-route-to">To</span>
          <span className="truncate text-right">{shortPlaceName(order.dropPoint)}</span>
        </div>
      </div>
    </button>
  );
}

export function RecentDeliveryCard({
  order,
  catalogItems,
  selected = false,
  onSelect,
}: {
  order: TrackingOrderView;
  catalogItems?: MenuItem[] | undefined;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const meta = getTrackingMeta(order.status);
  const thumb = resolveOrderThumb(order, catalogItems);
  const itemSummary =
    order.items.length > 0
      ? order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")
      : order.vendorName;
  const totalPesewas = customerFoodPayablePesewas(order) + order.deliveryFeePesewas;
  const dateLabel = formatShortDate(order.createdAt);
  const canRateCourier =
    order.status === "delivered" &&
    Boolean(order.assignedCourierId) &&
    order.assignedCourierId !== "admin" &&
    order.courierRating == null;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-expanded={selected}
      className={`cg-recent-card ${selected ? "selected" : ""}`}
    >
      <div className="cg-track-thumb-wrap">
        {thumb ? (
          <img
            src={thumb}
            alt={order.vendorName}
            className="cg-track-thumb"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="cg-track-thumb cg-track-thumb-fallback">
            <Utensils size={18} />
          </span>
        )}
      </div>

      <div className="cg-recent-main min-w-0 flex-1 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <span className="cg-track-id tabular-nums">ID: {order.orderNumber}</span>
          {dateLabel && <span className="text-[11px] text-muted-foreground">{dateLabel}</span>}
          <span className={`cg-track-badge tone-${meta.badgeTone}`}>{meta.shortLabel}</span>
        </div>
        <strong className="cg-recent-title">{itemSummary}</strong>
        <p className="cg-recent-route truncate">
          {order.vendorName} → {order.dropPoint}
        </p>
      </div>

      <div className="cg-recent-meta">
        <strong className="cg-recent-total tabular-nums">{money(totalPesewas)}</strong>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {order.courierRating != null ? (
            <span className="courier-rating-inline text-[11px] tabular-nums">
              <Star size={11} fill="currentColor" />
              Rated {order.courierRating}
            </span>
          ) : canRateCourier ? (
            <span className="cg-track-badge tone-active">Rate courier</span>
          ) : order.assignedCourierName &&
            (order.assignedCourierRatingCount ?? 0) > 0 &&
            order.assignedCourierRating != null ? (
            <span className="courier-rating-inline text-[11px] tabular-nums">
              <Star size={11} fill="currentColor" />
              {order.assignedCourierRating.toFixed(1)} ({order.assignedCourierRatingCount})
            </span>
          ) : null}
        </div>
      </div>

      <span className="cg-recent-chevron" aria-hidden="true">
        <ChevronRight size={17} />
      </span>
    </button>
  );
}

function formatWhatsappDigits(phone: string | null | undefined): string {
  const clean = (phone || "").replace(/\s+/g, "");
  if (!clean) return "";
  return clean.startsWith("0")
    ? `233${clean.slice(1)}`
    : clean.replace(/^\+/, "").replace(/\D/g, "");
}

export function LiveRouteMapView({
  order,
  catalogItems,
}: {
  order: TrackingOrderView;
  catalogItems?: MenuItem[] | undefined;
}) {
  const meta = getTrackingMeta(order.status);
  const thumb = resolveOrderThumb(order, catalogItems);
  const itemSummary =
    order.items.length > 0
      ? order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")
      : order.vendorName;

  // Interpolate courier pin position smoothly along the Accra route curve
  const progressT = Math.max(0.06, Math.min(1, (meta.percent || 14) / 100));
  const pinX = 56 + progressT * 248;
  const pinY =
    progressT < 0.4
      ? 112 + (progressT / 0.4) * 46
      : progressT < 0.72
        ? 158 - ((progressT - 0.4) / 0.32) * 18
        : 140 + ((progressT - 0.72) / 0.28) * 32;

  const courierPhoneClean = (order.assignedCourierPhone || "").replace(/\s+/g, "");
  const whatsappPhone = formatWhatsappDigits(order.assignedCourierPhone);

  return (
    <div className="cg-live-map-shell">
      <div className="cg-map-canvas">
        <div className="cg-map-topbar">
          <span className="cg-map-chip tabular-nums">
            <Navigation size={13} />
            {order.orderNumber} · {meta.statusTitle}
          </span>
          <span className="cg-map-eta tabular-nums">
            <Clock3 size={13} />
            {order.requestedDeliveryTime || "12:30 PM"}
          </span>
        </div>

        {/* Clean Accra Parliament Zone route vector canvas */}
        <svg
          viewBox="0 0 360 250"
          className="cg-map-svg"
          role="img"
          aria-label={`Live route from ${order.vendorName} to ${order.dropPoint}`}
        >
          <rect width="360" height="250" fill="var(--map-canvas)" />
          {/* Urban street blocks */}
          <g fill="var(--map-block)" stroke="var(--map-road)" strokeWidth="1.5">
            <rect x="14" y="24" width="76" height="54" rx="8" />
            <rect x="104" y="18" width="112" height="46" rx="8" />
            <rect x="230" y="22" width="114" height="56" rx="8" />
            <rect x="18" y="92" width="66" height="72" rx="8" />
            <rect x="98" y="78" width="118" height="62" rx="8" />
            <rect x="230" y="92" width="110" height="58" rx="8" />
            <rect x="16" y="176" width="84" height="56" rx="8" />
            <rect x="114" y="154" width="102" height="76" rx="8" />
            <rect x="230" y="164" width="114" height="68" rx="8" />
          </g>
          {/* Main avenues */}
          <g stroke="var(--map-road-major)" strokeWidth="7" strokeLinecap="round" fill="none">
            <path d="M 0 82 L 360 76" />
            <path d="M 92 0 L 92 250" />
            <path d="M 224 0 L 222 250" />
            <path d="M 0 154 L 360 162" />
          </g>
          <text x="118" y="71" className="cg-map-label">
            INDEPENDENCE AVE
          </text>
          <text x="238" y="128" className="cg-map-label-lg">
            PARLIAMENT
          </text>
          <text x="242" y="141" className="cg-map-label-lg">
            PRECINCT
          </text>
          <text x="28" y="198" className="cg-map-label">
            OSU ZONE
          </text>

          {/* Route dashed backdrop + live solid progress */}
          <path
            d="M 56 112 L 154 158 L 244 140 L 304 172"
            fill="none"
            stroke="color-mix(in oklch, var(--primary) 35%, transparent)"
            strokeWidth="4"
            strokeDasharray="6 6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {order.status !== "cancelled" && (
            <path
              d={`M 56 112 ${
                progressT > 0.4 ? "L 154 158" : ""
              } ${progressT > 0.72 ? "L 244 140" : ""} L ${pinX.toFixed(1)} ${pinY.toFixed(1)}`}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Origin pin (Kitchen) */}
          <g transform="translate(56, 112)">
            <circle r="13" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.5" />
            <circle r="4.5" fill="var(--foreground)" />
          </g>

          {/* Destination pin (Parliament Gate / Office) */}
          <g transform="translate(304, 172)">
            <circle r="14" fill="var(--card)" stroke="var(--primary)" strokeWidth="2.5" />
            <circle r="5" fill="var(--primary)" />
          </g>

          {/* Live courier progress pin */}
          {order.status !== "cancelled" && (
            <g transform={`translate(${pinX.toFixed(1)}, ${pinY.toFixed(1)})`}>
              <circle r="16" fill="var(--primary)" opacity="0.18" />
              <circle r="10" fill="var(--primary)" stroke="var(--card)" strokeWidth="2.5" />
              <circle r="3" fill="var(--primary-foreground)" />
            </g>
          )}
        </svg>

        {/* Floating Sender -> Receiver Summary Card */}
        <div className="cg-map-overlay-card">
          <div className="flex items-center gap-3">
            {thumb ? (
              <img
                src={thumb}
                alt={order.vendorName}
                className="cg-track-thumb"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="cg-track-thumb cg-track-thumb-fallback">
                <Utensils size={18} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="cg-track-id tabular-nums">#{order.orderNumber}</span>
                <span className={`cg-track-badge tone-${meta.badgeTone}`}>{meta.shortLabel}</span>
              </div>
              <strong className="cg-track-title">{itemSummary}</strong>
            </div>
          </div>

          <div className="cg-sender-receiver">
            <div>
              <span className="cg-sr-icon">
                <Store size={13} />
              </span>
              <div className="min-w-0">
                <small>Kitchen</small>
                <strong className="truncate">{order.vendorName}</strong>
              </div>
            </div>
            <div>
              <span className="cg-sr-icon end">
                {order.deliveryType === "office" ? <Building2 size={13} /> : <MapPin size={13} />}
              </span>
              <div className="min-w-0">
                <small>Receiver · {order.customerName || "You"}</small>
                <strong className="truncate">{order.dropPoint}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dark Courier Strip */}
      <div className="cg-courier-bar">
        <div className="flex min-w-0 items-center gap-3">
          <div className="cg-avatar-ring-wrap cg-avatar-ring-wrap--dark">
            {order.assignedCourierPhotoUrl ? (
              <img
                src={order.assignedCourierPhotoUrl}
                alt={order.assignedCourierName || "Assigned courier"}
                className="cg-courier-avatar"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="cg-courier-avatar cg-courier-avatar-fallback">
                <Bike size={18} />
              </span>
            )}
            {order.assignedCourierVerified && (
              <span
                className="cg-avatar-verified-badge"
                title="Verified Chopify courier"
                aria-label="Verified courier"
              >
                <Check size={11} strokeWidth={3} />
              </span>
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <strong className="block truncate text-sm text-white">
                {order.assignedCourierName || "Assigning dispatch courier"}
              </strong>
              {order.assignedCourierName &&
                (order.assignedCourierRatingCount ?? 0) > 0 &&
                order.assignedCourierRating != null && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-amber-300 tabular-nums">
                    <Star size={12} fill="currentColor" />
                    {order.assignedCourierRating.toFixed(1)} ({order.assignedCourierRatingCount})
                  </span>
                )}
            </div>
            <span className="block truncate text-xs text-white/75">
              {order.assignedCourierName
                ? order.status === "delivered"
                  ? `Handover verified${order.assignedCourierPhone ? ` · ${order.assignedCourierPhone}` : ""}`
                  : order.status === "at_gate"
                    ? `Waiting at ${shortPlaceName(order.dropPoint)}${order.assignedCourierPhone ? ` · ${order.assignedCourierPhone}` : ""}`
                    : `Accepted your order${order.assignedCourierPhone ? ` · ${order.assignedCourierPhone}` : ""}`
                : "Alert sent to verified nearby couriers"}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {courierPhoneClean ? (
            <a
              href={`tel:${courierPhoneClean}`}
              className="cg-courier-action call"
              aria-label={`Call ${order.assignedCourierName || "courier"}`}
              title={`Call ${order.assignedCourierPhone}`}
            >
              <Phone size={16} />
            </a>
          ) : (
            <span className="cg-courier-action disabled" aria-hidden="true">
              <Phone size={16} />
            </span>
          )}
          <a
            href={
              whatsappPhone
                ? `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(
                    `Hi ${order.assignedCourierName || "Courier"}, checking on Chopify order ${order.orderNumber}.`,
                  )}`
                : buildSupportWhatsappUrl(`Chopify support - ${order.orderNumber}`)
            }
            target="_blank"
            rel="noreferrer"
            className="cg-courier-action message"
            aria-label={
              whatsappPhone
                ? "Message courier on WhatsApp"
                : `Message Chopify WhatsApp support (${SUPPORT_WHATSAPP_DISPLAY})`
            }
            title={
              whatsappPhone
                ? "Message courier on WhatsApp"
                : `WhatsApp Support (${SUPPORT_WHATSAPP_DISPLAY})`
            }
          >
            <MessageCircle size={16} />
          </a>
        </div>
      </div>
    </div>
  );
}

export function DeliveryDetailsPanel({
  order,
  extraActions,
  onClearNotification,
}: {
  order: TrackingOrderView;
  extraActions?: React.ReactNode;
  onClearNotification?: (() => void) | undefined;
}) {
  const meta = getTrackingMeta(order.status);
  const timeline = buildTrackingTimeline(order);
  const totalPesewas = customerFoodPayablePesewas(order) + order.deliveryFeePesewas;
  const itemSummary =
    order.items.length > 0
      ? order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")
      : "Lunch pack";
  const isDelivered = order.status === "delivered";
  const linePercent =
    TRACKING_STAGES.length > 1
      ? Math.min(100, Math.max(0, (meta.step / (TRACKING_STAGES.length - 1)) * 100))
      : 0;
  const courierPhoneClean = (order.assignedCourierPhone || "").replace(/\s+/g, "");
  const whatsappPhone = formatWhatsappDigits(order.assignedCourierPhone);

  return (
    <div className="cg-details-panel">
      {/* Header + 5-step connected horizontal progress line */}
      <div className="cg-details-header">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`cg-details-icon ${
                isDelivered
                  ? "!bg-emerald-100 !text-emerald-700 dark:!bg-emerald-950/60 dark:!text-emerald-300"
                  : ""
              }`}
            >
              <PackageCheck size={18} />
            </span>
            <div>
              <span className="block text-[11px] font-medium text-muted-foreground">
                Tracking ID
              </span>
              <div className="flex items-center gap-1.5">
                <strong className="text-base tracking-tight tabular-nums">
                  {order.orderNumber}
                </strong>
                <button
                  type="button"
                  aria-label="Copy order number"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => {
                    void navigator.clipboard?.writeText(order.orderNumber);
                    toast.success(`Copied ${order.orderNumber}`);
                  }}
                >
                  <Copy size={13} />
                </button>
              </div>
            </div>
          </div>
          <span
            className={`cg-track-badge tone-${meta.badgeTone} ${
              isDelivered ? "!bg-emerald-600 !text-white" : ""
            }`}
          >
            {meta.shortLabel}
          </span>
        </div>

        {order.status !== "cancelled" && order.status !== "locked" && (
          <div
            className={`cg-milestone-bar ${isDelivered ? "is-delivered" : ""}`}
            aria-label="Delivery milestone progress"
          >
            <div className="cg-milestone-track" aria-hidden="true">
              <div className="cg-milestone-fill" style={{ width: `${linePercent}%` }} />
            </div>
            {TRACKING_STAGES.map((stage, idx) => {
              const reached = idx <= meta.step;
              const current = idx === meta.step;
              return (
                <div
                  key={stage.key}
                  className={`cg-milestone-step ${reached ? "done" : ""} ${current ? "current" : ""}`}
                >
                  <span className="cg-milestone-node">
                    {reached ? <Check size={12} strokeWidth={3} /> : null}
                  </span>
                  <small>{stage.label}</small>
                </div>
              );
            })}
          </div>
        )}

        {isDelivered && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3.5 py-2.5 dark:bg-emerald-950/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              <Check size={14} strokeWidth={3} className="shrink-0" />
              <span>Order delivered — you have been Chopified!</span>
            </div>
            {onClearNotification && (
              <button
                type="button"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-white px-3 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-100 dark:hover:bg-emerald-900/60"
                onClick={onClearNotification}
              >
                <Check size={13} strokeWidth={2.5} />
                Clear notification
              </button>
            )}
          </div>
        )}
      </div>

      {/* Arrival Banner & 4-digit handover code */}
      {order.status === "at_gate" ? (
        <div className="at-gate-view my-0">
          {order.assignedCourierPhotoUrl ? (
            <div className="cg-avatar-ring-wrap">
              <img
                src={order.assignedCourierPhotoUrl}
                alt={order.assignedCourierName || "Your courier"}
                className="h-16 w-16 rounded-full object-cover border-2 border-white shadow-sm"
                referrerPolicy="no-referrer"
              />
              {order.assignedCourierVerified && (
                <span
                  className="cg-avatar-verified-badge"
                  title="Verified Chopify courier"
                  aria-label="Verified courier"
                >
                  <Check size={11} strokeWidth={3} />
                </span>
              )}
            </div>
          ) : (
            <QrCode size={46} />
          )}
          <strong>COURIER AT DROP POINT</strong>
          <span>
            Show code <strong className="tabular-nums">{order.handoverCode}</strong> to{" "}
            {order.assignedCourierName || "your courier"}
          </span>
        </div>
      ) : (
        <div className="cg-handover-strip">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={18} className="shrink-0 text-primary" />
            <div>
              <span className="block text-[11px] font-semibold text-muted-foreground">
                4-digit handover code
              </span>
              <span className="block text-xs text-muted-foreground">
                Share only when your courier hands over your meal
              </span>
            </div>
          </div>
          <strong className="cg-handover-digits tabular-nums">{order.handoverCode}</strong>
        </div>
      )}

      {/* Key-value Delivery Details card (Image 2 style) */}
      <div className="cg-kv-card">
        <div className="cg-kv-head">
          <Bike size={15} className="text-primary" />
          <span>Delivery details</span>
        </div>
        <dl className="cg-kv-list">
          <div>
            <dt>Kitchen</dt>
            <dd>{order.vendorName}</dd>
          </div>
          {order.assignedCourierName && (
            <div>
              <dt>Courier</dt>
              <dd className="flex flex-col items-end gap-1">
                <div className="inline-flex items-center justify-end gap-1.5">
                  <span>{order.assignedCourierName}</span>
                  {(order.assignedCourierRatingCount ?? 0) > 0 &&
                  order.assignedCourierRating != null ? (
                    <span className="courier-rating-inline tabular-nums">
                      <Star size={11} fill="currentColor" />
                      {order.assignedCourierRating.toFixed(1)} ({order.assignedCourierRatingCount})
                    </span>
                  ) : (
                    <span className="text-[11px] font-normal text-muted-foreground">
                      Verified rider
                    </span>
                  )}
                </div>
                {(courierPhoneClean || whatsappPhone) && (
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {courierPhoneClean && (
                      <a
                        href={`tel:${courierPhoneClean}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
                      >
                        <Phone size={11} />
                        {order.assignedCourierPhone}
                      </a>
                    )}
                    {whatsappPhone && (
                      <a
                        href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(
                          `Hi ${order.assignedCourierName}, checking on Chopify order ${order.orderNumber}.`,
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        <MessageCircle size={11} />
                        WhatsApp
                      </a>
                    )}
                  </div>
                )}
              </dd>
            </div>
          )}
          <div>
            <dt>Drop point</dt>
            <dd>{order.dropPoint || PILOT_SITE}</dd>
          </div>
          <div>
            <dt>Window</dt>
            <dd>
              {order.deliveryWindow === "outside_break"
                ? `${order.requestedDeliveryTime || "Outside break"} (Outside break)`
                : `${order.requestedDeliveryTime || "12:30 PM"} lunch break`}
            </dd>
          </div>
          <div>
            <dt>Items</dt>
            <dd>{itemSummary}</dd>
          </div>
          <div>
            <dt>Total</dt>
            <dd className="tabular-nums">
              {money(totalPesewas)} (
              {order.paymentProvider === "korapay"
                ? order.momoConfirmed
                  ? "Moolre verified + cash delivery"
                  : "Moolre pending + cash delivery"
                : order.paymentMode === "momo"
                  ? "MoMo + cash delivery"
                  : "Cash at delivery"}
              )
            </dd>
          </div>
          {order.status === "delivered" && order.deliveryProofMethod && (
            <div>
              <dt>Proof of delivery</dt>
              <dd className="flex flex-col items-end gap-1">
                <ProofOfDeliveryBadge
                  method={order.deliveryProofMethod}
                  photoUrl={order.deliveryProofPhotoUrl}
                  note={order.deliveryProofNote}
                  orderNumber={order.orderNumber}
                />
                {order.deliveryProofNote?.trim() && order.deliveryProofMethod === "photo" && (
                  <span className="text-[11px] font-normal text-muted-foreground">
                    “{order.deliveryProofNote.trim()}”
                  </span>
                )}
              </dd>
            </div>
          )}
          {order.customQuoteBreakdown && order.customQuoteBreakdown.length > 0 && (
            <div>
              <dt>Itemized kitchen price</dt>
              <dd className="space-y-0.5 text-right">
                {order.customQuoteBreakdown.map((item, idx) => (
                  <div key={`${item.name}-${idx}`} className="text-xs tabular-nums">
                    {item.name}: <strong>{money(item.pricePesewas)}</strong>
                  </div>
                ))}
              </dd>
            </div>
          )}
          {order.notes && (
            <div>
              <dt>Kitchen note</dt>
              <dd>“{order.notes}”</dd>
            </div>
          )}
        </dl>
      </div>

      {/* Vertical Timestamped Activity Feed (Image 2 style) */}
      <div className="cg-timeline-card">
        {timeline.map((entry, index) => (
          <div
            key={entry.key}
            className={`cg-timeline-row ${entry.done ? "done" : ""} ${
              index === timeline.length - 1 ? "last" : ""
            }`}
          >
            <div className="cg-timeline-time">
              <strong className="tabular-nums">{entry.time}</strong>
              <span>{entry.date}</span>
            </div>
            <div className="cg-timeline-rail" aria-hidden="true">
              <span className="cg-timeline-dot">
                {entry.done ? <CheckCircle2 size={14} /> : <Clock3 size={12} />}
              </span>
              {index < timeline.length - 1 && <span className="cg-timeline-line" />}
            </div>
            <p className="cg-timeline-text">{entry.text}</p>
          </div>
        ))}
      </div>

      {extraActions && <div className="space-y-3">{extraActions}</div>}
    </div>
  );
}

export function connectedToTrackingOrder(order: ConnectedOrder): TrackingOrderView {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    vendorId: order.vendorId,
    vendorName: order.vendorName,
    customerName: order.customerName,
    items: order.items,
    foodTotalPesewas: order.foodTotalPesewas,
    deliveryFeePesewas: order.deliveryFeePesewas,
    paymentMode: order.paymentMode,
    paymentProvider: order.paymentProvider,
    momoConfirmed: order.momoConfirmed,
    korapayReference: order.korapayReference,
    korapayPaidAt: order.korapayPaidAt,
    momoPaymentReference: order.momoPaymentReference,
    notes: order.notes,
    dropPoint: order.dropPoint,
    handoverCode: order.handoverCode,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    deliveryType: order.deliveryType,
    deliveryWindow: order.deliveryWindow,
    requestedDeliveryTime: order.requestedDeliveryTime,
    assignedCourierId: order.assignedCourierId,
    assignedCourierName: order.assignedCourierName,
    assignedCourierPhone: order.assignedCourierPhone,
    assignedCourierPhotoUrl: order.assignedCourierPhotoUrl,
    assignedCourierRating: order.assignedCourierRating,
    assignedCourierRatingCount: order.assignedCourierRatingCount,
    assignedCourierVerified: order.assignedCourierVerified,
    deliveryProofMethod: order.deliveryProofMethod,
    deliveryProofPhotoUrl: order.deliveryProofPhotoUrl,
    deliveryProofNote: order.deliveryProofNote,
    courierRating: order.courierRating,
    courierRatingComment: order.courierRatingComment,
    vendorRating: order.vendorRating,
    vendorRatingComment: order.vendorRatingComment,
    dishRatings: order.dishRatings,
    isCustomOrder: order.isCustomOrder,
    customOrderBudgetPesewas: order.customOrderBudgetPesewas,
    customQuotePesewas: order.customQuotePesewas,
    customQuoteBreakdown: order.customQuoteBreakdown,
    customQuoteNote: order.customQuoteNote,
    customQuoteStatus: order.customQuoteStatus,
  };
}
