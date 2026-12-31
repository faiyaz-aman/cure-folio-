/* Carefolio Push-Only Service Worker
 * Strictly handles `push` and `notificationclick`.
 * ZERO `fetch` listener and ZERO caching so no patient data is ever stored in SW caches.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let title = "Carefolio";
  let body = "You have a Carefolio reminder";
  let tag = "carefolio-reminder";
  let url = "/patient/reminders";

  try {
    if (event.data) {
      const data = event.data.json();
      if (typeof data.title === "string" && data.title.length > 0) {
        title = data.title;
      }
      if (typeof data.body === "string" && data.body.length > 0) {
        body = data.body;
      }
      if (typeof data.tag === "string" && data.tag.length > 0) {
        tag = data.tag;
      }
      if (typeof data.url === "string" && data.url.startsWith("/")) {
        url = data.url;
      }
    }
  } catch {
    // Keep generic fallback text
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      renotify: true,
      requireInteraction: true,
      silent: false,
      timestamp: Date.now(),
      data: { url },
      icon: "/notification-icon.png",
      badge: "/notification-icon.png",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data;
  const targetUrl =
    data && typeof data.url === "string" && data.url.startsWith("/")
      ? data.url
      : "/patient/reminders";

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin) {
            await client.focus();
            if ("navigate" in client) {
              await client.navigate(targetUrl).catch(() => null);
            }
            return;
          }
        } catch {
          // Try the next window client
        }
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});
