import { describe, expect, it } from 'vitest';
import type { IndividualStore } from '@pizzaos/domain';
import { inventoryChanges, reconcileStoreChanges } from '../features/individual-ordering';
import { rebaseIngredients } from '../features/individual-ordering/inventory-changes';

function store(): IndividualStore {
  return {
    id: 'roma', name: 'Roma', latitude: 41.9, longitude: 12.5, acceptingOrders: true,
    ingredients: [{ id: 'bufala', name: 'Bufala', stock: 10 }, { id: 'pomodoro', name: 'Pomodoro', stock: 20 }],
    products: [], slots: [], deliveryBands: [],
  };
}

describe('Magazzino: preparazione e recupero della bozza', () => {
  it('assenza e in_cooking sono equivalenti senza creare cambiamenti intenzionali', () => {
    const original = store(); const draft = structuredClone(original);
    draft.ingredients[0].preparation = 'in_cooking';
    expect(inventoryChanges(original, draft)).toEqual({ updates: [], creations: [] });
    expect(inventoryChanges(draft, original)).toEqual({ updates: [], creations: [] });
    expect(original.ingredients[0]).not.toHaveProperty('preparation');
  });

  it('il rebase della preparazione accodata conserva consumo remoto e expected confermato', () => {
    const submitted = store(); submitted.ingredients[0].preparation = 'post_cooking';
    const queued = structuredClone(submitted); queued.ingredients[0].preparation = 'separate';
    const saved = structuredClone(submitted); saved.ingredients[0].stock = 9;
    const before = structuredClone({ submitted, queued, saved });
    const rebased = { ...saved, ingredients: rebaseIngredients(queued.ingredients, submitted.ingredients, saved.ingredients) };
    expect(rebased.ingredients[0]).toMatchObject({ preparation: 'separate', stock: 9 });
    expect(inventoryChanges(saved, rebased)).toEqual({ updates: [{ ingredientId: 'bufala', changes: { preparation: { expected: 'post_cooking', value: 'separate' } } }], creations: [] });
    expect({ submitted, queued, saved }).toEqual(before);
  });

  it('rifiuta il rebase quando locale e remoto divergono sulla stessa preparazione', () => {
    const submitted = store(); const local = structuredClone(submitted); const remote = structuredClone(submitted);
    local.ingredients[0].preparation = 'post_cooking'; remote.ingredients[0].preparation = 'separate';
    const before = structuredClone({ local, submitted, remote });
    expect(() => rebaseIngredients(local.ingredients, submitted.ingredients, remote.ingredients)).toThrow();
    expect({ local, submitted, remote }).toEqual(before);
    expect(inventoryChanges(submitted, local).updates[0].changes.preparation).toEqual({ expected: 'in_cooking', value: 'post_cooking' });
  });

  it('una risposta persa dopo il commit conferma la preparazione con lettura canonica', () => {
    const original = store(); const draft = structuredClone(original); draft.ingredients[0].preparation = 'post_cooking';
    const current = structuredClone(draft); current.ingredients[0].stock = 8; current.configurationRevision = 'canonico';
    const result = reconcileStoreChanges(current, original, draft, true);
    expect(result).toEqual({ kind: 'confirmed', value: current });
    expect(draft.ingredients[0]).toMatchObject({ preparation: 'post_cooking', stock: 10 });
  });

  it('distingue modifica non applicata e valore remoto incompatibile senza cambiare la bozza', () => {
    const original = store(); const draft = structuredClone(original); draft.ingredients[0].preparation = 'post_cooking';
    const unchanged = structuredClone(original); unchanged.ingredients[0].stock = 8;
    expect(reconcileStoreChanges(unchanged, original, draft, true)).toEqual({ kind: 'unapplied' });
    const incompatible = structuredClone(unchanged); incompatible.ingredients[0].preparation = 'separate';
    expect(reconcileStoreChanges(incompatible, original, draft, true)).toMatchObject({ kind: 'conflict' });
    expect(draft.ingredients[0].preparation).toBe('post_cooking');
  });

  it('non materializza la preparazione abituale negli ingredienti non modificati', () => {
    const submitted = store(); const local = structuredClone(submitted); local.ingredients[0].stock = 12;
    const saved = structuredClone(submitted); saved.ingredients[1].stock = 19;
    const rebased = { ...saved, ingredients: rebaseIngredients(local.ingredients, submitted.ingredients, saved.ingredients) };
    expect(rebased.ingredients.every(ingredient => !Object.hasOwn(ingredient, 'preparation'))).toBe(true);
    expect(rebased.ingredients).toEqual([{ id: 'bufala', name: 'Bufala', stock: 12 }, { id: 'pomodoro', name: 'Pomodoro', stock: 19 }]);
    expect(inventoryChanges(saved, rebased)).toEqual({ updates: [{ ingredientId: 'bufala', changes: { stock: { expected: 10, value: 12 } } }], creations: [] });
  });
});

it("conserva una dose accodata, riconcilia la risposta persa e blocca dosi o unità concorrenti", () => {
  const submitted = store();
  Object.assign(submitted.ingredients[0], { unit: "kg", productDose: 0.1 });
  const queued = structuredClone(submitted);
  queued.ingredients[0].productDose = 0.15;
  const saved = structuredClone(submitted);
  saved.ingredients[0].stock = 8;
  const rebased = { ...saved, ingredients: rebaseIngredients(queued.ingredients, submitted.ingredients, saved.ingredients) };
  expect(rebased.ingredients[0]).toMatchObject({ stock: 8, productDose: 0.15 });
  expect(inventoryChanges(saved, rebased).updates).toEqual([
    { ingredientId: "bufala", expectedUnit: "kg", changes: { productDose: { expected: 0.1, value: 0.15 } } }
  ]);
  expect(reconcileStoreChanges(rebased, submitted, queued, true).kind).toBe("confirmed");
  saved.ingredients[0].productDose = 0.2;
  expect(() => rebaseIngredients(queued.ingredients, submitted.ingredients, saved.ingredients)).toThrow();
  saved.ingredients[0].unit = "g";
  saved.ingredients[0].productDose = 0.15;
  expect(reconcileStoreChanges(saved, submitted, queued, true).kind).toBe("conflict");
  expect(() => rebaseIngredients(queued.ingredients, submitted.ingredients, saved.ingredients)).toThrow();
});
