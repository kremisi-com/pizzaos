// @vitest-environment node
// Independent acceptance tests authored from the approved requirements and public contract.
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { IndividualStore, MenuDraft, MenuWorkspace, PizzaComponent } from '@pizzaos/domain';
import { materializePizzaMenu } from '@pizzaos/domain';
import { buildOrderingApp } from './http-app';
import type { OrderingRepository, OrderingState } from './ordering-contract';
import { createOrderingService } from './ordering-service';
import { createDiagnostics } from './diagnostics';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const path = '/v1/pilot/stores/roma/menu-admin';
const component = (id: string, ingredients: Record<string, number | null>): PizzaComponent => ({ id, name: id, description: '', priceCents: 0, available: true, ingredients });
function menu(): MenuDraft {
  return {
    id: 'menu', name: 'Menu', sections: [{ id: 'tutti', name: 'Tutti', productIds: ['pizza', 'pasta', 'acqua'] }],
    products: [
      { id: 'pasta', name: 'Pasta', description: '', priceCents: 900, available: true, allergens: [], ingredients: { pomodoro: 1, latte: 1 }, options: [] },
      { id: 'acqua', name: 'Acqua', description: '', priceCents: 200, available: true, allergens: [], ingredients: {}, options: [] },
    ],
    pizzaCatalog: {
      doughs: [component('classico', { farina: 2 }), component('integrale', { farina: 3 })],
      bases: [component('rossa', { pomodoro: 1 })], formats: [component('tonda', {})],
      toppings: [{ ...component('bufala', { latte: 1 }), category: 'Formaggi' }], formulas: [],
      tastes: [{ id: 'pizza', name: 'Pizza', description: '', priceCents: 700, available: true,
        standardDoughId: 'classico', standardBaseId: 'rossa', standardFormatId: 'tonda', doughIds: ['classico', 'integrale'], baseIds: ['rossa'], formatIds: ['tonda'], toppingIds: ['bufala'], includedToppingIds: ['bufala'] }],
    },
  };
}
function fixture(legacy?: MenuDraft) {
  const legacyMetadata = legacy ? { ...legacy, products: undefined } : undefined;
  if (legacyMetadata) delete legacyMetadata.products;
  let state: OrderingState = {
    stores: { roma: { id: 'roma', name: 'Roma', latitude: 41.9, longitude: 12.5, acceptingOrders: true, deliveryBands: [], slots: [], products: legacy?.products ?? [], ...(legacyMetadata ? { menu: legacyMetadata } : {}),
      ingredients: ['farina', 'pomodoro', 'latte'].map(id => ({ id, name: id, stock: 30 })) } },
    memberships: [{ storeId: 'roma', email: 'operator@example.test' }], orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  let queue: Promise<unknown> = Promise.resolve();
  const repository: OrderingRepository = { transact<T>(work: (draft: OrderingState) => T | Promise<T>): Promise<T> {
    const result = queue.then(async () => { const draft = structuredClone(state); const value = await work(draft); state = draft; return structuredClone(value); });
    queue = result.catch(() => undefined); return result;
  } };
  const diagnostics = createDiagnostics({ level: 'silent' });
  const service = createOrderingService({ repository, diagnostics, superadminEmails: [], now: () => new Date('2030-01-01T12:00:00Z'),
    payments: { create: async () => ({ id: 'intent', status: 'paid' }), read: async id => ({ id, status: 'paid' }), cancel: async id => ({ id, status: 'cancelled' }), refund: async () => ({ id: 'refund', status: 'succeeded' }), readRefund: async id => ({ id, status: 'succeeded' }) } });
  const app = buildOrderingApp({ service, diagnostics, authenticate: async request => {
    const account = request.headers['x-test-account'];
    return typeof account === 'string' ? { id: account, name: account, email: `${account}@example.test` } : null;
  } });
  apps.push(app);
  const request = (method: 'GET' | 'PUT' | 'POST' | 'PATCH', url: string, payload?: object, account: string | null = 'operator') => app.inject({ method, url, payload, headers: account ? { 'x-test-account': account } : {} });
  const workspace = async () => (await request('GET', path)).json<MenuWorkspace>();
  const save = async (draft: MenuDraft) => request('PUT', `${path}/drafts`, { revision: (await workspace()).revision, draft });
  const publish = async (id: string) => request('POST', `${path}/publish`, { revision: (await workspace()).revision, draftId: id });
  const read = async () => (await request('GET', '/v1/pilot/stores/roma')).json<IndividualStore>();
  const inventory = (changes: object) => request('PUT', '/v1/pilot/stores/roma/inventory', { updates: [{ ingredientId: 'latte', changes }], creations: [] });
  const suggestions = (changes: object, productId = 'pizza', menuId = 'menu', account: string | null = 'operator') => request('PATCH', `${path}/published-suggestions`, { menuId, productId, changes }, account);
  return { request, workspace, save, publish, read, inventory, suggestions, snapshot: () => repository.transact(value => structuredClone(value)) };
}
async function published(candidate = menu()) {
  const f = fixture();
  const saved = await f.save(candidate); expect(saved.statusCode, saved.body).toBe(200);
  const response = await f.publish('menu'); expect(response.statusCode, response.body).toBe(200);
  return f;
}

describe('preparazione ingredienti: contratto autorevole', () => {
  it('salva tutte le modalità e preserva nome, scorta e ricette indipendenti', async () => {
    const f = await published(); const before = await f.workspace();
    let expected = 'in_cooking';
    for (const value of ['post_cooking', 'separate', 'in_cooking']) {
      const response = await f.inventory({ preparation: { expected, value } });
      expect(response.statusCode, response.body).toBe(200);
      expect((await f.read()).ingredients.find(item => item.id === 'latte')).toMatchObject({ preparation: value, stock: 30, name: 'latte' });
      expected = value;
    }
    expect(await f.workspace()).toEqual(before);
  });
  it('preparazione e scorta concorrenti convivono; la stessa preparazione produce un solo commit', async () => {
    const f = fixture();
    const independent = await Promise.all([f.inventory({ preparation: { expected: 'in_cooking', value: 'post_cooking' } }), f.inventory({ stock: { expected: 30, value: 29 } })]);
    expect(independent.map(result => result.statusCode)).toEqual([200, 200]);
    expect((await f.read()).ingredients.find(item => item.id === 'latte')).toMatchObject({ stock: 29, preparation: 'post_cooking' });
    const races = await Promise.all([f.inventory({ preparation: { expected: 'post_cooking', value: 'separate' } }), f.inventory({ preparation: { expected: 'post_cooking', value: 'in_cooking' } })]);
    expect(races.map(result => result.statusCode).sort()).toEqual([200, 409]);
    expect(races.find(result => result.statusCode === 409)!.json()).toMatchObject({ code: 'revision_conflict' });
  });
  it('un conflitto sulla preparazione annulla anche la scorta dello stesso batch', async () => {
    const f = fixture();
    expect((await f.inventory({ preparation: { expected: 'in_cooking', value: 'post_cooking' } })).statusCode).toBe(200);
    const before = await f.snapshot();
    const result = await f.inventory({ preparation: { expected: 'in_cooking', value: 'separate' }, stock: { expected: 30, value: 20 } });
    expect(result.statusCode).toBe(409); expect(await f.snapshot()).toEqual(before);
  });
  it.each([null, 'Post cottura', '', 1, true, {}, []])('rifiuta preparazione %j senza coercizione né scritture parziali', async value => {
    const f = fixture(); const before = await f.snapshot();
    const result = await f.inventory({ preparation: { expected: 'in_cooking', value }, stock: { expected: 30, value: 20 } });
    expect(result.statusCode, result.body).toBe(400); expect(result.json()).toMatchObject({ code: 'invalid_input' }); expect(await f.snapshot()).toEqual(before);
  });
  it('valida anche il valore atteso e la preparazione nelle creazioni', async () => {
    const f = fixture(); const before = await f.snapshot();
    const invalidExpected = await f.inventory({ preparation: { expected: null, value: 'post_cooking' } });
    expect(invalidExpected.statusCode).toBe(400); expect(await f.snapshot()).toEqual(before);
    const created = await f.request('PUT', '/v1/pilot/stores/roma/inventory', { updates: [], creations: [{ id: 'pesto', name: 'Pesto', stock: null, preparation: 'separate' }] });
    expect(created.statusCode, created.body).toBe(200);
    expect((await f.read()).ingredients.find(item => item.id === 'pesto')).toMatchObject({ preparation: 'separate' });
    const snapshot = await f.snapshot();
    const invalidCreation = await f.request('PUT', '/v1/pilot/stores/roma/inventory', { updates: [], creations: [{ id: 'olive', name: 'Olive', stock: null, preparation: null }] });
    expect(invalidCreation.statusCode).toBe(400); expect(await f.snapshot()).toEqual(snapshot);
  });
  it('mantiene le deroghe pizza e ordinarie nel roundtrip senza copiarle in altre ricette', async () => {
    const f = fixture(); const candidate = menu();
    Object.assign(candidate.products[0], { ingredientPreparation: { latte: 'separate' } });
    Object.assign(candidate.pizzaCatalog!.tastes[0], { ingredientPreparation: { latte: 'post_cooking', pomodoro: 'in_cooking' } });
    const result = await f.save(candidate); expect(result.statusCode, result.body).toBe(200);
    expect((await f.publish('menu')).statusCode).toBe(200);
    const workspace = await f.workspace();
    expect(workspace.published!.products.find(item => item.id === 'pizza')).toMatchObject({ ingredientPreparation: { latte: 'post_cooking', pomodoro: 'in_cooking' } });
    expect(workspace.published!.products.find(item => item.id === 'pasta')).toMatchObject({ ingredientPreparation: { latte: 'separate' } });
    expect(workspace.published!.products.find(item => item.id === 'acqua')).not.toHaveProperty('ingredientPreparation');
    expect((await f.read()).ingredients.every(item => !Object.hasOwn(item, 'preparation'))).toBe(true);
  });
  it.each([{ latte: null }, { latte: 'raw' }, { assente: 'separate' }, { farina: 'post_cooking' }])('rifiuta deroghe pizza non valide %j', async ingredientPreparation => {
    const f = fixture(); const before = await f.snapshot(); const candidate = menu();
    Object.assign(candidate.pizzaCatalog!.tastes[0], { ingredientPreparation });
    const response = await f.save(candidate); expect(response.statusCode, response.body).toBe(400); expect(await f.snapshot()).toEqual(before);
  });
  it.each([null, [], { latte: null }, { assente: 'separate' }])('rifiuta la mappa ordinaria non valida %j atomicamente', async ingredientPreparation => {
    const f = fixture(); const before = await f.snapshot(); const candidate = menu();
    Object.assign(candidate.products[0], { ingredientPreparation });
    const result = await f.save(candidate); expect(result.statusCode, result.body).toBe(400); expect(await f.snapshot()).toEqual(before);
  });
});

describe('suggerimenti pubblicati: transazione per campo', () => {
  it('non consiglia un impasto legacy presente nelle opzioni ma escluso dal gruppo consentito', async () => {
    const candidate = materializePizzaMenu(menu());
    delete candidate.pizzaCatalog;
    const pizza = candidate.products.find(product => product.id === 'pizza')!;
    const group = pizza.groups!.find(item => item.kind === 'dough')!;
    group.optionIds = ['dough:classico'];
    expect(pizza.options.some(option => option.id === 'dough:integrale')).toBe(true);
    const f = fixture(candidate); const before = await f.snapshot();
    const response = await f.suggestions({ recommendedDoughId: { expected: null, value: 'integrale' } });
    expect(response.statusCode, response.body).toBe(400); expect(response.json()).toMatchObject({ code: 'invalid_input' });
    expect(await f.snapshot()).toEqual(before);
    const allowed = await f.suggestions({ recommendedDoughId: { expected: null, value: 'classico' } });
    expect(allowed.statusCode, allowed.body).toBe(200);
    expect((await f.workspace()).published!.products.find(product => product.id === 'pizza')!.pizza!.recommendedDoughOptionId).toBe('dough:classico');
  });
  it.each([
    ['meal', 'steps'], ['box', 'steps'], ['box', 'included'],
  ] as const)('blocca impasto consigliato di pizza referenziata da %s/%s senza bloccare abbinamenti', async (productType, reference) => {
    const candidate = menu();
    candidate.products.push({ id: 'composizione', name: 'Composizione', description: '', priceCents: 1500, available: true, allergens: [], ingredients: {}, options: [], productType,
      meal: reference === 'steps'
        ? { steps: [{ id: 'portata', name: 'Portata', alternatives: [{ productId: 'pizza', priceCents: 0 }, { productId: 'pasta', priceCents: 0 }] }] }
        : { included: [{ productId: 'pizza' }], steps: [{ id: 'bevanda', name: 'Bevanda', alternatives: [{ productId: 'acqua', priceCents: 0 }] }] },
    });
    candidate.sections[0].productIds.push('composizione');
    const f = await published(candidate); const before = await f.snapshot();
    const response = await f.suggestions({ recommendedDoughId: { expected: null, value: 'integrale' }, pairingProductIds: { expected: [], value: ['acqua'] } });
    expect(response.statusCode, response.body).toBe(400); expect(response.json()).toMatchObject({ code: 'invalid_input' });
    expect(await f.snapshot()).toEqual(before);
    const pairing = await f.suggestions({ pairingProductIds: { expected: [], value: ['acqua'] } });
    expect(pairing.statusCode, pairing.body).toBe(200);
    expect((await f.workspace()).published!.products.find(product => product.id === 'pizza')!.pairingProductIds).toEqual(['acqua']);
  });
  it('aggiorna campi indipendenti concorrenti senza toccare bozze, selezioni, prezzi o inventario', async () => {
    const f = await published(); const before = await f.workspace(); const store = await f.read();
    const results = await Promise.all([
      f.suggestions({ recommendedDoughId: { expected: null, value: 'integrale' } }),
      f.suggestions({ pairingProductIds: { expected: [], value: ['acqua', 'pasta'] } }),
    ]);
    expect(results.map(result => result.statusCode)).toEqual([200, 200]);
    const current = await f.workspace(); const pizza = current.published!.products.find(item => item.id === 'pizza')!;
    expect(pizza).toMatchObject({ pairingProductIds: ['acqua', 'pasta'], pizza: { recommendedDoughOptionId: 'dough:integrale' } });
    const original = before.published!.products.find(item => item.id === 'pizza')!;
    expect(pizza.pizza!.defaultSelections).toEqual(original.pizza!.defaultSelections);
    expect(pizza.priceCents).toBe(original.priceCents); expect(pizza.options).toEqual(original.options);
    expect(current.drafts).toEqual(before.drafts); expect((await f.read()).ingredients).toEqual(store.ingredients);
    expect(current.published!.pizzaCatalog!.tastes[0].recommendedDoughId).toBe('integrale');
    expect(current.published!.pizzaCatalog!.tastes[0].pairingProductIds).toEqual(['acqua', 'pasta']);
    expect(current.revision).not.toBe(before.revision);
  });
  it('rifiuta stesso campo obsoleto e non applica il campo indipendente del batch fallito', async () => {
    const f = await published();
    expect((await f.suggestions({ pairingProductIds: { expected: [], value: ['acqua'] } })).statusCode).toBe(200);
    const before = await f.snapshot();
    const response = await f.suggestions({ pairingProductIds: { expected: [], value: ['pasta'] }, recommendedDoughId: { expected: null, value: 'integrale' } });
    expect(response.statusCode).toBe(409); expect(response.json()).toMatchObject({ code: 'revision_conflict' }); expect(await f.snapshot()).toEqual(before);
  });
  it('due scritture simultanee dello stesso campo hanno un solo vincitore', async () => {
    const f = await published();
    const results = await Promise.all([f.suggestions({ pairingProductIds: { expected: [], value: ['acqua'] } }), f.suggestions({ pairingProductIds: { expected: [], value: ['pasta'] } })]);
    expect(results.map(result => result.statusCode).sort()).toEqual([200, 409]);
  });
  it('rimuove i consigli con null e array vuoto senza cambiare selezioni incluse', async () => {
    const f = await published(); const original = (await f.workspace()).published!.products.find(item => item.id === 'pizza')!;
    expect((await f.suggestions({ recommendedDoughId: { expected: null, value: 'integrale' }, pairingProductIds: { expected: [], value: ['acqua'] } })).statusCode).toBe(200);
    const response = await f.suggestions({ recommendedDoughId: { expected: 'integrale', value: null }, pairingProductIds: { expected: ['acqua'], value: [] } });
    expect(response.statusCode, response.body).toBe(200);
    const pizza = (await f.workspace()).published!.products.find(item => item.id === 'pizza')!;
    expect(pizza.pairingProductIds ?? []).toEqual([]); expect(pizza.pizza?.recommendedDoughOptionId ?? null).toBeNull();
    expect(pizza.pizza!.defaultSelections).toEqual(original.pizza!.defaultSelections);
  });
  it('accetta abbinamenti ordinari e considera significativo il loro ordine', async () => {
    const f = await published();
    expect((await f.suggestions({ pairingProductIds: { expected: [], value: ['pizza', 'acqua'] } }, 'pasta')).statusCode).toBe(200);
    const before = await f.snapshot(); const response = await f.suggestions({ pairingProductIds: { expected: ['acqua', 'pizza'], value: [] } }, 'pasta');
    expect(response.statusCode).toBe(409); expect(await f.snapshot()).toEqual(before);
  });
  it.each([
    { pairingProductIds: { expected: [], value: ['pizza'] } },
    { pairingProductIds: { expected: [], value: ['acqua', 'acqua'] } },
    { pairingProductIds: { expected: [], value: ['assente'] } },
    { pairingProductIds: { expected: [], value: null } },
    { recommendedDoughId: { expected: null, value: 'assente' } },
    { recommendedDoughId: { expected: null, value: 'dough:integrale' } },
    { priceCents: { expected: 700, value: 1 } },
  ])('rifiuta input non ammesso %j senza cambiare workspace', async changes => {
    const f = await published(); const before = await f.snapshot(); const response = await f.suggestions(changes);
    expect(response.statusCode, response.body).toBe(400); expect(response.json()).toMatchObject({ code: 'invalid_input' }); expect(await f.snapshot()).toEqual(before);
  });
  it.each([null, 'customer'])('richiede operatore autorizzato (%j)', async actor => {
    const f = await published(); const before = await f.snapshot(); const response = await f.suggestions({ pairingProductIds: { expected: [], value: ['acqua'] } }, 'pizza', 'menu', actor);
    expect(response.statusCode).toBe(actor ? 403 : 401); expect(await f.snapshot()).toEqual(before);
  });
  it('rifiuta una pubblicazione sostituita anche se il prodotto e il suo expected coincidono', async () => {
    const f = await published(); const next = menu(); next.id = 'menu-successivo';
    expect((await f.save(next)).statusCode).toBe(200); expect((await f.publish(next.id)).statusCode).toBe(200);
    const before = await f.snapshot(); const result = await f.suggestions({ pairingProductIds: { expected: [], value: ['acqua'] } });
    expect(result.statusCode).toBe(409); expect(result.json()).toMatchObject({ code: 'revision_conflict' }); expect(await f.snapshot()).toEqual(before);
  });
});
