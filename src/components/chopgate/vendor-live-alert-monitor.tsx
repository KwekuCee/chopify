import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { BellRing, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";
import { getVendorPortalDataFn } from "@/lib/ops.functions";
import { supabase } from "@/lib/supabase-client";
import { buildVendorOrderAlertPushPayload, getVendorOrderAlertTag } from "@/lib/web-push";
import {
  VENDOR_ALARM_REPEAT_INTERVAL_MS,
  VENDOR_ALARM_STORAGE_KEY,
  VENDOR_WAKE_LOCK_STORAGE_KEY,
  formatVendorAlertSummary,
  getActionableUnacceptedOrders,
  playLoudVendorOrderChime,
  readStoredBoolean,
  shouldContinueVendorAlarm,
  unlockVendorAudioContext,
  writeStoredBoolean,
} from "@/lib/vendor-order-alert";

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
};

type VendorLiveAlertContextValue = {
  soundEnabled: boolean;
  keepAwake: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  audioBlocked: boolean;
  actionableCount: number;
  isAlarmRinging: boolean;
  alertSummary: string;
  toggleSound: () => Promise<void>;
  toggleKeepAwake: () => void;
  testChime: () => Promise<boolean>;
  unlockAudioAndRing: () => Promise<void>;
  clearOrderAlertNow: (orderNumber: string) => Promise<void>;
};

const VendorLiveAlertContext = createContext<VendorLiveAlertContextValue>({
  soundEnabled: true,
  keepAwake: true,
  wakeLockSupported: false,
  wakeLockActive: false,
  audioBlocked: false,
  actionableCount: 0,
  isAlarmRinging: false,
  alertSummary: "",
  toggleSound: async () => {},
  toggleKeepAwake: () => {},
  testChime: async () => false,
  unlockAudioAndRing: async () => {},
  clearOrderAlertNow: async () => {},
});

export function useVendorLiveAlert(): VendorLiveAlertContextValue {
  return useContext(VendorLiveAlertContext);
}

async function clearVendorNotificationByTag(tag: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    if (!reg) return;
    if (reg.getNotifications) {
      const open = await reg.getNotifications({ tag });
      for (const n of open) {
        n.close();
      }
    }
    reg.active?.postMessage({ type: "CLEAR_VENDOR_ORDER_NOTIFICATION", tag });
  } catch {
    // Ignore cleanup errors on restricted browsers.
  }
}

async function showVendorNotificationPinned(
  orderNumber: string,
  payload: ReturnType<typeof buildVendorOrderAlertPushPayload>,
  renotify: boolean,
): Promise<void> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return;
  }
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration("/sw.js")) ??
      (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
    if (reg.active) {
      reg.active.postMessage({
        type: "SHOW_VENDOR_ORDER_NOTIFICATION",
        payload: { ...payload, orderNumber },
        renotify,
      });
      return;
    }
    if (reg.showNotification) {
      await reg.showNotification(payload.title, {
        body: payload.body,
        icon: "/pwa-192x192.png?v=2",
        badge: "/pwa-192x192.png?v=2",
        ...(payload.tag ? { tag: payload.tag } : {}),
        requireInteraction: true,
        data: { url: "/vendor", urgent: true, repeatAlert: true, orderNumber },
      });
    }
  } catch {
    // Notification tray mirror is best-effort alongside Web Push.
  }
}

export function VendorLiveAlertProvider({ children }: { children: ReactNode }) {
  const { account } = useChopGate();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const isVendor = account?.role === "vendor";
  const vendorId = isVendor ? account.id : "";

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [keepAwake, setKeepAwake] = useState(true);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const activeAlertTagsRef = useRef<Set<string>>(new Set());
  const prevActionableIdsRef = useRef<Set<string>>(new Set());
  const hydratedRef = useRef(false);

  useEffect(() => {
    setSoundEnabled(readStoredBoolean(VENDOR_ALARM_STORAGE_KEY, true));
    setKeepAwake(readStoredBoolean(VENDOR_WAKE_LOCK_STORAGE_KEY, true));
    setWakeLockSupported(
      typeof navigator !== "undefined" &&
        "wakeLock" in navigator &&
        typeof (navigator as unknown as { wakeLock?: { request?: unknown } }).wakeLock?.request ===
          "function",
    );
  }, []);

  // Keep vendor orders fresh globally on every route when logged in as a vendor.
  // Realtime DB events handle immediate wake-up; polling acts as a gentle fallback.
  const { data: vendorPortalData } = useQuery({
    queryKey: ["vendor-portal-data", vendorId || "guest"],
    enabled: isVendor && Boolean(vendorId),
    queryFn: () => getVendorPortalDataFn(),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: false,
  });

  const actionableOrders = useMemo(
    () =>
      isVendor && vendorId
        ? getActionableUnacceptedOrders(vendorPortalData?.orders ?? [], vendorId)
        : [],
    [isVendor, vendorId, vendorPortalData?.orders],
  );
  const actionableCount = actionableOrders.length;
  const alertSummary = useMemo(
    () => formatVendorAlertSummary(actionableOrders),
    [actionableOrders],
  );
  const isAlarmRinging = shouldContinueVendorAlarm({
    isVendor,
    soundEnabled,
    actionableCount,
  });

  const playOnce = useCallback(async (): Promise<boolean> => {
    const res = await playLoudVendorOrderChime(audioCtxRef.current);
    if (res.ctx) audioCtxRef.current = res.ctx;
    setAudioBlocked(!res.played);
    return res.played;
  }, []);

  const unlockAudioAndRing = useCallback(async () => {
    const ctx = await unlockVendorAudioContext(audioCtxRef.current);
    if (ctx) audioCtxRef.current = ctx;
    if (isVendor && soundEnabled) {
      await playOnce();
    }
  }, [isVendor, soundEnabled, playOnce]);

  const testChime = useCallback(async (): Promise<boolean> => {
    const ok = await playOnce();
    if (ok) {
      toast.success("Loud vendor alarm tested — ready for live orders.");
    } else {
      toast.error("Tap anywhere on the page or allow audio in browser settings.");
    }
    return ok;
  }, [playOnce]);

  const toggleSound = useCallback(async () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    writeStoredBoolean(VENDOR_ALARM_STORAGE_KEY, next);
    if (next) {
      const ok = await playOnce();
      if (ok) toast.success("Loud looping order alarm ON.");
    } else {
      toast.info("Order alarm muted temporarily.");
    }
  }, [soundEnabled, playOnce]);

  const toggleKeepAwake = useCallback(() => {
    setKeepAwake((prev) => {
      const next = !prev;
      writeStoredBoolean(VENDOR_WAKE_LOCK_STORAGE_KEY, next);
      toast.info(
        next ? "Screen will stay awake while Chopify is open." : "Screen wake lock turned off.",
      );
      return next;
    });
  }, []);

  const clearOrderAlertNow = useCallback(async (orderNumber: string) => {
    const tag = getVendorOrderAlertTag(orderNumber);
    activeAlertTagsRef.current.delete(tag);
    await clearVendorNotificationByTag(tag);
  }, []);

  // Realtime DB events + service worker messages for immediate alert wake-up & clear.
  useEffect(() => {
    if (!isVendor || !vendorId) return;
    const channel = supabase
      .channel(`vendor-global-order-events:${vendorId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chopgate_order_events",
          filter: `vendor_id=eq.${vendorId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["vendor-portal-data", vendorId] });
        },
      )
      .subscribe();

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; tag?: string } | undefined;
      if (!data?.type) return;
      if (data.type === "VENDOR_ORDER_ALERT" || data.type === "VENDOR_ORDER_CLEARED") {
        void queryClient.invalidateQueries({ queryKey: ["vendor-portal-data", vendorId] });
        if (data.type === "VENDOR_ORDER_CLEARED" && data.tag) {
          activeAlertTagsRef.current.delete(data.tag);
        }
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    return () => {
      void supabase.removeChannel(channel);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, [isVendor, vendorId, queryClient]);

  // Keep Screen Wake Lock active while vendor app is open & visible.
  useEffect(() => {
    if (!isVendor || !keepAwake || !wakeLockSupported) {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
        setWakeLockActive(false);
      }
      return;
    }

    let cancelled = false;
    const requestLock = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      try {
        const wl = await (
          navigator as unknown as {
            wakeLock: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
          }
        ).wakeLock.request("screen");
        if (cancelled) {
          void wl.release().catch(() => {});
          return;
        }
        wakeLockRef.current = wl;
        setWakeLockActive(true);
        wl.addEventListener?.("release", () => {
          if (!cancelled) {
            wakeLockRef.current = null;
            setWakeLockActive(false);
          }
        });
      } catch {
        setWakeLockActive(false);
      }
    };

    void requestLock();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void requestLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [isVendor, keepAwake, wakeLockSupported]);

  // Unlock Web Audio cleanly on first user interaction in the installed app.
  useEffect(() => {
    if (!isVendor || !soundEnabled) return;
    const unlockOnGesture = () => {
      void unlockVendorAudioContext(audioCtxRef.current).then((ctx) => {
        if (!ctx) return;
        audioCtxRef.current = ctx;
        if (ctx.state === "running" && audioBlocked) {
          setAudioBlocked(false);
          if (actionableCount > 0) {
            void playOnce();
          }
        }
      });
    };
    window.addEventListener("pointerdown", unlockOnGesture, { passive: true });
    window.addEventListener("keydown", unlockOnGesture, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlockOnGesture);
      window.removeEventListener("keydown", unlockOnGesture);
    };
  }, [isVendor, soundEnabled, audioBlocked, actionableCount, playOnce]);

  // Mirror persistent device notification tray cards for all unaccepted orders
  // and clear them automatically the instant an order is accepted or cancelled.
  useEffect(() => {
    if (!isVendor || !vendorId || !vendorPortalData) return;

    const currentTags = new Set<string>();
    for (const order of actionableOrders) {
      const tag = getVendorOrderAlertTag(order.orderNumber);
      currentTags.add(tag);
      const isNewlyArrived = hydratedRef.current && !prevActionableIdsRef.current.has(order.id);
      if (isNewlyArrived || !activeAlertTagsRef.current.has(tag)) {
        const itemsSummary = order.items.map((item) => `${item.quantity}x ${item.name}`).join(", ");
        const payload = buildVendorOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "new",
          itemsSummary,
          foodTotalPesewas: order.foodTotalPesewas,
          customerName: order.customerName,
          paidLabel:
            order.paymentMode === "momo"
              ? order.momoConfirmed
                ? "Paid"
                : "Verify MoMo"
              : "Cash on delivery",
        });
        activeAlertTagsRef.current.add(tag);
        void showVendorNotificationPinned(order.orderNumber, payload, isNewlyArrived);
      }
      if (isNewlyArrived) {
        toast.info(`New order received: ${order.orderNumber} · ${order.customerName}`, {
          duration: 8000,
        });
      }
    }

    for (const tag of Array.from(activeAlertTagsRef.current)) {
      if (!currentTags.has(tag)) {
        activeAlertTagsRef.current.delete(tag);
        void clearVendorNotificationByTag(tag);
      }
    }

    prevActionableIdsRef.current = new Set(actionableOrders.map((o) => o.id));
    hydratedRef.current = true;
  }, [isVendor, vendorId, vendorPortalData, actionableOrders]);

  // Reset tracking cleanly when vendor signs out.
  useEffect(() => {
    if (!isVendor) {
      hydratedRef.current = false;
      prevActionableIdsRef.current = new Set();
      for (const tag of Array.from(activeAlertTagsRef.current)) {
        void clearVendorNotificationByTag(tag);
      }
      activeAlertTagsRef.current.clear();
    }
  }, [isVendor]);

  // Continuous loud looping chime until every actionable pending order is accepted.
  useEffect(() => {
    if (!isAlarmRinging) return;

    void playOnce();
    const timer = window.setInterval(() => {
      void playOnce();
    }, VENDOR_ALARM_REPEAT_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [isAlarmRinging, playOnce]);

  const value = useMemo<VendorLiveAlertContextValue>(
    () => ({
      soundEnabled,
      keepAwake,
      wakeLockSupported,
      wakeLockActive,
      audioBlocked,
      actionableCount,
      isAlarmRinging,
      alertSummary,
      toggleSound,
      toggleKeepAwake,
      testChime,
      unlockAudioAndRing,
      clearOrderAlertNow,
    }),
    [
      soundEnabled,
      keepAwake,
      wakeLockSupported,
      wakeLockActive,
      audioBlocked,
      actionableCount,
      isAlarmRinging,
      alertSummary,
      toggleSound,
      toggleKeepAwake,
      testChime,
      unlockAudioAndRing,
      clearOrderAlertNow,
    ],
  );

  const onVendorRoute = location.pathname.startsWith("/vendor");

  return (
    <VendorLiveAlertContext.Provider value={value}>
      {isVendor && actionableCount > 0 && (
        <div
          role="alert"
          aria-live="assertive"
          className="sticky top-0 z-50 border-b-2 border-[#7b1f20] bg-[#9e2a2b] px-4 py-3 text-white shadow-lg"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 animate-pulse items-center justify-center rounded-full bg-white/20">
                <BellRing className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold uppercase tracking-wide">
                  {actionableCount === 1
                    ? "New order waiting — chime active"
                    : `${actionableCount} orders waiting — chime active`}
                </div>
                <p className="truncate text-xs text-white/90">{alertSummary}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {audioBlocked && soundEnabled && (
                <button
                  type="button"
                  onClick={() => void unlockAudioAndRing()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-300 px-3.5 text-xs font-extrabold text-[#1f1714] transition hover:bg-amber-200"
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  Tap to ring loudly
                </button>
              )}
              <button
                type="button"
                onClick={() => void toggleSound()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/40 bg-white/10 px-3.5 text-xs font-bold text-white transition hover:bg-white/20"
              >
                {soundEnabled ? (
                  <>
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                    Mute alarm
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                    Turn alarm ON
                  </>
                )}
              </button>
              {!onVendorRoute && (
                <button
                  type="button"
                  onClick={() => void navigate({ to: "/vendor" })}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-extrabold text-[#9e2a2b] transition hover:bg-[#fdf6f2]"
                >
                  Open &amp; Accept
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {children}
    </VendorLiveAlertContext.Provider>
  );
}
