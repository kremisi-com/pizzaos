// @vitest-environment node

import { createDefaultWeeklyOrderSchedule, defaultDeliveryPlanning, emptyPlanningDay } from "@pizzaos/domain";
import { createOrderPushService } from "./order-push";
import { createECDH, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest, InjectOptions } from "fastify";
import type {
  IndividualActor,
  IndividualCart,
  IndividualOrder,
  IndividualSlot,
  OperationalBoard,
  OperationalBoardOrder,
  OperationalDepartment,
  OperationalSettingsPatch,
  OperationalSetup,
  OperationalWorkCommand,
} from "@pizzaos/domain";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { createDiagnostics } from "./diagnostics";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository } from "./ordering-contract";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createOrderingService } from "./ordering-service";
import { phoneVerificationSchemaSql } from "./phone-verification";
import { cart, customer, otherCustomer, fixture, operator, outsider, rider, root, store } from "./promotions/promotions.test-fixture";

const actors = [root, operator, outsider, customer, rider];
const baseUrl = "/v1/pilot/stores/store-a/operational-board";
const settingsUrl = `${baseUrl}/settings`;
const workUrl = (id: string) => `${baseUrl}/orders/${id}/work`;
const ordersUrl = "/v1/pilot/orders?storeId=store-a";
const minutes = (value: number) => value * 60_000;

const fryer: OperationalDepartment = { id: "fritti", name: "Fritti", capacityGroup: "banco", minutes: 8, batchSize: null };
const drinks: OperationalDepartment = { id: "bibite", name: "Bibite", capacityGroup: "banco", minutes: 2, batchSize: null };
const address = { text: "Via Roma 10", latitude: 45.04, longitude: 9 };
const applications: FastifyInstance[] = [];

afterEach(async () => { await Promise.all(applications.splice(0).map(app => app.close())); });

async function setup(slots?: IndividualSlot[], roadTimes?: Parameters<typeof createOrderingService>[0]["operationalRoadTimes"], repository?: OrderingRepository) {
  const commerce = await fixture(repository);
  const service = roadTimes ? createOrderingService({ ...commerce.options, operationalRoadTimes: roadTimes }) : commerce.service;
  if (repository) await service.invite(root, "store-a", operator.email);
  const current = await service.catalog("store-a", operator);
  const configuration = store();
  configuration.products[0] = { ...configuration.products[0], name: "Fritto" };
  configuration.products[1] = { ...configuration.products[1], name: "Bibita" };
  const windows = slots ?? configuration.slots.map(slot => ({ ...slot, endsAt: new Date(Date.parse(slot.startsAt) + minutes(10)).toISOString() }));
  await service.saveStore(root, { ...configuration, configurationRevision: current.configurationRevision, slots: windows });
  const api = client(service);
  if (!repository) applications.push(api.app);
  async function accept(selected: IndividualCart = cart(), method: "cash" | "card" = "cash") {
    const { order } = await commerce.submit(selected, method);
    return api.result<IndividualOrder>("POST", `/v1/pilot/orders/${order.id}/actions`, { action: "accept" });
  }
  return { ...commerce, ...api, service, accept };
}

function client(service: Parameters<typeof buildOrderingApp>[0]["service"]) {
  async function authenticate(request: FastifyRequest) {
    return actors.find(actor => actor.id === request.headers["x-test-actor"]) ?? null;
  }

  const app = buildOrderingApp({ service, authenticate, diagnostics: createDiagnostics({ level: "silent" }) });
  function request(method: InjectOptions["method"], url: string, payload?: object, actor: IndividualActor | null = operator) {
    return app.inject({ method, url, payload, headers: actor ? { "x-test-actor": actor.id } : {} });
  }
  async function result<T>(method: InjectOptions["method"], url: string, payload?: object) {
    const response = await request(method, url, payload);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<T>();
  }
  function board() { return result<OperationalBoard>("GET", baseUrl); }
  function readSettings() { return result<OperationalSetup>("GET", settingsUrl); }
  function saveSettings(patch: OperationalSettingsPatch) { return result<OperationalSetup>("PATCH", settingsUrl, patch); }
  async function configure(otherPatch: OperationalSettingsPatch = {}) {
    const { settings } = await readSettings();
    return saveSettings({
      departments: { expected: settings.departments, value: [fryer, drinks] },
      defaultDepartmentId: { expected: settings.defaultDepartmentId, value: drinks.id },
      products: { expected: settings.products, value: { a: fryer.id } },
      ...otherPatch,
    });
  }
  async function row(id: string) { return findOrder(await board(), id); }
  async function canonical(id: string) {
    const order = (await result<IndividualOrder[]>("GET", ordersUrl)).find(candidate => candidate.id === id);
    if (!order) throw new Error(`Ordine ${id} assente dalla coda canonica`);
    return order;
  }
  function update(orderId: string, input: OperationalWorkCommand) {
    return result<IndividualOrder>("POST", workUrl(orderId), input);
  }
  return { app, request, result, board, readSettings, saveSettings, configure, row, canonical, update };
}

describe("inserimento da operatore", () => {
  const preview = "/v1/pilot/operator/quote";
  const orders = "/v1/pilot/operator/orders";
  it("nessun blocco prima della conferma e una sola comanda dopo risposta persa", async () => {
    const { request, result, board } = await setup();
    const draft = { cart: cart(), surface: "board" };
    for (const actor of [null, customer, outsider, rider]) {
      expect([401, 403]).toContain((await request("POST", preview, draft, actor)).statusCode);
    }
    const { fingerprint } = await result<{ fingerprint: string }>("POST", preview, draft);
    expect((await board()).orders).toHaveLength(0);
    const input = { ...draft, fingerprint, channel: "phone", idempotencyKey: "operatore-1" };
    const [order, retry] = await Promise.all([1, 2].map(() => result<IndividualOrder>("POST", orders, input)));
    expect(order.id).toBe(retry.id);
    expect(order).toMatchObject({ status: "accepted", payment: "cash_due", acceptanceDeadline: null,
      operator: { channel: "phone", actorId: operator.id }, contact: { phone: "", email: "" } });
    expect(order.customerId).not.toBe(operator.id);
    expect((await board()).orders.map(row => row.order.id)).toEqual([order.id]);
    const url = orders + "/operatore-1?storeId=store-a";
    expect((await result<IndividualOrder>("GET", url)).id).toBe(order.id);
    expect((await request("GET", url, undefined, outsider)).statusCode).toBe(403);
    expect((await request("POST", orders, { ...input, phone: "123" })).statusCode).toBe(409);
  });
  it("richiede conferma per il lavoro iniziato e riconcilia la differenza esterna", async () => {
    const { result, request, configure, update, row } = await setup();
    await configure();
    const draft = { cart: cart(), surface: "board", channel: "phone" };
    const path = "/v1/pilot/operator/orders";
    const preview = "/v1/pilot/operator/quote";
    const { fingerprint } = await result<IndividualOrder["quote"]>("POST", preview, { cart: draft.cart, surface: draft.surface });
    const first = await result<IndividualOrder>("POST", path, { ...draft, collectedExternally: true, fingerprint, idempotencyKey: "creation" });
    await update(first.id, command(await row(first.id), fryer.id, "start"));
    const current = (await row(first.id)).order;
    const change = { surface: "board", cart: cart({ lines: [line("a"), line("b")] }),
      edit: { orderId: current.id, expectedRevision: current.revision } };
    const quote = await result<IndividualOrder["quote"]>("POST", preview, change);
    expect(quote.editImpact?.started).toContain(fryer.name);
    const input = { ...change, fingerprint: quote.fingerprint, idempotencyKey: "edited", channel: draft.channel };
    expect((await request("POST", path, input)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await request("POST", path, { ...input, confirmWork: true })).statusCode).toBeGreaterThanOrEqual(400);
    const confirmed = { ...input, confirmWork: true, settledDifferenceCents: quote.editImpact?.differenceCents };
    const edited = await result<IndividualOrder>("POST", path, confirmed);
    expect(edited.id).toBe(first.id);
    expect(edited.quote.lines).toHaveLength(2);
    expect((await row(first.id)).work.find(w => w.departmentId === fryer.id)?.state).toBe("started");
    expect(await result<IndividualOrder>("POST", path, confirmed)).toEqual(edited);
    expect((await request("POST", path, { ...confirmed, idempotencyKey: "stale" })).statusCode).toBe(409);
  });
  it("non rimanda in cucina le unità pronte dopo più modifiche consecutive", async () => {
    const { result, configure, update, row } = await setup();
    await configure();
    const path = "/v1/pilot/operator/orders";
    const preview = "/v1/pilot/operator/quote";
    const draft = { cart: cart({ lines: [line("a"), line("b")] }), surface: "board" };
    const { fingerprint } = await result<IndividualOrder["quote"]>("POST", preview, draft);
    const first = await result<IndividualOrder>("POST", path, { ...draft, channel: "phone", fingerprint, idempotencyKey: "create-a" });
    for (const action of ["start", "ready"] as const)
      await update(first.id, command(await row(first.id), fryer.id, action));
    for (const notes of ["prima", "seconda", "terza"]) {
      const current = (await row(first.id)).order;
      const change = { surface: "board", cart: cart({ notes, lines: [{ ...line("a"), quantity: 2 }, line("b")] }),
        edit: { orderId: current.id, expectedRevision: current.revision } };
      const quote = await result<IndividualOrder["quote"]>("POST", preview, change);
      await result<IndividualOrder>("POST", path, { ...change, fingerprint: quote.fingerprint, idempotencyKey: notes, channel: "phone", confirmWork: true });
      const work = (await row(first.id)).work.find(w => w.departmentId === fryer.id);
      expect(work?.items[0].quantity).toBe(1);
      if (notes === "seconda") await update(first.id, command(await row(first.id), fryer.id, "start"));
      if (notes === "terza") expect(work?.state).toBe("started");
    }
  });
  it("non espone le revisioni interne al cliente e non libera le scorte già preparate", async () => {
    const { result, request, configure, update, row, accept, service } = await setup();
    await configure();
    const order = await accept(cart({lines: [{ ...line("a"), quantity: 2 }, line("b")]}));
    async function edit(lines: IndividualCart["lines"]) {
      const current = (await row(order.id)).order;
      const draft = {surface:"board", cart: cart({lines, notes:"aggiornata"}), edit:{orderId:order.id,expectedRevision:current.revision}};
      const quote = await result<IndividualOrder["quote"]>("POST", "/v1/pilot/operator/quote", draft);
      return result<IndividualOrder>("POST", "/v1/pilot/operator/orders", {...draft, fingerprint:quote.fingerprint,
        idempotencyKey:randomUUID(), channel:"online", confirmWork:true});
    }
    await edit(order.cart.lines);
    const notes = await request("PATCH", "/v1/pilot/orders/" + order.id + "/notes", {notes:"nota"}, customer);
    expect(notes.statusCode).toBe(200);
    expect(notes.json()).not.toHaveProperty("operatorEdits");
    for (const action of ["start", "ready"] as const) await update(order.id, command(await row(order.id), fryer.id, action));
    await edit([line("a"), line("b")]);
    for (const action of ["start", "ready"] as const) await update(order.id, command(await row(order.id), drinks.id, action));
    await service.action(operator, order.id, {action:"complete"});
    expect((await service.catalog("store-a", operator)).ingredients.find(i => i.id === "dough")?.stock).toBe(997);
  });
  it("blocca il cambio di ricetta anche a parità di quantità complessiva", async () => {
    const { options, configure, update, row, accept, service } = await setup();
    await configure();
    const order = await accept(cart({lines:[line("a"), line("b")]}));
    for (const action of ["start", "ready"] as const) await update(order.id, command(await row(order.id), fryer.id, action));
    await options.repository.transact(state => {
      const products = state.stores[order.storeId].products;
      products[0].ingredients = {};
      products[1].ingredients = { dough: 2 };
    });
    const current = (await row(order.id)).order;
    await expect(service.operatorQuote(operator, { surface:"board", cart: cart(),
      edit: {orderId: order.id, expectedRevision: current.revision} })).rejects.toMatchObject({code:"inventory_changed"});
  });
  it("una variante differente non usa la porzione già pronta", async () => {
    const { result, configure, update, row, accept } = await setup();
    await configure();
    const order = await accept(cart({lines:[line("a"), line("b")]}));
    for (const action of ["start", "ready"] as const) await update(order.id, command(await row(order.id), fryer.id, action));
    const current = (await row(order.id)).order;
    const draft = {surface:"board", cart: cart({lines:[{...line("a"), optionIds:["extra"]}, line("b")]}),
      edit: {orderId: order.id, expectedRevision: current.revision}};
    const quote = await result<IndividualOrder["quote"]>("POST", "/v1/pilot/operator/quote", draft);
    await result<IndividualOrder>("POST", "/v1/pilot/operator/orders", {...draft, fingerprint: quote.fingerprint,
      idempotencyKey: randomUUID(), channel:"online", confirmWork:true});
    expect((await row(order.id)).work.find(item => item.departmentId === fryer.id)?.state).toBe("pending");
  });
  it("una conferma tardiva non chiude una variante sostituita", async () => {
    const { result, request, configure, update, row, accept } = await setup();
    await configure();
    const order = await accept(cart({lines:[line("a"), line("b")]}));
    await update(order.id, command(await row(order.id), fryer.id, "start"));
    const stale = command(await row(order.id), fryer.id, "ready");
    const current = (await row(order.id)).order;
    const draft = {surface:"board", cart: cart({lines:[{...line("a"), optionIds:["extra"]}, line("b")]}),
      edit: {orderId: order.id, expectedRevision: current.revision}};
    const quote = await result<IndividualOrder["quote"]>("POST", "/v1/pilot/operator/quote", draft);
    await result<IndividualOrder>("POST", "/v1/pilot/operator/orders", {...draft, fingerprint: quote.fingerprint,
      idempotencyKey: randomUUID(), channel:"online", confirmWork:true});
    expect((await request("POST", workUrl(order.id), stale)).statusCode).toBe(409);
    expect((await row(order.id)).work.find(item => item.departmentId === fryer.id)?.state).toBe("started");
  });
  it("le note conservano le porzioni pronte anche dopo un cambio di reparto", async () => {
    const { result, saveSettings, configure, update, row, accept } = await setup();
    await configure();
    const order = await accept(cart({lines:[line("a"), line("b")]}));
    for (const action of ["start", "ready"] as const) await update(order.id, command(await row(order.id), fryer.id, action));
    await saveSettings({products:{expected:{a:fryer.id}, value:{}}});
    const current = (await row(order.id)).order;
    const draft = {surface:"board", cart: cart({notes:"Aggiornata", lines:[line("a"), line("b")]}),
      edit: {orderId: order.id, expectedRevision: current.revision}};
    const quote = await result<IndividualOrder["quote"]>("POST", "/v1/pilot/operator/quote", draft);
    await result<IndividualOrder>("POST", "/v1/pilot/operator/orders", {...draft, fingerprint: quote.fingerprint,
      idempotencyKey: randomUUID(), channel:"online", confirmWork:true});
    expect((await row(order.id)).work.find(item => item.departmentId === fryer.id)?.state).toBe("ready");
  });
  it("da Ordini consente domani, dalla bacheca lo respinge anche a conferma", async () => {
    const { result, request } = await setup([{ id: "slot", startsAt: "2030-01-02T12:30:00.000Z", capacity: 1 }]);
    const draft = { surface: "orders", cart: cart() };
    const { fingerprint } = await result<{ fingerprint: string }>("POST", preview, draft);
    const input = { ...draft, fingerprint, channel: "counter", idempotencyKey: "domani", collectedExternally: true };
    expect((await request("POST", orders, { ...input, surface: "board" })).statusCode).toBeGreaterThanOrEqual(400);
    expect(await result<IndividualOrder>("POST", orders, input)).toMatchObject({
      status: "accepted", method: "external", payment: "paid", providerIntentId: null
    });
    expect((await request("POST", orders, { ...input, idempotencyKey: "extra" })).statusCode).toBeGreaterThanOrEqual(400);
  });
});

function findOrder(board: OperationalBoard, id: string) {
  const row = board.orders.find(candidate => candidate.order.id === id);
  if (!row) throw new Error(`Ordine ${id} assente dalla visualizzazione operativa`);
  return row;
}

function command(row: OperationalBoardOrder, departmentId: string, action: OperationalWorkCommand["action"]): OperationalWorkCommand {
  const work = row.work.find(candidate => candidate.departmentId === departmentId);
  if (!work) throw new Error(`Lavorazione ${departmentId} assente dall'ordine ${row.order.id}`);
  return { workId: work.id, action, expected: action === "start" ? "pending" : "started", routingToken: row.routingToken, requestId: randomUUID() };
}

function line(productId: string, notes = "") {
  return { productId, quantity: 1, optionIds: [], notes };
}

describe("contratto HTTP della visualizzazione operativa", () => {
  it("limita letture e modifiche agli operatori della sede", async () => {
    const f = await setup();
    await f.configure();
    const order = await f.accept();
    const change = command(await f.row(order.id), fryer.id, "start");
    for (const [method, url, payload] of [
      ["GET", baseUrl, undefined],
      ["GET", settingsUrl, undefined],
      ["PATCH", settingsUrl, { fallbackSpeedKmH: { expected: 15, value: 18 } }],
      ["POST", workUrl(order.id), change],
    ] as const) {
      expect((await f.request(method, url, payload, null)).statusCode).toBe(401);
      for (const actor of [outsider, customer, rider]) {
        expect((await f.request(method, url, payload, actor)).statusCode).toBe(403);
      }
    }
    expect((await f.canonical(order.id)).status).toBe("accepted");
    expect((await f.row(order.id)).work[0].state).toBe("pending");
  });

  it("protegge i default e le variazioni della settimana con una sola scrittura condizionale",async()=>{
    const f=await setup();
    const {settings}=await f.configure();
    const staffing={lunch:{cooks:1,riders:0},dinner:{cooks:2,riders:2},vehicle:"car" as const,split:960};
    const planning={expected:settings.planning!,value:{...settings.planning!,staffing}};
    const week={expected:settings.week!,value:settings.week!.map((d,i)=>i===5?{...d,meals:{dinner:{riders:4}}}:d)};
    expect((await f.request("PATCH",settingsUrl,{planning},outsider)).statusCode).toBe(403);
    await f.saveSettings({planning});
    expect((await f.request("PATCH",settingsUrl,{planning,week})).statusCode).toBe(409);
    expect((await f.readSettings()).settings.week).toEqual(week.expected);
    await f.saveSettings({week});
    const invalid={...week.value[5],meals:{lunch:{bands:[{from:950,until:990,riders:1,cooks:2}]}}};
    expect((await f.request("PATCH",settingsUrl,{exceptions:{expected:{},value:{"2030-01-05":invalid}}})).statusCode).toBe(400);
    expect((await f.readSettings()).settings).toMatchObject({planning:planning.value,week:week.value,exceptions:{}});
  });

  it("applica solo i campi previsti, confronta le mappe per contenuto e rifiuta il patch intero in conflitto", async () => {
    const f = await setup();
    const initial = await f.configure();
    const { settings } = initial;
    const products = { a: fryer.id, b: drinks.id };
    const [productWrite, speedWrite] = await Promise.all([
      f.saveSettings({ products: { expected: settings.products, value: products } }),
      f.saveSettings({ fallbackSpeedKmH: { expected: settings.fallbackSpeedKmH, value: 19 } }),
    ]);
    expect(productWrite.settings.products).toEqual(products);
    expect(speedWrite.settings.fallbackSpeedKmH).toBe(19);
    const precedence = [...settings.precedence].reverse();
    const rejected = await f.request("PATCH", settingsUrl, {
      precedence: { expected: settings.precedence, value: precedence },
      fallbackSpeedKmH: { expected: settings.fallbackSpeedKmH, value: 22 },
    });
    expect(rejected.statusCode, rejected.body).toBe(409);
    expect((await f.readSettings()).settings).toEqual({ ...settings, products, fallbackSpeedKmH: 19 });

    const saved = await f.saveSettings({
      products: { expected: { b: drinks.id, a: fryer.id }, value: { a: fryer.id } },
      precedence: { expected: settings.precedence, value: precedence },
    });
    expect(saved.settings).toEqual({ ...settings, products: { a: fryer.id }, precedence, fallbackSpeedKmH: 19 });

    const cleared = await f.saveSettings({
      departments: { expected: saved.settings.departments, value: [] },
      defaultDepartmentId: { expected: saved.settings.defaultDepartmentId, value: null },
      products: { expected: saved.settings.products, value: {} },
    });
    expect(cleared.settings.defaultDepartmentId).toBeNull();
    expect(cleared.settings.fallbackSpeedKmH).toBe(19);
  });

  it("smista due lavorazioni, conserva la nota del singolo articolo e cambia stato solo alla prima partenza e all'ultima conferma", async () => {
    const f = await setup();
    await f.configure();
    const order = await f.accept(cart({ lines: [line("a", "Senza sale"), line("b")] }));
    const first = await f.row(order.id);
    expect(first.work).toHaveLength(2);
    expect(first.work).toEqual(expect.arrayContaining([
      expect.objectContaining({ departmentId: fryer.id, state: "pending", items: [expect.objectContaining({ productId: "a", instructions: expect.arrayContaining(["Senza sale"]) })] }),
      expect.objectContaining({ departmentId: drinks.id, state: "pending", items: [expect.objectContaining({ productId: "b", instructions: [] })] }),
    ]));

    const start = command(first, fryer.id, "start");
    const preparing = await f.update(order.id, start);
    expect(preparing.status).toBe("preparing");
    expect(await f.update(order.id, start)).toMatchObject({ status: "preparing", revision: preparing.revision });
    expect(await f.canonical(order.id)).toMatchObject({ status: "preparing", revision: preparing.revision });
    expect((await f.row(order.id)).routingToken).toBe(first.routingToken);

    const blocked = await f.request("POST", workUrl(order.id), command(first, drinks.id, "start"));
    expect(blocked.statusCode, blocked.body).toBe(409);
    const readyFryer = await f.update(order.id, command(first, fryer.id, "ready"));
    expect(readyFryer.status).toBe("preparing");
    expect((await f.update(order.id, command(first, drinks.id, "start"))).status).toBe("preparing");
    const ready = await f.update(order.id, command(first, drinks.id, "ready"));
    expect(ready.status).toBe("ready");
    expect(await f.canonical(order.id)).toMatchObject({ status: "ready", revision: ready.revision });
    const final = await f.row(order.id);
    expect(final.work.map(work => work.state)).toEqual(["ready", "ready"]);
    expect(final.routingToken).toBe(first.routingToken);
  });

  it("risolve atomicamente due avvii concorrenti di ordini diversi sullo stesso gruppo", async () => {
    const f = await setup();
    await f.configure();
    const first = await f.accept();
    const second = await f.accept(cart({ lines: [line("b")] }));
    const inputs = [
      { id: first.id, department: fryer.id, row: await f.row(first.id) },
      { id: second.id, department: drinks.id, row: await f.row(second.id) },
    ];
    const responses = await Promise.all(inputs.map(input => f.request("POST", workUrl(input.id), command(input.row, input.department, "start"))));
    expect(responses.map(response => response.statusCode).sort()).toEqual([200, 409]);
    const rows = await Promise.all(inputs.map(input => f.row(input.id)));
    expect(rows.map(row => row.order.status).sort()).toEqual(["accepted", "preparing"]);
    expect(rows.flatMap(row => row.work.map(work => work.state)).sort()).toEqual(["pending", "started"]);
  });

  it("aspetta l'esito di un'aggiunta e rifiuta il token precedente dopo l'aggiornamento degli articoli", async () => {
    const f = await setup();
    await f.configure();
    f.payments.createStatus = "paid";
    const order = await f.accept(cart(), "card");
    const before = await f.row(order.id);
    const start = command(before, fryer.id, "start");
    f.payments.createStatus = "requires_action";
    const additions = [line("b")];
    const quote = await f.service.additionQuote(customer, order.id, additions);
    const pending = await f.service.additions(customer, order.id, { lines: additions, fingerprint: quote.fingerprint, idempotencyKey: randomUUID() });
    const intent = pending.order.additions?.[0]?.providerIntentId;
    if (!intent) throw new Error("Intento dell'aggiunta in attesa assente");

    const blocked = await f.request("POST", workUrl(order.id), start);
    expect(blocked.statusCode, blocked.body).toBeGreaterThanOrEqual(400);
    expect(blocked.statusCode, blocked.body).toBeLessThan(500);
    expect((await f.canonical(order.id)).status).toBe("accepted");
    expect((await f.row(order.id)).work[0].state).toBe("pending");
    f.payments.settle(intent, "paid");
    await f.service.reconcile(customer, order.id);

    const after = await f.row(order.id);
    expect(after.routingToken).not.toBe(before.routingToken);
    expect(after.work).toHaveLength(2);
    const stale = await f.request("POST", workUrl(order.id), start);
    expect(stale.statusCode, stale.body).toBe(409);
    expect((await f.canonical(order.id)).status).toBe("accepted");
    expect((await f.update(order.id, command(after, fryer.id, "start"))).status).toBe("preparing");
  });

  it("mantiene visibile la consegna senza un piano e usa l'inizio fascia per il ritiro", async () => {
    const f = await setup();
    await f.configure();
    const delivery = await f.accept(cart({ mode: "delivery", address }));
    const pickup = await f.accept();
    const plan = await f.board();
    expect(plan.runs).toEqual([]);
    expect(findOrder(plan, delivery.id)).toMatchObject({ risk: "route_unavailable", order: { status: "accepted" } });
    expect(findOrder(plan, pickup.id)).toMatchObject({ targetAt: pickup.quote.slotStartsAt, order: { status: "accepted" } });
    expect((await f.canonical(delivery.id)).status).toBe("accepted");
  });

  it("antepone l'ora limite di avvio alla precedenza del ritiro ed evita sovrapposizioni di capacità", async () => {
    const f = await setup();
    const assigned = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const initial = await f.readSettings();
    const { settings } = await f.configure({ riders: { expected: initial.settings.riders, value: [{ riderId: assigned.id, vehicle: "bike" }] } });
    expect(settings.precedence[0]).toBe("pickup");
    const pickup = await f.accept();
    const delivery = await f.accept(cart({ mode: "delivery", address, lines: [line("b")] }));
    const plan = await f.board();
    const pickupPlan = findOrder(plan, pickup.id);
    const deliveryPlan = findOrder(plan, delivery.id);
    const run = plan.runs.find(candidate => candidate.orderIds.includes(delivery.id));
    expect(run).toMatchObject({ riderId: assigned.id, orderIds: [delivery.id], estimated: true });
    const prepPickup = pickupPlan.work[0];
    const prepDelivery = deliveryPlan.work[0];
    expect(deliveryPlan.targetAt).not.toBeNull();
    expect(Date.parse(deliveryPlan.targetAt ?? "")).toBeLessThanOrEqual(Date.parse(run?.departureAt ?? ""));
    expect(Date.parse(run?.departureAt ?? "")).toBeLessThan(Date.parse(delivery.quote.slotStartsAt));
    expect(Date.parse(prepDelivery.latestStartAt ?? "")).toBeLessThan(Date.parse(prepPickup.latestStartAt ?? ""));
    expect(Date.parse(prepDelivery.startAt ?? "") + minutes(prepDelivery.minutes)).toBeLessThanOrEqual(Date.parse(prepPickup.startAt ?? ""));
    expect((await f.canonical(pickup.id)).status).toBe("accepted");
    expect((await f.canonical(delivery.id)).status).toBe("accepted");
  });

  it("consiglia il giro vicino successivo senza sostituire Appena possibile",async()=>{
    const f=await setup([{id:"slot",startsAt:"2030-01-01T12:30:00Z",endsAt:"2030-01-01T15:00:00Z",capacity:1}]);
    const assigned=await f.delivery.inviteRider(root,"store-a",rider.email,rider.name);
    const {settings}=await f.readSettings();
    const day={...emptyPlanningDay(),shifts:[{riderId:assigned.id,from:720,until:1020}]};
    await f.configure({
      riders:{expected:[],value:[{riderId:assigned.id,vehicle:"bike"}]},
      planning:{expected:settings.planning!,value:{...defaultDeliveryPlanning(),enabled:true,age:40}},
      week:{expected:settings.week!,value:Array.from({length:7},()=>day)}
    });
    const target=cart({mode:"delivery",address:{...address,latitude:45.005},slotId:null,lines:[line("a")]});
    const catalog=await f.service.catalog("store-a");
    const reserved=catalog.slots[4]!;
    await f.accept({...target,slotId:reserved.id});
    const quote=await f.service.quote(target,otherCustomer);
    expect(quote.slotId).toBe(catalog.slots[0]!.id);
    expect(quote.planningAdvice?.suggested).toContain(catalog.slots[5]!.id);
    expect(quote.planningAdvice?.suggested).not.toContain(quote.slotId);
  });

  it("suggerisce la consegna nel turno parziale e anticipa il rientro rispetto alla fine fascia", async()=>{
    const f=await setup([{id:"slot",startsAt:"2030-01-01T12:30:00Z",endsAt:"2030-01-01T13:30:00Z",capacity:1}]);
    const assigned=await f.delivery.inviteRider(root,"store-a",rider.email,rider.name);
    const {settings}=await f.readSettings();
    const day={...emptyPlanningDay(),shifts:[{riderId:assigned.id,from:780,until:825},{riderId:assigned.id,from:839,until:855}]};
    const policy={...defaultDeliveryPlanning(),enabled:true,bag:1};
    await f.configure({
      riders:{expected:[],value:[{riderId:assigned.id,vehicle:"bike"}]},
      planning:{expected:settings.planning!,value:policy},
      week:{expected:settings.week!,value:Array.from({length:7},()=>day)}
    });
    const target=cart({mode:"delivery",address:{...address,latitude:45},slotId:null,lines:[line("a")]});
    const quote=await f.service.quote(target,customer);
    expect(quote.planningAdvice?.suggested).toContain(quote.slotId);
    await expect(f.service.quote({...target,lines:[{...line("a"),quantity:2}]},customer)).rejects.toMatchObject({code:"slot_unavailable"});
    const order=await f.accept(target);
    const plan=await f.board();
    expect(plan.runs[0]?.orderIds).toContain(order.id);
    expect(Date.parse(plan.runs[0]!.departureAt)).toBeLessThan(Date.parse("2030-01-01T12:45:00Z"));
  });

  it.each(["reparto", "dettaglio"])("assegna solo a pronto da %s e conserva la scelta del gestore", async source => {
    const f = await setup();
    const first = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const second = await f.delivery.inviteRider(root, "store-a", otherCustomer.email, otherCustomer.name);
    const configure = source === "reparto" ? f.configure : f.saveSettings;
    await configure({ riders: { expected: [], value: [first, second].map(({ id }) => ({ riderId: id, vehicle: "bike" as const })) } });
    const order = await f.accept(cart({ mode: "delivery", address }));
    const preview = (await f.board()).runs.find(run => run.orderIds.includes(order.id));
    expect(preview).toBeDefined();
    const row = await f.row(order.id);
    if (source === "reparto") await f.update(order.id, command(row, fryer.id, "start"));
    else await f.service.action(operator, order.id, { action: "prepare" });
    expect((await f.delivery.dispatchOptions(operator, order.id)).assignment).toBeNull();
    if (source === "reparto") await f.update(order.id, command(row, fryer.id, "ready"));
    else await f.service.action(operator, order.id, { action: "ready" });
    expect(await f.delivery.dispatchOptions(operator, order.id)).toMatchObject({
      status: "ready", assignment: { riderId: preview?.riderId }
    });
    const replacement = preview?.riderId === first.id ? second : first;
    await f.delivery.assign(operator, order.id, replacement.id);
    expect((await f.board()).runs.find(run => run.orderIds.includes(order.id))?.riderId).toBe(replacement.id);
    expect(await f.delivery.deliveries(replacement.id === first.id ? rider : otherCustomer))
      .toMatchObject([{ orderId: order.id, status: "ready" }]);
  });

  it("rivaluta una pronta ai confini del turno senza interventi dal pannello", async () => {
    const f = await setup();
    const member = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const order = await f.accept(cart({ mode: "delivery", address: { ...address, latitude: 45.005 } }));
    const { settings } = await f.readSettings();
    const day = { ...emptyPlanningDay(), shifts: [{ riderId: member.id, from: 790, until: 900 }] };
    await f.configure({
      riders: { expected: [], value: [{ riderId: member.id, vehicle: "bike" }] },
      planning: { expected: settings.planning!, value: { ...defaultDeliveryPlanning(), enabled: true, age: 40 } },
      week: { expected: settings.week!, value: Array.from({ length: 7 }, () => day) }
    });
    const row = await f.row(order.id);
    await f.update(order.id, command(row, fryer.id, "start"));
    await f.update(order.id, command(row, fryer.id, "ready"));
    expect((await f.delivery.dispatchOptions(operator, order.id)).assignment).toBeNull();
    expect(await f.service.reconcileJob(order.id)).toEqual({ status: "wait", nextAttemptAt: "2030-01-01T12:10:00.000Z" });
    f.advance(minutes(10));
    await f.service.reconcileJob(order.id);
    expect((await f.delivery.dispatchOptions(operator, order.id)).assignment?.riderId).toBe(member.id);
    f.advance(minutes(110));
    await f.service.reconcileJob(order.id);
    expect((await f.delivery.dispatchOptions(operator, order.id)).assignment).toBeNull();
  });

  it("assegna la consegna che diventa pronta togliendo la sola riga in attesa", async () => {
    const f = await setup();
    const member = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    await f.configure({ riders: { expected: [], value: [{ riderId: member.id, vehicle: "bike" }] } });
    const order = await f.accept(cart({ mode: "delivery", address, lines: [line("a"), line("b")] }));
    for (const action of ["start", "ready"] as const) await f.update(order.id, command(await f.row(order.id), fryer.id, action));
    const current = (await f.row(order.id)).order;
    const draft = { surface: "board" as const, cart: cart({ mode: "delivery", address, lines: [line("a")] }),
      edit: { orderId: order.id, expectedRevision: current.revision } };
    const quote = await f.service.operatorQuote(operator, draft);
    const input = { ...draft, channel:"online" as const, confirmWork:true, fingerprint:quote.fingerprint, idempotencyKey:randomUUID() };
    expect((await f.service.operatorOrder(operator, input)).status).toBe("ready");
    await f.service.operatorOrder(operator, input);
    expect((await f.service.operationalBoard!.load(rider, "store-a")).orderIds).toEqual([order.id]);
  });

  it("protegge il carico, riassegna per indisponibilità e bilancia dopo il rientro", async () => {
    const f = await setup();
    const first = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const second = await f.delivery.inviteRider(root, "store-a", otherCustomer.email, otherCustomer.name);
    const members = [first, second].sort((a,b) => a.id.localeCompare(b.id));
    await f.saveSettings({ riders: { expected: [], value: members.map(({ id }) => ({ riderId: id, vehicle: "bike" as const })) } });
    const board = f.service.operationalBoard!;
    const owner = members[0].id === first.id ? rider : otherCustomer;
    const alternate = owner === rider ? otherCustomer : rider;
    async function ready() {
      const order = await f.accept(cart({ mode: "delivery", address }));
      await f.service.action(operator, order.id, { action: "prepare" });
      await f.service.action(operator, order.id, { action: "ready" });
      return order.id;
    }
    const a = await ready();
    const original = await board.load(owner, "store-a");
    expect(original.orderIds).toEqual([a]);
    const change = { riderId: original.riderId, expectedVersion: null, change: "unavailable", expectedTrip: null };
    await expect(board.availability(alternate, "store-a", change)).rejects.toMatchObject({ code: "forbidden" });
    await board.availability(owner, "store-a", change);
    await expect(board.startLoad(owner, "store-a", { requestId: randomUUID(), expectedVersion: original.version,
      orderIds: [a] })).rejects.toMatchObject({ code: "revision_conflict" });
    const absent = await board.load(owner, "store-a");
    expect(absent.orderIds).toEqual([]);
    await board.availability(operator, "store-a", { ...change, change: "available", expectedVersion: absent.availabilityVersion });
    expect((await board.load(alternate, "store-a")).orderIds).toEqual([a]);
    const revision = (await f.canonical(a)).revision;
    await f.delivery.assign(operator, a, original.riderId, revision);
    await expect(f.delivery.assign(operator, a, members[1].id, revision)).rejects.toMatchObject({ code: "revision_conflict" });
    const load = await board.load(owner, "store-a");
    await board.startLoad(owner, "store-a", { requestId: randomUUID(), expectedVersion: load.version, orderIds: [a] });
    await f.delivery.complete(owner, a);
    const trip = await board.load(owner, "store-a");
    await board.availability(owner, "store-a", { ...change, change: "return", expectedVersion: trip.availabilityVersion,
      expectedTrip: trip.returningFrom });
    const b = await ready();
    expect((await board.load(alternate, "store-a")).orderIds).toEqual([b]);
    await f.delivery.setRiderActive(operator, "store-a", members[1].id, false);
    expect((await board.load(owner, "store-a")).orderIds).toEqual([b]);
  });

  it("carico parziale, assegnazione in attesa, rientro esplicito e risposta persa", async () => {
    const f = await setup();
    const member = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    await f.saveSettings({ riders: { expected: [], value: [{ riderId: member.id, vehicle: "bike" }] } });
    async function ready() {
      const order = await f.accept(cart({ mode: "delivery", address }));
      await f.service.action(operator, order.id, { action: "prepare" });
      await f.service.action(operator, order.id, { action: "ready" });
      return order.id;
    }
    const a = await ready();
    const b = await ready();
    const url = "/v1/pilot/rider/stores/store-a";
    const load = async () => (await f.request("GET", url + "/load", undefined, rider)).json<import("@pizzaos/domain").RiderLoad>();
    const initial = await load();
    expect(initial.orderIds.sort()).toEqual([a,b].sort());
    const body = { orderIds: [a], requestId: randomUUID(), expectedVersion: initial.version };
    const depart = () => f.request("POST", url + "/depart", body, rider);
    expect((await f.request("POST", url + "/depart", body, operator)).statusCode).toBe(403);
    expect((await depart()).statusCode).toBe(204);
    expect((await depart()).statusCode).toBe(204);
    expect(await f.canonical(a)).toMatchObject({ status: "out_for_delivery" });
    expect(await f.delivery.dispatchOptions(operator, b)).toMatchObject({ status: "ready", assignment: null });
    const trip = await load();
    const confirm = () => f.request("POST", url + "/availability", { riderId: member.id, change: "return",
      expectedTrip: trip.returningFrom, expectedVersion: trip.availabilityVersion }, operator);
    expect((await confirm()).statusCode).toBe(409);
    await f.delivery.complete(rider, a);
    expect((await load()).orderIds).toEqual([]);
    expect((await confirm()).statusCode).toBe(204);
    expect((await load()).orderIds).toEqual([b]);
    expect((await confirm()).statusCode).toBe(409);
    expect((await f.delivery.riders(operator, "store-a"))[0].dailyDeliveries).toEqual({ date: "2030-01-01", count: 1 });
  });

  it("conferma la partenza di un giro pronto solo sul piano corrente e recupera la stessa richiesta", async () => {
    const f = await setup();
    const assigned = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const initial = await f.readSettings();
    await f.configure({ riders: { expected: initial.settings.riders, value: [{ riderId: assigned.id, vehicle: "bike" }] } });
    const order = await f.accept(cart({ mode: "delivery", address }));
    const before = await f.board();
    const row = findOrder(before, order.id);
    await f.update(order.id, command(row, fryer.id, "start"));
    await f.update(order.id, command(row, fryer.id, "ready"));

    const plan = await f.board();
    const run = plan.runs.find(candidate => candidate.orderIds.includes(order.id));
    if (!run) throw new Error("Giro della consegna assente");
    const riderUrl = "/v1/pilot/rider/stores/store-a";
    const load = (await f.request("GET", riderUrl + "/load", undefined, rider)).json<{ version: string }>();
    const departure = { orderIds: run.orderIds, expectedVersion: load.version, requestId: randomUUID() };
    const stale = await f.request("POST", riderUrl + "/depart", { ...departure, expectedVersion: before.version }, rider);
    expect(stale.statusCode, stale.body).toBe(409);
    expect((await f.canonical(order.id)).status).toBe("ready");
    const confirmed = await f.request("POST", riderUrl + "/depart", departure, rider);
    expect(confirmed.statusCode, confirmed.body).toBeGreaterThanOrEqual(200);
    expect(confirmed.statusCode, confirmed.body).toBeLessThan(300);
    const departed = await f.canonical(order.id);
    expect(departed.status).toBe("out_for_delivery");
    const replay = await f.request("POST", riderUrl + "/depart", departure, rider);
    expect(replay.statusCode, replay.body).toBe(confirmed.statusCode);
    expect(await f.canonical(order.id)).toMatchObject({ status: "out_for_delivery", revision: departed.revision });
  });

  it("una riprogrammazione confermata sposta la capienza senza cambiare il preventivo", async () => {
    const original = { id: "originale", startsAt: "2030-01-01T12:30:00.000Z", capacity: 1 };
    const next = { id: "nuova", startsAt: "2030-01-01T13:30:00.000Z", capacity: 1 };
    const f = await setup([original, next]);
    await f.configure();
    const order = await f.accept(cart({ slotId: original.id }));
    const url = `${baseUrl}/orders/${order.id}/reschedule`;
    const reschedule = { slotId: next.id, expectedRevision: order.revision, requestId: randomUUID() };
    const stale = await f.request("POST", url, { ...reschedule, expectedRevision: order.revision - 1 });
    expect(stale.statusCode, stale.body).toBe(409);
    expect((await f.row(order.id)).targetAt).toBe(original.startsAt);

    const confirmed = await f.request("POST", url, reschedule);
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    const changed = confirmed.json<IndividualOrder>();
    expect(changed.fulfillmentWindow).toMatchObject({ slotId: next.id, slotStartsAt: next.startsAt });
    expect(changed.quote).toEqual(order.quote);
    expect((await f.row(order.id)).targetAt).toBe(next.startsAt);
    const replay = await f.request("POST", url, reschedule);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(await f.canonical(order.id)).toMatchObject({ revision: changed.revision, fulfillmentWindow: changed.fulfillmentWindow });

    await expect(f.service.quote(cart({ slotId: original.id }), customer)).resolves.toMatchObject({ slotId: original.id });
    await expect(f.service.quote(cart({ slotId: next.id }), customer)).rejects.toMatchObject({ code: "slot_unavailable" });
  });

  it("mantiene fermo l'intero giro finché anche l'ultima consegna è pronta", async () => {
    const f = await setup();
    const assigned = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const initial = await f.readSettings();
    await f.configure({ riders: { expected: initial.settings.riders, value: [{ riderId: assigned.id, vehicle: "bike" }] } });
    const first = await f.accept(cart({ mode: "delivery", address }));
    const second = await f.accept(cart({ mode: "delivery", address }));
    const firstWork = await f.row(first.id);
    await f.update(first.id, command(firstWork, fryer.id, "start"));
    await f.update(first.id, command(firstWork, fryer.id, "ready"));

    const plan = await f.board();
    const run = plan.runs.find(candidate => candidate.orderIds.includes(first.id));
    if (!run) throw new Error("Giro della consegna assente");
    expect(run.orderIds).toEqual(expect.arrayContaining([first.id, second.id]));
    const rejected = await f.request("POST", "/v1/pilot/rider/stores/store-a/depart", {
      orderIds: run.orderIds, expectedVersion: (await f.request("GET", "/v1/pilot/rider/stores/store-a/load", undefined, rider)).json<{version:string}>().version,
      requestId: randomUUID() }, rider);
    expect(rejected.statusCode, rejected.body).toBe(409);
    expect((await f.canonical(first.id)).status).toBe("ready");
    expect((await f.canonical(second.id)).status).toBe("accepted");
  });

  it("preferisce i tempi stradali alla stima di distanza e velocità", async () => {
    const fallback = await setup();
    const routed = await setup(undefined, async () => () => 3);
    const plans = await Promise.all([fallback, routed].map(async f => {
      const assigned = await f.delivery.inviteRider(root, "store-a", rider.email, rider.name);
      const initial = await f.readSettings();
      await f.configure({ riders: { expected: initial.settings.riders, value: [{ riderId: assigned.id, vehicle: "bike" }] } });
      const order = await f.accept(cart({ mode: "delivery", address }));
      const run = (await f.board()).runs.find(candidate => candidate.orderIds.includes(order.id));
      if (!run) throw new Error("Giro della consegna assente");
      return run;
    }));
    expect(plans[0].estimated).toBe(true);
    expect(plans[1].estimated).toBe(false);
    expect(Date.parse(plans[1].departureAt)).toBeGreaterThan(Date.parse(plans[0].departureAt));
  });
});

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database) {
  const target = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test richiede il database locale pizzaos_individual_test.");
  }
}

describe.skipIf(!database)("contratto HTTP operativo con persistenza per entità su PostgreSQL", { timeout: 30_000 }, () => {
  const schema = `operational_board_contract_${randomUUID().replaceAll("-", "")}`;
  const original = { id: "originale", startsAt: "2030-01-01T13:30:00.000Z", capacity: 1 };
  const next = { id: "nuova", startsAt: "2030-01-01T14:30:00.000Z", capacity: 1 };
  const slot = { id: "slot", startsAt: "2030-01-01T12:30:00.000Z", endsAt: "2030-01-01T12:40:00.000Z", capacity: 20 };
  let admin: Pool;
  let pools: [Pool, Pool];
  let writer: Awaited<ReturnType<typeof setup>>;
  let reader: ReturnType<typeof client>;

  beforeAll(async () => {
    admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2_000 });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = () => new Pool({ connectionString: database, options: `-c search_path=${schema},public`, connectionTimeoutMillis: 2_000 });
    pools = [pool(), pool()];
    await pools[0].query(await databaseSchemaSql());
    await pools[0].query(phoneVerificationSchemaSql);
    await pools[0].query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES ($1,$2,'legacy')", [customer.id, "+393331234567"]);
    const converted = await convertOrderingStorage(pools[0], { environment: "test", apply: false });
    await convertOrderingStorage(pools[0], { environment: "test", apply: true, expectedSourceHash: converted.sourceHash });
    await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: converted.sourceHash, writersStopped: true });
    const repository = (scoped: Pool) => createOrderingRuntimeRepository(scoped, { async admit(attemptId) { return { runId: attemptId }; } });
    writer = await setup([slot, original, next], undefined, repository(pools[0]));
    reader = client(createOrderingService({ ...writer.options, repository: repository(pools[1]) }));
    await writer.configure();
  });

  afterAll(async () => {
    await Promise.all([writer?.app.close(), reader?.app.close()]);
    await Promise.all(pools?.map(pool => pool.end()) ?? []);
    if (!admin) return;
    try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
    finally { await admin.end(); }
  });

  it("serializza finestre diverse sullo stesso forno e protegge le prenotazioni dopo la disattivazione", async()=>{
    const api=writer.service;
    const storeId="store-b";
    const current=await api.catalog(storeId,root);
    await api.saveStore(root,{...store(storeId),configurationRevision:current.configurationRevision,slots:[{...slot,capacity:1}]});
    const board=api.operationalBoard!;
    const settings=(await board.setup(root,storeId)).settings;
    const planning={...defaultDeliveryPlanning(),enabled:true,normal:5,flexible:10,step:5,margin:0,age:4};
    await board.saveSettings(root,storeId,{
      departments:{expected:[],value:[{...fryer,minutes:5,batchSize:1}]},
      defaultDepartmentId:{expected:null,value:fryer.id},planning:{expected:settings.planning!,value:planning}
    });
    const catalog=await api.catalog(storeId);
    const id=catalog.plannedWindows!.flexible[0]!.id;
    await pools[1].query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES ($1,$2,'legacy')",[otherCustomer.id,"+393331234567"]);
    const second=createOrderingService({...writer.options,repository:createOrderingRuntimeRepository(pools[1],{async admit(attemptId){return {runId:attemptId};}})});
    const requests=await Promise.all([
      writer.checkoutInput(cart({storeId,slotId:id,flexibleSlotId:id,lines:[line("cent")]})),
      writer.checkoutInput(cart({storeId,slotId:catalog.slots[0]!.id,lines:[line("a")]}),"cash",otherCustomer)
    ]);
    const results=await Promise.allSettled([api.checkout(customer,requests[0]),second.checkout(otherCustomer,requests[1])]);
    expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);
    expect(results.find(result=>result.status==="rejected")).toMatchObject({reason:{code:"slot_unavailable"}});
    await board.saveSettings(root,storeId,{planning:{expected:planning,value:{...planning,enabled:false}}});
    expect((await api.catalog(storeId)).slots[0]!.capacity).toBe(0);
  });

  it("conserva i campi indipendenti e impedisce due avvii sul gruppo condiviso anche da processi diversi", async () => {
    const oven: OperationalDepartment = { id: "forno", name: "Forno", capacityGroup: "forno", minutes: 5, batchSize: null };
    const { settings } = await writer.readSettings();
    const [departments, speed] = await Promise.all([
      writer.saveSettings({ departments: { expected: settings.departments, value: [...settings.departments, oven] } }),
      reader.saveSettings({ fallbackSpeedKmH: { expected: settings.fallbackSpeedKmH, value: 20 } }),
    ]);
    const configured = await writer.saveSettings({ products: { expected: settings.products, value: { ...settings.products, cent: oven.id } } });
    expect((await reader.readSettings()).settings).toEqual({ ...configured.settings, departments: departments.settings.departments, fallbackSpeedKmH: speed.settings.fallbackSpeedKmH });
    const rejected = await reader.request("PATCH", settingsUrl, { fallbackSpeedKmH: { expected: settings.fallbackSpeedKmH, value: 24 } });
    expect(rejected.statusCode, rejected.body).toBe(409);

    const orders = [
      { order: await writer.accept(cart({ lines: [line("a")] })), department: fryer.id, api: writer },
      { order: await writer.accept(cart({ lines: [line("b")] })), department: drinks.id, api: reader },
      { order: await writer.accept(cart({ lines: [line("cent")] })), department: oven.id, api: reader },
    ];
    const inputs = await Promise.all(orders.map(async ({ order, department, api }) => command(await api.row(order.id), department, "start")));
    const responses = await Promise.all(orders.map(({ order, api }, index) => api.request("POST", workUrl(order.id), inputs[index])));
    expect(responses.slice(0, 2).map(response => response.statusCode).sort()).toEqual([200, 409]);
    expect(responses[2].statusCode, responses[2].body).toBe(200);
    for (const [index, { order, department }] of orders.entries()) {
      const expected = responses[index].statusCode === 200 ? "preparing" : "accepted";
      expect((await reader.canonical(order.id)).status).toBe(expected);
      if (expected === "preparing") await reader.update(order.id, command(await reader.row(order.id), department, "ready"));
    }
  });

  it("rende disponibile la fascia precedente e nega un nuovo checkout su quella occupata", async () => {
    const order = await writer.accept(cart({ slotId: original.id }));
    const destination = cart({ slotId: next.id });
    const before = await writer.checkoutInput(destination);
    const command = { slotId: next.id, expectedRevision: order.revision, requestId: randomUUID() };
    const response = await reader.request("POST", `${baseUrl}/orders/${order.id}/reschedule`, command);
    expect(response.statusCode, response.body).toBe(200);
    expect(await writer.canonical(order.id)).toMatchObject({
      fulfillmentWindow: { slotId: next.id, slotStartsAt: next.startsAt },
      quote: order.quote,
    });
    await expect(writer.service.checkout(customer, before)).rejects.toMatchObject({ code: "slot_unavailable" });
    expect((await writer.submit(cart({ slotId: original.id }))).order.quote.slotId).toBe(original.id);
  });

  it("isola i push dopo una risposta tardiva del provider sulla vecchia sessione", async () => {
    const member = await writer.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const { settings } = await reader.readSettings();
    await writer.saveSettings({ riders: { expected: settings.riders, value: [{ riderId: member.id, vehicle: "bike" }] } });
    const ctx = { rider: true, actor: rider, sessionId: "session-a", origin: "https://rider.example.test" };
    const target = { endpoint: "https://fcm.googleapis.com/fcm/send/assignment", keys: {
      p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") } };
    let calls = 0;
    const next = { ...ctx, sessionId: "session-b" };
    const push = createOrderPushService({ repository: writer.options.repository, now: writer.options.now,
      configuration: { publicKey: "test", privateKey: "test", subject: "mailto:test@example.test" },
      isSessionActive: async () => true,
      sender: { async send() {
        calls++;
        if (calls === 1) {
          await push.subscribe(next, "store-a", target);
          throw Object.assign(new Error("expired"), { statusCode: 410 });
        }
      } }
    });
    const { id } = await push.subscribe(ctx, "store-a", target);
    for (const expected of [1, 2]) {
      const order = await writer.accept(cart({ mode: "delivery", address }));
      const row = await writer.row(order.id);
      await writer.update(order.id, command(row, fryer.id, "start"));
      await writer.update(order.id, command(row, fryer.id, "ready"));
      await push.dispatchFor(id);
      expect(calls).toBe(expected);
      expect((await push.configuration(next, "store-a", target.endpoint)).subscribed).toBe(true);
      await writer.service.action(operator, order.id, { action: "cancel" });
    }
    await push.unsubscribe(next, "store-a", target.endpoint);
  });

  it("rilegge dopo la disattivazione su un altro processo senza perdere una pronta", async () => {
    const first = await writer.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const second = await writer.delivery.inviteRider(root, "store-a", otherCustomer.email, otherCustomer.name);
    const { settings } = await reader.readSettings();
    await writer.saveSettings({ riders: { expected: settings.riders, value: [first, second].map(({ id }) =>
      ({ riderId: id, vehicle: "bike" as const })) } });
    const order = await writer.accept(cart({ mode: "delivery", address }));
    const row = await writer.row(order.id);
    await writer.update(order.id, command(row, fryer.id, "start"));
    await writer.update(order.id, command(row, fryer.id, "ready"));
    const before = (await writer.delivery.dispatchOptions(operator, order.id)).assignment;
    expect(before).not.toBeNull();
    const previous = before?.riderId === first.id ? first : second;
    const next = previous.id === first.id ? second : first;
    await writer.delivery.setRiderActive(operator, "store-a", previous.id, false);
    expect((await reader.board()).runs.find(run => run.orderIds.includes(order.id))?.riderId).toBe(next.id);
    expect((await writer.delivery.dispatchOptions(operator, order.id)).assignment?.riderId).toBe(next.id);
    await writer.delivery.setRiderActive(operator, "store-a", previous.id, true);
    await writer.service.action(operator, order.id, { action: "cancel" });
  });

  it("conferma tutte le consegne del giro in un commit osservabile da un altro processo", async () => {
    const active = await writer.delivery.inviteRider(root, "store-a", rider.email, rider.name);
    const { settings } = await reader.readSettings();
    await reader.saveSettings({ riders: { expected: settings.riders, value: [{ riderId: active.id, vehicle: "bike" }] } });
    const deliveries = [await writer.accept(cart({ mode: "delivery", address })), await writer.accept(cart({ mode: "delivery", address }))];
    for (const order of deliveries) {
      const row = await writer.row(order.id);
      await writer.update(order.id, command(row, fryer.id, "start"));
      await writer.update(order.id, command(row, fryer.id, "ready"));
    }
    const plan = await reader.board();
    const run = plan.runs.find(candidate => candidate.orderIds.includes(deliveries[0].id));
    if (!run) throw new Error("Giro della consegna assente");
    expect(run.orderIds).toEqual(expect.arrayContaining(deliveries.map(order => order.id)));
    const riderUrl = "/v1/pilot/rider/stores/store-a";
    const load = (await reader.request("GET", riderUrl + "/load", undefined, rider)).json<{ version: string }>();
    const input = { orderIds: run.orderIds, expectedVersion: load.version, requestId: randomUUID() };
    const confirmed = await reader.request("POST", riderUrl + "/depart", input, rider);
    expect(confirmed.statusCode, confirmed.body).toBeGreaterThanOrEqual(200);
    expect(confirmed.statusCode, confirmed.body).toBeLessThan(300);
    expect(await Promise.all(deliveries.map(async order => (await writer.canonical(order.id)).status))).toEqual(["out_for_delivery", "out_for_delivery"]);
    const replay = await writer.request("POST", riderUrl + "/depart", input, rider);
    expect(replay.statusCode, replay.body).toBe(confirmed.statusCode);
  });

  it("recupera da un altro processo la comanda anonima accettata una sola volta", async () => {
    const draft = { cart: cart(), surface: "board" };
    const { fingerprint } = await writer.result<{ fingerprint: string }>("POST", "/v1/pilot/operator/quote", draft);
    const input = { ...draft, channel: "phone", fingerprint, idempotencyKey: randomUUID() };
    const path = "/v1/pilot/operator/orders";
    const [a, b] = await Promise.all([writer, reader].map(api => api.result<IndividualOrder>("POST", path, input)));
    expect(a.id).toBe(b.id);
    expect(await reader.result<IndividualOrder>("GET", path + "/" + input.idempotencyKey + "?storeId=store-a"))
      .toMatchObject({ id: a.id, status: "accepted", payment: "cash_due" });
    const change = { ...draft, cart: cart({ lines: [{ ...line("a"), quantity: 2 }] }),
      edit: { orderId: a.id, expectedRevision: a.revision } };
    const estimate = await reader.result<IndividualOrder["quote"]>("POST", "/v1/pilot/operator/quote", change);
    const update = { ...change, channel: "phone", fingerprint: estimate.fingerprint, idempotencyKey: randomUUID() };
    const modified = await writer.result<IndividualOrder>("POST", path, update);
    expect(modified.quote.lines[0].quantity).toBe(2);
    expect((await reader.result<IndividualOrder>("POST", path, update)).revision).toBe(modified.revision);
    expect((await reader.request("POST", path, { ...update, idempotencyKey: randomUUID() })).statusCode).toBe(409);
  });

  it("applica solo la conferma del titolare e rifiuta una proposta superata", async () => {
    const storeId = "store-a";
    const current = await writer.service.catalog(storeId, root);
    await writer.service.saveStore(root, { ...store(), configurationRevision: current.configurationRevision,
      orderSchedule: createDefaultWeeklyOrderSchedule() });
    await pools[0].query(`INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,provisioned)
      VALUES ('staffing',$1,$2,'{}',$3,true)`, [operator.id, operator.email, storeId]);
    const setup = await writer.readSettings();
    expect(setup.canConfirmStaffing).toBe(true);
    await writer.saveSettings({planning: {expected: setup.settings.planning!, value: {
      ...defaultDeliveryPlanning(), enabled:true, staffing: {
        lunch:{cooks:1,riders:1}, dinner:{cooks:2,riders:1}, split:960, vehicle:"car"
      }
    }}});
    const { settings, orderSchedule } = await writer.readSettings();
    const proposal = {expected: { settings, orderSchedule }, changes:[{date:"2030-01-02",meal:"dinner",riders:2}], confirmed:true};
    const path = baseUrl + "/staffing";
    expect((await writer.request("POST", path, proposal, root)).statusCode).toBe(403);
    expect((await writer.request("POST", path, {...proposal, confirmed:false})).statusCode).toBe(400);
    const applied = await writer.result<OperationalSetup>("POST", path, proposal);
    expect(applied.settings.exceptions?.["2030-01-02"].meals?.dinner?.riders).toBe(2);
    expect((await reader.request("POST", path, proposal)).statusCode).toBe(409);
  });
});
