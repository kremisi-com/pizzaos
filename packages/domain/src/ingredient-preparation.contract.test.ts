import { describe, expect, it } from 'vitest';
import { materializePizzaMenu, syncPizzaInventory, type IndividualIngredient, type MenuDraft, type PizzaComponent } from '@pizzaos/domain';

const component = (id: string, ingredients: Record<string, number | null>): PizzaComponent => ({ id, name: id, description: '', priceCents: 0, available: true, ingredients });
function draft(): MenuDraft {
  return {
    id: 'menu', name: 'Menu', sections: [{ id: 'tutti', name: 'Tutti', productIds: ['prima', 'seconda', 'pasta'] }],
    products: [{ id: 'pasta', name: 'Pasta', description: '', priceCents: 900, available: true, allergens: [], ingredients: { pomodoro: 1 }, options: [], ingredientPreparation: { pomodoro: 'separate' } }],
    pizzaCatalog: {
      doughs: [component('classico', { farina: 2 })], bases: [component('rossa', { pomodoro: 1 })], formats: [component('tonda', {})],
      toppings: [{ ...component('bufala', { latte: 1 }), category: 'Formaggi' }], formulas: [],
      tastes: ['prima', 'seconda'].map(id => ({ id, name: id, description: '', priceCents: 700, available: true,
        standardDoughId: 'classico', standardBaseId: 'rossa', standardFormatId: 'tonda', doughIds: ['classico'], baseIds: ['rossa'], formatIds: ['tonda'], toppingIds: ['bufala'], includedToppingIds: ['bufala'],
        ...(id === 'prima' ? { ingredientPreparation: { latte: 'post_cooking' as const, pomodoro: 'in_cooking' as const } } : {}),
      })),
    },
  };
}
const inventory: IndividualIngredient[] = [
  { id: 'farina', name: 'Farina', stock: 30 },
  { id: 'pomodoro', name: 'Pomodoro', stock: 30 },
  { id: 'latte', name: 'Bufala', stock: 30, preparation: 'separate' },
];

describe('preparazione: proiezioni pubbliche del catalogo', () => {
  it('proietta le deroghe pizza e conserva una scelta esplicita uguale al default senza riscrivere altre ricette', () => {
    const source = draft(); const original = structuredClone(source);
    const result = materializePizzaMenu(source);
    expect(result.products.find(product => product.id === 'prima')).toMatchObject({ ingredientPreparation: { latte: 'post_cooking', pomodoro: 'in_cooking' } });
    expect(result.products.find(product => product.id === 'seconda')).not.toHaveProperty('ingredientPreparation');
    expect(result.products.find(product => product.id === 'pasta')).toMatchObject({ ingredientPreparation: { pomodoro: 'separate' } });
    expect(source).toEqual(original);
  });
  it('sincronizza inventario preservando deroghe, sorgenti e selezioni incluse', () => {
    const source = materializePizzaMenu(draft()); const before = structuredClone(source);
    const changed = syncPizzaInventory(source, inventory);
    const first = changed.products.find(product => product.id === 'prima')!;
    expect(first).toMatchObject({ ingredientPreparation: { latte: 'post_cooking', pomodoro: 'in_cooking' } });
    expect(first.pizza!.defaultSelections).toEqual(before.products.find(product => product.id === 'prima')!.pizza!.defaultSelections);
    expect(first.priceCents).toBe(700);
    expect(changed.pizzaCatalog!.tastes[0].ingredientPreparation).toEqual({ latte: 'post_cooking', pomodoro: 'in_cooking' });
    expect(changed.products.find(product => product.id === 'seconda')).not.toHaveProperty('ingredientPreparation');
    expect(source).toEqual(before);
    expect(inventory[2].preparation).toBe('separate');
  });
});
