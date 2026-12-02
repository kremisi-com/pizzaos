// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEntityRepository, entitySchemaSql, type EntityRef, type EntityResource } from './persistence/index';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
  || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const schema = `entity_shared_${randomUUID().replaceAll('-', '')}`;
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const poolA = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3, connectionTimeoutMillis: 2000 });
const poolB = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3, connectionTimeoutMillis: 2000 });
const repoA = createEntityRepository(poolA);
const repoB = createEntityRepository(poolB);
const ref = (namespace = 'order'): EntityRef => ({ namespace, id: randomUUID() });
const shared = (key: EntityRef): EntityResource => ({ ref: key, mode: 'shared' });
const exclusive = (key: EntityRef): EntityResource => ({ ref: key, mode: 'exclusive' });
function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function bounded<T>(promise: Promise<T>, ms = 2000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Attesa test oltre il limite')), ms);
    })]);
  } finally { clearTimeout(timer); }
}

beforeAll(async () => {
  const identity = await admin.query<{ database: string }>('SELECT current_database() AS database');
  expect(identity.rows[0]?.database).toBe('pizzaos_individual_test');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await poolA.query(entitySchemaSql);
}, 10000);
afterAll(async () => {
  await Promise.all([poolA.end(), poolB.end()]);
  try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
  finally { await admin.end(); }
}, 10000);

describe('risorse condivise ed esclusive tra pool PostgreSQL distinti', () => {
  it('due ordini procedono con configurazione shared; exclusive attende entrambi', async () => {
    const config = ref('store-config'); const orderA = ref(); const orderB = ref();
    await repoA.write([config], (tx) => tx.put(config, { revision: 1 }));
    const enteredA = gate(); const enteredB = gate(); const releaseA = gate(); const releaseB = gate();
    let exclusiveEntered = false;
    const running: Promise<unknown>[] = [];
    try {
      const first = repoA.write([shared(config), orderA], async (tx) => {
        expect(await tx.get(config)).toMatchObject({ document: { revision: 1 } });
        await tx.put(orderA, { status: 'paid' }); enteredA.release(); await releaseA.promise;
      });
      running.push(first); void first.catch(() => {});
      await bounded(Promise.race([enteredA.promise, first]));
      const second = repoB.write([orderB, shared(config)], async (tx) => {
        expect(await tx.get(config)).toMatchObject({ document: { revision: 1 } });
        await tx.put(orderB, { status: 'paid' }); enteredB.release(); await releaseB.promise;
      });
      running.push(second); void second.catch(() => {});
      await bounded(Promise.race([enteredB.promise, second]));
      const edit = repoB.write([exclusive(config)], async (tx) => {
        exclusiveEntered = true; await tx.put(config, { revision: 2 });
      });
      running.push(edit); void edit.catch(() => {});
      await pause(80); expect(exclusiveEntered).toBe(false);
      releaseA.release(); await bounded(first);
      await pause(80); expect(exclusiveEntered).toBe(false);
      releaseB.release(); await bounded(Promise.all([second, edit]));
      expect(exclusiveEntered).toBe(true);
    } finally {
      releaseA.release(); releaseB.release(); await bounded(Promise.allSettled(running), 4000);
    }
    expect(await repoA.read((tx) => tx.get(config))).toMatchObject({ version: 2, document: { revision: 2 } });
    expect(await repoB.read((tx) => tx.get(orderA))).toMatchObject({ document: { status: 'paid' } });
    expect(await repoA.read((tx) => tx.get(orderB))).toMatchObject({ document: { status: 'paid' } });
  });

  for (const operation of ['put', 'remove'] as const) {
    it(`shared non autorizza ${operation} e annulla altre scritture`, async () => {
      const config = ref('store-config'); const order = ref();
      await repoA.write([config], (tx) => tx.put(config, { value: 'original' }));
      await expect(repoB.write([shared(config), order], async (tx) => {
        await tx.put(order, { partial: true });
        if (operation === 'put') await tx.put(config, { value: 'changed' });
        else await tx.remove(config);
      })).rejects.toMatchObject({ code: 'entity_resource_required' });
      expect(await repoA.read((tx) => tx.get(order))).toBeNull();
      expect(await repoA.read((tx) => tx.get(config))).toMatchObject({ version: 1, document: { value: 'original' } });
    });
  }

  it('la forma exclusive esplicita autorizza put e remove', async () => {
    const key = ref();
    await repoA.write([exclusive(key)], (tx) => tx.put(key, { value: 1 }));
    expect(await repoB.read((tx) => tx.get(key))).toMatchObject({ document: { value: 1 } });
    await repoB.write([exclusive(key)], (tx) => tx.remove(key));
    expect(await repoA.read((tx) => tx.get(key))).toBeNull();
  });

  it('consolida duplicati mixed prima di acquisire liste inverse senza deadlock', async () => {
    const a = ref('config'); const b = ref('config');
    const first = repoA.write([shared(a), exclusive(b), a, shared(b)], async (tx) => {
      await tx.put(a, { writer: 'first' }); await pause(30); await tx.put(b, { writer: 'first' });
    });
    const second = repoB.write([shared(b), exclusive(a), b, shared(a)], async (tx) => {
      await tx.put(b, { writer: 'second' }); await pause(30); await tx.put(a, { writer: 'second' });
    });
    await bounded(Promise.all([first, second]));
    const records = await repoA.read(async (tx) => [await tx.get(a), await tx.get(b)]);
    expect(records[0]?.document).toEqual(records[1]?.document);
    expect(records.map((record) => record?.version)).toEqual([2, 2]);
  });

  it('shared su risorsa assente non crea documenti e non autorizza remove', async () => {
    const key = ref('config');
    await repoA.write([shared(key)], async (tx) => { expect(await tx.get(key)).toBeNull(); });
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
    await expect(repoB.write([shared(key)], (tx) => tx.remove(key)))
      .rejects.toMatchObject({ code: 'entity_resource_required' });
  });

  it('ordina insiemi sovrapposti con shared/exclusive opposti senza deadlock', async () => {
    const a = ref('config'); const b = ref('config');
    await bounded(Promise.all([
      repoA.write([shared(a), exclusive(b)], async (tx) => {
        await pause(30); await tx.put(b, { writer: 'first' });
      }),
      repoB.write([shared(b), exclusive(a)], async (tx) => {
        await pause(30); await tx.put(a, { writer: 'second' });
      }),
    ]));
    expect(await repoA.read((tx) => tx.get(a))).toMatchObject({ version: 1, document: { writer: 'second' } });
    expect(await repoB.read((tx) => tx.get(b))).toMatchObject({ version: 1, document: { writer: 'first' } });
  });

  const malformed: unknown[] = [
    { ref: { namespace: 'config', id: 'a' }, mode: 'read' },
    { ref: { namespace: 'config', id: 'a' }, mode: null },
    { ref: { namespace: 'config', id: 'a' } },
    { ref: { namespace: 'config', id: 'a' }, mode: 'shared', extra: true },
    { ref: { namespace: '', id: 'a' }, mode: 'shared' },
    { ref: { namespace: 'config', id: '' }, mode: 'exclusive' },
    { ref: null, mode: 'shared' },
    { namespace: 'config', id: 'a', mode: 'shared' },
  ];
  for (const [index, resource] of malformed.entries()) {
    it(`rifiuta forma risorsa malformata ${index + 1} prima della callback`, async () => {
      let entered = false;
      await expect(repoA.write([resource as EntityResource], () => { entered = true; }))
        .rejects.toMatchObject({ code: 'invalid_entity_input' });
      expect(entered).toBe(false);
    });
  }
});
