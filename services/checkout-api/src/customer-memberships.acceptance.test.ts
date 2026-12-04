// @vitest-environment node
// Independent acceptance tests: approved requirements/public contracts only.
import { describe, expect, it, vi } from "vitest";
import type { CustomerPlanInput, IndividualActor } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createCustomerMembershipService, type MembershipProvider, type MembershipProviderState } from "./customer-memberships";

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
  return { service, provider, published, activate, dump: () => structuredClone(state), setRemote: (value: MembershipProviderState) => { remote = value; }, loseCreateResponse: () => { createUncertain = true; } };
}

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
