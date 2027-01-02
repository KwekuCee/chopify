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
  AlertTriangle,
  Bike,
  Building2,
  Clock3,
  Crosshair,
  ExternalLink,
  Footprints,
  MapPin,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  Radio,
  Route,
  Store,
} from "lucide-react";
import { SUPPORTED_INSTITUTIONS, getGateById, getInstitutionById } from "@/lib/two-tier-dispatch";
import {
  ACCRA_DEFAULT_DROP,
  ACCRA_DEFAULT_KITCHEN,
  GMP_LIBRARIES,
  buildExternalGoogleMapsUrl,
  computeBearingDegrees,
  estimateFallbackEta,
  formatGpsFreshness,
  interpolateLatLng,
  isMapsQuotaError,
  resolveTrackingRouteLeg,
  toValidLatLng,
  type LatLngLiteral,
} from "@/lib/live-tracking";

export type LiveMapOrderData = {
  id: string;
  orderNumber: string;
  vendorName: string;
  vendorAddress?: string | null | undefined;
  dropPoint: string;
  status: string;
  dispatchTier?: DispatchTier | undefined;
  institutionId?: string | null | undefined;
  institutionName?: string | undefined;
  gateId?: string | null | undefined;
  gateName?: string | undefined;
  handoffStage?: TwoTierHandoffStage | "vendor_to_gate" | undefined;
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

const CHOPIFY_CRIMSON = "#9e2a2b";
const CHOPIFY_EMERALD = "#166534";
const CHOPIFY_WALK_TEAL = "#0f766e";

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
  headingToKitchen,
  fullRoutePoints,
  fitTrigger,
  focusPoint,
  focusTrigger,
  zoomDelta,
  zoomTrigger,
  onRouteInfo,
}: {
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  travelMode: "TWO_WHEELER" | "WALKING";
  headingToKitchen: boolean;
  fullRoutePoints: LatLngLiteral[];
  fitTrigger: number;
  focusPoint: LatLngLiteral | null;
  focusTrigger: number;
  zoomDelta: number;
  zoomTrigger: number;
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
  const fullRoutePointsRef = useRef(fullRoutePoints);
  const onRouteInfoRef = useRef(onRouteInfo);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    fullRoutePointsRef.current = fullRoutePoints;
    onRouteInfoRef.current = onRouteInfo;
  });

  // Round to ~11m grid so micro GPS jitter doesn't spam Routes API on every 1-2s tick
  const originKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}`;
  const destinationKey = `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;

  useEffect(() => {
    if (!map || fitTrigger === 0) return;
    const bounds = new google.maps.LatLngBounds();
    const pts = fullRoutePointsRef.current;
    if (pts.length >= 2) {
      for (const pt of pts) {
        bounds.extend(pt);
      }
      map.fitBounds(bounds, { top: 68, right: 56, bottom: 72, left: 48 });
      return;
    }
    if (lastViewportRef.current) {
      map.fitBounds(lastViewportRef.current, 56);
    } else {
      bounds.extend(originRef.current);
      bounds.extend(destinationRef.current);
      map.fitBounds(bounds, 56);
    }
  }, [map, fitTrigger]);

  const focusLat = focusPoint?.lat ?? null;
  const focusLng = focusPoint?.lng ?? null;
  useEffect(() => {
    if (!map || focusTrigger === 0 || focusLat == null || focusLng == null) return;
    map.panTo({ lat: focusLat, lng: focusLng });
    const currentZoom = map.getZoom() ?? 14;
    if (currentZoom < 16) map.setZoom(16);
  }, [map, focusTrigger, focusLat, focusLng]);

  useEffect(() => {
    if (!map || zoomTrigger === 0 || zoomDelta === 0) return;
    const current = map.getZoom() ?? 14;
    map.setZoom(Math.max(10, Math.min(20, current + zoomDelta)));
  }, [map, zoomDelta, zoomTrigger]);

  useEffect(() => {
    if (!map || !routesLib?.Route?.computeRoutes) return;
    if (originKey === destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      onRouteInfoRef.current({ eta: "Arrived", distance: "0 m" });
      return;
    }

    const strokePrimary =
      travelMode === "WALKING"
        ? CHOPIFY_WALK_TEAL
        : headingToKitchen
          ? CHOPIFY_CRIMSON
          : CHOPIFY_EMERALD;

    const requestKey = `${originKey}->${destinationKey}:${travelMode}:${strokePrimary}`;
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
        // Redesigned 3-layer Chopify signature route ribbon:
        // soft brand glow + deep casing + crisp bright inner navigation core
        const innerRibbonColor = headingToKitchen ? "#fde68a" : "#ecfdf5";
        const haloLines = route.createPolylines({
          strokeColor: strokePrimary,
          strokeOpacity: 0.24,
          strokeWeight: 14,
          zIndex: 1,
        });
        const casingLines = route.createPolylines({
          strokeColor: strokePrimary,
          strokeOpacity: 0.96,
          strokeWeight: 7.5,
          zIndex: 2,
        });
        const coreLines = route.createPolylines({
          strokeColor: innerRibbonColor,
          strokeOpacity: 0.85,
          strokeWeight: 2.2,
          zIndex: 3,
        });
        const allLines = [...haloLines, ...casingLines, ...coreLines];
        for (const line of allLines) {
          line.setMap(map);
        }
        polylinesRef.current = allLines;
      }
      if (route.viewport) {
        const isFirstDraw = !lastViewportRef.current;
        lastViewportRef.current = route.viewport;
        if (isFirstDraw) {
          map.fitBounds(route.viewport, 52);
        }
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
  }, [map, routesLib, originKey, destinationKey, travelMode, headingToKitchen]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

/**
 * Smoothly interpolates live courier coordinates across 1-2s GPS updates so the rider icon
 * visibly glides along the Chopify delivery route instead of teleporting between pings.
 */
function useAnimatedRiderPosition(target: LatLngLiteral | null): {
  position: LatLngLiteral | null;
  headingDeg: number;
} {
  const [state, setState] = useState<{ position: LatLngLiteral | null; headingDeg: number }>({
    position: target,
    headingDeg: 0,
  });
  const currentRef = useRef<LatLngLiteral | null>(target);
  const rafRef = useRef<number | null>(null);

  const targetLat = target?.lat ?? null;
  const targetLng = target?.lng ?? null;

  useEffect(() => {
    if (targetLat == null || targetLng == null) {
      currentRef.current = null;
      setState({ position: null, headingDeg: 0 });
      return;
    }

    const nextTarget: LatLngLiteral = { lat: targetLat, lng: targetLng };
    const startPos = currentRef.current;

    if (
      !startPos ||
      (Math.abs(startPos.lat - nextTarget.lat) < 1e-6 &&
        Math.abs(startPos.lng - nextTarget.lng) < 1e-6)
    ) {
      currentRef.current = nextTarget;
      setState((prev) => ({ position: nextTarget, headingDeg: prev.headingDeg }));
      return;
    }

    const bearing = computeBearingDegrees(startPos, nextTarget);
    const startTime = performance.now();
    const durationMs = 1_100;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const linear = Math.min(1, elapsed / durationMs);
      // Smooth ease-out cubic
      const eased = 1 - Math.pow(1 - linear, 3);
      const interpolated = interpolateLatLng(startPos, nextTarget, eased);
      currentRef.current = interpolated;
      setState({ position: interpolated, headingDeg: bearing });
      if (linear < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [targetLat, targetLng]);

  return state;
}

export function LiveDeliveryMap({
  order,
  perspective = "customer",
  viewerCoords = null,
  heightClassName = "h-[350px] sm:h-[420px]",
}: {
  order: LiveMapOrderData;
  perspective?: "customer" | "courier" | "admin";
  viewerCoords?: LatLngLiteral | null;
  heightClassName?: string;
}) {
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
  const [showFullRouteCard, setShowFullRouteCard] = useState(false);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [zoomState, setZoomState] = useState<{ delta: number; seq: number }>({ delta: 0, seq: 0 });
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [mapsAuthError, setMapsAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAuthFailure = (ev: Event) => {
      const detail = (ev as CustomEvent<{ reason?: string }>).detail;
      setMapsAuthError(
        detail?.reason ||
          "Google Maps key verification failed for this domain. Check HTTP referrer restrictions and billing.",
      );
    };
    window.addEventListener("gmp-auth-failure", onAuthFailure);
    return () => window.removeEventListener("gmp-auth-failure", onAuthFailure);
  }, []);

  // Tick every 5s while courier GPS is present so "Live · 2s ago" stays crisp
  useEffect(() => {
    if (!order.courierLocationUpdatedAt || order.status === "delivered") return;
    const id = window.setInterval(() => setNowTick(Date.now()), 5_000);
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
    () =>
      toValidLatLng(order.courierLiveLat, order.courierLiveLng) ??
      (perspective === "courier" && viewerCoords
        ? toValidLatLng(viewerCoords.lat, viewerCoords.lng)
        : null),
    [order.courierLiveLat, order.courierLiveLng, perspective, viewerCoords],
  );

  const animatedRider = useAnimatedRiderPosition(liveCourierCoords);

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
    () =>
      viewerCoords && !order.courierLocationUpdatedAt && perspective === "courier"
        ? { label: "Live GPS active", isLive: true }
        : formatGpsFreshness(order.courierLocationUpdatedAt, nowTick),
    [order.courierLocationUpdatedAt, nowTick, viewerCoords, perspective],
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
    leg.headingToKitchen ? kitchenPoint : dropPointCoords,
    liveCourierCoords ?? kitchenPoint,
  );

  const hudLabel =
    perspective === "courier"
      ? leg.headingToKitchen
        ? `Pickup at ${order.vendorName}`
        : `Deliver to ${order.dropPoint}`
      : leg.legLabel;

  const currentOriginHint =
    typeof window !== "undefined" ? `${window.location.origin}/*` : "https://chopify.shop/*";

  const fullRoutePoints = useMemo(() => {
    const pts: LatLngLiteral[] = [kitchenPoint, dropPointCoords];
    if (isTwoTier && gate) {
      pts.push({ lat: gate.lat, lng: gate.lng });
    }
    if (liveCourierCoords) {
      pts.push(liveCourierCoords);
    }
    return pts;
  }, [kitchenPoint, dropPointCoords, isTwoTier, gate, liveCourierCoords]);

  return (
    <div className="rounded-2xl border border-[#d6e4db] bg-[#f8fbf9] overflow-hidden shadow-xs">
      {apiKey && !mapsAuthError ? (
        <div
          className={`cg-chopify-map-surface relative ${heightClassName} w-full bg-[#eef5f0]`}
          data-testid="live-delivery-google-map"
        >
          <APIProvider apiKey={apiKey} libraries={GMP_LIBRARIES} language="en" region="GH">
            <GoogleMap
              mapId={mapId}
              internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
              defaultCenter={defaultCenter}
              defaultZoom={14}
              gestureHandling="greedy"
              disableDefaultUI={true}
              clickableIcons={false}
              colorScheme="LIGHT"
              className="h-full w-full"
            >
              <LiveRouteOverlay
                origin={leg.origin}
                destination={leg.destination}
                travelMode={leg.travelMode}
                headingToKitchen={leg.headingToKitchen}
                fullRoutePoints={fullRoutePoints}
                fitTrigger={fitTrigger}
                focusPoint={animatedRider.position ?? liveCourierCoords}
                focusTrigger={focusTrigger}
                zoomDelta={zoomState.delta}
                zoomTrigger={zoomState.seq}
                onRouteInfo={handleRouteInfo}
              />

              {/* Chopify Kitchen Pin */}
              <AdvancedMarker
                position={kitchenPoint}
                title={`Kitchen: ${order.vendorName}`}
                zIndex={10}
              >
                <div className="flex flex-col items-center">
                  <div className="flex items-center gap-1.5 rounded-xl border-2 border-white bg-[#9e2a2b] px-2.5 py-1 text-[10.5px] font-extrabold text-white shadow-md">
                    <Store size={12} className="text-[#fde047] shrink-0" />
                    <span className="max-w-[108px] truncate">{order.vendorName}</span>
                  </div>
                  <div className="h-2 w-2 -mt-1 rotate-45 bg-[#9e2a2b] border-r-2 border-b-2 border-white" />
                </div>
              </AdvancedMarker>

              {/* Institutional Gate Marker (subtle pin on map only, no cluttered top banner) */}
              {isTwoTier && gate && (
                <AdvancedMarker
                  position={{ lat: gate.lat, lng: gate.lng }}
                  title={`Gate: ${gate.name}`}
                  zIndex={14}
                >
                  <div className="flex items-center gap-1 rounded-lg border-2 border-white bg-[#0f766e] px-2 py-0.5 text-[10px] font-bold text-white shadow-md">
                    <Building2 size={10} className="shrink-0" />
                    <span className="max-w-[84px] truncate">{gate.name}</span>
                  </div>
                </AdvancedMarker>
              )}

              {/* Smoothly Animated Chopify Dispatch Rider Marker */}
              {animatedRider.position && order.status !== "delivered" && (
                <AdvancedMarker
                  position={animatedRider.position}
                  title={`Rider: ${order.assignedCourierName || "Chopify Dispatch"}`}
                  zIndex={35}
                >
                  <div className="relative flex items-center justify-center">
                    {gpsFreshness.isLive && (
                      <span className="absolute h-12 w-12 rounded-full bg-[#9e2a2b]/25 animate-ping" />
                    )}
                    <div
                      className="relative flex h-10 w-10 items-center justify-center rounded-full border-[2.5px] border-white bg-[#10261a] text-[#fde047] shadow-lg transition-transform duration-300"
                      style={{
                        transform: animatedRider.headingDeg > 180 ? "scaleX(-1)" : "scaleX(1)",
                      }}
                    >
                      {leg.travelMode === "WALKING" ? (
                        <Footprints size={17} strokeWidth={2.4} />
                      ) : (
                        <Bike size={18} strokeWidth={2.4} />
                      )}
                    </div>
                  </div>
                </AdvancedMarker>
              )}

              {/* Chopify Customer Drop Pin */}
              <AdvancedMarker
                position={dropPointCoords}
                title={`Drop: ${order.dropPoint}`}
                zIndex={20}
              >
                <div className="flex flex-col items-center">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border-[2.5px] border-white bg-[#166534] text-white shadow-lg">
                    <MapPin size={16} strokeWidth={2.5} />
                  </div>
                  <div className="mt-0.5 h-1.5 w-3.5 rounded-full bg-black/20 blur-[1px]" />
                </div>
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>

          {/* Top-left Chopify Live HUD */}
          <div className="pointer-events-none absolute top-3 left-3 max-w-[calc(100%-64px)] rounded-xl bg-[#10261a]/92 px-3 py-2 text-white shadow-lg backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-extrabold">
              <span className="text-[#fde047]">Chopify Map</span>
              <span className="opacity-40">·</span>
              <span className="truncate max-w-[180px] sm:max-w-[260px]">{hudLabel}</span>
            </div>
            {order.status !== "delivered" && (displayedEta || displayedDistance) && (
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-white/85 tabular-nums">
                <Clock3 size={11} className="text-[#fde047] shrink-0" />
                <span>
                  {displayedEta}
                  {displayedDistance ? ` · ${displayedDistance}` : ""}
                </span>
                {liveCourierCoords && (
                  <>
                    <span className="opacity-40">·</span>
                    <span className={gpsFreshness.isLive ? "text-emerald-300" : "text-amber-300"}>
                      {gpsFreshness.label}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Top-right Chopify Custom Zoom & Camera Controls */}
          <div className="absolute top-3 right-3 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setZoomState((prev) => ({ delta: 1, seq: prev.seq + 1 }))}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#d6e4db] bg-white/95 text-[#10261a] shadow-sm transition hover:bg-white"
              aria-label="Zoom in map"
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              onClick={() => setZoomState((prev) => ({ delta: -1, seq: prev.seq + 1 }))}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#d6e4db] bg-white/95 text-[#10261a] shadow-sm transition hover:bg-white"
              aria-label="Zoom out map"
            >
              <Minus size={16} />
            </button>
            {liveCourierCoords && order.status !== "delivered" && (
              <button
                type="button"
                onClick={() => setFocusTrigger((n) => n + 1)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#d6e4db] bg-white/95 text-[#9e2a2b] shadow-sm transition hover:bg-white"
                aria-label="Center map on courier"
                title="Follow rider"
              >
                <Crosshair size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFitTrigger((n) => n + 1);
                setShowFullRouteCard((prev) => !prev);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border shadow-sm transition ${
                showFullRouteCard
                  ? "border-[#10261a] bg-[#10261a] text-[#fde047]"
                  : "border-[#d6e4db] bg-white/95 text-[#166534] hover:bg-white"
              }`}
              aria-label="Show full delivery route"
              aria-pressed={showFullRouteCard}
              title="Full route"
            >
              <Route size={16} />
            </button>
            <button
              type="button"
              onClick={() => setFitTrigger((n) => n + 1)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#d6e4db] bg-white/95 text-[#10261a] shadow-sm transition hover:bg-white"
              aria-label="Fit entire delivery route"
              title="Reset view"
            >
              <Maximize2 size={14} />
            </button>
          </div>

          {/* Floating Full Route Overview Strip (positioned above Google logo/attribution) */}
          {showFullRouteCard && (
            <div className="absolute bottom-10 left-3 right-14 max-w-sm rounded-xl border border-[#d6e4db] bg-[#10261a]/94 px-3 py-2 text-[11px] text-white shadow-lg backdrop-blur-md">
              <div className="flex items-center justify-between gap-2 font-extrabold">
                <span className="inline-flex items-center gap-1.5 text-[#fde047]">
                  <Route size={12} /> Full delivery route
                </span>
                <span className="tabular-nums text-white/90">
                  {displayedDistance} · {displayedEta}
                </span>
              </div>
              <p className="mt-1 truncate text-[10.5px] text-white/85">
                {order.vendorName}
                {isTwoTier && gate ? ` → ${gate.name}` : ""} → {order.dropPoint}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="p-4 space-y-2.5 bg-[#f8fbf9]">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#10261a]">
                <Navigation size={14} className="text-[#9e2a2b] shrink-0" />
                <span>{hudLabel}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {order.vendorName}
                {order.vendorAddress ? ` (${order.vendorAddress})` : ""} → {order.dropPoint}
              </p>
              {order.status !== "delivered" && (
                <p className="text-xs font-bold text-[#166534] tabular-nums">
                  Est. {displayedEta} · {displayedDistance}
                </p>
              )}
            </div>
            <a
              href={externalMapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="outline-button min-h-[36px] shrink-0 px-3 text-xs font-bold"
            >
              Directions
              <ExternalLink size={12} />
            </a>
          </div>
          {mapsAuthError && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" />
              <span>
                Live map tiles paused: allow{" "}
                <strong className="font-mono">{currentOriginHint}</strong> under your API key&apos;s
                HTTP referrer restrictions and confirm Maps JavaScript API + Cloud Billing are
                enabled.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Clean Chopify Legend Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2ebe5] bg-white px-3.5 py-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Store size={11} className="text-[#9e2a2b]" /> Kitchen
          </span>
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
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <MapPin size={11} className="text-[#166534]" /> Drop
          </span>
        </div>

        <a
          href={externalMapUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-bold text-[#166534] hover:underline"
        >
          Open directions
          <ExternalLink size={11} />
        </a>
      </div>
    </div>
  );
}
