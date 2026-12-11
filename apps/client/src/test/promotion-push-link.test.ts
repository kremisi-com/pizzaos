// @vitest-environment node
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("costruisce il link della campagna push e apre soltanto percorsi locali ammessi", async () => {
  const script = await readFile(new URL("../../public/order-push-sw.js", import.meta.url), "utf8");
  const handlers = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn<(title: string, options: NotificationOptions) => Promise<void>>().mockResolvedValue(undefined);
  const openWindow = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
  runInNewContext(script, {
    URL,
    self: {
      addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
      registration: { showNotification },
      location: { origin: "https://roma.pizzaos.test" },
      clients: { matchAll: async () => [], openWindow }
    }
  });
  const queued: Promise<unknown>[] = [];
  const waitUntil = (pending: Promise<unknown>) => queued.push(pending);
  handlers.get("push")?.({
    data: { json: () => ({ kind: "marketing", title: "Pizze invernali", body: "Sfoglia il menu",
      storeId: "roma", promotionId: "campagna-inverno", url: "https://altro.test" }) },
    waitUntil
  });
  await Promise.all(queued);
  expect(showNotification).toHaveBeenCalledWith("Pizze invernali", expect.objectContaining({
    data: { href: "/ordina/promozioni/campagna-inverno?sede=roma&campagna=1" }
  }));
  const data = showNotification.mock.calls[0]?.[1].data;
  for (const notificationData of [data, { href: "//altro.test" }, { href: "/ordina/promozioni/..?sede=roma&campagna=1" }]) {
    handlers.get("notificationclick")?.({ notification: { close() {}, data: notificationData }, waitUntil });
  }
  await Promise.all(queued);
  expect(openWindow.mock.calls).toEqual([["https://roma.pizzaos.test/ordina/promozioni/campagna-inverno?sede=roma&campagna=1"]]);
});
