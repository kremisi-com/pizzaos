import { expect, test, type Page } from "@playwright/test";
import type { IndividualCart } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:4131";
const banner = "Attiva le notifiche per restare aggiornato in tempo reale sul tuo ordine";
const draft: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
  { productId: "pizza", quantity: 1, optionIds: [], notes: "" },
] };

async function prepareBrowser(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  let subscribed = false;
  let registrations = 0;
  await page.context().addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await page.addInitScript(() => {
    let permission: NotificationPermission = "default";
    let subscription: PushSubscription | null = null;
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => permission });
    Notification.requestPermission = async () => {
      document.documentElement.dataset.nativeRequests = String(Number(document.documentElement.dataset.nativeRequests ?? 0) + 1);
      permission = "granted";
      return permission;
    };
    PushManager.prototype.getSubscription = async () => subscription;
    PushManager.prototype.subscribe = async () => {
      const data = { endpoint: "https://fcm.googleapis.com/fcm/send/browser-fixture", keys: {
        p256dh: btoa(String.fromCharCode(4) + "a".repeat(64)), auth: btoa("b".repeat(16)),
      } };
      subscription = { endpoint: data.endpoint, toJSON: () => data, unsubscribe: async () => true } as PushSubscription;
      return subscription;
    };
  });
  await page.route("**/api/pilot/v1/pilot/push?**", route => route.fulfill({ json: {
    enabled: true, publicKey: "B" + "A".repeat(86), subscribed,
  } }));
  await page.route("**/api/pilot/v1/pilot/push/subscriptions", async route => {
    registrations++;
    const body = route.request().postDataJSON() as { storeId: string; subscription: { endpoint: string } };
    expect(body.storeId).toBe("roma");
    expect(new URL(body.subscription.endpoint).origin).toBe("https://fcm.googleapis.com");
    subscribed = true;
    await route.fulfill({ status: 204 });
  });
  return { registrations: () => registrations };
}

async function openCheckout(page: Page) {
  await page.goto(`${origin}/ordina`);
  await page.evaluate(cart => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart })), draft);
  await page.goto(`${origin}/ordina/checkout`);
  await page.getByRole("button", { name: "Conferma gli aggiornamenti", exact: true }).click();
}

async function sendIndividual(page: Page) {
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
}

test("l'invio individuale propone le notifiche e solo Ok richiede il consenso", async ({ playwright }, testInfo) => {
  // The default headless shell has no native notification service. Full Chromium
  // with a disposable persistent profile exercises the real worker and notification store.
  const context = await playwright.chromium.launchPersistentContext(testInfo.outputPath("browser-profile"), { headless: true, channel: "chromium" });
  await context.grantPermissions(["notifications"], { origin });
  const page = await context.newPage();
  try {
    const cdp = await page.context().newCDPSession(page);
    const registrations = new Map<string, string>();
    cdp.on("ServiceWorker.workerRegistrationUpdated", event => {
      for (const registration of event.registrations) registrations.set(registration.scopeURL, registration.registrationId);
    });
    const workerErrors: string[] = [];
    cdp.on("ServiceWorker.workerErrorReported", event => workerErrors.push(event.errorMessage.errorMessage));
    await cdp.send("ServiceWorker.enable");
    const probe = await prepareBrowser(page);
    await openCheckout(page);
    await expect(page.getByText(banner, { exact: true })).toHaveCount(0);
    await sendIndividual(page);
    await expect(page.getByText(banner, { exact: true })).toBeVisible();
    const modal = page.getByRole("dialog", { name: "Notifiche ordine" });
    await expect(modal).toBeVisible();
    expect(await modal.evaluate(element => element.matches(":modal"))).toBe(true);
    await expect(modal.getByRole("button", { name: "Ok", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(modal.getByRole("button", { name: "Non ora", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(modal.getByRole("button", { name: "Ok", exact: true })).toBeFocused();
    expect(await page.locator("html").getAttribute("data-native-requests")).toBeNull();
    await page.screenshot({ path: "test-results/order-push/individual-banner.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 360 });
    await expect(modal).toBeInViewport({ ratio: 1 });
    await modal.getByRole("button", { name: "Non ora", exact: true }).scrollIntoViewIfNeeded();
    await expect(modal.getByRole("button", { name: "Non ora", exact: true })).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Ok", exact: true }).click();
    await expect.poll(() => probe.registrations()).toBe(1);
    await expect(page.locator("html")).toHaveAttribute("data-native-requests", "1");
    await expect(page.getByText(banner, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => Object.values(localStorage).some(value => /fcm[.]googleapis[.]com/i.test(value)))).toBe(false);
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))?.active?.state)).toBe("activated");
    await expect.poll(() => registrations.get(`${origin}/`)).toBeTruthy();
    const orderHref = await page.getByRole("link", { name: "Segui l'ordine", exact: true }).getAttribute("href");
    const orderId = decodeURIComponent(orderHref!.split("#ordine-")[1]);
    const worker = page.context().serviceWorkers().find(worker => worker.url().endsWith("/order-push-sw.js"));
    expect(worker).toBeTruthy();
    expect(await worker!.evaluate(() => Notification.permission)).toBe("granted");
    await cdp.send("ServiceWorker.deliverPushMessage", {
      origin, registrationId: registrations.get(`${origin}/`)!,
      data: JSON.stringify({ title: "Ordine accettato", body: "Apri PizzaOS per seguire il tuo ordine.", orderId, tag: "push-browser-test", url: "https://example.invalid/unsafe-target" }),
    });
    await expect.poll(() => page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const notifications = await registration?.getNotifications({ tag: "push-browser-test" });
      return notifications?.map(notification => ({ title: notification.title, body: notification.body, tag: notification.tag, href: notification.data.href as string }));
    })).toEqual([{ title: "Ordine accettato", body: "Apri PizzaOS per seguire il tuo ordine.", tag: "push-browser-test", href: `/ordina/ordini#ordine-${encodeURIComponent(orderId)}` }]);
    expect(workerErrors).toEqual([]);
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      for (const notification of await registration?.getNotifications() ?? []) notification.close();
    });
    await page.screenshot({ path: "test-results/order-push/individual-enabled.png", fullPage: true });
    await cdp.detach();
  } finally { await context.close(); }
});

test("Non ora non apre il consenso e l'invito torna al prossimo ordine", async ({ page }) => {
  await prepareBrowser(page);
  await openCheckout(page);
  await sendIndividual(page);
  await page.getByRole("button", { name: "Non ora", exact: true }).click();
  await expect(page.getByText(banner, { exact: true })).toHaveCount(0);
  expect(await page.locator("html").getAttribute("data-native-requests")).toBeNull();
  await openCheckout(page);
  await sendIndividual(page);
  await expect(page.getByText(banner, { exact: true })).toBeVisible();
});

test("Escape chiude il modale senza consenso e ripristina il focus sulla conferma", async ({ page }) => {
  await prepareBrowser(page);
  await openCheckout(page);
  await sendIndividual(page);
  await expect(page.getByRole("dialog", { name: "Notifiche ordine" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Notifiche ordine" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ordine inviato", level: 1 })).toBeFocused();
  expect(await page.locator("html").getAttribute("data-native-requests")).toBeNull();
});

test("l'organizzatore vede l'invito soltanto dopo l'invio finale del gruppo", async ({ page }) => {
  const probe = await prepareBrowser(page);
  await openCheckout(page);
  await page.goto(`${origin}/ordina/gruppo`);
  await expect(page.getByLabel("Link invito", { exact: true })).toBeVisible();
  await page.goto(`${origin}/ordina/checkout`);
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await expect(page.getByText(banner, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  await expect(page.getByText(banner, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ok", exact: true }).click();
  await expect.poll(() => probe.registrations()).toBe(1);
});
