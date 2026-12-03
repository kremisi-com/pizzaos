// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool, type PoolClient } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { activateOrderingEntityStorage, configureOrderingApplicationRole, convertOrderingStorage,
  createEntityOrderingRepository, entityOrderingSchemaSql } from './entity-ordering-repository';
import { entityRealtimeSchemaSql } from './realtime/repository';
import { createOrderingService } from './ordering-service';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const role = 'pizzaos_entity_limited_test';
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
async function setup() {
  const schema = `storage_permissions_${randomUUID().replaceAll('-', '')}`;
  const owner = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3 });
  const app = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema} -c role=${role}`, max: 3 });
  fixtures.push({ schema, pools: [owner, app] }); await admin.query(`CREATE SCHEMA "${schema}"`);
  await owner.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await owner.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)', [JSON.stringify({
    stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0,
  })]);
  await owner.query(entityOrderingSchemaSql); await owner.query(entityRealtimeSchemaSql);
  const preview = await convertOrderingStorage(owner, { apply: false, environment: 'test' });
  await convertOrderingStorage(owner, { apply: true, environment: 'test', expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(owner, { environment: 'test', expectedSourceHash: preview.sourceHash, writersStopped: true });
  await owner.query(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);
  await owner.query(`GRANT ALL ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`);
  await owner.query(`GRANT ALL ON ALL SEQUENCES IN SCHEMA "${schema}" TO "${role}"`);
  return { schema, owner, app };
}
async function configure(pool: Pool, value = role) {
  const connection = await pool.connect();
  try {
    await connection.query('BEGIN'); const result = await configureOrderingApplicationRole(connection, value);
    await connection.query('COMMIT'); return result;
  } catch (error) { await connection.query('ROLLBACK'); throw error; }
  finally { connection.release(); }
}
async function privileges(connection: Pool | PoolClient) {
  return (await connection.query(`SELECT c.relname,c.relacl::text,
    ARRAY(SELECT a.attname || ':' || COALESCE(a.attacl::text,'') FROM pg_attribute a
      WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=current_schema() AND c.relkind='r' ORDER BY c.relname`)).rows;
}
const unused = async (): Promise<never> => { throw new Error('Provider inatteso'); };
function service(pool: Pool) {
  return createOrderingService({ repository: createEntityOrderingRepository(pool), superadminEmails: [],
    payments: { create: unused, read: unused, cancel: unused, refund: unused, readRefund: unused } });
}
afterAll(async () => {
  try { for (const fixture of fixtures) {
    await Promise.all(fixture.pools.map((pool) => pool.end())); await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`);
  } } finally { await admin.end(); }
}, 20000);

describe('permessi effettivi del ruolo storage applicativo', () => {
  it('restringe grant ALL preesistenti e conserva scrittura canonica e lettura dopo restart', async () => {
    const { owner, app } = await setup();
    const report = await configure(owner); expect(report.role).toBe(role); expect(report.tables).toBeGreaterThan(0);
    const actor = { id: 'alice', name: 'Cliente', email: 'alice@example.test' };
    const preferences = { avoid: ['latte'] };
    expect(await service(app).menu!.savePreferences(actor, preferences)).toEqual(preferences);
    expect(await service(app).menu!.preferences(actor)).toEqual(preferences);
    expect((await app.query('SELECT id FROM ordering_storage_control')).rowCount).toBe(1);
    await expect(app.query('SELECT * FROM realtime_entity_state')).resolves.toBeDefined();
    await expect(app.query('SELECT * FROM ordering_entity_write_receipts')).resolves.toBeDefined();
    await expect(app.query('UPDATE ordering_storage_control SET id=id')).resolves.toBeDefined();
    for (const sql of [
      'UPDATE ordering_storage_control SET writes_paused=NOT writes_paused',
      'UPDATE ordering_storage_control SET mode=mode',
      'DELETE FROM ordering_storage_control WHERE false',
      'INSERT INTO ordering_storage_control DEFAULT VALUES',
      'TRUNCATE ordering_storage_control',
      'DELETE FROM ordering_entity_write_receipts WHERE false',
      'TRUNCATE ordering_entity_write_receipts',
      'DELETE FROM realtime_entity_state WHERE false',
      'INSERT INTO realtime_entity_state DEFAULT VALUES',
    ]) await expect(app.query(sql)).rejects.toMatchObject({ code: '42501' });
    for (const table of ['ordering_entity_write_receipts', 'realtime_entity_state']) {
      const columns = await owner.query<{ name: string }>(`SELECT attname AS name FROM pg_attribute
        WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum LIMIT 1`, [table]);
      const column = columns.rows[0]!.name.replaceAll('"', '""');
      await expect(app.query(`UPDATE "${table}" SET "${column}"="${column}" WHERE false`))
        .rejects.toMatchObject({ code: '42501' });
    }
  }, 20000);

  it('ripetere configurazione non amplia grant e conserva il rapporto', async () => {
    const { owner } = await setup(); const first = await configure(owner); const before = await privileges(owner);
    expect(await configure(owner)).toEqual(first); expect(await privileges(owner)).toEqual(before);
  }, 20000);

  for (const value of ['invalid-role', 'x'.repeat(64), 'missing_storage_role_fixture', 'PUBLIC']) {
    it(`rifiuta ruolo invalido o inesistente senza modificare grant: ${value}`, async () => {
      const { owner } = await setup(); const before = await privileges(owner);
      await expect(configure(owner, value)).rejects.toMatchObject({ code: 'invalid_storage_role' });
      expect(await privileges(owner)).toEqual(before);
    }, 20000);
  }

  it('rifiuta owner effettivo invece di dichiararlo limitato', async () => {
    const { owner } = await setup(); const before = await privileges(owner);
    const result = await owner.query<{ role: string }>('SELECT current_user AS role');
    await expect(configure(owner, result.rows[0]!.role)).rejects.toMatchObject({ code: 'invalid_storage_role' });
    expect(await privileges(owner)).toEqual(before);
  }, 20000);

  it('elimina anche grant UPDATE diretti sulle colonne riservate', async () => {
    const { owner, app } = await setup();
    await owner.query(`GRANT UPDATE(writes_paused,mode) ON ordering_storage_control TO "${role}"`);
    const columns = await owner.query<{ name: string }>(`SELECT attname AS name FROM pg_attribute
      WHERE attrelid='ordering_entity_write_receipts'::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum LIMIT 1`);
    const column = columns.rows[0]!.name.replaceAll('"', '""');
    await owner.query(`GRANT UPDATE("${column}") ON ordering_entity_write_receipts TO "${role}"`);
    await configure(owner);
    await expect(app.query('UPDATE ordering_storage_control SET writes_paused=false')).rejects.toMatchObject({ code: '42501' });
    await expect(app.query(`UPDATE ordering_entity_write_receipts SET "${column}"="${column}" WHERE false`))
      .rejects.toMatchObject({ code: '42501' });
  }, 20000);

  it('grant vietato PUBLIC causa errore e rollback senza cambiare privilegi di altri soggetti', async () => {
    const { owner } = await setup();
    await owner.query('GRANT UPDATE(writes_paused) ON ordering_storage_control TO PUBLIC');
    const before = await privileges(owner);
    await expect(configure(owner)).rejects.toMatchObject({ code: 'invalid_storage_role' });
    expect(await privileges(owner)).toEqual(before);
    expect((await owner.query<{ allowed: boolean }>(
      "SELECT has_column_privilege($1,'ordering_storage_control','writes_paused','UPDATE') AS allowed", [role])).rows[0]?.allowed).toBe(true);
  }, 20000);
});
