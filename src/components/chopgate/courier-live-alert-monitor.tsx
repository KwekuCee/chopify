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
import { BellRing, Bike, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";
import { getCourierPortalDataFn } from "@/lib/ops.functions";
import {
  COURIER_REQUIRED_BOND_PESEWAS,
  RIDER_SERVICE_CHARGE_PESEWAS,
  isCourierBondEligible,
  isCourierFullyVerified,
} from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import {
  COURIER_STANDBY_TAG,
  buildCourierOrderAlertPushPayload,
  getCourierOrderAlertTag,
} from "@/lib/web-push";
import {
  COURIER_ALARM_REPEAT_INTERVAL_MS,
  COURIER_ALARM_STORAGE_KEY,
  COURIER_STANDBY_STORAGE_KEY,
  COURIER_WAKE_LOCK_STORAGE_KEY,
  formatCourierAlertSummary,
  getUnclaimedReadyOrders,
  isCourierAlertEligible,
  playLoudCourierOrderChime,
  readCourierStoredBoolean,
  shouldContinueCourierAlarm,
  unlockCourierAudioContext,
  writeCourierStoredBoolean,
} from "@/lib/courier-order-alert";

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
};

type CourierLiveAlertContextValue = {
  eligible: boolean;
  soundEnabled: boolean;
  standbyEnabled: boolean;
  standbyActive: boolean;
  keepAwake: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  audioBlocked: boolean;
  unclaimedCount: number;
  isAlarmRinging: boolean;
  alertSummary: string;
  toggleSound: () => Promise<void>;
  toggleStandbyNotification: () => Promise<void>;
  toggleKeepAwake: () => void;
  testChime: () => Promise<boolean>;
  unlockAudioAndRing: () => Promise<void>;
  clearCourierOrderAlertNow: (orderNumber: string) => Promise<void>;
};

const CourierLiveAlertContext = createContext<CourierLiveAlertContextValue>({
  eligible: false,
  soundEnabled: true,
  standbyEnabled: true,
  standbyActive: false,
  keepAwake: true,
  wakeLockSupported: false,
  wakeLockActive: false,
  audioBlocked: false,
  unclaimedCount: 0,
  isAlarmRinging: false,
  alertSummary: "",
  toggleSound: async () => {},
  toggleStandbyNotification: async () => {},
  toggleKeepAwake: () => {},
  testChime: async () => false,
  unlockAudioAndRing: async () => {},
  clearCourierOrderAlertNow: async () => {},
});

export function useCourierLiveAlert(): CourierLiveAlertContextValue {
  return useContext(CourierLiveAlertContext);
}

async function clearCourierNotificationByTag(tag: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    if (!reg) return;
    if (reg.getNotifications) {
      const open = await reg.getNotifications({ tag });
      for (const n of open) n.close();
    }
    reg.active?.postMessage({ type: "CLEAR_COURIER_ORDER_NOTIFICATION", tag });
  } catch {
    // Ignore cleanup errors on restricted browsers.
  }
}

async function clearStandbyNotification(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    if (!reg) return;
    if (reg.getNotifications) {
      const open = await reg.getNotifications({ tag: COURIER_STANDBY_TAG });
      for (const n of open) n.close();
    }
    reg.active?.postMessage({
      type: "CLEAR_COURIER_STANDBY_NOTIFICATION",
      tag: COURIER_STANDBY_TAG,
    });
  } catch {
    // Ignore cleanup errors.
  }
}

async function showCourierStandbyNotification(isOnline: boolean): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }
  const title = isOnline
    ? "Chopify Courier · Looking for orders"
    : "Chopify Courier · Standby active";
  const body = isOnline
    ? "Active & verified — keeping Chopify Courier open for instant delivery alerts."
    : "Tap to go Online and receive loud delivery alerts & WhatsApp notifications.";

  try {
    const reg =
      (await navigator.serviceWorker.getRegistration("/sw.js")) ??
      (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
    if (reg.active) {
      reg.active.postMessage({
        type: "SHOW_COURIER_STANDBY_NOTIFICATION",
        payload: {
          title,
          body,
          url: "/courier",
          tag: COURIER_STANDBY_TAG,
          requireInteraction: true,
          renotify: false,
        },
      });
      return true;
    }
    if (reg.showNotification) {
      await reg.showNotification(title, {
        body,
        icon: "/pwa-192x192.png?v=2",
        badge: "/pwa-192x192.png?v=2",
        tag: COURIER_STANDBY_TAG,
        requireInteraction: true,
        silent: true,
        data: { url: "/courier" },
      });
      return true;
    }
  } catch {
    // Standby notification is best-effort on browsers that allow persistent notifications.
  }
  return false;
}

async function showCourierOrderNotificationPinned(
  orderNumber: string,
  payload: ReturnType<typeof buildCourierOrderAlertPushPayload>,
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
        type: "SHOW_COURIER_ORDER_NOTIFICATION",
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
        data: {
          url: `/courier?order=${encodeURIComponent(orderNumber)}`,
          urgent: true,
          repeatAlert: true,
          orderNumber,
        },
      });
    }
  } catch {
    // Notification tray mirror is best-effort alongside Web Push.
  }
}

export function CourierLiveAlertProvider({ children }: { children: ReactNode }) {
  const { account } = useChopGate();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const isCourier = account?.role === "courier";

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [standbyEnabled, setStandbyEnabled] = useState(true);
  const [standbyActive, setStandbyActive] = useState(false);
  const [keepAwake, setKeepAwake] = useState(true);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const activeAlertTagsRef = useRef<Set<string>>(new Set());
  const prevUnclaimedIdsRef = useRef<Set<string>>(new Set());
  const hydratedRef = useRef(false);

  useEffect(() => {
    setSoundEnabled(readCourierStoredBoolean(COURIER_ALARM_STORAGE_KEY, true));
    setStandbyEnabled(readCourierStoredBoolean(COURIER_STANDBY_STORAGE_KEY, true));
    setKeepAwake(readCourierStoredBoolean(COURIER_WAKE_LOCK_STORAGE_KEY, true));
    setWakeLockSupported(
      typeof navigator !== "undefined" &&
        "wakeLock" in navigator &&
        typeof (navigator as unknown as { wakeLock?: { request?: unknown } }).wakeLock?.request ===
          "function",
    );
  }, []);

  const { data: courierData } = useQuery({
    queryKey: ["courier-portal-data"],
    queryFn: () => getCourierPortalDataFn(),
    enabled: isCourier,
    refetchInterval: isCourier ? 6000 : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });

  const sec = courierData?.courierSecurity;
  const serviceChargePerDrop =
    courierData?.settings.serviceChargePesewas ?? RIDER_SERVICE_CHARGE_PESEWAS;
  const requiredBondPesewas =
    courierData?.settings.courierRequiredBondPesewas ?? COURIER_REQUIRED_BOND_PESEWAS;
  const bondPostedPesewas = sec?.securityBondPesewas ?? 0;
  const bondStatus = sec?.securityBondStatus ?? "unpaid";
  const bondSatisfied = isCourierBondEligible(
    bondStatus,
    bondPostedPesewas,
    requiredBondPesewas,
    serviceChargePerDrop,
  );
  const isVerified = isCourierFullyVerified({
    status: courierData?.courierStatus,
    livenessStatus: sec?.livenessStatus,
  });

  const eligible = isCourierAlertEligible({
    role: account?.role,
    courierStatus: courierData?.courierStatus,
    isVerified,
    bondSatisfied,
  });

  const probationGraduated = Boolean(sec?.probationGraduated);
  const isOnline = Boolean(courierData?.isOnline);

  const unclaimedReadyOrders = useMemo(() => {
    if (!eligible || !courierData?.orders) return [];
    return getUnclaimedReadyOrders(courierData.orders, probationGraduated);
  }, [eligible, courierData?.orders, probationGraduated]);

  const unclaimedCount = unclaimedReadyOrders.length;
  const isAlarmRinging = shouldContinueCourierAlarm({
    eligible,
    soundEnabled,
    unclaimedCount,
  });
  const alertSummary = useMemo(
    () => formatCourierAlertSummary(unclaimedReadyOrders),
    [unclaimedReadyOrders],
  );

  const playOnce = useCallback(async (): Promise<boolean> => {
    const res = await playLoudCourierOrderChime(audioCtxRef.current);
    audioCtxRef.current = res.ctx;
    setAudioBlocked(!res.played);
    return res.played;
  }, []);

  const unlockAudioAndRing = useCallback(async () => {
    audioCtxRef.current = await unlockCourierAudioContext(audioCtxRef.current);
    await playOnce();
  }, [playOnce]);

  const testChime = useCallback(async (): Promise<boolean> => {
    audioCtxRef.current = await unlockCourierAudioContext(audioCtxRef.current);
    return playOnce();
  }, [playOnce]);

  const toggleSound = useCallback(async () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    writeCourierStoredBoolean(COURIER_ALARM_STORAGE_KEY, next);
    if (next) {
      audioCtxRef.current = await unlockCourierAudioContext(audioCtxRef.current);
      const played = await playOnce();
      toast.success(
        played
          ? "Courier dispatch alarm enabled and tested."
          : "Alarm enabled — tap the screen once to allow loud audio on this device.",
      );
    } else {
      toast.info("Courier dispatch alarm muted.");
    }
  }, [soundEnabled, playOnce]);

  const toggleStandbyNotification = useCallback(async () => {
    const next = !standbyEnabled;
    setStandbyEnabled(next);
    writeCourierStoredBoolean(COURIER_STANDBY_STORAGE_KEY, next);
    if (!next) {
      await clearStandbyNotification();
      setStandbyActive(false);
      toast.info("Standby notification hidden.");
      return;
    }
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        await Notification.requestPermission();
      }
      if (eligible) {
        const shown = await showCourierStandbyNotification(isOnline);
        setStandbyActive(shown);
        if (shown) {
          toast.success("Chopify Courier standby notification is active.");
        }
      }
    }
  }, [standbyEnabled, eligible, isOnline]);

  const toggleKeepAwake = useCallback(() => {
    const next = !keepAwake;
    setKeepAwake(next);
    writeCourierStoredBoolean(COURIER_WAKE_LOCK_STORAGE_KEY, next);
    toast.info(
      next
        ? "Screen will stay awake while Chopify Courier is open."
        : "Normal screen sleep restored.",
    );
  }, [keepAwake]);

  const clearCourierOrderAlertNow = useCallback(async (orderNumber: string) => {
    const tag = getCourierOrderAlertTag(orderNumber);
    activeAlertTagsRef.current.delete(tag);
    await clearCourierNotificationByTag(tag);
  }, []);

  // Show persistent standby notification whenever an active, verified, bond-paid courier is logged in.
  useEffect(() => {
    if (!eligible || !standbyEnabled) {
      setStandbyActive(false);
      void clearStandbyNotification();
      return;
    }
    let cancelled = false;
    void showCourierStandbyNotification(isOnline).then((shown) => {
      if (!cancelled) setStandbyActive(shown);
    });
    return () => {
      cancelled = true;
    };
  }, [eligible, standbyEnabled, isOnline]);

  // Unlock browser audio on first pointer/key gesture so incoming courier alarms play loudly.
  useEffect(() => {
    if (!eligible) return;
    const unlockOnGesture = () => {
      void unlockCourierAudioContext(audioCtxRef.current).then((ctx) => {
        audioCtxRef.current = ctx;
        if (ctx?.state === "running") {
          setAudioBlocked(false);
        }
      });
    };
    window.addEventListener("pointerdown", unlockOnGesture, { passive: true, once: true });
    window.addEventListener("keydown", unlockOnGesture, { passive: true, once: true });
    return () => {
      window.removeEventListener("pointerdown", unlockOnGesture);
      window.removeEventListener("keydown", unlockOnGesture);
    };
  }, [eligible]);

  // Screen Wake Lock keeps courier's phone active on delivery shifts.
  useEffect(() => {
    if (!eligible || !keepAwake || !wakeLockSupported) {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;
    const acquireLock = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        const wl = (
          navigator as unknown as {
            wakeLock: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
          }
        ).wakeLock;
        const sentinel = await wl.request("screen");
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener?.("release", () => {
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    };

    void acquireLock();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void acquireLock();
        void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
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
  }, [eligible, keepAwake, wakeLockSupported, queryClient]);

  // Realtime DB listener refreshes ready orders immediately when any vendor marks an order Ready.
  useEffect(() => {
    if (!eligible || !supabase) return;
    const channel = supabase
      .channel("chopify-courier-live-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
      })
      .subscribe();
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [eligible, queryClient]);

  // Service worker message listener triggers an immediate refresh & chime on COURIER_ORDER_ALERT.
  useEffect(() => {
    if (!eligible || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data?.type === "COURIER_ORDER_ALERT") {
        void queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] });
        if (soundEnabled) {
          void playOnce();
        }
      }
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    };
  }, [eligible, soundEnabled, playOnce, queryClient]);

  // Sync pinned tray notifications for unclaimed ready orders and clear once claimed.
  useEffect(() => {
    if (!eligible || !courierData) return;
    const currentTags = new Set<string>();
    const prevIds = prevUnclaimedIdsRef.current;

    for (const order of unclaimedReadyOrders) {
      const tag = getCourierOrderAlertTag(order.orderNumber);
      currentTags.add(tag);
      const isNewlyReady = hydratedRef.current && !prevIds.has(order.id);
      if (isNewlyReady || !activeAlertTagsRef.current.has(tag)) {
        const dropTypeLabel = order.deliveryType === "office" ? "Office drop" : "Gate handover";
        const payload = buildCourierOrderAlertPushPayload({
          orderNumber: order.orderNumber,
          stage: "ready",
          vendorName: order.vendorName,
          dropTypeLabel,
          deliveryFeePesewas: order.deliveryFeePesewas,
        });
        activeAlertTagsRef.current.add(tag);
        void showCourierOrderNotificationPinned(order.orderNumber, payload, isNewlyReady);
      }
      if (isNewlyReady) {
        toast.info(`Delivery ready: ${order.orderNumber} · ${order.vendorName}`, {
          duration: 8000,
        });
      }
    }

    for (const tag of Array.from(activeAlertTagsRef.current)) {
      if (!currentTags.has(tag)) {
        activeAlertTagsRef.current.delete(tag);
        void clearCourierNotificationByTag(tag);
      }
    }

    prevUnclaimedIdsRef.current = new Set(unclaimedReadyOrders.map((o) => o.id));
    hydratedRef.current = true;
  }, [eligible, courierData, unclaimedReadyOrders]);

  // Reset state cleanly when courier signs out or becomes ineligible.
  useEffect(() => {
    if (!eligible) {
      hydratedRef.current = false;
      prevUnclaimedIdsRef.current = new Set();
      for (const tag of Array.from(activeAlertTagsRef.current)) {
        void clearCourierNotificationByTag(tag);
      }
      activeAlertTagsRef.current.clear();
    }
  }, [eligible]);

  // Continuous loud branded courier ringtone until run is accepted/claimed or muted.
  useEffect(() => {
    if (!isAlarmRinging) return;
    void playOnce();
    const timer = window.setInterval(() => {
      void playOnce();
    }, COURIER_ALARM_REPEAT_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [isAlarmRinging, playOnce]);

  const value = useMemo<CourierLiveAlertContextValue>(
    () => ({
      eligible,
      soundEnabled,
      standbyEnabled,
      standbyActive,
      keepAwake,
      wakeLockSupported,
      wakeLockActive,
      audioBlocked,
      unclaimedCount,
      isAlarmRinging,
      alertSummary,
      toggleSound,
      toggleStandbyNotification,
      toggleKeepAwake,
      testChime,
      unlockAudioAndRing,
      clearCourierOrderAlertNow,
    }),
    [
      eligible,
      soundEnabled,
      standbyEnabled,
      standbyActive,
      keepAwake,
      wakeLockSupported,
      wakeLockActive,
      audioBlocked,
      unclaimedCount,
      isAlarmRinging,
      alertSummary,
      toggleSound,
      toggleStandbyNotification,
      toggleKeepAwake,
      testChime,
      unlockAudioAndRing,
      clearCourierOrderAlertNow,
    ],
  );

  const onCourierRoute = location.pathname.startsWith("/courier");

  return (
    <CourierLiveAlertContext.Provider value={value}>
      {eligible && unclaimedCount > 0 && (
        <div
          role="alert"
          aria-live="assertive"
          className="sticky top-0 z-50 border-b-2 border-[#0f5132] bg-[#0f766e] px-4 py-3 text-white shadow-lg"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 animate-pulse items-center justify-center rounded-full bg-white/20">
                <BellRing className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-extrabold uppercase tracking-wide">
                  <Bike className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {unclaimedCount === 1
                    ? "Delivery ready — tap to accept"
                    : `${unclaimedCount} deliveries ready — tap to accept`}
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
              {!onCourierRoute && (
                <button
                  type="button"
                  onClick={() => void navigate({ to: "/courier" })}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-extrabold text-[#0f766e] transition hover:bg-[#f0fdfa]"
                >
                  Open &amp; Accept
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {children}
    </CourierLiveAlertContext.Provider>
  );
}
