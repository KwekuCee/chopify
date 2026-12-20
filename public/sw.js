/* Chopify Web Push Service Worker — handles push alerts and safe notification navigation. */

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

  const options = {
    body,
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
    tag,
    renotify: true,
    vibrate: [180, 80, 180],
    data: { url: targetUrl },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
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
