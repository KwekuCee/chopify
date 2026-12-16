import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMapsLibrary,
  type MapCameraChangedEvent,
  type MapCameraProps,
  type MapMouseEvent,
} from "@vis.gl/react-google-maps";
import { Crosshair, MapPin, Search, RefreshCw } from "lucide-react";
import { reverseGeocodeFn } from "@/lib/auth.functions";
import { toast } from "sonner";

export type VendorLocationValue = {
  address: string;
  placeId: string;
  lat: number | null;
  lng: number | null;
};

type Props = {
  value: VendorLocationValue;
  onChange: (next: VendorLocationValue) => void;
};

type PlaceResult = {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: { lat: () => number; lng: () => number };
  fetchFields: (opts: { fields: string[] }) => Promise<void>;
};

type PlacePrediction = {
  placeId?: string;
  text: { text: string };
  toPlace: () => PlaceResult;
};

type AutocompleteSuggestionItem = {
  placePrediction?: PlacePrediction | null;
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

const ACCRA_DEFAULT_CENTER = { lat: 5.5542, lng: -0.1932 };
const DEMO_MAP_ID = "DEMO_MAP_ID";
const ATTRIBUTION_IDS = ["gmp_mcp_codeassist_v1_aistudio"];

function useAutocompleteSuggestions(inputString: string, includedRegionCodes: string[] = ["gh"]) {
  const placesLib = useMapsLibrary("places") as PlacesLibraryShape | null;
  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();
  const regionKey = includedRegionCodes.join(",");

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed === "") {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${regionKey}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request = {
        input: trimmed,
        ...(regionKey ? { includedRegionCodes: regionKey.split(",") } : {}),
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          setError(err instanceof Error ? err : new Error(String(err)));
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, regionKey, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return { suggestions, isLoading, error, retry, resetSession };
}

function VendorMapInner({ value, onChange }: Props) {
  const placesLib = useMapsLibrary("places") as PlacesLibraryShape | null;
  const loadingStatus = useApiLoadingStatus();
  const [searchInput, setSearchInput] = useState("");
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);

  const hasValidCoords =
    value.lat !== null &&
    value.lng !== null &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lng);

  const pinPosition = hasValidCoords
    ? { lat: value.lat as number, lng: value.lng as number }
    : ACCRA_DEFAULT_CENTER;

  const [cameraProps, setCameraProps] = useState<MapCameraProps>({
    center: pinPosition,
    zoom: hasValidCoords ? 16 : 13,
  });

  const lastSyncedCoordsRef = useRef<string | null>(
    hasValidCoords ? `${value.lat},${value.lng}` : null,
  );

  useEffect(() => {
    if (!hasValidCoords) return;
    const key = `${value.lat},${value.lng}`;
    if (lastSyncedCoordsRef.current === key) return;
    lastSyncedCoordsRef.current = key;
    setCameraProps({
      center: { lat: value.lat as number, lng: value.lng as number },
      zoom: 16,
    });
  }, [hasValidCoords, value.lat, value.lng]);

  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(
    searchInput,
    ["gh"],
  );

  useEffect(() => {
    if (loadingStatus === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
    }
  }, [loadingStatus]);

  const handleCameraChange = useCallback((ev: MapCameraChangedEvent) => {
    setCameraProps({
      center: ev.detail.center,
      zoom: ev.detail.zoom,
    });
  }, []);

  const updateCoordinates = useCallback(
    async (lat: number, lng: number) => {
      setCameraProps((prev) => ({
        ...prev,
        center: { lat, lng },
        zoom: Math.max(prev.zoom ?? 15, 15),
      }));
      setGeocoding(true);
      try {
        const res = await reverseGeocodeFn({ data: { lat, lng } });
        if (res.quotaExceeded) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        }
        onChange({
          address: res.formattedAddress,
          placeId: res.placeId,
          lat,
          lng,
        });
      } catch {
        onChange({
          address: value.address || `Accra (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
          placeId: value.placeId,
          lat,
          lng,
        });
      } finally {
        setGeocoding(false);
      }
    },
    [onChange, value.address, value.placeId],
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail.latLng;
      if (!latLng) return;
      void updateCoordinates(latLng.lat, latLng.lng);
    },
    [updateCoordinates],
  );

  const handleSuggestionSelect = useCallback(
    async (suggestion: AutocompleteSuggestionItem) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      try {
        await place.fetchFields({
          fields: ["displayName", "formattedAddress", "location", "viewport"],
        });
        const loc = place.location;
        if (!loc) return;
        const lat = loc.lat();
        const lng = loc.lng();
        const address =
          place.formattedAddress || place.displayName || suggestion.placePrediction.text.text;
        onChange({
          address,
          placeId: place.id ?? suggestion.placePrediction.placeId ?? "",
          lat,
          lng,
        });
        setCameraProps({ center: { lat, lng }, zoom: 16 });
        setSearchInput("");
        resetSession();
      } catch (err) {
        console.error("Place detail fetch halted:", err);
        toast.error("Could not load details for that place. Try clicking the map pin instead.");
      }
    },
    [onChange, placesLib, resetSession],
  );

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Geolocation is not supported by your browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        void updateCoordinates(pos.coords.latitude, pos.coords.longitude);
        toast.success("Pinned your current kitchen location.");
      },
      () => {
        setLocating(false);
        toast.error("Location permission denied. Search or click the map to pin your shop.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  if (
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="preview-alert">
        <strong>Google Maps preview unavailable</strong>
        <p>
          You can still enter your shop street address manually below while Maps access is restored.
        </p>
        <input
          className="auth-text-input mt-3"
          aria-label="Shop street address"
          placeholder="e.g. Oxford Street, Osu, Accra"
          value={value.address}
          onChange={(e) =>
            onChange({
              ...value,
              address: e.target.value,
              lat: value.lat ?? ACCRA_DEFAULT_CENTER.lat,
              lng: value.lng ?? ACCRA_DEFAULT_CENTER.lng,
            })
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <div className="search-field">
            <Search size={15} />
            <input
              type="text"
              aria-label="Search your shop address or landmark"
              placeholder="Search shop location in Accra (e.g. Osu Night Market)..."
              value={searchInput}
              onInput={(e: FormEvent<HTMLInputElement>) => setSearchInput(e.currentTarget.value)}
            />
          </div>
          {error && (
            <div className="mt-1 flex items-center gap-2 text-xs text-destructive" role="alert">
              <span>Search failed.</span>
              <button
                type="button"
                className="text-button inline-flex items-center gap-1"
                onClick={retry}
              >
                <RefreshCw size={11} /> Retry
              </button>
            </div>
          )}
          {isLoading && <p className="small muted mt-1">Searching Accra places...</p>}
          {suggestions.length > 0 && (
            <ul className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-card shadow-md">
              {suggestions.map((suggestion) => {
                const pred = suggestion.placePrediction;
                if (!pred) return null;
                return (
                  <li key={pred.placeId || pred.text.text}>
                    <button
                      type="button"
                      className="flex w-full items-start gap-2 border-b border-border px-3 py-2 text-left text-xs hover:bg-muted last:border-b-0"
                      onClick={() => void handleSuggestionSelect(suggestion)}
                    >
                      <MapPin size={14} className="mt-0.5 shrink-0 text-primary" />
                      <span>{pred.text.text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <button
          type="button"
          className="outline-button shrink-0"
          disabled={locating}
          onClick={handleUseMyLocation}
        >
          <Crosshair size={15} />
          {locating ? "Locating..." : "Use current GPS"}
        </button>
      </div>

      <div className="h-[320px] w-full overflow-hidden rounded-xl border border-border bg-muted">
        <GoogleMap
          {...cameraProps}
          mapId={DEMO_MAP_ID}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          onCameraChanged={handleCameraChange}
          onClick={handleMapClick}
          internalUsageAttributionIds={ATTRIBUTION_IDS}
          className="h-full w-full"
        >
          <AdvancedMarker
            position={pinPosition}
            draggable
            title={value.address || "Drag or click map to set kitchen pin"}
            onDragEnd={(ev) => {
              const pos = ev.latLng;
              if (!pos) return;
              const lat = typeof pos.lat === "function" ? pos.lat() : Number(pos.lat);
              const lng = typeof pos.lng === "function" ? pos.lng() : Number(pos.lng);
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                void updateCoordinates(lat, lng);
              }
            }}
          >
            <div className="pointer-events-none select-none drop-shadow-md">
              <svg
                width="34"
                height="42"
                viewBox="0 0 34 42"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M17 1C8.71573 1 2 7.71573 2 16C2 26.5 17 41 17 41C17 41 32 26.5 32 16C32 7.71573 25.2843 1 17 1Z"
                  fill="#B43227"
                  stroke="#7F1D1D"
                  strokeWidth="2"
                />
                <circle cx="17" cy="16" r="5.5" fill="#FFFFFF" />
              </svg>
            </div>
          </AdvancedMarker>
        </GoogleMap>
      </div>

      <div className="rounded-lg border border-border bg-background p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-foreground">
            <MapPin size={13} className="mr-1 inline text-primary" />
            Selected shop location
          </span>
          {geocoding && <span className="muted">Looking up street address...</span>}
        </div>
        <p className="mt-1 text-foreground">
          {value.address || "Click anywhere on the map or search above to pin your shop."}
        </p>
        {value.lat !== null && value.lng !== null && (
          <p className="muted mt-0.5">
            Coordinates: {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
          </p>
        )}
      </div>
    </div>
  );
}

export function VendorLocationPicker({ value, onChange }: Props) {
  const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ?? "";

  if (!apiKey) {
    return (
      <div className="preview-alert">
        <strong>Google Maps API key not configured</strong>
        <p>Enter your shop street address manually for now.</p>
        <input
          className="auth-text-input mt-3"
          aria-label="Shop street address"
          placeholder="e.g. Oxford Street, Osu, Accra"
          value={value.address}
          onChange={(e) =>
            onChange({
              ...value,
              address: e.target.value,
              lat: value.lat ?? ACCRA_DEFAULT_CENTER.lat,
              lng: value.lng ?? ACCRA_DEFAULT_CENTER.lng,
            })
          }
        />
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={["places", "marker"]} language="en" region="GH">
      <VendorMapInner value={value} onChange={onChange} />
    </APIProvider>
  );
}
