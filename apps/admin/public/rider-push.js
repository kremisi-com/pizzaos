/* eslint-env serviceworker */

self.addEventListener("push", event => {
  const data = event.data?.json();
  if (!data || !/^rider-[a-f0-9]{64}$/.test(data.tag)) return;
  event.waitUntil(self.registration.showNotification("Nuova consegna assegnata", { tag: data.tag, renotify: false }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
    const tab = windows.find(client => new self.URL(client.url).pathname === "/rider");
    return tab ? tab.focus() : self.clients.openWindow("/rider");
  }));
});
