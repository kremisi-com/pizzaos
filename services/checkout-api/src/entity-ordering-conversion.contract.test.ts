// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IndividualStore } from '@pizzaos/domain';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import {
  activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql,
} from './entity-ordering-repository';
import { createOrderingService } from './ordering-service';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
  || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
const operator = { id: 'operator', name: 'Operatore', email: 'operator@example.test' };
const store: IndividualStore = {
  id: 'A', name: 'Sede originale', latitude: 45, longitude: 9, acceptingOrders: true,
  deliveryBands: [], ingredients: [], products: [], slots: [], contactEmail: 'private-marker@example.test',
};
function source() {
  return { stores: { A: structuredClone(store) }, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 };
}
async function setup() {
  const identity = await admin.query<{ database: string }>('SELECT current_database() AS database');
  expect(identity.rows[0]?.database).toBe('pizzaos_individual_test');
  const schema = `entity_fence_${randomUUID().replaceAll('-', '')}`;
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3, connectionTimeoutMillis: 2000 }));
  fixtures.push({ schema, pools });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0]!.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await pools[0]!.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)', [JSON.stringify(source())]);
  await pools[0]!.query(entityOrderingSchemaSql);
  const preview = await convertOrderingStorage(pools[0]!, { apply: false, environment: 'test' });
  return { a: pools[0]!, b: pools[1]!, preview };
}
const options = (hash: string) => ({ environment: 'test' as const, expectedSourceHash: hash, writersStopped: true as const });
async function legacy(pool: Pool) {
  return (await pool.query('SELECT snapshot,snapshot_version,updated_at FROM individual_ordering_state WHERE id=1')).rows[0] as unknown;
}
async function apply(pool: Pool, hash: string) {
  return convertOrderingStorage(pool, { environment: 'test', apply: true, expectedSourceHash: hash });
}
const unused = async (): Promise<never> => { throw new Error('Nessuna chiamata provider prevista nella conversione'); };
function service(pool: Pool) {
  return createOrderingService({ repository: createEntityOrderingRepository(pool), superadminEmails: [operator.email],
    now: () => new Date('2026-12-02T10:00:00.000Z'),
    payments: { create: unused, read: unused, cancel: unused, refund: unused, readRefund: unused },
  });
}
afterAll(async () => {
  try {
    for (const fixture of fixtures) {
      await Promise.all(fixture.pools.map((pool) => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`);
    }
  } finally { await admin.end(); }
}, 20000);

describe('conversione e fence attraverso sole API operative pubbliche', () => {
  it('preview è read-only, aggregato e non abilita il writer', async () => {
    const { a, b, preview } = await setup(); const before = await legacy(a);
    const fixture = fixtures.at(-1);
    if (!fixture) throw new Error('Schema test assente');
    const readOnly = new Pool({ connectionString: databaseUrl,
      options: `-c search_path=${fixture.schema} -c default_transaction_read_only=on`, connectionTimeoutMillis: 2000 });
    let repeated: Awaited<ReturnType<typeof convertOrderingStorage>>;
    try { repeated = await convertOrderingStorage(readOnly, { environment: 'test', apply: false }); }
    finally { await readOnly.end(); }
    expect(repeated).toMatchObject({ applied: false, sourceHash: preview.sourceHash, restoredHash: preview.sourceHash, matches: true });
    expect(repeated.sourceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(await legacy(a)).toEqual(before);
    expect(JSON.stringify(repeated)).not.toContain('private-marker@example.test');
    expect(JSON.stringify(repeated)).not.toContain('Sede originale');
    await expect(createEntityOrderingRepository(b).read!(() => null)).rejects.toMatchObject({ code: 'service_unavailable' });
  }, 15000);

  it('apply richiede hash esatto e non attiva implicitamente', async () => {
    const { a, b, preview } = await setup(); const before = await legacy(a);
    await expect(convertOrderingStorage(a, { environment: 'test', apply: true })).rejects.toThrow();
    await expect(apply(a, '0'.repeat(64))).rejects.toMatchObject({ code: 'storage_conversion_conflict' });
    expect(await legacy(b)).toEqual(before);
    const converted = await apply(a, preview.sourceHash);
    expect(converted).toMatchObject({ applied: true, sourceHash: preview.sourceHash, matches: true });
    await expect(createEntityOrderingRepository(b).read!(() => null)).rejects.toMatchObject({ code: 'service_unavailable' });
  }, 15000);

  it('sorgente cambiata invalida il confronto e il successivo apply usa solo dati nuovi', async () => {
    const { a, b, preview } = await setup();
    const changed = source(); changed.stores.A.name = 'Sede sorgente aggiornata';
    await b.query('UPDATE individual_ordering_state SET snapshot=$1 WHERE id=1', [JSON.stringify(changed)]);
    await expect(apply(a, preview.sourceHash)).rejects.toMatchObject({ code: 'storage_conversion_conflict' });
    const current = await convertOrderingStorage(a, { environment: 'test', apply: false });
    expect(current.sourceHash).not.toBe(preview.sourceHash);
    await apply(a, current.sourceHash); await activateOrderingEntityStorage(b, options(current.sourceHash));
    expect((await service(a).catalog('A', operator)).name).toBe('Sede sorgente aggiornata');
  }, 15000);

  it('activate richiede conversione applicata, writersStopped e sorgente ancora coincidente', async () => {
    const { a, b, preview } = await setup();
    await expect(activateOrderingEntityStorage(a, options(preview.sourceHash))).rejects.toThrow();
    await apply(a, preview.sourceHash);
    await expect(activateOrderingEntityStorage(a, { ...options(preview.sourceHash), writersStopped: false } as unknown as Parameters<typeof activateOrderingEntityStorage>[1])).rejects.toThrow();
    const changed = source(); changed.stores.A.name = 'Cambiata dopo apply';
    await b.query('UPDATE individual_ordering_state SET snapshot=$1 WHERE id=1', [JSON.stringify(changed)]);
    await expect(activateOrderingEntityStorage(a, options(preview.sourceHash))).rejects.toThrow();
    await expect(createEntityOrderingRepository(b).read!(() => null)).rejects.toMatchObject({ code: 'service_unavailable' });
    const refreshed = await convertOrderingStorage(a, { environment: 'test', apply: false });
    await apply(a, refreshed.sourceHash); await activateOrderingEntityStorage(b, options(refreshed.sourceHash));
    expect((await service(a).catalog('A', operator)).name).toBe('Cambiata dopo apply');
  }, 15000);

  it('fence blocca writer già connessi ma mantiene letture e attivazione ripetibile', async () => {
    const { a, b, preview } = await setup(); const oldConnection = await b.connect();
    try {
      const before = await legacy(a); await apply(a, preview.sourceHash);
      expect(await activateOrderingEntityStorage(a, options(preview.sourceHash))).toMatchObject({ mode: 'entities', activated: true });
      await expect(oldConnection.query('UPDATE individual_ordering_state SET snapshot=$1 WHERE id=1', [JSON.stringify(source())])).rejects.toThrow();
      await expect(oldConnection.query('DELETE FROM individual_ordering_state WHERE id=1')).rejects.toThrow();
      await expect(oldConnection.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1) ON CONFLICT(id) DO UPDATE SET snapshot=EXCLUDED.snapshot', [JSON.stringify(source())])).rejects.toThrow();
      expect((await oldConnection.query('SELECT snapshot FROM individual_ordering_state WHERE id=1')).rows[0]?.snapshot).toEqual(source());
      expect(await legacy(a)).toEqual(before);
      expect(await activateOrderingEntityStorage(b, options(preview.sourceHash))).toMatchObject({ mode: 'entities', activated: false, sourceHash: preview.sourceHash });
    } finally { oldConnection.release(); }
  }, 15000);

  it('dopo mutazioni canoniche non riconverte né ripristina lo snapshot congelato', async () => {
    const { a, b, preview } = await setup(); await apply(a, preview.sourceHash); await activateOrderingEntityStorage(a, options(preview.sourceHash));
    const before = await legacy(a); const canonical = service(b);
    const existing = await canonical.catalog('A', operator);
    await canonical.saveStore(operator, { ...existing, name: 'Sede canonica aggiornata' });
    try { await apply(a, preview.sourceHash); } catch { /* Il contratto consente rifiuto esplicito o no-op senza perdita. */ }
    expect((await service(a).catalog('A', operator)).name).toBe('Sede canonica aggiornata');
    expect(await legacy(b)).toEqual(before);
  }, 15000);
});
