// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest, InjectOptions } from "fastify";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { DeliveryRider, IndividualActor, IndividualOrder, RiderDelivery } from "@pizzaos/domain";
import type { DeliveryDispatchOptions, DispatchAssignment } from "../../../.agents/design/2026-12-07-dispatch-rider/dispatch/contract";
import { databaseSchemaSql } from "./database-schema/schema";
import { createDiagnostics } from "./diagnostics";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository } from "./entity-ordering-repository";
import { buildOrderingApp } from "./http-app";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { phoneVerificationSchemaSql } from "./phone-verification";
import { createOperationalServices, registerPilotExtensionRoutes } from "./pilot-extensions";
import { cart, customer, fixture, operator, outsider, rider, root } from "./promotions/promotions.test-fixture";

const actors = [customer, operator, outsider, rider, root, ...["last", "history-first", "history-second"].map(id =>
  ({ id, email: `${id}@example.test`, name: id }))];
const address = { text: "Via Roma 1", latitude: 45, longitude: 9 };
const ordersUrl = "/v1/pilot/orders";
const deliveryUrl = "/v1/pilot/rider/deliveries";
const ridersUrl = (storeId: string) => `/v1/pilot/stores/${storeId}/riders`;
const orderUrl = (id: string, operation: string) => `${ordersUrl}/${id}/${operation}`;

type Commerce = Awaited<ReturnType<typeof fixture>>;
type Response = Awaited<ReturnType<FastifyInstance["inject"]>>;

function client(services: Pick<Commerce, "analytics" | "delivery" | "service">) {
  async function authenticate(request: FastifyRequest) {
    return actors.find(actor => actor.id === request.headers["x-test-actor"]) ?? null;
  }
  const app = buildOrderingApp({ service: services.service, authenticate, diagnostics: createDiagnostics({ level: "silent" }) });
  registerPilotExtensionRoutes(app, { analytics: services.analytics, delivery: services.delivery, authenticate });
  function request(method: InjectOptions["method"], url: string, payload?: object, actor: IndividualActor | null = operator) {
    return app.inject({ method, url, payload, headers: actor ? { "x-test-actor": actor.id } : {} });
  }
  async function options(id: string) {
    const response = await request("GET", orderUrl(id, "dispatch-options"));
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    return response.json<DeliveryDispatchOptions>();
  }
  async function invite(email: string, name: string, storeId = "store-a") {
    const response = await request("POST", ridersUrl(storeId), { email, name }, root);
    expect(response.statusCode, response.body).toBeGreaterThanOrEqual(200);
    expect(response.statusCode, response.body).toBeLessThan(300);
    return response.json<DeliveryRider>();
  }
  async function assign(id: string, riderId: string) {
    const response = await request("PUT", orderUrl(id, "assignment"), { riderId, expectedRevision: (await order(id)).revision });
    expect(response.statusCode, response.body).toBe(204);
  }
  async function disable(id: string) {
    const response = await request("PATCH", `${ridersUrl("store-a")}/${id}`, { active: false });
    expect(response.statusCode, response.body).toBe(200);
  }
  function dispatch(id: string, riderId: string | null, expectedAssignment: DispatchAssignment | null) {
    return request("POST", orderUrl(id, "actions"), { action: "dispatch", riderId, expectedAssignment });
  }
  async function riderDeliveries() {
    const response = await request("GET", deliveryUrl, undefined, rider);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<RiderDelivery[]>();
  }
  async function order(id: string) {
    const response = await request("GET", `${ordersUrl}?storeId=store-a`);
    expect(response.statusCode, response.body).toBe(200);
    const order = response.json<IndividualOrder[]>().find(order => order.id === id);
    if (!order) throw new Error("Ordine di prova assente dalla coda della sede");
    return order;
  }
  async function depart(id: string, member: DeliveryRider) {
    await assign(id, member.id);
    const user = actors.find(actor => actor.email === member.email);
    const url = "/v1/pilot/rider/stores/store-a";
    const version = (await request("GET", url + "/load", undefined, user)).json<{ version: string }>().version;
    const result = await request("POST", url + "/depart", { requestId: randomUUID(), expectedVersion: version, orderIds: [id] }, user);
    expect(result.statusCode, result.body).toBe(204);
    expect((await order(id)).status).toBe("out_for_delivery");
  }
  async function returnToStore(member: DeliveryRider) {
    const user = actors.find(actor => actor.email === member.email);
    const url = "/v1/pilot/rider/stores/store-a";
    const load = (await request("GET", url + "/load", undefined, user)).json<import("@pizzaos/domain").RiderLoad>();
    const response = await request("POST", url + "/availability", { riderId: member.id,
      expectedVersion: load.availabilityVersion, expectedTrip: load.returningFrom, change: "return" }, user);
    expect(response.statusCode, response.body).toBe(204);
  }
  return { app, request, depart, returnToStore, options, invite, assign, disable, dispatch, riderDeliveries, order };
}

function expectOrder(response: Response, status: IndividualOrder["status"]) {
  expect(response.statusCode, response.body).toBe(200);
  const order = response.json<IndividualOrder>();
  expect(order.status).toBe(status);
  return order;
}

function expectError(response: Response, status: number, code: string) {
  expect(response.statusCode, response.body).toBe(status);
  expect(response.json()).toMatchObject({ code });
}

async function ready(commerce: Commerce, api: ReturnType<typeof client>, pickup = false, notes?: string) {
  const { order } = await commerce.submit(pickup ? cart() : cart({ mode: "delivery", address }));
  const actionUrl = orderUrl(order.id, "actions");
  expectOrder(await api.request("POST", actionUrl, { action: "accept" }), "accepted");
  if (notes !== undefined) {
    const updated = expectOrder(await api.request("PATCH", orderUrl(order.id, "notes"), { notes }, customer), "accepted");
    expect(updated.notes).toBe(notes);
  }
  expectOrder(await api.request("POST", actionUrl, { action: "prepare" }), "preparing");
  return expectOrder(await api.request("POST", actionUrl, { action: "ready" }), "ready");
}

describe("contratto HTTP di partenza della consegna", () => {
  const apps: FastifyInstance[] = [];

  async function setup() {
    const commerce = await fixture();
    const api = client(commerce);
    apps.push(api.app);
    return { commerce, api };
  }

  afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

  it("restituisce solo le opzioni della sede e rifiuta l'accesso a clienti, rider e operatori di altre sedi", async () => {
    const { commerce, api } = await setup();
    const order = await ready(commerce, api);
    const pickup = await ready(commerce, api, true);
    const url = orderUrl(order.id, "dispatch-options");
    expect(await api.options(order.id)).toEqual({ status: "ready", riders: [], suggestedRiderId: null, assignment: null });
    const active = await api.invite(rider.email, "Rider A");
    const disabled = await api.invite("disabled@example.test", "Rider disabilitato");
    await api.disable(disabled.id);
    await api.invite("foreign@example.test", "Rider di un’altra sede", "store-b");

    expect(await api.options(order.id)).toEqual({
      status: "ready", riders: [{ id: active.id, name: active.name }], suggestedRiderId: active.id, assignment: null,
    });
    expectError(await api.request("GET", url, undefined, null), 401, "unauthorized");
    for (const actor of [customer, rider, outsider]) {
      expectError(await api.request("GET", url, undefined, actor), 403, "forbidden");
      expectError(await api.request("POST", orderUrl(order.id, "actions"), { action: "dispatch", riderId: active.id, expectedAssignment: null }, actor), 403, "forbidden");
    }
    const pickupOptions = await api.request("GET", orderUrl(pickup.id, "dispatch-options"));
    expect(pickupOptions.statusCode, pickupOptions.body).toBeGreaterThanOrEqual(400);
    expect(pickupOptions.statusCode, pickupOptions.body).toBeLessThan(500);
    expect((await api.options(order.id)).status).toBe("ready");
  });

  it("suggerisce l'assegnazione attiva e poi l'ultima consegna assegnata, ignorando le partenze manuali", async () => {
    const { commerce, api } = await setup();
    const first = await api.invite(rider.email, "Rider A");
    const last = await api.invite("last@example.test", "Rider B");
    await api.invite("third@example.test", "Rider C");
    const candidate = await ready(commerce, api);
    expect((await api.options(candidate.id)).suggestedRiderId).toBeNull();

    for (const member of [first, last, null]) {
      commerce.advance(60_000);
      const historical = await ready(commerce, api);
      if (member) await api.depart(historical.id, member);
      else expectOrder(await api.dispatch(historical.id, null, null), "out_for_delivery");
      expectOrder(await api.request("POST", orderUrl(historical.id, "actions"), { action: "complete" }), "completed");
    }
    expect((await api.options(candidate.id)).suggestedRiderId).toBe(last.id);
    await api.returnToStore(first);
    await api.assign(candidate.id, first.id);
    expect(await api.options(candidate.id)).toMatchObject({
      suggestedRiderId: first.id, assignment: { riderId: first.id, assignedAt: expect.any(String) },
    });
    await api.disable(last.id);
    const unassigned = await ready(commerce, api);
    expect((await api.options(unassigned.id)).suggestedRiderId).toBeNull();
  });

  it("distingue la scelta manuale esplicita da campi mancanti e legge lo stato dopo la conferma", async () => {
    const { commerce, api } = await setup();
    const active = await api.invite(rider.email, "Rider A");
    const alternative = await api.invite("other@example.test", "Rider B");
    const order = await ready(commerce, api, false, "Citofono aggiornato dal cliente");
    await api.assign(order.id, active.id);
    const before = await api.options(order.id);
    const canonical = await api.order(order.id);

    for (const payload of [
      { action: "dispatch" }, { action: "dispatch", riderId: null }, { action: "dispatch", expectedAssignment: before.assignment },
      { action: "dispatch", riderId: 7, expectedAssignment: before.assignment },
      { action: "dispatch", riderId: null, expectedAssignment: { riderId: active.id } },
    ]) {
      expectError(await api.request("POST", orderUrl(order.id, "actions"), payload), 400, "invalid_input");
    }
    expect(await api.options(order.id)).toEqual(before);
    expect(await api.riderDeliveries()).toContainEqual(expect.objectContaining({ orderId: order.id, status: "ready" }));

    expect(expectOrder(await api.dispatch(order.id, null, before.assignment), "out_for_delivery"))
      .toMatchObject({ id: order.id, notes: "Citofono aggiornato dal cliente", revision: canonical.revision + 1 });
    expect(await api.options(order.id)).toMatchObject({ assignment: null, status: "out_for_delivery" });
    expect(await api.riderDeliveries()).toEqual([]);
    expectError(await api.dispatch(order.id, alternative.id, null), 403, "forbidden");
    expect(await api.options(order.id)).toMatchObject({ assignment: null, status: "out_for_delivery" });
  });

  it("blocca rider di un'altra sede, rider disabilitati dopo la scelta e assegnazioni con timestamp superato", async () => {
    const { commerce, api } = await setup();
    const first = await api.invite(rider.email, "Rider A");
    const second = await api.invite("other@example.test", "Rider B");
    const foreign = await api.invite("foreign@example.test", "Rider C", "store-b");
    const order = await ready(commerce, api);
    await api.assign(order.id, first.id);
    const before = await api.options(order.id);
    expect(before.assignment).toMatchObject({ riderId: first.id, assignedAt: expect.any(String) });

    const rejectRider = async (id: string, assignment: DispatchAssignment | null) => {
      const response = await api.dispatch(order.id, id, assignment);
      expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
      expect(response.statusCode, response.body).toBeLessThan(500);
      expect(await api.options(order.id)).toMatchObject({ status: "ready", assignment });
    };
    await rejectRider(foreign.id, before.assignment);
    commerce.advance(60_000);
    await api.assign(order.id, second.id);
    const reassigned = await api.options(order.id);
    expectError(await api.dispatch(order.id, null, before.assignment), 409, "revision_conflict");
    expect(await api.options(order.id)).toEqual(reassigned);

    commerce.advance(60_000);
    await api.assign(order.id, first.id);
    const current = await api.options(order.id);
    expect(current.assignment).toMatchObject({ riderId: first.id });
    expect(current.assignment).not.toEqual(before.assignment);
    expectError(await api.dispatch(order.id, null, before.assignment), 409, "revision_conflict");
    await api.disable(second.id);
    await rejectRider(second.id, current.assignment);
    const assignment = current.assignment;
    if (!assignment) throw new Error("Il test richiede un rider assegnato");
    expectError(await api.dispatch(order.id, first.id, assignment), 403, "forbidden");
    await api.depart(order.id, first);
  });
});

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database) {
  const target = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test richiede il database locale pizzaos_individual_test.");
  }
}

describe.skipIf(!database)("partenza atomica su PostgreSQL", { timeout: 15_000 }, () => {
  const schema = `dispatch_contract_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pools: [Pool, Pool];
  let commerce: Commerce;
  let writer: ReturnType<typeof client>;
  let reader: ReturnType<typeof client>;

  beforeAll(async () => {
    admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2_000 });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = () => new Pool({ connectionString: database, options: `-c search_path=${schema},public`, connectionTimeoutMillis: 2_000 });
    pools = [pool(), pool()];
    await pools[0].query(await databaseSchemaSql());
    await pools[0].query(phoneVerificationSchemaSql);
    await pools[0].query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES ($1,$2,'legacy')", [customer.id, "+393331234567"]);
    const conversion = await convertOrderingStorage(pools[0], { environment: "test", apply: false });
    await convertOrderingStorage(pools[0], { environment: "test", apply: true, expectedSourceHash: conversion.sourceHash });
    await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
    const repository = (pool: Pool) => createOrderingRuntimeRepository(pool, { async admit(attemptId) { return { runId: attemptId }; } });
    commerce = await fixture(repository(pools[0]));
    await commerce.service.invite(root, "store-a", operator.email);
    writer = client(commerce);
    reader = client(createOperationalServices({ ...commerce.options, repository: repository(pools[1]) }));
  }, 20_000);

  afterAll(async () => {
    await Promise.all([writer?.app.close(), reader?.app.close()]);
    await Promise.all(pools?.map(pool => pool.end()) ?? []);
    if (!admin) return;
    try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
    finally { await admin.end(); }
  });

  async function orderRevisions() {
    const result = await pools[1].query<{ scope_kind: string; revision: number }>(
      `SELECT scope_kind, revision::int FROM realtime_revisions
       WHERE topic='orders' AND ((scope_kind='store' AND scope_id=$1) OR (scope_kind='customer' AND scope_id=$2))
       ORDER BY scope_kind`, ["store-a", customer.id],
    );
    return result.rows;
  }

  it("due conferme concorrenti producono una sola partenza coerente con rider, ordine e revisioni", async () => {
    const first = await writer.invite(rider.email, "Rider A");
    const order = await ready(commerce, writer, false, "Nota cliente da conservare");
    await writer.assign(order.id, first.id);
    const revisions = await orderRevisions();
    const before = await reader.order(order.id);
    const url = "/v1/pilot/rider/stores/store-a";
    const expectedVersion = (await reader.request("GET", url + "/load", undefined, rider)).json<{version:string}>().version;
    const results = await Promise.all([writer, reader].map(api => api.request("POST", url + "/depart",
      { expectedVersion, requestId: randomUUID(), orderIds: [order.id] }, rider)));
    expect(results.map(response => response.statusCode).sort()).toEqual([204, 409]);
    expect(await reader.order(order.id)).toMatchObject({ status: "out_for_delivery", notes: "Nota cliente da conservare", revision: before.revision + 1 });
    expect(await reader.options(order.id)).toMatchObject({ assignment: { riderId: first.id } });
    expect(await orderRevisions()).toEqual(revisions.map(row => ({ ...row, revision: row.revision + 1 })));
    expect(await reader.riderDeliveries()).toContainEqual(expect.objectContaining({ orderId: order.id, status: "out_for_delivery" }));
  });

  it("un'assegnazione cambiata da un altro processo conserva lo stato e le revisioni durante il rifiuto", async () => {
    const existing = await writer.invite("existing@example.test", "Rider assegnato");
    const replacement = await writer.invite("replacement@example.test", "Rider sostituto");
    const order = await ready(commerce, writer);
    await writer.assign(order.id, existing.id);
    const before = await writer.options(order.id);
    await reader.assign(order.id, replacement.id);
    const expected = await reader.options(order.id);
    const revisions = await orderRevisions();

    expectError(await writer.dispatch(order.id, null, before.assignment), 409, "revision_conflict");
    expect(await reader.options(order.id)).toEqual(expected);
    expect(await orderRevisions()).toEqual(revisions);
    expectOrder(await writer.dispatch(order.id, null, expected.assignment), "out_for_delivery");
    expect(await reader.options(order.id)).toMatchObject({ status: "out_for_delivery", assignment: null });
  });

  it("consiglia il rider dell'ultima conclusione assegnata anche se era partito prima di un altro e seguito da una consegna manuale", async () => {
    const first = await writer.invite("history-first@example.test", "Rider storico A");
    const second = await writer.invite("history-second@example.test", "Rider storico B");
    const firstOrder = await ready(commerce, writer);
    await writer.depart(firstOrder.id, first);
    commerce.advance(60_000);
    const secondOrder = await ready(commerce, writer);
    await writer.depart(secondOrder.id, second);
    for (const id of [secondOrder.id, firstOrder.id]) {
      commerce.advance(60_000);
      expectOrder(await writer.request("POST", orderUrl(id, "actions"), { action: "complete" }), "completed");
    }
    commerce.advance(60_000);
    const manual = await ready(commerce, writer);
    await writer.returnToStore(second);
    await writer.assign(manual.id, second.id);
    expectOrder(await writer.dispatch(manual.id, null, (await reader.options(manual.id)).assignment), "out_for_delivery");
    expectOrder(await writer.request("POST", orderUrl(manual.id, "actions"), { action: "complete" }), "completed");
    const next = await ready(commerce, writer);

    expect(await reader.options(next.id)).toMatchObject({ status: "ready", assignment: null, suggestedRiderId: first.id });
    await writer.disable(first.id);
    expect(await reader.options(next.id)).toMatchObject({ suggestedRiderId: null });
  });

  it("un guasto prima del commit conserva ordine, assegnazione e revisioni, consentendo la stessa conferma dopo la rilettura", async () => {
    const assigned = await writer.invite("rollback-existing@example.test", "Rider assegnato");
    const order = await ready(commerce, writer);
    await writer.assign(order.id, assigned.id);
    const before = await reader.options(order.id);
    const canonical = await reader.order(order.id);
    const revisions = await orderRevisions();
    let beforeCommitReached = false;
    const repository = createEntityOrderingRepository(pools[0], {
      async beforeCommit() {
        beforeCommitReached = true;
        throw new Error("Interruzione di prova prima del commit");
      },
    });
    const failing = client(createOperationalServices({ ...commerce.options, repository }));

    try {
      const response = await failing.dispatch(order.id, null, before.assignment);
      expect(response.statusCode, response.body).toBeGreaterThanOrEqual(500);
      expect(beforeCommitReached).toBe(true);
    } finally { await failing.app.close(); }

    expect(await reader.options(order.id)).toEqual(before);
    expect(await reader.order(order.id)).toEqual(canonical);
    expect(await orderRevisions()).toEqual(revisions);
    expectOrder(await writer.dispatch(order.id, null, before.assignment), "out_for_delivery");
    expect(await reader.options(order.id)).toMatchObject({ status: "out_for_delivery", assignment: null });
  });
});
