import type { DispatchTier, TwoTierHandoffStage } from "@/lib/two-tier-dispatch";
export type LatLngLiteral = { lat: number; lng: number };

export const GMP_LIBRARIES: string[] = ["places", "marker", "routes"];
export const ACCRA_DEFAULT_KITCHEN: LatLngLiteral = { lat: 5.5602, lng: -0.1818 }; // Osu / Oxford St, Accra
export const ACCRA_DEFAULT_DROP: LatLngLiteral = { lat: 5.5561, lng: -0.1969 }; // Parliament House, Accra

export type TrackingLegResolution = {
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  headingToKitchen: boolean;
  travelMode: "TWO_WHEELER" | "WALKING";
  legLabel: string;
  subLabel: string;
};

/** Validates that coordinates are finite, within WGS-84 bounds, and not the null-island (0,0) placeholder. */
export function isValidCoord(lat: unknown, lng: unknown): lat is number {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

export function toValidLatLng(
  lat: number | null | undefined,
  lng: number | null | undefined,
): LatLngLiteral | null {
  return isValidCoord(lat, lng) ? { lat, lng: lng as number } : null;
}

/** Great-circle distance in meters between two WGS-84 coordinates. */
export function haversineMeters(a: LatLngLiteral, b: LatLngLiteral): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Throttles courier live GPS broadcasts so we stay responsive while moving
 * without hammering the server when the rider is stationary.
 */
export function shouldBroadcastCourierGps(params: {
  lastSentCoords: LatLngLiteral | null;
  lastSentAtMs: number;
  nextCoords: LatLngLiteral;
  nowMs: number;
  minIntervalMs?: number;
  minDistanceMeters?: number;
  maxIdleIntervalMs?: number;
}): boolean {
  const minIntervalMs = params.minIntervalMs ?? 1_500;
  const minDistanceMeters = params.minDistanceMeters ?? 5;
  const maxIdleIntervalMs = params.maxIdleIntervalMs ?? 10_000;

  if (!params.lastSentCoords || params.lastSentAtMs <= 0) return true;
  const elapsed = params.nowMs - params.lastSentAtMs;
  if (elapsed >= maxIdleIntervalMs) return true;
  if (elapsed < minIntervalMs) return false;

  const movedMeters = haversineMeters(params.lastSentCoords, params.nextCoords);
  return movedMeters >= minDistanceMeters;
}

/** Computes compass bearing in degrees [0, 360) from point A to point B for directional rider icon rotation. */
export function computeBearingDegrees(from: LatLngLiteral, to: LatLngLiteral): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Linearly interpolates between two coordinates for smooth marker glide between 1-2s GPS updates. */
export function interpolateLatLng(
  from: LatLngLiteral,
  to: LatLngLiteral,
  progress: number,
): LatLngLiteral {
  const t = Math.max(0, Math.min(1, progress));
  return {
    lat: from.lat + (to.lat - from.lat) * t,
    lng: from.lng + (to.lng - from.lng) * t,
  };
}

export type PrepCountdownState = {
  active: boolean;
  totalMinutes: number;
  remainingSeconds: number;
  remainingMinutes: number;
  remainingSecondsPart: number;
  remainingLabel: string;
  progressPercent: number;
  isReadyDue: boolean;
};

/** Computes live kitchen preparation countdown once an order is marked preparing based on vendor prepMinutes. */
export function computePrepCountdown(params: {
  status: string;
  createdAt: string;
  updatedAt?: string | null | undefined;
  prepMinutes?: number | null | undefined;
  nowMs?: number;
}): PrepCountdownState {
  const totalMinutes =
    typeof params.prepMinutes === "number" &&
    Number.isFinite(params.prepMinutes) &&
    params.prepMinutes >= 5
      ? Math.min(120, Math.round(params.prepMinutes))
      : 25;
  if (params.status !== "preparing") {
    return {
      active: false,
      totalMinutes,
      remainingSeconds: 0,
      remainingMinutes: 0,
      remainingSecondsPart: 0,
      remainingLabel: "00:00",
      progressPercent:
        params.status === "ready" ||
        params.status === "picked_up" ||
        params.status === "at_gate" ||
        params.status === "delivered"
          ? 100
          : 0,
      isReadyDue: false,
    };
  }
  const nowMs = params.nowMs ?? Date.now();
  const anchorIso = params.updatedAt || params.createdAt;
  const startMs = Date.parse(anchorIso);
  const safeStartMs = Number.isFinite(startMs) ? startMs : nowMs;
  const totalSeconds = totalMinutes * 60;
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - safeStartMs) / 1000));
  const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const remainingLabel = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((elapsedSeconds / totalSeconds) * 100)),
  );

  return {
    active: true,
    totalMinutes,
    remainingSeconds,
    remainingMinutes: mins,
    remainingSecondsPart: secs,
    remainingLabel,
    progressPercent,
    isReadyDue: remainingSeconds === 0,
  };
}

/** Resolves which active delivery leg should be routed and labeled on the customer map. */
export function resolveTrackingRouteLeg(params: {
  status: string;
  dispatchTier?: DispatchTier | undefined;
  handoffStage?: TwoTierHandoffStage | "vendor_to_gate" | undefined;
  kitchenPoint: LatLngLiteral;
  dropPoint: LatLngLiteral;
  gatePoint?: LatLngLiteral | null;
  liveCourierCoords?: LatLngLiteral | null;
  vendorName: string;
  gateName?: string | null;
}): TrackingLegResolution {
  const {
    status,
    dispatchTier,
    handoffStage,
    kitchenPoint,
    dropPoint,
    gatePoint,
    liveCourierCoords,
    vendorName,
    gateName,
  } = params;

  const isTwoTier = dispatchTier === "institutional_two_tier" && Boolean(gatePoint);
  const prePickupStatuses = new Set([
    "placed",
    "awaiting_payment",
    "accepted",
    "preparing",
    "ready",
  ]);
  const headingToKitchen = Boolean(liveCourierCoords) && prePickupStatuses.has(status);

  if (headingToKitchen && liveCourierCoords) {
    return {
      origin: liveCourierCoords,
      destination: kitchenPoint,
      headingToKitchen: true,
      travelMode: "TWO_WHEELER",
      legLabel: "Courier heading to kitchen",
      subLabel: `Picking up from ${vendorName}`,
    };
  }

  if (status === "delivered") {
    return {
      origin: kitchenPoint,
      destination: dropPoint,
      headingToKitchen: false,
      travelMode: "TWO_WHEELER",
      legLabel: "Delivered",
      subLabel: "Handover complete",
    };
  }

  if (isTwoTier && gatePoint) {
    if (handoffStage === "foot_courier_claimed") {
      return {
        origin: liveCourierCoords ?? gatePoint,
        destination: dropPoint,
        headingToKitchen: false,
        travelMode: "WALKING",
        legLabel: "On-foot courier en route",
        subLabel: `Walking from ${gateName || "gate"} to your office`,
      };
    }

    if (handoffStage === "arrived_at_gate" || status === "at_gate") {
      return {
        origin: liveCourierCoords ?? gatePoint,
        destination: dropPoint,
        headingToKitchen: false,
        travelMode: "WALKING",
        legLabel: `Arrived at ${gateName || "gate"}`,
        subLabel: "Ready for handover",
      };
    }

    return {
      origin: liveCourierCoords ?? kitchenPoint,
      destination: gatePoint,
      headingToKitchen: false,
      travelMode: "TWO_WHEELER",
      legLabel: status === "picked_up" ? "Rider heading to gate" : "Planned route to gate",
      subLabel: gateName ? `Heading to ${gateName}` : "Two-tier gate delivery",
    };
  }

  if (status === "at_gate") {
    return {
      origin: liveCourierCoords ?? kitchenPoint,
      destination: dropPoint,
      headingToKitchen: false,
      travelMode: "TWO_WHEELER",
      legLabel: "Courier arrived",
      subLabel: "At your delivery point",
    };
  }

  if (status === "picked_up") {
    return {
      origin: liveCourierCoords ?? kitchenPoint,
      destination: dropPoint,
      headingToKitchen: false,
      travelMode: "TWO_WHEELER",
      legLabel: liveCourierCoords ? "Live · On the way" : "On the way to you",
      subLabel: `From ${vendorName}`,
    };
  }

  return {
    origin: kitchenPoint,
    destination: dropPoint,
    headingToKitchen: false,
    travelMode: "TWO_WHEELER",
    legLabel: "Planned route",
    subLabel: `${vendorName} to your drop pin`,
  };
}

/** Formats courier GPS timestamp freshness for customer visibility. */
export function formatGpsFreshness(
  updatedAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): { label: string; isLive: boolean } {
  if (!updatedAtIso) {
    return { label: "Waiting for live GPS", isLive: false };
  }
  const ts = Date.parse(updatedAtIso);
  if (!Number.isFinite(ts)) {
    return { label: "Waiting for live GPS", isLive: false };
  }
  const diffSec = Math.max(0, Math.round((nowMs - ts) / 1000));
  if (diffSec < 15) return { label: "Live · just now", isLive: true };
  if (diffSec < 60) return { label: `Live · ${diffSec}s ago`, isLive: true };
  const diffMin = Math.round(diffSec / 60);
  if (diffMin <= 5) return { label: `Live · ${diffMin}m ago`, isLive: true };
  if (diffMin < 60) return { label: `Last GPS ${diffMin}m ago`, isLive: false };
  return { label: "GPS paused", isLive: false };
}

/** Straight-line fallback ETA/distance estimate while traffic-aware Routes API is loading. */
export function estimateFallbackEta(
  origin: LatLngLiteral,
  destination: LatLngLiteral,
  travelMode: "TWO_WHEELER" | "WALKING" = "TWO_WHEELER",
): { eta: string; distance: string } {
  const rawMeters = haversineMeters(origin, destination);
  const roadMeters = Math.max(50, Math.round(rawMeters * 1.25));
  const speedMetersPerMin = travelMode === "WALKING" ? 75 : 340; // ~4.5 km/h walk, ~20 km/h urban Accra bike
  const mins = Math.max(1, Math.round(roadMeters / speedMetersPerMin));
  const distance = roadMeters < 1000 ? `${roadMeters} m` : `${(roadMeters / 1000).toFixed(1)} km`;
  return { eta: `~${mins} min`, distance };
}

/** Detects genuine Google Maps Platform quota exhaustion without false positives on empty results. */
export function isMapsQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|OverQuotaMapError|QuotaExceededError|\b429\b/i.test(
    msg,
  );
}

/** Builds a clean Google Maps external directions URL using coordinates when available. */
export function buildExternalGoogleMapsUrl(
  destination: LatLngLiteral,
  origin?: LatLngLiteral | null,
): string {
  const params = new URLSearchParams({
    api: "1",
    destination: `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`,
    travelmode: "driving",
  });
  if (origin) {
    params.set("origin", `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export type DistancePricingPresetId = "economy" | "standard" | "express";

export type DistancePricingPreset = {
  id: DistancePricingPresetId;
  label: string;
  tagline: string;
  baseFeePesewas: number;
  perKmPesewas: number;
  minFeePesewas: number;
  maxFeePesewas: number;
};

/**
 * Location/distance-based delivery pricing tiers for Outside Direct runs in Accra (integer pesewas).
 */
export const DISTANCE_PRICING_PRESETS: Record<DistancePricingPresetId, DistancePricingPreset> = {
  economy: {
    id: "economy",
    label: "Economy",
    tagline: "GH¢6 base + GH¢2.50/km (min GH¢10, cap GH¢35)",
    baseFeePesewas: 600,
    perKmPesewas: 250,
    minFeePesewas: 1000,
    maxFeePesewas: 3500,
  },
  standard: {
    id: "standard",
    label: "Standard",
    tagline: "GH¢8 base + GH¢3.50/km (min GH¢12, cap GH¢45)",
    baseFeePesewas: 800,
    perKmPesewas: 350,
    minFeePesewas: 1200,
    maxFeePesewas: 4500,
  },
  express: {
    id: "express",
    label: "Express",
    tagline: "GH¢10 base + GH¢4.50/km (min GH¢15, cap GH¢55)",
    baseFeePesewas: 1000,
    perKmPesewas: 450,
    minFeePesewas: 1500,
    maxFeePesewas: 5500,
  },
};

export const DEFAULT_DISTANCE_PRICING_PRESET_ID: DistancePricingPresetId = "standard";

const ACCRA_ROAD_DISTANCE_FACTOR = 1.28;

export type DistanceDeliveryFeeEstimate = {
  distanceKm: number;
  feePesewas: number;
  preset: DistancePricingPreset;
  breakdownLabel: string;
};

/**
 * Shared client & server distance-based delivery fee calculator (integer pesewas).
 * Applies an Accra road-factor over straight-line Haversine distance when road meters are unavailable,
 * rounds to the nearest 50 pesewas (GH¢0.50), and enforces min/max fee bounds.
 */
export function calculateDistanceDeliveryFeePesewas(args: {
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  presetId?: DistancePricingPresetId;
  roadDistanceMeters?: number | null;
}): DistanceDeliveryFeeEstimate {
  const preset =
    DISTANCE_PRICING_PRESETS[args.presetId ?? DEFAULT_DISTANCE_PRICING_PRESET_ID] ??
    DISTANCE_PRICING_PRESETS.standard;
  const effectiveMeters =
    typeof args.roadDistanceMeters === "number" &&
    Number.isFinite(args.roadDistanceMeters) &&
    args.roadDistanceMeters > 0
      ? args.roadDistanceMeters
      : haversineMeters(args.origin, args.destination) * ACCRA_ROAD_DISTANCE_FACTOR;
  const distanceKm = Math.max(0.3, Math.round((effectiveMeters / 1000) * 10) / 10);
  const rawPesewas = preset.baseFeePesewas + Math.round(distanceKm * preset.perKmPesewas);
  const roundedPesewas = Math.round(rawPesewas / 50) * 50;
  const feePesewas = Math.min(preset.maxFeePesewas, Math.max(preset.minFeePesewas, roundedPesewas));
  const baseCedi = (preset.baseFeePesewas / 100).toFixed(preset.baseFeePesewas % 100 === 0 ? 0 : 2);
  const perKmCedi = (preset.perKmPesewas / 100).toFixed(2);
  return {
    distanceKm,
    feePesewas,
    preset,
    breakdownLabel: `${distanceKm.toFixed(1)} km · GH¢${baseCedi} base + GH¢${perKmCedi}/km`,
  };
}
