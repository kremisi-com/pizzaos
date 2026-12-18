// @vitest-environment node
// Independent acceptance tests derived from REQUIREMENTS and CONTRACT_DESIGN only.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { CustomerContact, IndividualActor, IndividualOrder } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import type { CustomerContactRepository } from "./customer-contact";
import { buildOrderingApp } from "./http-app";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
const path = "/v1/pilot/customer-contact";
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const unused = async (): Promise<never> => { throw new Error("Unexpected service call"); };

function fixture(initial: [string, CustomerContact][] = []) {
  const contacts = new Map(initial);
  const repository: CustomerContactRepository = {
    get: vi.fn(async id => contacts.get(id) ?? null),
    save: vi.fn(async (id, contact) => { contacts.set(id, { ...contact }); return { ...contact }; })
  };
  const service: OrderingService = {
    session: async actor => ({ actor, superadmin: false, storeIds: [] }), stores: async () => [],
    catalog: unused, quote: unused, checkout: unused, operatorQuote: unused, operatorOrder: unused, operatorContact: unused, recoverOperatorOrder: unused, orders: vi.fn(async () => []),
    reconcile: unused, action: unused, notes: unused, additionQuote: unused, additions: unused,
    searchStoreAddresses: unused, duplicateStore: unused, saveStore: unused, invite: unused, tick: async () => undefined, reconcileJob: unused
  };
  const app = buildOrderingApp({ service, customerContacts: repository,
    authenticate: async request => request.headers.cookie === "session=alice" ? alice : request.headers.cookie === "session=bob" ? bob : null });
  apps.push(app);
  return { app, repository, service, contacts };
}

function order(id: string, phone: string, createdAt: string): IndividualOrder {
  return {
    id, customerId: alice.id, storeId: "store", method: "cash", status: "completed", payment: "cash_paid",
    contact: { name: alice.name, email: alice.email, phone }, createdAt, submittedAt: createdAt,
    cart: { storeId: "store", lines: [], mode: "pickup", slotId: null, notes: "" },
    quote: { fingerprint: id, subtotalCents: 0, deliveryCents: 0, totalCents: 0, slotId: "slot", slotStartsAt: createdAt, lines: [] },
    notes: "", acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: true,
    unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1
  };
}

describe("contatto account: contratto HTTP indipendente", () => {
  it("nega lettura e scrittura ospite anche con header identità contraffatti", async () => {
    const f = fixture();
    for (const method of ["GET", "PUT"] as const) {
      const response = await f.app.inject({ method, url: path, headers: { "x-user-id": alice.id }, ...(method === "PUT" ? { payload: { phone: "3331234567" } } : {}) });
      expect(response.statusCode).toBe(401);
    }
    expect(f.repository.get).not.toHaveBeenCalled();
    expect(f.repository.save).not.toHaveBeenCalled();
  });

  it("salva il numero ripulito sul solo account autenticato e lo restituisce senza cache", async () => {
    const f = fixture([[bob.id, { phone: "3330000000" }]]);
    const response = await f.app.inject({ method: "PUT", url: path, headers: { cookie: "session=alice", "x-user-id": bob.id }, payload: { phone: "  +39 3331234567  " } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ phone: "+39 3331234567" });
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(f.repository.save).toHaveBeenLastCalledWith(alice.id, { phone: "+39 3331234567" });
    const own = await f.app.inject({ method: "GET", url: path, headers: { cookie: "session=alice" } });
    expect(own.json()).toEqual({ phone: "+39 3331234567" });
    expect(own.headers["cache-control"]).toContain("no-store");
    const other = await f.app.inject({ method: "GET", url: path, headers: { cookie: "session=bob" } });
    expect(other.json()).toEqual({ phone: "3330000000" });
    expect(f.service.orders).not.toHaveBeenCalled();
  });

  it("rifiuta payload inesatti e numeri vuoti o troppo lunghi senza mutazioni", async () => {
    const f = fixture();
    for (const payload of [null, [], {}, { phone: 333 }, { phone: "" }, { phone: "   " }, { phone: "1".repeat(101) }, { phone: "3331234567", customerId: bob.id }]) {
      const response = await f.app.inject({ method: "PUT", url: path, headers: { cookie: "session=alice", "content-type": "application/json" }, payload: JSON.stringify(payload) });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.json()).toMatchObject({ code: "invalid_input" });
    }
    expect(f.repository.save).not.toHaveBeenCalled();
  });

  it("riprende il numero dell'ordine più recente con telefono senza modificare lo storico", async () => {
    const f = fixture();
    const history = [order("old", "3331111111", "2026-01-01T10:00:00Z"), order("empty", "  ", "2026-03-01T10:00:00Z"), order("recent", "3332222222", "2026-02-01T10:00:00Z")];
    const before = JSON.stringify(history);
    vi.mocked(f.service.orders).mockResolvedValue(history);
    const response = await f.app.inject({ method: "GET", url: path, headers: { cookie: "session=alice" } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ phone: "3332222222" });
    expect(vi.mocked(f.service.orders).mock.calls[0]?.[0]).toEqual(alice);
    expect(JSON.stringify(history)).toBe(before);
    expect(f.repository.save).not.toHaveBeenCalled();
  });

  it("restituisce numero vuoto al primo accesso senza ordini", async () => {
    const f = fixture();
    const response = await f.app.inject({ method: "GET", url: path, headers: { cookie: "session=alice" } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ phone: "" });
  });

  it("segnala la dipendenza non configurata senza fingere un salvataggio", async () => {
    const f = fixture();
    const app = buildOrderingApp({ service: f.service, authenticate: async () => alice }); apps.push(app);
    for (const method of ["GET", "PUT"] as const) {
      const response = await app.inject({ method, url: path, ...(method === "PUT" ? { payload: { phone: "3331234567" } } : {}) });
      expect(response.statusCode).toBe(503);
    }
  });
});
