import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { DeliveryRider, IndividualCart, IndividualCheckoutResult, IndividualQuote } from "@pizzaos/domain";
import type { DeliveryDispatchOptions } from "../../.agents/design/2026-12-07-dispatch-rider/dispatch/contract";

const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3771";
const rider = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3772";
const api = "/api/pilot/v1/pilot";

async function login(context: BrowserContext, origin: string, value: string) {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value, url: origin, httpOnly: true, sameSite: "Lax" }]);
}

async function readyDelivery(customer: BrowserContext, operator: BrowserContext, riderId: string, label: string) {
  const cart: IndividualCart = { storeId: "roma", mode: "delivery", slotId: null, notes: "",
    address: { text: label, latitude: 41.902, longitude: 12.5 },
    lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] };
  const quoted = await customer.request.post(`${client}${api}/quote`, { headers: { origin: client }, data: { cart } });
  expect(quoted.ok()).toBe(true);
  const quote = await quoted.json() as IndividualQuote;
  const checked = await customer.request.post(`${client}${api}/checkouts`, { headers: { origin: client },
    data: { cart, fingerprint: quote.fingerprint, phone: "+39 3331234567", method: "cash", idempotencyKey: label } });
  expect(checked.ok()).toBe(true);
  const { order } = await checked.json() as IndividualCheckoutResult;
  let expectedRevision = order.revision;
  for (const action of ["accept", "prepare", "ready"]) {
    const changed = await operator.request.post(`${rider}${api}/orders/${order.id}/actions`, { headers: { origin: rider }, data: { action } });
    expect(changed.ok()).toBe(true);
    expectedRevision = (await changed.json()).revision;
  }
  const assigned = await operator.request.put(`${rider}${api}/orders/${order.id}/assignment`, { headers: { origin: rider }, data: { riderId, expectedRevision } });
  expect(assigned.ok()).toBe(true);
  return order.id;
}

async function openDispatch(page: Page, id: string) {
  await page.getByRole("button", { name: `Apri ordine ${id} di Alice`, exact: true }).click();
  await page.getByRole("button", { name: "Avvia consegna", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Avvia consegna", exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

type TestRiderWindow = Window & { gps: { emit(latitude: number): void; hide(hidden: boolean): void; denied(): void } };
type TestCustomerWindow = Window & { routeMode: string; failRoute: boolean };

test("rider e cliente seguono una tappa alla volta con GPS, percorso e ripresa", async ({ browser, context, page }) => {
  const riderContext = await browser.newContext();
  const operator = await browser.newContext();
  try {
    await Promise.all([login(context, client, "alice"), login(riderContext, rider, "rider"), login(operator, rider, "operator")]);
    const invited = await operator.request.post(`${rider}${api}/stores/roma/riders`, {
      headers: { origin: rider }, data: { email: "rider@example.test", name: "Rider" },
    });
    expect(invited.ok()).toBe(true);
    const { id } = await invited.json() as DeliveryRider;
    const first = await readyDelivery(context, operator, id, "Via del Pilota 7, Roma");
    const second = await readyDelivery(context, operator, id, "Via del Pilota 9, Roma");
    const operatorPage = await operator.newPage();
    await operatorPage.goto(`${rider}/operazioni/ordini`);
    const dispatch = await openDispatch(operatorPage, first);
    await expect(dispatch.getByRole("radio", { name: "Rider", exact: true })).toHaveCount(0);
    await expect(dispatch.getByRole("radio", { name: "Senza rider", exact: true })).not.toBeChecked();
    await dispatch.getByRole("button", { name: "Annulla", exact: true }).click();
    const loadUrl = `${rider}${api}/rider/stores/roma/load`;
    const load = await riderContext.request.get(loadUrl);
    const started = await riderContext.request.post(`${rider}${api}/rider/stores/roma/depart`, {
      headers: { origin: rider }, data: { expectedVersion: (await load.json()).version, requestId: "tracking", orderIds: [first, second] }
    });
    expect(started.status()).toBe(204);

    await riderContext.addInitScript(() => {
      let counter = 0;
      let hidden = false;
      const callbacks = new Map<number, { ok: PositionCallback; fail?: PositionErrorCallback | null }>();
      Object.defineProperty(document, "visibilityState", { get: () => hidden ? "hidden" : "visible" });
      Object.defineProperty(navigator, "geolocation", { value: {
        watchPosition(ok: PositionCallback, fail?: PositionErrorCallback | null) { callbacks.set(++counter, { ok, fail }); return counter; },
        clearWatch(watch: number) { callbacks.delete(watch); },
        getCurrentPosition() { /* Emit through the same controlled feed. */ },
      } });
      (window as TestRiderWindow).gps = {
        emit(latitude) {
          for (const { ok } of callbacks.values()) ok({
            timestamp: Date.now(), coords: { latitude, longitude: 12.49, accuracy: 10,
              altitude: null, altitudeAccuracy: null, speed: null, heading: null, toJSON: () => ({}) }, toJSON: () => ({}),
          });
        },
        hide(value) { hidden = value; document.dispatchEvent(new Event("visibilitychange")); },
        denied() { for (const { fail } of callbacks.values()) fail?.({ code: 1, message: "", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); },
      };
    });
    await page.addInitScript(() => {
      class MapStub {
        constructor(readonly node: HTMLElement) {}
        fitBounds() { /* Markers provide the test observation. */ }
      }
      class MarkerStub {
        constructor(readonly options: { map: MapStub; title: string; position: { lat: number } }) { this.position = options.position; }
        append() { /* No external assets in the test. */ }
        set position(point: { lat: number }) {
          if (this.options.title === "Rider") this.options.map.node.dataset.riderLatitude = String(point.lat);
        }
      }
      const libraries = { maps: { Map: MapStub }, marker: { AdvancedMarkerElement: MarkerStub, PinElement: class {} },
        routes: { Route: { async computeRoutes(request: { travelMode: string }) {
          (window as TestCustomerWindow).routeMode = request.travelMode;
          if ((window as TestCustomerWindow).failRoute) throw new Error("Routes unavailable");
          return { routes: [{ durationMillis: 270_000, warnings: [], createPolylines: () => [{ setMap() {} }] }] };
        } } } };
      Object.defineProperty(window, "google", { value: { maps: { importLibrary: async (name: keyof typeof libraries) => libraries[name] } } });
    });

    const riderPage = await riderContext.newPage();
    await Promise.all([page.goto(`${client}/ordina/ordini`), riderPage.goto(`${rider}/rider`)]);
    await page.setViewportSize({ width: 390, height: 844 });
    const order = (id: string) => page.getByRole("article", { name: `Ordine in corso ${id}`, exact: true });
    const delivery = (id: string) => riderPage.getByRole("article", { name: `Roma · ${id}`, exact: true });
    const map = (id: string) => order(id).getByRole("region", { name: "Mappa della consegna" });
    const emit = (latitude: number) => riderPage.evaluate(value => (window as TestRiderWindow).gps.emit(value), latitude);
    let orderReads = 0;
    let trackingReads = 0;
    page.on("request", request => { if (new URL(request.url()).pathname === `${api}/orders`) orderReads++; });
    page.on("request", request => { if (new URL(request.url()).pathname === `${api}/orders/${first}/tracking`) trackingReads++; });

    await riderPage.getByLabel("Mezzo", { exact: true }).selectOption("scooter");
    await riderPage.route(`**${api}/rider/tracking`, async route => {
      if (route.request().method() !== "PUT") { await route.continue(); return; }
      const committed = await route.fetch();
      expect(committed.ok()).toBe(true);
      await route.fulfill({ status: 503, json: { code: "service_unavailable", message: "Risposta persa" } });
    });
    await expect(order(first).getByRole("heading", { name: "In consegna" })).toBeVisible();
    await expect(map(first)).toHaveCount(0);
    await delivery(first).getByRole("button", { name: "Seleziona tappa", exact: true }).click();
    await expect(delivery(first).getByText("In attesa della posizione", { exact: true })).toBeVisible();
    await riderPage.unroute(`**${api}/rider/tracking`);
    await riderPage.evaluate(() => (window as TestRiderWindow).gps.denied());
    await expect(delivery(first).getByText("Posizione non disponibile", { exact: true })).toBeVisible();
    await delivery(first).getByRole("button", { name: "Riprendi condivisione" }).click();
    await expect(delivery(first).getByText("In attesa della posizione", { exact: true })).toBeVisible();
    await expect(order(first).getByRole("heading", { name: "In consegna" })).toBeVisible();
    const ordersBeforePosition = orderReads;
    await emit(41.894);
    await expect(map(first)).toHaveAttribute("data-rider-latitude", "41.894");
    await expect(order(first).getByText("Arrivo stimato tra 5 min", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as TestCustomerWindow).routeMode)).toBe("DRIVING");
    expect(orderReads).toBe(ordersBeforePosition);

    const profile = await context.newPage();
    await profile.goto(`${client}/ordina/profilo`);
    const simulation = profile.getByRole("switch", { name: "posizione rider simulata", exact: true });
    await expect(simulation).not.toBeChecked();
    await simulation.check();
    await profile.reload();
    await expect(simulation).toBeChecked();
    await page.bringToFront();
    await expect(order(first).getByText("posizione rider simulata", { exact: true })).toBeVisible();
    const readsDuringSimulation = trackingReads;
    await expect.poll(async () => Number(await map(first).getAttribute("data-rider-latitude"))).toBeGreaterThan(41.9);
    expect(trackingReads).toBe(readsDuringSimulation);
    await simulation.uncheck();
    await page.bringToFront();
    await expect(order(first).getByText("posizione rider simulata", { exact: true })).toHaveCount(0);
    await expect(map(first)).toHaveAttribute("data-rider-latitude", "41.894");
    expect(trackingReads).toBeGreaterThan(readsDuringSimulation);
    await profile.close();

    await riderPage.getByLabel("Mezzo", { exact: true }).selectOption("bike");
    await expect(delivery(second).getByRole("button", { name: "Seleziona tappa" })).toBeVisible();
    await expect(map(first)).toBeVisible();
    await page.evaluate(() => { (window as TestCustomerWindow).failRoute = true; });
    await delivery(second).getByRole("button", { name: "Seleziona tappa" }).click();
    await expect(map(first)).toHaveCount(0);
    await expect(delivery(second).getByText("In attesa della posizione", { exact: true })).toBeVisible();
    await emit(41.896);
    await expect(map(second)).toHaveAttribute("data-rider-latitude", "41.896");
    await expect(order(second).getByText("Stima di arrivo non disponibile.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as TestCustomerWindow).routeMode)).toBe("BICYCLING");

    await page.evaluate(() => { (window as TestCustomerWindow).failRoute = false; });
    await order(second).getByText("Vedi dettagli", { exact: true }).click();
    await expect(map(second)).toHaveCount(0);
    await order(second).getByText("Vedi dettagli", { exact: true }).click();
    await expect(order(second).getByText("Arrivo stimato tra 5 min", { exact: true })).toBeVisible();
    const otherSends: string[] = [];
    riderPage.on("request", request => { if (request.url().endsWith("/tracking/position")) otherSends.push(request.url()); });
    await riderPage.evaluate(() => (window as TestRiderWindow).gps.hide(true));
    await riderContext.setOffline(true);
    await emit(41.897);
    // The existing timer was scheduled in real time before installing the browser clock.
    // Reopening the details schedules the expiry using the fake clock.
    await page.clock.install();
    await order(second).getByText("Vedi dettagli", { exact: true }).click();
    await order(second).getByText("Vedi dettagli", { exact: true }).click();
    await expect(map(second)).toBeVisible();
    await page.clock.fastForward(46_000);
    await expect(map(second)).toHaveCount(0);
    expect(otherSends).toHaveLength(0);

    await riderContext.setOffline(false);
    await riderPage.evaluate(() => (window as TestRiderWindow).gps.hide(false));
    await emit(41.898);
    await expect(map(second)).toHaveAttribute("data-rider-latitude", "41.898");
    await delivery(second).getByRole("button", { name: "Completa consegna" }).click();
    await expect(order(second)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Storico" }).getByText("Completato", { exact: true })).toBeVisible();
  } finally { await riderContext.close(); await operator.close(); }
});

test("l'operatore annulla la scelta e riconcilia la partenza manuale dopo una risposta persa", async ({ browser, context }) => {
  const operator = await browser.newContext();
  try {
    await Promise.all([login(context, client, "alice"), login(operator, rider, "operator")]);
    const invited = await operator.request.post(`${rider}${api}/stores/roma/riders`, {
      headers: { origin: rider }, data: { email: "manual@example.test", name: "Rider manuale" },
    });
    expect(invited.ok(), await invited.text()).toBe(true);
    const { id: riderId } = await invited.json() as DeliveryRider;
    const id = await readyDelivery(context, operator, riderId, "Via del Pilota 11, Roma");
    const optionsUrl = `${api}/orders/${id}/dispatch-options`;
    const actionsUrl = `${api}/orders/${id}/actions`;
    const readOptions = async () => {
      const response = await operator.request.get(`${rider}${optionsUrl}`);
      expect(response.ok(), await response.text()).toBe(true);
      return response.json() as Promise<DeliveryDispatchOptions>;
    };
    const initial = await readOptions();
    expect(initial).toMatchObject({ status: "ready", assignment: { riderId } });
    const page = await operator.newPage();
    const submissions: unknown[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === actionsUrl && request.method() === "POST") submissions.push(request.postDataJSON());
    });
    await page.goto(`${rider}/operazioni/ordini`);
    const dispatch = await openDispatch(page, id);
    const open = () => page.getByRole("button", { name: "Avvia consegna", exact: true }).click();
    const manual = dispatch.getByRole("radio", { name: "Senza rider", exact: true });

    await expect(dispatch.getByRole("radio", { name: "Rider manuale", exact: true })).toHaveCount(0);
    await expect(manual).not.toBeChecked();
    await manual.check();
    await dispatch.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(dispatch).toBeHidden();
    await open();
    await manual.check();
    await page.keyboard.press("Escape");
    await expect(dispatch).toBeHidden();
    expect(submissions).toEqual([]);
    expect(await readOptions()).toEqual(initial);

    await open();
    await expect(manual).not.toBeChecked();
    await manual.check();
    await page.route(`**${actionsUrl}`, async route => {
      const committed = await route.fetch();
      expect(committed.ok(), await committed.text()).toBe(true);
      await route.fulfill({ status: 503, json: { code: "service_unavailable", message: "Risposta persa" } });
    }, { times: 1 });
    const reconciled = page.waitForResponse(response => new URL(response.url()).pathname === optionsUrl && response.ok());
    await dispatch.getByRole("button", { name: "Avvia consegna", exact: true }).click();
    expect(await (await reconciled).json()).toMatchObject({ status: "out_for_delivery", assignment: null });
    await expect(dispatch).toBeHidden();
    expect(submissions).toEqual([{ action: "dispatch", riderId: null, expectedAssignment: initial.assignment }]);
    expect(await readOptions()).toMatchObject({ status: "out_for_delivery", assignment: null });
  } finally { await operator.close(); }
});
