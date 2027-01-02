import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  APIProvider,
  APILoadingStatus,
  useApiLoadingStatus,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import { MapPin, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { reportAndFormatError } from "@/lib/user-errors";
import { GMP_LIBRARIES } from "@/lib/live-tracking";

export type VendorLocationValue = {
  address: string;
  placeId: string;
  lat: number | null;
  lng: number | null;
};

type Props = {
  value: VendorLocationValue;
  onChange: (next: VendorLocationValue) => void;
  placeholder?: string;
  selectedLabel?: string;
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
          const rawMsg = err instanceof Error ? err.message : String(err ?? "");
          if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|Quota|429/i.test(rawMsg)) {
            window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
          }
          const safeMsg = reportAndFormatError(
            "location-picker.autocomplete",
            err,
            "We couldn't load location suggestions right now. Type your address manually or retry.",
            "general",
          );
          setSuggestions([]);
          setIsLoading(false);
          setError(new Error(safeMsg));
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

function VendorLocationAutocompleteInner({ value, onChange, placeholder, selectedLabel }: Props) {
  const placesLib = useMapsLibrary("places") as PlacesLibraryShape | null;
  const loadingStatus = useApiLoadingStatus();
  const [searchInput, setSearchInput] = useState(value.address);

  useEffect(() => {
    if (value.address && !searchInput) {
      setSearchInput(value.address);
    }
  }, [value.address, searchInput]);

  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(
    searchInput,
    ["gh"],
  );

  const handleSuggestionSelect = useCallback(
    async (suggestion: AutocompleteSuggestionItem) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      try {
        await place.fetchFields({
          fields: ["displayName", "formattedAddress", "location"],
        });
        const loc = place.location;
        const lat = loc ? loc.lat() : null;
        const lng = loc ? loc.lng() : null;
        const address =
          place.formattedAddress || place.displayName || suggestion.placePrediction.text.text;
        onChange({
          address,
          placeId: place.id ?? suggestion.placePrediction.placeId ?? "",
          lat,
          lng,
        });
        setSearchInput(address);
        resetSession();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? "");
        if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|Quota|429/i.test(msg)) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        }
        console.error("Place detail fetch halted:", err);
        toast.error("Could not load details for that location. Please choose another suggestion.");
      }
    },
    [onChange, placesLib, resetSession],
  );

  if (
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="space-y-2">
        <div className="preview-alert">
          <strong>Google location suggestions unavailable</strong>
        </div>
        <input
          className="auth-text-input"
          aria-label="Shop street address"
          placeholder="e.g. Oxford Street, Osu, Accra"
          value={value.address}
          onChange={(e) =>
            onChange({
              ...value,
              address: e.target.value,
            })
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <div className="search-field">
          <Search size={15} />
          <input
            type="text"
            aria-label={selectedLabel || "Search your address or landmark"}
            placeholder={
              placeholder || "Start typing your location in Ghana (e.g. Osu Night Market, Accra)..."
            }
            value={searchInput}
            onInput={(e: FormEvent<HTMLInputElement>) => {
              const nextText = e.currentTarget.value;
              setSearchInput(nextText);
              onChange({
                address: nextText,
                placeId: "",
                lat: null,
                lng: null,
              });
            }}
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear location search"
              className="rounded p-1 text-muted-foreground hover:bg-muted"
              onClick={() => {
                setSearchInput("");
                resetSession();
                onChange({ address: "", placeId: "", lat: null, lng: null });
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {error && (
          <div className="mt-1 flex items-center gap-2 text-xs text-destructive" role="alert">
            <span>Location lookup failed.</span>
            <button
              type="button"
              className="text-button inline-flex items-center gap-1"
              onClick={retry}
            >
              <RefreshCw size={11} /> Retry
            </button>
          </div>
        )}
        {isLoading && <p className="small muted mt-1">Searching Ghana locations...</p>}
        {suggestions.length > 0 && (
          <ul
            role="listbox"
            aria-label="Google location suggestions"
            className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-card shadow-md"
          >
            {suggestions.map((suggestion) => {
              const pred = suggestion.placePrediction;
              if (!pred) return null;
              return (
                <li key={pred.placeId || pred.text.text}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-2 border-b border-border px-3 py-2.5 text-left text-xs hover:bg-muted last:border-b-0"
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

      {(value.address || value.placeId) && (
        <div className="rounded-lg border border-border bg-background p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              <MapPin size={13} className="mr-1 inline text-primary" />
              {selectedLabel || "Selected kitchen location"}
            </span>
            {value.placeId && (
              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                Verified Google place
              </span>
            )}
          </div>
          {value.address && <p className="mt-1 text-foreground">{value.address}</p>}
        </div>
      )}
    </div>
  );
}

export function VendorLocationPicker({ value, onChange, placeholder, selectedLabel }: Props) {
  const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim() ?? "";

  if (!apiKey) {
    return (
      <div className="space-y-2">
        <input
          className="auth-text-input"
          aria-label={selectedLabel || "Street address"}
          placeholder={placeholder || "e.g. Oxford Street, Osu, Accra"}
          value={value.address}
          onChange={(e) =>
            onChange({
              ...value,
              address: e.target.value,
            })
          }
        />
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={GMP_LIBRARIES} language="en" region="GH">
      <VendorLocationAutocompleteInner
        value={value}
        onChange={onChange}
        {...(placeholder !== undefined ? { placeholder } : {})}
        {...(selectedLabel !== undefined ? { selectedLabel } : {})}
      />
    </APIProvider>
  );
}
