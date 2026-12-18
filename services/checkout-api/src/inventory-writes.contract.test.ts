// @vitest-environment node
// Independent acceptance tests: authored from phase 02 requirements and public contracts.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import type { IndividualActor, IndividualCart, IndividualStore, MenuFoodInformation, InventoryMutation as Mutation, IngredientChanges as Changes, InventoryExtraDetails as Extra, StoreProfileInput as Profile } from '@pizzaos/domain';
import type { OrderingRepository, OrderingState } from './ordering-contract';
import { createOrderingService } from './ordering-service';
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from './entity-ordering-repository';
import { buildOrderingApp } from './http-app';

type Capabilities = {
  inventory: { save(actor: IndividualActor | null, storeId: string, mutation: Mutation): Promise<IndividualStore> };
  profile: { save(actor: IndividualActor | null, store: Profile, confirmation?: string): Promise<IndividualStore> };
};
const owner: IndividualActor = { id: 'owner', email: 'owner@example.test', name: 'Titolare' };
const operator: IndividualActor = { id: 'operator', email: 'operator@example.test', name: 'Operatore' };
const customer: IndividualActor = { id: 'customer', email: 'customer@example.test', name: 'Cliente' };
const emptyFood: MenuFoodInformation = { contains: [], mayContain: [] };
const commercial: Extra = { enabled: true, priceCents: 100, dose: 1 };
const command = (ingredientId: string, changes: Changes): Mutation => ({ updates: [{ ingredientId, changes }], creations: [] });
const stock = (expected: number | null, value: number | null) => command('farina', { stock: { expected, value } });
function initial(): IndividualStore {
  return { id: 'roma', name: 'Roma', latitude: 41.9, longitude: 12.5, acceptingOrders: true,
    ingredients: [{ id: 'farina', name: 'Farina', stock: 20 }, { id: 'pomodoro', name: 'Pomodoro', stock: 30 }, { id: 'sale', name: 'Sale', stock: null }],
    products: [{ id: 'pizza', name: 'Pizza', description: '', priceCents: 800, available: true, allergens: [], ingredients: { farina: 1 }, options: [] }],
    slots: [{ id: 'slot', startsAt: '2030-01-01T19:00:00Z', capacity: 30 }], deliveryBands: [] };
}
function serviceFor(repository: OrderingRepository, activateOrderCalendar = false) {
  return createOrderingService({ repository, activateOrderCalendar, superadminEmails: [owner.email], now: () => new Date('2030-01-01T12:00:00Z'),
    payments: { create: async () => ({ id: 'intent', status: 'paid' }), read: async id => ({ id, status: 'paid' }), cancel: async id => ({ id, status: 'cancelled' }), refund: async () => ({ id: 'refund', status: 'succeeded' }), readRefund: async id => ({ id, status: 'succeeded' }) } });
}
async function setup(repository?: OrderingRepository) {
  let state: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  let queue: Promise<unknown> = Promise.resolve();
  const memory: OrderingRepository = { transact<T>(work: (draft: OrderingState) => T | Promise<T>): Promise<T> {
    const result = queue.then(async () => { const draft = structuredClone(state); const value = await work(draft); state = draft; return structuredClone(value); });
    queue = result.catch(() => undefined); return result;
  } };
  const repo = repository ?? memory;
  const service = serviceFor(repo);
  await service.saveStore(owner, initial());
  await service.invite(owner, 'roma', operator.email);
  // Structural bridge allows the pre-implementation red without changing production types.
  const capabilities = service as unknown as Capabilities;
  return { service, repo, capabilities, save: (mutation: Mutation, actor: IndividualActor | null = operator, id = 'roma') => capabilities.inventory.save(actor, id, mutation),
    read: () => service.catalog('roma', operator), snapshot: () => repo.transact(value => structuredClone(value)) };
}
function profile(store: IndividualStore): Profile {
  const result = structuredClone(store);
  for (const key of ['ingredients', 'products', 'menu']) Reflect.deleteProperty(result, key);
  return result;
}
async function place(f: Awaited<ReturnType<typeof setup>>) {
  const cart: IndividualCart = { storeId: 'roma', lines: [{ productId: 'pizza', quantity: 1, optionIds: [], notes: '' }], mode: 'pickup', slotId: 'slot', notes: '' };
  const quote = await f.service.quote(cart, customer);
  return (await f.service.checkout(customer, { cart, fingerprint: quote.fingerprint, phone: '3331234567', method: 'cash', idempotencyKey: randomUUID() })).order;
}

describe('Magazzino: scritture condizionali pubbliche', () => {
  it('espone le capability reali richieste dal contratto', async () => {
    const f = await setup(); expect(f.capabilities.inventory?.save).toBeTypeOf('function'); expect(f.capabilities.profile?.save).toBeTypeOf('function');
  });
  it('conserva modifiche concorrenti a ingredienti e campi indipendenti', async () => {
    const f = await setup();
    await Promise.all([f.save(stock(20, 19)), f.save(command('pomodoro', { stock: { expected: 30, value: 29 } })), f.save(command('farina', { name: { expected: 'Farina', value: 'Farina 00' } }))]);
    expect((await f.read()).ingredients).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'farina', name: 'Farina 00', stock: 19 }), expect.objectContaining({ id: 'pomodoro', stock: 29 })]));
  });
  it('un conflitto annulla tutto il batch, comprese creazioni e riordino', async () => {
    const f = await setup(); await f.save(command('farina', { extra: { expected: null, value: commercial } })); await f.save(stock(20, 19)); const before = await f.snapshot();
    await expect(f.save({ updates: [command('pomodoro', { name: { expected: 'Pomodoro', value: 'Pomodoro rosso' } }).updates[0], ...stock(20, 25).updates], creations: [{ id: 'nuovo', name: 'Nuovo', stock: 2 }], extraOrder: [{ ingredientId: 'farina', expected: null, value: 0 }] })).rejects.toMatchObject({ code: 'revision_conflict' });
    expect(await f.snapshot()).toEqual(before);
  });
  it('non sovrascrive lo stesso campo fra due richieste concorrenti', async () => {
    const f = await setup(); const results = await Promise.allSettled([f.save(stock(20, 25)), f.save(stock(20, 19))]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: 'revision_conflict' } });
  });
  it('crea un ID una sola volta e non lo sovrascrive', async () => {
    const f = await setup(); const mutation: Mutation = { updates: [], creations: [{ id: 'olive', name: 'Olive', stock: null }] };
    await f.save(mutation); const before = await f.snapshot(); await expect(f.save(mutation)).rejects.toMatchObject({ code: 'revision_conflict' }); expect(await f.snapshot()).toEqual(before);
  });
  it('tratta food assente come vuoto e lascia intatti gli altri ingredienti', async () => {
    const f = await setup(); const before = (await f.read()).ingredients[1];
    await f.save(command('farina', { food: { expected: emptyFood, value: { contains: ['Glutine'], mayContain: ['Latte'] } } }));
    expect((await f.read()).ingredients[0].food).toEqual({ contains: ['Glutine'], mayContain: ['Latte'] }); expect((await f.read()).ingredients[1]).toEqual(before);
    await expect(f.save(command('farina', { food: { expected: emptyFood, value: emptyFood } }))).rejects.toMatchObject({ code: 'revision_conflict' });
  });
  it('mantiene distinti null non tracciato e zero esaurito, aggiornando subito il cliente', async () => {
    const f = await setup(); await f.save(stock(20, 0)); expect((await f.service.catalog('roma', customer)).products[0]).toMatchObject({ available: false, soldOut: true });
    await f.save(stock(0, null)); expect((await f.service.catalog('roma', customer)).products[0].available).toBe(true); expect((await f.read()).ingredients[0].stock).toBeNull();
  });
  it('separa configurazione commerciale e ordine extra', async () => {
    const f = await setup(); await f.save(command('farina', { extra: { expected: null, value: commercial } }));
    await f.save({ updates: [], creations: [], extraOrder: [{ ingredientId: 'farina', expected: null, value: 2 }] });
    await f.save(command('farina', { extra: { expected: commercial, value: { ...commercial, priceCents: 200 } } }));
    expect((await f.read()).ingredients[0].extra).toEqual({ ...commercial, priceCents: 200, order: 2 });
    await f.save({ updates: [], creations: [], extraOrder: [{ ingredientId: 'farina', expected: 2, value: 0 }] });
    expect((await f.read()).ingredients[0].extra).toEqual({ ...commercial, priceCents: 200, order: 0 });
    const before = await f.snapshot(); await expect(f.save({ updates: stock(20, 25).updates, creations: [], extraOrder: [{ ingredientId: 'farina', expected: 2, value: 1 }] })).rejects.toMatchObject({ code: 'revision_conflict' }); expect(await f.snapshot()).toEqual(before);
  });
  it.each(['individual', 'group'] as const)('non abbassa scorte sotto le riserve %s', async kind => {
    const f = await setup(); if (kind === 'individual') await place(f); else await f.repo.transact(state => { state.groupReservations = { group: { storeId: 'roma', recipe: { farina: 1 } } }; });
    const before = await f.snapshot(); await expect(f.save(stock(20, 0))).rejects.toMatchObject({ code: 'inventory_changed' }); expect(await f.snapshot()).toEqual(before);
  });
  it('il consumo ordine conserva il nome e invalida soltanto la precondizione scorta', async () => {
    const f = await setup(); const order = await place(f);
    for (const action of ['accept', 'prepare', 'ready', 'complete'] as const) await f.service.action(operator, order.id, { action });
    await f.save(command('farina', { name: { expected: 'Farina', value: 'Farina 00' } })); expect((await f.read()).ingredients[0]).toMatchObject({ name: 'Farina 00', stock: 19 });
    await expect(f.save(stock(20, 25))).rejects.toMatchObject({ code: 'revision_conflict' });
  });
  it.each([null, customer])('impone identità e appartenenza (%j)', async actor => {
    const f = await setup(); const before = await f.snapshot(); await expect(f.save(stock(20, 21), actor)).rejects.toMatchObject({ code: actor ? 'forbidden' : 'unauthorized' });
    await expect(f.capabilities.profile.save(actor, profile(await f.read()))).rejects.toMatchObject({ code: actor ? 'forbidden' : 'unauthorized' }); expect(await f.snapshot()).toEqual(before);
  });
  it('ammette superadmin e segnala riferimenti assenti', async () => {
    const f = await setup(); await f.save(stock(20, 21), owner); await expect(f.save(command('assente', { stock: { expected: 0, value: 1 } }))).rejects.toMatchObject({ code: 'not_found' });
    await expect(f.save(stock(21, 22), owner, 'assente')).rejects.toMatchObject({ code: 'not_found' });
  });
  it('un operatore di altra sede non acquisisce accesso usando un ID conosciuto', async () => {
    const f = await setup(); await f.service.saveStore(owner, { ...initial(), id: 'milano' });
    const before = await f.snapshot(); await expect(f.save(stock(20, 21), operator, 'milano')).rejects.toMatchObject({ code: 'forbidden' });
    const other = await f.service.catalog('milano', owner); await expect(f.capabilities.profile.save(operator, profile(other))).rejects.toMatchObject({ code: 'forbidden' }); expect(await f.snapshot()).toEqual(before);
  });
  it('food è un unico campo coerente e rispetta ordine array', async () => {
    const f = await setup(); const first = { contains: ['Glutine', 'Latte'], mayContain: [] }; const second = { contains: ['Latte', 'Glutine'], mayContain: [] };
    await f.save(command('farina', { food: { expected: emptyFood, value: first } }));
    await expect(f.save(command('farina', { food: { expected: second, value: emptyFood } }))).rejects.toMatchObject({ code: 'revision_conflict' });
    expect((await f.read()).ingredients[0].food).toEqual(first);
  });
  it('aggiornamento e riordino dello stesso ingrediente sono un batch atomico valido', async () => {
    const f = await setup(); await f.save({ updates: command('farina', { extra: { expected: null, value: commercial } }).updates, creations: [], extraOrder: [{ ingredientId: 'farina', expected: null, value: 0 }] });
    expect((await f.read()).ingredients[0].extra).toEqual({ ...commercial, order: 0 });
  });
  it('non aggiunge eventi globali a una scrittura accettata', async () => {
    const f = await setup(); const before = await f.snapshot(); await f.save(stock(20, 21)); const after = await f.snapshot(); expect(after.events).toEqual(before.events); expect(after.cursor).toBe(before.cursor);
  });
  it('Profilo conserva il catalogo corrente dopo consumo e rifiuta ancora saveStore obsoleto', async () => {
    const f = await setup(); const stale = await f.read(); await f.save(stock(20, 19)); const current = await f.read();
    const saved = await f.capabilities.profile.save(operator, { ...profile(stale), configurationRevision: current.configurationRevision, acceptingOrders: false });
    expect(saved.ingredients).toEqual(current.ingredients); expect(saved.products).toEqual(current.products); expect(saved.menu).toEqual(current.menu); expect(saved.acceptingOrders).toBe(false);
    await expect(f.service.saveStore(operator, { ...stale, acceptingOrders: false })).rejects.toMatchObject({ code: 'revision_conflict' });
    await expect(f.capabilities.profile.save(operator, { ...profile(stale), acceptingOrders: false })).rejects.toMatchObject({ code: 'revision_conflict' });
  });
});

const invalid: [string, unknown][] = [
  ['campo comando sconosciuto', { ...stock(20, 21), removal: [] }],
  ['aggiornamento vuoto', command('farina', {})],
  ['ingrediente duplicato', { updates: [...stock(20, 21).updates, ...stock(20, 22).updates], creations: [] }],
  ['creazione duplicata', { updates: [], creations: [{ id: 'x', name: 'X', stock: 1 }, { id: 'x', name: 'X', stock: 2 }] }],
  ['creazione senza nome', { updates: [], creations: [{ id: 'x', stock: 1 }] }],
  ['creazione con campo ignoto', { updates: [], creations: [{ id: 'x', name: 'X', stock: 1, unknownUnit: 'kg' }] }],
  ['creazione e aggiornamento sovrapposti', { updates: stock(20, 21).updates, creations: [{ id: 'farina', name: 'Farina', stock: 1 }] }],
  ['scorta stringa', command('farina', { stock: { expected: 20, value: '21' as unknown as number } })],
  ['atteso stringa', command('farina', { stock: { expected: '20' as unknown as number, value: 21 } })],
  ['scorta boolean', command('farina', { stock: { expected: 20, value: true as unknown as number } })],
  ['scorta negativa', stock(20, -1)],
  ['nome numero', command('farina', { name: { expected: 'Farina', value: 22 as unknown as string } })],
  ['nome vuoto', command('farina', { name: { expected: 'Farina', value: '' } })],
  ['campo ingrediente sconosciuto', { updates: [{ ingredientId: 'farina', changes: { unknownUnit: { expected: 'kg', value: 'g' } } }], creations: [] }],
  ['campo precondizione sconosciuto', { updates: [{ ingredientId: 'farina', changes: { stock: { expected: 20, value: 21, force: true } } }], creations: [] }],
  ['food null', command('farina', { food: { expected: emptyFood, value: null as unknown as MenuFoodInformation } })],
  ['allergene non testuale', command('farina', { food: { expected: emptyFood, value: { contains: [42 as unknown as string], mayContain: [] } } })],
  ['extra enabled stringa', command('farina', { extra: { expected: null, value: { ...commercial, enabled: 'true' as unknown as boolean } } })],
  ['ordine nei dati commerciali', { updates: [{ ingredientId: 'farina', changes: { extra: { expected: null, value: { ...commercial, order: 0 } } } }], creations: [] }],
  ['ordine stringa', { updates: [], creations: [], extraOrder: [{ ingredientId: 'farina', expected: null, value: '0' }] }],
  ['ordine atteso omesso', { updates: [], creations: [], extraOrder: [{ ingredientId: 'farina', value: 0 }] }],
  ['ordine duplicato', { updates: [], creations: [], extraOrder: [{ ingredientId: 'farina', expected: null, value: 0 }, { ingredientId: 'farina', expected: null, value: 1 }] }],
];
describe('Magazzino e Profilo: HTTP rigoroso', () => {
  it('limita la generazione alla sede operatore e non modifica il catalogo', async () => {
    const f = await setup();
    const before = await f.snapshot();
    let actor = customer;
    const calls: string[][] = [];
    const app = buildOrderingApp({ service: serviceFor(f.repo, true), authenticate: async () => actor,
      suggestAllergens: async (_, names) => { calls.push(names); return [{ contains: ['Glutine'], mayContain: [] }, null]; } });
    const post = (ingredientIds: string[]) => app.inject({ method: 'POST', url: '/v1/pilot/stores/roma/inventory/allergen-suggestions', payload: { ingredientIds } });
    try {
      expect((await post(['farina'])).statusCode).toBe(403);
      actor = operator;
      for (const ids of [[], ['farina', 'farina'], ['estraneo'], Array.from({ length: 21 }, (_, i) => String(i))]) {
        expect((await post(ids)).statusCode).toBeGreaterThanOrEqual(400);
      }
      expect(calls).toEqual([]);
      const response = await post(['farina', 'sale']);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([{ ingredientId: 'farina', name: 'Farina', food: { contains: ['Glutine'], mayContain: [] } },
        { ingredientId: 'sale', name: 'Sale', food: null }]);
      expect(calls).toEqual([['Farina', 'Sale']]);
      expect(await f.snapshot()).toEqual(before);
    } finally { await app.close(); }
  });

  it('rifiuta il batch intero dopo una rinomina e preserva le scorte concorrenti', async () => {
    const f = await setup();
    const food = { expected: emptyFood, value: { contains: ['Glutine'], mayContain: [] } };
    const first = { ingredientId: 'farina', expectedName: 'Farina', changes: { food } };
    await f.save(command('sale', { name: { expected: 'Sale', value: 'Pepe' } }));
    await expect(f.save({ updates: [first, { ingredientId: 'sale', expectedName: 'Sale', changes: { food } }], creations: [] }))
      .rejects.toMatchObject({ code: 'revision_conflict' });
    expect((await f.read()).ingredients[0].food).toBeUndefined();
    await f.save(stock(20, 17));
    const saved = await f.save({ updates: [first], creations: [] });
    expect(saved.ingredients[0]).toMatchObject({ stock: 17, food: food.value });
    await expect(f.save({ updates: [first], creations: [] })).rejects.toMatchObject({ code: 'revision_conflict' });
  });
  it.each(invalid)('servizio rifiuta %s senza scritture', async (_label, payload) => {
    const f = await setup(); const before = await f.snapshot(); await expect(f.save(payload as Mutation)).rejects.toMatchObject({ code: 'invalid_input' }); expect(await f.snapshot()).toEqual(before);
  });
  it.each(invalid)('rifiuta %s senza coercizione o scritture', async (_label, payload) => {
    const f = await setup(); const app = buildOrderingApp({ service: f.service, authenticate: async () => operator }); const before = await f.snapshot();
    try { const response = await app.inject({ method: 'PUT', url: '/v1/pilot/stores/roma/inventory', payload: payload as object }); expect(response.statusCode).toBe(400); expect(response.json()).toMatchObject({ code: 'invalid_input' }); expect(await f.snapshot()).toEqual(before); } finally { await app.close(); }
  });
  it('salva e restituisce lo stato canonico, poi segnala 409 senza perdere la modifica', async () => {
    const f = await setup(); const app = buildOrderingApp({ service: f.service, authenticate: async () => operator });
    try { const write = await app.inject({ method: 'PUT', url: '/v1/pilot/stores/roma/inventory', payload: stock(20, 19) }); expect(write.statusCode).toBe(200); expect(write.json()).toEqual(await f.read());
      const conflict = await app.inject({ method: 'PUT', url: '/v1/pilot/stores/roma/inventory', payload: stock(20, 25) }); expect(conflict.statusCode).toBe(409); expect(conflict.json()).toMatchObject({ code: 'revision_conflict', requestId: expect.any(String) });
    } finally { await app.close(); }
  });
  it.each(['ingredients', 'products', 'menu'] as const)('Profilo rifiuta %s anche se il valore è corrente', async key => {
    const f = await setup(); const current = await f.read(); const before = await f.snapshot(); const app = buildOrderingApp({ service: f.service, authenticate: async () => operator });
    try { const response = await app.inject({ method: 'PUT', url: '/v1/pilot/stores/roma/profile', payload: { ...profile(current), [key]: current[key] ?? {} } }); expect(response.statusCode).toBe(400); expect(response.json()).toMatchObject({ code: 'invalid_input' }); expect(await f.snapshot()).toEqual(before); } finally { await app.close(); }
  });
  it('Profilo HTTP usa la scorta corrente con un documento profilo precedente', async () => {
    const f = await setup(); const stale = profile(await f.read()); await f.save(stock(20, 19)); const current = await f.read(); const app = buildOrderingApp({ service: f.service, authenticate: async () => operator });
    try { const response = await app.inject({ method: 'PUT', url: '/v1/pilot/stores/roma/profile', payload: { ...stale, configurationRevision: current.configurationRevision, acceptingOrders: false } }); expect(response.statusCode).toBe(200); expect(response.json()).toEqual(await f.read()); expect(response.json().ingredients[0].stock).toBe(19); } finally { await app.close(); }
  });
  it.each([null, customer])('HTTP verifica sessione per entrambe le route (%j)', async actor => {
    const f = await setup(); const app = buildOrderingApp({ service: f.service, authenticate: async () => actor }); const before = await f.snapshot();
    try { for (const resource of ['inventory', 'profile']) { const response = await app.inject({ method: 'PUT', url: `/v1/pilot/stores/roma/${resource}`, headers: { 'x-user-id': owner.id }, payload: resource === 'inventory' ? stock(20, 21) : profile(await f.read()) }); expect(response.statusCode).toBe(actor ? 403 : 401); } expect(await f.snapshot()).toEqual(before); } finally { await app.close(); }
  });
  it.each(['unknown', 'acceptingOrders', 'latitude'])('Profilo HTTP valida rigorosamente %s', async key => {
    const f = await setup(); const app = buildOrderingApp({ service: f.service, authenticate: async () => operator }); const before = await f.snapshot();
    try { const payload = { ...profile(await f.read()), [key]: key === 'acceptingOrders' ? 'false' : key === 'latitude' ? '41.9' : true }; const response = await app.inject({ method: 'PUT', url: '/v1/pilot/stores/roma/profile', payload }); expect(response.statusCode).toBe(400); expect(response.json()).toMatchObject({ code: 'invalid_input' }); expect(await f.snapshot()).toEqual(before); } finally { await app.close(); }
  });
  it('le route operatore non sono disponibili sul dominio cliente', async () => {
    const f = await setup(); await f.repo.transact(state => { state.stores.roma.orderingSubdomain = 'roma'; });
    const app = buildOrderingApp({ service: f.service, authenticate: async () => operator, orderingSites: { domain: 'pizzaos.example', origins: ['https://client.pizzaos.example'], repository: f.repo } });
    const before = await f.snapshot();
    try { for (const resource of ['inventory', 'profile']) { const response = await app.inject({ method: 'PUT', url: `/v1/pilot/stores/roma/${resource}`, headers: { 'x-pizzaos-origin': 'https://roma.pizzaos.example' }, payload: resource === 'inventory' ? stock(20, 21) : profile(await f.read()) }); expect([403, 404]).toContain(response.statusCode); } expect(await f.snapshot()).toEqual(before); } finally { await app.close(); }
  });
});

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database && new URL(database).pathname !== '/pizzaos_individual_test') throw new Error('Tests require pizzaos_individual_test.');
describe.skipIf(!database)('Magazzino: PostgreSQL reale con due pool indipendenti', () => {
  it('conserva scritture indipendenti e serializza conflitti senza risultati parziali', async () => {
    const schema = `inventory_contract_${randomUUID().replaceAll('-', '')}`;
    const admin = new Pool({ connectionString: database, max: 1 });
    const first = new Pool({ connectionString: database, max: 2, options: `-c search_path=${schema}` });
    const second = new Pool({ connectionString: database, max: 2, options: `-c search_path=${schema}` });
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`); await first.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
      const source: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
      await first.query('INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)', [JSON.stringify(source)]);
      await first.query(entityOrderingSchemaSql);
      const dryRun = await convertOrderingStorage(first, { apply: false, environment: 'test' }); expect(dryRun.matches).toBe(true);
      await convertOrderingStorage(first, { apply: true, environment: 'test', expectedSourceHash: dryRun.sourceHash });
      await activateOrderingEntityStorage(first, { environment: 'test', expectedSourceHash: dryRun.sourceHash, writersStopped: true });
      const f = await setup(createEntityOrderingRepository(first)); const other = serviceFor(createEntityOrderingRepository(second)) as unknown as Capabilities;
      await Promise.all([f.save(stock(20, 19)), other.inventory.save(operator, 'roma', command('pomodoro', { stock: { expected: 30, value: 29 } })), other.inventory.save(operator, 'roma', command('farina', { name: { expected: 'Farina', value: 'Farina 00' } }))]);
      expect((await f.read()).ingredients.slice(0, 2)).toMatchObject([{ name: 'Farina 00', stock: 19 }, { stock: 29 }]);
      const outcomes = await Promise.allSettled([f.save(stock(19, 25)), other.inventory.save(operator, 'roma', stock(19, 26))]);
      expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1); expect(outcomes.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: 'revision_conflict' } });
      const before = await f.read(); await expect(other.inventory.save(operator, 'roma', { updates: [...command('pomodoro', { stock: { expected: 29, value: 28 } }).updates, ...stock(19, 30).updates], creations: [{ id: 'nuovo', name: 'Nuovo', stock: 1 }] })).rejects.toMatchObject({ code: 'revision_conflict' }); expect(await f.read()).toEqual(before);
      const one = serviceFor(createEntityOrderingRepository(first)).inventoryImport!;
      const two = serviceFor(createEntityOrderingRepository(second)).inventoryImport!;
      const input = { storeId: 'roma', requestId: 'receipt-one', mode: 'delivery' as const,
        lines: [{ ingredientId: 'pomodoro', unit: 'pz' as const, quantity: 0.125 }] };
      const preview = await one.preview(operator, input);
      const competing = { ...input, requestId: 'receipt-two' };
      const stale = await two.preview(operator, competing);
      const receipt = await one.apply(operator, input, preview.fingerprint);
      expect(await two.status(operator, 'roma', input.requestId)).toEqual(receipt);
      expect(await two.apply(operator, input, preview.fingerprint)).toEqual(receipt);
      await expect(two.apply(operator, competing, stale.fingerprint)).rejects.toMatchObject({ code: 'revision_conflict' });
      expect((await f.read()).ingredients[1].stock).toBe(29.125);
    } finally { await Promise.all([first.end(), second.end()]); await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end(); }
  });
});

it("applica la dose corrente ai nuovi ordini e conserva le riserve precedenti", async () => {
  const f = await setup();
  const dose = (expected: number | null, value: number | null) => f.service.inventory!.save(operator, "roma", {
    updates: [{ ingredientId: "farina", changes: { productDose: { expected, value } } }], creations: []
  });
  await place(f);
  await Promise.all([dose(1, 2.5), f.save(stock(20, 19))]);
  await place(f);
  expect((await f.read()).reservedIngredients).toMatchObject({ farina: 3.5 });
  expect((await f.read()).ingredients[0]).toMatchObject({ stock: 19, productDose: 2.5 });
  await expect(dose(1, 4)).rejects.toMatchObject({ code: "revision_conflict" });
  for (const value of [0, -1, 0.0001]) await expect(dose(2.5, value)).rejects.toMatchObject({ code: "invalid_input" });
  await dose(2.5, null);
  await place(f);
  expect((await f.read()).reservedIngredients).toMatchObject({ farina: 3.5 });
  expect(await f.service.catalog("roma", customer)).not.toHaveProperty("reservedIngredients");
});

it("propone le quantità solo agli operatori autorizzati senza scrivere", async () => {
  const f = await setup();
  const before = await f.snapshot();
  let actor = customer;
  const calls: string[][] = [];
  const app = buildOrderingApp({ service: serviceFor(f.repo, true), authenticate: async () => actor,
    suggestQuantities: async (_, names) => { calls.push(names); return [{ unit: "g", productDose: 80 }, null]; } });
  const post = (ingredientIds: string[]) => app.inject({ method: "POST", url: "/v1/pilot/stores/roma/inventory/quantity-suggestions", payload: { ingredientIds } });
  try {
    expect((await post(["farina"])).statusCode).toBe(403);
    actor = operator;
    for (const ids of [[], ["sale", "sale"], ["estraneo"], Array.from({ length: 21 }, (_, i) => String(i))]) {
      expect((await post(ids)).statusCode).toBeGreaterThanOrEqual(400);
    }
    expect(calls).toEqual([]);
    const response = await post(["pomodoro", "sale"]);
    expect(response.json()).toEqual([{ ingredientId: "pomodoro", name: "Pomodoro", quantity: { unit: "g", productDose: 80 } },
      { ingredientId: "sale", name: "Sale", quantity: null }]);
    expect(calls).toEqual([["Pomodoro", "Sale"]]);
    expect(await f.snapshot()).toEqual(before);
  } finally { await app.close(); }
});

it("conferma insieme scorta, unità e dose senza doppia conversione e protegge le riserve", async () => {
  const f = await setup();
  const save = async (from: "pz" | "kg" | "g", to: "kg" | "g", old: number, stock: number | null, expected: number, dose: number) =>
    f.service.inventory!.save(operator, "roma", { expectedRevision: (await f.read()).configurationRevision, creations: [],
      updates: [{ ingredientId: "farina", expectedName: "Farina", expectedUnit: from, changes: {
        unit: { expected: from, value: to }, productDose: { expected, value: dose }, stock: { expected: old, value: stock }
      } }] });
  await expect(save("pz", "kg", 20, null, 1, 0.1)).rejects.toMatchObject({ code: "invalid_input" });
  await save("pz", "kg", 20, 1.25, 1, 0.1);
  const before = await f.read();
  await expect(save("kg", "g", 1.25, 125, 0.1, 80)).rejects.toMatchObject({ code: "invalid_input" });
  expect(await f.read()).toEqual(before);
  const saved = await save("kg", "g", 1.25, 1250, 0.1, 80);
  expect(saved.ingredients[0]).toMatchObject({ unit: "g", productDose: 80, stock: 1250 });
  await place(f);
  await expect(save("g", "kg", 1250, 1.25, 80, 0.2)).rejects.toMatchObject({ code: "inventory_changed" });
  expect((await f.read()).reservedIngredients).toMatchObject({ farina: 80 });
});

it("una dose concorrente annulla l'intero lotto verificato", async () => {
  const f = await setup();
  const changes = { productDose: { expected: null, value: 100 } };
  await expect(f.service.inventory!.save(operator, "roma", { creations: [], updates: [
    { ingredientId: "pomodoro", expectedName: "Pomodoro", changes },
    { ingredientId: "farina", expectedName: "Farina", changes }
  ] })).rejects.toMatchObject({ code: "revision_conflict" });
  expect((await f.read()).ingredients[1].productDose ?? null).toBeNull();
});
