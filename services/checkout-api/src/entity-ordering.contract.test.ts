// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IndividualActor, IndividualCart, IndividualCheckout, IndividualOrder, IndividualStore } from '@pizzaos/domain';
import { materializeSandwich } from '@pizzaos/domain';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
const fixtures: { schema: string; pools: Pool[] }[] = [];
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
function runtime(pool: Pool, payment: ReturnType<typeof payments>, hooks?: OrderingRepositoryHooks) {
  const repository = createEntityOrderingRepository(pool, hooks);
  const operational = createOperationalEmailServices({ repository, payments: payment.gateway, now,
    superadminEmails: [operator.email], email: { mode: 'test_open', environment: 'test', from: 'noreply@example.test', sender: { send: async () => {} } },
  });
  const groups = createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments: payment.gateway, now });
  return { service: operational.service, groups, repository };
}
async function setup(stores: IndividualStore[] = [store()], hooks?: OrderingRepositoryHooks, orders: Record<string, IndividualOrder> = {}) {
  const fixtureSchema = `entity_commerce_${randomUUID().replaceAll('-', '')}`;
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${fixtureSchema}`, max: 4, connectionTimeoutMillis: 2000 }));
  fixtures.push({ schema: fixtureSchema, pools });
  await admin.query(`CREATE SCHEMA "${fixtureSchema}"`);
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
    for (const fixture of fixtures) {
      await Promise.all(fixture.pools.map((pool) => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`);
    }
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  }
  finally { await admin.end(); }
}, 10000);

describe('writer commerciale canonico per entità', () => {
  it('conserva il listino del carrello tra pool e concede una sola proroga', async () => {
    const source = store();
    source.menu = { id: 'published', name: 'Menu', sections: [{ id: 'products', name: 'Prodotti', productIds: source.products.map(product => product.id) }] };
    const { a, b } = await setup([source]);
    const token = randomUUID();
    const rows = [line()];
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
  });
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
    it(`due pool non superano l’ultima disponibilità ${limiting}`, async () => {
      const { a, b } = await setup([store('A', limiting === 'stock' ? 1 : null, limiting === 'slot' ? 1 : 20)]);
      const alice = customer('alice'); const bob = customer('bob');
      const [inputA, inputB] = await Promise.all([request(a.service, alice), request(b.service, bob)]);
      const outcomes = await bounded(Promise.allSettled([a.service.checkout(alice, inputA), b.service.checkout(bob, inputB)]));
      expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const failure = outcomes.find((result) => result.status === 'rejected');
      const error = failure?.status === 'rejected' ? failure.reason as { code?: string } : null;
      if (limiting === 'slot') expect(error?.code).toBe('slot_unavailable');
      else expect(error?.code).toMatch(/^(inventory_changed|product_unavailable)$/);
      expect(await a.service.orders(operator, 'A')).toHaveLength(1);
    }, 15000);
  }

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
