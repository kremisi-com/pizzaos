// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { activateOrderingEntityStorage, convertOrderingStorage, entityOrderingSchemaSql, pauseOrderingStorageWrites } from './entity-ordering-repository';
import { entityRealtimeSchemaSql } from './realtime/repository';
import { bootstrapRuntimeState } from './bootstrap-state';
import { createOrderingRuntimeRepository } from './ordering-runtime-repository';
import { createOperationalEmailServices } from './operational-emails/index';
import { createGroupOrderingService } from './group/group-service';
import type { OrderingPayments, OrderingState } from './ordering-contract';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pool: Pool }[] = [];
const now = new Date('2026-12-02T10:00:00.000Z');
async function setup() {
  const schema = `bootstrap_recovery_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3 });
  fixtures.push({ schema, pool }); await admin.query(`CREATE SCHEMA "${schema}"`);
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  const source: OrderingState = { stores: { A: { id: 'A', name: 'Sede A', latitude: 45, longitude: 9,
    timeZone: 'Europe/Rome', acceptingOrders: true, deliveryBands: [], ingredients: [{ id: 'i', name: 'Ingrediente', stock: 20 }],
    products: [{ id: 'p', name: 'Prodotto', description: '', priceCents: 1000, available: true, allergens: [], ingredients: { i: 1 }, options: [] }],
    slots: [{ id: 's', startsAt: '2026-12-02T12:00:00.000Z', capacity: 20 }] } },
  memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pool.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)', [JSON.stringify(source)]);
  await pool.query(entityOrderingSchemaSql); await pool.query(entityRealtimeSchemaSql);
  const preview = await convertOrderingStorage(pool, { apply: false, environment: 'test' });
  await convertOrderingStorage(pool, { apply: true, environment: 'test', expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(pool, { environment: 'test', expectedSourceHash: preview.sourceHash, writersStopped: true });
  const admission = { admit: vi.fn(async () => ({ runId: `run_${randomUUID()}` })) };
  await bootstrapRuntimeState(pool, { apply: true, environment: 'test', admission, now });
  const repository = createOrderingRuntimeRepository(pool, admission);
  const unused = async (): Promise<never> => { throw new Error('Provider inatteso'); };
  const payments: OrderingPayments = { create: async () => ({ id: 'pi_synthetic_share', status: 'requires_action', clientSecret: 'synthetic' }),
    read: unused, cancel: unused, refund: unused, readRefund: unused };
  const operational = createOperationalEmailServices({ repository, payments, now: () => new Date(now), superadminEmails: [],
    email: { environment: 'test', mode: 'test_open', from: 'noreply@example.test', sender: { send: unused } } });
  const groups = createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments, now: () => new Date(now) });
  const access = { actor: { id: 'alice', name: 'Cliente', email: 'alice@example.test' } };
  const group = await groups.create(access, { storeId: 'A', lines: [{ productId: 'p', quantity: 1, optionIds: [], notes: '' }], idempotencyKey: 'group' });
  await groups.payShare(access, group.id, { revision: group.revision, idempotencyKey: 'share' });
  expect((await jobs(pool)).length).toBeGreaterThan(0);
  return { pool, admission };
}
async function jobs(pool: Pool) {
  return (await pool.query<{ key: string; generation: number; dispatch_id: string; run_id: string | null; status: string }>(
    'SELECT key,generation,dispatch_id,run_id,status FROM runtime_jobs ORDER BY key')).rows;
}
async function signals(pool: Pool) {
  return { revisions: (await pool.query('SELECT * FROM realtime_revisions ORDER BY scope_kind,scope_id,topic')).rows,
    grants: (await pool.query('SELECT * FROM realtime_grants ORDER BY subject_kind,subject_id,scope_kind,scope_id,topic')).rows };
}
afterAll(async () => {
  try { for (const fixture of fixtures) { await fixture.pool.end(); await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`); } }
  finally { await admin.end(); }
}, 20000);

describe('recupero esplicito run durevoli invariati', () => {
  it('bootstrap normale non ri-ammette; recupero dry-run conta senza scrivere né ammettere', async () => {
    const { pool, admission } = await setup(); await pauseOrderingStorageWrites(pool, { environment: 'test' });
    const before = await jobs(pool); const beforeSignals = await signals(pool); admission.admit.mockClear();
    expect((await bootstrapRuntimeState(pool, { apply: true, environment: 'test', admission, now })).jobs).toBe(0);
    const report = await bootstrapRuntimeState(pool, { apply: false, environment: 'test', recoverExistingRuns: true, now });
    expect(report.jobs).toBe(before.length); expect(admission.admit).not.toHaveBeenCalled();
    expect(await jobs(pool)).toEqual(before); expect(await signals(pool)).toEqual(beforeSignals);
  }, 20000);

  for (const status of ['pending', 'running'] as const) {
    it(`recupero ${status} cambia generazione e dispatcher senza cambiare chiavi economiche`, async () => {
      const { pool, admission } = await setup(); await pauseOrderingStorageWrites(pool, { environment: 'test' });
      await pool.query('UPDATE runtime_jobs SET status=$1,run_id=$2', [status, 'previous-run']);
      const before = await jobs(pool); admission.admit.mockClear();
      const result = await bootstrapRuntimeState(pool, { apply: true, environment: 'test', admission, recoverExistingRuns: true, now });
      expect(result.jobs).toBe(before.length); expect(result.admissions).toBeGreaterThan(0); expect(admission.admit).toHaveBeenCalled();
      const after = await jobs(pool); expect(after.map((job) => job.key)).toEqual(before.map((job) => job.key));
      for (const [index, job] of after.entries()) {
        expect(job.generation).toBe(before[index]!.generation + 1);
        expect(job.dispatch_id).not.toBe(before[index]!.dispatch_id); expect(job.run_id).toBeNull();
      }
    }, 20000);
  }

  it('ammissione fallita annulla generazione dispatcher e segnali e mantiene pausa', async () => {
    const { pool } = await setup(); await pauseOrderingStorageWrites(pool, { environment: 'test' });
    const before = await jobs(pool); const beforeSignals = await signals(pool);
    const admission = { admit: vi.fn(async () => { throw new Error('Rifiuto simulato'); }) };
    await expect(bootstrapRuntimeState(pool, { apply: true, environment: 'test', admission, recoverExistingRuns: true, now })).rejects.toThrow();
    expect(admission.admit).toHaveBeenCalled(); expect(await jobs(pool)).toEqual(before); expect(await signals(pool)).toEqual(beforeSignals);
    let called = false;
    await expect(createOrderingRuntimeRepository(pool, admission).transact(() => { called = true; }, { kind: 'store', operation: 'save', storeId: 'A' }))
      .rejects.toMatchObject({ code: 'service_unavailable' });
    expect(called).toBe(false);
  }, 20000);

  it('un job terminale non più pianificato non viene riaperto dal recupero', async () => {
    const { pool, admission } = await setup(); await pauseOrderingStorageWrites(pool, { environment: 'test' });
    await pool.query(`INSERT INTO runtime_jobs(key,kind,entity_id,related_id,due_at,fingerprint,generation,dispatch_id,status,run_id)
      SELECT key || ':terminal-fixture',kind,'removed-entity',related_id,due_at,fingerprint,7,dispatch_id,'done','finished-run'
      FROM runtime_jobs ORDER BY key LIMIT 1`);
    const before = await jobs(pool); const terminal = before.find((job) => job.key.endsWith(':terminal-fixture'));
    expect(terminal).toBeDefined(); admission.admit.mockClear();
    const report = await bootstrapRuntimeState(pool, { apply: true, environment: 'test', admission, recoverExistingRuns: true, now });
    expect(report.jobs).toBe(before.filter((job) => job.status === 'pending' || job.status === 'running').length);
    const preserved = (await jobs(pool)).find((job) => job.key === terminal?.key);
    expect(preserved).toBeDefined(); expect(['pending', 'running']).not.toContain(preserved?.status);
    expect(preserved?.generation).toBe(terminal?.generation); expect(preserved?.dispatch_id).toBe(terminal?.dispatch_id);
  }, 20000);

  for (const apply of [false, true]) {
    it(`senza pausa rifiuta recupero apply=${apply} prima dell’ammissione`, async () => {
      const { pool, admission } = await setup(); const before = await jobs(pool); admission.admit.mockClear();
      await expect(bootstrapRuntimeState(pool, { apply, environment: 'test', admission, recoverExistingRuns: true, now })).rejects.toThrow();
      expect(admission.admit).not.toHaveBeenCalled(); expect(await jobs(pool)).toEqual(before);
    }, 20000);
  }
});
