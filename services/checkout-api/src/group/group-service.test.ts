// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { IndividualActor, IndividualLine, IndividualStore, GroupCheckout, GroupSnapshot } from "@pizzaos/domain";
import type { OrderingPayments, OrderingRepository, OrderingState, ProviderPayment } from "../ordering-contract";
import { createOrderingService } from "../ordering-service";
import { createGroupOrderingService } from "./group-service";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const other: IndividualActor = { id: "other", name: "Altro", email: "other@example.test" };
const host = { actor: alice };
const guest = { actor: null };
const line: IndividualLine = { productId: "pizza", quantity: 1, optionIds: [], notes: "Ben cotta" };
const fulfillment = { mode: "pickup" as const, slotId: "evening", notes: "Ritiro insieme" };

function fixture(customerDocuments?: import("../ordering-contract").OrderingServiceOptions["customerDocuments"]) {
  let time = new Date("2026-11-05T16:00:00Z");
  let serial = 0;
  const store: IndividualStore = {
    id: "store", name: "Sede centro", latitude: 45, longitude: 9, acceptingOrders: true,
    deliveryBands: [{ upToKm: 10, feeCents: 200, minimumCents: 0 }],
    ingredients: [{ id: "dough", name: "Impasto", stock: 100 }],
    products: [{ id: "pizza", name: "Pizza", description: "Pomodoro", priceCents: 800, available: true,
      allergens: ["glutine"], ingredients: { dough: 1 }, options: [{ id: "olive", name: "Olive", priceCents: 100, ingredients: {} }] }],
    slots: [{ id: "evening", startsAt: "2026-11-05T19:00:00Z", capacity: 20 }]
  };
  let state: OrderingState = { stores: { store }, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  let queue = Promise.resolve();
  const repository: OrderingRepository = {
    transact<T>(work: (draft: OrderingState) => T | Promise<T>): Promise<T> {
      const result = queue.then(async () => {
        const draft = structuredClone(state);
        const value = await work(draft);
        state = structuredClone(draft);
        return structuredClone(value);
      });
      queue = result.then(() => undefined, () => undefined);
      return result;
    }
  };
  const intents = new Map<string, ProviderPayment>();
  let uncertain = false;
  const payments: OrderingPayments = {
    create: vi.fn(async ({ key }) => {
      let intent = intents.get(key);
      if (!intent) { intent = { id: `pi-${intents.size + 1}`, status: "requires_action", clientSecret: "transient-secret" }; intents.set(key, intent); }
      if (uncertain) throw new Error("Risposta provider persa dopo commit");
      return intent;
    }),
    read: vi.fn(async (id) => { const value = [...intents.values()].find((p) => p.id === id); if (!value) throw new Error("Intent sconosciuto"); return value; }),
    cancel: vi.fn(async (id) => ({ id, status: "cancelled" as const })),
    refund: vi.fn(async () => ({ id: "refund", status: "succeeded" as const })),
    readRefund: vi.fn(async () => ({ id: "refund", status: "succeeded" as const }))
  };
  const options = { customerDocuments, repository, payments, superadminEmails: [], now: () => time, id: () => `id-${++serial}` };
  let ordering = createOrderingService(options);
  const makeGroups = () => createGroupOrderingService({ repository, ordering, payments, now: () => time, id: () => `id-${++serial}`, token: () => `secret-${++serial}` });
  let groups = makeGroups();
  return {
    repository, payments, intents,
    get groups() { return groups; }, get ordering() { return ordering; },
    setTime(value: string) { time = new Date(value); }, uncertain(value: boolean) { uncertain = value; },
    restart() { ordering = createOrderingService(options); groups = makeGroups(); },
    async snapshot() { return repository.transact((draft) => structuredClone(draft)); },
    async create() { return groups.create(host, { storeId: "store", lines: [], idempotencyKey: `create-${++serial}` }); },
    async prepared() {
      let group = await this.create();
      group = await groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [line] });
      group = await groups.close(host, group.id, { revision: group.revision });
      const quoted = await groups.quote(host, group.id, { revision: group.revision, fulfillment });
      const checkout: GroupCheckout = { revision: group.revision, fingerprint: quoted.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: "group-attempt" };
      return { group, checkout };
    }
  };
}

async function joinGuest(f: ReturnType<typeof fixture>, group: GroupSnapshot, name: string) {
  const access = { actor: null, capability: `${name}-cookie` };
  const joined = await f.groups.join(access, group.id, { inviteToken: group.inviteToken! });
  return f.groups.rename(access, group.id, { name, revision: joined.revision });
}

describe("group collection authorization and lifecycle", () => {
  it("checks the host before freezing a new group but recovers an existing order after a change", async () => {
    let accepted = false;
    const f = fixture({ read: async id => ({ termsVersion: "2", privacyVersion: "1", registration: false,
      termsAccepted: id !== alice.id || accepted, privacyRead: true }) });
    const { group, checkout } = await f.prepared();
    const before = await f.snapshot();
    await expect(f.groups.checkout(host, group.id, checkout)).rejects.toMatchObject({ code: "documents_required" });
    expect(await f.snapshot()).toEqual(before);
    expect(f.payments.create).not.toHaveBeenCalled();
    accepted = true;
    const result = await f.groups.checkout(host, group.id, checkout);
    accepted = false;
    expect((await f.groups.recover(host, group.id)).order.id).toBe(result.order.id);
    expect(Object.keys((await f.snapshot()).orders)).toEqual([result.order.id]);
  });

  it("requires the payer's own evidence only for a new share", async () => {
    let read = false;
    const f = fixture({ read: async () => ({ termsVersion: "1", privacyVersion: "2", registration: false,
      termsAccepted: true, privacyRead: read }) });
    let group = await f.create();
    group = await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [line] });
    const input = { revision: group.revision, idempotencyKey: "share" };
    await expect(f.groups.payShare(host, group.id, input)).rejects.toMatchObject({ code: "documents_required" });
    expect(f.payments.create).not.toHaveBeenCalled();
    read = true;
    const result = await f.groups.payShare(host, group.id, input);
    read = false;
    expect((await f.groups.payShare(host, group.id, input)).payment.id).toBe(result.payment.id);
    expect(f.intents.size).toBe(1);
  });

  it("returns structured missing-group errors through a cloning repository and rejects inherited IDs", async () => {
    const f = fixture();
    await expect(f.groups.read(host, "missing-group")).rejects.toMatchObject({ code: "not_found", statusCode: 404 });
    await expect(f.groups.read(host, "toString")).rejects.toHaveProperty("statusCode", expect.any(Number));
    await expect(f.groups.read(host, "__proto__")).rejects.toHaveProperty("statusCode", expect.any(Number));
  });
  it("permits guest creation and collects without stock, slot, order or payment reservations", async () => {
    const f = fixture();
    const anonymous = await f.groups.create({ actor: null, capability: "anonymous-host" }, { storeId: "store", lines: [], idempotencyKey: "anonymous" });
    expect(anonymous.role).toBe("host");
    expect(anonymous.participants[0].name.trim()).not.toBe("");
    await expect(f.groups.create(host, { storeId: "missing", lines: [], idempotencyKey: "missing" })).rejects.toMatchObject({ code: "not_found" });
    const before = await f.snapshot();
    const group = await f.create();
    expect(group).toMatchObject({ status: "open", role: "host", storeId: "store", participants: [{ name: "Alice", host: true, lines: [] }] });
    expect(group.inviteToken).toBeTruthy();
    await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [{ ...line, quantity: 100 }] });
    const after = await f.snapshot();
    expect(after.stores).toEqual(before.stores); expect(after.orders).toEqual({}); expect(after.idempotency).toEqual({});
    expect(f.payments.create).not.toHaveBeenCalled();
  });

  it("issues distinct guest capabilities, preserves identity after restart and minimizes visitor data", async () => {
    const f = fixture(); const group = await f.create();
    const marco = await joinGuest(f, group, "Marco");
    const giulia = await joinGuest(f, group, "Giulia");
    expect(marco.participantId).not.toBe(giulia.participantId);
    const again = await f.groups.join({ actor: null, capability: "Marco-cookie" }, group.id, { inviteToken: group.inviteToken! });
    expect(again.participantId).toBe(marco.participantId); expect(again.participants).toHaveLength(3);
    f.restart();
    expect((await f.groups.read({ actor: null, capability: "Marco-cookie" }, group.id)).participantId).toBe(marco.participantId);
    const visitor = await f.groups.read(guest, group.id, group.inviteToken);
    expect(visitor).toMatchObject({ role: "visitor", participantId: null });
    expect(JSON.stringify(visitor)).not.toMatch(/secret-|alice@example|customerId|clientSecret|providerIntent|capability|address|phone/);
    expect((await f.groups.read(host, group.id)).inviteToken).toBe(group.inviteToken);
  });

  it("enforces personal ownership, invite-only access and group-scoped capabilities", async () => {
    const f = fixture(); const group = await f.create();
    const marco = await joinGuest(f, group, "Marco");
    const giulia = await joinGuest(f, group, "Giulia");
    const input = { participantId: marco.participantId!, revision: giulia.revision, lines: [line] };
    for (const access of [{ actor: null, capability: "Giulia-cookie" }, { actor: null, capability: group.inviteToken }, { actor: other }]) {
      await expect(f.groups.replaceLines(access, group.id, input)).rejects.toMatchObject({ code: "forbidden", statusCode: 403 });
    }
    const second = await f.groups.create({ actor: other }, { storeId: "store", lines: [], idempotencyKey: "second-owner" });
    await expect(f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, second.id, { ...input, revision: second.revision, participantId: second.participantId! })).rejects.toMatchObject({ code: "forbidden" });
    const updated = await f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { ...input, lines: [{ ...line, quantity: 2 }] });
    const finished = await f.groups.replaceLines({ actor: null, capability: "Giulia-cookie" }, group.id, { participantId: giulia.participantId!, revision: updated.revision, lines: [line] });
    expect(finished.participants.find((p) => p.id === marco.participantId)?.lines[0].quantity).toBe(2);
    expect(finished.participants.find((p) => p.id === giulia.participantId)?.lines[0].quantity).toBe(1);
  });

  it("serializes concurrent writers from the same revision with exactly one conflict", async () => {
    const f = fixture(); const group = await f.create();
    const results = await Promise.allSettled([1, 2].map((quantity) => f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [{ ...line, quantity }] })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toMatchObject({ code: "revision_conflict", statusCode: 409 });
    const winner = results.find((r) => r.status === "fulfilled");
    expect((await f.groups.read(host, group.id)).participants).toEqual(winner?.status === "fulfilled" ? winner.value.participants : []);
  });

  it.each([0, -1, 101, 1.5, Number.MAX_SAFE_INTEGER, Infinity, NaN])("rejects hostile quantity %s atomically", async (quantity) => {
    const f = fixture(); const group = await f.create();
    await expect(f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [{ ...line, quantity }] })).rejects.toMatchObject({ code: "invalid_input", statusCode: 400 });
    expect(await f.groups.read(host, group.id)).toEqual(group);
  });

  it("rejects excessive rows and blank or oversized names without mutation", async () => {
    const f = fixture(); const group = await f.create();
    for (const name of ["", "   ", "x".repeat(10000)]) await expect(f.groups.rename(host, group.id, { revision: group.revision, name })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: Array.from({ length: 101 }, () => ({ ...line })) })).rejects.toMatchObject({ code: "invalid_input" });
    expect((await f.groups.read(host, group.id)).participants).toHaveLength(1);
  });

  it("enforces the hundred-row limit across all people rather than separately per participant", async () => {
    const f = fixture(); let group = await f.create();
    const person = await joinGuest(f, group, "Marco");
    group = await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: person.revision, lines: Array.from({ length: 60 }, () => ({ ...line })) });
    await expect(f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { participantId: person.participantId!, revision: group.revision, lines: Array.from({ length: 41 }, () => ({ ...line })) })).rejects.toMatchObject({ code: "invalid_input" });
    expect((await f.groups.read(host, group.id)).revision).toBe(group.revision);
    group = await f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { participantId: person.participantId!, revision: group.revision, lines: Array.from({ length: 40 }, () => ({ ...line })) });
    expect(group.participants.flatMap((person) => person.lines)).toHaveLength(100);
  });

  it("keeps accepting guest choices and joins after long inactivity and a worker tick", async () => {
    const f = fixture(); const group = await f.create();
    const person = await joinGuest(f, group, "Marco");
    f.setTime("2027-11-05T17:00:00.000Z");
    await f.groups.tick();
    const updated = await f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { participantId: person.participantId!, revision: person.revision, lines: [line] });
    const joined = await f.groups.join({ actor: null, capability: "late-cookie" }, group.id, { inviteToken: group.inviteToken! });
    expect(joined.status).toBe("open");
    expect(joined.revision).toBe(updated.revision + 1);
    expect(joined.participants).toHaveLength(3);
    expect(joined.participants.find(participant => participant.id === person.participantId)?.lines).toEqual([line]);
  });

  it("preserves the open group revision on repeated reads and worker ticks without checkout", async () => {
    const f = fixture(); const group = await f.create();
    const person = await joinGuest(f, group, "Marco");
    f.setTime("2027-11-05T17:00:00.000Z");
    const open = await f.groups.read(host, group.id);
    expect(open).toMatchObject({ status: "open", revision: person.revision });
    await f.groups.tick(); await f.groups.tick();
    expect((await f.groups.read(host, group.id)).revision).toBe(open.revision);
    expect((await f.snapshot()).orders).toEqual({}); expect((await f.snapshot()).stores.store.ingredients[0].stock).toBe(100); expect(f.payments.create).not.toHaveBeenCalled();
    expect(open).not.toHaveProperty("deadline");
  });

  it("allows host correction after closing and immediately revokes a removed capability", async () => {
    const f = fixture(); let group = await f.create();
    const person = await joinGuest(f, group, "Marco");
    await expect(f.groups.close({ actor: null, capability: "Marco-cookie" }, group.id, { revision: person.revision })).rejects.toHaveProperty("statusCode", expect.any(Number));
    group = await f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { participantId: person.participantId!, revision: person.revision, lines: [line] });
    group = await f.groups.close(host, group.id, { revision: group.revision });
    group = await f.groups.replaceLines(host, group.id, { participantId: person.participantId!, revision: group.revision, lines: [] });
    expect(group.status).toBe("closed");
    await expect(f.groups.removeParticipant(host, group.id, { participantId: group.participantId!, revision: group.revision })).rejects.toHaveProperty("statusCode", expect.any(Number));
    group = await f.groups.removeParticipant(host, group.id, { participantId: person.participantId!, revision: group.revision });
    await expect(f.groups.read({ actor: null, capability: "Marco-cookie" }, group.id)).rejects.toMatchObject({ code: "forbidden" });
    expect((await f.groups.read({ actor: null, capability: "Marco-cookie" }, group.id, group.inviteToken)).role).toBe("visitor");
    await expect(f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { participantId: person.participantId!, revision: group.revision, lines: [line] })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("group canonical quote and durable checkout", () => {
  it("recovers a committed canonical handoff before development cleanup and preserves the submitted order", async () => {
    const f = fixture(); const { group, checkout } = await f.prepared();
    const canonical = f.ordering.group;
    if (!canonical) throw new Error("Canonical group ordering unavailable");
    const send = canonical.checkout.bind(canonical);
    vi.spyOn(canonical, "checkout").mockImplementationOnce(async (...args) => { await send(...args); throw new Error("Risposta persa prima della sincronizzazione gruppo"); });
    await expect(f.groups.checkout(host, group.id, checkout)).rejects.toThrow("Risposta persa");
    const committed = Object.values((await f.snapshot()).orders)[0];
    expect(committed.submittedAt).toBeTruthy();
    const report = await f.groups.cleanupDevelopment({ environment: "test", apply: true });
    expect(report.groups).toEqual([expect.objectContaining({ id: group.id, outcome: "submitted", status: "submitted" })]);
    expect((await f.snapshot()).orders[committed.id]).toMatchObject({ id: committed.id, cart: committed.cart, quote: committed.quote,
      payment: committed.payment, status: committed.status, submittedAt: committed.submittedAt, reservationReleased: false });
    expect(f.payments.refund).not.toHaveBeenCalled();
  });

  it("keeps development dry run side-effect free and refuses other environments", async () => {
    const f = fixture(); await f.create();
    await f.groups.create({ actor: other }, { storeId: "store", lines: [line], idempotencyKey: "second-identity" });
    const before = await f.snapshot();
    await expect(f.groups.cleanupDevelopment({ environment: "production", apply: true })).rejects.toMatchObject({ code: "forbidden" });
    const dryRun = await f.groups.cleanupDevelopment({ environment: "test", apply: false });
    expect(dryRun.applied).toBe(false); expect(dryRun.groups.map(group => group.outcome)).toEqual(["would_cancel", "would_cancel"]);
    expect(await f.snapshot()).toEqual(before); expect(f.payments.refund).not.toHaveBeenCalled();
    const applied = await f.groups.cleanupDevelopment({ environment: "test", apply: true });
    expect(applied.groups.every(group => group.outcome === "cancelled")).toBe(true);
    expect((await f.groups.context(host, "store")).activeId).toBeNull();
    expect((await f.groups.context({ actor: other }, "store")).activeId).toBeNull();
  });

  it("cancels financially empty development groups without consulting a payment provider", async () => {
    const f = fixture(); const group = await f.create();
    const report = await f.groups.cleanupDevelopment({ environment: "test", apply: true, unpaidOnly: true });
    expect(report.groups).toEqual([expect.objectContaining({ id: group.id, status: "cancelled", outcome: "cancelled" })]);
    for (const operation of [f.payments.create, f.payments.read, f.payments.cancel, f.payments.refund, f.payments.readRefund]) expect(operation).not.toHaveBeenCalled();
  });

  it("blocks financially unsettled development groups without reading, cancelling or refunding a payment", async () => {
    const f = fixture(); const group = await f.create();
    const composed = await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [line] });
    await f.groups.payShare(host, group.id, { revision: composed.revision, idempotencyKey: "pending-cleanup" });
    const before = await f.snapshot();
    const report = await f.groups.cleanupDevelopment({ environment: "test", apply: true, unpaidOnly: true });
    expect(report.groups).toEqual([expect.objectContaining({ id: group.id, status: "open", outcome: "blocked" })]);
    expect(await f.snapshot()).toEqual(before);
    expect(f.payments.create).toHaveBeenCalledTimes(1);
    for (const operation of [f.payments.read, f.payments.cancel, f.payments.refund, f.payments.readRefund]) expect(operation).not.toHaveBeenCalled();
  });

  it("binds a guest participation when payment is requested directly after account access", async () => {
    const f = fixture(); const capability = "anonymous-host-browser";
    const group = await f.groups.create({ actor: null, capability }, { storeId: "store", lines: [line], idempotencyKey: "anonymous-create" });
    const payment = await f.groups.payShare({ actor: other, capability }, group.id, { revision: group.revision, idempotencyKey: "direct-account-payment" });
    expect(payment.group.participants[0].name).toBe(other.name);
    f.restart();
    const recovered = await f.groups.context({ actor: other }, "store");
    expect(recovered.activeId).toBe(group.id); expect(recovered.groups[0].role).toBe("host");
  });

  it("appends a confirmed transfer only once and never resurrects it after departure", async () => {
    const f = fixture(); const group = await f.create(); const access = { actor: other, capability: "transfer-browser" };
    const joined = await f.groups.join(access, group.id, { inviteToken: group.inviteToken!, lines: [line], idempotencyKey: "join-transfer" });
    const input = { revision: joined.revision, lines: [{ ...line, quantity: 2 }], idempotencyKey: "confirmed-transfer" };
    const transferred = await f.groups.transfer(access, group.id, input);
    expect(transferred.participants.find(person => person.id === joined.participantId)?.lines.map(item => item.quantity)).toEqual([1, 2]);
    const changed = await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: transferred.revision, lines: [line] });
    expect((await f.groups.transfer(access, group.id, input)).revision).toBe(changed.revision);
    await expect(f.groups.transfer(access, group.id, { ...input, lines: [line] })).rejects.toMatchObject({ code: "idempotency_conflict" });
    await f.groups.leave(access, group.id, { revision: changed.revision, idempotencyKey: "leave-transfer" });
    await expect(f.groups.transfer(access, group.id, input)).rejects.toMatchObject({ code: "invalid_transition" });
    expect((await f.groups.read(host, group.id)).participants).toHaveLength(1);
  });

  it("isolates group checkout from a customer-chosen canonical idempotency key", async () => {
    const f = fixture(); let group = await f.create();
    const cart = { storeId: "store", ...fulfillment, lines: [{ ...line, notes: "Ordine individuale" }] };
    const individualQuote = await f.ordering.quote(cart);
    await expect(f.ordering.checkout(alice, { cart, fingerprint: individualQuote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: `group:${group.id}` })).rejects.toMatchObject({ code: "group_conflict" });
    const individual = await f.ordering.checkout(other, { cart, fingerprint: individualQuote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: `group:${group.id}` });
    const stillCollecting = await f.groups.read(host, group.id);
    expect(stillCollecting.status).toBe("open"); expect(stillCollecting.orderId).toBeUndefined();
    group = await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: stillCollecting.revision, lines: [{ ...line, quantity: 2 }] });
    group = await f.groups.close(host, group.id, { revision: group.revision });
    const quote = await f.groups.quote(host, group.id, { revision: group.revision, fulfillment });
    const result = await f.groups.checkout(host, group.id, { revision: group.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "group-public-request" });
    expect(result.order.id).not.toBe(individual.order.id);
    expect(result.order.cart.lines).toMatchObject([{ quantity: 2, notes: "Per Alice · Ben cotta" }]);
    expect(await f.ordering.orders(alice)).toHaveLength(1);
    expect(await f.ordering.orders(other)).toHaveLength(1);
  });

  it("requires a nonempty group and host for quote", async () => {
    const f = fixture(); let group = await f.create();
    await expect(f.groups.quote(host, group.id, { revision: group.revision, fulfillment })).rejects.toMatchObject({ code: "invalid_input" });
    group = await f.groups.close(host, group.id, { revision: group.revision });
    await expect(f.groups.quote(host, group.id, { revision: group.revision, fulfillment })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(f.groups.quote({ actor: other }, group.id, { revision: group.revision, fulfillment })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("retains attributed duplicate products and personal notes in one host cash order", async () => {
    const f = fixture(); let group = await f.create();
    const person = await joinGuest(f, group, "Marco");
    group = await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: person.revision, lines: [line] });
    group = await f.groups.replaceLines({ actor: null, capability: "Marco-cookie" }, group.id, { participantId: person.participantId!, revision: group.revision, lines: [{ ...line, quantity: 2, notes: "Tagliata" }] });
    group = await f.groups.close(host, group.id, { revision: group.revision });
    const q = await f.groups.quote(host, group.id, { revision: group.revision, fulfillment });
    expect(q.quote.totalCents).toBe(2400); expect(q.quote.lines.map((row) => row.notes)).toEqual(["Per Alice · Ben cotta", "Per Marco · Tagliata"]);
    const result = await f.groups.checkout(host, group.id, { revision: group.revision, fingerprint: q.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: "attributed" });
    expect(result.order).toMatchObject({ customerId: alice.id, status: "awaiting_acceptance", payment: "cash_due", contact: { name: "Alice", email: alice.email, phone: "+393331234567" } });
    expect(result.order.cart.lines.map((row) => row.notes)).toEqual(["Per Alice · Ben cotta", "Per Marco · Tagliata"]);
    expect(Object.keys((await f.snapshot()).orders)).toHaveLength(1); expect(f.payments.create).not.toHaveBeenCalled();
    const visitor = await f.groups.read(guest, group.id, group.inviteToken); expect(visitor.status).toBe("submitted");
    expect(JSON.stringify(visitor)).not.toMatch(/alice@example|customerId|clientSecret|phone|contact/);
    await expect(f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: (await f.groups.read(host, group.id)).revision, lines: [] })).rejects.toMatchObject({ statusCode: 409 });
  });

  it.each(["product_unavailable", "inventory_changed", "slot_unavailable"])("propagates canonical %s and allows host correction", async (code) => {
    const f = fixture(); const { group } = await f.prepared();
    await f.repository.transact((state) => {
      if (code === "product_unavailable") state.stores.store.products[0].available = false;
      if (code === "inventory_changed") state.stores.store.ingredients[0].stock = 0;
      if (code === "slot_unavailable") state.stores.store.slots[0].capacity = 0;
    });
    await expect(f.groups.quote(host, group.id, { revision: group.revision, fulfillment })).rejects.toMatchObject({ code, statusCode: 409 });
    expect((await f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: group.revision, lines: [] })).status).toBe("closed");
    expect(Object.keys((await f.snapshot()).orders)).toHaveLength(0);
  });

  it("requires a fresh quote after the guaranteed price expires and after revision or fulfillment changes", async () => {
    const f = fixture(); const { group, checkout } = await f.prepared();
    await f.repository.transact((state) => { state.stores.store.products[0].priceCents = 900; });
    expect((await f.groups.quote(host, group.id, { revision: group.revision, fulfillment })).quote.totalCents).toBe(800);
    f.setTime("2026-11-05T16:15:00.000Z");
    await expect(f.groups.checkout(host, group.id, checkout)).rejects.toMatchObject({ code: "price_changed" });
    const expired = await f.groups.read(host, group.id);
    const current = await f.groups.prices(host, group.id, { action: "renew", revision: expired.prices!.revision });
    const refreshed = await f.groups.quote(host, group.id, { revision: current.revision, fulfillment }); expect(refreshed.quote.totalCents).toBe(900);
    const changed = await f.groups.replaceLines(host, group.id, { participantId: current.participantId!, revision: current.revision, lines: [{ ...line, quantity: 2 }] });
    await expect(f.groups.checkout(host, group.id, { ...checkout, revision: current.revision, fingerprint: refreshed.quote.fingerprint })).rejects.toMatchObject({ code: "revision_conflict" });
    const q = await f.groups.quote(host, group.id, { revision: changed.revision, fulfillment });
    await expect(f.groups.checkout(host, group.id, { ...checkout, revision: changed.revision, fingerprint: q.quote.fingerprint, fulfillment: { ...fulfillment, notes: "Diverso" } })).rejects.toMatchObject({ code: "price_changed" });
    expect(Object.keys((await f.snapshot()).orders)).toHaveLength(0);
  });

  it("returns one order and one provider intent for concurrent identical retries and restart", async () => {
    const f = fixture(); const { group, checkout } = await f.prepared(); const input = { ...checkout, method: "card" as const };
    const results = await Promise.all([f.groups.checkout(host, group.id, input), f.groups.checkout(host, group.id, input)]);
    expect(results[0].order.id).toBe(results[1].order.id); expect(f.intents.size).toBe(1); expect(Object.keys((await f.snapshot()).orders)).toHaveLength(1);
    expect((await f.ordering.quote({ storeId: "store", ...fulfillment, lines: [{ ...line, quantity: 99 }] })).totalCents).toBe(79200);
    await expect(f.ordering.quote({ storeId: "store", ...fulfillment, lines: [{ ...line, quantity: 100 }] })).rejects.toMatchObject({ code: "inventory_changed" });
    f.restart();
    expect((await f.groups.checkout(host, group.id, input)).order.id).toBe(results[0].order.id);
    expect((await f.groups.recover(host, group.id)).order.id).toBe(results[0].order.id); expect(f.intents.size).toBe(1);
    expect(await f.ordering.orders(alice)).toHaveLength(1);
  });

  it("freezes the original request after uncertain provider response and recovers after restart", async () => {
    const f = fixture(); const { group, checkout } = await f.prepared(); const input = { ...checkout, method: "card" as const };
    f.uncertain(true);
    const unresolved = await f.groups.checkout(host, group.id, input);
    expect(unresolved.order).toMatchObject({ status: "pending_payment", payment: "processing" }); expect(f.intents.size).toBe(1);
    f.restart(); const pending = await f.groups.read(host, group.id); expect(pending.checkoutPending).toBe(true);
    await expect(f.groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: pending.revision, lines: [] })).rejects.toMatchObject({ code: "checkout_pending" });
    for (const changed of [{ ...input, phone: "+393339999999" }, { ...input, idempotencyKey: "different" }, { ...input, method: "cash" as const }, { ...input, fulfillment: { ...fulfillment, notes: "Cambio" } }]) {
      await expect(f.groups.checkout(host, group.id, changed)).rejects.toMatchObject({ code: "idempotency_conflict" });
    }
    await expect(f.groups.recover({ actor: other }, group.id)).rejects.toMatchObject({ code: "forbidden" });
    f.uncertain(false); const recovered = await f.groups.recover(host, group.id);
    expect(recovered.order.method).toBe("card"); expect(recovered.order.contact.phone).toBe(input.phone);
    expect((await f.groups.checkout(host, group.id, input)).order.id).toBe(recovered.order.id);
    expect(f.intents.size).toBe(1); expect(Object.keys((await f.snapshot()).orders)).toHaveLength(1);
  });

  it.each(["before", "after"])("recovers a lost handoff %s canonical commit without duplicate order", async (when) => {
    const f = fixture(); const { group, checkout } = await f.prepared();
    const groupOrdering = f.ordering.group;
    if (!groupOrdering) throw new Error("Canonical group ordering capability unavailable");
    const canonical = groupOrdering.checkout.bind(groupOrdering);
    vi.spyOn(groupOrdering, "checkout").mockImplementationOnce(async (...args) => { if (when === "after") await canonical(...args); throw new Error("Connessione persa"); });
    await expect(f.groups.checkout(host, group.id, checkout)).rejects.toBeDefined();
    const committed = Object.values((await f.snapshot()).orders); expect(committed).toHaveLength(when === "after" ? 1 : 0);
    f.restart(); const result = await f.groups.recover(host, group.id);
    if (when === "after") expect(result.order.id).toBe(committed[0].id);
    expect(result.order.cart.lines[0].notes).toBe("Per Alice · Ben cotta"); expect(Object.keys((await f.snapshot()).orders)).toHaveLength(1);
  });
});
