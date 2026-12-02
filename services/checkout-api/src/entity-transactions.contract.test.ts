// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  canonicalEntityDocument, createEntityRepository, entitySchemaSql,
  type EntityChange, type EntityReader, type EntityWriter, type JsonDocument,
} from './persistence/index';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
  || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const schema = `entity_contract_${randomUUID().replaceAll('-', '')}`;
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const poolA = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 });
const poolB = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 });
const repoA = createEntityRepository(poolA);
const repoB = createEntityRepository(poolB);
const ref = (id: string = randomUUID(), namespace = 'order') => ({ namespace, id });
const gate = () => {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
};
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function bounded<T>(promise: Promise<T>, ms = 2000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Attesa test oltre il limite')), ms);
    })]);
  } finally { clearTimeout(timer); }
}
const invalidDocument = (value: unknown) => value as JsonDocument;

beforeAll(async () => {
  const identity = await admin.query<{ database: string }>('SELECT current_database() AS database');
  expect(identity.rows[0]?.database).toBe('pizzaos_individual_test');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await poolA.query(entitySchemaSql);
  await poolA.query('CREATE TABLE contract_journal (marker text PRIMARY KEY)');
}, 10000);

afterAll(async () => {
  await Promise.all([poolA.end(), poolB.end()]);
  try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
  finally { await admin.end(); }
}, 10000);

describe('contratto pubblico di persistenza per entità', () => {
  it('crea, aggiorna e confronta strutturalmente senza riscrivere altre entità', async () => {
    const a = ref(); const b = ref();
    expect(await repoA.read((tx) => tx.get(a))).toBeNull();
    await repoA.write([a, b], async (tx) => {
      expect((await tx.put(a, { nested: { x: 1, y: 2 }, values: [1, 2] }, { storeId: 'A' })).version).toBe(1);
      await tx.put(b, { untouched: true });
    });
    await repoB.write([a], async (tx) => {
      expect((await tx.put(a, { values: [1, 2], nested: { y: 2, x: 1 } }, { storeId: 'A' })).version).toBe(1);
      expect((await tx.put(a, { values: [2, 1] })).version).toBe(2);
      expect((await tx.put(a, { values: [3] })).version).toBe(3);
    });
    expect(await repoA.read((tx) => tx.get(b))).toMatchObject({ version: 1, document: { untouched: true } });
    expect(await repoA.read((tx) => tx.get(a))).toMatchObject({ version: 3, dimensions: {} });
  });

  it('stacca input, getter e risultato callback e chiude gli handle', async () => {
    const key = ref(); const document = { nested: { value: 1 } }; const dimensions = { storeId: 'A' };
    let closed: EntityWriter | undefined;
    const result = await repoA.write([key], async (tx) => {
      closed = tx;
      const saved = await tx.put(key, document, dimensions);
      document.nested.value = 2; dimensions.storeId = 'B'; saved.document.nested = { value: 3 };
      const fetched = await tx.get(key);
      if (fetched) fetched.document.nested = { value: 4 };
      expect(await tx.get(key)).toMatchObject({ document: { nested: { value: 1 } }, dimensions: { storeId: 'A' } });
      return tx.get(key);
    });
    if (result) result.document.nested = { value: 5 };
    expect(await repoB.read((tx) => tx.get(key))).toMatchObject({ document: { nested: { value: 1 } } });
    await expect(closed?.get(key)).rejects.toMatchObject({ code: 'entity_transaction_closed' });
    await expect(closed?.put(key, {})).rejects.toMatchObject({ code: 'entity_transaction_closed' });
    await expect(closed?.remove(key)).rejects.toMatchObject({ code: 'entity_transaction_closed' });
  });

  it('non crea record per i soli lock e tratta remove assente come no-op', async () => {
    const key = ref(); const hook = vi.fn();
    const repository = createEntityRepository(poolA, { beforeCommit: hook });
    await repository.write([key, key], (tx) => tx.remove(key));
    expect(await repository.read((tx) => tx.get(key))).toBeNull();
    expect(hook).not.toHaveBeenCalled();
  });

  it('richiede la risorsa per put e remove e annulla scritture precedenti', async () => {
    const allowed = ref(); const forbidden = ref();
    await expect(repoA.write([allowed], async (tx) => {
      await tx.put(allowed, { value: 1 }); await tx.put(forbidden, {});
    })).rejects.toMatchObject({ code: 'entity_resource_required' });
    expect(await repoB.read((tx) => tx.get(allowed))).toBeNull();
    await expect(repoA.write([], (tx) => tx.remove(forbidden))).rejects.toMatchObject({ code: 'entity_resource_required' });
  });

  it('filtra tutte le dimensioni, separa namespace e pagina per ID esclusivo', async () => {
    const namespace = randomUUID();
    const records = ['01', '02', '03', '04', '05'].map((id) => ref(id, namespace));
    await repoA.write(records, async (tx) => {
      for (const [index, key] of records.entries()) await tx.put(key, { index }, {
        storeId: index === 4 ? 'B' : 'A', customerId: index === 3 ? 'other' : 'C', orderId: 'O', groupId: 'G',
      });
    });
    const query = { namespace, storeId: 'A', customerId: 'C', orderId: 'O', groupId: 'G', limit: 2 };
    expect((await repoB.read((tx) => tx.query(query))).map((r) => r.ref.id)).toEqual(['01', '02']);
    expect((await repoB.read((tx) => tx.query({ ...query, afterId: '02' }))).map((r) => r.ref.id)).toEqual(['03']);
    expect(await repoB.read((tx) => tx.query({ ...query, namespace: `${namespace}-absent` }))).toEqual([]);
    expect(await repoB.read((tx) => tx.query({ ...query, groupId: 'absent' }))).toEqual([]);
  });

  it('limita la query predefinita a 100 record', async () => {
    const namespace = randomUUID();
    const keys = Array.from({ length: 102 }, (_, i) => ref(String(i).padStart(3, '0'), namespace));
    await repoA.write(keys, async (tx) => { for (const key of keys) await tx.put(key, {}); });
    expect(await repoB.read((tx) => tx.query({ namespace }))).toHaveLength(100);
    expect(await repoB.read((tx) => tx.query({ namespace, limit: 1000 }))).toHaveLength(102);
  }, 15000);

  it('rifiuta riferimenti, dimensioni e limiti invalidi', async () => {
    for (const bad of ['', 'x'.repeat(201), 'x\0y']) {
      await expect(repoA.read((tx) => tx.get(ref(bad)))).rejects.toMatchObject({ code: 'invalid_entity_input' });
      await expect(repoA.write([ref('valid', bad)], () => null)).rejects.toMatchObject({ code: 'invalid_entity_input' });
      const key = ref();
      await expect(repoA.write([key], (tx) => tx.put(key, {}, { storeId: bad }))).rejects.toMatchObject({ code: 'invalid_entity_input' });
    }
    for (const limit of [0, -1, 1001, 1.5, Number.NaN]) {
      await expect(repoA.read((tx) => tx.query({ namespace: 'order', limit }))).rejects.toMatchObject({ code: 'invalid_entity_input' });
    }
    const key = ref();
    await expect(repoA.write([key], (tx) => tx.put(key, {}, { storeId: null } as unknown as { storeId: string })))
      .rejects.toMatchObject({ code: 'invalid_entity_input' });
  });

  it('rifiuta JSON non rappresentabile senza conversioni silenziose', async () => {
    const cycle: Record<string, unknown> = {}; cycle.self = cycle;
    const symbolic = { [Symbol('hidden')]: 'value' };
    const invalid = [null, [], 1, { x: undefined }, { x: BigInt(1) }, { x: Symbol('x') },
      { x: () => 1 }, { x: new Date() }, { x: new Map() }, { x: Number.NaN }, { x: Infinity }, cycle, symbolic];
    for (const document of invalid) {
      const key = ref();
      await expect(repoA.write([key], (tx) => tx.put(key, invalidDocument(document))))
        .rejects.toMatchObject({ code: 'invalid_entity_input' });
      expect(await repoB.read((tx) => tx.get(key))).toBeNull();
    }
  });

  it('valida timeout e dimensioni anche nelle query', async () => {
    for (const timeoutMs of [0, -1, 10001, 1.5, Number.NaN]) {
      await expect(Promise.resolve().then(() => createEntityRepository(poolA, { timeoutMs }).read(() => null)))
        .rejects.toMatchObject({ code: 'invalid_entity_input' });
    }
    for (const dimensions of [{ storeId: '' }, { customerId: 'x\0y' }, { orderId: 'x'.repeat(201) }, { groupId: '' }]) {
      await expect(repoA.read((tx) => tx.query({ namespace: 'order', ...dimensions })))
        .rejects.toMatchObject({ code: 'invalid_entity_input' });
    }
  });

  it('accetta documenti JSON finiti e identificatori al limite', async () => {
    const key = ref('x'.repeat(200), randomUUID());
    const document = { array: [null, false, 1.5, 'test', { nested: [] }], empty: {} };
    await repoA.write([key], (tx) => tx.put(key, document, { storeId: 's'.repeat(200) }));
    expect(await repoB.read((tx) => tx.get(key))).toMatchObject({ document });
  });

  it('propaga il fallimento callback una volta sola e fa rollback', async () => {
    const key = ref(); const failure = new Error('callback failure'); let calls = 0;
    await expect(repoA.write([key], async (tx) => {
      calls += 1; await tx.put(key, {}); throw failure;
    })).rejects.toBe(failure);
    expect(calls).toBe(1);
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
  });

  it('rifiuta il commit con operazioni pendenti e impedisce scritture sfuggite in autocommit', async () => {
    const key = ref(); const next = ref(); let pending: Promise<unknown> | undefined;
    await expect(bounded(repoA.write([key], (tx) => {
      pending = tx.put(key, { escaped: true }).then((result) => result, (error: unknown) => error);
      return 'callback conclusa';
    }))).rejects.toMatchObject({ code: 'entity_transaction_pending' });
    if (pending) await bounded(pending);
    await repoA.write([next], (tx) => tx.put(next, { committed: true }));
    expect(await repoA.read((tx) => tx.get(key))).toBeNull();
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
    expect(await repoB.read((tx) => tx.get(next))).toMatchObject({ document: { committed: true } });
  });

  it('drena put non awaitati prima del rollback e propaga il fallimento callback originale', async () => {
    const key = ref(); const next = ref(); const failure = new Error('callback originale');
    let pending: Promise<unknown> | undefined;
    await expect(bounded(repoA.write([key], (tx) => {
      pending = tx.put(key, { escaped: true }).then((result) => result, (error: unknown) => error);
      throw failure;
    }))).rejects.toBe(failure);
    if (pending) await bounded(pending);
    await repoA.write([next], (tx) => tx.put(next, { committed: true }));
    expect(await repoA.read((tx) => tx.get(key))).toBeNull();
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
  });

  it('consegna solo cambiamenti effettivi al hook e committa SQL sulla stessa connessione', async () => {
    const key = ref(); const marker = randomUUID();
    const hook = vi.fn(async (connection: PoolClient, changes: readonly EntityChange[]) => {
      expect(changes).toEqual([{ ref: key, before: null, after: {
        ref: key, version: 1, document: { status: 'paid' }, dimensions: { storeId: 'A' },
      } }]);
      await connection.query('INSERT INTO contract_journal(marker) VALUES ($1)', [marker]);
    });
    const repository = createEntityRepository(poolA, { beforeCommit: hook });
    await repository.write([key], (tx) => tx.put(key, { status: 'paid' }, { storeId: 'A' }));
    expect((await poolB.query('SELECT marker FROM contract_journal WHERE marker=$1', [marker])).rowCount).toBe(1);
    await repository.write([key], (tx) => tx.put(key, { status: 'paid' }, { storeId: 'A' }));
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it('annulla entità ed effetti SQL quando fallisce il hook', async () => {
    const key = ref(); const marker = randomUUID(); const failure = new Error('hook failure'); let calls = 0;
    const repository = createEntityRepository(poolA, { beforeCommit: async (connection) => {
      calls += 1; await connection.query('INSERT INTO contract_journal(marker) VALUES ($1)', [marker]); throw failure;
    } });
    await expect(repository.write([key], (tx) => tx.put(key, {}))).rejects.toBe(failure);
    expect(calls).toBe(1);
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
    expect((await poolB.query('SELECT marker FROM contract_journal WHERE marker=$1', [marker])).rowCount).toBe(0);
  });

  it('propaga errori SQL e annulla le scritture canoniche', async () => {
    const key = ref();
    const repository = createEntityRepository(poolA, { beforeCommit: async (connection) => {
      await connection.query('SELECT 1 / 0');
    } });
    await expect(repository.write([key], (tx) => tx.put(key, {}))).rejects.toMatchObject({ code: '22012' });
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
  });

  it('una connessione persa non salva entità o SQL parziali e non ripete la callback', async () => {
    const key = ref(); const marker = randomUUID(); let calls = 0;
    const repository = createEntityRepository(poolA, { beforeCommit: async (connection) => {
      await connection.query('INSERT INTO contract_journal(marker) VALUES ($1)', [marker]);
      const backend = await connection.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      await poolB.query('SELECT pg_terminate_backend($1)', [backend.rows[0]?.pid]);
    } });
    await expect(repository.write([key], (tx) => { calls += 1; return tx.put(key, {}); })).rejects.toThrow();
    expect(calls).toBe(1);
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
    expect((await poolB.query('SELECT marker FROM contract_journal WHERE marker=$1', [marker])).rowCount).toBe(0);
  });

  it('esclude la stessa risorsa anche assente, tra due pool, e legge il commit atteso', async () => {
    const key = ref(); const entered = gate(); const release = gate(); let secondEntered = false;
    const first = repoA.write([key], async (tx) => {
      entered.release(); await release.promise; await tx.put(key, { quantity: 1 });
    });
    await bounded(entered.promise);
    const second = repoB.write([key], async (tx) => {
      secondEntered = true;
      expect(await tx.get(key)).toMatchObject({ document: { quantity: 1 } });
      await tx.put(key, { quantity: 0 });
    });
    try { await pause(80); expect(secondEntered).toBe(false); }
    finally { release.release(); await bounded(Promise.all([first, second])); }
    expect(await repoA.read((tx) => tx.get(key))).toMatchObject({ version: 2, document: { quantity: 0 } });
  });

  it('risorse disgiunte avanzano durante una callback sospesa', async () => {
    const a = ref(); const b = ref(); const entered = gate(); const release = gate();
    const first = repoA.write([a], async (tx) => { entered.release(); await release.promise; await tx.put(a, {}); });
    await bounded(entered.promise);
    try { await bounded(repoB.write([b], (tx) => tx.put(b, { independent: true })), 1000); }
    finally { release.release(); await bounded(first); }
  });

  it('evita deadlock per liste inverse e risorse duplicate', async () => {
    const a = ref(); const b = ref();
    await bounded(Promise.all([
      repoA.write([a, b, a], async (tx) => { await tx.put(a, {}); await pause(30); await tx.put(b, {}); }),
      repoB.write([b, a, b], async (tx) => { await tx.put(b, { second: true }); await tx.put(a, { second: true }); }),
    ]));
  });

  it('protegge ultimo slot e ultima scorta senza lost update', async () => {
    for (const namespace of ['slot', 'stock']) {
      const key = ref(randomUUID(), namespace);
      await repoA.write([key], (tx) => tx.put(key, { quantity: 1 }));
      const reserve = (repository: typeof repoA) => repository.write([key], async (tx) => {
        const record = await tx.get(key);
        const quantity = record?.document.quantity;
        if (typeof quantity !== 'number') throw new Error('Quantità assente');
        if (quantity === 0) return 'unavailable';
        await pause(20); await tx.put(key, { quantity: quantity - 1 }); return 'reserved';
      });
      expect((await bounded(Promise.all([reserve(repoA), reserve(repoB)]))).sort()).toEqual(['reserved', 'unavailable']);
      expect(await repoA.read((tx) => tx.get(key))).toMatchObject({ document: { quantity: 0 }, version: 2 });
    }
  });

  it('una risorsa aggiuntiva protegge un vincolo comune a entità distinte', async () => {
    const namespace = randomUUID(); const guard = ref(randomUUID(), 'capacity');
    const reserve = (repository: typeof repoA, id: string) => {
      const claim = ref(id, namespace);
      return repository.write([guard, claim], async (tx) => {
        if ((await tx.query({ namespace })).length > 0) return 'unavailable';
        await pause(20); await tx.put(claim, { reserved: true }); return 'reserved';
      });
    };
    expect((await bounded(Promise.all([reserve(repoA, 'a'), reserve(repoB, 'b')]))).sort())
      .toEqual(['reserved', 'unavailable']);
    expect(await repoA.read((tx) => tx.query({ namespace }))).toHaveLength(1);
    expect(await repoA.read((tx) => tx.get(guard))).toBeNull();
  });

  it('read mantiene una fotografia tra query senza bloccare writer e non espone mutazioni', async () => {
    const key = ref(); await repoA.write([key], (tx) => tx.put(key, { value: 1 }));
    let closed: EntityReader | undefined;
    await repoA.read(async (tx) => {
      closed = tx;
      expect('put' in tx).toBe(false); expect('remove' in tx).toBe(false);
      expect(await tx.get(key)).toMatchObject({ document: { value: 1 } });
      await bounded(repoB.write([key], (writer) => writer.put(key, { value: 2 })), 1000);
      expect(await tx.get(key)).toMatchObject({ document: { value: 1 } });
      expect((await tx.query({ namespace: key.namespace, limit: 1000 })).find((r) => r.ref.id === key.id))
        .toMatchObject({ document: { value: 1 } });
    });
    await expect(closed?.get(key)).rejects.toMatchObject({ code: 'entity_transaction_closed' });
    expect(await repoA.read((tx) => tx.get(key))).toMatchObject({ document: { value: 2 } });
  });

  it('non restituisce il risultato prima del completamento hook/commit', async () => {
    const key = ref(); const entered = gate(); const release = gate(); let settled = false;
    const repository = createEntityRepository(poolA, { beforeCommit: async () => { entered.release(); await release.promise; } });
    const writing = repository.write([key], (tx) => tx.put(key, {})).then((record) => { settled = true; return record; });
    await bounded(entered.promise);
    try { expect(settled).toBe(false); expect(await repoB.read((tx) => tx.get(key))).toBeNull(); }
    finally { release.release(); await bounded(writing); }
    expect(await repoB.read((tx) => tx.get(key))).not.toBeNull();
  });

  it('impedisce il commit dopo scadenza senza ripetere la callback', async () => {
    const key = ref(); let calls = 0; const entered = gate();
    const repository = createEntityRepository(poolA, { timeoutMs: 1000 });
    await expect(bounded(repository.write([key], async (tx) => {
      calls += 1; entered.release(); await tx.put(key, {}); await pause(1200); return 'late';
    }), 4000)).rejects.toThrow();
    await bounded(entered.promise);
    expect(calls).toBe(1);
    expect(await repoB.read((tx) => tx.get(key))).toBeNull();
  });

  it('ignora le eccezioni diagnostiche senza annullare o mascherare il commit', async () => {
    const key = ref(); const observed: string[] = [];
    const repository = createEntityRepository(poolA, { observePhase: (phase) => {
      observed.push(phase); throw new Error('Diagnostica indisponibile');
    } });
    await expect(repository.write([key], (tx) => tx.put(key, { value: 'committed' })))
      .resolves.toMatchObject({ document: { value: 'committed' } });
    expect(await repoB.read((tx) => tx.get(key))).toMatchObject({ document: { value: 'committed' } });
    expect(observed).toEqual(expect.arrayContaining(['poolAcquire', 'resources', 'callback', 'commit', 'total']));
  });

  it('osserva durate distinte senza payload di dominio', async () => {
    const observed: unknown[][] = [];
    const repository = createEntityRepository(poolA, {
      beforeCommit: async () => {}, observePhase: (...args) => { observed.push(args); },
    });
    const key = ref(); await repository.write([key], (tx) => tx.put(key, { private: 'never in telemetry' }));
    expect(observed.map((args) => args[0])).toEqual(expect.arrayContaining([
      'poolAcquire', 'begin', 'resources', 'callback', 'beforeCommit', 'commit', 'total',
    ]));
    for (const args of observed) {
      expect(args).toHaveLength(2); expect(typeof args[0]).toBe('string');
      expect(typeof args[1]).toBe('number'); expect(Number.isFinite(args[1])).toBe(true);
      expect(args[1]).toBeGreaterThanOrEqual(0);
    }
    expect(JSON.stringify(observed)).not.toContain('never in telemetry');
    expect(JSON.stringify(observed)).not.toContain(key.id);
  });
});

describe('canonicalEntityDocument puro', () => {
  it('ordina strutturalmente le chiavi senza modificare input e preserva gli array', () => {
    const source = { z: [{ b: 2, a: 1 }, null, 0], a: 'È 🍕' };
    const original = JSON.parse(JSON.stringify(source)) as unknown;
    const canonical = canonicalEntityDocument(source);
    expect(canonical).toBe(canonicalEntityDocument({ a: 'È 🍕', z: [{ a: 1, b: 2 }, null, 0] }));
    expect(canonical).not.toBe(canonicalEntityDocument({ a: 'È 🍕', z: [0, null, { a: 1, b: 2 }] }));
    expect(JSON.parse(canonical)).toEqual(source); expect(source).toEqual(original);
  });

  it('rifiuta valori nonJSON, proprietà simboliche e accessori senza eseguirli', () => {
    const circular: Record<string, unknown> = {}; circular.self = circular;
    let getterCalls = 0; let toJSONCalls = 0;
    const accessor = Object.defineProperty({}, 'value', { enumerable: true, get() { getterCalls += 1; return 1; } });
    const serializable = { toJSON() { toJSONCalls += 1; return {}; } };
    for (const value of [undefined, null, [], true, 1, 'text', { x: undefined }, { x: BigInt(1) },
      { x: Symbol('hidden') }, { x: () => 1 }, { x: new Date() }, { x: new Map() },
      { x: Infinity }, { x: Number.NaN }, circular, { [Symbol('hidden')]: 1 }, accessor, serializable]) {
      expect(() => canonicalEntityDocument(value)).toThrow(expect.objectContaining({ code: 'invalid_entity_input' }));
    }
    expect(getterCalls).toBe(0); expect(toJSONCalls).toBe(0);
  });
});
