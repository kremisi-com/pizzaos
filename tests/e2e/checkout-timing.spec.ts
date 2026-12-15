import { expect, test } from "@playwright/test";
import type { IndividualCart } from "@pizzaos/domain";

const origin = "http://127.0.0.1:3961";
const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
  { productId: "pizza", quantity: 2, optionIds: [], notes: "" },
] };

test("il checkout ospite non segnala fasce assenti mentre carica il catalogo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina`);
  await page.evaluate(value => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: value })), cart);
  let releaseCatalog = () => {};
  let catalogRequested = false;
  const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve; });
  await page.route("**/api/pilot/v1/pilot/stores/roma", async route => {
    catalogRequested = true;
    await catalogGate;
    await route.continue();
  });
  try {
    await page.goto(`${origin}/ordina/checkout`);
    await expect.poll(() => catalogRequested).toBe(true);
    await expect(page.locator("[data-client-page-loader] > div")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Quando?", exact: true })).toHaveCount(0);
    await expect(page.locator("[data-client-route]").getByRole("heading")).toHaveCount(0);
    await expect(page.getByRole("radiogroup", { name: "Fasce orarie" })).toHaveCount(0);
    await expect(page.locator("[data-client-route]").getByText(/\b\d{1,2}:\d{2}\b/)).toHaveCount(0);
    await expect(page.getByText(/Non ci sono fasce disponibili/)).toHaveCount(0);
    await expect(page.getByText(/Prima fascia disponibile:/)).toHaveCount(0);
  } finally {
    releaseCatalog();
  }
  await expect(page.getByText(/Prima fascia disponibile:/)).toBeVisible();
  await expect(page.getByText(/Non ci sono fasce disponibili/)).toHaveCount(0);
});

test("la fascia flessibile della sede mantiene l'ora intera e la percentuale configurata",async({page,context,request})=>{
  const settingsUrl="http://127.0.0.1:3964/v1/pilot/stores/roma/operational-board/settings";
  const headers={"x-pizzaos-proxy-secret":"individual-e2e-proxy-secret-32-characters","x-pizzaos-origin":origin,origin,cookie:"pizzaos-e2e-actor=operator"};
  const response=await request.get(settingsUrl,{headers});
  expect(response.ok()).toBe(true);
  const {settings}=await response.json() as import("@pizzaos/domain").OperationalSetup;
  const patch=await request.patch(settingsUrl,{headers,data:{
    departments:{expected:settings.departments,value:[{id:"oven",name:"Forno",capacityGroup:"oven",minutes:5,batchSize:6}]},
    defaultDepartmentId:{expected:settings.defaultDepartmentId,value:"oven"},
    planning:{expected:settings.planning,value:{...settings.planning,enabled:true,discount:7}}
  }});
  expect(patch.ok(),await patch.text()).toBe(true);
  const updated=await patch.json() as import("@pizzaos/domain").OperationalSetup;
  try {
  await context.addCookies([{name:"pizzaos-e2e-actor",value:"alice",url:origin}]);
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+"/ordina");
  await page.evaluate(value=>localStorage.setItem("pizzaos.individual-cart.v1",JSON.stringify({version:1,updatedAt:new Date().toISOString(),cart:value})),cart);
  await page.goto(origin+"/ordina/checkout");
  await page.getByRole("button",{name:"Conferma gli aggiornamenti",exact:true}).click();
  const confirm=page.getByRole("button",{name:"Conferma e invia ordine",exact:true});
  await page.getByRole("combobox",{name:"Quando?",exact:true}).selectOption({label:"Orario flessibile - 7% sconto"});
  await expect(confirm).toBeDisabled();
  await page.getByRole("button",{name:"Cambia data",exact:true}).click();
  await page.getByRole("button",{name:/^Domani,/}).click();
  const quoted=page.waitForResponse(r=>r.url().endsWith("/quote")&&r.request().method()==="POST"&&Boolean((r.request().postDataJSON() as {cart:IndividualCart}).cart.flexibleSlotId));
  await page.getByRole("radiogroup",{name:"Fasce orarie"}).getByRole("radio").first().check();
  await expect(confirm).toBeEnabled();
  const quote=await (await quoted).json() as import("@pizzaos/domain").IndividualQuote;
  expect(quote.flexibleDiscountCents).toBe(112);
  expect(Date.parse(quote.slotEndsAt!)-Date.parse(quote.slotStartsAt)).toBe(3600000);
  } finally {
    const restored=await request.patch(settingsUrl,{headers,data:{
      departments:{expected:updated.settings.departments,value:settings.departments},
      defaultDepartmentId:{expected:updated.settings.defaultDepartmentId,value:settings.defaultDepartmentId},
      planning:{expected:updated.settings.planning,value:settings.planning}
    }});
    expect(restored.ok(),await restored.text()).toBe(true);
  }
});

test("scelta data e slot, coppia flessibile e totale canonico sul checkout mobile", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina`);
  await page.evaluate(value => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: value })), cart);
  await page.goto(`${origin}/ordina/checkout`);
  await page.getByRole("button", { name: "Conferma gli aggiornamenti", exact: true }).click();
  const timing = page.getByRole("combobox", { name: "Quando?", exact: true });
  await expect(page.getByText(/Prima fascia disponibile:/)).toBeVisible();
  await expect(timing.getByRole("option")).toHaveCount(3);
  await timing.selectOption({ label: "Scegli orario" });
  const slots = page.getByRole("radiogroup", { name: "Fasce orarie" });
  await expect(slots.getByRole("radio").first()).toBeVisible();
  const confirm = page.getByRole("button", { name: "Conferma e invia ordine", exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByRole("button", { name: "Cambia data", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Cambia data", exact: true });
  await expect(panel).toBeVisible();
  await page.screenshot({ path: "test-results/checkout-timing/date-sheet.png" });
  await panel.getByRole("button", { name: /^Domani,/ }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cambia data", exact: true })).toBeFocused();
  await slots.getByRole("radio").first().check();
  await expect(confirm).toBeEnabled();
  await page.screenshot({ path: "test-results/checkout-timing/single-slots.png" });

  await timing.selectOption({ label: "Orario flessibile - 3% sconto" });
  await expect(confirm).toBeDisabled();
  const quoted = page.waitForResponse(response => response.url().endsWith("/quote") && response.request().method() === "POST");
  await slots.getByRole("radio").first().check();
  await expect(confirm).toBeEnabled();
  await page.screenshot({ path: "test-results/checkout-timing/flexible-slots.png" });
  const response = await quoted;
  expect(response.ok()).toBe(true);
  const quote = await response.json() as { totalCents: number; flexibleDiscountCents: number; slotId: string };
  expect(quote).toMatchObject({ totalCents: 1552, flexibleDiscountCents: 48 });
  expect(quote.slotId).toBeTruthy();
  const summary = page.getByRole("region", { name: "Riepilogo da confermare" });
  await expect(summary).toContainText("Orario flessibile - 3% sconto");
  await expect(summary).toContainText("0,48");
  await expect(summary.getByText(/^Orario:/)).toHaveCount(0);
  await expect(slots.getByRole("radio").first()).toBeChecked();
  await page.reload();
  await expect(timing).toHaveValue("flexible");
  await expect(slots.getByRole("radio").first()).toBeChecked();
  await timing.selectOption({ label: "Appena possibile" });
  await expect(page.getByText(/Prima fascia disponibile:/)).toBeVisible();
  await expect(slots).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 740 });
  await timing.selectOption({ label: "Scegli orario" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
