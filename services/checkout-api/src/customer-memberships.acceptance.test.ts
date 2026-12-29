// @vitest-environment node
// Independent acceptance tests: approved requirements/public contracts only.
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import { authorizeOrderingSiteRoute } from "./ordering-sites";
import { describe, expect, it, vi } from "vitest";
import type { CustomerPlanInput, IndividualActor } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createCustomerMembershipService, registerCustomerMembershipRoutes, type MembershipProvider, type MembershipProviderState } from "./customer-memberships";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
const admin: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const offer: CustomerPlanInput = { name: "Piano scelto dal gestore", priceCents: 1500, months: 1, recurring: true, kind: "percent", value: 1000, productIds: [], orderLimit: 2 };
function fixture() {
  let state: OrderingState = {
    stores: { "store-a": { id: "store-a", name: "Sede A", latitude: 41.9, longitude: 12.5, acceptingOrders: true, deliveryBands: [], ingredients: [], products: [], slots: [] }, "store-b": { id: "store-b", name: "Sede B", latitude: 41.9, longitude: 12.5, acceptingOrders: true, deliveryBands: [], ingredients: [], products: [], slots: [] } },
    memberships: [{ storeId: "store-a", email: admin.email }], orders: {}, idempotency: {}, events: [], cursor: 0
  };
  let tail = Promise.resolve();
  let insideTransaction = false;
  const repository: OrderingRepository = {
    transact<T>(work: (snapshot: OrderingState) => T | Promise<T>): Promise<T> {
      const result = tail.then(async () => {
        const draft = structuredClone(state); insideTransaction = true;
        try { const output = await work(draft); state = draft; return structuredClone(output); }
        finally { insideTransaction = false; }
      });
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
    async read<T>(work: (snapshot: OrderingState) => T | Promise<T>): Promise<T> { await tail; return work(structuredClone(state)); }
  };
  let remote: MembershipProviderState = { reference: "provider-1", status: "pending", startsAt: null, endsAt: null, cancelAtPeriodEnd: false, clientSecret: "secret-transient-only" };
  let createUncertain = false;
  const provider: MembershipProvider = {
    create: vi.fn(async () => { if (insideTransaction) throw new Error("Provider called under database lock"); if (createUncertain) { createUncertain = false; throw new Error("Connection lost after request"); } return structuredClone(remote); }),
    read: vi.fn(async () => { if (insideTransaction) throw new Error("Provider called under database lock"); return structuredClone(remote); }),
    cancel: vi.fn(async () => { if (insideTransaction) throw new Error("Provider called under database lock"); remote = { ...remote, cancelAtPeriodEnd: true }; return structuredClone(remote); }),
    refund: vi.fn(async () => { if (insideTransaction) throw new Error("Provider called under database lock"); return structuredClone(remote); })
  };
  let serial = 0;
  const service = createCustomerMembershipService({ repository, provider, superadminEmails: [], now: () => new Date("2026-12-04T12:00:00Z"), id: () => `generated-${++serial}` });
  async function published(input: CustomerPlanInput = offer) { const draft = await service.savePlan(admin, "store-a", input); return service.publish(admin, "store-a", draft.id, draft.revision); }
  function activate() { remote = { reference: "provider-1", status: "active", startsAt: "2026-12-04T12:00:00Z", endsAt: "2027-01-04T12:00:00Z", cancelAtPeriodEnd: false }; }
  return { repository, service, provider, published, activate, dump: () => structuredClone(state), setRemote: (value: MembershipProviderState) => { remote = value; }, loseCreateResponse: () => { createUncertain = true; } };
}

it("disattiva il rinnovo anche se il rimborso del periodo resta in verifica", async () => {
  const f = fixture();
  const plan = await f.published();
  f.activate();
  const { membership } = await f.service.purchase(alice, "store-a", plan.id, "buy");
  expect((await f.service.refund(admin, "store-a", membership.id, "pending")).refundPending).toBe(true);
  const stopped = await f.service.cancelRenewal(alice, "store-a", membership.id, "stop");
  expect(stopped).toMatchObject({ cancelAtPeriodEnd: true, refundPending: true });
  expect(f.provider.cancel).toHaveBeenCalledWith("provider-1", "stop");
  await f.service.reconcileJob(alice.id, "store-a");
  expect(f.provider.cancel).toHaveBeenCalledTimes(1);
  expect(f.provider.refund).toHaveBeenCalledTimes(2);
});

it("ritenta la disdetta con la chiave originale dopo una risposta persa durante un rimborso incerto", async () => {
  const f = fixture();
  const plan = await f.published();
  f.activate();
  const { membership } = await f.service.purchase(alice, "store-a", plan.id, "buy");
  await f.service.refund(admin, "store-a", membership.id, "pending");
  vi.mocked(f.provider.cancel).mockRejectedValueOnce(new Error("Connection lost"));
  const uncertain = await f.service.cancelRenewal(alice, "store-a", membership.id, "stop");
  expect(uncertain).toMatchObject({ cancelAtPeriodEnd: false, refundPending: true });
  expect(f.provider.refund).toHaveBeenLastCalledWith("provider-1", "pending");
  await f.service.reconcileJob(alice.id, "store-a");
  expect(f.provider.cancel).toHaveBeenCalledTimes(2);
  expect(f.provider.cancel).toHaveBeenLastCalledWith("provider-1", "stop");
  expect(await f.service.current(alice, "store-a")).toMatchObject({ cancelAtPeriodEnd: true, refundPending: true });
});

it("respinge un acquisto da una scheda con identità precedente prima di creare il piano", async () => {
  const f = fixture();
  const plan = await f.published();
  const app = Fastify();
  await app.register(rateLimit, { max: 7 });
  registerCustomerMembershipRoutes(app, { memberships: f.service, authenticate: async () => bob });
  const origin = "https://store-a.example.test";
  const headers = { origin, "x-pizzaos-origin": origin };
  const url = "/v1/pilot/stores/store-a/customer-membership/purchase";
  try {
    const payload = { planId: plan.id, requestId: "buy", expectedActorId: alice.id };
    expect((await app.inject({ url, method: "POST", headers, payload })).statusCode).toBe(409);
    expect(await f.service.current(bob, "store-a")).toBeNull();
    expect((await app.inject({ url, method: "POST", headers, payload: { ...payload, expectedActorId: bob.id } })).statusCode).toBe(200);
    const path = "/v1/pilot/stores/store-a/customer-membership";
    const pending = await f.service.current(bob, "store-a");
    expect(pending?.status).toBe("pending");
    expect((await app.inject({ url: path + "?expectedActorId=alice" })).statusCode).toBe(409);
    expect((await app.inject({ url: path + "?expectedActorId=bob" })).statusCode).toBe(200);
    for (const action of ["cancel", "reconcile"]) {
      const stale = { expectedActorId: alice.id, ...(action === "cancel" ? { requestId: "stop" } : {}) };
      expect((await app.inject({ url: path + "/" + pending?.id + "/" + action, method: "POST", headers, payload: stale })).statusCode).toBe(409);
    }
    expect(f.provider.read).not.toHaveBeenCalled();
    expect(f.provider.cancel).not.toHaveBeenCalled();
  } finally { await app.close(); }
});

describe("recesso online", () => {
  const command = { expectedActorId: alice.id, name: alice.name, channel: "profile", confirm: true } as const;
  it("limita l’elenco al sottodominio anche a catalogo nascosto e respinge origine diversa", async () => {
    const f = fixture();
    f.activate();
    const plan = await f.published();
    const { membership } = await f.service.purchase(alice, "store-a", plan.id, "purchase");
    const app = Fastify();
    await app.register(rateLimit, { max: 7 });
    const origin = "https://store-a.example.test";
    app.addHook("preHandler", async request => {
      const storeId = request.headers["x-pizzaos-origin"] === origin ? "store-a" : "store-b";
      await authorizeOrderingSiteRoute(request, { storeId, name: storeId, hidden: true },
        { repository: f.repository, origins: [], domain: "example.test" }, async () => alice.id);
    });
    registerCustomerMembershipRoutes(app, { memberships: f.service, authenticate: async () => alice });
    try {
      const list = "/v1/pilot/customer-withdrawal-stores";
      const headers = { origin, "x-pizzaos-origin": origin };
      expect((await app.inject({ url: list, headers })).json()).toEqual(["store-a"]);
      const other = { "x-pizzaos-origin": "https://store-b.example.test" };
      expect((await app.inject({ url: list, headers: other })).json()).toEqual([]);
      const path = "/v1/pilot/stores/store-a";
      expect((await app.inject({ url: path + "/customer-withdrawals", headers: other })).statusCode).toBe(404);
      expect((await app.inject({ url: path + "/customer-withdrawals/admin", headers })).statusCode).toBe(404);
      const url = path + "/customer-membership/" + membership.id + "/withdraw";
      expect((await app.inject({ url, method: "POST", headers: { ...headers, origin: other["x-pizzaos-origin"] }, payload: command })).statusCode).toBe(403);
      expect((await app.inject({ url, method: "POST", headers, payload: { ...command, name: null } })).statusCode).toBe(400);
      expect((await app.inject({ url, method: "POST", headers, payload: command })).statusCode).toBe(200);
      // Isolate the burst from requests rejected earlier in the origin hook.
      const readList = () => app.inject({ url: list, headers, remoteAddress: "127.0.0.2" });
      for (let count = 0; count < 7; count++) expect((await readList()).statusCode).toBe(200);
      expect((await readList()).statusCode).toBe(429);
    } finally { await app.close(); }
  });

  it.each([false, true])("una ricevuta stabile, senza effetti economici, rinnovo %s", async recurring => {
    const f = fixture();
    const plan = await f.published({ ...offer, recurring });
    f.activate();
    const { membership } = await f.service.purchase(alice, "store-a", plan.id, "purchase");
    if (recurring) await f.service.cancelRenewal(alice, "store-a", membership.id, "cancel-first");
    const before = await f.service.current(alice, "store-a");
    const cancelCalls = vi.mocked(f.provider.cancel).mock.calls.length;
    const submit = () => f.service.withdraw(alice, "store-a", membership.id, command);
    const [first, second] = await Promise.all([submit(), submit()]);
    expect(first).toEqual(second);
    expect(first.transmittedAt).toBe("2026-12-04T12:00:00.000Z");
    for (const field of [alice.name, "dichiaro di recedere", membership.id, "Sede A", plan.name, first.transmittedAt]) expect(first.text).toContain(field);
    expect(first.text).not.toContain("provider-1");
    expect(await f.service.withdrawalNotices(admin, "store-a")).toEqual([{ ...first, customerId: alice.id }]);
    expect((await f.service.withdrawals({ ...alice, name: "Nuovo nome" }, "store-a")).contracts[0]?.receipt).toEqual(first);
    await expect(f.service.withdraw(alice, "store-a", membership.id, { ...command, name: "Altro" })).rejects.toMatchObject({ code: "idempotency_conflict" });
    expect(await f.service.current(alice, "store-a")).toEqual(before);
    expect(f.provider.cancel).toHaveBeenCalledTimes(cancelCalls);
    expect(f.provider.refund).not.toHaveBeenCalled();
    f.setRemote({ reference: "provider-1", status: "refunded", startsAt: null, endsAt: null, cancelAtPeriodEnd: true });
    await f.service.refund(admin, "store-a", membership.id, "refund");
    f.activate();
    const next = await f.service.purchase(alice, "store-a", plan.id, "again");
    expect(next.membership.id).not.toBe(membership.id);
    expect(await submit()).toEqual(first);
    const { contracts } = await f.service.withdrawals(alice, "store-a");
    expect(contracts.map(item => item.receipt)).toEqual([null, first]);
    expect(contracts.map(item => item.previous)).toEqual([false, true]);
    expect(await f.service.withdrawalNotices(admin, "store-a")).toHaveLength(1);
  });

  it.each([false, true])("non archivia pagamenti iniziali abbandonati, rinnovo %s", async recurring => {
    const f = fixture();
    const plan = await f.published({ ...offer, recurring });
    const first = await f.service.purchase(alice, "store-a", plan.id, "attempt");
    f.setRemote({ reference: "provider-1", status: "expired", startsAt: recurring ? "2026-12-04T12:00:00Z" : null,
      endsAt: recurring ? "2027-01-04T12:00:00Z" : null, cancelAtPeriodEnd: true, initialPaymentAbandoned: true });
    await f.service.reconcile(alice, "store-a", first.membership.id);
    expect((await f.service.withdrawals(alice, "store-a")).contracts).toEqual([]);
    f.activate();
    await f.service.purchase(alice, "store-a", plan.id, "paid");
    await expect(f.service.withdraw(alice, "store-a", first.membership.id, command)).rejects.toMatchObject({ code: "not_found" });
    expect((await f.service.withdrawals(alice, "store-a")).contracts).toHaveLength(1);
  });

  it("un successivo pending non oscura il contratto acquisito né la dichiarazione", async () => {
    const f = fixture();
    f.activate();
    const plan = await f.published();
    const { membership: { id } } = await f.service.purchase(alice, "store-a", plan.id, "purchase");
    f.setRemote({ reference: "provider-1", status: "pending", startsAt: null, endsAt: null, cancelAtPeriodEnd: false });
    await f.service.reconcile(alice, "store-a", id);
    const receipt = await f.service.withdraw(alice, "store-a", id, command);
    await f.service.reconcile(alice, "store-a", id);
    expect(await f.service.withdraw(alice, "store-a", id, command)).toEqual(receipt);
    expect((await f.service.withdrawals(alice, "store-a")).contracts[0]?.receipt).toEqual(receipt);
    expect(await f.service.withdrawalNotices(admin, "store-a")).toEqual([{ ...receipt, customerId: alice.id }]);
  });

  it("esclude il pending iniziale, conserva i contratti scaduti e isola account, sede e operatore", async () => {
    const f = fixture();
    const plan = await f.published();
    const { membership: { id } } = await f.service.purchase(alice, "store-a", plan.id, "purchase");
    await expect(f.service.withdraw(alice, "store-a", id, command)).rejects.toMatchObject({ code: "not_found" });
    f.setRemote({ reference: "provider-1", status: "expired", startsAt: "2025-01-01T12:00:00Z", endsAt: "2025-02-01T12:00:00Z", cancelAtPeriodEnd: true });
    await f.service.reconcile(alice, "store-a", id);
    await expect(f.service.withdraw(null, "store-a", id, command)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(f.service.withdraw(bob, "store-a", id, command)).rejects.toMatchObject({ code: "not_found" });
    await expect(f.service.withdraw(alice, "store-b", id, command)).rejects.toMatchObject({ code: "not_found" });
    await expect(f.service.withdraw(alice, "store-a", id, { ...command, expectedActorId: bob.id })).rejects.toMatchObject({ code: "forbidden" });
    for (const name of ["", " ", "nome\nora", "a".repeat(151)]) {
      await expect(f.service.withdraw(alice, "store-a", id, { ...command, name })).rejects.toMatchObject({ code: "invalid_input" });
    }
    expect(await f.service.withdrawalNotices(admin, "store-a")).toEqual([]);
    await f.service.purchase(alice, "store-a", plan.id, "next");
    await f.service.withdraw(alice, "store-a", id, command);
    expect(await f.service.withdrawalStores(alice)).toEqual(["store-a"]);
    expect(await f.service.withdrawalStores(alice, "store-b")).toEqual([]);
    expect(await f.service.withdrawalStores(bob)).toEqual([]);
    expect(await f.service.withdrawals(bob, "store-a")).toMatchObject({ contracts: [], storeName: "" });
    expect((await f.service.withdrawals(alice, "store-b")).contracts).toEqual([]);
    await expect(f.service.withdrawalNotices(alice, "store-a")).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.withdrawalNotices(admin, "store-b")).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("piani cliente: contratto indipendente", () => {
  it("mantiene private le bozze e pubblica solo con permesso e revisione corrente", async () => {
    const f = fixture();
    const draft = await f.service.savePlan(admin, "store-a", offer);
    expect(await f.service.plans(alice, "store-a")).toEqual([]);
    await expect(f.service.publish(admin, "store-a", draft.id, draft.revision + 1)).rejects.toMatchObject({ code: "revision_conflict" });
    await expect(f.service.savePlan(alice, "store-a", offer)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.savePlan(admin, "store-b", offer)).rejects.toMatchObject({ code: "forbidden" });
    const plan = await f.service.publish(admin, "store-a", draft.id, draft.revision);
    expect(plan.published).toBe(true);
    expect(await f.service.plans(alice, "store-a")).toEqual([plan]);
    expect(await f.service.plans(alice, "store-b")).toEqual([]);
  });

  it("nega acquisto ospite e offerte non pubblicate senza chiamare Stripe", async () => {
    const f = fixture();
    const draft = await f.service.savePlan(admin, "store-a", offer);
    await expect(f.service.purchase(null, "store-a", draft.id, "buy-1")).rejects.toMatchObject({ code: "unauthorized" });
    await expect(f.service.purchase(alice, "store-a", draft.id, "buy-2")).rejects.toThrow();
    expect(f.provider.create).not.toHaveBeenCalled();
    expect(await f.service.current(alice, "store-a")).toBeNull();
  });

  it("conserva il tentativo pending e il secret resta soltanto nella risposta effimera", async () => {
    const f = fixture();
    const plan = await f.published();
    const first = await f.service.purchase(alice, "store-a", plan.id, "buy-1");
    expect(first.membership.status).toBe("pending");
    expect(first.clientSecret).toBe("secret-transient-only");
    const replay = await f.service.purchase(alice, "store-a", plan.id, "buy-1");
    expect(replay.membership.id).toBe(first.membership.id);
    expect(JSON.stringify(f.dump())).not.toContain("secret-transient-only");
    expect((await f.service.memberships(admin, "store-a"))).toHaveLength(1);
    expect(await f.service.current(bob, "store-a")).toBeNull();
  });

  it("attiva il beneficio solo dopo riconciliazione del pagamento e non permette ad altri di riconciliarlo", async () => {
    const f = fixture(); const plan = await f.published();
    const pending = await f.service.purchase(alice, "store-a", plan.id, "buy-1");
    await expect(f.service.reconcile(bob, "store-a", pending.membership.id)).rejects.toThrow();
    f.activate();
    const paid = await f.service.reconcile(alice, "store-a", pending.membership.id);
    expect(paid.membership).toMatchObject({ status: "active", startsAt: "2026-12-04T12:00:00Z", endsAt: "2027-01-04T12:00:00Z", usedOrders: 0, heldOrders: 0 });
    expect(await f.service.current(alice, "store-a")).toMatchObject({ id: pending.membership.id, status: "active" });
  });

  it("impedisce due acquisti concorrenti nella stessa sede anche con requestId diversi", async () => {
    const f = fixture(); const plan = await f.published();
    const results = await Promise.allSettled([
      f.service.purchase(alice, "store-a", plan.id, "buy-1"),
      f.service.purchase(alice, "store-a", plan.id, "buy-2")
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await f.service.memberships(admin, "store-a")).toHaveLength(1);
  });

  it("riprende un acquisto con risposta incerta senza generare una seconda membership", async () => {
    const f = fixture(); const plan = await f.published();
    f.loseCreateResponse();
    await expect(f.service.purchase(alice, "store-a", plan.id, "buy-1")).rejects.toThrow();
    const recovered = await f.service.purchase(alice, "store-a", plan.id, "buy-1");
    expect(recovered.membership.status).toBe("pending");
    expect(await f.service.memberships(admin, "store-a")).toHaveLength(1);
    const create = vi.mocked(f.provider.create).mock.calls;
    expect(new Set(create.map(([input]) => input.membershipId)).size).toBe(1);
    expect(new Set(create.map(([input]) => input.requestId)).size).toBe(1);
  });

  it("conserva le condizioni acquistate dopo la modifica e ripubblicazione dell'offerta", async () => {
    const f = fixture(); const plan = await f.published();
    const pending = await f.service.purchase(alice, "store-a", plan.id, "buy-1");
    f.activate(); await f.service.reconcile(alice, "store-a", pending.membership.id);
    const update = await f.service.savePlan(admin, "store-a", { ...offer, id: plan.id, revision: plan.revision, priceCents: 2500, value: 2000 });
    await f.service.publish(admin, "store-a", update.id, update.revision);
    expect((await f.service.current(alice, "store-a"))?.plan).toMatchObject({ priceCents: 1500, value: 1000 });
    expect((await f.service.plans(bob, "store-a"))[0]).toMatchObject({ priceCents: 2500, value: 2000 });
  });

  it("disdice il rinnovo conservando i benefici pagati e conferma la sospensione per rinnovo non pagato", async () => {
    const f = fixture(); const plan = await f.published();
    const pending = await f.service.purchase(alice, "store-a", plan.id, "buy-1"); f.activate();
    await f.service.reconcile(alice, "store-a", pending.membership.id);
    const cancelled = await f.service.cancelRenewal(alice, "store-a", pending.membership.id, "cancel-1");
    expect(cancelled).toMatchObject({ status: "active", cancelAtPeriodEnd: true, endsAt: "2027-01-04T12:00:00Z" });
    f.setRemote({ reference: "provider-1", status: "past_due", startsAt: "2026-12-04T12:00:00Z", endsAt: "2027-01-04T12:00:00Z", cancelAtPeriodEnd: false });
    expect((await f.service.reconcile(alice, "store-a", pending.membership.id)).membership.status).toBe("past_due");
  });

  it("revoca il piano soltanto dopo rimborso confermato e non consente al cliente di rimborsarsi", async () => {
    const f = fixture(); const plan = await f.published();
    const pending = await f.service.purchase(alice, "store-a", plan.id, "buy-1"); f.activate();
    await f.service.reconcile(alice, "store-a", pending.membership.id);
    await expect(f.service.refund(alice, "store-a", pending.membership.id, "refund-1")).rejects.toMatchObject({ code: "forbidden" });
    const before = f.dump().orders;
    expect((await f.service.refund(admin, "store-a", pending.membership.id, "refund-1")).status).toBe("active");
    f.setRemote({ reference: "provider-1", status: "refunded", startsAt: "2026-12-04T12:00:00Z", endsAt: "2027-01-04T12:00:00Z", cancelAtPeriodEnd: true });
    expect((await f.service.refund(admin, "store-a", pending.membership.id, "refund-1")).status).toBe("refunded");
    expect(f.dump().orders).toEqual(before);
  });

  it("rifiuta offerte economicamente invalide senza salvarle", async () => {
    const f = fixture();
    for (const invalid of [{ priceCents: 0 }, { months: 0 }, { months: 37 }, { kind: "percent" as const, value: 10001 }, { orderLimit: 0 }]) {
      await expect(f.service.savePlan(admin, "store-a", { ...offer, ...invalid })).rejects.toMatchObject({ code: "invalid_input" });
    }
    expect(await f.service.plans(admin, "store-a", true)).toEqual([]);
  });
});
