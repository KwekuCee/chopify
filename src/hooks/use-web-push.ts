import { useCallback, useEffect, useState } from "react";
import { urlBase64ToUint8Array } from "@/lib/web-push";
import {
  getMyWebPushStatusFn,
  getWebPushConfigFn,
  subscribeWebPushFn,
  unsubscribeWebPushFn,
} from "@/lib/ops.functions";

export type WebPushClientState = {
  supported: boolean;
  configured: boolean;
  loading: boolean;
  busy: boolean;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
  deviceCount: number;
  isIOS: boolean;
  isStandalone: boolean;
  error: string | null;
};

export function useWebPush(isAuthenticated: boolean) {
  const [state, setState] = useState<WebPushClientState>({
    supported: false,
    configured: false,
    loading: true,
    busy: false,
    permission: "unsupported",
    subscribed: false,
    deviceCount: 0,
    isIOS: false,
    isStandalone: false,
    error: null,
  });
  const [publicKey, setPublicKey] = useState("");

  const refresh = useCallback(async () => {
    if (typeof window === "undefined") return;
    const supported =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const ua = navigator.userAgent.toLowerCase();
    const isIOS = /iphone|ipad|ipod/.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;

    let endpoint = "";
    let hasBrowserSub = false;
    if (supported) {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const existing = await reg?.pushManager?.getSubscription();
        if (existing) {
          endpoint = existing.endpoint;
          hasBrowserSub = true;
        }
      } catch {
        // Ignore registration check errors during initial mount.
      }
    }

    try {
      const cfg = await getWebPushConfigFn();
      const envFallback = (import.meta.env["VITE_VAPID_PUBLIC_KEY"] as string | undefined) || "";
      const resolvedKey = cfg.publicKey || envFallback;
      setPublicKey(resolvedKey);

      let deviceCount = 0;
      let serverSubscribed = false;
      if (isAuthenticated) {
        const status = await getMyWebPushStatusFn({
          data: endpoint ? { endpoint } : undefined,
        });
        deviceCount = status.deviceCount;
        serverSubscribed = status.thisDeviceSubscribed;
      }

      setState({
        supported,
        configured: Boolean(cfg.configured && resolvedKey),
        loading: false,
        busy: false,
        permission: supported ? Notification.permission : "unsupported",
        subscribed: Boolean(hasBrowserSub && (!isAuthenticated || serverSubscribed)),
        deviceCount,
        isIOS,
        isStandalone,
        error: null,
      });
    } catch {
      setState((prev) => ({
        ...prev,
        supported,
        loading: false,
        permission: supported ? Notification.permission : "unsupported",
        isIOS,
        isStandalone,
      }));
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enablePush = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!isAuthenticated) {
      return { ok: false, message: "Sign in first to enable push notifications." };
    }
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      return {
        ok: false,
        message: "This browser does not support Web Push notifications.",
      };
    }
    if (!publicKey) {
      return {
        ok: false,
        message:
          "Web Push is not configured on the server yet (add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY).",
      };
    }

    setState((prev) => ({ ...prev, busy: true, error: null }));
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        const msg =
          permission === "denied"
            ? "Notifications are blocked in your browser settings. Allow notifications for Chopify and try again."
            : "Notification permission was dismissed.";
        setState((prev) => ({ ...prev, busy: false, permission, error: msg }));
        return { ok: false, message: msg };
      }

      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        const applicationServerKey = urlBase64ToUint8Array(publicKey);
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey.buffer.slice(
            applicationServerKey.byteOffset,
            applicationServerKey.byteOffset + applicationServerKey.byteLength,
          ) as ArrayBuffer,
        });
      }

      const json = subscription.toJSON();
      const p256dh = json.keys?.["p256dh"] ?? "";
      const auth = json.keys?.["auth"] ?? "";
      const res = await subscribeWebPushFn({
        data: {
          endpoint: subscription.endpoint,
          keys: { p256dh, auth },
          userAgent: navigator.userAgent.slice(0, 200),
        },
      });
      if (!res.ok) {
        setState((prev) => ({ ...prev, busy: false, permission, error: res.message }));
        return { ok: false, message: res.message };
      }

      await refresh();
      return {
        ok: true,
        message: "Push notifications enabled on this device.",
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not enable Web Push on this device.";
      setState((prev) => ({ ...prev, busy: false, error: msg }));
      return { ok: false, message: msg };
    }
  }, [isAuthenticated, publicKey, refresh]);

  const disablePush = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    setState((prev) => ({ ...prev, busy: true, error: null }));
    try {
      if (typeof window !== "undefined" && "serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration("/sw.js");
        const existing = await registration?.pushManager?.getSubscription();
        if (existing) {
          const endpoint = existing.endpoint;
          await existing.unsubscribe();
          if (isAuthenticated) {
            await unsubscribeWebPushFn({ data: { endpoint } });
          }
        }
      }
      await refresh();
      return { ok: true, message: "Push notifications turned off for this device." };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not disable push notifications.";
      setState((prev) => ({ ...prev, busy: false, error: msg }));
      return { ok: false, message: msg };
    }
  }, [isAuthenticated, refresh]);

  return {
    ...state,
    refresh,
    enablePush,
    disablePush,
  };
}
