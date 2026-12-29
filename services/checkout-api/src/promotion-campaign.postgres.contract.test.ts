// @vitest-environment node
// Test indipendente della concorrenza attraverso due connessioni PostgreSQL.
import { choose, priorCompletion } from "./customer-engagement/preferences.test-fixture";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { IndividualActor } from "@pizzaos/domain";
import { createCustomerEngagementService } from "./customer-engagement";
import type { CustomerCampaignSender, EngagementRepository } from "./customer-engagement";
import { createCustomerCouponGateway } from "./customer-engagement/customer-coupons";
import { createCustomerDirectory } from "./customer-engagement/directory";
import { createPostgresEngagementRepository, engagementSchemaSql } from "./customer-engagement/repository";
import { createCustomerProfileService, createPostgresCustomerProfiles, customerProfileSchemaSql } from "./customer-profile";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import type { OrderingState } from "./ordering-contract";
import { phoneVerificationSchemaSql } from "./phone-verification";
import { fixture, operator, root } from "./promotions/promotions.test-fixture";
import { createStorePromotionsService } from "./store-promotions";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Il test richiede il database PostgreSQL locale pizzaos_individual_test.");
}

const schema = `promotion_campaign_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
const storeId = "store-a";
const recipient: IndividualActor = { id: "102", name: "Cliente campagna", email: "campagna@example.test" };

afterAll(async () => {
  await Promise.all(pools.map(pool => pool.end()));
  try {
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await admin.end();
  }
}, 10_000);

async function setup() {
  const [first, second] = pools;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await first.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  await first.query(customerProfileSchemaSql);
  await first.query(engagementSchemaSql);
  const source: OrderingState = { stores: {}, memberships: [{ storeId, email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await first.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(source)]);
  await first.query(entityOrderingSchemaSql);
  await first.query(phoneVerificationSchemaSql);
  const conversion = await convertOrderingStorage(first, { apply: false, environment: "test" });
  await convertOrderingStorage(first, { apply: true, environment: "test", expectedSourceHash: conversion.sourceHash });
  await activateOrderingEntityStorage(first, { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
  await first.query("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [recipient.id, recipient.name, recipient.email]);

  const commerce = await fixture(createEntityOrderingRepository(first));
  const store = await commerce.service.catalog(storeId, root);
  await commerce.service.saveStore(root, { ...store, orderingSubdomain: "promo-test" });
  const primaryOffers = createStorePromotionsService(commerce.options);
  const remoteOffers = createStorePromotionsService({ ...commerce.options, repository: createEntityOrderingRepository(second) });
  const promotion = await primaryOffers.create(operator, storeId, { requestId: "promozione-collegata" });
  const saved = await primaryOffers.save(operator, storeId, promotion.id, { changes: {
    title: { expected: promotion.draft.title, value: "Offerta sulla pizza" },
    caption: { expected: promotion.draft.caption, value: "Disponibile oggi" },
    description: { expected: promotion.draft.description, value: "Scopri la pizza in promozione" },
    productId: { expected: promotion.draft.productId, value: "a" },
    offer: { expected: promotion.draft.offer, value: { kind: "price", value: 800 } },
    inHome: { expected: promotion.draft.inHome, value: true },
  } });
  const published = await primaryOffers.publish(operator, storeId, saved.id, { revision: saved.revision });

  const repositoryOptions = { superadminEmails: [root.email], orderingDomain: "pizzaos.test" };
  const writerRepository = createPostgresEngagementRepository(first, repositoryOptions);
  const workerRepository = createPostgresEngagementRepository(second, repositoryOptions);
  const sender = {
    available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
    send: vi.fn<CustomerCampaignSender["send"]>(async () => "sent"),
    reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => "uncertain"),
  };
  function engagement(pool: Pool, repository: EngagementRepository) {
    return createCustomerEngagementService({
      repository,
      profiles: createCustomerProfileService({ repository: createPostgresCustomerProfiles(pool, { environment: "test" }), now: commerce.options.now }),
      directory: createCustomerDirectory(pool, commerce.service),
      coupons: createCustomerCouponGateway({ repository: createEntityOrderingRepository(pool), superadminEmails: [root.email], now: commerce.options.now }),
      sender,
      admit: async () => undefined,
      now: commerce.options.now,
    });
  }
  const writer = engagement(first, writerRepository);
  await priorCompletion(first, recipient.id, storeId);
  await choose(writer, recipient, storeId, { email: { expected: false, value: true } });
  async function confirm(requestId: string) {
    const draft = await writer.saveCampaign(operator, storeId, {
      requestId,
      title: "Campagna collegata",
      body: "Scopri l’offerta della sede",
      customerIds: [recipient.id],
      couponId: null,
      scheduledAt: null,
      promotionId: published.id,
      channels: ["email"],
    });
    return writer.send(operator, storeId, draft.id, draft.revision, requestId);
  }
  const worker = (repository = workerRepository) => engagement(second, repository);
  return { published, primaryOffers, remoteOffers, workerRepository, worker, writer, sender, confirm };
}

describe("claim della campagna collegata con persistenza PostgreSQL", () => {
  it("ammette dopo un cambio di sola visibilità e blocca l’invio se una sospensione vince prima del claim", async () => {
    const f = await setup();
    const visible = await f.confirm("visibilita-cambiata");
    const hidden = await f.remoteOffers.save(operator, storeId, f.published.id, {
      changes: { inHome: { expected: true, value: false } },
    });
    const stillPublic = await f.remoteOffers.publish(operator, storeId, hidden.id, { revision: hidden.revision });
    await f.worker().dispatch(storeId, visible.id);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.sender.send).toHaveBeenCalledWith(expect.objectContaining({
      channel: "email", customer: recipient, promotion: expect.objectContaining({ id: f.published.id }),
    }));

    const scheduled = await f.confirm("sospensione-prima-del-claim");
    f.sender.send.mockClear();
    let enter = () => {};
    let release = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const paused: EngagementRepository = {
      ...f.workerRepository,
      async transact(kind, id, initial, work, guard) {
        if (guard?.customerId === recipient.id && guard.channel === "email") {
          enter();
          await gate;
        }
        return f.workerRepository.transact(kind, id, initial, work, guard);
      },
    };
    const pending = f.worker(paused).dispatch(storeId, scheduled.id);
    try {
      await Promise.race([entered, pending.then(() => { throw new Error("Il worker non ha raggiunto il claim."); })]);
      await f.primaryOffers.suspend(operator, storeId, stillPublic.id, { revision: stillPublic.revision });
    } finally {
      release();
    }
    await pending;
    expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.writer.preview(operator, storeId, scheduled.id)).toContainEqual(
      expect.objectContaining({ customerId: recipient.id, status: "skipped" }),
    );
  }, 20_000);
});
