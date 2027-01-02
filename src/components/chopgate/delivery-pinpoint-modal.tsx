import { useCallback, useEffect, useRef, useState } from "react";
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import { Crosshair, Loader2, MapPin, Minus, Plus, RefreshCw, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { VendorLocationValue } from "@/components/chopgate/vendor-location-picker";
import {
  ACCRA_DEFAULT_KITCHEN,
  GMP_LIBRARIES,
  isMapsQuotaError,
  type LatLngLiteral,
} from "@/lib/live-tracking";
import { reverseGeocodeCoordsFn } from "@/lib/ops.functions";

type PlaceResult = {
  id?: string;
  formattedAddress?: string;
  displayName?: string;
  location?: { lat: () => number; lng: () => number };
  fetchFields: (opts: { fields: string[] }) => Promise<void>;
};

type AutocompleteSuggestionItem = {
  placePrediction?: {
    placeId?: string;
    text: { text: string };
    toPlace: () => PlaceResult;
  } | null;
};

type PlacesLibraryShape = {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: {
      input: string;
      includedRegionCodes?: string[];
      sessionToken?: unknown;
    }) => Promise<{ suggestions: AutocompleteSuggestionItem[] }>;
  };
};

function PinpointMapInner({
  pin,
  mapId,
  onMovePin,
  onPickPlace,
}: {
  pin: LatLngLiteral;
  mapId: string;
  onMovePin: (next: LatLngLiteral, shouldReverseGeocode?: boolean) => void;
  onPickPlace: (val: VendorLocationValue) => void;
}) {
  const map = useMap();
  const placesLib = useMapsLibrary("places") as PlacesLibraryShape | null;
  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const suppressNextFetchRef = useRef(false);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionItem[]>([]);
  const [searchError, setSearchError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = query.trim();

  // Pan map whenever pin moves externally (e.g. "Use my GPS")
  const pinLat = pin.lat;
  const pinLng = pin.lng;
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: pinLat, lng: pinLng });
  }, [map, pinLat, pinLng]);

  useEffect(() => {
    if (!placesLib) return;
    if (suppressNextFetchRef.current) {
      suppressNextFetchRef.current = false;
      setSuggestions([]);
      return;
    }
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setSearchError(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;
    const t = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      setSearchError(false);
      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedRegionCodes: ["gh"],
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res?.suggestions ?? []);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          if (isMapsQuotaError(err)) {
            window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
          }
          setSuggestions([]);
          setSearchError(true);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
      if (!completed && lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
      }
    };
  }, [placesLib, trimmed, retryCount]);

  const handleSelectSuggestion = useCallback(
    async (item: AutocompleteSuggestionItem) => {
      const prediction = item.placePrediction;
      if (!prediction) return;
      try {
        const place = prediction.toPlace();
        await place.fetchFields({
          fields: ["id", "displayName", "formattedAddress", "location"],
        });
        const lat = place.location?.lat() ?? null;
        const lng = place.location?.lng() ?? null;
        const address =
          place.formattedAddress || place.displayName || prediction.text.text || trimmed;
        if (lat != null && lng != null) {
          const nextPin = { lat, lng };
          onMovePin(nextPin, false);
          map?.panTo(nextPin);
          map?.setZoom(16);
        }
        onPickPlace({
          address,
          placeId: place.id || prediction.placeId || "",
          lat,
          lng,
        });
        suppressNextFetchRef.current = true;
        lastFetchedKeyRef.current = `${address.trim()}::${retryCount}`;
        setQuery(address);
        setSuggestions([]);
        sessionTokenRef.current = null;
      } catch (err: unknown) {
        if (isMapsQuotaError(err)) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        }
        setSuggestions([]);
      }
    },
    [map, onMovePin, onPickPlace, retryCount, trimmed],
  );

  return (
    <div className="space-y-2.5">
      <div className="relative">
        <Search
          size={15}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          aria-label="Search street, landmark, or building in Accra"
          className="auth-text-input !h-10 !pl-9 !pr-8 !text-xs"
          placeholder="Search street, landmark, or building in Accra…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setSuggestions([]);
              setSearchError(false);
              lastFetchedKeyRef.current = null;
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X size={14} />
          </button>
        )}
        {searchError && (
          <div className="mt-1 flex items-center gap-2 text-[11px] text-destructive" role="alert">
            <span>Place search temporarily unavailable.</span>
            <button
              type="button"
              onClick={() => {
                lastFetchedKeyRef.current = null;
                setRetryCount((c) => c + 1);
              }}
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              <RefreshCw size={10} /> Retry
            </button>
          </div>
        )}
        {suggestions.length > 0 && (
          <ul
            role="listbox"
            aria-label="Google Places suggestions"
            className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-xl border border-border bg-card shadow-lg divide-y divide-border/60"
          >
            {suggestions.map((s, idx) => {
              const label = s.placePrediction?.text.text ?? "";
              if (!label) return null;
              return (
                <li key={s.placePrediction?.placeId || `${label}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => void handleSelectSuggestion(s)}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs hover:bg-muted/60"
                  >
                    <MapPin size={13} className="shrink-0 text-[#166534]" />
                    <span className="truncate">{label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div
        className="cg-chopify-map-surface relative h-[280px] sm:h-[320px] w-full overflow-hidden rounded-2xl border border-[#d6e4db] bg-[#eef5f0]"
        data-testid="delivery-pinpoint-google-map"
      >
        <GoogleMap
          mapId={mapId}
          internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
          defaultCenter={pin}
          defaultZoom={15}
          gestureHandling="greedy"
          disableDefaultUI={true}
          clickableIcons={false}
          colorScheme="LIGHT"
          className="h-full w-full"
          onClick={(e) => {
            const ll = e.detail?.latLng;
            if (!ll) return;
            onMovePin({ lat: ll.lat, lng: ll.lng }, true);
          }}
        >
          <AdvancedMarker
            position={pin}
            draggable={true}
            title="Drag to your exact spot"
            onDragEnd={(e) => {
              const ll = e.latLng;
              if (!ll) return;
              const lat = typeof ll.lat === "function" ? ll.lat() : Number(ll.lat);
              const lng = typeof ll.lng === "function" ? ll.lng() : Number(ll.lng);
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                onMovePin({ lat, lng }, true);
              }
            }}
          >
            <div className="flex flex-col items-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border-[2.5px] border-white bg-[#166534] text-white shadow-lg">
                <MapPin size={18} strokeWidth={2.5} />
              </div>
              <span className="mt-0.5 h-2 w-3 rounded-full bg-black/20 blur-[1px]" />
            </div>
          </AdvancedMarker>
        </GoogleMap>

        <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg bg-[#10261a]/90 px-2.5 py-1 text-[10.5px] font-extrabold text-white shadow-sm backdrop-blur-xs">
          <span className="text-[#fde047]">Chopify Map</span> · Tap or drag pin
        </div>

        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => map?.setZoom(Math.min(20, (map.getZoom() ?? 15) + 1))}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#d6e4db] bg-white/95 text-[#10261a] shadow-xs hover:bg-white"
            aria-label="Zoom in map"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            onClick={() => map?.setZoom(Math.max(10, (map.getZoom() ?? 15) - 1))}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#d6e4db] bg-white/95 text-[#10261a] shadow-xs hover:bg-white"
            aria-label="Zoom out map"
          >
            <Minus size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Reusable inline Chopify-branded Google Map picker (used inside Vendor Settings → Location & Handover Pin).
 * Always resolves a human-readable street address from the map rather than displaying raw lat/lng.
 */
export function InlineChopifyMapPicker({
  value,
  onChange,
  addressLabel = "Kitchen street address (picked from map)",
}: {
  value: VendorLocationValue;
  onChange: (next: VendorLocationValue) => void;
  addressLabel?: string;
}) {
  const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ?? "";
  const mapId =
    import.meta.env["VITE_GOOGLE_MAPS_MAP_ID"]?.trim() ||
    import.meta.env["VITE_GOOGLE_MAP_ID"]?.trim() ||
    import.meta.env["VITE_GOOGLE_MAPS_ID"]?.trim() ||
    "DEMO_MAP_ID";
  const pin: LatLngLiteral =
    value.lat != null && value.lng != null
      ? { lat: value.lat, lng: value.lng }
      : ACCRA_DEFAULT_KITCHEN;
  const [locating, setLocating] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const geocodeSeqRef = useRef(0);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  });

  const resolvePinAddress = useCallback(
    async (coords: LatLngLiteral) => {
      const seq = ++geocodeSeqRef.current;
      setResolvingAddress(true);
      try {
        const res = await reverseGeocodeCoordsFn({
          data: { lat: coords.lat, lng: coords.lng },
        });
        if (seq !== geocodeSeqRef.current) return;
        if (res.quotaExceeded) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        }
        if (res.address) {
          onChange({
            address: res.address,
            placeId: res.placeId ?? "",
            lat: coords.lat,
            lng: coords.lng,
          });
          return;
        }
        const g = (
          window as unknown as {
            google?: {
              maps?: {
                Geocoder?: new () => {
                  geocode: (req: { location: LatLngLiteral }) => Promise<{
                    results?: Array<{ formatted_address?: string; place_id?: string }>;
                  }>;
                };
              };
            };
          }
        ).google;
        if (g?.maps?.Geocoder) {
          const geocoder = new g.maps.Geocoder();
          const geoRes = await geocoder.geocode({ location: coords });
          if (seq !== geocodeSeqRef.current) return;
          const first = geoRes.results?.[0];
          if (first?.formatted_address) {
            onChange({
              address: first.formatted_address,
              placeId: first.place_id ?? "",
              lat: coords.lat,
              lng: coords.lng,
            });
          }
        }
      } catch (err) {
        if (isMapsQuotaError(err)) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        }
      } finally {
        if (seq === geocodeSeqRef.current) {
          setResolvingAddress(false);
        }
      }
    },
    [onChange],
  );

  const handleMovePin = useCallback(
    (next: LatLngLiteral, shouldReverseGeocode = true) => {
      onChange({
        ...valueRef.current,
        lat: next.lat,
        lng: next.lng,
      });
      if (shouldReverseGeocode) {
        void resolvePinAddress(next);
      }
    },
    [onChange, resolvePinAddress],
  );

  const handleUseCurrentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        onChange({ ...valueRef.current, lat: next.lat, lng: next.lng });
        void resolvePinAddress(next);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
    );
  };

  return (
    <div className="space-y-2.5">
      {apiKey ? (
        <APIProvider apiKey={apiKey} libraries={GMP_LIBRARIES} language="en" region="GH">
          <PinpointMapInner
            pin={pin}
            mapId={mapId}
            onMovePin={handleMovePin}
            onPickPlace={(picked) => {
              onChange({
                address: picked.address,
                placeId: picked.placeId,
                lat: picked.lat,
                lng: picked.lng,
              });
            }}
          />
        </APIProvider>
      ) : (
        <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          Map unavailable. Enter your kitchen street address below.
        </p>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold text-foreground">{addressLabel}</label>
          <button
            type="button"
            onClick={handleUseCurrentGps}
            disabled={locating}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#166534] hover:underline"
          >
            {locating ? <Loader2 size={12} className="animate-spin" /> : <Crosshair size={12} />}
            {locating ? "Locating…" : "Use my location"}
          </button>
        </div>
        <div className="relative">
          <input
            className="auth-text-input !h-10 !text-xs !pr-8"
            placeholder="Tap the map or search above to pick your address"
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
          />
          {resolvingAddress && (
            <Loader2
              size={13}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground"
            />
          )}
        </div>
        <p className="text-[10.5px] text-muted-foreground">
          {resolvingAddress
            ? "Picking street address from Chopify Map…"
            : value.address.trim()
              ? "Address picked from map — couriers route straight to this pin."
              : "Tap anywhere on the map or search above to pick your street address."}
        </p>
      </div>
    </div>
  );
}

export function DeliveryPinpointModal({
  open,
  onOpenChange,
  value,
  onConfirm,
  title = "Pinpoint your delivery location",
  subtitle = "Search an Accra street or landmark, or tap / drag the green pin directly onto your gate or building.",
  addressLabel = "Delivery address / landmark",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: VendorLocationValue;
  onConfirm: (next: VendorLocationValue) => void;
  title?: string;
  subtitle?: string;
  addressLabel?: string;
}) {
  const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ?? "";
  const mapId =
    import.meta.env["VITE_GOOGLE_MAPS_MAP_ID"]?.trim() ||
    import.meta.env["VITE_GOOGLE_MAP_ID"]?.trim() ||
    import.meta.env["VITE_GOOGLE_MAPS_ID"]?.trim() ||
    "DEMO_MAP_ID";
  const [pin, setPin] = useState<LatLngLiteral>(() =>
    value.lat != null && value.lng != null
      ? { lat: value.lat, lng: value.lng }
      : ACCRA_DEFAULT_KITCHEN,
  );
  const [draftAddress, setDraftAddress] = useState(value.address);
  const [draftPlaceId, setDraftPlaceId] = useState(value.placeId);
  const [locating, setLocating] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const geocodeSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setPin(
      value.lat != null && value.lng != null
        ? { lat: value.lat, lng: value.lng }
        : ACCRA_DEFAULT_KITCHEN,
    );
    setDraftAddress(value.address);
    setDraftPlaceId(value.placeId);
  }, [open, value.lat, value.lng, value.address, value.placeId]);

  const resolvePinAddress = useCallback(async (coords: LatLngLiteral) => {
    const seq = ++geocodeSeqRef.current;
    setResolvingAddress(true);
    try {
      const res = await reverseGeocodeCoordsFn({
        data: { lat: coords.lat, lng: coords.lng },
      });
      if (seq !== geocodeSeqRef.current) return;
      if (res.quotaExceeded) {
        window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
      }
      if (res.address) {
        setDraftAddress(res.address);
        setDraftPlaceId(res.placeId ?? "");
        return;
      }

      // Fallback to browser Geocoder when Vercel uses an HTTP-referrer-restricted key
      const g = (
        window as unknown as {
          google?: {
            maps?: {
              Geocoder?: new () => {
                geocode: (req: { location: LatLngLiteral }) => Promise<{
                  results?: Array<{ formatted_address?: string; place_id?: string }>;
                }>;
              };
            };
          };
        }
      ).google;
      if (g?.maps?.Geocoder) {
        const geocoder = new g.maps.Geocoder();
        const geoRes = await geocoder.geocode({ location: coords });
        if (seq !== geocodeSeqRef.current) return;
        const first = geoRes.results?.[0];
        if (first?.formatted_address) {
          setDraftAddress(first.formatted_address);
          setDraftPlaceId(first.place_id ?? "");
        }
      }
    } catch (err) {
      if (isMapsQuotaError(err)) {
        window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
      }
    } finally {
      if (seq === geocodeSeqRef.current) {
        setResolvingAddress(false);
      }
    }
  }, []);

  const handleMovePin = useCallback(
    (next: LatLngLiteral, shouldReverseGeocode = true) => {
      setPin(next);
      if (shouldReverseGeocode) {
        void resolvePinAddress(next);
      }
    },
    [resolvePinAddress],
  );

  const handleUseCurrentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setPin(next);
        void resolvePinAddress(next);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl p-4 sm:p-5 space-y-3">
        <DialogTitle className="text-base font-extrabold text-foreground">{title}</DialogTitle>
        <p className="text-xs text-muted-foreground -mt-1">{subtitle}</p>

        {apiKey ? (
          <APIProvider apiKey={apiKey} libraries={GMP_LIBRARIES} language="en" region="GH">
            <PinpointMapInner
              pin={pin}
              mapId={mapId}
              onMovePin={handleMovePin}
              onPickPlace={(picked) => {
                setDraftAddress(picked.address);
                setDraftPlaceId(picked.placeId);
              }}
            />
          </APIProvider>
        ) : (
          <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            Google Maps API key not configured. Enter your exact street address below.
          </p>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="pinpoint-addr-label" className="text-[11px] font-bold text-foreground">
              {addressLabel}
            </label>
            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locating}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#166534] hover:underline"
            >
              {locating ? <Loader2 size={12} className="animate-spin" /> : <Crosshair size={12} />}
              {locating ? "Locating…" : "Use my GPS"}
            </button>
          </div>
          <div className="relative">
            <input
              id="pinpoint-addr-label"
              className="auth-text-input !h-10 !text-xs !pr-8"
              placeholder="e.g. House 14, Oxford St, near Total station"
              value={draftAddress}
              onChange={(e) => setDraftAddress(e.target.value)}
            />
            {resolvingAddress && (
              <Loader2
                size={13}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground"
              />
            )}
          </div>
          <p className="text-[10.5px] text-muted-foreground">
            {resolvingAddress
              ? "Picking street address from Chopify Map…"
              : draftAddress.trim()
                ? "Address picked from map — tap Confirm to use it."
                : "Tap anywhere on the map or search above to pick the street address."}
          </p>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            className="outline-button min-h-[40px] px-4 text-xs font-bold"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={resolvingAddress}
            className="primary-button min-h-[40px] px-5 text-xs font-extrabold"
            onClick={() => {
              const finalAddr = draftAddress.trim() || "Accra, Ghana";
              onConfirm({
                address: finalAddr,
                placeId: draftPlaceId,
                lat: pin.lat,
                lng: pin.lng,
              });
              onOpenChange(false);
            }}
          >
            {resolvingAddress ? "Finding address…" : "Confirm pinpoint"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
