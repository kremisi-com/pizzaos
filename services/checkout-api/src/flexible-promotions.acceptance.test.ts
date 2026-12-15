// @vitest-environment node
// Independent behavior from checkout-timing REQUIREMENTS.md and CONTRACT_DESIGN.md.
import { defaultDeliveryPlanning } from "@pizzaos/domain";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { GroupFulfillment, IndividualCart } from "@pizzaos/domain";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import { cart, coupon, customer, fixture, operator, otherCustomer } from "./promotions/promotions.test-fixture";

const line = { productId: "b", quantity: 1, optionIds: [], notes: "" };
const fulfillment: GroupFulfillment = { mode: "pickup", slotId: "slot", flexibleSlotId: "second", notes: "" };
const own = { actor: customer, capability: "host-browser" };
const invitee = { actor: otherCustomer, capability: "guest-browser" };
const applications: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(applications.splice(0).map(app => app.close())); });

async function flexibleFixture() {
  const f = await fixture();
  const current = await f.service.catalog("store-a", operator);
  await f.service.saveStore(operator, {
    ...current,
    deliveryBands: [{ upToKm: 20, minimumCents: 0, feeCents: 300 }],
    slots: [
      { id: "slot", startsAt: "2030-01-01T12:30:00Z", endsAt: "2030-01-01T13:00:00Z", capacity: 100 },
      { id: "second", startsAt: "2030-01-01T13:00:00Z", endsAt: "2030-01-01T13:30:00Z", capacity: 100 },
    ],
  });
  const selected = (overrides: Partial<IndividualCart> = {}) => cart({
    ...fulfillment, mode: "delivery", address: { text: "Sede", latitude: 45, longitude: 9 },
    lines: [{ ...line, quantity: 2 }], ...overrides,
  });
  const groups = createGroupOrderingService({ ...f.options, ordering: f.service });
  async function prepaidGroup() {
    f.payments.createStatus = "paid";
    const created = await groups.create(own, { storeId: "store-a", lines: [line], idempotencyKey: "create" });
    const joined = await groups.join(invitee, created.id, { inviteToken: created.inviteToken!, lines: [line], idempotencyKey: "join" });
    const paid = await groups.payShare(invitee, created.id, { revision: joined.revision, idempotencyKey: "guest-paid" });
    expect(paid.payment).toMatchObject({ amountCents: 800, status: "paid" });
    return paid.group;
  }
  return { ...f, selected, groups, prepaidGroup };
}

describe("sconto flessibile dopo coupon e premi", () => {
  it("1600 prodotti meno 10% meno 3% del residuo produce 1397 più 300 consegna", async () => {
    const f = await flexibleFixture();
    await f.promotions.saveCoupon(operator, "store-a", coupon({ code: "DIECI", kind: "percent", value: 1000 }));
    const selected = f.selected({ benefits: { couponCodes: ["DIECI"], redeemReward: false } });
    const quote = await f.service.quote(selected, customer);
    expect(quote).toMatchObject({ subtotalCents: 1397, flexibleDiscountCents: 43, deliveryCents: 300, totalCents: 1697,
      promotions: { originalSubtotalCents: 1600, discountCents: 203, netSubtotalCents: 1397,
        coupons: [{ code: "DIECI", discountCents: 160 }], lines: [{ grossCents: 1600, discountCents: 203, netCents: 1397 }] } });
    const result = await f.submit(selected, "card");
    expect(result.order.quote).toMatchObject({ totalCents: 1697, flexibleDiscountCents: 43 });
    expect(f.payments.creates).toMatchObject([{ totalCents: 1697 }]);
  });

  it("applica il 3% dopo coupon e premio e usa il netto canonico per i punti", async () => {
    const f = await flexibleFixture(); await f.earn();
    await f.promotions.saveCoupon(operator, "store-a", coupon({ code: "DIECI", kind: "percent", value: 1000 }));
    const selected = f.selected({ benefits: { couponCodes: ["DIECI"], redeemReward: true } });
    const quote = await f.service.quote(selected, customer);
    expect(quote).toMatchObject({ subtotalCents: 912, flexibleDiscountCents: 28, totalCents: 1212,
      promotions: { discountCents: 688, netSubtotalCents: 912, rewardDiscountCents: 500, redeemedPoints: 100,
        lines: [{ grossCents: 1600, discountCents: 688, netCents: 912 }] } });
    await f.complete((await f.submit(selected)).order);
    expect(await f.promotions.wallet(customer, "store-a")).toMatchObject({ balancePoints: 9, heldPoints: 0 });
  });

  it("un coupon modificato dopo la verifica richiede conferma prima di addebitare", async () => {
    const f = await flexibleFixture();
    const saved = await f.promotions.saveCoupon(operator, "store-a", coupon({ code: "DIECI", kind: "percent", value: 1000 }));
    const selected = f.selected({ benefits: { couponCodes: ["DIECI"], redeemReward: false } });
    const request = await f.checkoutInput(selected, "card");
    await f.promotions.saveCoupon(operator, "store-a", { ...saved, value: 2000 });
    await expect(f.service.checkout(customer, request)).rejects.toMatchObject({ code: "price_changed" });
    expect(f.payments.creates).toEqual([]);
    expect(await f.service.orders(customer)).toEqual([]);
  });

  it("non riapplica lo sconto flessibile ai prodotti aggiunti dopo il checkout", async () => {
    const f = await flexibleFixture(); const order = (await f.submit(f.selected())).order;
    const quote = await f.service.additionQuote(customer, order.id, [line]);
    expect(quote.deltaCents).toBe(800);
    const changed = await f.service.additions(customer, order.id, { lines: [line], fingerprint: quote.fingerprint, idempotencyKey: "addition" });
    expect(changed.order.quote).toMatchObject({ subtotalCents: 2352, deliveryCents: 300, totalCents: 2652, flexibleDiscountCents: 48 });
  });
});

describe("quote gruppo già pagate e sconto flessibile", () => {
  it("pianifica tutto il gruppo e applica il prezzo della sede solo al residuo",async()=>{
    const f=await flexibleFixture();
    const group=await f.prepaidGroup();
    const api=f.service.operationalBoard!;
    const {settings}=await api.setup(operator,"store-a");
    const dep={id:"oven",name:"Forno",capacityGroup:"oven",minutes:5,batchSize:1};
    await api.saveSettings(operator,"store-a",{
      departments:{expected:[],value:[dep]},defaultDepartmentId:{expected:null,value:"oven"},
      planning:{expected:settings.planning!,value:{...defaultDeliveryPlanning(),enabled:true,discount:10,age:4,margin:0}}
    });
    const id=(await f.service.catalog("store-a")).plannedWindows!.flexible[0]!.id;
    const selection={...fulfillment,slotId:id,flexibleSlotId:id};
    const request={revision:group.revision,fulfillment:selection};
    await expect(f.groups.quote(own,group.id,request)).rejects.toMatchObject({code:"slot_unavailable"});
    await api.saveSettings(operator,"store-a",{departments:{expected:[dep],value:[{...dep,batchSize:2}]}});
    const result=await f.groups.quote(own,group.id,request);
    expect(result).toMatchObject({prepaidCents:800,remainingCents:720,quote:{flexibleDiscountCents:80}});
    const submit={...request,fingerprint:result.quote.fingerprint,phone:"3331234567",method:"cash" as const,idempotencyKey:"planned"};
    const {order}=await f.groups.checkout(own,group.id,submit);
    expect(order.settlement?.remainingCents).toBe(720);
    expect((await f.groups.checkout(own,group.id,submit)).order.id).toBe(order.id);
  });
  it("lascia 800 prepagati e sconta soltanto gli 800 residui di 24 centesimi", async () => {
    const f = await flexibleFixture(); const group = await f.prepaidGroup();
    const quote = await f.groups.quote(own, group.id, { revision: group.revision, fulfillment });
    expect(quote).toMatchObject({ prepaidCents: 800, remainingCents: 776, quote: { subtotalCents: 1576, totalCents: 1576, flexibleDiscountCents: 24 } });
    const request = { revision: quote.revision, fulfillment, fingerprint: quote.quote.fingerprint, phone: "3331234567", method: "cash" as const, idempotencyKey: "final" };
    const result = await f.groups.checkout(own, group.id, request);
    expect(result.order.quote).toMatchObject({ totalCents: 1576, flexibleDiscountCents: 24 });
    expect(result.order.settlement).toMatchObject({ prepaidCents: 800, remainingCents: 776, cashDueCents: 776 });
    expect((await f.groups.checkout(own, group.id, request)).order.id).toBe(result.order.id);
    expect(f.payments.creates).toMatchObject([{ totalCents: 800 }]);
  });

  it("coupon e flessibilità incidono sul solo residuo con breakdown coerente", async () => {
    const f = await flexibleFixture();
    await f.promotions.saveCoupon(operator, "store-a", coupon({ code: "DIECI", kind: "percent", value: 1000 }));
    const group = await f.prepaidGroup();
    const chosen = { ...fulfillment, benefits: { couponCodes: ["DIECI"], redeemReward: false } };
    const quote = await f.groups.quote(own, group.id, { revision: group.revision, fulfillment: chosen });
    expect(quote).toMatchObject({ prepaidCents: 800, remainingCents: 699, quote: { subtotalCents: 1499, totalCents: 1499, flexibleDiscountCents: 21,
      promotions: { netSubtotalCents: 1499, discountCents: 101, coupons: [{ code: "DIECI", discountCents: 80 }] } } });
    expect(quote.quote.promotions?.lines.reduce((sum, item) => sum + item.netCents, 0)).toBe(1499);
    const result = await f.groups.checkout(own, group.id, { revision: quote.revision, fulfillment: chosen, fingerprint: quote.quote.fingerprint, phone: "3331234567", method: "card", idempotencyKey: "final-card" });
    expect(result.order.quote).toMatchObject({ totalCents: 1499, flexibleDiscountCents: 21 });
    expect(f.payments.creates.map(call => call.totalCents)).toEqual([800, 699]);
  });
});

describe("HTTP preventivo e conferma flessibile", () => {
  async function httpFixture() {
    const f = await flexibleFixture();
    const app = buildOrderingApp({ service: f.service, authenticate: async () => customer, authorizeProxy: () => true });
    applications.push(app); await app.ready();
    const headers = { origin: "http://localhost:3601", "x-pizzaos-origin": "http://localhost:3601" };
    return { ...f, app, headers };
  }

  it("trasporta entrambi gli ID da preventivo HTTP a checkout e conserva lo sconto canonico", async () => {
    const f = await httpFixture(); const selected = f.selected();
    const quote = await f.app.inject({ method: "POST", url: "/v1/pilot/quote", headers: f.headers, payload: { cart: selected } });
    expect(quote.statusCode).toBe(200);
    expect(quote.json()).toMatchObject({ subtotalCents: 1552, flexibleDiscountCents: 48, deliveryCents: 300, totalCents: 1852 });
    const result = await f.app.inject({ method: "POST", url: "/v1/pilot/checkouts", headers: { ...f.headers, "idempotency-key": "http-flex" }, payload: { cart: selected, fingerprint: quote.json<{ fingerprint: string }>().fingerprint, method: "cash", phone: "3331234567", idempotencyKey: "http-flex" } });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({ order: { cart: { slotId: "slot", flexibleSlotId: "second" }, quote: { flexibleDiscountCents: 48, totalCents: 1852 } } });
  });

  it.each([5, false, "", null, ["second"]])("rifiuta flexibleSlotId %j senza coercirlo nel preventivo e nel checkout", async flexibleSlotId => {
    const f = await httpFixture();
    const selected = { ...f.selected(), flexibleSlotId };
    for (const url of ["/v1/pilot/quote", "/v1/pilot/checkouts"]) {
      const payload = url.endsWith("quote") ? { cart: selected } : { cart: selected, fingerprint: "untrusted", method: "cash", phone: "3331234567", idempotencyKey: "invalid-flex" };
      const response = await f.app.inject({ method: "POST", url, headers: { ...f.headers, "idempotency-key": "invalid-flex" }, payload });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: "invalid_input" });
    }
    expect(await f.service.orders(customer)).toEqual([]);
    expect(f.payments.creates).toEqual([]);
  });
});

describe("giorno locale della coppia flessibile", () => {
  it("accetta estremi su date UTC diverse quando appartengono allo stesso giorno della sede", async () => {
    const f = await flexibleFixture();
    const current = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...current, timeZone: "Europe/Rome", slots: [
      { id: "slot", startsAt: "2030-01-01T23:30:00Z", endsAt: "2030-01-02T00:00:00Z", capacity: 10 },
      { id: "second", startsAt: "2030-01-02T00:00:00Z", endsAt: "2030-01-02T00:30:00Z", capacity: 10 },
    ] });
    expect(await f.service.quote(f.selected())).toMatchObject({ flexibleDiscountCents: 48, slotId: "slot" });
  });

  it("rifiuta finestre sulla stessa data UTC che iniziano in due giorni locali diversi", async () => {
    const f = await flexibleFixture();
    const current = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...current, timeZone: "Europe/Rome", slots: [
      { id: "slot", startsAt: "2030-01-01T22:30:00Z", endsAt: "2030-01-01T23:00:00Z", capacity: 10 },
      { id: "second", startsAt: "2030-01-01T23:00:00Z", endsAt: "2030-01-01T23:30:00Z", capacity: 10 },
    ] });
    await expect(f.service.quote(f.selected())).rejects.toMatchObject({ code: "slot_unavailable" });
  });
});
