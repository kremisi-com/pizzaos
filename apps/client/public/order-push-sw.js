/* eslint-env serviceworker */

// This worker handles push only: ordering and payment responses are never cached.
self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.title !== "string" || typeof payload.body !== "string") return;
  const marketing = payload.kind === "marketing" && typeof payload.storeId === "string" && payload.storeId.length > 0;
  if (!marketing && typeof payload.orderId !== "string") return;
  const promotion = marketing && typeof payload.promotionId === "string" && payload.promotionId.length > 0 && payload.promotionId.length <= 200;
  const href = promotion
    ? `/ordina/promozioni/${encodeURIComponent(payload.promotionId)}?sede=${encodeURIComponent(payload.storeId)}&campagna=1`
    : marketing ? `/ordina/profilo?sede=${encodeURIComponent(payload.storeId)}` : `/ordina/ordini#ordine-${encodeURIComponent(payload.orderId)}`;
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    tag: typeof payload.tag === "string" ? payload.tag : marketing ? `marketing-${payload.storeId}` : `order-${payload.orderId}`,
    data: { href },
    icon: "/icon.svg"
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  // Never follow a provider-controlled or cross-origin URL from a push payload.
  const href = event.notification.data?.href;
  if (typeof href !== "string" || !/^\/ordina\/(?:ordini#ordine-[^?#]+|profilo\?sede=[^&#?]+|promozioni\/[^/\\&#?]+\?sede=[^&#?]+&campagna=1)$/.test(href)) return;
  const url = new URL(href, self.location.origin);
  if (url.origin !== self.location.origin || (href.startsWith("/ordina/promozioni/") && !url.pathname.startsWith("/ordina/promozioni/"))) return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async windows => {
    const existing = windows.find(client => new URL(client.url).origin === url.origin && new URL(client.url).pathname === url.pathname);
    if (existing) {
      await existing.navigate(url.href);
      return existing.focus();
    }
    return self.clients.openWindow(url.href);
  }));
});
