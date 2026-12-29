// @vitest-environment node
import { choose, priorCompletion } from "./customer-engagement/preferences.test-fixture";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerOfMonthConfiguration, IndividualActor, IndividualCart } from "@pizzaos/domain";
import { createCustomerCouponGateway, createCustomerEngagementService, createCustomerOfMonthGateway, createCustomerOfMonthOrderingHooks, createPostgresEngagementRepository, engagementSchemaSql } from "./customer-engagement";
import type { CustomerCampaignSender } from "./customer-engagement";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { createGroupOrderingService } from "./group/group-service";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { OrderingError } from "./ordering-service";
import { cart, coupon, fixture as orderingFixture, operator, root, store } from "./promotions/promotions.test-fixture";
import { createStorePromotionsService } from "./store-promotions";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
}
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { await Promise.all(cleanups.splice(0).map(cleanup => cleanup())); }, 30000);

const storeId = "store-a";
const integrationTimeout = 90000;
const actor = (id: number, name: string): IndividualActor => ({ id: String(id), email: `${name}@example.test`, name });
const customer = actor(101, "cliente");
const otherCustomer = actor(102, "altro-cliente");
const aprilDeadline = "2030-04-01T08:00:00Z";
const februaryDeadline = "2030-02-01T09:00:00Z";
const marchDeadline = "2030-03-01T09:00:00Z";

async function fixture(customers: IndividualActor[] = [customer, otherCustomer], attemptStatus?: CustomerCampaignSender["attemptStatus"]) {
  const schema = `customer_of_month_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
  const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
  cleanups.push(async () => {
    await Promise.all(pools.map(pool => pool.end()));
    try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); }
  });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0].query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  await pools[0].query(engagementSchemaSql);
  for (const person of customers) await pools[0].query("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [person.id, person.name, person.email]);
  const state: OrderingState = { stores: {}, memberships: [{ storeId, email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(state)]);
  await pools[0].query(entityOrderingSchemaSql);
  const { sourceHash } = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
  await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: sourceHash, writersStopped: true });

  const repositories = pools.map(pool => createEntityOrderingRepository(pool, createCustomerOfMonthOrderingHooks()));
  const commerce = await orderingFixture(repositories[0]);
  for (const person of customers) await priorCompletion(pools[0], person.id, storeId);
  const now = commerce.options.now;
  const sender = {
    available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
    send: vi.fn<CustomerCampaignSender["send"]>(async () => "sent"),
    reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => "uncertain"),
    attemptStatus
  };
  const worker = (index: number, loseAwardResponse?: () => never) => {
    const repository = repositories[index];
    const awardRepository: OrderingRepository = loseAwardResponse ? {
      ...repository,
      async transact(work, selection) {
        await repository.transact(work, selection);
        return loseAwardResponse();
      }
    } : repository;
    return createCustomerEngagementService({
      repository: createPostgresEngagementRepository(pools[index], { superadminEmails: [root.email] }),
      profiles: createCustomerProfileService({ repository: createMemoryCustomerProfiles() }),
      directory: {
        async authorize(subject, id) {
          if (subject.id !== root.id && (id !== storeId || subject.id !== operator.id)) throw new OrderingError("forbidden", "Non autorizzato");
        },
        async customers() { return customers; },
        async customer(id) { return customers.find(person => person.id === id) ?? null; },
        async store() { return { timeZone: "Europe/Rome" }; }
      },
      coupons: createCustomerCouponGateway({ repository, superadminEmails: [root.email], now }),
      monthlyAwards: createCustomerOfMonthGateway(awardRepository),
      sender, now, async admit() {}
    });
  };
  const service = worker(0);
  const second = worker(1);
  const template = await commerce.promotions.saveCoupon(operator, storeId, coupon({ code: "PREMIO-MESE", public: false, globalLimit: 5, perCustomerLimit: 4 }));
  const configure = async (reward: NonNullable<CustomerOfMonthConfiguration["reward"]> = { kind: "coupon", templateId: template.id }) => {
    const config = await service.customerOfMonth(operator, storeId);
    return service.saveCustomerOfMonth(operator, storeId, {
      enabled: { expected: config.enabled, value: true },
      reward: { expected: config.reward, value: reward },
      title: { expected: config.title, value: "Complimenti!" },
      body: { expected: config.body, value: "Hai vinto un premio." }
    });
  };
  const agree = (person: IndividualActor, channel: "email" | "push" = "email") =>
    choose(service, person, storeId, { profiling: { expected: false, value: true }, [channel]: { expected: false, value: true } });
  const results = () => second.customerOfMonthResults(operator, storeId);
  const setTime = (date: string) => commerce.advance(Date.parse(date) - now().getTime());
  const slots = [...store().slots];
  let slotId = slots[0].id;
  const openSlot = async () => {
    const startsAt = new Date(now().getTime() + 30 * 60_000).toISOString();
    slotId = `slot-${slots.length}`;
    slots.push({ id: slotId, startsAt, capacity: 1000 });
    const catalog = await commerce.service.catalog(storeId, operator);
    await commerce.service.saveStore(operator, { ...catalog, slots });
  };
  const selected = (productId = "a", quantity = 1, benefits?: IndividualCart["benefits"]) => cart({
    slotId, lines: [{ productId, quantity, optionIds: [], notes: "" }], ...(benefits ? { benefits } : {})
  });
  const complete = async (person: IndividualActor, purchase = selected()) => commerce.complete((await commerce.submit(purchase, "cash", person)).order);
  const coupons = createCustomerCouponGateway({ repository: repositories[1], superadminEmails: [root.email], now });
  return { worker, service, second, sender, commerce, template, configure, agree, results, setTime, openSlot, selected, complete, coupons };
}

describe("Cliente del mese: worker e persistenza PostgreSQL", () => {
  it("limita lo storico utilizzabile per inattività al cliente consenziente e ai dodici mesi", async () => {
    const f = await fixture([customer, otherCustomer]);
    await f.agree(customer);
    await f.complete(customer);
    await f.complete(otherCustomer);
    const orders = await f.coupons.lastCompleted?.(storeId);
    expect(orders).toEqual([expect.objectContaining({ customerId: customer.id })]);
    const end = new Date(orders![0].completedAt);
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    f.setTime(new Date(end.getTime() - 1).toISOString());
    expect(await f.coupons.lastCompleted?.(storeId)).toEqual(orders);
    f.setTime(end.toISOString());
    expect(await f.coupons.lastCompleted?.(storeId)).toEqual([]);
  });

  it("ordina prima per punti, poi per ordini e assegna una sola volta tra due pool e dopo riavvio", async () => {
    const noConsent = actor(103, "senza-consenso");
    const unavailable = actor(104, "senza-canale");
    const lessPoints = actor(105, "meno-punti");
    const f = await fixture([customer, otherCustomer, noConsent, unavailable, lessPoints]);
    await Promise.all([f.agree(customer), f.agree(otherCustomer), f.agree(unavailable), f.agree(lessPoints)]);
    f.sender.available.mockImplementation(async (_storeId, customerId) => customerId !== unavailable.id);
    await f.configure();
    await f.complete(noConsent, f.selected("a", 5));
    await f.complete(unavailable, f.selected("a", 6));
    for (let i = 0; i < 4; i++) await f.complete(lessPoints, f.selected("b")); // Meno punti, più ordini.
    await f.complete(otherCustomer, f.selected("a", 2));
    await f.complete(otherCustomer); // 60 punti in due ordini, raggiunti prima.
    f.commerce.advance(1000);
    await f.complete(customer, f.selected("a", 2));
    await f.complete(customer);
    await f.complete(customer, f.selected("cent")); // 60 punti in tre ordini, di cui uno a zero punti.

    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([]);

    f.setTime("2030-02-01T08:59:59.999Z");
    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([]);
    expect(f.sender.send).not.toHaveBeenCalled();

    f.setTime(februaryDeadline);
    let beforeSending: { results: Awaited<ReturnType<typeof f.results>>; couponCount: number } | undefined;
    f.sender.send.mockImplementationOnce(async ({ customer: recipient }) => {
      beforeSending = { results: await f.results(), couponCount: (await f.second.coupons(recipient, storeId)).length };
      return "sent";
    });
    await Promise.all([f.service.runCustomerOfMonth(storeId), f.second.runCustomerOfMonth(storeId)]);
    expect(f.sender.send).toHaveBeenCalledWith(expect.objectContaining({ customer, channel: "email", title: "Complimenti!", body: expect.stringContaining("Hai vinto un premio.") }));
    expect(beforeSending).toEqual({
      results: [expect.objectContaining({ month: "2030-01", customerId: customer.id, points: 60, status: "awarded" })], couponCount: 1
    });
    const original = await f.results();
    expect(original).toEqual([{ month: "2030-01", customerId: customer.id, points: 60, status: "awarded", notification: "sent" }]);
    const benefit = await f.second.coupons(customer, storeId);
    expect(benefit).toEqual([expect.objectContaining({ personal: true, available: true, startsAt: "2030-02-01T09:00:00.000Z", endsAt: "2030-02-15T09:00:00.000Z" })]);
    expect(await f.second.coupons(otherCustomer, storeId)).toEqual([]);
    const assigned = (await f.commerce.promotions.configuration(operator, storeId)).coupons.find(item => item.id === benefit[0].id);
    expect(assigned).toMatchObject({ globalLimit: 1, perCustomerLimit: 1 });

    await choose(f.second, customer, storeId, { email: { expected: true, value: false } });
    await f.commerce.promotions.saveCoupon(operator, storeId, { ...f.template, active: false });
    f.setTime("2030-02-02T09:00:00Z");
    const restarted = f.worker(1);
    await restarted.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual(original);
    expect(await restarted.coupons(customer, storeId)).toEqual(benefit);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
  }, integrationTimeout);

  it("a parità di punti e ordini usa l'ultimo accredito più precoce e quindi l'ID crescente, anche dopo aver speso punti", async () => {
    const winner = actor(202, "bravo");
    const sameCreditTime = actor(203, "charlie");
    const laterCredit = actor(201, "alfa");
    const f = await fixture([sameCreditTime, laterCredit, winner]);
    await Promise.all([f.agree(winner), f.agree(sameCreditTime), f.agree(laterCredit)]);
    await f.configure();
    const program = (await f.commerce.promotions.configuration(operator, storeId)).program;
    await f.commerce.promotions.saveProgram(operator, storeId, { ...program, rewardPoints: 5, rewardCents: 500 });
    await f.complete(winner); // 20 + 15 punti, 5 spesi sul secondo ordine.
    await f.complete(sameCreditTime, f.selected("a"));
    await f.complete(laterCredit, f.selected("a"));
    const discount = await f.commerce.promotions.saveCoupon(operator, storeId, coupon({ code: "SCONTO-CINQUE", value: 500 }));
    await f.complete(sameCreditTime, f.selected("a", 1, { couponCodes: [discount.code], redeemReward: false }));
    await f.complete(winner, f.selected("a", 1, { couponCodes: [], redeemReward: true }));
    f.commerce.advance(1000);
    await f.complete(laterCredit, f.selected("a", 1, { couponCodes: [discount.code], redeemReward: false }));

    expect(await f.commerce.promotions.wallet(winner, storeId)).toMatchObject({ balancePoints: 30 });
    f.setTime(februaryDeadline);
    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([expect.objectContaining({ month: "2030-01", customerId: winner.id, points: 35, status: "awarded" })]);
  }, integrationTimeout);

  it("applica i confini del mese locale e l'orario dopo il cambio stagionale, con lo stesso vincitore ammesso il mese seguente", async () => {
    const f = await fixture();
    await Promise.all([f.agree(customer), f.agree(otherCustomer)]);
    f.setTime("2030-02-28T22:59:59Z");
    await f.openSlot();
    await f.complete(otherCustomer, f.selected("a", 4)); // Febbraio locale.
    f.setTime("2030-02-28T23:00:00Z");
    await f.complete(customer); // Primo istante di marzo locale.
    f.setTime("2030-03-31T21:59:59Z");
    await f.openSlot();
    await f.complete(customer); // Ultimo secondo di marzo locale, già in ora legale.
    await f.configure();
    f.setTime("2030-03-31T22:00:00Z");
    await f.complete(otherCustomer, f.selected("a", 3)); // Primo istante di aprile locale.
    await f.complete(customer, f.selected("a", 4));
    f.setTime("2030-04-01T07:59:59.999Z");
    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([]);
    f.setTime(aprilDeadline);
    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([expect.objectContaining({ month: "2030-03", customerId: customer.id, points: 40 })]);
    f.setTime("2030-05-01T08:00:00Z");
    await f.second.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([
      expect.objectContaining({ month: "2030-04", customerId: customer.id, points: 80 }),
      expect.objectContaining({ month: "2030-03", customerId: customer.id, points: 40 })
    ]);
  }, integrationTimeout);

  it("conserva gli esiti senza candidati e con modello invalidato dopo il salvataggio", async () => {
    const f = await fixture();
    await f.configure();
    await f.complete(customer);
    f.setTime(februaryDeadline);
    await f.service.runCustomerOfMonth(storeId);
    await f.agree(customer);
    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([{ month: "2030-01", status: "no_eligible_customer", customerId: null, points: null, notification: null }]);

    await f.openSlot();
    await f.complete(customer);
    await f.commerce.promotions.saveCoupon(operator, storeId, { ...f.template, active: false });
    f.setTime(marchDeadline);
    await f.second.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([
      expect.objectContaining({ month: "2030-02", status: "invalid_reward", notification: null }),
      expect.objectContaining({ month: "2030-01", status: "no_eligible_customer" })
    ]);
    expect(await f.second.coupons(customer, storeId)).toEqual([]);
    expect(f.sender.send).not.toHaveBeenCalled();
  }, integrationTimeout);

  it("corregge l'accredito del gruppo a rimborso confermato prima della selezione", async () => {
    const guest = actor(103, "ospite-gruppo");
    const f = await fixture([customer, otherCustomer, guest]);
    await Promise.all([f.agree(customer), f.agree(otherCustomer), f.agree(guest)]);
    await f.configure();
    const commerce = f.commerce;
    commerce.payments.createStatus = "paid";
    const groups = createGroupOrderingService({ repository: commerce.repository, ordering: commerce.service, payments: commerce.payments, id: commerce.options.id, now: commerce.options.now });
    const hostAccess = { actor: customer };
    const guestAccess = { actor: guest };
    const group = await groups.create(hostAccess, { storeId, lines: f.selected("a").lines, idempotencyKey: "create" });
    const joined = await groups.join(guestAccess, group.id, { inviteToken: group.inviteToken!, lines: f.selected("b", 2).lines, idempotencyKey: "join" });
    const paid = await groups.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "pay" });
    const fulfillment = { mode: "pickup" as const, slotId: f.selected().slotId, notes: "" };
    const quoted = await groups.quote(hostAccess, group.id, { revision: paid.group.revision, fulfillment });
    const submitted = await groups.checkout(hostAccess, group.id, { revision: quoted.revision, fingerprint: quoted.quote.fingerprint, fulfillment, phone: "+393331234567", method: "card", idempotencyKey: "submit" });
    await commerce.complete(submitted.order);
    expect(await commerce.promotions.wallet(customer, storeId)).toMatchObject({ balancePoints: 36 });
    expect(await commerce.promotions.wallet(guest, storeId)).toMatchObject({ balancePoints: 0 });
    await groups.refund(operator, group.id, { paymentId: paid.payment.id, idempotencyKey: "refund-guest" });
    expect(await commerce.promotions.wallet(customer, storeId)).toMatchObject({ balancePoints: 20 });
    await f.complete(otherCustomer, { ...f.selected(), lines: [...f.selected("a").lines, ...f.selected("b").lines] });

    f.setTime(februaryDeadline);
    await f.service.runCustomerOfMonth(storeId);
    expect(await f.results()).toEqual([expect.objectContaining({ customerId: otherCustomer.id, points: 28, status: "awarded" })]);
  }, integrationTimeout);

  it("recupera l'assegnazione già committata quando il worker perde la risposta", async () => {
    const f = await fixture();
    await f.configure();
    await f.agree(customer);
    await f.complete(customer);
    f.setTime(februaryDeadline);
    const responseLost = vi.fn(() => { throw new Error("Risposta di assegnazione persa dopo il commit"); });
    await f.worker(0, responseLost).runCustomerOfMonth(storeId).catch(() => undefined);
    expect(responseLost).toHaveBeenCalled();
    const assigned = await f.second.coupons(customer, storeId);
    expect(assigned).toHaveLength(1);
    await f.worker(1).runCustomerOfMonth(storeId);
    expect(await f.second.coupons(customer, storeId)).toEqual(assigned);
    expect(await f.results()).toEqual([{ month: "2030-01", customerId: customer.id, points: 20, status: "awarded", notification: "sent" }]);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
  }, integrationTimeout);

  it("il worker assegna un'offerta riservata al vincitore senza esporre il modello", async () => {
    const f = await fixture();
    const offers = createStorePromotionsService(f.commerce.options);
    const model = await offers.create(operator, storeId, { requestId: "offerta-riservata" });
    const draft = await offers.save(operator, storeId, model.id, { changes: {
      title: { expected: model.draft.title, value: "Offerta per il vincitore" },
      productId: { expected: model.draft.productId, value: "a" },
      audience: { expected: "public", value: "monthly-award" },
      offer: { expected: model.draft.offer, value: { kind: "price", value: 800 } }
    } });
    await offers.publish(operator, storeId, model.id, { revision: draft.revision });
    await f.configure({ kind: "offer", templateId: model.id });
    await f.agree(customer);
    await f.complete(customer);
    f.setTime(februaryDeadline);
    await Promise.all([f.service.runCustomerOfMonth(storeId), f.second.runCustomerOfMonth(storeId)]);
    expect(await f.results()).toEqual([{ month: "2030-01", customerId: customer.id, points: 20, status: "awarded", notification: "sent" }]);
    const awards = await offers.awards(customer, storeId);
    expect(awards).toEqual([expect.objectContaining({ title: "Offerta per il vincitore", available: true, activationId: null, endsAt: "2030-02-15T09:00:00.000Z" })]);
    expect(awards[0].id).not.toBe(model.id);
    expect((await offers.context(storeId, awards[0].id, customer)).promotion).toMatchObject({ title: "Offerta per il vincitore", productId: "a", offer: { kind: "price", value: 800 } });
    expect(await offers.awards(otherCustomer, storeId)).toEqual([]);
    expect(await offers.list(storeId)).toEqual([]);
    await expect(offers.context(storeId, model.id, customer)).rejects.toMatchObject({ code: "not_found" });
    await expect(offers.context(storeId, awards[0].id, otherCustomer)).rejects.toMatchObject({ code: "not_found" });
  }, integrationTimeout);

  it("una revoca dopo l'assegnazione impedisce il fallback sul canale revocato", async () => {
    const f = await fixture();
    await f.agree(customer);
    await f.agree(customer, "push");
    await f.configure();
    await f.complete(customer);
    f.setTime(februaryDeadline);
    f.sender.send.mockImplementationOnce(async () => {
      await choose(f.second, customer, storeId, { push: { expected: true, value: false } });
      return "rejected";
    });
    await f.service.runCustomerOfMonth(storeId);
    await f.second.runCustomerOfMonth(storeId);
    expect(await f.second.preferences(customer, storeId)).toMatchObject({ push: false });
    expect(f.sender.send.mock.calls.map(([delivery]) => delivery.channel)).toEqual(["email"]);
    expect(await f.results()).toEqual([expect.objectContaining({ status: "awarded", customerId: customer.id })]);
    expect(await f.second.coupons(customer, storeId)).toHaveLength(1);
  }, integrationTimeout);

  it("recupera un tentativo senza ricevuta con la stessa chiave quando torna disponibile il canale originale", async () => {
    const f = await fixture([customer], async () => "unattempted");
    await f.agree(customer);
    await f.agree(customer, "push");
    await f.configure();
    await f.complete(customer);
    f.sender.send.mockRejectedValueOnce(new Error("Worker interrotto prima della ricevuta provider"));
    f.setTime(februaryDeadline);
    await f.service.runCustomerOfMonth(storeId);
    const original = f.sender.send.mock.calls[0]?.[0];
    expect(original).toMatchObject({ channel: "email", key: expect.any(String) });

    f.setTime("2030-02-01T09:10:00Z");
    await choose(f.second, customer, storeId, { email: { expected: true, value: false } });
    await f.worker(1).runCustomerOfMonth(storeId);
    expect(f.sender.send).toHaveBeenCalledTimes(1);

    await f.agree(customer);
    f.setTime("2030-02-01T09:20:00Z");
    await f.worker(1).runCustomerOfMonth(storeId);
    expect(f.sender.send.mock.calls.map(([delivery]) => [delivery.channel, delivery.key])).toEqual([["email", original?.key], ["email", original?.key]]);
    expect(await f.results()).toEqual([expect.objectContaining({ status: "awarded", notification: "sent" })]);
    expect(await f.second.coupons(customer, storeId)).toHaveLength(1);
  }, integrationTimeout);

  it.each(["rejected", "uncertain"] as const)("usa il push solo dopo un rifiuto certo dell'email (%s)", async outcome => {
    const f = await fixture();
    await f.agree(customer);
    await f.agree(customer, "push");
    await f.configure();
    const order = await f.complete(customer);
    expect(await f.commerce.promotions.wallet(customer, storeId)).toMatchObject({
      movements: [{ orderId: order.id, kind: "earn", status: "posted", points: 20, createdAt: "2030-01-01T12:00:00.000Z" }]
    });
    f.setTime(februaryDeadline);
    if (outcome === "rejected") f.sender.send.mockResolvedValueOnce("rejected");
    else f.sender.send.mockRejectedValueOnce(new Error("Risposta provider persa dopo l'invio"));
    await f.service.runCustomerOfMonth(storeId);
    f.setTime("2030-02-01T09:10:00Z");
    await f.worker(1).runCustomerOfMonth(storeId);

    if (outcome === "rejected") {
      expect(f.sender.send.mock.calls.map(([delivery]) => delivery.channel)).toEqual(["email", "push"]);
    } else {
      expect(f.sender.reconcile).toHaveBeenCalledWith(f.sender.send.mock.calls[0]?.[0].key);
      expect(f.sender.send.mock.calls.map(([delivery]) => delivery.channel)).toEqual(["email"]);
      expect(await f.results()).toEqual([expect.objectContaining({ status: "awarded", notification: "uncertain" })]);
      f.sender.reconcile.mockResolvedValueOnce("sent");
      f.setTime("2030-02-01T09:20:00Z");
      await f.worker(1).runCustomerOfMonth(storeId);
      expect(f.sender.send).toHaveBeenCalledTimes(1);
    }
    expect(await f.results()).toEqual([expect.objectContaining({ status: "awarded", notification: "sent" })]);
    expect(await f.second.coupons(customer, storeId)).toHaveLength(1);
  }, integrationTimeout);
});
