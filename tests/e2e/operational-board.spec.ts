import { expect, test } from "@playwright/test";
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

test("imposta la pianificazione della sede, salva una serata e rilegge le regole",async({context,page})=>{
  await context.addCookies([{name:"pizzaos-e2e-actor",value:"operator",url:admin}]);
  await page.goto(`${admin}${boardUrl}/regole?sede=roma`);
  const enabled=page.getByLabel("Pianificazione di cucina e consegne");
  await expect(enabled).toBeVisible();
  if (!await page.getByLabel("Minuti per lotto").count()) {
    await page.getByRole("button",{name:"Aggiungi reparto"}).click();
    await page.getByLabel("Reparto",{exact:true}).fill("Forno");
    await page.getByLabel("Minuti per lotto").fill("5");
    await page.getByLabel("Unità per lotto").fill("6");
  }
  await enabled.check();
  await page.getByLabel("Sconto flessibile (%)").fill("7");
  await page.getByLabel("Solo per la data").fill("2030-01-02");
  await page.getByLabel("Pizzaioli").fill("3");
  await page.getByRole("button",{name:"Salva regole"}).click();
  await expect(page.getByText("Configurazione salvata.",{exact:true}).first()).toBeVisible();
  await page.reload();
  await expect(enabled).toBeChecked();
  await expect(page.getByLabel("Sconto flessibile (%)")).toHaveValue("7");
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
