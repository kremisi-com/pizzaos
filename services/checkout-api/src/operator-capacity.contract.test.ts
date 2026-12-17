// @vitest-environment node
import { createDefaultWeeklyOrderSchedule, defaultDeliveryPlanning, emptyPlanningDay } from "@pizzaos/domain";
import { expect, it } from "vitest";
import { buyer, cart, fixture, root, store } from "./operational-emails/emails.test-fixture";

const request = { cart: cart(), surface: "board" as const };
async function full() {
  const f = await fixture();
  await f.service.saveStore(root, { ...await f.service.catalog(store.id, root), slots: [
    { ...store.slots[0], capacity: 1 },
    { id: "later", startsAt: "2026-11-05T19:15:00.000Z", capacity: 1 }
  ] });
  await f.checkout();
  return f;
}

it("richiede una conferma legata al carico corrente, senza consumare capacità in anteprima", async () => {
  const f = await full();
  await expect(f.service.quote(request.cart, buyer)).rejects.toMatchObject({ code: "slot_unavailable" });
  const quote = await f.service.operatorQuote(root, request);
  expect(quote.operatorWarning).toMatchObject({
    kitchen: true, riders: false, alternativeAt: "2026-11-05T19:15:00.000Z", delayMinutes: 15
  });
  const input = { ...request, channel: "phone" as const, fingerprint: quote.fingerprint, idempotencyKey: "capacity" };
  await expect(f.service.operatorOrder(root, input)).rejects.toMatchObject({ code: "slot_unavailable" });
  expect(await f.service.orders(root, store.id)).toHaveLength(1);
  const confirmed = { ...input, confirmOverride: true };
  const accepted = await f.service.operatorOrder(root, confirmed);
  expect(accepted).toMatchObject({ status: "accepted", operator: { confirmOverride: true }, quote: { operatorWarning: quote.operatorWarning } });
  expect((await f.service.operatorOrder(root, confirmed)).id).toBe(accepted.id);
  await expect(f.service.operatorOrder(root, input)).rejects.toMatchObject({ code: "idempotency_conflict" });
  await expect(f.service.operatorOrder(root, { ...confirmed, idempotencyKey: "stale" })).rejects.toMatchObject({ code: "price_changed" });
  expect(await f.service.orders(root, store.id)).toHaveLength(2);
});

it("due conferme sullo stesso carico autorizzano un solo superamento", async () => {
  const f = await full();
  const { fingerprint } = await f.service.operatorQuote(root, request);
  const results = await Promise.allSettled(["first", "second"].map(idempotencyKey =>
    f.service.operatorOrder(root, { ...request, channel: "phone", fingerprint, confirmOverride: true, idempotencyKey })));
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find(result => result.status === "rejected")).toMatchObject({ reason: { code: "price_changed" } });
  expect(await f.service.orders(root, store.id)).toHaveLength(2);
});

it("la deroga non supera chiusura, esaurimento, permessi o area geografica", async () => {
  const f = await full();
  const quote = await f.service.operatorQuote(root, request);
  const input = { ...request, channel: "other" as const, confirmOverride: true, fingerprint: quote.fingerprint, idempotencyKey: "invalid" };
  await expect(f.service.operatorOrder(buyer, input)).rejects.toMatchObject({ code: "forbidden" });
  await expect(f.service.operatorOrder(root, { ...input, cart: { ...cart(), slotId: "closed" } })).rejects.toMatchObject({ code: "slot_unavailable" });
  await f.repository.transact(state => { state.stores[store.id].acceptingOrders = false; });
  await expect(f.service.operatorOrder(root, input)).rejects.toMatchObject({ code: "slot_unavailable" });
  await f.repository.transact(state => { state.stores[store.id].acceptingOrders = true; });
  const delivery = cart("delivery");
  await expect(f.service.operatorOrder(root, { ...input, cart: { ...delivery,
    address: { text: "Fuori zona", latitude: 42, longitude: 10 }
  } })).rejects.toMatchObject({ code: "outside_delivery_area" });
  await f.repository.transact(state => { state.stores[store.id].ingredients[0].stock = 1; });
  await expect(f.service.operatorOrder(root, input)).rejects.toMatchObject({ code: "inventory_changed" });
  expect(await f.service.orders(root, store.id)).toHaveLength(1);
});

it("separa la mancanza di rider dalla disponibilità della cucina", async () => {
  const f = await fixture();
  await f.repository.transact(state => {
    const saved = state.stores[store.id];
    saved.slots[0].endsAt = "2026-11-05T20:00:00.000Z";
    saved.operationalSettings = {
      planning: { ...defaultDeliveryPlanning(), enabled: true }, week: Array.from({ length: 7 }, emptyPlanningDay),
      departments: [{ id: "oven", name: "Forno", minutes: 5, batchSize: 1, capacityGroup: "oven" }],
      defaultDepartmentId: "oven", categories: {}, products: {}, precedence: ["pickup", "delivery"], riders: [], fallbackSpeedKmH: 25
    };
  });
  const slotId = (await f.service.catalog(store.id)).slots[0].id;
  const pickup = await f.service.operatorQuote(root, { ...request, cart: { ...cart(), slotId } });
  expect(pickup.operatorWarning).toBeUndefined();
  const delivery = await f.service.operatorQuote(root, { ...request, cart: { ...cart("delivery"), slotId } });
  expect(delivery.operatorWarning).toEqual({ kitchen: false, riders: true, ovenUnits: 0 });
});

it("calcola la prima fascia libera dopo la saturazione dei cicli reali del forno", async () => {
  const f = await fixture();
  await f.repository.transact(state => {
    const saved = state.stores[store.id];
    saved.products[0].productType = "pizza";
    saved.orderSchedule = { ...createDefaultWeeklyOrderSchedule(), services: {
      week: Array.from({ length: 7 }, () => ({
        kitchen: [{ from: 1185, until: 1260 }], pickup: [{ from: 1200, until: 1260 }], delivery: []
      })), exceptions: {}, ovens: [{ id: "oven", size: 1, cycle: 15 }], interval: 15, age: 30, reserve: 0, deliveryLead: 15
    } };
  });
  const slotId = (await f.service.catalog(store.id)).slots[0].id;
  const preview = { ...request, cart: { ...cart(), slotId } };
  const first = await f.service.operatorQuote(root, preview);
  await f.service.operatorOrder(root, { ...preview, channel: "counter", fingerprint: first.fingerprint, idempotencyKey: "one" });
  const next = await f.service.operatorQuote(root, preview);
  expect(next.operatorWarning).toMatchObject({ kitchen: true, riders: false, ovenUnits: 1, delayMinutes: 15 });
});

it("mantiene la promessa già trascorsa ma richiede conferma per ulteriore carico", async () => {
  const f = await fixture();
  const original = await f.service.operatorQuote(root, request);
  const created = await f.service.operatorOrder(root, { ...request, fingerprint: original.fingerprint,
    idempotencyKey: "create", channel: "phone" });
  const started = await f.service.action(root, created.id, {action: "prepare"});
  f.advance(90 * 60 * 1000);
  const edit = {orderId: created.id, expectedRevision: started.revision};
  const notesOnly = { ...request, edit, cart: {...cart(), notes: "Nota aggiornata"} };
  const notes = await f.service.operatorQuote(root, notesOnly);
  expect(notes.slotStartsAt).toBe(original.slotStartsAt);
  expect(notes.operatorWarning).toBeUndefined();
  const more = { ...notesOnly, cart: { ...cart(), lines: cart().lines.map(line => ({...line, quantity: 2})) } };
  const quote = await f.service.operatorQuote(root, more);
  expect(quote.operatorWarning?.kitchen).toBe(true);
  await expect(f.service.operatorOrder(root, {...more, channel:"phone", fingerprint:quote.fingerprint,
    confirmWork:true, idempotencyKey:"edit"})).rejects.toMatchObject({code:"slot_unavailable"});
});

it("non permette di aggiungere carico alla promessa del giorno precedente", async () => {
  const f = await fixture();
  const original = await f.service.operatorQuote(root, request);
  const created = await f.service.operatorOrder(root, { ...request, fingerprint: original.fingerprint,
    idempotencyKey: "create", channel: "phone" });
  f.advance(24 * 60 * 60 * 1000);
  const edit = {orderId: created.id, expectedRevision: created.revision};
  const more = { surface: "orders" as const, edit, cart: { ...cart(), lines: cart().lines.map(line => ({...line, quantity: 2})) } };
  await expect(f.service.operatorQuote(root, more)).rejects.toMatchObject({code:"slot_unavailable"});
});
