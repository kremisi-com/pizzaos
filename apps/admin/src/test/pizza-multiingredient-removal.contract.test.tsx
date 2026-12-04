import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { materializePizzaMenu, type MenuDraft, type PizzaTaste } from '@pizzaos/domain';
import { PizzaTastePanel } from '../features/catalog/components/menu-pizza-panels';

afterEach(cleanup);
function initial(): MenuDraft {
  const component = (id: string) => ({ id, name: id, description: '', priceCents: 0, available: true, ingredients: {} });
  const taste: PizzaTaste = { id: 'prima', name: 'Prima', description: '', priceCents: 700, available: true,
    standardDoughId: 'classico', standardBaseId: 'bianca', standardFormatId: 'tonda',
    doughIds: ['classico'], baseIds: ['bianca'], formatIds: ['tonda'], toppingIds: ['composto'], includedToppingIds: ['composto'],
    ingredientPreparation: { bufala: 'post_cooking', pesto: 'separate' } };
  return materializePizzaMenu({ id: 'menu', name: 'Menu', products: [], sections: [{ id: 'pizze', name: 'Pizze', productIds: ['prima', 'seconda'] }],
    pizzaCatalog: { doughs: [component('classico')], bases: [component('bianca')], formats: [component('tonda')],
      toppings: [{ ...component('composto'), category: 'Ingredienti', ingredients: { bufala: 2, pesto: null } }], formulas: [],
      tastes: [taste, { ...structuredClone(taste), id: 'seconda', name: 'Seconda', ingredientPreparation: { bufala: 'separate', pesto: 'post_cooking' } }] } });
}
function Panel({ original }: { original: MenuDraft }) {
  const [draft, setDraft] = useState(original);
  return <><PizzaTastePanel storeId="sede" draft={draft} taste={draft.pizzaCatalog!.tastes[0]}
    ingredients={[{ id: 'bufala', name: 'Bufala', stock: 10 }, { id: 'pesto', name: 'Pesto', stock: null }]}
    onChange={setDraft} onUpload={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} />
    <output aria-label="Bozza corrente">{JSON.stringify(draft)}</output></>;
}
const current = () => JSON.parse(screen.getByLabelText('Bozza corrente').textContent!) as MenuDraft;
function expectOnlyBufalaRemoved(before: MenuDraft) {
  const after = current();
  expect(after.products.find(item => item.id === 'prima')!.ingredients).toEqual({ pesto: null });
  expect(after.pizzaCatalog!.tastes[0].ingredientPreparation).toEqual({ pesto: 'separate' });
  expect(after.pizzaCatalog!.tastes[1]).toEqual(before.pizzaCatalog!.tastes[1]);
  expect(after.products.find(item => item.id === 'seconda')).toEqual(before.products.find(item => item.id === 'seconda'));
  expect(after.pizzaCatalog!.toppings.find(item => item.id === 'composto')).toEqual(before.pizzaCatalog!.toppings[0]);
  expect(after.products.find(item => item.id === 'prima')!.priceCents).toBe(700);
  expect(screen.getByRole('button', { name: 'Preparazione di Pesto' })).toBeVisible();
}

describe('rimozione individuale da un topping condiviso con più ingredienti', () => {
  it('la X Bufala conserva Pesto con dose null e la sua preparazione senza modificare la seconda pizza', () => {
    const before = initial(); render(<Panel original={structuredClone(before)} />);
    fireEvent.click(screen.getByRole('button', { name: /Rimuovi Bufala/ }));
    expectOnlyBufalaRemoved(before);
  });
  it('la checkbox Bufala è selezionata e rimuove soltanto Bufala quando deselezionata', () => {
    const before = initial(); render(<Panel original={structuredClone(before)} />);
    fireEvent.click(screen.getByRole('button', { name: /Seleziona ingredienti/ }));
    const checkbox = screen.getByRole('checkbox', { name: 'Bufala' });
    expect(checkbox).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Pesto' })).toBeChecked();
    fireEvent.click(checkbox);
    expectOnlyBufalaRemoved(before);
  });
});
