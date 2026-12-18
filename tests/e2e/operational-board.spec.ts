import { expect, test, type Page } from "@playwright/test";
import type { IndividualCart, IndividualOrder, OperationalBoard, OperationalBoardOrder, OperationalWorkView } from "@pizzaos/domain";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3862";
const orders = "/operazioni/ordini";
const boardUrl = `${orders}/visualizzazione-operativa`;
const serverTime = "2030-01-01T18:00:00.000Z";
const shortTime = "2030-01-01T18:10:00.000Z";
const laterTime = "2030-01-01T18:30:00.000Z";
const targetTime = "2030-01-01T18:35:00.000Z";
const buyerNames = ["Alessia", "Bianca", "Carlo", "Dario", "Elisa", "Fabio", "Giulia", "Luca"];

function card(index: number, name: string, startAt = shortTime, status: IndividualOrder["status"] = "accepted"): OperationalBoardOrder {
  const id = String(145 + index);
  const items = index === 0
    ? [{ id: "pizza", name: "Margherita", notes: "Senza basilico" }, { id: "drink", name: "Acqua", notes: "" }]
    : [index % 2 === 0 ? { id: "pizza", name: "Margherita", notes: "" } : { id: "drink", name: "Acqua", notes: "" }];
  const cart: IndividualCart = {
    storeId: "roma",
    mode: index % 3 === 0 ? "delivery" : "pickup",
    slotId: "sera",
    notes: "",
    lines: items.map(item => ({ productId: item.id, quantity: 1, optionIds: [], notes: item.notes })),
  };
  if (cart.mode === "delivery") cart.address = { text: "Via Roma 10", latitude: 41.9, longitude: 12.5 };

  const confirmed = status === "ready";
  const work: OperationalWorkView[] = items.map(item => ({
    id: `${id}-${item.id}`,
    departmentId: item.id === "drink" ? "bibite" : "pizze",
    departmentName: item.id === "drink" ? "Bibite" : "Pizze",
    capacityGroup: item.id,
    minutes: 5,
    items: [{ id: item.id, productId: item.id, name: item.name, quantity: 1, instructions: item.notes ? [item.notes] : [] }],
    state: confirmed ? "ready" : "pending",
    startedAt: confirmed ? serverTime : null,
    readyAt: confirmed ? serverTime : null,
    startAt,
    latestStartAt: startAt,
    estimatedReadyAt: targetTime,
  }));
  return {
    order: {
      id, status, cart, storeId: cart.storeId, customerId: id,
      quote: {
        fingerprint: id, subtotalCents: 800, totalCents: 800, deliveryCents: 0,
        slotId: "sera", slotStartsAt: targetTime,
        lines: items.map(item => ({ productId: item.id, name: item.name, quantity: 1, notes: item.notes, optionIds: [], unitCents: 800 })),
      },
      contact: { name, email: `${id}@example.test`, phone: "+393331234567" },
      createdAt: serverTime, submittedAt: serverTime, acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
      payment: "cash_due", method: "cash", notes: "", unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1,
    },
    work,
    routingToken: id,
    targetAt: targetTime,
    estimatedReadyAt: targetTime,
    risk: null,
  };
}

test("le schede di gruppo omettono il destinatario e conservano le istruzioni e il dettaglio", async ({ context, page }) => {
  const group = card(0, "Alice");
  group.order.settlement = { groupId: "g", prepaidCents: 0, remainingCents: 800, paidCents: 0,
    cashDueCents: 800, refundedCents: 0, refundPendingCents: 0, refundFailedCents: 0 };
  ["Per Alice · Ben cotta · Tagliata", "Per Marco"].forEach((note, index) => {
    group.order.quote.lines[index].notes = note;
    group.work[index].items[0].id = `145:${index}`;
    group.work[index].items[0].instructions = [note];
  });
  group.work[0].items[0].instructions.push("Per favore senza sale");
  const plain = card(1, "Giulia");
  plain.work = [];
  plain.order.quote.lines[0].notes = "Per il viaggio";
  const board: OperationalBoard = { serverTime, timeZone: "Europe/Rome", version: "v", runs: [], orders: [group, plain] };
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.route("**/v1/pilot/stores/roma/operational-board", route => route.fulfill({ json: board }));
  for (const withWork of [true, false]) {
    if (!withWork) group.work = [];
    await page.goto(`${admin}${boardUrl}?sede=roma`);
    const ticket = page.getByRole("article", { name: "Ordine #145" });
    await expect(ticket.getByText("1 × Acqua")).toBeVisible();
    await expect(ticket.getByText("Ben cotta · Tagliata", { exact: true })).toBeVisible();
    await expect(ticket).not.toContainText(/Per Alice|Per Marco/);
    if (withWork) await expect(ticket.getByText("Per favore senza sale")).toBeVisible();
    await expect(page.getByText("Per il viaggio")).toBeVisible();
    await ticket.getByRole("button", { name: /#145/ }).click();
    await expect(page.getByText("Per Alice · Ben cotta · Tagliata", { exact: true })).toBeVisible();
  }
});

test("Ordini apre la vista della sede, mostra otto comande e filtra reparti e avvii futuri", async ({ context, page }) => {
  const board: OperationalBoard = {
    serverTime, timeZone: "Europe/Rome", version: "piano-1", runs: [],
    orders: [
      ...buyerNames.map((name, index) => card(index, name)),
      card(8, "Marta", laterTime),
      card(9, "Pietro", shortTime, "awaiting_acceptance"),
      card(10, "Sara", shortTime, "ready"),
    ],
  };
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.route("**/v1/pilot/stores/roma/operational-board", route => route.fulfill({ json: board }));
  await page.goto(`${admin}${orders}?sede=roma`);

  await page.getByRole("link", { name: "Visualizzazione Operativa", exact: true }).click();
  await expect(page).toHaveURL(`${admin}${boardUrl}?sede=roma`);
  await expect(page.getByRole("navigation", { name: "Navigazione admin" })).toHaveCount(0);
  const comande = page.getByRole("region", { name: "Comande", exact: true });
  const order = (id: number) => comande.getByRole("article", { name: `Ordine #${id}`, exact: true });
  await expect(comande.getByRole("article")).toHaveCount(8);
  for (const id of Array.from({ length: 8 }, (_, index) => 145 + index)) {
    await expect(order(id)).toBeInViewport({ ratio: 1 });
  }
  const margherita = order(145).getByRole("listitem").filter({ hasText: "Margherita" });
  await expect(margherita.getByText("Senza basilico", { exact: true })).toBeVisible();
  await expect(order(153)).toHaveCount(0);

  await page.getByRole("button", { name: "Bibite", exact: true }).click();
  await expect(order(145)).toBeVisible();
  await expect(order(149)).toHaveCount(0);
  await page.getByRole("button", { name: "Tutti", exact: true }).click();
  await page.getByRole("button", { name: /^Più tardi\b/i }).click();
  await expect(order(153)).toBeVisible();
  await expect(order(145)).toHaveCount(0);

  await page.getByRole("button", { name: /^Da accettare\b/i }).click();
  await expect(order(154)).toBeVisible();
  await page.getByRole("button", { name: /^Da consegnare\b/i }).click();
  await expect(order(155)).toBeVisible();

  const tabs = page.getByRole("navigation", { name: "Stato comande", exact: true });
  const rules = tabs.getByRole("link", { name: "Regole", exact: true });
  await expect(rules).toHaveAttribute("href", `${boardUrl}/regole?sede=roma`);
  const clock = tabs.locator("time");
  await expect(clock).toHaveText(/^19:\d{2}$/);
  expect((await rules.boundingBox())!.x).toBeLessThan((await clock.boundingBox())!.x);

  const back = page.getByRole("banner").locator(`a[href="${orders}?sede=roma"]`);
  await back.click();
  await expect(page).toHaveURL(`${admin}${orders}?sede=roma`);
});

test("audio della sede, nuovi ordini fuori filtro, riconnessione e silenzioso", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.addInitScript(() => {
    const starts: number[] = [];
    let interacted = false;
    window.addEventListener("click", () => { interacted = true; }, { capture: true, once: true });
    window.AudioContext = new Proxy(AudioContext, {
      construct(target, args) {
        document.documentElement.dataset.audioAttempt = "true";
        if (!interacted) throw new DOMException("Autoplay", "NotAllowedError");
        return Reflect.construct(target, args);
      },
    });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when = 0) {
      start.call(this, when);
      starts.push(when);
      document.documentElement.dataset.starts = JSON.stringify(starts);
    };
  });
  const board: OperationalBoard = {
    serverTime, timeZone: "Europe/Rome", version: "1", runs: [], orders: [card(0, "Alessia")],
  };
  await page.route("**/v1/pilot/stores/roma/operational-board", route => route.fulfill({ json: board }));
  let revision = 0;
  const refresh = async () => {
    const name = `Acqua ${++revision}`;
    board.orders[0].work[1].items[0].name = name;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText(`1 × ${name}`, { exact: true })).toBeVisible();
  };
  await page.goto(`${admin}${boardUrl}?sede=roma`);
  const enable = page.getByRole("button", { name: "Attiva audio", exact: true });
  const mute = page.getByRole("button", { name: "Disattiva audio", exact: true });
  await expect(page.locator("html")).toHaveAttribute("data-audio-attempt", "true");
  await expect(enable).toBeVisible();
  await enable.click();
  await expect(mute).toBeVisible();
  await page.getByRole("button", { name: "Bibite", exact: true }).click();
  const starts = () => page.evaluate(() => JSON.parse(document.documentElement.dataset.starts ?? "[]") as number[]);
  expect(await starts()).toEqual([]);
  board.orders = [card(0, "Alessia", shortTime, "preparing"), card(2, "Carlo", laterTime), card(4, "Elisa", laterTime)];
  await refresh();
  await expect.poll(starts).toHaveLength(2);
  const [first, second] = await starts();
  expect(second - first).toBeGreaterThan(0.32);
  board.orders.pop();
  await refresh();
  board.orders.push(card(4, "Elisa", laterTime));
  await refresh();
  expect(await starts()).toHaveLength(2);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(mute).toBeInViewport({ ratio: 1 });
  await mute.click();
  await expect(enable).toBeVisible();
  board.orders.push(card(6, "Giulia", laterTime));
  await refresh();
  expect(await starts()).toHaveLength(2);
  await page.reload();
  await expect(enable).toBeVisible();
  await page.getByRole("button", { name: "Bibite", exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-audio-attempt", "true");
  await enable.click();
  await expect(mute).toBeVisible();
  expect(await starts()).toEqual([]);
});

async function rulesTab(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Regole della bacheca" }).getByRole("button", { name, exact: true }).click();
}

async function editSlot(page: Page, name: string) {
  await rulesTab(page, "Fasce orarie");
  await page.getByRole("button", { name: "Modifica " + name }).click();
}

async function applyPanel(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Applica" }).click();
}

test("imposta la pianificazione della sede, salva una serata e rilegge le regole",async({context,page})=>{
  await context.addCookies([{name:"pizzaos-e2e-actor",value:"operator",url:admin}]);
  await page.goto(`${admin}${boardUrl}/regole?sede=roma`);
  const enabled=page.getByLabel("Pianificazione di cucina e consegne");
  await expect(enabled).toBeVisible();
  if (!await page.getByLabel("Reparto predefinito").count()) {
    await page.getByRole("button",{name:"Aggiungi reparto"}).click();
    await page.getByRole("textbox",{name:"Reparto", exact:true}).fill("Forno");
    await page.getByLabel("Minuti per lotto").fill("5");
    await page.getByLabel("Unità per lotto").fill("6");
    await applyPanel(page);
  }
  await enabled.check();
  await editSlot(page, "Fascia flessibile");
  await page.getByLabel("Sconto flessibile (%)").fill("7");
  await applyPanel(page);
  await rulesTab(page, "Turni");
  await page.getByLabel("Solo per la data").fill("2030-01-02");
  await page.getByLabel("Pizzaioli").fill("3");
  await page.getByRole("button",{name:"Salva regole"}).click();
  await expect(page.getByText("Configurazione salvata.",{exact:true}).first()).toBeVisible();
  await page.reload();
  await expect(enabled).toBeChecked();
  await editSlot(page, "Fascia flessibile");
  await expect(page.getByLabel("Sconto flessibile (%)")).toHaveValue("7");
  await page.keyboard.press("Escape");
  await rulesTab(page, "Turni");
  await page.getByRole("button",{name:"02/01/2030"}).click();
  await expect(page.getByLabel("Pizzaioli")).toHaveValue("3");
  await page.getByRole("button",{name:"Ripristina settimana tipo"}).click();
  await expect(page.getByLabel("Pizzaioli")).toHaveValue("1");
});

test("dopo un esito incerto rilegge l'ordine prima di offrire il prossimo comando", async ({ context, page }) => {
  const pending = card(4, "Elisa");
  const started: OperationalBoardOrder = {
    ...pending,
    order: { ...pending.order, status: "preparing", revision: 2 },
    work: pending.work.map(work => ({ ...work, state: "started", startedAt: serverTime })),
  };
  const requests: string[] = [];
  let committed = false;
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.route("**/v1/pilot/stores/roma/operational-board", route => {
    requests.push("board");
    return route.fulfill({ json: {
      serverTime, timeZone: "Europe/Rome", version: committed ? "iniziato" : "attesa", runs: [],
      orders: [committed ? started : pending],
    } satisfies OperationalBoard });
  });
  await page.route(`**/v1/pilot/stores/roma/operational-board/orders/${pending.order.id}/work`, route => {
    requests.push("work");
    committed = true;
    return route.abort("failed");
  });
  await page.goto(`${admin}${boardUrl}?sede=roma`);
  const order = page.getByRole("article", { name: `Ordine #${pending.order.id}`, exact: true });
  await order.getByRole("button", { name: "Avvia Pizze", exact: true }).click();
  await expect(order.getByRole("button", { name: /pront|conferma/i })).toBeVisible();
  expect(requests.filter(request => request === "work")).toHaveLength(1);
  expect(requests.slice(requests.indexOf("work") + 1)).toContain("board");
});

test("la fascia del superadmin rimane sopra la visualizzazione operativa", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin }]);
  await page.route("**/v1/pilot/stores/roma/operational-board", route => route.fulfill({
    json: { serverTime, timeZone: "Europe/Rome", version: "vuoto", orders: [], runs: [] } satisfies OperationalBoard,
  }));
  await page.goto(`${admin}${boardUrl}?sede=roma`);
  const banner = page.getByLabel("Contesto super admin");
  await expect(banner).toContainText("Pizzeria: Roma");
  await expect(banner.getByRole("link", { name: "Torna alla dashboard PizzaOS" })).toHaveAttribute("href", "/piattaforma");
  const boardLink = page.getByRole("banner").locator(`a[href="${orders}?sede=roma"]`);
  await expect(boardLink).toBeVisible();
  expect((await boardLink.boundingBox())!.y).toBeGreaterThanOrEqual((await banner.boundingBox())!.height);
});

test("Onboarding parte dal Profilo solo al clic e usa le Regole della stessa sede", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  const settings = "/v1/pilot/stores/roma/operational-board/settings";
  const requests: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith(settings)) requests.push(request.method());
  });
  const guide = page.getByRole("region", { name: /Onboarding/ });
  const start = page.getByRole("button", { name: "Onboarding", exact: true });
  await page.goto(`${admin}/operazioni/profilo?sede=roma&onboarding=1`);
  await expect(start).toBeVisible();
  await expect(guide).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pianificazione di cucina e consegne" }))
    .toHaveAttribute("href", `${boardUrl}/regole?sede=roma#pianificazione`);
  await start.press("Enter");
  await expect(guide.getByRole("heading")).toBeFocused();
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await guide.getByRole("button", { name: "Regole della bacheca" }).boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
  }
  const profileUrl = page.url();
  await guide.getByRole("button", { name: "Zone di consegna" }).click();
  await expect(page).toHaveURL(profileUrl);
  await expect(page.getByRole("group", { name: "Zone di consegna" })).toBeFocused();
  await expect(page.getByRole("group", { name: "Zone di consegna" })).toBeInViewport();
  expect(requests).toEqual([]);
  await guide.getByRole("button", { name: "Regole della bacheca" }).click();
  await expect(page.getByRole("heading", { name: "Reparti e capacità" })).toBeVisible();
  await page.getByRole("button", {name: "Configurazione guidata"}).click();
  await page.getByRole("button", {name: "Continua", exact:true}).click();
  await page.getByText("Impostazioni avanzate", {exact:true}).filter({visible:true}).click();
  const speed = page.getByLabel("Velocità di riserva (km/h)");
  const initial = await speed.inputValue();
  const next = initial === "28" ? "29" : "28";
  await speed.fill("150");
  await page.getByRole("button", {name: "Continua", exact:true}).click();
  await page.getByRole("button", { name: "Salva regole" }).click();
  await expect(speed).toBeFocused();
  expect(await speed.evaluate((input: HTMLInputElement) => input.validationMessage)).toBeTruthy();
  await speed.fill(next);
  await page.getByRole("button", {name: "Continua", exact:true}).click();
  await page.getByRole("button", {name: "Modifica Fascia normale"}).click();
  await page.getByLabel("Fascia normale (min)").fill("45");
  await page.keyboard.press("Escape");
  await page.getByRole("button", {name: "Indietro", exact:true}).click();
  expect(requests).toContain("GET");
  expect(requests).not.toContain("PATCH");
  page.once("dialog", dialog => dialog.dismiss());
  await guide.getByRole("button", { name: "Chiudi" }).click();
  await expect(speed).toHaveValue(next);
  const saving = page.waitForRequest(request => request.url().endsWith(settings) && request.method() === "PATCH");
  await page.getByRole("button", { name: "Salva regole" }).click();
  expect((await saving).postDataJSON()).toEqual({ fallbackSpeedKmH: { expected: Number(initial), value: Number(next) } });
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
  await guide.getByRole("button", { name: "Chiudi" }).click();
  await expect(start).toBeFocused();
  await start.click();
  await guide.getByRole("button", { name: "Regole della bacheca" }).click();
  await rulesTab(page,"Consegne");
  await expect(speed).toHaveValue(next);
  await page.reload();
  await expect(start).toBeVisible();
  await expect(guide).toHaveCount(0);
  expect(requests.filter(method => method === "PATCH")).toHaveLength(1);
});

test("Onboarding salva fasce, sconto, limiti e calendario senza attivare il motore", async ({ context, page, request }) => {
  const reset = await request.post("http://127.0.0.1:3864/_test/reset-menu-state", {
    headers: {
      "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters",
      "x-pizzaos-fixture-reset": "menu-ordering-reset", "x-pizzaos-origin": admin, origin: admin,
    }, data: {},
  });
  expect(reset.ok()).toBe(true);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${admin}/operazioni/profilo?sede=roma`);
  const guide = page.getByRole("region", { name: "Onboarding" });
  const start = page.getByRole("button", { name: "Onboarding", exact: true });
  const enterRules = async () => {
    await start.click();
    await page.getByRole("button", { name: "Pianificazione di cucina e consegne" }).click();
    await expect(guide.getByRole("button", { name: "Profilo" })).toBeVisible();
  };
  await enterRules();
  const planning = page.getByRole("checkbox", { name: "Pianificazione di cucina e consegne" });
  await expect(planning).not.toBeChecked();
  const values = {
    "Fascia normale (min)": "35", "Fascia flessibile (min)": "70", "Intervallo tra proposte (min)": "10",
    "Sconto flessibile (%)": "4", "Capacità borsa (pizze)": "7", "Consegne per giro": "3",
    "Sosta per consegna (min)": "4", "Tempo massimo dalla sfornata (min)": "30",
    "Preparazione (min)": "6", "Margine di sicurezza (%)": "12",
  };
  async function checkValues(write: boolean) {
    async function check(label: keyof typeof values) {
      const field = page.getByRole("spinbutton", { name:label, exact:true });
      if (write) await field.fill(values[label]);
      else await expect(field).toHaveValue(values[label]);
      const bounds = await field.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    }
    await editSlot(page, "Fascia normale");
    await check("Fascia normale (min)");
    await applyPanel(page);
    await editSlot(page, "Fascia flessibile");
    await check("Fascia flessibile (min)");
    await check("Sconto flessibile (%)");
    await applyPanel(page);
    const advanced = page.getByText("Impostazioni avanzate", {exact:true}).filter({visible:true});
    await advanced.click();
    await check("Intervallo tra proposte (min)");
    await check("Preparazione (min)");
    await check("Margine di sicurezza (%)");
    await rulesTab(page, "Consegne");
    await page.getByRole("article").filter({hasText:"Capacità borsa"}).getByRole("button", {name:"Modifica"}).click();
    await check("Capacità borsa (pizze)");
    await check("Consegne per giro");
    await applyPanel(page);
    await advanced.click();
    await check("Sosta per consegna (min)");
    await check("Tempo massimo dalla sfornata (min)");
    await rulesTab(page, "Turni");
  }
  await checkValues(true);
  const cooks = page.getByLabel("Pizzaioli", { exact: true });
  const date = page.getByLabel("Solo per la data", { exact: true });
  await page.getByRole("combobox", { name: "Settimana tipo", exact: true }).selectOption({ label: "Lunedì" });
  await cooks.fill("2");
  await date.fill("2030-01-07");
  await expect(cooks).toHaveValue("2");
  await cooks.fill("3");
  const save = page.waitForRequest(request =>
    request.url().endsWith("/stores/roma/operational-board/settings") && request.method() === "PATCH");
  await page.getByRole("button", { name: "Salva regole" }).click();
  const patch = (await save).postDataJSON();
  expect(Object.keys(patch).sort()).toEqual(["exceptions", "planning", "week"]);
  expect(patch.planning.value.enabled).toBe(false);
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
  await guide.getByRole("button", { name: "Chiudi" }).click();
  await enterRules();
  await expect(planning).not.toBeChecked();
  await checkValues(false);
  await expect(cooks).toHaveValue("2");
  await date.fill("2030-01-07");
  await expect(cooks).toHaveValue("3");
  await page.getByRole("button", { name: "Torna alla settimana" }).click();
  await expect(cooks).toHaveValue("2");
});

test("Onboarding distingue pranzo e cena e conserva le personalizzazioni del sabato", async ({ context, page, request }) => {
  const reset = await request.post("http://127.0.0.1:3864/_test/reset-menu-state", {
    headers: {
      "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters",
      "x-fixture-week": "open", "x-pizzaos-fixture-reset": "menu-ordering-reset", "x-pizzaos-origin": admin, origin: admin,
    }, data: {},
  });
  expect(reset.ok()).toBe(true);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${admin}/operazioni/profilo?sede=roma`);
  const guide = page.getByRole("region", { name: "Onboarding" });
  const start = page.getByRole("button", { name: "Onboarding", exact: true });
  const enterRules = async () => {
    await start.click();
    await page.getByRole("button", { name: "Pianificazione di cucina e consegne" }).click();
    await expect(guide.getByRole("button", { name: "Profilo" })).toBeVisible();
  };
  await enterRules();
  await rulesTab(page, "Turni");
  await page.getByLabel("Pranzo e cena", { exact:true }).check();
  await expect(page.getByLabel("Inizio cena")).toHaveValue("16:00");
  await page.getByLabel("Rider · Cena", {exact:true}).fill("2");
  await page.getByText("Personalizza la settimana", {exact:true}).click();
  const saturday = page.getByLabel("Rider · Sabato · Cena", {exact:true});
  await expect(saturday).toHaveValue("2");
  await page.getByLabel("+ Rider · Sabato · Cena", {exact:true}).click();
  await expect(saturday).toHaveValue("3");
  expect(await saturday.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Salva regole" }).click();
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
  await guide.getByRole("button", { name: "Chiudi" }).click();
  await enterRules();
  await rulesTab(page, "Turni");
  await page.getByText("Personalizza la settimana", {exact:true}).click();
  await expect(saturday).toHaveValue("3");
  await expect(page.getByLabel("Rider · Venerdì · Cena", {exact:true})).toHaveValue("2");
  await expect(page.getByLabel("Rider · Sabato · Pranzo", {exact:true})).toHaveValue("0");
});
