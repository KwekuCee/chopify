import { useCallback, useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { RefreshCw } from "lucide-react";
import {
  APP_UPDATE_CHECK_INTERVAL_MS,
  APP_UPDATE_EVENT,
  APP_UPDATE_MIN_FOCUS_GAP_MS,
  fetchRemoteAppBuildId,
  getCurrentAppBuildId,
  isNewAppVersionAvailable,
  performHardAppRefresh,
  shouldCheckForUpdate,
  stripRefreshQueryParam,
} from "@/lib/app-update";
import { BrandLogo } from "./brand-logo";

export function AppUpdateModal() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [targetBuildId, setTargetBuildId] = useState<string | undefined>(undefined);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);

  const lastCheckedRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);

  const triggerUpdate = useCallback((remoteBuildId?: string) => {
    setTargetBuildId((prev) => remoteBuildId?.trim() || prev);
    setUpdateAvailable(true);
  }, []);

  const checkVersion = useCallback(
    async (force: boolean = false) => {
      if (typeof window === "undefined") return;
      if (inFlightRef.current) return;
      const now = Date.now();
      if (
        !force &&
        !shouldCheckForUpdate(lastCheckedRef.current, now, APP_UPDATE_MIN_FOCUS_GAP_MS)
      ) {
        return;
      }

      inFlightRef.current = true;
      lastCheckedRef.current = now;
      try {
        const [remoteBuildId] = await Promise.all([
          fetchRemoteAppBuildId(),
          (async () => {
            if (!("serviceWorker" in navigator)) return;
            try {
              const reg = await navigator.serviceWorker.getRegistration("/sw.js");
              if (!reg) return;
              if (reg.waiting) {
                triggerUpdate("sw-update");
                return;
              }
              await reg.update();
              if (reg.waiting) {
                triggerUpdate("sw-update");
              }
            } catch {
              // Ignore service worker update check errors on restricted browsers.
            }
          })(),
        ]);

        const currentBuildId = getCurrentAppBuildId();
        if (isNewAppVersionAvailable(currentBuildId, remoteBuildId)) {
          triggerUpdate(remoteBuildId ?? undefined);
        }
      } finally {
        inFlightRef.current = false;
      }
    },
    [triggerUpdate],
  );

  // Clean transient cache-busting query param from the address bar after reload.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cleaned = stripRefreshQueryParam(window.location.href);
    if (cleaned) {
      try {
        window.history.replaceState(window.history.state, "", cleaned);
      } catch {
        // Ignore history API errors in restricted webviews.
      }
    }
  }, []);

  // Poll on mount, app resume, focus, reconnect, and periodically while visible.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const initialTimer = window.setTimeout(() => {
      void checkVersion(true);
    }, 600);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkVersion(false);
      }
    };
    const handleFocus = () => {
      void checkVersion(false);
    };
    const handleOnline = () => {
      void checkVersion(true);
    };
    const handleCustomUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ buildId?: string }>).detail;
      triggerUpdate(detail?.buildId);
    };
    const handlePreloadError = (event: Event) => {
      event.preventDefault();
      triggerUpdate("chunk-update");
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener(APP_UPDATE_EVENT, handleCustomUpdate);
    window.addEventListener("vite:preloadError", handlePreloadError);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkVersion(false);
      }
    }, APP_UPDATE_CHECK_INTERVAL_MS);

    let cleanupSw: (() => void) | undefined;
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration("/sw.js")
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting && navigator.serviceWorker.controller) {
            triggerUpdate("sw-update");
          }
          const handleUpdateFound = () => {
            const installing = reg.installing;
            if (!installing) return;
            const handleStateChange = () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                triggerUpdate("sw-update");
              }
            };
            installing.addEventListener("statechange", handleStateChange);
          };
          reg.addEventListener("updatefound", handleUpdateFound);
          cleanupSw = () => {
            reg.removeEventListener("updatefound", handleUpdateFound);
          };
        })
        .catch(() => {
          // Ignore registration access errors.
        });
    }

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener(APP_UPDATE_EVENT, handleCustomUpdate);
      window.removeEventListener("vite:preloadError", handlePreloadError);
      cleanupSw?.();
    };
  }, [checkVersion, triggerUpdate]);

  const handleReload = useCallback(async () => {
    if (reloading) return;
    setReloading(true);
    setReloadError(null);
    try {
      await performHardAppRefresh(targetBuildId);
    } catch {
      setReloading(false);
      setReloadError("Could not finish refreshing automatically. Please tap Reload again.");
    }
  }, [reloading, targetBuildId]);

  return (
    <DialogPrimitive.Root open={updateAvailable}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[140] bg-black/70 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-testid="app-update-modal"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed left-1/2 top-1/2 z-[140] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-6 text-center text-card-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="mx-auto mb-4 flex justify-center">
            <BrandLogo className="h-7 w-auto object-contain" />
          </div>

          <div
            className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary"
            aria-hidden="true"
          >
            <RefreshCw className={`h-5 w-5 ${reloading ? "animate-spin" : ""}`} />
          </div>

          <DialogPrimitive.Title className="text-lg font-bold tracking-tight text-foreground">
            New version available
          </DialogPrimitive.Title>

          <DialogPrimitive.Description className="mt-2 text-balance text-sm leading-relaxed text-muted-foreground">
            A fresh update of Chopify is ready. Reload to clear cached data and cookies and open the
            latest version.
          </DialogPrimitive.Description>

          <p className="mt-3 text-xs text-muted-foreground">
            You may need to sign back in after reloading.
          </p>

          {reloadError && (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {reloadError}
            </p>
          )}

          <button
            type="button"
            onClick={() => {
              void handleReload();
            }}
            disabled={reloading}
            data-testid="app-update-reload-button"
            className="mt-5 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-80"
          >
            <RefreshCw className={`h-4 w-4 ${reloading ? "animate-spin" : ""}`} />
            <span>{reloading ? "Updating Chopify…" : "Reload app"}</span>
          </button>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
