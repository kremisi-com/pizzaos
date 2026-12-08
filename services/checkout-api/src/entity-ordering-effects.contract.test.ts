// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IndividualActor, IndividualCart, IndividualCheckout, IndividualOrder, IndividualStore } from '@pizzaos/domain';
import { Pool } from 'pg';
import Stripe from 'stripe';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql,
  lockOrderingMaintenance, readOrderingMaintenanceState } from './entity-ordering-repository';
import { createOrderingRuntimeRepository } from './ordering-runtime-repository';
import { createOperationalEmailServices, emailRecipientHash } from './operational-emails/index';
import type { OperationalEmailMessage, OperationalEmailSender } from './operational-emails/contract';
import { createGroupOrderingService } from './group/group-service';
import type { OrderingPayments, OrderingRepository, OrderingState, ProviderPayment } from './ordering-contract';
import { entityRealtimeSchemaSql, projectRealtimeChanges, reconcileEntityRealtimeState, seedEntityRealtimeState } from './realtime/repository';
import type { DurableAdmission } from './jobs/contract';
import { planRuntimeJobs } from './jobs/planner';
import { createTargetedStripeWebhook } from './jobs/webhook';
import { createConnectTipWebhook } from './delivery-tips/stripe';
import { buildOrderingApp } from './http-app';
import { bootstrapRuntimeState } from './bootstrap-state';
import { ACCEPTANCE_DATE, createAcceptanceSnapshot } from './benchmarks/acceptance-fixture';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
const operator: IndividualActor = { id: 'operator', name: 'Operatore', email: 'operator@example.test' };
const customer = (id: string): IndividualActor => ({ id, name: `Cliente ${id}`, email: `${id}@example.test` });
const instant = '2026-12-02T10:00:00.000Z';
const line = (productId = 'product-1') => ({ productId, quantity: 1, optionIds: [], notes: '' });
const cart = (storeId = 'A', productId = 'product-1', slotId = 'slot-1'): IndividualCart => ({ storeId, lines: [line(productId)], mode: 'pickup', slotId, notes: '' });
function store(id: string): IndividualStore {
  return { id, name: `Sede ${id}`, acceptingOrders: true, latitude: 45, longitude: 9, timeZone: 'Europe/Rome', deliveryBands: [],
    ingredients: [1, 2].map((index) => ({ id: `ingredient-${index}`, name: `Ingrediente ${index}`, stock: 20 })),
    products: [1, 2].map((index) => ({ id: `product-${index}`, name: `Prodotto ${index}`, description: '', priceCents: 1000,
      available: true, allergens: [], ingredients: { [`ingredient-${index}`]: 1 }, options: [] })),
    slots: [1, 2].map((index) => ({ id: `slot-${index}`, startsAt: `2026-12-02T${index === 1 ? '12' : '13'}:00:00.000Z`, capacity: 20 })),
  };
}
function existingCardOrder(id: string, actor: IndividualActor, storeId: string, stripeAccount?: string): IndividualOrder {
  return {
    id, storeId, customerId: actor.id, cart: cart(storeId),
    quote: { fingerprint: `fingerprint-${id}`, subtotalCents: 1000, deliveryCents: 0, totalCents: 1000,
      slotId: 'slot-1', slotStartsAt: '2026-12-02T12:00:00.000Z',
      lines: [{ ...line(), name: 'Prodotto fotografato', unitCents: 1000 }] },
    contact: { name: actor.name, email: actor.email, phone: '+390000000000' }, method: 'card', notes: '',
    status: 'pending_payment', payment: 'requires_action', createdAt: instant, submittedAt: null, acceptanceDeadline: null,
    reservationExpiresAt: '2026-12-02T10:15:00.000Z', reservationReleased: false, unavailableProductIds: [],
    providerIntentId: `pi_${id}`, refundId: null, refundAttempt: 0, revision: 1,
    ...(stripeAccount === undefined ? {} : { stripeAccount }),
  };
}
function gateway() {
  let nextStatus: ProviderPayment['status'] = 'paid';
  let loseNextResponse = false;
  const intents = new Map<string, ProviderPayment>();
  const creates = new Map<string, Parameters<OrderingPayments['create']>[0]>();
  const refunds = new Map<string, Parameters<OrderingPayments['refund']>[0]>();
  const create = vi.fn(async (request: Parameters<OrderingPayments['create']>[0]) => {
    const previous = creates.get(request.key);
    if (previous) expect(request).toEqual(previous); else creates.set(request.key, structuredClone(request));
    const id = `pi_${request.key}`;
    if (!intents.has(id)) intents.set(id, { id, status: nextStatus, ...(nextStatus === 'requires_action' ? { clientSecret: `secret_${id}` } : {}) });
    if (loseNextResponse) { loseNextResponse = false; throw new Error('Risposta provider persa'); }
    return structuredClone(intents.get(id)!);
  });
  const read = vi.fn<(id: string, stripeAccount?: string) => Promise<ProviderPayment>>(async (id) => {
    const intent = intents.get(id); if (!intent) throw new Error('Intent simulato assente'); return structuredClone(intent);
  });
  const payments: OrderingPayments = { create, read, cancel: async (id) => { const result: ProviderPayment = { id, status: 'cancelled' }; intents.set(id, result); return result; },
    refund: async (request) => { const previous = refunds.get(request.key); if (previous) expect(request).toEqual(previous);
      else refunds.set(request.key, structuredClone(request)); return { id: `re_${request.key}`, status: 'succeeded' }; },
    readRefund: async (id) => ({ id, status: 'succeeded' }),
  };
  return { payments, intents, creates, refunds, create, read,
    setNext: (status: ProviderPayment['status']) => { nextStatus = status; }, loseNextResponse: () => { loseNextResponse = true; } };
}
function gate() {
  let release = () => {}; const promise = new Promise<void>((resolve) => { release = resolve; }); return { promise, release };
}
async function bounded<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Attesa test oltre il limite')), ms);
  })]); } finally { clearTimeout(timer); }
}
async function setup(extraOrders: Record<string, IndividualOrder> = {}, configure?: (state: OrderingState) => void) {
  expect((await admin.query('SELECT current_database() AS database')).rows[0]?.database).toBe('pizzaos_individual_test');
  const schema = `entity_effects_${randomUUID().replaceAll('-', '')}`;
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 5, connectionTimeoutMillis: 2000 }));
  fixtures.push({ schema, pools }); await admin.query(`CREATE SCHEMA "${schema}"`);
  const a = pools[0]!; const b = pools[1]!;
  await a.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  const snapshot: OrderingState = { stores: { A: store('A'), B: store('B') }, orders: extraOrders, memberships: [], idempotency: {}, events: [], cursor: 0 };
  configure?.(snapshot);
  await a.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)', [JSON.stringify(snapshot)]);
  await a.query(entityOrderingSchemaSql); await a.query(entityRealtimeSchemaSql);
  const preview = await convertOrderingStorage(a, { apply: false, environment: 'test' });
  await convertOrderingStorage(a, { apply: true, environment: 'test', expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(a, { environment: 'test', expectedSourceHash: preview.sourceHash, writersStopped: true });
  const clock = { value: new Date(instant) }; const provider = gateway();
  const admission: DurableAdmission = { admit: vi.fn(async () => ({ runId: `run_${randomUUID()}` })) };
  await bootstrapRuntimeState(a, { apply: true, environment: 'test', admission, now: clock.value });
  function runtime(pool: Pool, custom: { admission?: DurableAdmission; repository?: OrderingRepository; sender?: OperationalEmailSender;
    activateOrderCalendar?: boolean; storeStripeAccount?: Parameters<typeof createOrderingRuntimeRepository>[2] } = {}) {
    const repository = custom.repository ?? createOrderingRuntimeRepository(pool, custom.admission ?? admission, custom.storeStripeAccount);
    const operational = createOperationalEmailServices({ repository, payments: provider.payments, now: () => new Date(clock.value),
      superadminEmails: [operator.email], activateOrderCalendar: custom.activateOrderCalendar,
      email: { environment: 'test', mode: 'test_open', from: 'noreply@example.test',
        retryBaseMs: 1000, leaseMs: 1000, batchSize: 1, sender: custom.sender ?? { send: async () => {} } } });
    const groups = createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments: provider.payments, now: () => new Date(clock.value) });
    return { ...operational, groups };
  }
  return { a, b, provider, clock, admission, runtime };
}
type Runtime = ReturnType<Awaited<ReturnType<typeof setup>>['runtime']>;
async function request(runtime: Runtime, actor: IndividualActor, value = cart(), key: string = randomUUID()): Promise<IndividualCheckout> {
  const quote = await runtime.service.quote(value, actor);
  return { cart: value, fingerprint: quote.fingerprint, phone: '+390000000000', method: 'cash', idempotencyKey: key };
}
async function checkout(runtime: Runtime, actor: IndividualActor, value = cart()) {
  return runtime.service.checkout(actor, await request(runtime, actor, value));
}
async function complete(runtime: Runtime, orderId: string) {
  for (const action of ['accept', 'prepare', 'ready', 'complete'] as const) await runtime.service.action(operator, orderId, { action });
}
interface Revision { scope_kind: string; scope_id: string; topic: string; revision: string; value_hash: string; }
const revisionKey = (row: Revision) => JSON.stringify([row.scope_kind, row.scope_id, row.topic]);
async function revisions(pool: Pool) {
  return (await pool.query<Revision>('SELECT * FROM realtime_revisions ORDER BY scope_kind,scope_id,topic')).rows;
}
async function grants(pool: Pool) {
  return (await pool.query<Record<string, string>>('SELECT * FROM realtime_grants ORDER BY subject_kind,subject_id,scope_kind,scope_id,topic')).rows;
}
async function jobs(pool: Pool) {
  return (await pool.query('SELECT key,kind,entity_id,related_id,fingerprint,generation,status FROM runtime_jobs ORDER BY key')).rows as unknown[];
}
async function queue(runtime: Runtime, orderId: string, recipient: string, now: Date) {
  const recipientHash = emailRecipientHash(recipient);
  return runtime.repository.read!((state, context) => {
    const found = Object.values(context?.queues ?? {}).find((item) => item.orderId === orderId && item.recipientHash === recipientHash);
    if (!found) throw new Error('Contesto coda assente');
    return { generation: found.membershipGeneration, pending: found.pendingCount, leaseUntil: found.leaseUntil,
      plans: planRuntimeJobs(state as unknown as Readonly<Record<string, unknown>>, now, context?.queues).filter((job) => job.kind === 'email') };
  }, { kind: 'email', operation: 'status', orderId, recipientHash });
}
afterAll(async () => {
  try { for (const fixture of fixtures) {
    await Promise.all(fixture.pools.map((pool) => pool.end())); await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`);
  } } finally { await admin.end(); }
}, 30000);

describe('effetti canonici atomici e segnali pubblici', () => {
  it('primo catalogo inizializza calendario della sola sede conservando slot e data di ordine legacy impegnato', async () => {
    const alice = customer('alice'); const order: IndividualOrder = {
      id: 'legacy-active', storeId: 'A', customerId: alice.id, cart: cart(),
      quote: { fingerprint: 'legacy-fingerprint', subtotalCents: 1000, deliveryCents: 0, totalCents: 1000,
        slotId: 'slot-1', slotStartsAt: '2026-12-02T12:00:00.000Z',
        lines: [{ productId: 'product-1', name: 'Nome fotografato', quantity: 1, unitCents: 1000, optionIds: [], notes: '' }] },
      contact: { name: alice.name, email: alice.email, phone: '+390000000000' }, status: 'accepted', payment: 'cash_due', method: 'cash', notes: '',
      createdAt: instant, submittedAt: instant, acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
      unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1,
    };
    const fixture = await setup({ [order.id]: order }); const app = fixture.runtime(fixture.a, { activateOrderCalendar: true });
    const catalog = await app.service.catalog('A', operator);
    expect(catalog.orderSchedule).toBeDefined(); expect(catalog.protectedOrderDates).toContain('2026-12-02');
    expect(catalog.slots.some((slot) => slot.id === 'slot-1' && slot.startsAt === order.quote.slotStartsAt)).toBe(true);
    expect((await app.service.orders(alice)).find((item) => item.id === order.id)).toMatchObject({ cart: order.cart, quote: order.quote });
    const other = await app.repository.read!((state) => state.stores.B, { kind: 'store', operation: 'catalog', storeId: 'B' });
    expect(other?.orderSchedule).toBeUndefined();
  }, 20000);

  it('certezza privata di cancellazione non genera revisioni o email e sopravvive al restart del worker', async () => {
    const alice = customer('alice'); const order: IndividualOrder = {
      id: 'cancelled-original', storeId: 'A', customerId: alice.id, cart: cart(),
      quote: { fingerprint: 'original-fingerprint', subtotalCents: 1000, deliveryCents: 0, totalCents: 1000,
        slotId: 'slot-1', slotStartsAt: '2026-12-02T12:00:00.000Z',
        lines: [{ productId: 'product-1', name: 'Nome fotografato', quantity: 1, unitCents: 1000, optionIds: [], notes: '' }] },
      contact: { name: alice.name, email: alice.email, phone: '+390000000000' }, status: 'cancelled', payment: 'failed', method: 'card', notes: '',
      createdAt: instant, submittedAt: null, acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: true,
      unavailableProductIds: [], providerIntentId: 'pi_cancelled_original', refundId: null, refundAttempt: 0, revision: 1,
    };
    const fixture = await setup({ [order.id]: order }); fixture.provider.intents.set(order.providerIntentId!, { id: order.providerIntentId!, status: 'cancelled' });
    const app = fixture.runtime(fixture.a); const before = await revisions(fixture.b); const emails = await app.emails.list(operator, 'A');
    await app.service.reconcile(alice, order.id);
    expect(await revisions(fixture.b)).toEqual(before); expect(await app.emails.list(operator, 'A')).toEqual(emails);
    const calls = fixture.provider.read.mock.calls.length; expect(calls).toBeGreaterThan(0);
    const restarted = fixture.runtime(fixture.b);
    await restarted.service.reconcileJob(order.id);
    expect(fixture.provider.read.mock.calls.length).toBe(calls);
    expect((await restarted.service.orders(alice)).find((item) => item.id === order.id)).toMatchObject({ status: 'cancelled', payment: 'failed', revision: 1, providerIntentId: order.providerIntentId });
  }, 20000);

  it('nota no-op non cambia segnali; modifica effettiva incrementa solo audience pertinenti', async () => {
    const fixture = await setup(); const app = fixture.runtime(fixture.a); const alice = customer('alice');
    const order = (await checkout(app, alice)).order;
    const before = await revisions(fixture.b); const beforeEmails = await app.emails.list(operator, 'A');
    await app.service.notes(alice, order.id, order.notes);
    expect(await revisions(fixture.b)).toEqual(before); expect(await app.emails.list(operator, 'A')).toEqual(beforeEmails);
    await app.service.notes(alice, order.id, 'Nota realmente cambiata');
    const after = await revisions(fixture.b); const prior = new Map(before.map((row) => [revisionKey(row), row]));
    const changed = after.filter((row) => row.revision !== prior.get(revisionKey(row))?.revision);
    expect(changed.length).toBeGreaterThan(0);
    for (const row of changed) expect(Number(row.revision)).toBe(Number(prior.get(revisionKey(row))?.revision ?? 0) + 1);
    expect(after.filter((row) => row.scope_id === 'B')).toEqual(before.filter((row) => row.scope_id === 'B'));
    expect(after.filter((row) => row.scope_kind === 'store' && row.scope_id === 'A' && row.topic === 'orders'))
      .not.toEqual(before.filter((row) => row.scope_kind === 'store' && row.scope_id === 'A' && row.topic === 'orders'));
  }, 20000);

  it('rollback dopo proiezione annulla ordine, outbox, revisioni e grant; altro pool vede il commit precedente', async () => {
    const fixture = await setup(); const normal = fixture.runtime(fixture.a); const alice = customer('alice');
    const order = (await checkout(normal, alice)).order;
    const oldRevisions = await revisions(fixture.b); const oldGrants = await grants(fixture.b); const oldJobs = await jobs(fixture.b);
    const oldEmails = await normal.emails.list(operator, 'A'); const entered = gate(); const release = gate(); const failure = new Error('Rollback intenzionale dopo proiezione');
    const base = createEntityOrderingRepository(fixture.a, { beforeCommit: async (connection, context) => {
      await projectRealtimeChanges(connection, context); entered.release(); await release.promise; throw failure;
    } });
    const failing = fixture.runtime(fixture.a, { repository: base });
    const writing = failing.service.notes(alice, order.id, 'Nota da annullare'); void writing.catch(() => {});
    try {
      await bounded(Promise.race([entered.promise, writing]));
      expect(await revisions(fixture.b)).toEqual(oldRevisions); expect(await grants(fixture.b)).toEqual(oldGrants);
      expect((await normal.service.orders(alice)).find((item) => item.id === order.id)?.notes).toBe(order.notes);
    } finally { release.release(); await expect(bounded(writing)).rejects.toBe(failure); }
    expect(await revisions(fixture.b)).toEqual(oldRevisions); expect(await grants(fixture.b)).toEqual(oldGrants);
    expect(await jobs(fixture.b)).toEqual(oldJobs); expect(await normal.emails.list(operator, 'A')).toEqual(oldEmails);
  }, 20000);

  it('ammissione fallita non lascia ordini, email, grant, revisioni o job parziali', async () => {
    const fixture = await setup(); const admission: DurableAdmission = { admit: async () => { throw new Error('Ammissione indisponibile'); } };
    const app = fixture.runtime(fixture.a, { admission }); const alice = customer('alice');
    const oldRevisions = await revisions(fixture.b); const oldGrants = await grants(fixture.b); const oldJobs = await jobs(fixture.b);
    const input = await request(app, alice);
    await expect(app.service.checkout(alice, input)).rejects.toMatchObject({ code: 'service_unavailable' });
    expect(await fixture.runtime(fixture.b).service.orders(alice)).toEqual([]);
    expect((await fixture.runtime(fixture.b).emails.list(operator, 'A')).messages).toEqual([]);
    expect(await revisions(fixture.b)).toEqual(oldRevisions); expect(await grants(fixture.b)).toEqual(oldGrants); expect(await jobs(fixture.b)).toEqual(oldJobs);
  }, 20000);

  it('ammissione sospesa lascia avanzare checkout disgiunto stessa sede senza perdere incrementi comuni', async () => {
    const fixture = await setup(); const entered = gate(); const release = gate(); let hold = true;
    const admission: DurableAdmission = { admit: async () => {
      if (hold) { hold = false; entered.release(); await release.promise; }
      return { runId: `run_${randomUUID()}` };
    } };
    const first = fixture.runtime(fixture.a, { admission }); const second = fixture.runtime(fixture.b, { admission });
    const alice = customer('alice'); const bob = customer('bob');
    const [inputA, inputB] = await Promise.all([request(first, alice), request(second, bob, cart('A', 'product-2', 'slot-2'))]);
    const before = await revisions(fixture.b);
    const writing = first.service.checkout(alice, inputA); void writing.catch(() => {});
    let mid: Revision[] = [];
    try {
      await bounded(Promise.race([entered.promise, writing]));
      await bounded(second.service.checkout(bob, inputB)); mid = await revisions(fixture.b);
    } finally { release.release(); await bounded(writing); }
    const after = new Map((await revisions(fixture.b)).map((row) => [revisionKey(row), row]));
    const prior = new Map(before.map((row) => [revisionKey(row), row]));
    const common = mid.filter((row) => row.scope_kind === 'store' && row.scope_id === 'A' && row.revision !== prior.get(revisionKey(row))?.revision);
    expect(common.length).toBeGreaterThan(0);
    expect(common.some((row) => Number(after.get(revisionKey(row))?.revision) === Number(row.revision) + 1)).toBe(true);
    expect((await first.service.orders(operator, 'A')).map((order) => order.customerId).sort()).toEqual(['alice', 'bob']);
  }, 20000);

  it('seed e reconcile preservano revisione7 e bootstrap ripetuto non riemette lavoro stabile', async () => {
    const fixture = await setup(); const connection = await fixture.a.connect();
    try {
      await connection.query('BEGIN'); await lockOrderingMaintenance(connection);
      const state = await readOrderingMaintenanceState(connection);
      await connection.query('UPDATE realtime_revisions SET revision=7');
      await seedEntityRealtimeState(connection, state); await reconcileEntityRealtimeState(connection, state);
      await connection.query('COMMIT');
    } catch (error) { await connection.query('ROLLBACK'); throw error; } finally { connection.release(); }
    const baseline = await revisions(fixture.b); expect(baseline.length).toBeGreaterThan(0);
    expect(baseline.every((row) => Number(row.revision) === 7)).toBe(true);
    const beforeJobs = await jobs(fixture.b); const admit = vi.fn(async () => ({ runId: `run_${randomUUID()}` }));
    await bootstrapRuntimeState(fixture.a, { apply: true, environment: 'test', admission: { admit }, now: fixture.clock.value });
    await bootstrapRuntimeState(fixture.b, { apply: true, environment: 'test', admission: { admit }, now: fixture.clock.value });
    expect(await revisions(fixture.a)).toEqual(baseline); expect(await jobs(fixture.a)).toEqual(beforeJobs); expect(admit).not.toHaveBeenCalled();
    const cleanup = await fixture.a.connect();
    try {
      await cleanup.query('BEGIN'); await lockOrderingMaintenance(cleanup);
      await cleanup.query("INSERT INTO realtime_grants(subject_kind,subject_id,scope_kind,scope_id,topic) VALUES('actor','orphan-fixture','store','missing-store','orders')");
      await cleanup.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,revision,value_hash) VALUES('store','missing-store','orders',7,'fixture-hash')");
      await reconcileEntityRealtimeState(cleanup, await readOrderingMaintenanceState(cleanup)); await cleanup.query('COMMIT');
    } catch (error) { await cleanup.query('ROLLBACK'); throw error; } finally { cleanup.release(); }
    expect(await revisions(fixture.b)).toEqual(baseline);
    expect((await grants(fixture.b)).some((row) => row.subject_id === 'orphan-fixture')).toBe(false);
  }, 20000);

  it('grant rider condiviso sopravvive alla prima revoca e scompare dopo l’ultima', async () => {
    const fixture = await setup(); const app = fixture.runtime(fixture.a); const rider = customer('rider');
    const first = await app.delivery.inviteRider(operator, 'A', rider.email, rider.name);
    const riderGrants = (await grants(fixture.b)).filter((row) => row.scope_kind === 'rider' && row.topic === 'deliveries');
    expect(riderGrants.length).toBeGreaterThan(0);
    const second = await app.delivery.inviteRider(operator, 'B', rider.email, rider.name);
    expect((await app.delivery.session(rider)).storeIds.sort()).toEqual(['A', 'B']);
    await app.delivery.setRiderActive(operator, 'A', first.id, false);
    const afterFirst = await grants(fixture.b);
    for (const grant of riderGrants) expect(afterFirst).toContainEqual(grant);
    expect((await app.delivery.session(rider)).storeIds).toEqual(['B']);
    await fixture.runtime(fixture.b).delivery.setRiderActive(operator, 'B', second.id, false);
    const afterLast = await grants(fixture.a);
    for (const grant of riderGrants) expect(afterLast).not.toContainEqual(grant);
    expect(afterLast.some((grant) => grant.scope_kind === 'rider' && grant.topic === 'access')).toBe(true);
    expect((await app.delivery.session(rider)).storeIds).toEqual([]);
  }, 20000);

  it('webhook saldo ordine+gruppo salva lavoro prima della ricevuta e rimane idempotente dopo restart', async () => {
    const fixture = await setup(); let rejectAdmission = false;
    const admission: DurableAdmission = { admit: async () => {
      if (rejectAdmission) throw new Error('Ammissione webhook indisponibile'); return { runId: `run_${randomUUID()}` };
    } };
    const app = fixture.runtime(fixture.a, { admission }); const alice = customer('alice'); const bob = customer('bob');
    const access = { actor: alice }; const group = await app.groups.create(access, { storeId: 'A', lines: [line()], idempotencyKey: 'group-create' });
    await app.groups.join({ actor: bob }, group.id, { inviteToken: group.inviteToken!, lines: [line('product-2')], idempotencyKey: 'group-join' });
    const current = await app.groups.read(access, group.id);
    const share = await app.groups.payShare(access, group.id, { revision: current.revision, idempotencyKey: 'share-pay' });
    const paid = share.payment.status === 'paid' ? share : await app.groups.reconcileShare(access, group.id, share.payment.id);
    const closed = await app.groups.close(access, group.id, { revision: paid.group.revision });
    const fulfillment = { mode: 'pickup' as const, slotId: 'slot-1', notes: '' };
    const quote = await app.groups.quote(access, group.id, { revision: closed.revision, fulfillment });
    expect(quote.remainingCents).toBe(1000); fixture.provider.setNext('requires_action');
    const pending = await app.groups.checkout(access, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint,
      fulfillment, phone: '+390000000000', method: 'card', idempotencyKey: 'group-balance' });
    const intentId = pending.order.providerIntentId; expect(intentId).toBeTruthy();
    fixture.provider.intents.set(intentId!, { id: intentId!, status: 'paid' });
    const event = { id: 'evt_balance', type: 'payment_intent.succeeded', livemode: false, data: { object: { id: intentId! } } };
    const webhook = createTargetedStripeWebhook({ pool: fixture.a, repository: app.repository, service: app.service, groups: app.groups, environment: 'test' });
    rejectAdmission = true;
    await expect(webhook(event)).rejects.toMatchObject({ code: 'service_unavailable' });
    expect((await fixture.b.query('SELECT id FROM runtime_stripe_events WHERE id=$1', [event.id])).rowCount).toBe(0);
    expect((await app.service.orders(alice)).find((order) => order.id === pending.order.id)?.status).toBe('pending_payment');
    rejectAdmission = false;
    const restarted = fixture.runtime(fixture.b, { admission });
    const replay = createTargetedStripeWebhook({ pool: fixture.b, repository: restarted.repository, service: restarted.service, groups: restarted.groups, environment: 'test' });
    await replay(event);
    const result = (await restarted.service.orders(alice)).find((order) => order.id === pending.order.id);
    expect(result).toMatchObject({ payment: 'paid', status: 'awaiting_acceptance', quote: pending.order.quote });
    expect(await restarted.groups.read(access, group.id)).toMatchObject({ status: 'submitted', orderId: pending.order.id });
    const beforeDuplicate = await revisions(fixture.a); await replay(event);
    await replay({ ...event, id: 'evt_old_processing', type: 'payment_intent.processing' });
    expect(await revisions(fixture.a)).toEqual(beforeDuplicate);
    expect((await fixture.a.query('SELECT id FROM runtime_stripe_events WHERE id=$1', [event.id])).rowCount).toBe(1);
    expect(fixture.provider.creates.size).toBe(2); expect(fixture.provider.refunds.size).toBe(0);
    expect([...fixture.provider.creates.values()].map((item) => item.totalCents)).toEqual([1000, 1000]);
  }, 30000);

  it('recupera un addebito incerto nel conto originale anche quando cambia il conto idoneo', async () => {
    const alice = customer('alice');
    const fixture = await setup();
    let activeAccount = 'acct_Originale';
    const storeStripeAccount = async (storeId: string) => storeId === 'A' ? activeAccount : null;
    const first = fixture.runtime(fixture.a, { storeStripeAccount });
    const input = { ...await request(first, alice, cart(), 'lost-create-response'), method: 'card' as const };
    expect(await first.service.quote(input.cart, alice)).toMatchObject({ cardAvailability: { available: true, accountId: activeAccount } });
    fixture.provider.setNext('requires_action');
    fixture.provider.loseNextResponse();
    await first.service.checkout(alice, input).catch(() => undefined);
    const attempted = (await first.service.orders(alice))[0];
    expect(attempted).toMatchObject({ stripeAccount: activeAccount, status: 'pending_payment' });
    expect(fixture.provider.intents.size).toBe(1);

    activeAccount = 'acct_Nuovo';
    const restarted = fixture.runtime(fixture.b, { storeStripeAccount });
    expect(await restarted.service.quote(input.cart, alice)).toMatchObject({ cardAvailability: { available: true, accountId: activeAccount } });
    await expect(restarted.service.checkout(alice, input)).resolves.toMatchObject({
      order: { id: attempted!.id, stripeAccount: 'acct_Originale' }, stripeAccount: 'acct_Originale', clientSecret: expect.any(String),
    });
    expect(fixture.provider.intents.size).toBe(1);
    expect(fixture.provider.creates.size).toBe(1);
    expect(fixture.provider.create.mock.calls.every(([call]) => call.stripeAccount === 'acct_Originale')).toBe(true);
  }, 30000);

  it('rimborsa tentativi connessi e storici nei rispettivi conti dopo la sostituzione del conto della sede', async () => {
    const alice = customer('alice');
    const connected = existingCardOrder('connected', alice, 'A', 'acct_Originale');
    const historical = existingCardOrder('legacy', alice, 'A');
    const fixture = await setup({ [connected.id]: connected, [historical.id]: historical });
    let activeAccount = 'acct_Originale';
    const storeStripeAccount = async (storeId: string) => storeId === 'A' ? activeAccount : null;
    const app = fixture.runtime(fixture.a, { storeStripeAccount });
    for (const order of [connected, historical]) {
      fixture.provider.intents.set(order.providerIntentId!, { id: order.providerIntentId!, status: 'paid' });
      await expect(app.service.reconcile(alice, order.id)).resolves.toMatchObject({ order: { payment: 'paid' } });
    }
    expect(fixture.provider.read).toHaveBeenCalledWith(connected.providerIntentId, 'acct_Originale');
    expect(fixture.provider.read.mock.calls.find(([id]) => id === historical.providerIntentId)?.[1]).toBeUndefined();

    activeAccount = 'acct_Nuovo';
    const restarted = fixture.runtime(fixture.b, { storeStripeAccount });
    for (const order of [connected, historical]) {
      await restarted.service.action(alice, order.id, { action: 'cancel' });
      await restarted.service.reconcile(alice, order.id);
      expect((await restarted.service.orders(alice)).find((candidate) => candidate.id === order.id))
        .toMatchObject({ status: 'cancelled', payment: 'refunded' });
    }
    const refunds = [...fixture.provider.refunds.values()];
    expect(refunds).toHaveLength(2);
    expect(refunds.find(({ intentId }) => intentId === connected.providerIntentId)?.stripeAccount).toBe('acct_Originale');
    expect(refunds.find(({ intentId }) => intentId === historical.providerIntentId)?.stripeAccount).toBeUndefined();
  }, 30000);

  it('il webhook Connect isola conto e ambiente e riconcilia retry, duplicati ed eventi tardivi', async () => {
    const alice = customer('alice'); const bob = customer('bob');
    const a = existingCardOrder('orderA', alice, 'A', 'acct_SedeA');
    const b = existingCardOrder('orderB', bob, 'B', 'acct_SedeB');
    const fixture = await setup({ [a.id]: a, [b.id]: b });
    for (const order of [a, b]) fixture.provider.intents.set(order.providerIntentId!, { id: order.providerIntentId!, status: 'paid' });
    let rejectAdmission = false;
    const admission: DurableAdmission = { admit: async () => {
      if (rejectAdmission) throw new Error('Ammissione webhook indisponibile');
      return { runId: `run_${randomUUID()}` };
    } };
    const runtime = fixture.runtime(fixture.a, { admission });
    const stripe = new Stripe('sk_test_fixture');
    const connectSecret = 'whsec_connect_fixture';
    const orderEvent = createTargetedStripeWebhook({ pool: fixture.a, repository: runtime.repository,
      service: runtime.service, groups: runtime.groups, environment: 'test' });
    const connectWebhook = createConnectTipWebhook(stripe, connectSecret, false, { providerEvent: vi.fn(async () => {}) }, { orderEvent });
    const http = buildOrderingApp({ service: runtime.service, authenticate: async () => null, authorizeProxy: () => false, connectWebhook });
    const send = async (id: string, updates: { account?: string; livemode?: boolean; intentId?: string; type?: string } = {}, secret = connectSecret) => {
      const event = { id, type: updates.type ?? 'payment_intent.succeeded', livemode: updates.livemode ?? false,
        account: updates.account ?? a.stripeAccount,
        data: { object: { object: 'payment_intent', id: updates.intentId ?? a.providerIntentId, metadata: { individualOrderId: a.id } } } };
      const payload = JSON.stringify(event, null, 2);
      return http.inject({ method: 'POST', url: '/v1/stripe/connect-webhook', payload, headers: {
        'content-type': 'application/json', 'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret }),
      } });
    };
    try {
      expect((await send('evt_Signature', {}, 'whsec_platform_fixture')).statusCode).toBe(400);
      expect((await send('evt_Environment', { livemode: true })).statusCode).toBe(400);
      expect((await send('evt_ForeignAccount', { account: b.stripeAccount })).statusCode).toBe(200);
      expect((await send('evt_UnboundIntent', { intentId: 'pi_unrelated' })).statusCode).toBe(200);
      expect(fixture.provider.read).not.toHaveBeenCalled();
      expect((await runtime.service.orders(alice))[0]).toMatchObject({ payment: 'requires_action', revision: a.revision });
      expect((await runtime.service.orders(bob))[0]).toMatchObject({ payment: 'requires_action', revision: b.revision });

      rejectAdmission = true;
      expect((await send('evt_Confirmed')).statusCode).toBeGreaterThanOrEqual(500);
      expect((await runtime.service.orders(alice))[0]).toMatchObject({ payment: 'requires_action', revision: a.revision });
      rejectAdmission = false;
      expect((await send('evt_Confirmed')).statusCode).toBe(200);
      expect(fixture.provider.read).toHaveBeenLastCalledWith(a.providerIntentId, a.stripeAccount);
      const paid = (await runtime.service.orders(alice))[0];
      expect(paid).toMatchObject({ payment: 'paid', status: 'awaiting_acceptance' });

      expect((await send('evt_Confirmed')).statusCode).toBe(200);
      expect((await send('evt_Delayed', { type: 'payment_intent.processing' })).statusCode).toBe(200);
      expect((await runtime.service.orders(alice))[0]).toEqual(paid);
      expect((await runtime.service.orders(bob))[0]).toMatchObject({ payment: 'requires_action', revision: b.revision });
      expect(fixture.provider.creates.size).toBe(0);
      expect(fixture.provider.refunds.size).toBe(0);
    } finally { await http.close(); }
  }, 30000);
});

describe('code durevoli e benefici storici nel writer canonico', () => {
  async function snapshotOf(fixture: Awaited<ReturnType<typeof setup>>) {
    const connection = await fixture.a.connect();
    try {
      await connection.query('BEGIN'); await lockOrderingMaintenance(connection);
      const state = await readOrderingMaintenanceState(connection);
      await connection.query('COMMIT'); return state;
    } catch (error) { await connection.query('ROLLBACK'); throw error; }
    finally { connection.release(); }
  }

  for (const commitment of ['completed-slot', 'pending-stock', 'group-stock'] as const) {
    it(`conversione conserva disponibilità economica preesistente: ${commitment}`, async () => {
      const original = await setup({}, (state) => {
        state.stores.A!.ingredients.forEach((ingredient) => { ingredient.stock = 1; });
        state.stores.A!.slots[0]!.capacity = 1;
      });
      const app = original.runtime(original.a); const alice = customer('alice');
      if (commitment === 'group-stock') {
        const access = { actor: alice };
        const group = await app.groups.create(access, { storeId: 'A', lines: [line()], idempotencyKey: 'before-conversion' });
        const paid = await app.groups.payShare(access, group.id, { revision: group.revision, idempotencyKey: 'before-share' });
        expect(paid.payment.status).toBe('paid');
      } else {
        const input = await request(app, alice);
        if (commitment === 'pending-stock') original.provider.setNext('requires_action');
        const result = await app.service.checkout(alice, { ...input, method: commitment === 'pending-stock' ? 'card' : 'cash' });
        if (commitment === 'completed-slot') await complete(app, result.order.id);
        else expect(result.order.status).toBe('pending_payment');
      }
      const source = await snapshotOf(original);
      const migrated = await setup({}, (state) => { Object.assign(state, source); });
      const restored = migrated.runtime(migrated.b);
      const attempt = commitment === 'completed-slot' ? cart('A', 'product-2', 'slot-1') : cart('A', 'product-1', 'slot-2');
      await expect(request(app, customer('bob'), attempt)).rejects.toMatchObject({
        code: commitment === 'completed-slot' ? 'slot_unavailable' : 'inventory_changed',
      });
      await expect(request(restored, customer('bob'), attempt)).rejects.toMatchObject({
        code: commitment === 'completed-slot' ? 'slot_unavailable' : 'inventory_changed',
      });
    }, 30000);
  }

  it('conversione conserva limite coupon storico e saldo punti realmente spendibile', async () => {
    const original = await setup(); const app = original.runtime(original.a); const alice = customer('alice');
    await app.promotions.saveCoupon(operator, 'A', { code: 'USED', active: true, kind: 'fixed', value: 100,
      startsAt: null, endsAt: null, minimumCents: 0, productIds: [], globalLimit: 1, perCustomerLimit: null });
    const config = await app.promotions.configuration(operator, 'A');
    await app.promotions.saveProgram(operator, 'A', { enabled: true, pointsPerEuro: 10, rewardPoints: 50,
      rewardCents: 500, revision: config.program.revision });
    const selected = { ...cart(), benefits: { couponCodes: ['USED'], redeemReward: false } };
    const order = await checkout(app, alice, selected); await complete(app, order.order.id);
    const before = await app.promotions.wallet(alice, 'A'); expect(before.availablePoints).toBeGreaterThanOrEqual(50);
    const source = await snapshotOf(original);
    const migrated = await setup({}, (state) => { Object.assign(state, source); });
    const restored = migrated.runtime(migrated.b);
    expect(await restored.promotions.wallet(alice, 'A')).toEqual(before);
    await expect(request(restored, customer('bob'), selected)).rejects.toMatchObject({ code: 'coupon_limit_reached' });
    const reward = { ...cart(), benefits: { couponCodes: [], redeemReward: true } };
    const redeemed = await checkout(restored, alice, reward);
    expect(redeemed.order.quote.totalCents).toBe(500);
    expect((await restored.promotions.wallet(alice, 'A')).availablePoints).toBe(before.availablePoints - 50);
  }, 30000);

  it('migra5000 email legacy conservando ordine e ID; nuovi messaggi seguono lo storico e vengono inviati FIFO', async () => {
    const snapshot = createAcceptanceSnapshot();
    const fixture = await setup({}, (state) => { Object.assign(state, snapshot); }); fixture.clock.value = new Date(ACCEPTANCE_DATE);
    const sent: OperationalEmailMessage[] = [];
    const app = fixture.runtime(fixture.a, { sender: { send: async (message) => { sent.push(message); } } });
    const configuration = Object.values(snapshot.stores)[0]!;
    const expected = snapshot.operationalEmails.messages.filter((message) => message.storeId === configuration.id);
    const before = await app.emails.list(operator, configuration.id);
    expect(before.messages.map((message) => message.id)).toEqual(expected.map((message) => message.id));
    const alice = customer('alice');
    const value = cart(configuration.id, configuration.products[0]!.id, configuration.slots[0]!.id);
    const result = await checkout(app, alice, value); await app.service.action(operator, result.order.id, { action: 'accept' });
    const after = await app.emails.list(operator, configuration.id);
    expect(after.messages).toHaveLength(expected.length + 2);
    expect(new Set(after.messages.map((message) => message.id)).size).toBe(after.messages.length);
    expect(after.messages.slice(0, expected.length).map((message) => message.id)).toEqual(expected.map((message) => message.id));
    expect(after.messages.slice(expected.length).map((message) => message.event)).toEqual(['received', 'accepted']);
    expect(after.revision).toBeGreaterThan(before.revision);
    const hash = emailRecipientHash(alice.email);
    await app.emails.dispatchFor(result.order.id, hash);
    const middle = await app.emails.list(operator, configuration.id);
    expect(middle.messages.slice(expected.length).map((message) => message.status)).toEqual(['sent', 'pending']);
    await app.emails.dispatchFor(result.order.id, hash);
    expect(sent).toHaveLength(2); expect(sent[0]?.messageId).not.toBe(sent[1]?.messageId);
    expect(sent.every((message) => !message.messageId.includes('benchmark-'))).toBe(true);
    expect((await app.emails.list(operator, configuration.id)).messages.slice(expected.length).every((message) => message.status === 'sent')).toBe(true);
  }, 60000);

  it('due quote gruppo concorrenti non finanziano due volte l’ultima scorta', async () => {
    const fixture = await setup({}, (state) => { state.stores.A!.ingredients[0]!.stock = 1; });
    const app = fixture.runtime(fixture.a); const other = fixture.runtime(fixture.b); const alice = customer('alice'); const bob = customer('bob');
    const a = await app.groups.create({ actor: alice }, { storeId: 'A', lines: [line()], idempotencyKey: 'group-a' });
    const b = await other.groups.create({ actor: bob }, { storeId: 'A', lines: [line()], idempotencyKey: 'group-b' });
    const results = await bounded(Promise.allSettled([
      app.groups.payShare({ actor: alice }, a.id, { revision: a.revision, idempotencyKey: 'share-a' }),
      other.groups.payShare({ actor: bob }, b.id, { revision: b.revision, idempotencyKey: 'share-b' }),
    ]));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' ? (rejected.reason as { code?: string }).code : null).toMatch(/^(inventory_changed|product_unavailable)$/);
    expect(fixture.provider.creates.size).toBe(1);
    await expect(app.service.quote(cart(), customer('charlie'))).rejects.toMatchObject({ code: expect.stringMatching(/^(inventory_changed|product_unavailable)$/) });
  }, 25000);

  it('saldo gruppo fallito ripristina riserve delle quote pagate e libera soltanto la parte non finanziata', async () => {
    const fixture = await setup({}, (state) => { for (const ingredient of state.stores.A!.ingredients) ingredient.stock = 1; });
    const app = fixture.runtime(fixture.a); const alice = customer('alice'); const bob = customer('bob'); const access = { actor: alice };
    const group = await app.groups.create(access, { storeId: 'A', lines: [line()], idempotencyKey: 'create' });
    await app.groups.join({ actor: bob }, group.id, { inviteToken: group.inviteToken!, lines: [line('product-2')], idempotencyKey: 'join' });
    const current = await app.groups.read(access, group.id);
    const share = await app.groups.payShare(access, group.id, { revision: current.revision, idempotencyKey: 'pay-host' });
    const paid = share.payment.status === 'paid' ? share : await app.groups.reconcileShare(access, group.id, share.payment.id);
    const closed = await app.groups.close(access, group.id, { revision: paid.group.revision });
    const fulfillment = { mode: 'pickup' as const, slotId: 'slot-1', notes: '' };
    const quote = await app.groups.quote(access, group.id, { revision: closed.revision, fulfillment }); fixture.provider.setNext('requires_action');
    const pending = await app.groups.checkout(access, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint,
      fulfillment, phone: '+390000000000', method: 'card', idempotencyKey: 'balance' });
    const intent = pending.order.providerIntentId; expect(intent).toBeTruthy(); fixture.provider.intents.set(intent!, { id: intent!, status: 'failed' });
    const failed = await fixture.runtime(fixture.b).groups.recover(access, group.id);
    expect(failed.order.payment).toBe('failed');
    const restored = await app.groups.read(access, group.id);
    expect(restored.payments?.find((payment) => payment.id === paid.payment.id)?.status).toBe('paid');
    expect(fixture.provider.refunds.size).toBe(0);
    const outsider = customer('charlie');
    await expect(app.service.quote(cart(), outsider)).rejects.toMatchObject({ code: expect.stringMatching(/^(inventory_changed|product_unavailable)$/) });
    await expect(app.service.quote(cart('A', 'product-2'), outsider)).resolves.toMatchObject({ totalCents: 1000 });
  }, 30000);

  it('lease protegge il tail dopo restart; recupero scaduto e vecchia finalizzazione non perdono messaggi', async () => {
    const fixture = await setup(); const entered = gate(); const release = gate(); const original: OperationalEmailMessage[] = [];
    const recovered: OperationalEmailMessage[] = [];
    const app = fixture.runtime(fixture.a, { sender: { send: async (message) => {
      original.push(message); if (original.length === 1) { entered.release(); await release.promise; }
    } } });
    const alice = customer('alice'); const order = (await checkout(app, alice)).order;
    await app.service.action(operator, order.id, { action: 'accept' });
    const before = await queue(app, order.id, alice.email, fixture.clock.value);
    const sending = app.emails.dispatchFor(order.id, emailRecipientHash(alice.email)); void sending.catch(() => {});
    const restarted = fixture.runtime(fixture.b, { sender: { send: async (message) => { recovered.push(message); } } });
    try {
      await bounded(Promise.race([entered.promise, sending]));
      const claimed = await queue(restarted, order.id, alice.email, fixture.clock.value);
      expect(claimed.generation).toBe(before.generation); expect(claimed.leaseUntil).toBeTruthy();
      expect((await restarted.emails.dispatchFor(order.id, emailRecipientHash(alice.email))).status).toBe('wait');
      expect(recovered).toHaveLength(0);
      const bob = customer('bob'); const other = await checkout(restarted, bob, cart('A', 'product-2', 'slot-2'));
      await bounded(restarted.emails.dispatchFor(other.order.id, emailRecipientHash(bob.email)));
      expect(recovered).toHaveLength(1); recovered.length = 0;
      fixture.clock.value = new Date(new Date(claimed.leaseUntil!).getTime() + 1);
      await restarted.emails.dispatchFor(order.id, emailRecipientHash(alice.email));
      expect(recovered).toHaveLength(1); expect(recovered[0]?.messageId).toBe(original[0]?.messageId);
    } finally { release.release(); await bounded(sending); }
    await restarted.emails.dispatchFor(order.id, emailRecipientHash(alice.email));
    expect(recovered).toHaveLength(2); expect(recovered[1]?.messageId).not.toBe(recovered[0]?.messageId);
    expect((await restarted.emails.list(operator, 'A')).messages.filter((message) => message.orderId === order.id).every((message) => message.status === 'sent')).toBe(true);
  }, 25000);

  it('head email in retry blocca tail senza cambiare membership; head completato rende tail eseguibile', async () => {
    const fixture = await setup(); let fail = true; const calls: OperationalEmailMessage[] = [];
    const app = fixture.runtime(fixture.a, { sender: { send: async (message) => { calls.push(message); if (fail) throw new Error('SMTP simulato'); } } });
    const alice = customer('alice'); const order = (await checkout(app, alice)).order;
    await app.service.action(operator, order.id, { action: 'accept' });
    const hash = emailRecipientHash(alice.email); const before = await queue(app, order.id, alice.email, fixture.clock.value);
    expect(before.pending).toBe(2);
    const outcome = await app.emails.dispatchFor(order.id, hash); expect(outcome.status).toBe('wait');
    const retry = await queue(app, order.id, alice.email, fixture.clock.value);
    expect(retry.generation).toBe(before.generation); expect(retry.pending).toBe(2);
    expect(retry.plans.map((job) => job.fingerprint)).toEqual(before.plans.map((job) => job.fingerprint));
    await app.emails.dispatchFor(order.id, hash); expect(calls).toHaveLength(1);
    const overview = await app.emails.list(operator, 'A');
    const head = overview.messages.find((message) => message.orderId === order.id && message.status === 'retrying');
    expect(head?.nextAttemptAt).toBeTruthy();
    fixture.clock.value = new Date(new Date(head!.nextAttemptAt!).getTime() + 1); fail = false;
    await app.emails.dispatchFor(order.id, hash);
    const next = await queue(app, order.id, alice.email, fixture.clock.value);
    expect(next.pending).toBe(1); expect(next.generation).toBeGreaterThan(retry.generation);
    await app.emails.dispatchFor(order.id, hash);
    expect(calls).toHaveLength(3); expect(calls[0]?.messageId).toBe(calls[1]?.messageId); expect(calls[2]?.messageId).not.toBe(calls[1]?.messageId);
    expect((await app.emails.list(operator, 'A')).messages.filter((message) => message.orderId === order.id).every((message) => message.status === 'sent')).toBe(true);
    expect((await fixture.b.query('SELECT key FROM runtime_jobs WHERE kind=$1 AND entity_id=$2', ['email', order.id])).rowCount).toBeGreaterThan(0);
  }, 20000);

  it('email overview resta monotono e conserva entrambi i nuovi messaggi di ordini concorrenti', async () => {
    const fixture = await setup(); const app = fixture.runtime(fixture.a); const other = fixture.runtime(fixture.b);
    const first = await checkout(app, customer('first')); const initialOverview = await app.emails.list(operator, 'A');
    await complete(app, first.order.id);
    const alice = customer('alice'); const bob = customer('bob');
    const [a, b] = await Promise.all([request(app, alice), request(other, bob, cart('A', 'product-2', 'slot-2'))]);
    const results = await bounded(Promise.all([app.service.checkout(alice, a), other.service.checkout(bob, b)]));
    const final = await other.emails.list(operator, 'A'); expect(final.revision).toBeGreaterThan(initialOverview.revision);
    for (const result of results) expect(final.messages.some((message) => message.orderId === result.order.id && message.event === 'received')).toBe(true);
    for (const previous of initialOverview.messages) expect(final.messages.some((message) => message.id === previous.id)).toBe(true);
  }, 20000);

  for (const personal of [false, true]) {
    it(`utilizzo coupon storico preservato dopo restart contro richieste concorrenti: ${personal ? 'limite personale' : 'limite globale'}`, async () => {
      const fixture = await setup(); const app = fixture.runtime(fixture.a); const owner = customer('historic');
      await app.promotions.saveCoupon(operator, 'A', { code: 'TEST', active: true, kind: 'fixed', value: 100, startsAt: null, endsAt: null,
        minimumCents: 0, productIds: [], globalLimit: personal ? null : 2, perCustomerLimit: personal ? 2 : null });
      const selected = { ...cart(), benefits: { couponCodes: ['TEST'], redeemReward: false } };
      const historical = await checkout(app, owner, selected); await complete(app, historical.order.id);
      const restarted = fixture.runtime(fixture.b); const actorA = personal ? owner : customer('alice'); const actorB = personal ? owner : customer('bob');
      const [inputA, inputB] = await Promise.all([request(app, actorA, selected), request(restarted, actorB, { ...selected, lines: [line('product-2')], slotId: 'slot-2' })]);
      const results = await bounded(Promise.allSettled([app.service.checkout(actorA, inputA), restarted.service.checkout(actorB, inputB)]));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expect(rejected?.status === 'rejected' ? rejected.reason : null).toMatchObject({ code: 'coupon_limit_reached' });
      const configuration = await restarted.promotions.configuration(operator, 'A');
      expect(configuration.usage.reduce((sum, item) => sum + item.consumed + item.reserved, 0)).toBe(2);
    }, 25000);
  }

  it('punti storici sono spendibili una sola volta fra richieste concorrenti dopo restart', async () => {
    const fixture = await setup(); const app = fixture.runtime(fixture.a); const alice = customer('alice');
    const configuration = await app.promotions.configuration(operator, 'A');
    await app.promotions.saveProgram(operator, 'A', { enabled: true, pointsPerEuro: 10, rewardPoints: 100, rewardCents: 500, revision: configuration.program.revision });
    const historical = await checkout(app, alice); await complete(app, historical.order.id);
    expect((await app.promotions.wallet(alice, 'A')).availablePoints).toBe(100);
    const restarted = fixture.runtime(fixture.b);
    const selected = { ...cart(), benefits: { couponCodes: [], redeemReward: true } };
    const [inputA, inputB] = await Promise.all([request(app, alice, selected), request(restarted, alice, { ...selected, lines: [line('product-2')], slotId: 'slot-2' })]);
    const results = await bounded(Promise.allSettled([app.service.checkout(alice, inputA), restarted.service.checkout(alice, inputB)]));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' ? rejected.reason : null).toMatchObject({ code: 'loyalty_insufficient' });
    const wallet = await restarted.promotions.wallet(alice, 'A'); expect(wallet.availablePoints).toBe(0);
    expect(wallet.balancePoints).toBeGreaterThanOrEqual(0); expect(wallet.heldPoints).toBeGreaterThanOrEqual(0);
    const used = wallet.movements.filter((movement) => movement.kind === 'reward' && ['reserved', 'spent'].includes(movement.status));
    expect(used).toHaveLength(1); expect(Math.abs(used[0]!.points)).toBe(100);
  }, 25000);
});
