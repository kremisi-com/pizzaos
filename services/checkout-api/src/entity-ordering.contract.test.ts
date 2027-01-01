// @vitest-environment node
import { orderNoteHold } from './entity-ordering-storage/order-note-hold';
import { purgeOrderNotes } from './entity-ordering-storage/note-retention';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IndividualActor, IndividualCart, IndividualCheckout, IndividualOrder, IndividualStore } from '@pizzaos/domain';
import { checkoutDemand,expireDemand } from "./checkout-demand";
import { checkoutRoads } from "./checkout-roads";
import { createDefaultWeeklyOrderSchedule,materializeSandwich } from '@pizzaos/domain';
import { Pool, type Client } from 'pg';
import Fastify from 'fastify';
import { registerRealtimeRoutes } from './realtime/http';
import { registerPizzaOsMcp } from './mcp/http';
import { registerMenuRoutes } from './menu-http';
import { createPostgresMenuImages } from './menu-images';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from './entity-ordering-repository';
import { createOperationalEmailServices } from './operational-emails/index';
import { createGroupOrderingService } from './group/group-service';
import type { OrderingPayments, OrderingState, ProviderPayment } from './ordering-contract';
import type { OrderingRepositoryHooks } from './postgres-repository';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
  || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const schema = `entity_ordering_${randomUUID().replaceAll('-', '')}`;
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const poolA = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 });
const poolB = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 });
const now = () => new Date('2026-12-02T10:00:00.000Z');
const operator: IndividualActor = { id: 'operator', name: 'Operatore', email: 'operator@example.test' };
const customer = (id: string): IndividualActor => ({ id, name: `Cliente ${id}`, email: `${id}@example.test` });
function store(id = 'A', stock: number | null = 20, capacity = 20): IndividualStore {
  return {
    id, name: `Sede ${id}`, latitude: 45, longitude: 9, acceptingOrders: true, timeZone: 'Europe/Rome',
    outOfStockBehavior: 'disable', deliveryBands: [],
    ingredients: [{ id: 'ingredient-1', name: 'Ingrediente uno', stock }, { id: 'ingredient-2', name: 'Ingrediente due', stock }],
    products: [1, 2].map((index) => ({ id: `product-${index}`, name: `Prodotto ${index}`, description: '',
      priceCents: 1000, available: true, allergens: [], ingredients: { [`ingredient-${index}`]: 1 }, options: [] })),
    slots: [{ id: 'slot-1', startsAt: '2026-12-02T12:00:00.000Z', capacity },
      { id: 'slot-2', startsAt: '2026-12-02T13:00:00.000Z', capacity }],
  };
}
const line = (product = 'product-1') => ({ productId: product, quantity: 1, optionIds: [], notes: '' });
const cart = (storeId = 'A', product = 'product-1', slotId = 'slot-1'): IndividualCart => ({
  storeId, lines: [line(product)], mode: 'pickup', slotId, notes: '',
});
function payments() {
  const intents = new Map<string, ProviderPayment>();
  const createEffects = new Map<string, { request: { orderId: string; totalCents: number; key: string }; payment: ProviderPayment }>();
  const refundEffects = new Map<string, { request: { intentId: string; key: string; amountCents?: number }; refund: { id: string; status: 'succeeded' } }>();
  const create = vi.fn(async (input: { orderId: string; totalCents: number; key: string }) => {
    const previous = createEffects.get(input.key);
    if (previous) { expect(input).toEqual(previous.request); return previous.payment; }
    const payment: ProviderPayment = { id: `pi_${input.key}`, status: 'paid' };
    createEffects.set(input.key, { request: structuredClone(input), payment });
    intents.set(payment.id, payment); return payment;
  });
  const refund = vi.fn(async (input: { intentId: string; key: string; amountCents?: number }) => {
    const previous = refundEffects.get(input.key);
    if (previous) { expect(input).toEqual(previous.request); return previous.refund; }
    const effect = { id: `re_${input.key}`, status: 'succeeded' as const };
    refundEffects.set(input.key, { request: structuredClone(input), refund: effect }); return effect;
  });
  const gateway: OrderingPayments = {
    create, refund,
    read: async (id) => { const payment = intents.get(id); if (!payment) throw new Error('Intent sconosciuto'); return payment; },
    cancel: async (id) => ({ id, status: 'cancelled' }),
    readRefund: async (id) => ({ id, status: 'succeeded' }),
  };
  return { gateway, create, refund, createEffects, refundEffects };
}
function runtime(pool: Pool, payment: ReturnType<typeof payments>, hooks?: OrderingRepositoryHooks, clock = now) {
  const repository = createEntityOrderingRepository(pool, hooks);
  const operational = createOperationalEmailServices({ repository, payments: payment.gateway, now: clock,
    superadminEmails: [operator.email], email: { mode: 'test_open', environment: 'test', from: 'noreply@example.test', sender: { send: async () => {} } },
  });
  const groups = createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments: payment.gateway, now: clock });
  return { service: operational.service, groups, repository };
}
async function setup(stores: IndividualStore[] = [store()], hooks?: OrderingRepositoryHooks, orders: Record<string, IndividualOrder> = {}) {
  const fixtureSchema = `entity_commerce_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA "${fixtureSchema}"`);
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${fixtureSchema}`, max: 4, connectionTimeoutMillis: 2000 }));
  onTestFinished(async () => {
    await Promise.all(pools.map(pool => pool.end()));
    await admin.query(`DROP SCHEMA IF EXISTS "${fixtureSchema}" CASCADE`);
  }, 10000);
  await pools[0]!.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  const source: OrderingState = { stores: Object.fromEntries(stores.map((value) => [value.id, value])), orders, memberships: [], idempotency: {}, events: [], cursor: 0 };
  await pools[0]!.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)', [JSON.stringify(source)]);
  await pools[0]!.query(entityOrderingSchemaSql);
  const dryRun = await convertOrderingStorage(pools[0]!, { apply: false, environment: 'test' });
  expect(dryRun.matches).toBe(true);
  const applied = await convertOrderingStorage(pools[0]!, { apply: true, environment: 'test', expectedSourceHash: dryRun.sourceHash });
  expect(applied.matches).toBe(true); expect(applied.applied).toBe(true);
  const activation = await activateOrderingEntityStorage(pools[0]!, { environment: 'test', expectedSourceHash: dryRun.sourceHash, writersStopped: true });
  expect(activation.mode).toBe('entities');
  const payment = payments();
  return { a: runtime(pools[0]!, payment, hooks), b: runtime(pools[1]!, payment, hooks), pools, payment };
}
async function request(service: ReturnType<typeof runtime>['service'], actor: IndividualActor, value = cart(), key = randomUUID()): Promise<IndividualCheckout> {
  const quoted = await service.quote(value, actor);
  return { cart: value, fingerprint: quoted.fingerprint, phone: '+390000000000', method: 'cash', idempotencyKey: key };
}
async function complete(service: ReturnType<typeof runtime>['service'], orderId: string) {
  for (const action of ['accept', 'prepare', 'ready', 'complete'] as const) await service.action(operator, orderId, { action });
}
function historicalOrder(id: string): IndividualOrder {
  return {
    id, storeId: 'A', customerId: 'historical-other', cart: cart('A', 'product-1', 'old-slot'),
    quote: { fingerprint: 'historical-fingerprint', subtotalCents: 1000, deliveryCents: 0, totalCents: 1000,
      slotId: 'old-slot', slotStartsAt: '2026-11-01T12:00:00.000Z',
      lines: [{ productId: 'product-1', name: 'Nome storico', quantity: 1, unitCents: 1000, optionIds: [], notes: '' }] },
    contact: { name: 'Cliente storico', email: 'historical@example.test', phone: '+390000000000' },
    status: 'completed', payment: 'cash_paid', method: 'cash', notes: 'Nota storica',
    createdAt: '2026-11-01T10:00:00.000Z', submittedAt: '2026-11-01T10:00:00.000Z', acceptanceDeadline: null,
    reservationExpiresAt: null, reservationReleased: true, unavailableProductIds: [], providerIntentId: null,
    refundId: null, refundAttempt: 0, revision: 1,
  };
}
function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}
async function bounded<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Attesa test oltre il limite')), ms);
  })]); } finally { clearTimeout(timer); }
}

beforeAll(async () => {
  const identity = await admin.query<{ database: string }>('SELECT current_database() AS database');
  expect(identity.rows[0]?.database).toBe('pizzaos_individual_test');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await poolA.query(entityOrderingSchemaSql);
}, 10000);
afterAll(async () => {
  await Promise.all([poolA.end(), poolB.end()]);
  try {
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  }
  finally { await admin.end(); }
}, 10000);

describe('writer commerciale canonico per entità', () => {
  it('conserva il listino tra pool con una sola proroga e blocca il checkout scaduto fino alla conferma', async () => {
    const source = store();
    source.menu = { id: 'published', name: 'Menu', sections: [{ id: 'products', name: 'Prodotti', productIds: source.products.map(product => product.id) }] };
    const { a, b, pools, payment } = await setup([source]);
    const token = randomUUID();
    const rows = [{ ...line(), notes: 'Ben cotta' }];
    const started = await a.service.cartPrices!('A', { token, action: 'start', lines: rows, expectedUnitCents: 1000 });
    await b.service.menu!.updatePublished!(operator, 'A', {
      menuId: source.menu.id, changes: [{ path: ['products', 'product-1', 'priceCents'], expected: 1000, value: 1200 }]
    });
    expect(await b.service.quote({ ...cart(), priceToken: token })).toMatchObject({ subtotalCents: 1000 });
    expect(await a.service.quote(cart())).toMatchObject({ subtotalCents: 1200 });
    const extend = { token, action: 'extend' as const, lines: rows, revision: started.revision };
    const attempts = await Promise.allSettled([a.service.cartPrices!('A', extend), b.service.cartPrices!('A', extend)]);
    expect(attempts.map(attempt => attempt.status).sort()).toEqual(['fulfilled', 'rejected']);
    const extended = await b.service.cartPrices!('A', { token, action: 'read', lines: rows });
    expect(extended).toMatchObject({ expiresAt: '2026-12-02T10:20:00.000Z', canExtend: false });

    const alice = customer('alice');
    const draft = { ...cart(), priceToken: token, lines: rows };
    const stale = await request(a.service, alice, draft);
    const late = runtime(pools[1]!, payment, undefined, () => new Date('2026-12-02T10:20:00.000Z')).service;
    await expect(late.checkout(alice, stale)).rejects.toMatchObject({ code: 'price_changed' });
    expect(await late.customerAttempt!(alice, 'A', stale.idempotencyKey)).toBeNull();
    expect(await late.orders(operator, 'A')).toHaveLength(0);
    const review = await late.cartPrices!('A', { token, action: 'read', lines: rows });
    expect(review).toMatchObject({
      reviewRequired: true, changes: [{ previousUnitCents: 1000, currentUnitCents: 1200 }],
    });
    await late.cartPrices!('A', { token, action: 'renew', lines: rows, revision: review.revision });
    const { order } = await late.checkout(alice, await request(late, alice, draft));
    expect(order.quote).toMatchObject({ totalCents: 1200, lines: [{ notes: 'Ben cotta' }] });
    expect(await late.orders(operator, 'A')).toHaveLength(1);
  }, 15000);
  it.each(['meal', 'box', 'box-included', 'box-repeat'])('salva e recupera un checkout misto carta con composizione %s', async mode => {
    const configuration = store();
    const pizza = configuration.products[0]!;
    pizza.productType = 'pizza';
    pizza.pizza = { kind: 'taste', sourceId: pizza.id, defaultSelections: [], includedToppings: [
      { sourceId: 'topping', ingredientIds: ['ingredient-1'], food: { contains: [], mayContain: [] } }
    ] };
    const sandwich = materializeSandwich({ ...structuredClone(configuration.products[1]!), id: 'sandwich', productType: 'sandwich' }, configuration.ingredients);
    configuration.products.push(sandwich, { ...structuredClone(pizza), id: 'formula', pizza: { kind: 'formula', sourceId: 'formula', defaultSelections: [] }, groups: [] });
    const included = mode === 'box-included'; const repeated = mode === 'box-repeat';
    configuration.products.push({ id: 'box', name: 'Box', description: '', priceCents: 1500, available: true,
      allergens: [], ingredients: {}, options: [], productType: mode === 'meal' ? 'meal' : 'box', meal: {
        ...(included ? { included: [{ productId: pizza.id }, { productId: sandwich.id }] } : {}), steps: included ? [] : [
          { id: 'pizza', name: 'Pizza', ...(repeated ? { min: 2, max: 2, allowRepeat: true } : {}), alternatives: [{ productId: pizza.id, priceCents: 0 }] },
          { id: 'sandwich', name: 'Panino', alternatives: [{ productId: sandwich.id, priceCents: 100 }] },
          { id: 'product', name: 'Prodotto', alternatives: [{ productId: 'product-2', priceCents: 0 }] }
        ] } });
    const { a, b, payment } = await setup([configuration]); const alice = customer('alice');
    const composition: IndividualCart = { ...cart(), lines: [line('product-2'), line('sandwich'), line(pizza.id), line('formula'),
      { productId: 'box', quantity: 1, notes: '', optionIds: [], mealSelections: included ? [] : [
        { stepId: 'pizza', productId: pizza.id, removedIngredientIds: [], notes: 'Ben cotta', ...(repeated ? { quantity: 2 } : {}) },
        { stepId: 'sandwich', productId: sandwich.id, removedIngredientIds: ['ingredient-2'], notes: '' },
        { stepId: 'product', productId: 'product-2', removedIngredientIds: [], notes: '' }
      ] }] };
    const input = { ...await request(a.service, alice, composition), method: 'card' as const };
    const sent = await a.service.checkout(alice, input);
    const recovered = await b.service.checkout(alice, input);
    expect(recovered.order.id).toBe(sent.order.id);
    expect(recovered.order.quote).toStrictEqual(sent.order.quote);
    expect(recovered.order.quote.lines[4]?.composition?.mealSteps?.[0]).toMatchObject({ productId: pizza.id, notes: included ? '' : 'Ben cotta' });
    expect(payment.createEffects.size).toBe(1);
    expect(await b.service.orders(alice)).toHaveLength(1);
  }, 15000);
  it('rifiuta storage non attivato senza fallback automatico', async () => {
    const repository = createEntityOrderingRepository(poolA);
    await expect(repository.read!(() => null))
      .rejects.toMatchObject({ code: 'service_unavailable' });
  });

  for (const limiting of ['stock', 'slot'] as const) {
    it(`due pool contendono l’ultima disponibilità ${limiting} e la riutilizzano dopo rifiuto e annullamento`, async () => {
      const { a, b } = await setup([store('A', limiting === 'stock' ? 1 : null, limiting === 'slot' ? 1 : 20)]);
      const alice = customer('alice'); const bob = customer('bob');
      const [inputA, inputB] = await Promise.all([request(a.service, alice), request(b.service, bob)]);
      const outcomes = await bounded(Promise.allSettled([a.service.checkout(alice, inputA), b.service.checkout(bob, inputB)]));
      expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const failure = outcomes.find((result) => result.status === 'rejected');
      const error = failure?.status === 'rejected' ? failure.reason as { code?: string } : null;
      if (limiting === 'slot') expect(error?.code).toBe('slot_unavailable');
      else expect(error?.code).toMatch(/^(inventory_changed|product_unavailable)$/);
      const orders = await a.service.orders(operator, 'A');
      expect(orders).toHaveLength(1);
      const first = orders[0]!;
      const [loser, lostInput] = outcomes[0].status === 'rejected' ? [alice, inputA] : [bob, inputB];
      expect(await b.service.customerAttempt!(loser, 'A', lostInput.idempotencyKey)).toBeNull();
      expect(await b.service.action(operator, first.id, { action: 'cancel' }))
        .toMatchObject({ status: 'cancelled', reservationReleased: true });

      const retry = await request(a.service, loser, lostInput.cart);
      const [left, right] = await Promise.all([
        a.service.checkout(loser, retry), b.service.checkout(loser, structuredClone(retry)),
      ]);
      expect(left.order.id).toBe(right.order.id);
      expect(left.order.id).not.toBe(first.id);
      expect(await b.service.customerAttempt!(loser, 'A', retry.idempotencyKey))
        .toMatchObject({ order: { id: left.order.id, status: 'awaiting_acceptance' } });
      await a.service.action(operator, first.id, { action: 'cancel' });
      await expect(b.service.quote(lostInput.cart, loser)).rejects.toMatchObject({ code: error!.code });
      expect(await a.service.action(loser, left.order.id, { action: 'cancel' }, true))
        .toMatchObject({ status: 'cancelled', reservationReleased: true });
      expect((await b.service.quote(lostInput.cart, loser)).fingerprint).toBe(retry.fingerprint);
      expect(await b.service.orders(operator, 'A')).toHaveLength(2);
    }, 15000);
  }

  it('rivalida il ciclo del forno al checkout e propone il primo ritiro ancora preparabile', async () => {
    const source = store();
    source.products[0]!.pizza = { kind: 'formula', sourceId: 'p', defaultSelections: [] };
    source.orderSchedule = { ...createDefaultWeeklyOrderSchedule(), services: {
      week: Array.from({ length: 7 }, () => ({ kitchen: [{ from: 630, until: 720 }], pickup: [{ from: 660, until: 720 }], delivery: [] })),
      exceptions: {}, ovens: [{ id: 'oven', size: 1, cycle: 15 }], interval: 15, deliveryLead: 0, age: 30, reserve: 0,
    } };
    const { pools, payment } = await setup([source]);
    const early = runtime(pools[0]!, payment, undefined, () => new Date('2026-12-02T10:30:00+01:00')).service;
    const late = runtime(pools[1]!, payment, undefined, () => new Date('2026-12-02T11:10:00+01:00')).service;
    const alice = customer('alice');
    const slots = (await early.catalog('A')).slots;
    for (const minute of ['00', '15']) {
      const start = new Date(`2026-12-02T11:${minute}:00+01:00`).toISOString();
      const slot = slots.find(item => item.startsAt === start && item.service === 'pickup')!;
      const stale = await request(early, alice, cart('A', 'product-1', slot.id));
      await expect(late.checkout(alice, stale)).rejects.toMatchObject({ code: 'slot_unavailable' });
      await expect(late.quote(stale.cart, alice)).rejects.toMatchObject({ code: 'slot_unavailable' });
    }
    expect(await late.orders(operator, 'A')).toHaveLength(0);
    const input = await request(late, alice, { ...cart(), slotId: null });
    const { order } = await late.checkout(alice, input);
    expect(order.quote.slotStartsAt).toBe('2026-12-02T10:30:00.000Z');
    expect(await late.orders(operator, 'A')).toHaveLength(1);
  }, 15000);

  it('completed conserva occupazione originaria mentre annullato libera lo slot', async () => {
    const { a, b } = await setup([store('A', null, 1)]);
    const alice = customer('alice'); const bob = customer('bob');
    const [inputA, inputB] = await Promise.all([request(a.service, alice), request(b.service, bob)]);
    const first = await a.service.checkout(alice, inputA); await complete(a.service, first.order.id);
    await expect(b.service.checkout(bob, inputB)).rejects.toMatchObject({ code: 'slot_unavailable' });
    const cancellationInput = await request(a.service, alice, cart('A', 'product-1', 'slot-2'));
    const cancellation = await a.service.checkout(alice, cancellationInput);
    await a.service.action(operator, cancellation.order.id, { action: 'cancel' });
    const retry = await request(b.service, bob, cart('A', 'product-1', 'slot-2'));
    expect((await b.service.checkout(bob, retry)).order.cart.slotId).toBe('slot-2');
  }, 15000);

  it('dopo la pulizia il gruppo recupera il risultato originale senza rigenerare note', async () => {
    const { a, b, pools } = await setup();
    const access = { actor: customer('host') };
    const group = await a.groups.create(access, { storeId: 'A', lines: [{ ...line(), notes: 'CANARY-person' }], idempotencyKey: 'privacy-group' });
    const closed = await a.groups.close(access, group.id, { revision: group.revision });
    const fulfillment = { mode: 'pickup' as const, slotId: 'slot-1', notes: 'CANARY-fulfillment' };
    const quote = await a.groups.quote(access, group.id, { revision: closed.revision, fulfillment });
    const input = { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: '+390000000000', method: 'cash' as const, idempotencyKey: 'privacy-checkout' };
    const { order } = await a.groups.checkout(access, group.id, input);
    await complete(a.service, order.id);
    await pools[0]!.query("UPDATE ordering_entity_note_retention SET closed_at=now()-interval '169 hours'");
    expect(await purgeOrderNotes(pools[0]!)).toBe(1);
    const recovered = await b.groups.recover(access, group.id);
    expect(recovered.order.id).toBe(order.id);
    for (const field of ['production', 'operatorEdits', 'operationalSequence', 'riderMinutes']) expect(recovered.order).not.toHaveProperty(field);
    expect(JSON.stringify(recovered)).not.toContain('CANARY');
    expect((await b.groups.checkout(access, group.id, input)).order.id).toBe(order.id);
    await expect(b.groups.checkout(access, group.id, { ...input, phone: '+390000000001' })).rejects.toThrow();
    expect((await pools[1]!.query("SELECT namespace FROM ordering_entity_records WHERE document::text LIKE '%CANARY-%'")).rows).toEqual([]);
  });

  it('un rimborso tardivo segue il vecchio ordine senza cancellare il nuovo carrello del gruppo', async () => {
    const { a, pools } = await setup();
    const pool = pools[0]!, alice = customer('alice');
    const { order } = await a.service.checkout(alice, await request(a.service, alice));
    await complete(a.service, order.id);
    await pool.query("UPDATE ordering_entity_note_retention SET closed_at=now()-interval '169 hours'");
    await pool.query("UPDATE ordering_entity_order_index SET group_id='reopened' WHERE id=$1", [order.id]);
    for (const [id, orderId] of [['previous', order.id], ['active', null]]) {
      const notification = id + ':refunded:1';
      for (const [namespace, link, value] of [
        ['ordering-group-payment', orderId, { id, orderId, quotedLines: [{ notes: id }] }],
        ['ordering-groupPaymentNotifications', null, { id: notification, lines: [{ notes: id }] }],
        ['ordering-operationalEmails-messages', 'reopened', { orderId: 'reopened', key: JSON.stringify(['group', notification, 'refund_succeeded', 1]), subject: 'Rimborso', text: id }]
      ] as const) {
        await pool.query(`INSERT INTO ordering_entity_records(namespace,id,version,group_id,order_id,document)
          VALUES ($1,$2,1,'reopened',$3,$4)`, [namespace, id, link, JSON.stringify({ value })]);
      }
    }
    await purgeOrderNotes(pool);
    const rows = await pool.query("SELECT id,document->'value' AS data FROM ordering_entity_records WHERE group_id='reopened'");
    for (const row of rows.rows) {
      const text = row.data.text ?? row.data.quotedLines?.[0].notes ?? row.data.lines[0].notes;
      expect(text).toBe(row.id === 'active' ? 'active' : row.data.text ? 'Rimborso' : '');
    }
  });

  it('preserva bozze attive e contestazioni, cancella copie alla scadenza senza ripristino al retry', async () => {
    const { a, b, pools, payment } = await setup();
    const pool = pools[0]!, alice = customer('alice');
    const input = await request(a.service, alice, { ...cart(), notes: 'CANARY-original', lines: [{ ...line(), notes: 'CANARY-line' }] });
    const { order } = await a.service.checkout(alice, input);
    await a.service.notes(alice, order.id, 'Senza olive');
    const copies = async () => (await pool.query("SELECT namespace FROM ordering_entity_records WHERE document::text LIKE '%CANARY-%'")).rows.map(row => row.namespace);
    expect(await copies()).toEqual(['ordering-orders']);
    expect(await purgeOrderNotes(pool)).toBe(0);
    await complete(a.service, order.id);
    expect(await purgeOrderNotes(pool)).toBe(0);
    const edit = (notes: string, instructions: string[], requestIds: string[] = []) => ({
      previous: { lines: [{ productId: 'product-1', notes, composition: { choices: [{ name: 'Senza olive' }] } }] },
      production: { work: [{ requestIds, items: [{ id: order.id + ':0', productId: 'product-1', instructions }] }] }
    });
    const edits = [
      edit('CANARY-line', ['CANARY-line', 'Senza olive'], ['ready:first']),
      edit('Senza olive', ['Senza olive', 'Senza olive']),
      edit('', ['Senza olive']),
      edit('', ['CANARY-line', 'Senza olive'], ['ready:first'])
    ];
    await pool.query(`UPDATE ordering_entity_records SET document=jsonb_set(document,'{value,operatorEdits}', $2::jsonb)
      WHERE namespace='ordering-orders' AND order_id=$1`, [order.id, JSON.stringify(edits)]);
    await pool.query("UPDATE ordering_entity_note_retention SET closed_at=now()-interval '168 hours'");
    const key = { storeId: 'A', orderId: order.id };
    await expect(orderNoteHold(pool, { ...key, storeId: 'B', action: 'hold' })).rejects.toThrow();
    const held = await orderNoteHold(pool, { ...key, action: 'hold' });
    expect(held?.heldAt).toBeTruthy();
    await expect(orderNoteHold(pool, { ...key, action: 'release', expectedHeldAt: '2020-01-01' })).rejects.toThrow();
    expect(await purgeOrderNotes(pool)).toBe(0);
    expect(await copies()).toEqual(['ordering-orders']);
    await orderNoteHold(pool, { ...key, action: 'release', expectedHeldAt: held!.heldAt! });
    expect(await purgeOrderNotes(pools[1]!)).toBe(1);
    expect(await purgeOrderNotes(pool)).toBe(0);
    await expect(orderNoteHold(pool, { ...key, action: 'hold' })).rejects.toThrow();
    const replay = await b.service.checkout(alice, input);
    expect(replay.order).toMatchObject({ id: order.id, status: 'completed', notes: '', quote: { totalCents: order.quote.totalCents } });
    expect(await copies()).toEqual([]);
    expect(replay.order).not.toHaveProperty('operatorEdits');
    const history = await pool.query("SELECT document#>'{value,operatorEdits}' AS edits FROM ordering_entity_records WHERE namespace='ordering-orders' AND order_id=$1", [order.id]);
    expect(history.rows[0].edits).toHaveLength(4);
    for (const version of history.rows[0].edits) expect(version.production.work[0].items[0].instructions).toEqual(['Senza olive']);
    expect(payment.create).not.toHaveBeenCalled();
    expect(payment.refund).not.toHaveBeenCalled();
  });

  it('doppio invio e restart recuperano lo stesso ordine; payload diverso stessa chiave confligge', async () => {
    const { a, b, pools, payment } = await setup(); const alice = customer('alice');
    const input = { ...await request(a.service, alice), method: 'card' as const };
    const outcomes = await bounded(Promise.all([a.service.checkout(alice, input), b.service.checkout(alice, input)]));
    expect(outcomes[0]?.order.id).toBe(outcomes[1]?.order.id);
    expect(payment.createEffects.size).toBe(1);
    expect([...payment.createEffects.values()][0]?.request).toMatchObject({ orderId: outcomes[0]?.order.id, totalCents: 1000 });
    expect(new Set(payment.create.mock.calls.map(([value]) => value.key)).size).toBe(1);
    const restarted = runtime(pools[1]!, payment);
    expect((await restarted.service.checkout(alice, input)).order.id).toBe(outcomes[0]?.order.id);
    await expect(restarted.service.checkout(alice, { ...input, phone: '+390000000001' }))
      .rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(payment.createEffects.size).toBe(1);
    expect(await restarted.service.orders(alice)).toHaveLength(1);
  }, 15000);

  it('giacenza e dose null non inventano consumi al completamento', async () => {
    const configuration = store('A', null);
    configuration.products[0]!.ingredients['ingredient-1'] = null;
    const { a, b } = await setup([configuration]); const alice = customer('alice');
    const result = await a.service.checkout(alice, await request(a.service, alice));
    await complete(a.service, result.order.id);
    expect((await b.service.catalog('A', operator)).ingredients.find((ingredient) => ingredient.id === 'ingredient-1')?.stock).toBeNull();
  }, 15000);

  it('nota target non trasferisce mille ordini storici e riceve un draft locale', async () => {
    const orders = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => {
      const id = `historical-${index}`; return [id, historicalOrder(id)];
    }));
    const batches: { operation: 'read' | 'write'; entityKind: string; rows: number }[] = [];
    const tracking: { targetId?: string } = {}; let checkedLocalDraft = false;
    const hooks: OrderingRepositoryHooks = {
      observeEntityBatch: (batch) => { batches.push(batch); },
      beforeCommit: async (_connection, context) => {
        const targetId = tracking.targetId;
        if (targetId && context.after.orders[targetId]?.notes === 'Nota aggiornata isolata') {
          expect(Object.keys(context.before.orders)).toEqual([targetId]);
          expect(Object.keys(context.after.orders)).toEqual([targetId]); checkedLocalDraft = true;
        }
      },
    };
    const { a, b } = await setup([store('A', null)], hooks, orders); const alice = customer('alice');
    batches.length = 0;
    const result = await a.service.checkout(alice, await request(a.service, alice)); tracking.targetId = result.order.id;
    expect(batches.filter((batch) => batch.entityKind === 'orders' && batch.operation === 'read')
      .reduce((sum, batch) => sum + batch.rows, 0)).toBeLessThanOrEqual(20);
    batches.length = 0;
    await b.service.notes(alice, result.order.id, 'Nota aggiornata isolata');
    expect(checkedLocalDraft).toBe(true);
    const reads = batches.filter((batch) => batch.entityKind === 'orders' && batch.operation === 'read');
    const writes = batches.filter((batch) => batch.entityKind === 'orders' && batch.operation === 'write');
    expect(reads.length).toBeGreaterThan(0); expect(writes.length).toBeGreaterThan(0);
    expect(reads.reduce((sum, batch) => sum + batch.rows, 0)).toBeLessThanOrEqual(8);
    expect(writes.reduce((sum, batch) => sum + batch.rows, 0)).toBeLessThanOrEqual(2);
    for (const batch of batches) {
      expect(Object.keys(batch).sort()).toEqual(['entityKind', 'operation', 'rows']);
      expect(Number.isInteger(batch.rows)).toBe(true); expect(batch.rows).toBeGreaterThanOrEqual(0);
    }
  }, 30000);

  for (const sameStore of [true, false]) {
    it(`note disgiunte avanzano mentre altra transazione è sospesa: ${sameStore ? 'stessa sede' : 'sedi diverse'}`, async () => {
      const entered = gate(); const release = gate(); const suspended = `hold-${randomUUID()}`;
      const hooks: OrderingRepositoryHooks = { beforeCommit: async (_connection, context) => {
        if (Object.values(context.after.orders).some((order) => order.notes === suspended)) {
          entered.release(); await release.promise;
        }
      } };
      const { a, b } = await setup([store('A'), store('B')], hooks);
      const alice = customer('alice'); const bob = customer('bob');
      const first = await a.service.checkout(alice, await request(a.service, alice));
      const target = cart(sameStore ? 'A' : 'B', 'product-2', 'slot-2');
      const second = await b.service.checkout(bob, await request(b.service, bob, target));
      const writing = a.service.notes(alice, first.order.id, suspended); void writing.catch(() => {});
      try {
        await bounded(Promise.race([entered.promise, writing]));
        await bounded(b.service.notes(bob, second.order.id, 'Nota indipendente'));
      } finally { release.release(); await bounded(writing); }
      expect((await b.service.orders(operator, sameStore ? 'A' : 'B')).find((order) => order.id === second.order.id)?.notes).toBe('Nota indipendente');
    }, 15000);
  }

  it('un solo posto fra gruppo e singolo su pool distinti, senza addebiti',async()=>{
    const value=store();
    value.products[0]!.pizza={kind:"formula",sourceId:"p",defaultSelections:[]};
    value.orderSchedule={...createDefaultWeeklyOrderSchedule(),services:{
      week:Array.from({length:7},()=>({kitchen:[{from:690,until:780}],pickup:[{from:720,until:780}],delivery:[]})),
      exceptions:{},ovens:[{id:"f",size:1,cycle:15}],interval:15,deliveryLead:0,age:30,reserve:0
    }};
    const {a,b,payment}=await setup([value]);
    const access={actor:customer("group")},bob=customer("individual");
    const group=await a.groups.create(access,{storeId:"A",lines:[line()],idempotencyKey:"start-group"});
    const closed=await a.groups.close(access,group.id,{revision:group.revision});
    const slotId=(await b.service.catalog("A")).slots[0]!.id;
    const fulfillment={mode:"pickup" as const,slotId,notes:""};
    const quote=await a.groups.quote(access,group.id,{revision:closed.revision,fulfillment});
    const input=await request(b.service,bob,cart("A","product-1",slotId));
    const results=await Promise.allSettled([
      a.groups.checkout(access,group.id,{revision:quote.revision,fingerprint:quote.quote.fingerprint,
        fulfillment,phone:"+390000000000",method:"cash",idempotencyKey:"group-order"}),
      b.service.checkout(bob,input)
    ]);
    expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    expect(results.find(r=>r.status==="rejected")).toMatchObject({reason:{code:"slot_unavailable"}});
    expect(payment.createEffects.size).toBe(0);
    expect(await a.service.orders(operator,"A")).toHaveLength(1);
  },15000);

  it('deduplica sessioni, scadenze concorrenti e quota stradale tra processi',async()=>{
    const {pools}=await setup();
    const [a,b]=[pools[0]!,pools[1]!];
    const sample={store:"A",day:"2026-12-02",hour:19,mode:"pickup",preference:"19:00",reason:"oven",offered:true,selected:null};
    const session=randomUUID();
    const service=checkoutDemand(a,async()=>{},"test");
    const load={samples:1,pizzas:4,ovenUnits:5,mapped:1,"department:oven":5};
    await service.save(session,{...sample,load},false);
    await service.save(session,{...sample,load:{...load,pizzas:1},preference:"19:15",selected:"19:15",reason:"available"},true);
    await service.save(session,sample,false);
    for (const [id,status,payment] of [["card","accepted","paid"],["rejected","cancelled","failed"],["pending","pending_payment","processing"]] as const){
      await service.save(randomUUID(),{...sample,orderRef:service.ref("A",id),selected:"19:00"},true);
      await a.query(`INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment,created_at,submitted_at)
        VALUES($1,'A','x',$2,$3,$4,$5)`,[id,status,payment,new Date().toISOString(),payment==="paid"?new Date().toISOString():null]);
    }
    const old=new Date(Date.now()-60000).toISOString();
    await a.query("INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment,created_at,submitted_at) VALUES('earlier','B','x','accepted','paid',$1,$1)",[old]);
    const late=randomUUID();
    await service.save(late,{...sample,store:"B"},false);
    await service.save(late,{...sample,store:"B",orderRef:service.ref("B","earlier"),createdAt:old},true);
    const expiry=await a.query("SELECT expires_at FROM checkout_demand WHERE store_id='B'");
    expect(expiry.rows[0].expires_at.getTime()).toBe(Date.parse(old)+86400000);
    await a.query("UPDATE checkout_demand SET expires_at=date_trunc('milliseconds',now())");
    await Promise.all([expireDemand(a,"test"),expireDemand(b,"test")]);
    expect((await a.query("SELECT * FROM checkout_demand")).rowCount).toBe(0);
    expect((await b.query("SELECT * FROM checkout_demand_daily WHERE store_id='A'")).rows).toMatchObject([{attempts:4,offers:4,conversions:2,alternatives:1,failed:1,pending:1}]);
    expect((await b.query("SELECT conversions FROM checkout_demand_daily WHERE store_id='B'")).rows).toEqual([{conversions:1}]);
    expect((await a.query("SELECT requested_load FROM checkout_demand_daily WHERE store_id='A'")).rows[0].requested_load).toEqual(load);
    expect((await a.query("SELECT requested_load FROM checkout_demand_daily WHERE store_id='B'")).rows[0].requested_load).toBeNull();
    await service.save(randomUUID(),{...sample,load},false);
    // Keep the database clock fixed across the read and deletion, including sub-millisecond precision.
    const expiryTransaction = await a.connect();
    try {
      await expiryTransaction.query("BEGIN");
      await expiryTransaction.query("UPDATE checkout_demand SET expires_at=now()");
      await expireDemand(expiryTransaction,"test");
      expect((await expiryTransaction.query("SELECT * FROM checkout_demand")).rowCount).toBe(0);
      await expiryTransaction.query("COMMIT");
    } catch (error) {
      await expiryTransaction.query("ROLLBACK");
      throw error;
    } finally {
      expiryTransaction.release();
    }
    expect((await a.query("SELECT requested_load FROM checkout_demand_daily WHERE store_id='A'")).rows[0].requested_load)
      .toEqual({samples:2,pizzas:8,ovenUnits:10,mapped:2,"department:oven":10});
    const fetcher=vi.fn(async()=>Response.json([]));
    await Promise.all([a,b].map(pool=>checkoutRoads(pool,"key",2,fetcher)({latitude:41,longitude:12},{latitude:41.1,longitude:12})));
    expect(fetcher).toHaveBeenCalledTimes(2);
  },15000);

  it('quota rimborsata dopo completed conserva comanda e rimborsa una volta il finanziatore', async () => {
    const { a, b, payment } = await setup(); const alice = customer('alice'); const access = { actor: alice };
    const group = await a.groups.create(access, { storeId: 'A', lines: [line()], idempotencyKey: 'group-create' });
    const share = await a.groups.payShare(access, group.id, { revision: group.revision, idempotencyKey: 'share-pay' });
    const paid = share.payment.status === 'paid' ? share : await b.groups.reconcileShare(access, group.id, share.payment.id);
    expect(paid.payment.status).toBe('paid');
    const closed = await a.groups.close(access, group.id, { revision: paid.group.revision });
    const fulfillment = { mode: 'pickup' as const, slotId: 'slot-1', notes: '' };
    const quote = await a.groups.quote(access, group.id, { revision: closed.revision, fulfillment });
    const result = await a.groups.checkout(access, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint,
      fulfillment, phone: '+390000000000', method: 'cash', idempotencyKey: 'group-checkout' });
    await complete(a.service, result.order.id);
    const original = (await a.service.orders(operator, 'A')).find((order) => order.id === result.order.id);
    const refundInput = { paymentId: paid.payment.id, idempotencyKey: 'group-refund' };
    await a.groups.refund(operator, group.id, refundInput); await b.groups.refund(operator, group.id, refundInput);
    const restored = (await b.service.orders(operator, 'A')).find((order) => order.id === result.order.id);
    expect(restored).toMatchObject({ status: 'completed', createdAt: original?.createdAt, submittedAt: original?.submittedAt, quote: original?.quote });
    expect(payment.refundEffects.size).toBe(1);
    const financed = [...payment.createEffects.values()][0];
    const refunded = [...payment.refundEffects.values()][0];
    expect(refunded?.request.intentId).toBe(financed?.payment.id);
    expect(refunded?.request.amountCents ?? financed?.request.totalCents).toBe(paid.payment.amountCents);
    expect(new Set(payment.refund.mock.calls.map(([value]) => value.key)).size).toBe(1);
    expect((await b.groups.operations(operator, 'A')).find((value) => value.id === group.id)?.payments.find((value) => value.id === paid.payment.id)?.status).toBe('refunded');
  }, 15000);
});

it('traffico PostgreSQL di catalogo, gruppo, sessione, live e foto', async () => {
  const stores = ['A', 'B'].map(id => {
    const value = store(id);
    if (id === 'B') value.acceptingOrders = false;
    value.ingredients = Array.from({ length: 60 }, (_, i) => ({ id: 'ingredient-' + (i + 1), name: 'Ingrediente ' + i, stock: 20 }));
    value.products = Array.from({ length: 100 }, (_, i) => ({
      ...value.products[0]!, id: 'product-' + (i + 1), name: 'Prodotto ' + i, description: 'Descrizione '.repeat(8), imageId: 'image-' + i
    }));
    value.menu = { id: 'published', name: 'Menu', sections: [{ id: 'products', name: 'Prodotti', productIds: value.products.map(p => p.id) }] };
    return value;
  });
  const { a, pools } = await setup(stores);
  const pool = pools[0]!;
  const images = createPostgresMenuImages(pool);
  await pool.query("INSERT INTO ordering_menu_images(store_id,id,type,bytes) SELECT 'A','image-'||i,'image/png','x' FROM generate_series(0,99) i");
  await pool.query("INSERT INTO ordering_menu_images(store_id,id,type,bytes) SELECT 'B','image-'||i,'image/png','x' FROM generate_series(0,100) i");
  for (const value of stores) {
    for (let i = 0; i < 2; i++) await a.service.menu!.saveDraft(operator, value.id, i,
      { ...value.menu!, id: 'draft-' + i, name: 'Bozza ' + i, products: value.products });
  }
  const access = { actor: customer('alice') };
  const group = await a.groups.create(access, { storeId: 'A', lines: [line()], idempotencyKey: 'group-create' });
  const app = Fastify();
  const origin = 'https://example.test';
  const authenticate = async () => operator;
  registerRealtimeRoutes(app, { pool, repository: a.repository, authenticate, origins: [origin], superadminEmails: [],
    url: origin, database: 'pizzaos_individual_test', secret: 'nrt_live_1' + Buffer.alloc(32, 7).toString('base64url') });
  registerPizzaOsMcp(app, { resource: origin + '/mcp', issuer: origin, service: a.service, images, verify: authenticate });
  registerMenuRoutes(app, { service: a.service, authenticate, menuImages: images });
  let bytes = 0, queries = 0;
  const connection = await pool.connect();
  const clients = new Set([connection]);
  pool.on('acquire', client => clients.add(client));
  const protocol = (connection as Client).connection;
  connection.release();
  protocol.stream.on('data', (chunk: Buffer) => { bytes += chunk.length; });
  protocol.on('readyForQuery', () => { queries++; });
  const limits = {
    session: [2000, 6], stores: [140000, 28], catalog: [70000, 17], context: [120000, 32], group: [120000, 30],
    workspace: [110000, 9], image: [12000, 9], live: [3000, 10], draft: [160000, 40], mcp: [250000, 50]
  } as const;
  async function measure<T>(name: keyof typeof limits, work: () => Promise<T>) {
    bytes = queries = 0;
    const result = await work();
    expect(clients.size).toBe(1);
    expect(bytes).toBeGreaterThan(0);
    expect(queries).toBeGreaterThan(0);
    if (process.env.PIZZAOS_REPORT_TRAFFIC) console.log(name, { bytes, queries });
    expect(bytes, name).toBeLessThan(limits[name][0]);
    expect(queries, name).toBeLessThanOrEqual(limits[name][1]);
    return result;
  }
  try {
    expect((await measure('session', () => a.service.session(operator))).storeIds).toEqual(['A', 'B']);
    expect((await measure('stores', () => a.service.stores(null))).length).toBe(2);
    expect((await measure('catalog', () => a.service.catalog('A', null))).products).toHaveLength(100);
    expect((await measure('context', () => a.groups.context(access, 'A'))).activeId).toBe(group.id);
    expect((await measure('group', () => a.groups.read(access, group.id))).id).toBe(group.id);
    const workspace = await measure('workspace', () => a.service.menu!.workspace(operator, 'A'));
    expect(workspace.drafts).toHaveLength(2);
    expect(await measure('image', () => a.service.menu!.imageAccess(operator, 'A', 'image-0'))).toBe('published');
    const live = await measure('live', async () => app.inject({ method: 'POST', url: '/v1/pilot/realtime/subscriptions',
      headers: { origin, 'x-pizzaos-origin': origin }, payload: { scopes: [{ kind: 'public-store', id: 'A' }] } }));
    expect(live.statusCode, live.body).toBe(200);
    expect(live.json().nextBoundaryAt).toBeGreaterThan(0);
    const draft = workspace.drafts[0]!;
    draft.products.reverse();
    const saved = await measure('draft', async () => app.inject({ method: 'PUT', url: '/v1/pilot/stores/A/menu-admin/drafts',
      payload: { revision: workspace.revision, draft } }));
    expect(saved.statusCode, saved.body).toBe(200);
    const apply = await measure('mcp', async () => app.inject({ method: 'POST', url: '/mcp',
      headers: { authorization: 'Bearer test', accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'menu_photo_apply',
        arguments: { storeId: 'B', draftId: 'draft-0', revision: 2, productId: 'product-1', imageId: 'image-100' } } } }));
    expect(apply.json().result?.structuredContent?.revision, apply.body.slice(0, 400)).toBe(3);
    expect((await a.service.menu!.workspace(operator, 'B')).drafts[0]?.products[0]?.imageId).toBe('image-100');
    expect(await images.ownsAll!('A', ['image-0', 'image-0'])).toBe(true);
    expect(await images.ownsAll!('A', ['image-0', 'image-100'])).toBe(false);
    await expect(a.service.menu!.imageAccess(null, 'A', 'image-100')).rejects.toMatchObject({ code: 'not_found' });
    await expect(a.service.menu!.workspace(access.actor, 'B')).rejects.toMatchObject({ code: 'forbidden' });
    expect((await a.groups.context(access, 'B')).groups).toEqual([]);
    await expect(a.groups.context(access, 'missing')).rejects.toMatchObject({ code: 'not_found' });
  } finally { await app.close(); }
}, 30000);

it('mantiene i vincoli di sede, visibilità e revisione con letture selettive', async () => {
  const visible = store('A');
  visible.orderingSubdomain = 'prima';
  visible.products[1] = { ...visible.products[1]!, goldenOnly: true, imageId: 'private' };
  const hidden: OrderingState['stores'][string] = {
    ...store('B'), orderingSubdomain: 'seconda', siteVisibility: { hidden: true, revision: '1' }
  };
  const { a, b, pools } = await setup([visible, hidden]);
  const actor = customer('alice');
  const group = await a.groups.create({ actor }, { storeId: 'A', lines: [line()], idempotencyKey: 'group-origin' });
  // This fixture has no realtime publication hook. Grant access independently of the tenant check.
  await pools[0]!.query("INSERT INTO realtime_grants(subject_kind,subject_id,scope_kind,scope_id,topic) VALUES ('actor','id:alice','group',$1,'groups') ON CONFLICT DO NOTHING", [group.id]);
  const app = Fastify();
  registerRealtimeRoutes(app, { pool: pools[0]!, repository: a.repository, authenticate: async () => actor,
    origins: ['https://example.test'], orderingDomain: 'example.test', superadminEmails: [],
    url: 'https://example.test', database: 'pizzaos_individual_test', secret: 'nrt_live_1' + Buffer.alloc(32, 7).toString('base64url') });
  const subscribe = (origin: string, kind: string, id: string) => app.inject({
    method: 'POST', url: '/v1/pilot/realtime/subscriptions', headers: { origin, 'x-pizzaos-origin': origin },
    payload: { scopes: [{ kind, id }, { kind, id }] }
  });
  try {
    expect((await subscribe('https://prima.example.test', 'group', group.id)).statusCode).toBe(200);
    expect((await subscribe('https://seconda.example.test', 'group', group.id)).statusCode).toBe(403);
    expect((await subscribe('https://example.test', 'public-store', 'B')).statusCode).toBe(404);
    await expect(a.service.menu!.imageAccess(actor, 'A', 'private')).rejects.toMatchObject({ code: 'not_found' });
    expect(await a.service.menu!.imageAccess(operator, 'A', 'private')).toBe('private');
    const before = await a.service.menu!.workspace(operator, 'A');
    const draft = { ...before.published, id: 'draft' };
    const results = await Promise.allSettled([a, b].map(({ service }, i) =>
      service.menu!.saveDraft(operator, 'A', before.revision, { ...draft, name: 'Bozza ' + i })));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: 'revision_conflict' } });
    expect((await b.service.menu!.workspace(operator, 'A')).revision).toBe(before.revision + 1);
    expect((await a.service.menu!.workspace(operator, 'B')).drafts).toEqual([]);
  } finally { await app.close(); }
}, 15000);
