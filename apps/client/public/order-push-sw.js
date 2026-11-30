/* eslint-env serviceworker */

// This worker handles push only: ordering and payment responses are never cached.
self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.title !== "string" || typeof payload.body !== "string" || typeof payload.orderId !== "string") return;
  const href = `/ordina/ordini#ordine-${encodeURIComponent(payload.orderId)}`;
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    tag: typeof payload.tag === "string" ? payload.tag : `order-${payload.orderId}`,
    data: { href },
    icon: "/icon.svg"
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  // Never follow a provider-controlled or cross-origin URL from a push payload.
  const href = event.notification.data?.href;
  if (typeof href !== "string" || !href.startsWith("/ordina/ordini#ordine-")) return;
  const url = new URL(href, self.location.origin);
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async windows => {
    const existing = windows.find(client => new URL(client.url).origin === url.origin && new URL(client.url).pathname === "/ordina/ordini");
    if (existing) {
      await existing.navigate(url.href);
      return existing.focus();
    }
    return self.clients.openWindow(url.href);
  }));
});
