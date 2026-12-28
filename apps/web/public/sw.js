/* Carefolio Push-Only Service Worker
 * Strictly handles `push` and `notificationclick`.
 * ZERO `fetch` listener and ZERO caching so no patient data is ever stored in SW caches.
 */

self.addEventListener("push", (event) => {
  let title = "Carefolio";
  let body = "You have a Carefolio reminder";

  try {
    if (event.data) {
      const data = event.data.json();
      if (typeof data.title === "string" && data.title.length > 0) {
        title = data.title;
      }
      if (typeof data.body === "string" && data.body.length > 0) {
        body = data.body;
      }
    }
  } catch {
    // Keep generic fallback text
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: "carefolio-reminder",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/patient/reminders"));
});
