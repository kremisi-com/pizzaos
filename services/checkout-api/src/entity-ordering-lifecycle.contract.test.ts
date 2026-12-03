// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IndividualStore } from '@pizzaos/domain';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import {
  activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql,
  pauseOrderingStorageWrites, resumeOrderingStorageWrites, rollbackOrderingEntityActivation,
} from './entity-ordering-repository';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
const config = (id: string): IndividualStore => ({ id, name: `Sede ${id}`, latitude: 45, longitude: 9,
  acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [] });
const initial = () => ({ stores: { A: config('A'), B: config('B') }, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 });
const selection = (storeId = 'A') => ({ kind: 'store' as const, operation: 'save' as const, storeId });
const readSelection = (storeId = 'A') => ({ kind: 'store' as const, operation: 'catalog' as const, storeId });
function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; }); return { promise, release };
}
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function bounded<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Attesa test oltre il limite')), ms);
  })]); } finally { clearTimeout(timer); }
}
async function setup() {
  expect((await admin.query('SELECT current_database() AS database')).rows[0]?.database).toBe('pizzaos_individual_test');
  const schema = `entity_lifecycle_${randomUUID().replaceAll('-', '')}`;
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3, connectionTimeoutMillis: 2000 }));
  fixtures.push({ schema, pools }); await admin.query(`CREATE SCHEMA "${schema}"`);
  const a = pools[0]!; const b = pools[1]!;
  await a.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await a.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)', [JSON.stringify(initial())]);
  await a.query(entityOrderingSchemaSql);
  const preview = await convertOrderingStorage(a, { apply: false, environment: 'test' });
  const hash = preview.sourceHash;
  return { a, b, hash, repoA: createEntityOrderingRepository(a), repoB: createEntityOrderingRepository(b) };
}
const options = (hash: string) => ({ environment: 'test' as const, expectedSourceHash: hash, writersStopped: true as const });
async function apply(pool: Pool, hash: string) {
  await convertOrderingStorage(pool, { environment: 'test', apply: true, expectedSourceHash: hash });
}
async function legacy(pool: Pool) {
  return (await pool.query('SELECT snapshot FROM individual_ordering_state WHERE id=1')).rows[0]?.snapshot as unknown;
}
async function oldWrite(pool: Pool) {
  return pool.query('UPDATE individual_ordering_state SET snapshot=$1 WHERE id=1', [JSON.stringify(initial())]);
}
afterAll(async () => {
  try {
    for (const fixture of fixtures) {
      await Promise.all(fixture.pools.map((pool) => pool.end())); await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`);
    }
  } finally { await admin.end(); }
}, 20000);

describe('sospensione e recupero storage attraverso API pubbliche', () => {
  it('espone le tre operazioni di manutenzione esplicita', () => {
    expect(typeof pauseOrderingStorageWrites).toBe('function');
    expect(typeof resumeOrderingStorageWrites).toBe('function');
    expect(typeof rollbackOrderingEntityActivation).toBe('function');
  });

  it('pausa snapshot prima di apply: vecchio writer bloccato, letture consentite e hash resume vincolante', async () => {
    const { a, b, hash } = await setup();
    expect(await pauseOrderingStorageWrites(a, { environment: 'test' })).toMatchObject({ mode: 'snapshot', paused: true });
    expect(await pauseOrderingStorageWrites(b, { environment: 'test' })).toMatchObject({ mode: 'snapshot', paused: true });
    await expect(oldWrite(b)).rejects.toThrow(); expect(await legacy(a)).toEqual(initial());
    await expect(resumeOrderingStorageWrites(a, { environment: 'test', expectedSourceHash: '0'.repeat(64) }))
      .rejects.toMatchObject({ code: 'storage_conversion_conflict' });
    await expect(oldWrite(b)).rejects.toThrow(); expect(await legacy(a)).toEqual(initial());
    expect(await resumeOrderingStorageWrites(b, { environment: 'test', expectedSourceHash: hash })).toMatchObject({ mode: 'snapshot', paused: false });
    await expect(oldWrite(a)).resolves.toMatchObject({ rowCount: 1 });
  }, 15000);

  for (const alreadyPaused of [true, false]) {
  it(`activate keepWritesPaused blocca callback e consente read; pausa precedente ${alreadyPaused}`, async () => {
    const { a, b, hash, repoA, repoB } = await setup();
    if (alreadyPaused) await pauseOrderingStorageWrites(a, { environment: 'test' });
    await apply(a, hash);
    expect(await activateOrderingEntityStorage(a, { ...options(hash), keepWritesPaused: true }))
      .toMatchObject({ mode: 'entities', writesPaused: true });
    expect(await repoB.read!((state) => state.stores.A, readSelection())).toEqual(config('A'));
    let callbackCalls = 0;
    await expect(repoA.transact((state) => { callbackCalls += 1; state.stores.A!.name = 'Scrittura vietata'; }, selection()))
      .rejects.toMatchObject({ code: 'service_unavailable' });
    expect(callbackCalls).toBe(0); expect(await legacy(b)).toEqual(initial());
    await expect(oldWrite(b)).rejects.toThrow();
    expect(await activateOrderingEntityStorage(b, options(hash))).toMatchObject({ activated: false, writesPaused: true });
    expect((await repoA.read!((state) => state.stores.A, readSelection()))?.name).toBe('Sede A');
    await resumeOrderingStorageWrites(a, { environment: 'test', expectedSourceHash: hash });
    await repoB.transact((state) => { state.stores.A!.name = 'Scrittura consentita'; }, selection());
    expect((await repoA.read!((state) => state.stores.A, readSelection()))?.name).toBe('Scrittura consentita');
    expect(await legacy(a)).toEqual(initial());
  }, 15000);
  }

  it('rollback preuso accetta zero changed transaction ed è ripetibile restando sospeso', async () => {
    const { a, b, hash, repoA } = await setup(); await apply(a, hash);
    await activateOrderingEntityStorage(a, options(hash));
    expect(await repoA.transact(() => 'no-op', selection())).toBe('no-op');
    await pauseOrderingStorageWrites(b, { environment: 'test' });
    const rollback = await rollbackOrderingEntityActivation(a, options(hash));
    expect(rollback).toMatchObject({ mode: 'converted', paused: true, rolledBack: true, sourceHash: hash });
    expect(await rollbackOrderingEntityActivation(b, options(hash))).toMatchObject({ mode: 'converted', paused: true, rolledBack: false, sourceHash: hash });
    let callbacks = 0;
    await expect(repoA.transact(() => { callbacks += 1; }, selection())).rejects.toMatchObject({ code: 'service_unavailable' });
    expect(callbacks).toBe(0); expect(await legacy(a)).toEqual(initial()); await expect(oldWrite(b)).rejects.toThrow();
  }, 15000);

  it('resume chiude definitivamente la finestra anche senza modifiche canoniche', async () => {
    const { a, b, hash, repoA } = await setup(); await apply(a, hash);
    await activateOrderingEntityStorage(a, { ...options(hash), keepWritesPaused: true });
    await expect(resumeOrderingStorageWrites(b, { environment: 'test', expectedSourceHash: '0'.repeat(64) }))
      .rejects.toMatchObject({ code: 'storage_conversion_conflict' });
    expect(await resumeOrderingStorageWrites(a, { environment: 'test', expectedSourceHash: hash })).toMatchObject({ mode: 'entities', paused: false });
    await pauseOrderingStorageWrites(b, { environment: 'test' });
    await expect(rollbackOrderingEntityActivation(a, options(hash))).rejects.toMatchObject({ code: 'storage_conversion_conflict' });
    expect(await pauseOrderingStorageWrites(a, { environment: 'test' })).toMatchObject({ mode: 'entities', paused: true });
    expect(await repoA.read!((state) => state.stores.A, readSelection())).toEqual(config('A'));
    expect(await legacy(a)).toEqual(initial()); await expect(oldWrite(b)).rejects.toThrow();
  }, 15000);

  it('una modifica seguita da ritorno ai valori iniziali impedisce rollback', async () => {
    const { a, b, hash, repoA } = await setup(); await apply(a, hash); await activateOrderingEntityStorage(a, options(hash));
    await repoA.transact((state) => { state.stores.A!.name = 'Temporaneamente diversa'; }, selection());
    await repoA.transact((state) => { state.stores.A!.name = 'Sede A'; }, selection());
    expect(await repoA.read!((state) => state.stores.A, readSelection())).toEqual(config('A'));
    await pauseOrderingStorageWrites(b, { environment: 'test' });
    await expect(rollbackOrderingEntityActivation(a, options(hash))).rejects.toMatchObject({ code: 'storage_conversion_conflict' });
    expect(await pauseOrderingStorageWrites(a, { environment: 'test' })).toMatchObject({ mode: 'entities', paused: true });
    expect(await repoA.read!((state) => state.stores.A, readSelection())).toEqual(config('A'));
    expect(await legacy(b)).toEqual(initial()); await expect(oldWrite(b)).rejects.toThrow();
  }, 15000);

  it('pause drena writer in corso, preservando prima della pausa il parallelismo disgiunto', async () => {
    const { a, b, hash, repoA, repoB } = await setup(); await apply(a, hash); await activateOrderingEntityStorage(a, options(hash));
    const entered = gate(); const release = gate(); let pauseCompleted = false;
    const writing = repoA.transact(async (state) => {
      state.stores.A!.name = 'A aggiornata'; entered.release(); await release.promise;
    }, selection('A')); void writing.catch(() => {});
    let pausing: ReturnType<typeof pauseOrderingStorageWrites> | undefined;
    try {
      await bounded(Promise.race([entered.promise, writing]));
      await bounded(repoB.transact((state) => { state.stores.B!.name = 'B aggiornata'; }, selection('B')));
      pausing = pauseOrderingStorageWrites(b, { environment: 'test' }).then((report) => { pauseCompleted = true; return report; });
      void pausing.catch(() => {}); await pause(80); expect(pauseCompleted).toBe(false);
    } finally { release.release(); await bounded(writing); if (pausing) await bounded(pausing); }
    expect(pauseCompleted).toBe(true);
    expect((await repoA.read!((state) => state.stores.A, readSelection('A')))?.name).toBe('A aggiornata');
    expect((await repoB.read!((state) => state.stores.B, readSelection('B')))?.name).toBe('B aggiornata');
    let callbackCalls = 0;
    await expect(repoB.transact(() => { callbackCalls += 1; }, selection())).rejects.toMatchObject({ code: 'service_unavailable' });
    expect(callbackCalls).toBe(0); expect(await legacy(a)).toEqual(initial());
  }, 15000);
});
