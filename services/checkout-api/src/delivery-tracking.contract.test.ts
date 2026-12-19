// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { FastifyInstance, InjectOptions } from "fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { IndividualActor, IndividualOrder } from "@pizzaos/domain";
import { createOrderingAuth } from "./auth-runtime";
import { databaseSchemaSql } from "./database-schema/schema";
import { registerDeliveryTrackingRoutes } from "./delivery/tracking-http";
import { createDiagnostics } from "./diagnostics";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { phoneVerificationSchemaSql } from "./phone-verification";
import { cart, fixture, root, store } from "./promotions/promotions.test-fixture";
import { createOrderingRuntime } from "./runtime";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database && new URL(database).pathname !== "/pizzaos_individual_test") {
  throw new Error("Il test richiede il database dedicato pizzaos_individual_test.");
}
const trackingRoute = "/v1/pilot/rider/tracking";
const orderTrackingRoute = (id: string) => `/v1/pilot/orders/${id}/tracking`;
const domain = "pizzaos.test";
const origin = `https://app.${domain}`;
const storeAOrigin = `https://store-a.${domain}`;
const storeBOrigin = `https://store-b.${domain}`;
const proxySecret = "tracking-contract-proxy-secret-for-tests";
const authSecret = "tracking-contract-auth-secret-for-tests";
const schema = `delivery_tracking_${randomUUID().replaceAll("-", "")}`;
const point = { latitude: 45.12345, longitude: 9.76543, accuracy: 10 };
const address = { text: "Via Roma 1", latitude: 45, longitude: 9 };

type Session = { actor: IndividualActor; token: string };
type ConfirmedSelection = {
  version: string | null;
  active: { orderId: string; vehicle: string; sequence: number } | null;
};
type CustomerView = {
  position: { latitude: number; longitude: number; receivedAt: string; remainingMs: number; vehicle: string } | null;
};

function headers(session?: Session, source = origin) {
  return {
    origin: source, "x-pizzaos-origin": source, "x-pizzaos-proxy-secret": proxySecret,
    ...(session ? { cookie: `__Secure-authjs.session-token=${session.token}` } : {})
  };
}

describe.skipIf(!database)("contratto HTTP del tracking consegne su PostgreSQL", { timeout: 15_000 }, () => {
  let admin: Pool;
  let pools: [Pool, Pool];
  const apps: FastifyInstance[] = [];
  let commerce: Awaited<ReturnType<typeof fixture>>;
  let instant: Date;
  let endSessionAfterAuthentication: Session | undefined;

  beforeAll(async () => {
    admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2_000 });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const newPool = () => new Pool({ connectionString: database, options: `-c search_path=${schema},public`, connectionTimeoutMillis: 2_000 });
    pools = [newPool(), newPool()];
    await pools[0].query(await databaseSchemaSql());
    await pools[0].query(phoneVerificationSchemaSql);
    const conversion = await convertOrderingStorage(pools[0], { environment: "test", apply: false });
    await convertOrderingStorage(pools[0], { environment: "test", apply: true, expectedSourceHash: conversion.sourceHash });
    await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });

    commerce = await fixture(createOrderingRuntimeRepository(pools[0], { async admit(attemptId) { return { runId: attemptId }; } }));
    for (const id of ["store-a", "store-b"]) {
      const { configurationRevision } = await commerce.service.catalog(id, root);
      await commerce.service.saveStore(root, { ...store(id), configurationRevision, orderingSubdomain: id });
    }

    for (const pool of pools) {
      const auth = createOrderingAuth({
        pool, secret: authSecret, proxySecret, origins: [origin], orderingDomain: domain, orderingAuthOrigin: origin,
        googleClientId: "test-client", googleClientSecret: "test-client-secret",
        smtpUrl: "smtp://127.0.0.1:1", emailFrom: "fixture@example.test",
      });
      const app = buildOrderingApp({
        ...auth, service: commerce.service, diagnostics: createDiagnostics({ level: "silent" }),
        orderingSites: { domain, origins: [origin], repository: commerce.repository },
      });
      registerDeliveryTrackingRoutes(app, {
        pool, now: () => instant,
        async authenticate(request) {
          const actor = await auth.authenticate(request);
          if (endSessionAfterAuthentication && endSessionAfterAuthentication.actor.id === actor?.id) {
            const { token } = endSessionAfterAuthentication;
            endSessionAfterAuthentication = undefined;
            await pools[1].query('DELETE FROM sessions WHERE "sessionToken" = $1', [token]);
          }
          return actor;
        },
      });
      apps.push(app);
      await app.ready();
    }
  }, 20_000);

  beforeEach(() => {
    instant = new Date();
    endSessionAfterAuthentication = undefined;
  });

  afterAll(async () => {
    await Promise.all(apps.map(app => app.close()));
    await Promise.all(pools?.map(pool => pool.end()) ?? []);
    if (admin) {
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await admin.end();
      }
    }
  });

  async function sessionFor(actor: IndividualActor): Promise<Session> {
    const token = randomUUID();
    await pools[0].query('INSERT INTO sessions ("userId", "sessionToken", expires) VALUES ($1, $2, now() + interval \'1 hour\')', [actor.id, token]);
    return { actor, token };
  }

  async function login(name: string): Promise<Session> {
    const email = `${randomUUID()}@example.test`;
    const result = await pools[0].query<{ id: string }>("INSERT INTO users(name,email,adult_declared_at) VALUES ($1,$2,now()) RETURNING id::text", [name, email]);
    await pools[0].query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES ($1,$2,'legacy')", [result.rows[0].id, "+393331234567"]);
    return sessionFor({ id: result.rows[0].id, email, name });
  }

  const deliveryCart = () => cart({ mode: "delivery", address });

  async function assignedDelivery(order: IndividualOrder, rider: Session): Promise<string> {
    for (const action of ["accept", "prepare", "ready"] as const) {
      await commerce.service.action(root, order.id, { action });
    }
    const account = await commerce.delivery.inviteRider(root, order.storeId, rider.actor.email, rider.actor.name);
    await commerce.delivery.assign(root, order.id, account.id);
    await commerce.delivery.dispatch(rider.actor, order.id);
    return account.id;
  }

  async function delivery(rider: Session, buyer: Session) {
    const { order } = await commerce.submit(deliveryCart(), "cash", buyer.actor);
    const riderId = await assignedDelivery(order, rider);
    return { order, riderId };
  }

  function request(input: InjectOptions, session?: Session, source = origin, app = apps[0]) {
    return app.inject({ ...input, headers: headers(session, source) });
  }

  async function assertResponse(response: Awaited<ReturnType<typeof request>>, status: number) {
    expect(response.statusCode, response.body).toBe(status);
    expect(response.headers["cache-control"]).toBe("no-store");
    return response;
  }

  function assertDenied(response: Awaited<ReturnType<typeof request>>) {
    expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
    expect(response.statusCode, response.body).toBeLessThan(500);
    expect(response.headers["cache-control"]).toBe("no-store");
  }

  function select(rider: Session, expectedVersion: string | null, version: string, orderId: string, app = apps[0]) {
    return request({ method: "PUT", url: trackingRoute, payload: { expectedVersion, version, orderId, vehicle: "scooter" } }, rider, origin, app);
  }

  function publish(rider: Session, version: string, sequence: number, coordinates = point, app = apps[0]) {
    return request({ method: "POST", url: `${trackingRoute}/position`, payload: { version, sequence, ...coordinates } }, rider, origin, app);
  }

  async function riderState(rider: Session, app = apps[0]): Promise<ConfirmedSelection> {
    return (await assertResponse(await request({ url: trackingRoute }, rider, origin, app), 200)).json();
  }

  async function customerView(order: IndividualOrder, buyer: Session, app = apps[0]): Promise<CustomerView> {
    return (await assertResponse(await request({ url: orderTrackingRoute(order.id) }, buyer, storeAOrigin, app), 200)).json();
  }

  async function revision(buyer: Session) {
    const result = await pools[1].query<{ revision: string; value_hash: string }>(
      "SELECT revision::text, value_hash FROM realtime_revisions WHERE scope_kind = 'customer' AND scope_id = $1 AND topic = 'delivery-tracking'",
      [buyer.actor.id],
    );
    return result.rows[0] ?? null;
  }

  it("arbitra due selezioni concorrenti, cambia tappa e scarta versioni o sequenze superate", async () => {
    const [rider, firstBuyer, secondBuyer] = await Promise.all([login("Rider"), login("Cliente A"), login("Cliente B")]);
    const first = (await delivery(rider, firstBuyer)).order;
    const second = (await delivery(rider, secondBuyer)).order;
    expect(await riderState(rider)).toEqual({ version: null, active: null });
    const choices = [
      { order: first, buyer: firstBuyer, version: randomUUID(), app: apps[0] },
      { order: second, buyer: secondBuyer, version: randomUUID(), app: apps[1] },
    ];
    const responses = await Promise.all(choices.map(choice => select(rider, null, choice.version, choice.order.id, choice.app)));
    expect(responses.map(response => response.statusCode).sort()).toEqual([200, 409]);
    const winnerIndex = responses.findIndex(response => response.statusCode === 200);
    const winner = choices[winnerIndex];
    const next = choices[1 - winnerIndex];
    const initial = { version: winner.version, active: { orderId: winner.order.id, vehicle: "scooter", sequence: 0 } };
    expect((await assertResponse(responses[winnerIndex], 200)).json()).toEqual(initial);
    await assertResponse(responses[1 - winnerIndex], 409);
    expect(await riderState(rider, next.app)).toEqual(initial);
    await assertResponse(await publish(rider, winner.version, 1, point, next.app), 204);
    const lastPosition = await customerView(winner.order, winner.buyer);
    expect(lastPosition.position).toEqual({ latitude: point.latitude, longitude: point.longitude, receivedAt: expect.any(String), remainingMs: expect.any(Number), vehicle: "scooter" });
    const winnerRevision = await revision(winner.buyer);
    const nextRevision = await revision(next.buyer);

    await assertResponse(await select(rider, winner.version, next.version, next.order.id, next.app), 200);
    expect(await customerView(winner.order, winner.buyer)).toEqual({ position: null });
    expect(await customerView(next.order, next.buyer)).toEqual({ position: null });
    expect(await revision(winner.buyer)).not.toEqual(winnerRevision);
    expect(await revision(next.buyer)).not.toEqual(nextRevision);

    const nextCoordinates = { ...point, longitude: point.longitude + 0.1 };
    await assertResponse(await publish(rider, winner.version, 2), 409);
    await assertResponse(await publish(rider, next.version, 1, nextCoordinates), 204);
    const confirmedRevision = await revision(next.buyer);
    await assertResponse(await publish(rider, next.version, 1), 409);
    expect(await revision(next.buyer)).toEqual(confirmedRevision);
    expect(confirmedRevision).not.toBeNull();
    expect(confirmedRevision?.value_hash).not.toContain(next.order.id);
    expect(confirmedRevision?.value_hash).not.toContain(String(nextCoordinates.longitude));
    expect((await customerView(next.order, next.buyer)).position).toMatchObject({ longitude: nextCoordinates.longitude });
    expect(await riderState(rider)).toEqual({ version: next.version, active: { orderId: next.order.id, vehicle: "scooter", sequence: 1 } });

    const stopped = randomUUID();
    const stop = await request({ method: "PUT", url: trackingRoute, payload: { expectedVersion: next.version, version: stopped, orderId: null } }, rider);
    expect((await assertResponse(stop, 200)).json()).toEqual({ version: stopped, active: null });
    expect(await customerView(next.order, next.buyer)).toEqual({ position: null });
    await assertResponse(await publish(rider, next.version, 2), 409);
    expect(await riderState(rider, apps[1])).toEqual({ version: stopped, active: null });
  });

  it("limita letture e scritture ad account, sessione e sede autorizzati", async () => {
    const [rider, buyer, otherRider, otherBuyer] = await Promise.all([
      login("Rider assegnato"), login("Cliente titolare"), login("Altro rider"), login("Altro cliente"),
    ]);
    const secondSession = await sessionFor(rider.actor);
    const { order } = await delivery(rider, buyer);
    await delivery(otherRider, otherBuyer);
    const { order: pickup } = await commerce.submit(cart(), "cash", buyer.actor);
    const { order: pending } = await commerce.submit(deliveryCart(), "cash", buyer.actor);
    for (const [actor, orderId] of [[otherRider, order.id], [rider, pickup.id], [rider, pending.id]] as const) {
      assertDenied(await select(actor, null, randomUUID(), orderId));
    }
    expect(await riderState(rider)).toEqual({ version: null, active: null });
    const version = randomUUID();
    await assertResponse(await select(rider, null, version, order.id), 200);
    await assertResponse(await publish(rider, version, 1), 204);

    await assertResponse(await request({ url: orderTrackingRoute(order.id) }), 401);
    await assertResponse(await request({ url: orderTrackingRoute(order.id) }, otherBuyer, storeAOrigin), 404);
    await assertResponse(await request({ url: orderTrackingRoute(order.id) }, buyer, storeBOrigin), 404);
    await assertResponse(await request({ method: "POST", url: `${trackingRoute}/position`, payload: { version, sequence: 2, ...point } }), 401);
    assertDenied(await publish(secondSession, version, 2));

    expect(await customerView(pickup, buyer)).toEqual({ position: null });
    expect(await customerView(pending, buyer)).toEqual({ position: null });
    expect((await customerView(order, buyer)).position?.longitude).toBe(point.longitude);
    expect((await riderState(rider)).active?.sequence).toBe(1);
  });

  it("ricontrolla la sessione se termina fra autenticazione e selezione", async () => {
    const [rider, buyer] = await Promise.all([login("Rider"), login("Cliente")]);
    const { order } = await delivery(rider, buyer);
    const otherSession = await sessionFor(rider.actor);
    const before = await revision(buyer);
    endSessionAfterAuthentication = rider;
    assertDenied(await select(rider, null, randomUUID(), order.id));
    expect(endSessionAfterAuthentication).toBeUndefined();
    expect(await riderState(otherSession, apps[1])).toEqual({ version: null, active: null });
    expect(await revision(buyer)).toEqual(before);
  });

  it("rifiuta punti malformati e calcola la scadenza senza rinnovarla durante le letture", async () => {
    const [rider, buyer] = await Promise.all([login("Rider"), login("Cliente")]);
    const { order } = await delivery(rider, buyer);
    const version = randomUUID();
    await assertResponse(await select(rider, null, version, order.id), 200);
    for (const invalid of [{ sequence: 0 }, { sequence: 1.5 }, { latitude: "45" }, { latitude: 91 }, { longitude: 181 }, { accuracy: -1 }, { accuracy: 101 }, { version: "invalid" }]) {
      await assertResponse(await request({
        method: "POST", url: `${trackingRoute}/position`, payload: { version, sequence: 1, ...point, ...invalid },
      }, rider), 400);
    }
    expect(await customerView(order, buyer)).toEqual({ position: null });
    await assertResponse(await publish(rider, version, 1), 204);
    const fresh = await customerView(order, buyer);
    expect(fresh.position).toMatchObject({ receivedAt: instant.toISOString(), remainingMs: 45_000 });
    instant = new Date(instant.getTime() + 44_999);
    expect((await customerView(order, buyer, apps[1])).position).toEqual({ ...fresh.position, remainingMs: 1 });
    instant = new Date(instant.getTime() + 1);
    expect(await customerView(order, buyer)).toEqual({ position: null });
    expect(await riderState(rider)).toMatchObject({ version, active: { sequence: 1 } });
    await assertResponse(await publish(rider, version, 1), 409);
    await assertResponse(await publish(rider, version, 2), 204);
    expect((await customerView(order, buyer)).position?.remainingMs).toBe(45_000);
  });

  it("espone la consegna di gruppo all'organizzatore anche quando un partecipante ha pagato", async () => {
    const [rider, host, participant] = await Promise.all([login("Rider"), login("Organizzatore"), login("Partecipante")]);
    const groups = createGroupOrderingService({ repository: commerce.repository, ordering: commerce.service, payments: commerce.payments, now: commerce.options.now });
    const hostAccess = { actor: host.actor, capability: randomUUID() };
    const participantAccess = { actor: participant.actor, capability: randomUUID() };
    let group = await groups.create(hostAccess, { storeId: "store-a", lines: cart().lines, idempotencyKey: randomUUID() });
    group = await groups.join(participantAccess, group.id, {
      inviteToken: group.inviteToken!, lines: [{ productId: "b", quantity: 1, optionIds: [], notes: "" }], idempotencyKey: randomUUID(),
    });
    commerce.payments.createStatus = "paid";
    try {
      const share = await groups.payShare(participantAccess, group.id, { revision: group.revision, idempotencyKey: randomUUID() });
      expect(share.payment.status).toBe("paid");
      const fulfillment = { mode: "delivery" as const, slotId: "slot", notes: "", address };
      const quote = await groups.quote(hostAccess, group.id, { revision: share.group.revision, fulfillment });
      const { order } = await groups.checkout(hostAccess, group.id, {
        revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: randomUUID(),
      });
      await assignedDelivery(order, rider);
      const version = randomUUID();
      await assertResponse(await select(rider, null, version, order.id), 200);
      await assertResponse(await publish(rider, version, 1), 204);
      expect((await customerView(order, host)).position).toMatchObject({ latitude: point.latitude });
      await assertResponse(await request({ url: orderTrackingRoute(order.id) }, participant, storeAOrigin), 404);
    } finally {
      commerce.payments.createStatus = "requires_action";
    }
  });

  it.each(["complete", "cancel", "report", "reassign", "deactivate"] as const)("revoca la posizione dopo %s", async event => {
    const [rider, buyer] = await Promise.all([login("Rider"), login("Cliente")]);
    const { order, riderId } = await delivery(rider, buyer);
    const version = randomUUID();
    await assertResponse(await select(rider, null, version, order.id), 200);
    await assertResponse(await publish(rider, version, 1), 204);
    const before = await revision(buyer);

    switch (event) {
      case "complete":
        await commerce.delivery.complete(rider.actor, order.id);
        break;
      case "cancel":
        await commerce.service.action(root, order.id, { action: "cancel" });
        break;
      case "report":
        await commerce.delivery.reportFailure(rider.actor, order.id, "Destinatario assente");
        break;
      case "reassign": {
        const replacement = await login("Rider sostituto");
        const account = await commerce.delivery.inviteRider(root, order.storeId, replacement.actor.email, replacement.actor.name);
        await commerce.delivery.assign(root, order.id, account.id);
        break;
      }
      case "deactivate":
        await commerce.delivery.setRiderActive(root, order.storeId, riderId, false);
        break;
    }

    expect(await customerView(order, buyer)).toEqual({ position: null });
    expect(await revision(buyer)).not.toEqual(before);
    if (event !== "deactivate") {
      const after = await riderState(rider);
      expect(after.active).toBeNull();
      expect(after.version).not.toBe(version);
      await assertResponse(await publish(rider, version, 2), 409);
    }
  });

  it("revoca la posizione al logout reale e rifiuta la sessione terminata", async () => {
    const [rider, buyer] = await Promise.all([login("Rider"), login("Cliente")]);
    const { order } = await delivery(rider, buyer);
    const version = randomUUID();
    await assertResponse(await select(rider, null, version, order.id), 200);
    await assertResponse(await publish(rider, version, 1), 204);
    const before = await revision(buyer);

    const url = new URL(database!);
    url.searchParams.set("options", `-c search_path=${schema},public`);
    const runtime = await createOrderingRuntime({
      NODE_ENV: "test", PIZZAOS_ENVIRONMENT: "test", DATABASE_URL: url.href, AUTH_SECRET: authSecret, PIZZAOS_PROXY_SECRET: proxySecret,
      PIZZAOS_ALLOWED_ORIGINS: origin, PIZZAOS_SUPERADMIN_EMAILS: root.email,
      AUTH_GOOGLE_ID: "test-client", AUTH_GOOGLE_SECRET: "test-client-secret",
      SMTP_URL: "smtp://127.0.0.1:1", AUTH_EMAIL_FROM: "fixture@example.test",
      STRIPE_SECRET_KEY: "sk_test_tracking_contract_fixture", STRIPE_WEBHOOK_SECRET: "whsec_tracking_contract_fixture",
    }, createDiagnostics({ level: "silent" }));
    try {
      const csrf = await request({ url: "/api/pilot/auth/csrf" }, rider, origin, runtime.app);
      expect(csrf.statusCode, csrf.body).toBe(200);
      const issuedCookies = csrf.headers["set-cookie"];
      const csrfCookie = (Array.isArray(issuedCookies) ? issuedCookies : [issuedCookies]).find(
        (value): value is string => typeof value === "string" && value.includes("authjs.csrf-token="),
      );
      expect(csrfCookie).toBeDefined();
      const { csrfToken } = csrf.json<{ csrfToken: string }>();
      const logout = await runtime.app.inject({
        method: "POST", url: "/api/pilot/auth/signout",
        headers: { ...headers(rider), cookie: `${headers(rider).cookie}; ${csrfCookie!.split(";", 1)[0]}`, "content-type": "application/x-www-form-urlencoded" },
        payload: new URLSearchParams({ csrfToken, callbackUrl: origin }).toString(),
      });
      expect(logout.statusCode, logout.body).toBeGreaterThanOrEqual(200);
      expect(logout.statusCode, logout.body).toBeLessThan(400);
      await assertResponse(await publish(rider, version, 2), 401);
      expect(await customerView(order, buyer)).toEqual({ position: null });
      expect(await revision(buyer)).not.toEqual(before);
    } finally {
      await runtime.close();
    }
  });

  it("un commit fallito lascia intatti posizione, tappa e revisioni dei due clienti", async () => {
    const [rider, firstBuyer, secondBuyer] = await Promise.all([login("Rider"), login("Cliente A"), login("Cliente B")]);
    const first = (await delivery(rider, firstBuyer)).order;
    const second = (await delivery(rider, secondBuyer)).order;
    const initialVersion = randomUUID();
    const nextVersion = randomUUID();
    await assertResponse(await select(rider, null, initialVersion, first.id), 200);
    await assertResponse(await publish(rider, initialVersion, 1), 204);
    const saved = await customerView(first, firstBuyer);
    const originalRevisions = await Promise.all([revision(firstBuyer), revision(secondBuyer)]);

    await pools[0].query(`
      CREATE FUNCTION reject_tracking_signal() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.topic = 'delivery-tracking' THEN RAISE EXCEPTION 'Tracking contract commit failure'; END IF;
        RETURN NEW;
      END;
      $$;
      CREATE CONSTRAINT TRIGGER reject_tracking_signal
        AFTER INSERT OR UPDATE ON realtime_revisions
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_tracking_signal();
    `);
    try {
      const failed = await select(rider, initialVersion, nextVersion, second.id);
      expect(failed.statusCode, failed.body).toBeGreaterThanOrEqual(500);
      expect(failed.headers["cache-control"]).toBe("no-store");
      await expect(commerce.delivery.complete(rider.actor, first.id)).rejects.toThrow();
      expect((await commerce.service.orders(root, first.storeId)).find(order => order.id === first.id)?.status).toBe("out_for_delivery");
      expect(await riderState(rider, apps[1])).toEqual({
        version: initialVersion, active: { orderId: first.id, vehicle: "scooter", sequence: 1 },
      });
      expect(await customerView(first, firstBuyer, apps[1])).toEqual(saved);
      expect(await customerView(second, secondBuyer, apps[1])).toEqual({ position: null });
      expect(await Promise.all([revision(firstBuyer), revision(secondBuyer)])).toEqual(originalRevisions);
    } finally {
      await pools[0].query("DROP TRIGGER reject_tracking_signal ON realtime_revisions");
    }
    await assertResponse(await select(rider, initialVersion, nextVersion, second.id, apps[1]), 200);
    expect(await customerView(first, firstBuyer)).toEqual({ position: null });
  });
});
