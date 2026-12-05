import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { IndividualCart, IndividualCheckoutResult, IndividualQuote, IndividualStore } from "@pizzaos/domain";

const client = "http://127.0.0.1:3981";
const service = "http://127.0.0.1:3984/v1/pilot";
const headers = (actor = "alice") => ({ "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters",
  "x-pizzaos-origin": client, origin: client, cookie: `pizzaos-e2e-actor=${actor}` });

async function createOrder(request: APIRequestContext) {
  const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "",
    lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] };
  const quoted = await request.post(`${service}/quote`, { headers: headers(), data: { cart } });
  expect(quoted.ok()).toBe(true);
  const quote = await quoted.json() as IndividualQuote;
  const checked = await request.post(`${service}/checkouts`, { headers: headers(), data: {
    cart, fingerprint: quote.fingerprint, method: "cash", phone: "3331234567", idempotencyKey: `realtime-${Date.now()}`,
  } });
  expect(checked.ok()).toBe(true);
  return (await checked.json() as IndividualCheckoutResult).order;
}

async function openLiveOrders(page: Page) {
  let baselines = 0;
  page.on("websocket", socket => socket.on("framereceived", frame => {
    if (String(frame.payload).includes('"type":"baseline_sync_end"')) baselines++;
  }));
  await page.goto(`${client}/ordina/ordini`);
  // Customer orders and the store theme each reconcile their initial subscription.
  // The quiet window starts after both baselines, including the theme's later mount.
  await expect.poll(() => baselines).toBeGreaterThanOrEqual(2);
  await expect(page.getByText("Caricamento degli ordini…", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Connessione agli aggiornamenti in corso", { exact: true })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
}

test("una schermata ferma non interroga periodicamente le API operative", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: client, httpOnly: true, sameSite: "Lax" }]);
  const legacy: string[] = [];
  page.on("request", request => { if (/\/v1\/pilot\/(?:events|stream)(?:\?|$)/.test(request.url())) legacy.push(request.url()); });
  await openLiveOrders(page);
  const quietReads: string[] = [];
  page.on("request", request => {
    if (request.method() === "GET" && request.url().includes("/api/pilot/v1/pilot/")) quietReads.push(request.url());
  });
  // This observation window exceeds every removed 2/3/5-second poll interval.
  await page.waitForTimeout(7000);
  expect(quietReads).toEqual([]);
  expect(legacy).toEqual([]);
});

test("la riconnessione recupera un cambio stato remoto senza ricaricare o duplicare il checkout", async ({ page, context, request }) => {
  const order = await createOrder(request);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: client, httpOnly: true, sameSite: "Lax" }]);
  await openLiveOrders(page);
  const detail = page.getByRole("article", { name: `Ordine in corso ${order.id}`, exact: true });
  await expect(detail.getByRole("heading", { name: "In attesa del ristorante", exact: true })).toBeVisible();
  const documentLoads: string[] = [];
  const checkouts: string[] = [];
  page.on("request", request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads.push(request.url());
    if (request.method() === "POST" && request.url().endsWith("/checkouts")) checkouts.push(request.url());
  });
  await context.setOffline(true);
  const accepted = await request.post(`${service}/orders/${order.id}/actions`, { headers: headers("operator"), data: { action: "accept" } });
  expect(accepted.ok()).toBe(true);
  await context.setOffline(false);
  await expect(detail.getByRole("heading", { name: "Accettato", exact: true })).toBeVisible();
  expect(documentLoads).toEqual([]);
  expect(checkouts).toEqual([]);
});

test("il cambio sede riallinea lo scope e riceve le modifiche pubbliche della sede selezionata", async ({ page, context, request }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: client, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${client}/ordina`);
  const subscribed = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/realtime/subscriptions")
    && request.postDataJSON().scopes.some((scope: { kind: string; id: string }) => scope.kind === "public-store" && scope.id === "napoli"));
  await page.getByLabel("Scegli la sede", { exact: true }).selectOption("napoli");
  const scopes = (await subscribed).postDataJSON().scopes as { kind: string; id: string }[];
  expect(scopes.filter(scope => scope.kind === "public-store")).toEqual([{ kind: "public-store", id: "napoli" }]);
  await expect(page.getByRole("button", { name: "Aggiungi Marinara", exact: true })).toBeVisible();
  const response = await request.get(`${service}/stores/napoli`, { headers: headers("superadmin") });
  const store = await response.json() as IndividualStore;
  const changed = await request.put(`${service}/stores/napoli`, { headers: headers("superadmin"), data: { ...store, acceptingOrders: false } });
  expect(changed.ok()).toBe(true);
  await expect(page.getByText("Gli ordini sono temporaneamente sospesi.", { exact: true })).toBeVisible();
});
