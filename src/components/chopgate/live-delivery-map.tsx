import type { DispatchTier, TwoTierHandoffStage } from "@/lib/two-tier-dispatch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import {
  Bike,
  Building2,
  Clock3,
  Crosshair,
  ExternalLink,
  Footprints,
  MapPin,
  Maximize2,
  Phone,
  Radio,
  Store,
} from "lucide-react";
import { SUPPORTED_INSTITUTIONS, getGateById, getInstitutionById } from "@/lib/two-tier-dispatch";
import {
  ACCRA_DEFAULT_DROP,
  ACCRA_DEFAULT_KITCHEN,
  GMP_LIBRARIES,
  buildExternalGoogleMapsUrl,
  estimateFallbackEta,
  formatGpsFreshness,
  isMapsQuotaError,
  resolveTrackingRouteLeg,
  toValidLatLng,
  type LatLngLiteral,
} from "@/lib/live-tracking";

export type LiveMapOrderData = {
  id: string;
  orderNumber: string;
  vendorName: string;
  dropPoint: string;
  status: string;
  dispatchTier?: DispatchTier | undefined;
  institutionId?: string | null | undefined;
  institutionName?: string | undefined;
  gateId?: string | null | undefined;
  gateName?: string | undefined;
  handoffStage?:
    TwoTierHandoffStage | "vendor_to_gate" | undefined;
  assignedCourierName?: string | null | undefined;
  footCourierName?: string | null | undefined;
  footCourierPhone?: string | null | undefined;
  vendorLat?: number | null | undefined;
  vendorLng?: number | null | undefined;
  customerLat?: number | null | undefined;
  customerLng?: number | null | undefined;
  courierLiveLat?: number | null | undefined;
  courierLiveLng?: number | null | undefined;
  courierLocationUpdatedAt?: string | null | undefined;
};

const BRAND_GREEN = "#166534";

type ComputedRouteLike = {
  durationMillis?: number;
  distanceMeters?: number;
  localizedValues?: {
    duration?: string;
    distance?: string;
  };
  viewport?: google.maps.LatLngBounds;
  createPolylines?: (opts?: google.maps.PolylineOptions) => google.maps.Polyline[];
};

type RoutesLibraryShape = {
  Route: {
    computeRoutes: (request: {
      origin: LatLngLiteral;
      destination: LatLngLiteral;
      travelMode: string;
      routingPreference?: string;
      fields: string[];
    }) => Promise<{ routes?: ComputedRouteLike[] }>;
  };
};

function formatDurationFallback(ms?: number): string | null {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return null;
  const mins = Math.max(1, Math.round(ms / 60_000));
  return `${mins} min`;
}

function formatDistanceFallback(meters?: number): string | null {
  if (!meters || !Number.isFinite(meters) || meters <= 0) return null;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function LiveRouteOverlay({
  origin,
  destination,
  travelMode,
  fitTrigger,
  focusPoint,
  focusTrigger,
  onRouteInfo,
}: {
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  travelMode: "TWO_WHEELER" | "WALKING";
  fitTrigger: number;
  focusPoint: LatLngLiteral | null;
  focusTrigger: number;
  onRouteInfo: (info: { eta: string | null; distance: string | null }) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary("routes") as RoutesLibraryShape | null;
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastViewportRef = useRef<google.maps.LatLngBounds | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<{ routes?: ComputedRouteLike[] }>;
  } | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onRouteInfoRef = useRef(onRouteInfo);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onRouteInfoRef.current = onRouteInfo;
  });

  // Round to ~11m grid so micro GPS jitter doesn't spam Routes API on every tick
  const originKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}`;
  const destinationKey = `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;

  // Respond to manual "Fit route" button
  useEffect(() => {
    if (!map || fitTrigger === 0) return;
    if (lastViewportRef.current) {
      map.fitBounds(lastViewportRef.current, 44);
    } else {
      const bounds = new google.maps.LatLngBounds();
      bounds.extend(originRef.current);
      bounds.extend(destinationRef.current);
      map.fitBounds(bounds, 44);
    }
  }, [map, fitTrigger]);

  // Respond to manual "Follow rider" button
  const focusLat = focusPoint?.lat ?? null;
  const focusLng = focusPoint?.lng ?? null;
  useEffect(() => {
    if (!map || focusTrigger === 0 || focusLat == null || focusLng == null) return;
    map.panTo({ lat: focusLat, lng: focusLng });
    map.setZoom(16);
  }, [map, focusTrigger, focusLat, focusLng]);

  useEffect(() => {
    if (!map || !routesLib?.Route?.computeRoutes) return;
    if (originKey === destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      onRouteInfoRef.current({ eta: "Arrived", distance: "0 m" });
      return;
    }

    const requestKey = `${originKey}->${destinationKey}:${travelMode}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;

    const clearPolylines = () => {
      for (const poly of polylinesRef.current) {
        poly.setMap(null);
      }
      polylinesRef.current = [];
    };

    const drawRoute = (route: ComputedRouteLike) => {
      clearPolylines();
      if (typeof route.createPolylines === "function") {
        const lines = route.createPolylines({
          strokeColor: travelMode === "WALKING" ? "#0f766e" : BRAND_GREEN,
          strokeOpacity: 0.92,
          strokeWeight: 5,
        });
        for (const line of lines) {
          line.setMap(map);
        }
        polylinesRef.current = lines;
      }
      if (route.viewport) {
        lastViewportRef.current = route.viewport;
        map.fitBounds(route.viewport, 44);
      }
      onRouteInfoRef.current({
        eta: route.localizedValues?.duration || formatDurationFallback(route.durationMillis),
        distance: route.localizedValues?.distance || formatDistanceFallback(route.distanceMeters),
      });
    };

    const runCompute = (mode: string, withTraffic: boolean) =>
      routesLib.Route.computeRoutes({
        origin: { lat: originRef.current.lat, lng: originRef.current.lng },
        destination: { lat: destinationRef.current.lat, lng: destinationRef.current.lng },
        travelMode: mode,
        ...(withTraffic ? { routingPreference: "TRAFFIC_AWARE" } : {}),
        fields: ["path", "viewport", "distanceMeters", "durationMillis", "localizedValues"],
      });

    const activePromise =
      inFlightRef.current?.key === requestKey
        ? inFlightRef.current.promise
        : (() => {
            const p = runCompute(travelMode, travelMode === "TWO_WHEELER");
            inFlightRef.current = { key: requestKey, promise: p };
            return p;
          })();

    activePromise
      .then((res) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        const route = res?.routes?.[0];
        if (route) drawRoute(route);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        if (isMapsQuotaError(err)) {
          lastFetchedKeyRef.current = requestKey;
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
          return;
        }
        const msg = err instanceof Error ? err.message : String(err ?? "");
        if (travelMode === "TWO_WHEELER" && /TWO_WHEELER|INVALID_ARGUMENT|UNSUPPORTED/i.test(msg)) {
          runCompute("DRIVING", true)
            .then((res2) => {
              if (cancelled) return;
              lastFetchedKeyRef.current = requestKey;
              const route2 = res2?.routes?.[0];
              if (route2) drawRoute(route2);
            })
            .catch((err2: unknown) => {
              if (cancelled) return;
              lastFetchedKeyRef.current = requestKey;
              if (isMapsQuotaError(err2)) {
                window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
              }
            });
        } else {
          lastFetchedKeyRef.current = requestKey;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destinationKey, travelMode]);

  // Clean up polylines on unmount
  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export function LiveDeliveryMap({ order }: { order: LiveMapOrderData }) {
  const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ?? "";
  const mapId =
    import.meta.env["VITE_GOOGLE_MAPS_MAP_ID"]?.trim() ||
    import.meta.env["VITE_GOOGLE_MAP_ID"]?.trim() ||
    import.meta.env["VITE_GOOGLE_MAPS_ID"]?.trim() ||
    "DEMO_MAP_ID";
  const [routeInfo, setRouteInfo] = useState<{ eta: string | null; distance: string | null }>({
    eta: null,
    distance: null,
  });
  const [fitTrigger, setFitTrigger] = useState(0);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Tick every 15s while courier GPS is present so "Live · 15s ago" stays accurate
  useEffect(() => {
    if (!order.courierLocationUpdatedAt || order.status === "delivered") return;
    const id = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [order.courierLocationUpdatedAt, order.status]);

  const institution = getInstitutionById(order.institutionId) ?? SUPPORTED_INSTITUTIONS[0];
  const gate =
    order.dispatchTier === "institutional_two_tier" && institution
      ? (getGateById(institution.id, order.gateId) ?? institution.gates[0] ?? null)
      : null;

  const kitchenPoint: LatLngLiteral = useMemo(
    () => toValidLatLng(order.vendorLat, order.vendorLng) ?? ACCRA_DEFAULT_KITCHEN,
    [order.vendorLat, order.vendorLng],
  );

  const dropPointCoords: LatLngLiteral = useMemo(
    () =>
      toValidLatLng(order.customerLat, order.customerLng) ??
      (gate ? { lat: gate.lat, lng: gate.lng } : ACCRA_DEFAULT_DROP),
    [order.customerLat, order.customerLng, gate],
  );

  const liveCourierCoords: LatLngLiteral | null = useMemo(
    () => toValidLatLng(order.courierLiveLat, order.courierLiveLng),
    [order.courierLiveLat, order.courierLiveLng],
  );

  const leg = useMemo(
    () =>
      resolveTrackingRouteLeg({
        status: order.status,
        dispatchTier: order.dispatchTier,
        handoffStage: order.handoffStage,
        kitchenPoint,
        dropPoint: dropPointCoords,
        gatePoint: gate ? { lat: gate.lat, lng: gate.lng } : null,
        liveCourierCoords,
        vendorName: order.vendorName,
        gateName: order.gateName ?? gate?.name ?? null,
      }),
    [
      order.status,
      order.dispatchTier,
      order.handoffStage,
      kitchenPoint,
      dropPointCoords,
      gate,
      liveCourierCoords,
      order.vendorName,
      order.gateName,
    ],
  );

  const fallbackEstimate = useMemo(
    () => estimateFallbackEta(leg.origin, leg.destination, leg.travelMode),
    [leg.origin, leg.destination, leg.travelMode],
  );

  const displayedEta = routeInfo.eta ?? fallbackEstimate.eta;
  const displayedDistance = routeInfo.distance ?? fallbackEstimate.distance;

  const gpsFreshness = useMemo(
    () => formatGpsFreshness(order.courierLocationUpdatedAt, nowTick),
    [order.courierLocationUpdatedAt, nowTick],
  );

  const defaultCenter: LatLngLiteral = useMemo(
    () => ({
      lat: (leg.origin.lat + leg.destination.lat) / 2,
      lng: (leg.origin.lng + leg.destination.lng) / 2,
    }),
    [leg.origin.lat, leg.origin.lng, leg.destination.lat, leg.destination.lng],
  );

  const handleRouteInfo = useCallback((info: { eta: string | null; distance: string | null }) => {
    setRouteInfo(info);
  }, []);

  const isTwoTier = order.dispatchTier === "institutional_two_tier";
  const externalMapUrl = buildExternalGoogleMapsUrl(
    dropPointCoords,
    liveCourierCoords ?? kitchenPoint,
  );

  return (
    <div className="rounded-xl border border-emerald-900/15 bg-card overflow-hidden shadow-xs">
      {isTwoTier && (
        <div className="grid grid-cols-2 divide-x divide-border border-b border-border bg-emerald-50/40 text-[11px]">
          <div className="px-3 py-2 flex items-center gap-2">
            <Bike size={14} className="shrink-0 text-[#166534]" />
            <div className="min-w-0">
              <span className="block font-bold text-foreground">Leg 1 · Rider</span>
              <span className="block truncate text-muted-foreground">
                {order.handoffStage === "arrived_at_gate"
                  ? `At ${order.gateName || gate?.name || "gate"}`
                  : order.handoffStage === "foot_courier_claimed" ||
                      order.handoffStage === "delivered"
                    ? "Handed off at gate"
                    : order.assignedCourierName || "Dispatching"}
              </span>
            </div>
          </div>
          <div className="px-3 py-2 flex items-center gap-2">
            <Footprints size={14} className="shrink-0 text-amber-700" />
            <div className="min-w-0 flex-1">
              <span className="block font-bold text-foreground">Leg 2 · On-Foot</span>
              <span className="block truncate text-muted-foreground">
                {order.footCourierName
                  ? `${order.footCourierName}${order.status === "delivered" ? " · Delivered" : " · Walking"}`
                  : order.handoffStage === "arrived_at_gate"
                    ? "Alerted at gate"
                    : "Alerts at gate"}
              </span>
            </div>
            {order.footCourierPhone && (
              <a
                href={`tel:${order.footCourierPhone}`}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border text-[#166534] hover:bg-muted"
                aria-label="Call on-foot courier"
              >
                <Phone size={12} />
              </a>
            )}
          </div>
        </div>
      )}

      {apiKey ? (
        <div
          className="relative h-[270px] sm:h-[320px] w-full bg-emerald-50/40"
          data-testid="live-delivery-google-map"
        >
          <APIProvider apiKey={apiKey} libraries={GMP_LIBRARIES} language="en" region="GH">
            <GoogleMap
              mapId={mapId}
              internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
              defaultCenter={defaultCenter}
              defaultZoom={14}
              gestureHandling="cooperative"
              streetViewControl={false}
              mapTypeControl={false}
              fullscreenControl={true}
              className="h-full w-full"
            >
              <LiveRouteOverlay
                origin={leg.origin}
                destination={leg.destination}
                travelMode={leg.travelMode}
                fitTrigger={fitTrigger}
                focusPoint={liveCourierCoords}
                focusTrigger={focusTrigger}
                onRouteInfo={handleRouteInfo}
              />

              {/* Kitchen Marker */}
              <AdvancedMarker
                position={kitchenPoint}
                title={`Kitchen: ${order.vendorName}`}
                zIndex={10}
              >
                <div className="flex items-center gap-1 rounded-full border-2 border-white bg-[#166534] px-2 py-1 text-[10px] font-bold text-white shadow-md">
                  <Store size={11} className="text-[#eab308] shrink-0" />
                  <span className="max-w-[96px] truncate">{order.vendorName}</span>
                </div>
              </AdvancedMarker>

              {/* Institutional Gate Marker */}
              {isTwoTier && gate && (
                <AdvancedMarker
                  position={{ lat: gate.lat, lng: gate.lng }}
                  title={`Gate: ${gate.name}`}
                  zIndex={15}
                >
                  <div className="flex items-center gap-1 rounded-full border-2 border-white bg-[#0f766e] px-2 py-1 text-[10px] font-bold text-white shadow-md">
                    <Building2 size={11} className="shrink-0" />
                    <span className="max-w-[84px] truncate">{gate.name}</span>
                  </div>
                </AdvancedMarker>
              )}

              {/* Live Courier Marker */}
              {liveCourierCoords && order.status !== "delivered" && (
                <AdvancedMarker
                  position={liveCourierCoords}
                  title={`Courier: ${order.assignedCourierName || "Live courier"}`}
                  zIndex={30}
                >
                  <div className="relative flex items-center justify-center">
                    {gpsFreshness.isLive && (
                      <span className="absolute h-10 w-10 rounded-full bg-amber-400/40 animate-ping" />
                    )}
                    <div className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#166534] bg-[#eab308] text-[#142318] shadow-lg">
                      {leg.travelMode === "WALKING" ? (
                        <Footprints size={16} strokeWidth={2.4} />
                      ) : (
                        <Bike size={16} strokeWidth={2.4} />
                      )}
                    </div>
                  </div>
                </AdvancedMarker>
              )}

              {/* Customer Drop Pin Marker */}
              <AdvancedMarker
                position={dropPointCoords}
                title={`Drop: ${order.dropPoint}`}
                zIndex={20}
              >
                <div className="flex flex-col items-center">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#eab308] bg-[#14532d] text-white shadow-lg">
                    <MapPin size={15} strokeWidth={2.5} />
                  </div>
                </div>
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>

          {/* Top-left floating Chopify live ETA & status badge */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-[calc(100%-56px)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl bg-[#166534]/95 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-md backdrop-blur-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                gpsFreshness.isLive ? "bg-emerald-300 animate-pulse" : "bg-[#eab308]"
              }`}
            />
            <span>{leg.legLabel}</span>
            {order.status !== "delivered" && (displayedEta || displayedDistance) && (
              <>
                <span className="opacity-60">·</span>
                <Clock3 size={11} className="text-[#eab308] shrink-0" />
                <span className="tabular-nums text-[#fef08a]">
                  {displayedEta}
                  {displayedDistance ? ` (${displayedDistance})` : ""}
                </span>
              </>
            )}
          </div>

          {/* Bottom-right interactive map camera controls */}
          <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
            {liveCourierCoords && order.status !== "delivered" && (
              <button
                type="button"
                onClick={() => setFocusTrigger((n) => n + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-900/15 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#14532d] shadow-sm transition hover:bg-white"
                aria-label="Center map on courier"
              >
                <Crosshair size={12} />
                Follow rider
              </button>
            )}
            <button
              type="button"
              onClick={() => setFitTrigger((n) => n + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-900/15 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#14532d] shadow-sm transition hover:bg-white"
              aria-label="Fit entire delivery route"
            >
              <Maximize2 size={12} />
              Fit route
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 text-xs text-muted-foreground flex items-center gap-2">
          <MapPin size={14} className="text-[#166534] shrink-0" />
          <span>
            {order.vendorName} → {order.dropPoint}
          </span>
        </div>
      )}

      {/* Footer legend + live GPS freshness + external Google Maps link */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-emerald-50/30 px-3.5 py-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <Store size={11} className="text-[#166534]" /> Kitchen
          </span>
          {isTwoTier && gate && (
            <span className="inline-flex items-center gap-1">
              <Building2 size={11} className="text-[#0f766e]" /> {gate.name}
            </span>
          )}
          {liveCourierCoords && order.status !== "delivered" && (
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                gpsFreshness.isLive ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              <Radio size={11} className={gpsFreshness.isLive ? "animate-pulse" : ""} />
              {gpsFreshness.label}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <MapPin size={11} className="text-[#14532d]" /> Drop Pin
          </span>
        </div>

        <a
          href={externalMapUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[#166534] hover:underline"
        >
          Google Maps
          <ExternalLink size={11} />
        </a>
      </div>
    </div>
  );
}
