/* Chopify Web Push Service Worker — persistent order tracking & safe navigation. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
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

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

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
  const clearOnClose = Boolean(payload.clearOnClose);
  const requireInteraction = clearOnClose ? false : Boolean(payload.requireInteraction);
  const renotify = payload.renotify !== false;
  const actions = sanitizeActions(payload.actions);
  const autoCloseMs =
    typeof payload.autoCloseMs === "number" && Number.isFinite(payload.autoCloseMs)
      ? Math.max(3000, Math.min(25000, Math.round(payload.autoCloseMs)))
      : 12000;

  const options = {
    body,
    icon: "/pwa-192x192.png?v=2",
    badge: "/pwa-192x192.png?v=2",
    tag,
    renotify,
    requireInteraction,
    vibrate: [180, 80, 180],
    data: { url: targetUrl, clearOnClose },
    ...(actions.length > 0 ? { actions } : {}),
  };

  event.waitUntil(
    (async () => {
      if (clearOnClose) {
        await closeNotificationsByTag(tag);
      }
      await self.registration.showNotification(title, options);
      if (clearOnClose) {
        await new Promise((resolve) => setTimeout(resolve, autoCloseMs));
        await closeNotificationsByTag(tag);
      }
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "CLEAR_ORDER_NOTIFICATION" && typeof data.tag === "string" && data.tag.trim()) {
    event.waitUntil(closeNotificationsByTag(data.tag.trim().slice(0, 80)));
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
