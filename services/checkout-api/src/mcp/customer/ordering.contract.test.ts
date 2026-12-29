// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { AssistedCartPreview } from "@pizzaos/domain";
import { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { createOrderingService } from "../../ordering-service";
import { customer, memoryRepository, otherCustomer, root, store, TestPayments } from "../../promotions/promotions.test-fixture";
import type { PrepareAssistedCart } from "./contract";
import { createAssistedOrdering } from "./ordering";
import { assistedCartSchemaSql, createAssistedCartRepository } from "./repository";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
if (databaseUrl) {
  const target = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test dei carrelli assistiti richiede PostgreSQL locale e il database pizzaos_individual_test.");
  }
}

const storeId = "store-a";
const secondStoreId = "store-b";
const orderingSubdomain = "sede-a";
const dayMs = 24 * 60 * 60 * 1000;

const fixtures: Array<{ schema: string; admin: Pool; pools: Pool[] }> = [];
afterEach(async () => {
  for (const { schema, admin, pools } of fixtures.splice(0)) {
    try {
      await Promise.all(pools.map(pool => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  }
});

async function setup() {
  const schema = `assisted_cart_test_${randomUUID().replaceAll("-", "")}`;
  const connection = { connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 2000 };
  const admin = new Pool(connection);
  const scoped = { ...connection, options: `-c search_path=${schema}` };
  const firstPool = new Pool(scoped);
  const secondPool = new Pool(scoped);
  fixtures.push({ schema, admin, pools: [firstPool, secondPool] });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await firstPool.query(assistedCartSchemaSql);
  await secondPool.query("SELECT 1");
  return { pool: firstPool, first: createAssistedCartRepository(firstPool), second: createAssistedCartRepository(secondPool) };
}

function request(): PrepareAssistedCart {
  return {
    requestId: randomUUID(),
    storeId,
    mode: "pickup",
    slotId: "slot",
    lines: [
      { productId: "a", quantity: 1, optionIds: ["extra"] },
      { productId: "b", quantity: 2, optionIds: [] }
    ]
  };
}

function summary(input: PrepareAssistedCart): Omit<AssistedCartPreview, "id" | "expiresAt"> {
  const productPrices: Record<string, number> = { a: 2100, b: 800 };
  const lines = input.lines.map(({ productId, quantity, optionIds }) => ({
    productId, quantity, optionIds, name: productId === "a" ? "Pizza A" : "Pizza B", unitCents: productPrices[productId]
  }));
  return {
    cart: {
      storeId: input.storeId,
      lines: lines.map(({ productId, quantity, optionIds }) => ({ productId, quantity, optionIds, notes: "" })),
      mode: input.mode,
      slotId: input.slotId ?? null,
      notes: ""
    },
    currency: "EUR",
    subtotalCents: lines.reduce((subtotal, line) => subtotal + line.unitCents * line.quantity, 0),
    lines
  };
}

describe.skipIf(!databaseUrl)("Contratto PostgreSQL del carrello assistito", () => {
  it("recupera la ricevuta salvata dopo la perdita della risposta e ignora l’ordine delle proprietà", async () => {
    const { first, second } = await setup();
    const input = request();
    const original = summary(input);
    expect(await first.find(customer.id, input)).toBeNull();
    await first.save(customer.id, input, original);

    const retry: PrepareAssistedCart = {
      lines: input.lines.map(({ productId, quantity, optionIds }) => ({ optionIds, quantity, productId })),
      mode: input.mode,
      storeId: input.storeId,
      requestId: input.requestId,
      slotId: input.slotId
    };
    const recovered = await second.find(customer.id, retry);
    expect(recovered).toMatchObject(original);
    expect(await second.save(customer.id, retry, { ...original, subtotalCents: 5000 })).toEqual(recovered);
  });

  it("converge sulla stessa ricevuta quando entrambi i pool scrivono per la prima volta", async () => {
    const { first, second } = await setup();
    const input = request();
    const preview = summary(input);

    const [left, right] = await Promise.all([
      first.save(customer.id, input, preview),
      second.save(customer.id, input, preview)
    ]);

    expect(left).toEqual(right);
    expect(await second.find(customer.id, input)).toEqual(left);
  });

  it("rifiuta il riutilizzo concorrente della chiave se l’ordine delle righe cambia", async () => {
    const { first, second } = await setup();
    const input = request();
    const reordered = { ...input, lines: [...input.lines].reverse() };
    const [left, right] = await Promise.allSettled([
      first.save(customer.id, input, summary(input)),
      second.save(customer.id, reordered, summary(reordered))
    ]);

    expect([left.status, right.status].sort()).toEqual(["fulfilled", "rejected"]);
    const [winner, loser, saved] = left.status === "fulfilled" ? [input, reordered, left.value] : [
      reordered, input, right.status === "fulfilled" ? right.value : undefined
    ];
    expect(saved).toMatchObject(summary(winner));
    expect(await first.find(customer.id, winner)).toEqual(saved);
    await expect(second.save(customer.id, loser, summary(loser))).rejects.toThrow();
  });

  it("isola account e sede, scade dopo 24 ore e conserva la scadenza durante la lettura", async () => {
    const { pool, first, second } = await setup();
    const input = request();
    const before = await pool.query<{ at: Date }>("SELECT now() AS at");
    const receipt = await first.save(customer.id, input, summary(input));
    const after = await pool.query<{ at: Date }>("SELECT now() AS at");
    const expiry = Date.parse(receipt.expiresAt);
    expect(expiry).toBeGreaterThanOrEqual(before.rows[0].at.getTime() + dayMs);
    expect(expiry).toBeLessThanOrEqual(after.rows[0].at.getTime() + dayMs);

    const missing = await second.read(customer.id, storeId, randomUUID());
    expect(missing).toBeNull();
    expect(await second.read(otherCustomer.id, storeId, receipt.id)).toBe(missing);
    expect(await second.read(customer.id, secondStoreId, receipt.id)).toBe(missing);
    expect(await second.read(customer.id, storeId, receipt.id)).toEqual(receipt);
    expect(await first.read(customer.id, storeId, receipt.id)).toEqual(receipt);

    const otherReceipt = await second.save(otherCustomer.id, input, summary(input));
    expect(otherReceipt.id).not.toBe(receipt.id);
    expect(await first.read(customer.id, storeId, otherReceipt.id)).toBe(missing);
    expect(await first.read(otherCustomer.id, storeId, otherReceipt.id)).toEqual(otherReceipt);

    const aged = await pool.query(
      "UPDATE pizzaos_assisted_carts SET expires_at = now() - interval '1 second' WHERE id = $1",
      [receipt.id]
    );
    expect(aged.rowCount).toBe(1);
    expect(await second.read(customer.id, storeId, receipt.id)).toBe(missing);
  });

  it("prepara consegne anche a saldo zero senza creare ordini, pagamenti o riserve", async () => {
    const { first } = await setup();
    const payments = new TestPayments();
    const service = createOrderingService({
      repository: memoryRepository(),
      payments,
      superadminEmails: [root.email],
      now: () => new Date("2030-01-01T12:00:00.000Z")
    });
    const savedStore = await service.saveStore(root, { ...store(storeId), orderingSubdomain,
      slots: store(storeId).slots.map(slot => ({ ...slot, service: "delivery" as const })) });
    const workspace = await service.menu.workspace(root, storeId);
    const draft = await service.menu.saveDraft(root, storeId, workspace.revision, {
      id: "menu-servizio",
      name: "Menu",
      sections: [{ id: "pizze", name: "Pizze", productIds: ["a", "b", "cent"] }],
      products: savedStore.products.map(product => product.id === "cent" ? { ...product, priceCents: 0 } : product)
    });
    await service.menu.publish(root, storeId, draft.revision, "menu-servizio");
    const catalogBefore = await service.catalog(storeId);
    const inventoryBefore = (await service.catalog(storeId, root)).ingredients;
    const assisted = createAssistedOrdering({ service, repository: first, domain: "ordering.example.test", storeIds: new Set([storeId]) });
    const allStores = createAssistedOrdering({ service, repository: first, domain: "ordering.example.test", storeIds: "all" });
    expect(await allStores.search("")).toEqual(await assisted.search(""));
    expect(await allStores.menu(storeId)).toEqual(await assisted.menu(storeId));

    const input: PrepareAssistedCart = {
      requestId: randomUUID(),
      storeId,
      mode: "delivery", slotId: "slot",
      lines: [{ productId: "a", quantity: 1, optionIds: ["extra"] }]
    };
    const receipt = await assisted.prepare(customer, input);
    expect(receipt).toMatchObject({
      subtotalCents: 2100,
      currency: "EUR",
      lines: [{ productId: "a", quantity: 1, optionIds: ["extra"], unitCents: 2100 }]
    });
    expect(new URL(receipt.url).hostname).toBe(`${orderingSubdomain}.ordering.example.test`);
    const preview = await first.read(customer.id, storeId, receipt.id);
    expect(preview?.cart).toMatchObject({ storeId, mode: "delivery", slotId: "slot" });
    expect(preview?.cart).not.toHaveProperty("address");
    const free = await assisted.prepare(customer, {
      ...input, requestId: randomUUID(), lines: [{ productId: "cent", quantity: 1, optionIds: [] }]
    });
    expect(free.subtotalCents).toBe(0);
    expect(new URL(free.url).hostname).toBe(`${orderingSubdomain}.ordering.example.test`);
    expect(await first.read(customer.id, storeId, free.id)).toMatchObject({ subtotalCents: 0 });
    expect(await service.orders(customer)).toEqual([]);
    expect(payments.creates).toEqual([]);
    expect((await service.catalog(storeId)).slots).toEqual(catalogBefore.slots);
    expect((await service.catalog(storeId, root)).ingredients).toEqual(inventoryBefore);
  });
});
