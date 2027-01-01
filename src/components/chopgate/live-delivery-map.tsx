import { useEffect, useMemo, useRef, useState } from "react";
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import { Bike, Building2, Clock3, Footprints, MapPin, Phone, Store } from "lucide-react";
import { SUPPORTED_INSTITUTIONS, getGateById, getInstitutionById } from "@/lib/two-tier-dispatch";

export type LiveMapOrderData = {
  id: string;
  orderNumber: string;
  vendorName: string;
  dropPoint: string;
  status: string;
  dispatchTier?: "institutional_two_tier" | "direct_outside" | undefined;
  institutionId?: string | null | undefined;
  institutionName?: string | undefined;
  gateId?: string | null | undefined;
  gateName?: string | undefined;
  handoffStage?:
    "vendor_to_gate" | "arrived_at_gate" | "foot_courier_claimed" | "delivered" | undefined;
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

type LatLngLiteral = { lat: number; lng: number };

const ACCRA_DEFAULT_KITCHEN: LatLngLiteral = { lat: 5.5602, lng: -0.1818 }; // Osu / Oxford St Accra
const ACCRA_DEFAULT_DROP: LatLngLiteral = { lat: 5.5561, lng: -0.1969 }; // Parliament House
const BRAND_GREEN = "#166534";
const BRAND_GOLD = "#eab308";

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
  onRouteInfo,
}: {
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  onRouteInfo: (info: { eta: string | null; distance: string | null }) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary("routes") as RoutesLibraryShape | null;
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const inFlightRef = useRef(false);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const originKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}`;
  const destinationKey = `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;

  useEffect(() => {
    if (!map || !routesLib?.Route?.computeRoutes) return;
    if (originKey === destinationKey) return;

    const requestKey = `${originKey}->${destinationKey}`;
    if (lastFetchedKeyRef.current === requestKey || inFlightRef.current) return;

    let cancelled = false;
    inFlightRef.current = true;
    lastFetchedKeyRef.current = requestKey;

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
          strokeColor: BRAND_GREEN,
          strokeOpacity: 0.92,
          strokeWeight: 5,
        });
        for (const line of lines) {
          line.setMap(map);
        }
        polylinesRef.current = lines;
      }
      if (route.viewport) {
        map.fitBounds(route.viewport, 44);
      }
      onRouteInfo({
        eta: route.localizedValues?.duration || formatDurationFallback(route.durationMillis),
        distance: route.localizedValues?.distance || formatDistanceFallback(route.distanceMeters),
      });
    };

    routesLib.Route.computeRoutes({
      origin: { lat: origin.lat, lng: origin.lng },
      destination: { lat: destination.lat, lng: destination.lng },
      travelMode: "TWO_WHEELER",
      routingPreference: "TRAFFIC_AWARE",
      fields: ["path", "viewport", "distanceMeters", "durationMillis", "localizedValues"],
    })
      .then((res) => {
        if (cancelled) return;
        const route = res?.routes?.[0];
        if (route) drawRoute(route);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err ?? "");
        if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|Quota|429/i.test(msg)) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        }
        if (/TWO_WHEELER|INVALID_ARGUMENT/i.test(msg)) {
          routesLib.Route.computeRoutes({
            origin: { lat: origin.lat, lng: origin.lng },
            destination: { lat: destination.lat, lng: destination.lng },
            travelMode: "DRIVING",
            fields: ["path", "viewport", "distanceMeters", "durationMillis", "localizedValues"],
          })
            .then((res2) => {
              if (cancelled) return;
              const route2 = res2?.routes?.[0];
              if (route2) drawRoute(route2);
            })
            .catch(() => {});
        }
      })
      .finally(() => {
        inFlightRef.current = false;
      });

    return () => {
      cancelled = true;
      clearPolylines();
    };
  }, [
    map,
    routesLib,
    originKey,
    destinationKey,
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng,
    onRouteInfo,
  ]);

  return null;
}

export function LiveDeliveryMap({ order }: { order: LiveMapOrderData }) {
  const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ?? "";
  const [routeInfo, setRouteInfo] = useState<{ eta: string | null; distance: string | null }>({
    eta: null,
    distance: null,
  });

  const institution = getInstitutionById(order.institutionId) ?? SUPPORTED_INSTITUTIONS[0];
  const gate =
    order.dispatchTier === "institutional_two_tier" && institution
      ? (getGateById(institution.id, order.gateId) ?? institution.gates[0] ?? null)
      : null;

  const kitchenPoint: LatLngLiteral = useMemo(
    () =>
      typeof order.vendorLat === "number" &&
      typeof order.vendorLng === "number" &&
      Number.isFinite(order.vendorLat) &&
      Number.isFinite(order.vendorLng)
        ? { lat: order.vendorLat, lng: order.vendorLng }
        : ACCRA_DEFAULT_KITCHEN,
    [order.vendorLat, order.vendorLng],
  );

  const dropPointCoords: LatLngLiteral = useMemo(
    () =>
      typeof order.customerLat === "number" &&
      typeof order.customerLng === "number" &&
      Number.isFinite(order.customerLat) &&
      Number.isFinite(order.customerLng)
        ? { lat: order.customerLat, lng: order.customerLng }
        : gate
          ? { lat: gate.lat, lng: gate.lng }
          : ACCRA_DEFAULT_DROP,
    [order.customerLat, order.customerLng, gate],
  );

  const liveCourierCoords: LatLngLiteral | null = useMemo(
    () =>
      typeof order.courierLiveLat === "number" &&
      typeof order.courierLiveLng === "number" &&
      Number.isFinite(order.courierLiveLat) &&
      Number.isFinite(order.courierLiveLng)
        ? { lat: order.courierLiveLat, lng: order.courierLiveLng }
        : null,
    [order.courierLiveLat, order.courierLiveLng],
  );

  // Route courier -> vendor before pickup; once picked up/at gate, route courier -> customer (or gate for 2-tier)
  const headingToKitchen =
    Boolean(liveCourierCoords) &&
    ["placed", "accepted", "preparing", "ready"].includes(order.status);

  const routeOrigin = liveCourierCoords ?? kitchenPoint;
  const routeDestination = headingToKitchen
    ? kitchenPoint
    : order.dispatchTier === "institutional_two_tier" &&
        gate &&
        order.handoffStage !== "foot_courier_claimed" &&
        order.handoffStage !== "delivered"
      ? { lat: gate.lat, lng: gate.lng }
      : dropPointCoords;

  const defaultCenter: LatLngLiteral = useMemo(
    () => ({
      lat: (routeOrigin.lat + routeDestination.lat) / 2,
      lng: (routeOrigin.lng + routeDestination.lng) / 2,
    }),
    [routeOrigin.lat, routeOrigin.lng, routeDestination.lat, routeDestination.lng],
  );

  const isTwoTier = order.dispatchTier === "institutional_two_tier";

  const legLabel = headingToKitchen
    ? "Heading to kitchen"
    : order.status === "picked_up"
      ? "On the way to you"
      : order.status === "at_gate"
        ? "At drop point"
        : order.status === "delivered"
          ? "Delivered"
          : "Planned route";

  return (
    <div className="rounded-xl border border-emerald-900/15 bg-card overflow-hidden">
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
                    ? `Handed off at gate`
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
          className="relative h-[260px] sm:h-[300px] w-full bg-emerald-50/40"
          data-testid="live-delivery-google-map"
        >
          <APIProvider apiKey={apiKey} libraries={["routes", "marker"]} language="en" region="GH">
            <GoogleMap
              mapId="DEMO_MAP_ID"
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
                origin={routeOrigin}
                destination={routeDestination}
                onRouteInfo={setRouteInfo}
              />

              <AdvancedMarker position={kitchenPoint} title={`Kitchen: ${order.vendorName}`}>
                <Pin background={BRAND_GREEN} borderColor="#ffffff" glyphColor={BRAND_GOLD} />
              </AdvancedMarker>

              {isTwoTier && gate && (
                <AdvancedMarker
                  position={{ lat: gate.lat, lng: gate.lng }}
                  title={`Gate: ${gate.name}`}
                >
                  <Pin background="#0f766e" borderColor="#ffffff" glyphColor="#ffffff" />
                </AdvancedMarker>
              )}

              {liveCourierCoords && (
                <AdvancedMarker
                  position={liveCourierCoords}
                  title={`Courier: ${order.assignedCourierName || "Live courier"}`}
                >
                  <Pin background={BRAND_GOLD} borderColor={BRAND_GREEN} glyphColor="#142318" />
                </AdvancedMarker>
              )}

              <AdvancedMarker position={dropPointCoords} title={`Drop: ${order.dropPoint}`}>
                <Pin background="#14532d" borderColor={BRAND_GOLD} glyphColor="#ffffff" />
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>

          {/* Compact Chopify-branded floating ETA badge */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-xl bg-[#166534]/95 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-md">
            <span className="h-2 w-2 rounded-full bg-[#eab308]" />
            <span>{legLabel}</span>
            {(routeInfo.eta || routeInfo.distance) && (
              <>
                <span className="opacity-60">·</span>
                <Clock3 size={11} className="text-[#eab308]" />
                <span className="tabular-nums text-[#fef08a]">
                  {routeInfo.eta ?? routeInfo.distance}
                </span>
              </>
            )}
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

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-emerald-50/30 px-3.5 py-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Store size={11} className="text-[#166534]" /> Kitchen
        </span>
        {isTwoTier && gate && (
          <span className="inline-flex items-center gap-1">
            <Building2 size={11} className="text-[#0f766e]" /> {gate.name}
          </span>
        )}
        {liveCourierCoords && (
          <span className="inline-flex items-center gap-1">
            <Bike size={11} className="text-[#ca8a04]" /> Rider
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <MapPin size={11} className="text-[#14532d]" /> Drop Pin
        </span>
      </div>
    </div>
  );
}
