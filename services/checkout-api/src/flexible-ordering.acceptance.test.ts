// @vitest-environment node
// Independent acceptance tests derived from REQUIREMENTS.md and CONTRACT_DESIGN.md.
import { createDefaultWeeklyOrderSchedule, defaultDeliveryPlanning, emptyPlanningDay } from "@pizzaos/domain";
import { describe, expect, it, vi } from "vitest";
import type { IndividualActor, IndividualCart, IndividualStore } from "@pizzaos/domain";
import type { OrderingPayments, OrderingRepository, OrderingState } from "./ordering-contract";
import {ovenUnits,snapshotOven} from "./oven-capacity";
import {createOrderingService} from "./ordering-service";

const owner: IndividualActor = { id: "owner", name: "Responsabile", email: "owner@example.it" };
const customer: IndividualActor = { id: "buyer", name: "Cliente", email: "buyer@example.it" };
const at = (hours: string) => `2026-12-02T${hours}:00Z`;
const configuration = (): IndividualStore => ({
  id: "roma", name: "Roma", acceptingOrders: true, latitude: 41, longitude: 12, timeZone: "Europe/Rome",
  ingredients: [], products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  deliveryBands: [{ upToKm: 10, minimumCents: 0, feeCents: 300 }],
  slots: [
    { id: "first", startsAt: at("11:00"), endsAt: at("11:30"), capacity: 1 },
    { id: "second", startsAt: at("11:30"), endsAt: at("12:00"), capacity: 1 },
    { id: "gap", startsAt: at("17:00"), endsAt: at("17:30"), capacity: 1 },
    { id: "tomorrow", startsAt: "2026-12-03T11:00:00Z", endsAt: "2026-12-03T11:30:00Z", capacity: 1 },
  ],
});
function cart(overrides: Partial<IndividualCart> = {}): IndividualCart {
  return { storeId: "roma", mode: "pickup", slotId: "first", flexibleSlotId: "second", notes: "", lines: [{ productId: "pizza", quantity: 2, optionIds: [], notes: "" }], ...overrides };
}
it("condivide l'ultimo posto tra consegna anticipata e ritiro e ammette le bibite a forno pieno", async () => {
  const store=configuration();
  store.products.push({...store.products[0]!,id:"acqua",name:"Acqua"});
  store.products[0]!.pizza={kind:"formula",sourceId:"pizza",defaultSelections:[]};
  store.orderSchedule={...createDefaultWeeklyOrderSchedule(),services:{
    week:Array.from({length:7},()=>({kitchen:[{from:645,until:720}],pickup:[{from:660,until:690}],delivery:[{from:675,until:695}]})),
    exceptions:{},ovens:[{id:"f",size:2,cycle:15}],interval:15,deliveryLead:15,age:30,reserve:0
  }};
  const f=await fixture(store);
  const slots=(await f.service.catalog("roma")).slots;
  const pickup=cart({slotId:slots.find(s=>s.service==="pickup")!.id,flexibleSlotId:undefined});
  const delivery=cart({slotId:slots.find(s=>s.service==="delivery")!.id,mode:"delivery",address:{text:"Sede",latitude:41,longitude:12},flexibleSlotId:undefined});
  await expect(f.service.quote({...pickup,slotId:delivery.slotId})).rejects.toMatchObject({code:"slot_unavailable"});
  const inputs=await Promise.all([f.input(pickup,"pickup"),f.input(delivery,"delivery")]);
  const results=await Promise.allSettled(inputs.map((input,i)=>f.service.checkout({...customer,id:"c"+i},input)));
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  expect(results.find(r=>r.status==="rejected")).toMatchObject({reason:{code:"slot_unavailable"}});
  await expect(f.service.quote({...pickup,lines:[{...pickup.lines[0]!,productId:"acqua"}]})).resolves.toMatchObject({ovenUnits:0});
});

async function fixture(store = configuration()) {
  let state: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  let tail = Promise.resolve();
  const repository: OrderingRepository = {
    transact<T>(work: (candidate: OrderingState) => T | Promise<T>): Promise<T> {
      const operation = tail.then(async () => { const candidate = structuredClone(state); const result = await work(candidate); state = candidate; return structuredClone(result); });
      tail = operation.then(() => undefined, () => undefined); return operation;
    },
  };
  const unexpected = async (): Promise<never> => { throw new Error("Nessun pagamento remoto previsto"); };
  const payments: OrderingPayments = { create: vi.fn(unexpected), read: unexpected, cancel: unexpected, refund: unexpected, readRefund: unexpected };
  let sequence = 0;
  const service = createOrderingService({ repository, payments, superadminEmails: [owner.email], now: () => new Date("2026-12-02T09:00:00Z"), id: () => `order-${++sequence}` });
  await service.saveStore(owner, store);
  const input = async (value = cart(), key = "checkout") => ({ cart: value, fingerprint: (await service.quote(value)).fingerprint, method: "cash" as const, phone: "3331234567", idempotencyKey: key });
  return { service, payments, input };
}

it("mantiene il carico della quota già pagata dopo una pubblicazione",()=>{
  const store=configuration();
  store.products[0]!.pizza={kind:"formula",sourceId:"pizza",defaultSelections:[]};
  const frozen=snapshotOven(store,[{...cart().lines[0]!,name:"Pizza",unitCents:800}]);
  store.products=[];
  expect(ovenUnits(store,frozen)).toBe(2);
});

it("in automatico il ritiro usa solo i reparti richiesti anche se il forno diventa indisponibile",async()=>{
  const store=configuration();
  store.products.push({...store.products[0]!,id:"acqua",name:"Acqua"});
  store.products[0]!.pizza={kind:"formula",sourceId:"p",defaultSelections:[]};
  store.orderSchedule={...createDefaultWeeklyOrderSchedule(),services:{
    week:Array.from({length:7},()=>({kitchen:[{from:645,until:720}],pickup:[{from:660,until:690}],delivery:[{from:660,until:690}]})),
    exceptions:{},ovens:[{id:"f",size:2,cycle:15}],interval:15,deliveryLead:0,age:30,reserve:0
  }};
  const {service,input}=await fixture(store);
  const board=service.operationalBoard!;
  const settings=(await board.setup(owner,"roma")).settings;
  const planning={...defaultDeliveryPlanning(),enabled:true,prep:0,margin:0};
  await board.saveSettings(owner,"roma",{
    departments:{expected:[],value:[{id:"oven",name:"Forno",oven:true,capacityGroup:"oven",minutes:1,batchSize:null},
      {id:"bar",name:"Bar",capacityGroup:"bar",minutes:1,batchSize:null}]},
    defaultDepartmentId:{expected:null,value:"bar"},planning:{expected:settings.planning!,value:planning}
  });
  const slots=(await service.catalog("roma")).slots;
  const selected=cart({slotId:slots.find(s=>s.service==="pickup")!.id,flexibleSlotId:undefined});
  await service.checkout(customer,await input(selected));
  await board.saveSettings(owner,"roma",{exceptions:{expected:{},value:{"2026-12-02":{...emptyPlanningDay(),unavailable:["oven"]}}}});
  await expect(service.quote(selected)).rejects.toMatchObject({code:"slot_unavailable",planningAdvice:{available:expect.any(Array)}});
  await expect(service.quote({...selected,lines:[{...selected.lines[0]!,productId:"acqua"}]})).resolves.toMatchObject({ovenUnits:0});
  await expect(service.quote({...selected,slotId:slots.find(s=>s.service==="delivery")!.id,mode:"delivery",address:{text:"Sede",latitude:41,longitude:12}})).rejects.toMatchObject({code:"slot_unavailable"});
});

describe("pianificazione della sede", () => {
  async function planned() {
    const f=await fixture();
    const board=f.service.operationalBoard!;
    const settings=(await board.setup(owner,"roma")).settings;
    const planning={...defaultDeliveryPlanning(),enabled:true,discount:5,age:4,margin:0};
    await board.saveSettings(owner,"roma",{
      departments:{expected:[],value:[{id:"oven",name:"Forno",capacityGroup:"oven",minutes:5,batchSize:2}]},
      defaultDepartmentId:{expected:null,value:"oven"},
      planning:{expected:settings.planning!,value:planning}
    });
    const store=await f.service.catalog("roma");
    const id=store.plannedWindows!.flexible[0]!.id;
    return {...f,store,board,planning,value:cart({slotId:id,flexibleSlotId:id})};
  }

  it("un ciclo da due accetta due ritiri singoli e rifiuta il terzo anche se l'anticipo supera la freschezza",async()=>{
    const f = await planned();
    const single = cart({slotId:f.store.slots[0]!.id,flexibleSlotId:undefined,
      lines:[{productId:"pizza",quantity:1,optionIds:[],notes:""}]});
    for (const id of ["uno","due"]) {
      await f.service.checkout({...customer,id},await f.input(single,id));
    }
    await expect(f.service.quote(single)).rejects.toMatchObject({code:"slot_unavailable"});
  });

  it("preserva la finestra intera, rivalida il prezzo e non espone turni",async()=>{
    const f=await planned();
    expect(f.store).not.toHaveProperty("operationalSettings");
    expect(f.store.slots.map(s=>s.startsAt)).toContain(new Date(at("11:15")).toISOString());
    expect(f.store.plannedWindows?.flexible).toHaveLength(1);
    const input=await f.input(f.value);
    await expect(f.service.quote(f.value)).resolves.toMatchObject({subtotalCents:1520,slotStartsAt:new Date(at("11:00")).toISOString(),slotEndsAt:new Date(at("12:00")).toISOString()});
    await expect(f.service.quote({...f.value,flexibleSlotId:f.store.slots[0]!.id})).rejects.toMatchObject({code:"slot_unavailable"});
    await f.board.saveSettings(owner,"roma",{planning:{expected:f.planning,value:{...f.planning,discount:1}}});
    await expect(f.service.checkout(customer,input)).rejects.toMatchObject({code:"price_changed"});
  });
  it("condivide il forno tra finestre diverse, anche durante due checkout concorrenti",async()=>{
    const f=await planned();
    const normal=cart({slotId:f.store.slots[0]!.id,flexibleSlotId:undefined});
    const requests=await Promise.all([f.input(f.value,"a"),f.input(normal,"b")]);
    const results=await Promise.allSettled(requests.map((request,i)=>f.service.checkout({...customer,id:"c"+i},request)));
    expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);
    expect(results.find(result=>result.status==="rejected")).toMatchObject({reason:{code:"slot_unavailable"}});
    const i=results.findIndex(result=>result.status==="fulfilled");
    await expect(f.service.checkout({...customer,id:"c"+i},requests[i]!)).resolves.toEqual(results[i]!.status==="fulfilled"?results[i]!.value:null);
  });
  it("verifica carico, permessi, date e conflitto sulla stessa eccezione",async()=>{
    const f=await planned();
    await expect(f.service.quote({...f.value,lines:[{...f.value.lines[0]!,quantity:7}]})).rejects.toMatchObject({code:"slot_unavailable"});
    await expect(f.service.quote({...f.value,mode:"delivery",address:{text:"Sede",latitude:41,longitude:12}})).rejects.toMatchObject({code:"slot_unavailable"});
    const patch={exceptions:{expected:{},value:{"2026-12-02":{...emptyPlanningDay(),cooks:0}}}};
    await expect(f.board.saveSettings(customer,"roma",patch)).rejects.toMatchObject({code:"forbidden"});
    await f.board.saveSettings(owner,"roma",patch);
    await expect(f.board.saveSettings(owner,"roma",patch)).rejects.toMatchObject({code:"revision_conflict"});
    await expect(f.service.quote(f.value)).rejects.toMatchObject({code:"slot_unavailable"});
    expect((await f.service.quote(cart({slotId:null,flexibleSlotId:undefined}))).slotStartsAt).toContain("2026-12-03");
  });
});

describe("preventivo flessibile autorevole", () => {
  it("sconta solo i prodotti e conserva la finestra assegnata nell'ordine e nel retry", async () => {
    const f = await fixture();
    const value = cart({ mode: "delivery", address: { text: "Sede", latitude: 41, longitude: 12 } });
    const quote = await f.service.quote(value);
    expect(quote).toMatchObject({ subtotalCents: 1552, deliveryCents: 300, flexibleDiscountCents: 48, totalCents: 1852, slotId: "first", slotStartsAt: at("11:00"), slotEndsAt: at("11:30") });
    const request = await f.input(value);
    const result = await f.service.checkout(customer, request);
    expect(result.order.cart).toMatchObject({ slotId: "first", flexibleSlotId: "second" });
    expect(result.order.quote).toMatchObject({ flexibleDiscountCents: 48, totalCents: 1852 });
    expect((await f.service.checkout(customer, request)).order.id).toBe(result.order.id);
  });

  it("sceglie la seconda finestra quando la prima è piena senza aggiungere capacità", async () => {
    const store = configuration(); store.slots[0]!.capacity = 0;
    const f = await fixture(store);
    expect(await f.service.quote(cart())).toMatchObject({ slotId: "second", slotStartsAt: at("11:30"), slotEndsAt: at("12:00"), flexibleDiscountCents: 48 });
    await f.service.checkout(customer, await f.input());
    await expect(f.service.quote(cart())).rejects.toMatchObject({ code: "slot_unavailable" });
  });

  it.each(["gap", "tomorrow", "missing", "first"])("rifiuta la seconda finestra non valida %s", async second => {
    const f = await fixture();
    await expect(f.service.quote(cart({ flexibleSlotId: second }))).rejects.toMatchObject({ code: "slot_unavailable" });
  });

  it.each([{ slotId: null, flexibleSlotId: "second" }, { slotId: "", flexibleSlotId: "" }, { slotId: "first", flexibleSlotId: "" }])("rifiuta selezioni incomplete %j", async selection => {
    const f = await fixture();
    await expect(f.service.quote(cart(selection))).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("non applica lo sconto alla scelta singola o ASAP e arrotonda per difetto", async () => {
    const store = configuration(); store.products[0]!.priceCents = 801;
    const f = await fixture(store);
    expect(await f.service.quote(cart({ lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] }))).toMatchObject({ subtotalCents: 777, flexibleDiscountCents: 24 });
    for (const slotId of [null, "first"]) {
      const quote = await f.service.quote(cart({ slotId, flexibleSlotId: undefined }));
      expect(quote.totalCents).toBe(1602);
      expect(quote.flexibleDiscountCents ?? 0).toBe(0);
    }
  });

  it("richiede nuova conferma se un altro checkout consuma la prima finestra", async () => {
    const f = await fixture(); const request = await f.input();
    const single = cart({ flexibleSlotId: undefined });
    await f.service.checkout(owner, await f.input(single, "occupy-first"));
    expect((await f.service.quote(cart())).slotId).toBe("second");
    await expect(f.service.checkout(customer, request)).rejects.toMatchObject({ code: "price_changed" });
    expect(f.payments.create).not.toHaveBeenCalled();
    expect(await f.service.orders(customer)).toEqual([]);
  });
});

it("prenota senza nominativi, separa pranzo e cena e rivaluta una deroga prima della conferma", async () => {
  const store = configuration();
  const hours = [{ from: 660, until: 840 }, { from: 1080, until: 1320 }];
  store.orderSchedule = { ...createDefaultWeeklyOrderSchedule(), services: {
    week: Array.from({length:7}, () => ({ kitchen: hours, pickup: hours, delivery: hours })),
    exceptions:{}, ovens:[{id:"oven",size:5,cycle:5}], interval:15,deliveryLead:0,age:30,reserve:0
  }};
  const {service,input} = await fixture(store);
  const api = service.operationalBoard!;
  const setup = await api.setup(owner,"roma");
  expect(setup.orderSchedule?.services?.week[2]?.delivery).toEqual(hours);
  const defaults = {lunch:{cooks:1,riders:0},dinner:{cooks:2,riders:1},split:960,vehicle:"car" as const};
  const planning = {...defaultDeliveryPlanning(),enabled:true,staffing:defaults};
  await api.saveSettings(owner,"roma",{
    departments:{expected:[],value:[{id:"oven",name:"Forno",oven:true,capacityGroup:"oven",minutes:1,batchSize:null}]},
    defaultDepartmentId:{expected:null,value:"oven"},planning:{expected:setup.settings.planning!,value:planning}
  });
  const slots = (await service.catalog("roma")).slots;
  const order = (mode:"delivery"|"pickup", hour:string) => cart({
    slotId: slots.find(s=>s.service===mode && s.startsAt===new Date(at(hour)).toISOString())!.id,
    flexibleSlotId:undefined, mode, ...(mode==="delivery"?{address:{text:"Sede",latitude:41,longitude:12}}:{})
  });
  await expect(service.quote(order("delivery","11:00"))).rejects.toMatchObject({code:"slot_unavailable"});
  await expect(service.quote(order("pickup","11:00"))).resolves.toMatchObject({subtotalCents:1600});
  const dinner = order("delivery","18:00");
  const quoted = await input(dinner);
  const exception = {"2026-12-02":{...emptyPlanningDay(),meals:{dinner:{riders:0}}}};
  await api.saveSettings(owner,"roma",{exceptions:{expected:{},value:exception}});
  await expect(service.checkout(customer,quoted)).rejects.toMatchObject({code:"slot_unavailable"});
  await api.saveSettings(owner,"roma",{exceptions:{expected:exception,value:{}}});
  const constrained = {...planning,prep:0,maxStops:1,stop:19};
  await api.saveSettings(owner,"roma",{planning:{expected:planning,value:constrained}});
  const before = {"2026-12-02":{...emptyPlanningDay(),meals:{dinner:{bands:[
    {from:1080,until:1140,cooks:0,riders:0}
  ]}}}};
  await api.saveSettings(owner,"roma",{exceptions:{expected:{},value:before}});
  await expect(service.quote(order("pickup","18:00"))).rejects.toMatchObject({code:"slot_unavailable"});
  const inputs = await Promise.all([input(dinner,"one"),input(dinner,"two")]);
  const attempts = await Promise.allSettled(inputs.map((data,i) => service.checkout({...customer,id:"c"+i},data)));
  expect(attempts.filter(result => result.status==="fulfilled")).toHaveLength(1);
  expect(attempts.find(result => result.status==="rejected")).toMatchObject({reason:{code:"slot_unavailable"}});
  expect((await api.board(owner,"roma")).runs).toEqual([]);
  expect((await api.setup(owner,"roma")).settings.riders).toEqual([]);
});
