/* Chopify Web Push Service Worker — persistent order tracking & safe navigation. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (self.caches && self.caches.keys) {
        try {
          const cacheNames = await self.caches.keys();
          await Promise.all(cacheNames.map((name) => self.caches.delete(name)));
        } catch {
          // Ignore cache cleanup errors on restricted browsers.
        }
      }
      await self.clients.claim();
    })(),
  );
});

function sanitizeNotificationUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "/orders";
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/orders";
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin !== self.location.origin) return "/orders";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/orders";
  }
}

function sanitizeActions(rawActions) {
  if (!Array.isArray(rawActions)) return [];
  return rawActions
    .filter(
      (item) =>
        item &&
        typeof item.action === "string" &&
        typeof item.title === "string" &&
        item.action.trim() &&
        item.title.trim(),
    )
    .slice(0, 2)
    .map((item) => ({
      action: item.action.trim().slice(0, 32),
      title: item.title.trim().slice(0, 40),
    }));
}

async function closeNotificationsByTag(tag) {
  if (!self.registration.getNotifications) return;
  try {
    const existing = await self.registration.getNotifications({ tag });
    for (const notification of existing) {
      notification.close();
    }
  } catch {
    // Ignore cleanup errors on browsers with partial notification API support.
  }
}

async function broadcastToClients(message) {
  if (!self.clients || !self.clients.matchAll) return;
  try {
    const windowClients = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const client of windowClients) {
      if (client.url.startsWith(self.location.origin)) {
        client.postMessage(message);
      }
    }
  } catch {
    // Ignore broadcast failures on restricted browsers.
  }
}

async function hasOpenNotificationByTag(tag) {
  if (!self.registration.getNotifications) return false;
  try {
    const existing = await self.registration.getNotifications({ tag });
    return existing.length > 0;
  } catch {
    return false;
  }
}

function normalizeNotificationOptions(payload) {
  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim().slice(0, 120)
      : "Chopify order update";
  const body =
    typeof payload.body === "string" && payload.body.trim()
      ? payload.body.trim().slice(0, 320)
      : "Open Chopify to check your latest order status.";
  const targetUrl = sanitizeNotificationUrl(payload.url);
  const tag =
    typeof payload.tag === "string" && payload.tag.trim()
      ? payload.tag.trim().slice(0, 80)
      : "chopify-alert";
  const orderNumber =
    typeof payload.orderNumber === "string" && payload.orderNumber.trim()
      ? payload.orderNumber.trim().slice(0, 48)
      : "";
  const stopAlert = Boolean(payload.stopAlert);
  const clearOnClose = Boolean(payload.clearOnClose) || stopAlert;
  const urgent = clearOnClose ? false : Boolean(payload.urgent);
  const repeatAlert = clearOnClose ? false : Boolean(payload.repeatAlert);
  const requireInteraction = clearOnClose
    ? false
    : Boolean(payload.requireInteraction || urgent || repeatAlert);
  const renotify = stopAlert ? false : payload.renotify !== false;
  const actions = sanitizeActions(payload.actions);
  const autoCloseMs =
    typeof payload.autoCloseMs === "number" && Number.isFinite(payload.autoCloseMs)
      ? Math.max(3000, Math.min(25000, Math.round(payload.autoCloseMs)))
      : 12000;
  const vibrate = urgent || repeatAlert ? [320, 120, 320, 120, 520, 140, 320] : [180, 80, 180];

  return {
    title,
    tag,
    orderNumber,
    stopAlert,
    clearOnClose,
    urgent,
    repeatAlert,
    autoCloseMs,
    options: {
      body,
      icon: "/pwa-192x192.png?v=2",
      badge: "/pwa-192x192.png?v=2",
      tag,
      renotify,
      requireInteraction,
      vibrate,
      data: { url: targetUrl, clearOnClose, urgent, repeatAlert, orderNumber },
      ...(actions.length > 0 ? { actions } : {}),
    },
  };
}

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const normalized = normalizeNotificationOptions(payload);

  event.waitUntil(
    (async () => {
      if (normalized.clearOnClose) {
        await closeNotificationsByTag(normalized.tag);
        await broadcastToClients({
          type: normalized.stopAlert ? "VENDOR_ORDER_CLEARED" : "ORDER_NOTIFICATION_CLEARED",
          tag: normalized.tag,
          orderNumber: normalized.orderNumber,
        });
        if (normalized.stopAlert) {
          return;
        }
      }

      await self.registration.showNotification(normalized.title, normalized.options);

      if (normalized.urgent || normalized.repeatAlert) {
        const isCourierPush =
          typeof normalized.options?.data?.url === "string" &&
          normalized.options.data.url.startsWith("/courier");
        await broadcastToClients({
          type: isCourierPush ? "COURIER_ORDER_ALERT" : "VENDOR_ORDER_ALERT",
          tag: normalized.tag,
          orderNumber: normalized.orderNumber,
        });
      }

      if (normalized.clearOnClose) {
        await new Promise((resolve) => setTimeout(resolve, normalized.autoCloseMs));
        await closeNotificationsByTag(normalized.tag);
        return;
      }

      // Keep pulsing urgent vendor/courier order alerts safely within the service worker
      // wake window until accepted or dismissed. Foreground PWA handles infinite looping.
      if (normalized.repeatAlert) {
        const isCourierPush =
          typeof normalized.options?.data?.url === "string" &&
          normalized.options.data.url.startsWith("/courier");
        for (let attempt = 0; attempt < 2; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 12000));
          const stillOpen = await hasOpenNotificationByTag(normalized.tag);
          if (!stillOpen) break;
          await self.registration.showNotification(normalized.title, {
            ...normalized.options,
            renotify: true,
          });
          await broadcastToClients({
            type: isCourierPush ? "COURIER_ORDER_ALERT" : "VENDOR_ORDER_ALERT",
            tag: normalized.tag,
            orderNumber: normalized.orderNumber,
          });
        }
      }
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CLEAR_CACHES") {
    event.waitUntil(
      (async () => {
        if (self.caches && self.caches.keys) {
          try {
            const cacheNames = await self.caches.keys();
            await Promise.all(cacheNames.map((name) => self.caches.delete(name)));
          } catch {
            // Ignore cache cleanup errors.
          }
        }
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ ok: true });
        }
      })(),
    );
    return;
  }
  if (data.type === "CLEAR_ORDER_NOTIFICATION" && typeof data.tag === "string" && data.tag.trim()) {
    event.waitUntil(closeNotificationsByTag(data.tag.trim().slice(0, 80)));
    return;
  }
  if (
    data.type === "CLEAR_VENDOR_ORDER_NOTIFICATION" &&
    typeof data.tag === "string" &&
    data.tag.trim()
  ) {
    event.waitUntil(closeNotificationsByTag(data.tag.trim().slice(0, 80)));
    return;
  }
  if (
    data.type === "SHOW_VENDOR_ORDER_NOTIFICATION" &&
    data.payload &&
    typeof data.payload === "object"
  ) {
    const normalized = normalizeNotificationOptions({
      ...data.payload,
      urgent: true,
      requireInteraction: true,
      renotify: data.renotify !== false,
    });
    event.waitUntil(self.registration.showNotification(normalized.title, normalized.options));
    return;
  }
  if (
    data.type === "SHOW_COURIER_STANDBY_NOTIFICATION" &&
    data.payload &&
    typeof data.payload === "object"
  ) {
    const normalized = normalizeNotificationOptions({
      ...data.payload,
      tag: typeof data.payload.tag === "string" ? data.payload.tag : "chopify-courier-standby",
      url: "/courier",
      urgent: false,
      repeatAlert: false,
      requireInteraction: true,
      renotify: false,
    });
    event.waitUntil(
      self.registration.showNotification(normalized.title, {
        ...normalized.options,
        silent: true,
      }),
    );
    return;
  }
  if (data.type === "CLEAR_COURIER_STANDBY_NOTIFICATION") {
    const tag =
      typeof data.tag === "string" && data.tag.trim()
        ? data.tag.trim().slice(0, 80)
        : "chopify-courier-standby";
    event.waitUntil(closeNotificationsByTag(tag));
    return;
  }
  if (
    data.type === "CLEAR_COURIER_ORDER_NOTIFICATION" &&
    typeof data.tag === "string" &&
    data.tag.trim()
  ) {
    event.waitUntil(closeNotificationsByTag(data.tag.trim().slice(0, 80)));
    return;
  }
  if (
    data.type === "SHOW_COURIER_ORDER_NOTIFICATION" &&
    data.payload &&
    typeof data.payload === "object"
  ) {
    const normalized = normalizeNotificationOptions({
      ...data.payload,
      urgent: true,
      requireInteraction: true,
      renotify: data.renotify !== false,
    });
    event.waitUntil(self.registration.showNotification(normalized.title, normalized.options));
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") {
    return;
  }
  const targetUrl = sanitizeNotificationUrl(event.notification.data?.url);
  const fullTargetUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client && client.url.startsWith(self.location.origin)) {
          return client.focus().then((focused) => {
            if (focused && "navigate" in focused) {
              return focused.navigate(fullTargetUrl);
            }
            return focused;
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullTargetUrl);
      }
      return undefined;
    }),
  );
});
