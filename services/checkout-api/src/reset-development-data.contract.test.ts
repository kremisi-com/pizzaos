// @vitest-environment node
// Independent acceptance tests: reset REQUIREMENTS.md and CONTRACT_DESIGN.md.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IndividualOrder, IndividualStore } from '@pizzaos/domain';
import { Pool } from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository,
  entityOrderingSchemaSql, readOrderingMaintenanceState,
} from './entity-ordering-repository';
import { createOperationalServices } from './pilot-extensions';
import { resetDevelopmentData, type ResetDevelopmentDataOptions } from './reset-development-data';
import { mcpOAuthSchemaSql } from './mcp/oauth-schema';
import { assistedCartSchemaSql } from './mcp/customer/repository';
import { analyticsWarehouseSourceSchemaSql } from './analytics-warehouse/source-schema';
import { analyticsProposalSchemaSql } from './analytics-warehouse/proposal-schema';
import { bootstrapAnalyticsSource } from './analytics-warehouse/maintenance';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 10000 });
const fixtures: { schema: string; pool: Pool }[] = [];
const options: ResetDevelopmentDataOptions = {
  environment: 'test', keepStoreId: 'A', superadminEmails: ['ROOT@example.test'], apply: false,
};
const store = (id: string): IndividualStore => ({
  id, name: `Sede ${id}`, latitude: 45, longitude: 9, acceptingOrders: true,
  ingredients: [{ id: 'farina', name: 'Farina', stock: 1200 }],
  products: [{ id: 'pizza', name: 'Pizza', description: '', priceCents: 800, available: true,
    ingredients: { farina: 200 }, allergens: [], options: [], imageId: 'foto' }],
  menu: { id: 'menu', name: 'Menu', sections: [{ id: 'pizze', name: 'Pizze', productIds: ['pizza'] }] },
  slots: [{ id: 'sera', startsAt: '2026-12-03T19:00:00Z', capacity: 10 }],
  deliveryBands: [{ upToKm: 3, feeCents: 200, minimumCents: 500 }],
  clientPalette: { primary: '#123456', secondary: '#abcdef' }, orderingSubdomain: id.toLowerCase(),
});
const order = (): IndividualOrder => ({
  id: 'ordine-storico', storeId: 'A', customerId: '4',
  cart: { storeId: 'A', mode: 'pickup', slotId: 'sera', notes: 'nota privata storica',
    lines: [{ productId: 'pizza', quantity: 1, optionIds: [], notes: '' }] },
  quote: { fingerprint: 'preventivo', subtotalCents: 800, deliveryCents: 0, totalCents: 800,
    slotId: 'sera', slotStartsAt: '2026-12-03T19:00:00Z',
    lines: [{ productId: 'pizza', name: 'Pizza', quantity: 1, unitCents: 800, optionIds: [], notes: '' }] },
  contact: { name: 'Cliente storico', email: 'customer@example.test', phone: '+390000001' },
  status: 'awaiting_acceptance', payment: 'paid', method: 'card', notes: 'nota privata storica',
  createdAt: '2026-12-03T12:00:00Z', submittedAt: '2026-12-03T12:01:00Z',
  acceptanceDeadline: '2026-12-03T12:16:00Z', reservationExpiresAt: null, reservationReleased: false,
  unavailableProductIds: [], providerIntentId: 'pi_storico', refundId: null, refundAttempt: 0, revision: 3,
});
function initial() {
  return {
    stores: { A: store('A'), B: store('B') }, orders: { 'ordine-storico': order() },
    memberships: [{ storeId: 'A', email: 'OPERATOR@example.test' }, { storeId: 'A', email: 'invited@example.test' },
      { storeId: 'B', email: 'other@example.test' }],
    idempotency: { checkout: { hash: 'private-hash', orderId: 'ordine-storico' } },
    events: [{ cursor: 9, storeId: 'A', orderId: 'ordine-storico', revision: 3 }], cursor: 9,
    menuDrafts: { A: { revision: 7, drafts: [{ id: 'bozza', name: 'Bozza', sections: [], products: store('A').products }] },
      B: { revision: 3, drafts: [] } },
    protectedOrderCalendars: { A: { '2026-12-03': store('A').slots }, B: { '2026-12-03': store('B').slots } },
    foodPreferences: { '1': { avoid: ['Latte'] }, '4': { avoid: ['Glutine'] } },
    delivery: { riders: {
      rider: { id: 'rider', storeId: 'A', email: 'RIDER@example.test', name: 'Rider', active: true },
      invited: { id: 'invited', storeId: 'A', email: 'rider-invited@example.test', name: 'Invitato', active: false },
      other: { id: 'other', storeId: 'B', email: 'other@example.test', name: 'Altro', active: true },
    }, assignments: { 'ordine-storico': { orderId: 'ordine-storico', riderId: 'rider', assignedAt: '2026-12-03T12:00:00Z' } },
    issues: { 'ordine-storico': { note: 'Problema privato', reportedAt: '2026-12-03T12:00:00Z' } } },
    promotions: { programs: { A: { enabled: true, pointsPerEuro: 2, rewardPoints: 100, rewardCents: 500, revision: 5 } },
      coupons: { A: [{ id: 'coupon', code: 'PROVA', active: true, kind: 'fixed', value: 100, startsAt: null,
        endsAt: null, minimumCents: 0, productIds: [], globalLimit: 5, perCustomerLimit: 1, revision: 2 }] },
      terms: { '4': { storeId: 'A', customerId: '4', enabled: true, rate: 2 } },
      movements: [{ id: 'punti-storici', orderId: 'ordine-storico', storeId: 'A', customerId: '4',
        kind: 'earn', points: 16, status: 'posted', createdAt: '2026-12-03T12:00:00Z' }] },
    groups: { gruppo: { id: 'gruppo', storeId: 'A', hostId: '4', revision: 1, status: 'open',
      inviteToken: 'invito-privato', inviteHash: 'hash-invito', canonicalKey: 'canonical', creationKey: 'creazione',
      participants: [{ id: 'partecipante', name: 'Cliente storico', actorId: '4', host: true, lines: [] }] } },
    groupContexts: { '4:A': 'gruppo' }, groupReservations: { quota: { storeId: 'A', recipe: { farina: 100 } } },
    providerCancellationConfirmations: { pi_storico: true },
    orderPush: {
      subscriptions: [{ id: 'push-privata', customerId: '1', storeId: 'A', origin: 'https://a.example.test',
        sessionId: 'sessione-hash', active: true, createdAt: '2026-12-03T12:00:00Z',
        subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/endpoint-privato', keys: { p256dh: 'public-key', auth: 'auth-key' } } }],
      messages: [{ id: 'push-inviata', key: 'evento-push', subscriptionId: 'push-privata', orderId: 'ordine-storico',
        payload: { title: 'PizzaOS', body: 'Ordine ricevuto', orderId: 'ordine-storico', tag: 'ordine-storico' },
        status: 'sent', attempts: 1, createdAt: '2026-12-03T12:00:00Z', nextAttemptAt: null, claim: null, leaseUntil: null, lastError: null }],
    },
  };
}
const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;
async function tableNames(pool: Pool): Promise<string[]> {
  return (await pool.query<{ tablename: string }>('SELECT tablename FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename'))
    .rows.map(row => row.tablename);
}
async function dump(pool: Pool): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const name of await tableNames(pool)) {
    result[name] = (await pool.query<{ row: unknown }>(`SELECT to_jsonb(t) AS row FROM ${quoteIdentifier(name)} t ORDER BY to_jsonb(t)::text`)).rows.map(row => row.row);
  }
  return result;
}
async function metadata(pool: Pool) {
  return (await pool.query(`SELECT c.relname,c.relkind,c.relacl,
    (SELECT jsonb_agg(jsonb_build_array(a.attname,a.atttypid,a.attnotnull) ORDER BY a.attnum)
      FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
    (SELECT jsonb_agg(pg_get_constraintdef(k.oid) ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid=c.oid) AS constraints
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() ORDER BY c.relname`)).rows;
}
async function setup(active = true) {
  expect((await admin.query('SELECT current_database() AS database')).rows[0]?.database).toBe('pizzaos_individual_test');
  const schema = `reset_contract_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${quoteIdentifier(schema)}`);
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 10000 });
  fixtures.push({ schema, pool });
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await pool.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)', [JSON.stringify(initial())]);
  await pool.query(entityOrderingSchemaSql);
  await pool.query(mcpOAuthSchemaSql);
  await pool.query(assistedCartSchemaSql);
  await pool.query(`INSERT INTO pizzaos_mcp_oauth_records(kind,id,document,expires_at)
    VALUES('AccessToken','fixture-token','{}',now()+interval '1 hour')`);
  await pool.query(`INSERT INTO pizzaos_assisted_carts(id,customer_id,store_id,request_id,input,summary,expires_at)
    VALUES(gen_random_uuid(),'4','A',gen_random_uuid(),'{}','{}',now()+interval '1 hour')`);
  for (const [index, email] of ['operator@example.test', 'rider@example.test', 'root@example.test', 'customer@example.test', 'other@example.test'].entries()) {
    const id = index + 1;
    await pool.query('INSERT INTO users(id,name,email) VALUES($1,$2,$3)', [id, `Identità ${id}`, email]);
    await pool.query("INSERT INTO customer_document_evidence(user_id,action,version) VALUES($1,'terms_accepted','1')", [id]);
    await pool.query('INSERT INTO accounts("userId",type,provider,"providerAccountId",access_token) VALUES($1,\'oauth\',\'google\',$2,$3)', [id, `google-${id}`, `oauth-${id}`]);
    await pool.query('INSERT INTO sessions("userId",expires,"sessionToken") VALUES($1,now()+interval \'1 day\',$2)', [id, `session-${id}`]);
    await pool.query('INSERT INTO customer_ordering_contacts(customer_id,phone) VALUES($1,$2)', [String(id), '+390000001']);
  }
  await pool.query('INSERT INTO verification_token VALUES(\'customer@example.test\',now()+interval \'1 day\',\'token-privato\')');
  await pool.query(`INSERT INTO delivery_tracking(actor_id, version, session_id, order_id, customer_id, rider_id, vehicle, sequence, latitude, longitude, received_at)
    SELECT '2', gen_random_uuid(), id, 'ordine-storico', '4', 'rider', 'car', 1, 41.9, 12.5, now()
    FROM sessions WHERE "userId"=2`);
  await pool.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,revision,value_hash) VALUES ('customer','4','delivery-tracking',9,'delivery-tracking-v1')");
  for (const storeId of ['A', 'B']) {
    await pool.query('INSERT INTO ordering_menu_images VALUES($1,\'foto\',\'image/webp\',$2)', [storeId, Buffer.from([0, 1, 200, 255])]);
  }
  await pool.query('INSERT INTO runtime_stripe_events(id) VALUES(\'evt_storico\')');
  await pool.query("INSERT INTO checkout_orders(id,customer_id,status,total_cents,payload) VALUES('legacy-order','4','completed',800,$1)", [JSON.stringify(order())]);
  await pool.query("INSERT INTO payment_attempts(id,order_id,idempotency_key,provider,status,summary) VALUES('legacy-payment','legacy-order','legacy-key','stripe','paid','{}')");
  await pool.query("INSERT INTO checkout_idempotency(customer_id,idempotency_key,response) VALUES('4','legacy-key','{}')");
  if (active) {
    const preview = await convertOrderingStorage(pool, { environment: 'test', apply: false });
    await convertOrderingStorage(pool, { environment: 'test', apply: true, expectedSourceHash: preview.sourceHash });
    await activateOrderingEntityStorage(pool, { environment: 'test', expectedSourceHash: preview.sourceHash, writersStopped: true });
  }
  return pool;
}
async function state(pool: Pool) {
  const connection = await pool.connect();
  try { return await readOrderingMaintenanceState(connection); } finally { connection.release(); }
}
async function apply(pool: Pool) {
  const preview = await resetDevelopmentData(pool, options);
  return resetDevelopmentData(pool, { ...options, apply: true, expectedFingerprint: preview.fingerprint });
}
afterAll(async () => {
  try {
    for (const { schema, pool } of fixtures) {
      await pool.end(); await admin.query(`DROP SCHEMA ${quoteIdentifier(schema)} CASCADE`);
    }
  } finally { await admin.end(); }
}, 20000);

describe('reset test: contratto PostgreSQL indipendente', () => {
  it('anteprima non modifica alcuna tabella e restituisce solo conteggi e impronte', async () => {
    const pool = await setup(); const before = await dump(pool);
    const report = await resetDevelopmentData(pool, options);
    expect(await dump(pool)).toEqual(before);
    expect(Object.keys(report).sort()).toEqual(['after', 'applied', 'before', 'fingerprint', 'preservedFingerprint']);
    expect(report.applied).toBe(false); expect(report.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(report.preservedFingerprint).toMatch(/^[a-f0-9]{64}$/);
    for (const [table, rows] of Object.entries(before)) expect(report.before[table], table).toBe(rows.length);
    for (const count of Object.values(report.after)) expect(Number.isInteger(count) && count >= 0).toBe(true);
    expect(JSON.stringify(report)).not.toContain('example.test');
    expect((await resetDevelopmentData(pool, options)).fingerprint).toBe(report.fingerprint);
  }, 20000);

  it('rifiuta ambiente, sede o superadmin invalidi senza modifiche', async () => {
    const pool = await setup(); const before = await dump(pool);
    for (const overrides of [{ environment: 'production' }, { keepStoreId: 'assente' }, { superadminEmails: [] }, { superadminEmails: [''] }]) {
      await expect(resetDevelopmentData(pool, { ...options, ...overrides } as ResetDevelopmentDataOptions)).rejects.toThrow();
      expect(await dump(pool)).toEqual(before);
    }
  }, 20000);

  it('rifiuta storage non attivo senza convertirlo', async () => {
    const pool = await setup(false); const before = await dump(pool);
    await expect(resetDevelopmentData(pool, options)).rejects.toThrow();
    expect(await dump(pool)).toEqual(before);
  }, 20000);

  it('rifiuta una nuova tabella non classificata senza ignorarne i dati', async () => {
    const pool = await setup();
    await pool.query('CREATE TABLE future_customer_history(id text PRIMARY KEY, contact text NOT NULL)');
    await pool.query("INSERT INTO future_customer_history VALUES('futuro','customer@example.test')");
    const before = await dump(pool);
    await expect(resetDevelopmentData(pool, options)).rejects.toThrow();
    expect(await dump(pool)).toEqual(before);
  }, 20000);

  it('conserva il canone della sede mantenuta e rifiuta il reset in presenza di altre registrazioni', async () => {
    const pool = await setup();
    await pool.query(`INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,provisioned,paid_initial,subscription_id)
      VALUES ('reg-a','1','owner@example.test','{}','A',true,true,'sub_a')`);
    await pool.query(`INSERT INTO pizzaos_demo_transfer_receipts VALUES
      ('demo','00000000-0000-4000-8000-000000000001','{"demoId":"demo","requestId":"00000000-0000-4000-8000-000000000001"}')`);
    await pool.query(`INSERT INTO pizzaos_agreement_editions(edition,digest,documents,announced_by) VALUES(1,'fixture','{}','1');
      INSERT INTO pizzaos_agreement_receipts(id,registration_id,edition,actor_id,email,full_name,restaurant,capacity,conditions_accepted,processing_accepted,privacy_read)
        VALUES('proof','reg-a',1,'1','owner@example.test','Titolare','A','owner',true,true,true);
      INSERT INTO pizzaos_agreement_checks(receipt_id,checked_by) VALUES('proof','admin')`);
    await pool.query("INSERT INTO pizzaos_agent_reader(user_id,email) VALUES ('1','admin@example.test')");
    await pool.query("INSERT INTO pizzaos_agent_reports VALUES (now(),'{}')");
    await pool.query("INSERT INTO pizzaos_site_versions(revision,content,author) VALUES (1,'{}','admin')");
    await pool.query("INSERT INTO pizzaos_site_publications(revision) VALUES (1)");
    await pool.query("INSERT INTO pizzaos_site_leads(id,payload) VALUES ('test','{}')");
    await pool.query("INSERT INTO pizzaos_site_events(id,kind,attribution) VALUES ('view','view','{}')");
    await pool.query("INSERT INTO pizzaos_site_images(id,image) VALUES ('test','data')");
    await pool.query("INSERT INTO pizzaos_restaurant_invoices VALUES ('in_a','reg-a','{}')");
    await pool.query("INSERT INTO pizzaos_restaurant_billing_vat_changes(registration_id,request_id,next_value) VALUES ('reg-a','req-a','IT12345678901')");
    const before = await dump(pool);
    const report = await apply(pool);
    for (const table of ["pizzaos_demo_transfer_receipts", "pizzaos_agreement_editions", "pizzaos_agreement_receipts", "pizzaos_agreement_checks", "pizzaos_agent_reader", "pizzaos_agent_reports", "pizzaos_site_versions", "pizzaos_site_publications", "pizzaos_site_leads", "pizzaos_site_events", "pizzaos_site_images", "pizzaos_restaurant_onboarding", "pizzaos_restaurant_invoices", "pizzaos_restaurant_billing_vat_changes"]) {
      expect((await dump(pool))[table]).toEqual(before[table]);
      expect(report.after[table]).toBe(1);
    }
    await pool.query("INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id) VALUES ('reg-b','2','other@example.test','{}','B')");
    const other = await dump(pool);
    await expect(resetDevelopmentData(pool, options)).rejects.toMatchObject({ code: "reset_restaurant_onboarding_present" });
    expect(await dump(pool)).toEqual(other);
  }, 30000);

  it('invalida la generazione analytics e rimuove le proposte di prezzo conservando il marchio', async () => {
    const pool = await setup();
    await pool.query(analyticsWarehouseSourceSchemaSql);
    await pool.query(analyticsProposalSchemaSql);
    const { rows } = await pool.query<{ epoch: string }>(
      'UPDATE warehouse_source_state SET bootstrapped_at=clock_timestamp() WHERE id=1 RETURNING epoch');
    await pool.query(`
      INSERT INTO warehouse_export_outbox(epoch,schema_version,payload)
        SELECT epoch,1,'{}' FROM warehouse_source_state;
      INSERT INTO analytics_store_brands VALUES ('A','2026-01-01','marchio');
      INSERT INTO analytics_price_proposals(
        id,store_id,actor_id,menu_id,product_id,product_name,path,expected_cents,proposed_cents,reason,
        source_epoch,source_observed_at,expires_at,status
      ) SELECT 'proposta','A','1','menu','pizza','Pizza','{products,pizza,priceCents}',800,900,'Prova',
        epoch,clock_timestamp(),clock_timestamp()+interval '1 hour','pending' FROM warehouse_source_state;`);
    const report = await apply(pool);
    expect(report.after).toMatchObject({
      warehouse_source_state: 1,warehouse_export_outbox: 0,analytics_price_proposals: 0,analytics_store_brands: 1
    });
    const newState = (await pool.query('SELECT epoch,bootstrapped_at FROM warehouse_source_state')).rows[0];
    expect(newState.epoch).not.toEqual(rows[0].epoch);
    expect(newState.bootstrapped_at).toBeNull();
    expect((await pool.query('SELECT brand_id FROM analytics_store_brands')).rows).toEqual([{ brand_id: 'marchio' }]);
    await expect(bootstrapAnalyticsSource(pool, { storeIds: ['sede-assente'] })).rejects.toThrow('Perimetro analytics con sedi assenti.');
    expect(await bootstrapAnalyticsSource(pool, { storeIds: ['A'] })).toEqual({ storeIds: ['A'], stores: 1, orders: 0, terminalEntries: 0 });
    const reseeded = (await pool.query('SELECT bootstrapped_at FROM warehouse_source_state')).rows[0];
    expect(reseeded.bootstrapped_at).toBeInstanceOf(Date);
    const kinds = (await pool.query<{kind: string}>("SELECT payload->>'kind' AS kind FROM warehouse_export_outbox"))
      .rows.map(row => row.kind);
    expect(kinds).toContain('store');
    expect(kinds).not.toContain('sale');
  }, 20000);

  it('un errore tardivo durante la bonifica dello snapshot ripristina tutte le tabelle', async () => {
    const pool = await setup();
    await pool.query(`CREATE FUNCTION reject_reset_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Errore tardivo iniettato dal contratto'; END; $$`);
    await pool.query(`CREATE TRIGGER reset_contract_failure BEFORE INSERT OR UPDATE OR DELETE ON individual_ordering_state
      FOR EACH ROW EXECUTE FUNCTION reject_reset_snapshot()`);
    const preview = await resetDevelopmentData(pool, options);
    const before = await dump(pool); const ddl = await metadata(pool);
    await expect(resetDevelopmentData(pool, { ...options, apply: true, expectedFingerprint: preview.fingerprint }))
      .rejects.toThrow('Errore tardivo iniettato dal contratto');
    expect(await dump(pool)).toEqual(before); expect(await metadata(pool)).toEqual(ddl);
  }, 20000);

  for (const status of ['pending', 'running']) {
    it(`rifiuta un job ${status} senza effetti`, async () => {
      const pool = await setup(); const dispatch = randomUUID();
      await pool.query('INSERT INTO runtime_job_dispatches(id,visibility_deadline) VALUES($1,now())', [dispatch]);
      await pool.query('INSERT INTO runtime_jobs(key,kind,entity_id,due_at,fingerprint,dispatch_id,status) VALUES(\'job\',\'order\',\'ordine-storico\',now(),\'hash\',$1,$2)', [dispatch, status]);
      const before = await dump(pool);
      await expect(resetDevelopmentData(pool, options)).rejects.toThrow();
      expect(await dump(pool)).toEqual(before);
    }, 20000);
  }

  it('apply richiede impronta e rileva modifiche a identità, contatti e byte media', async () => {
    const pool = await setup();
    let before = await dump(pool);
    await expect(resetDevelopmentData(pool, { ...options, apply: true })).rejects.toThrow();
    expect(await dump(pool)).toEqual(before);
    for (const sql of ["UPDATE users SET name='Identità modificata' WHERE id=4",
      "UPDATE customer_ordering_contacts SET phone='+390000002' WHERE customer_id='1'",
      "UPDATE ordering_menu_images SET bytes=decode('030405','hex') WHERE store_id='A'"]) {
      const preview = await resetDevelopmentData(pool, options); await pool.query(sql); before = await dump(pool);
      await expect(resetDevelopmentData(pool, { ...options, apply: true, expectedFingerprint: preview.fingerprint })).rejects.toThrow();
      expect(await dump(pool)).toEqual(before);
    }
  }, 20000);

  it('conserva configurazione e identità staff/OAuth eliminando storico e dati cliente anche dello staff', async () => {
    const pool = await setup(); const before = await dump(pool); const ddl = await metadata(pool);
    const original = await state(pool); const preview = await resetDevelopmentData(pool, options);
    const report = await resetDevelopmentData(pool, { ...options, apply: true, expectedFingerprint: preview.fingerprint });
    expect(report.applied).toBe(true); expect(report.preservedFingerprint).toBe(preview.preservedFingerprint);
    const after = await dump(pool); const remaining = await state(pool);
    expect(await metadata(pool)).toEqual(ddl);
    expect(remaining.stores).toEqual({ A: original.stores.A });
    expect(remaining.memberships).toEqual(original.memberships.filter(value => value.storeId === 'A'));
    expect(remaining.menuDrafts).toEqual({ A: original.menuDrafts?.A });
    expect(remaining.protectedOrderCalendars).toEqual({ A: original.protectedOrderCalendars?.A });
    expect(remaining).toMatchObject({
      delivery: { riders: { rider: initial().delivery.riders.rider, invited: initial().delivery.riders.invited }, assignments: {}, issues: {} },
      promotions: { programs: { A: initial().promotions.programs.A }, coupons: { A: initial().promotions.coupons.A }, terms: {}, movements: [] },
    });
    const remainingJson = JSON.parse(JSON.stringify(remaining)) as Record<string, unknown>;
    expect(Object.keys((remainingJson.delivery as { riders: Record<string, unknown> }).riders).sort()).toEqual(['invited', 'rider']);
    expect(Object.keys((remainingJson.groups ?? {}) as object)).toHaveLength(0);
    expect(remaining.orders).toEqual({}); expect(remaining.idempotency).toEqual({}); expect(remaining.events).toEqual([]);
    expect(Object.keys(remaining.foodPreferences ?? {})).toHaveLength(0);
    expect(Object.keys(remaining.groupReservations ?? {})).toHaveLength(0);
    expect(after.users).toEqual(before.users!.filter(row => [1, 2, 3].includes((row as { id: number }).id)));
    expect(after.customer_document_evidence).toEqual(before.customer_document_evidence!.filter(row => [1, 2, 3].includes((row as { user_id: number }).user_id)));
    expect(after.accounts).toEqual(before.accounts!.filter(row => [1, 2, 3].includes((row as { userId: number }).userId)));
    expect(after.ordering_menu_images).toEqual(before.ordering_menu_images!.filter(row => (row as { store_id: string }).store_id === 'A'));
    for (const table of ['sessions', 'verification_token', 'pizzaos_assisted_carts', 'pizzaos_mcp_oauth_records', 'customer_ordering_contacts', 'delivery_tracking', 'runtime_jobs', 'runtime_job_dispatches',
      'runtime_stripe_events', 'checkout_orders', 'payment_attempts', 'checkout_idempotency', 'ordering_entity_order_index',
      'ordering_entity_group_index', 'ordering_entity_group_members', 'ordering_entity_group_orders', 'ordering_entity_group_creations',
      'ordering_entity_provider_targets', 'ordering_entity_stock_reservations', 'ordering_entity_stock_totals',
      'ordering_entity_slot_occupations', 'ordering_entity_slot_totals', 'ordering_entity_coupon_uses',
      'ordering_entity_coupon_totals', 'ordering_entity_wallet_totals', 'ordering_entity_email_index',
      'ordering_entity_push_index', 'ordering_entity_subscription_index']) expect(after[table], table).toEqual([]);
    expect(await pool.query("SELECT 1 FROM realtime_revisions WHERE topic='delivery-tracking'")).toMatchObject({ rows: [] });
    expect((await pool.query('SELECT mode,writes_paused,rollback_open FROM ordering_storage_control WHERE id=1')).rows)
      .toEqual([{ mode: 'entities', writes_paused: false, rollback_open: false }]);
    for (const forbidden of ['ordine-storico', 'nota privata storica', 'customer@example.test', 'invito-privato', 'pi_storico', 'Problema privato']) {
      expect(JSON.stringify(after), forbidden).not.toContain(forbidden);
    }
    for (const [table, rows] of Object.entries(after)) expect(report.after[table], table).toBe(rows.length);
    const again = await apply(pool); expect(again.applied).toBe(true);
    expect(again.preservedFingerprint).toBe(report.preservedFingerprint);
  }, 20000);

  it('esclude una scrittura concorrente e rivalida impronta dopo averla drenata', async () => {
    const pool = await setup(); const preview = await resetDevelopmentData(pool, options);
    const connection = await pool.connect();
    let resetting: ReturnType<typeof resetDevelopmentData> | undefined;
    try {
      await connection.query('BEGIN');
      await connection.query('LOCK TABLE users IN ACCESS EXCLUSIVE MODE');
      await connection.query("UPDATE users SET name='Scrittura concorrente' WHERE id=4");
      resetting = resetDevelopmentData(pool, { ...options, apply: true, expectedFingerprint: preview.fingerprint });
      void resetting.catch(() => {});
      await new Promise<void>(resolve => setTimeout(resolve, 60));
      await connection.query('COMMIT');
      const before = await dump(pool);
      await expect(resetting).rejects.toThrow();
      expect(await dump(pool)).toEqual(before);
    } finally {
      await connection.query('ROLLBACK'); connection.release();
      if (resetting) await resetting.catch(() => {});
    }
  }, 20000);

  it('catalogo, grant staff e revisioni superstiti restano utilizzabili senza chiamate provider', async () => {
    const pool = await setup(); const previous = (await pool.query('SELECT * FROM realtime_revisions')).rows;
    const payments = { create: vi.fn(), read: vi.fn(), cancel: vi.fn(), refund: vi.fn(), readRefund: vi.fn() };
    await apply(pool);
    const services = createOperationalServices({ repository: createEntityOrderingRepository(pool), payments,
      superadminEmails: ['root@example.test'], now: () => new Date('2026-12-03T12:00:00Z') });
    expect((await services.service.catalog('A')).products.map(product => product.id)).toContain('pizza');
    const operator = { id: '1', email: 'operator@example.test', name: 'Operatore' };
    expect((await services.service.session(operator)).storeIds).toEqual(['A']);
    expect((await services.delivery.session({ id: '2', email: 'rider@example.test', name: 'Rider' })).storeIds).toEqual(['A']);
    expect((await services.service.session({ id: '3', email: 'root@example.test', name: 'Root' })).superadmin).toBe(true);
    expect(await services.service.orders(operator, 'A')).toEqual([]);
    const revisions = (await pool.query('SELECT * FROM realtime_revisions')).rows;
    for (const row of revisions) {
      expect(row.scope_id).not.toBe('B'); expect(row.scope_id).not.toBe('ordine-storico'); expect(row.scope_id).not.toBe('gruppo');
      const prior = previous.find(value => value.scope_kind === row.scope_kind && value.scope_id === row.scope_id && value.topic === row.topic);
      if (prior) expect(Number(row.revision)).toBeGreaterThanOrEqual(Number(prior.revision));
    }
    expect(revisions.some(row => row.scope_id === 'A' && row.topic === 'catalog')).toBe(true);
    const grants = (await pool.query('SELECT * FROM realtime_grants')).rows;
    for (const grant of grants) expect(revisions.some(row => row.scope_kind === grant.scope_kind
      && row.scope_id === grant.scope_id && row.topic === grant.topic)).toBe(true);
    expect(grants.some(row => ['B', 'ordine-storico', 'gruppo', '4'].includes(row.scope_id) || row.subject_id === '4')).toBe(false);
    for (const call of Object.values(payments)) expect(call).not.toHaveBeenCalled();
  }, 20000);
});
