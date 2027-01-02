import { useEffect, useState } from "react";
import { LocateFixed, X } from "lucide-react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";

const DISMISS_KEY = "chopify_location_prompt_dismissed_v1";

/**
 * Non-blocking location permission prompt shown to signed-in customers, couriers, and vendors
 * when browser geolocation permission has not yet been granted so live tracking and navigation
 * work seamlessly across the app.
 */
export function LocationPermissionPrompt() {
  const { account } = useChopGate();
  const [visible, setVisible] = useState(false);
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    if (!account || typeof window === "undefined" || !navigator.geolocation) {
      setVisible(false);
      return;
    }
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {
      // Ignore storage access errors
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (navigator.permissions?.query) {
        navigator.permissions
          .query({ name: "geolocation" as PermissionName })
          .then((status) => {
            if (!cancelled && status.state === "prompt") {
              setVisible(true);
            }
          })
          .catch(() => {
            if (!cancelled) setVisible(true);
          });
      } else {
        setVisible(true);
      }
    }, 3_500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [account]);

  if (!visible || !account) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore storage access errors
    }
  };

  const handleEnable = () => {
    if (!navigator.geolocation) {
      dismiss();
      return;
    }
    setRequesting(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setRequesting(false);
        try {
          window.sessionStorage.setItem(
            "chopify_exact_device_gps",
            JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              capturedAt: Date.now(),
            }),
          );
        } catch {
          // Ignore storage access errors
        }
        dismiss();
        toast.success("Exact device location enabled for live Chopify maps and distance pricing.");
      },
      () => {
        setRequesting(false);
        dismiss();
        toast.info("Location access skipped — you can enable it anytime in your browser settings.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
    );
  };

  return (
    <div
      role="region"
      aria-label="Enable location permission"
      className="fixed bottom-20 left-3 right-3 z-40 mx-auto max-w-md rounded-2xl border border-[#d6e4db] bg-[#10261a]/95 px-3.5 py-2.5 text-white shadow-xl backdrop-blur-md md:bottom-5 md:left-auto md:right-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15 text-[#fde047]">
            <LocateFixed size={16} />
          </span>
          <div className="min-w-0">
            <strong className="block truncate text-xs font-extrabold">
              Enable location for live maps
            </strong>
            <span className="block truncate text-[11px] text-white/75">
              Track routes, pickup pins &amp; rider ETA accurately
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={requesting}
            onClick={handleEnable}
            className="min-h-[34px] rounded-xl bg-[#fde047] px-3 text-xs font-extrabold text-[#10261a] transition hover:bg-[#fef08a]"
          >
            {requesting ? "…" : "Allow"}
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss location prompt"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
