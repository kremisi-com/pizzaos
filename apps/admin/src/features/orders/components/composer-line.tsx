import { OrderNoteLabel, OrderNoteInput } from "@pizzaos/ui";
import {
  catalogStepRules, isCatalogBundle, mealDoughOptions, mealRemovableIngredientIds,
  type IndividualLine, type IndividualProduct, type IndividualStore, type MealSelection
} from "@pizzaos/domain";
import { money } from "./operational-order-details";
import styles from "./order-composer.module.css";

export function newLine(product: IndividualProduct): IndividualLine {
  const kind = product.pizza?.kind;
  return { productId: product.id, quantity: 1, notes: "", optionIds: [],
    ...((product.pizza || product.sandwich) && { selections: product.pizza?.defaultSelections ?? product.sandwich?.defaultSelections }),
    ...(kind && { kind: kind === "taste" ? "pizza_taste" : "pizza_formula" }),
    ...(isCatalogBundle(product) && { mealSelections: [] }) };
}

type Props = { product: IndividualProduct; store: IndividualStore; line: IndividualLine; update: (next: IndividualLine) => void };

function BundleOptions({ product, store, line, update }: Props) {
  const selected = line.mealSelections ?? [];
  function replace(index: number, patch: Partial<MealSelection>) {
    update({ ...line, mealSelections: selected.map((item, i) => i === index ? { ...item, ...patch } : item) });
  }
  return <>{product.meal?.steps.map(step => {
    const { min, max, allowRepeat } = catalogStepRules(product, step);
    const chosen = selected.filter(item => item.stepId === step.id);
    return <div key={step.id}>
      <strong>{step.name} ({min === max ? min : min + "–" + max})</strong>
      {step.alternatives.map(option => {
        const child = store.products.find(item => item.id === option.productId);
        if (!child) return null;
        const active = chosen.some(item => item.productId === child.id);
        const disabled = !child.available || child.soldOut || (max > 1 && (chosen.length >= max || (active && !allowRepeat)));
        return <button key={child.id} type="button" disabled={disabled} aria-pressed={active} onClick={() => {
          const rest = max === 1 ? selected.filter(item => item.stepId !== step.id) : selected;
          update({ ...line, mealSelections: [...rest, { stepId: step.id, productId: child.id, removedIngredientIds: [], notes: "" }] });
        }}>{child.name} {option.priceCents !== 0 && money(option.priceCents)}</button>;
      })}
      {chosen.map(choice => {
        const i = selected.indexOf(choice);
        const child = store.products.find(item => item.id === choice.productId);
        if (!child) return null;
        const doughs = mealDoughOptions(child);
        return <div key={i}>
          <div className={styles.row}><strong>{child.name}</strong>
            <button type="button" onClick={() => update({ ...line, mealSelections: selected.filter(item => item !== choice) })}>Rimuovi</button>
          </div>
          {doughs.length > 0 && <label>Impasto<select value={choice.doughOptionId ?? ""} onChange={event => replace(i, { doughOptionId: event.target.value || undefined })}>
            <option value="">—</option>
            {doughs.map(d => <option key={d.optionId} value={d.optionId} disabled={!d.available}>{d.name} {money(d.priceCents)}</option>)}
          </select></label>}
          {mealRemovableIngredientIds(child).map(id => {
            const name = store.ingredients.find(item => item.id === id)?.name ?? child.foodIngredients?.find(item => item.id === id)?.name;
            if (!name) return null;
            const removed = choice.removedIngredientIds;
            return <label key={id}><input type="checkbox" checked={removed.includes(id)}
              onChange={event => replace(i, { removedIngredientIds: event.target.checked ? [...removed, id] : removed.filter(value => value !== id) })} /> Senza {name}</label>;
          })}
          <OrderNoteLabel>Note<OrderNoteInput value={choice.notes} onChange={event => replace(i, { notes: event.target.value })} /></OrderNoteLabel>
        </div>;
      })}
    </div>;
  })}</>;
}

function Options({ product, store, line, update }: Props) {
  const current = line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 }));
  const groups = product.groups ?? [{ name: "", id: "", allowRepeat: false, kind: "selection", max: product.options.length, min: 0, optionIds: product.options.map(o => o.id) }];
  return <>{groups.map(group => <div key={group.id}>
    <strong>{group.name} {group.min > 0 && "*"}</strong>
    {group.optionIds.map(id => {
      const option = product.options.find(o => o.id === id);
      if (!option) return null;
      const count = current.find(c => c.optionId === id)?.quantity ?? 0;
      const repeat = group.allowRepeat && group.kind !== "extras";
      const inGroup = current.filter(item => group.optionIds.includes(item.optionId)).reduce((sum, item) => sum + item.quantity, 0);
      function set(quantity: number) {
        const next = current.filter(item => item.optionId !== id && !(group.max === 1 && group.optionIds.includes(item.optionId)));
        if (quantity > 0) next.push({ optionId: id, quantity });
        update(store.menu || product.groups ? { ...line, selections: next } : { ...line, optionIds: next.map(item => item.optionId) });
      }
      return <span key={id}>
        {repeat && count > 0 && <button type="button" onClick={() => set(count - 1)}>−</button>}
        <button type="button" aria-pressed={count > 0} disabled={(!count && option.available === false) || (group.max > 1 && inGroup >= group.max && (!count || repeat))}
          onClick={() => set(repeat ? count + 1 : count ? 0 : 1)}>
          {count > 1 && count + " × "}{option.name} {option.priceCents !== 0 && money(option.priceCents)}
        </button>
      </span>;
    })}
  </div>)}</>;
}

export function ComposerLine(props: Props & { remove: () => void; price?: number }) {
  const { product, line, update, remove, price } = props;
  return <article>
    <div className={styles.row}>
      <strong>{product.name}</strong>
      {price !== undefined && <span>{money(price * line.quantity)}</span>}
      <button type="button" disabled={line.quantity <= 1} onClick={() => update({ ...line, quantity: line.quantity - 1 })}>−</button>
      <span>{line.quantity}</span>
      <button type="button" disabled={line.quantity >= 100} onClick={() => update({ ...line, quantity: line.quantity + 1 })}>+</button>
      <button type="button" onClick={remove}>Rimuovi</button>
    </div>
    {isCatalogBundle(product) ? <BundleOptions {...props} /> : <Options {...props} />}
    <OrderNoteLabel>Note<OrderNoteInput value={line.notes} onChange={event => update({ ...line, notes: event.target.value })} /></OrderNoteLabel>
  </article>;
}