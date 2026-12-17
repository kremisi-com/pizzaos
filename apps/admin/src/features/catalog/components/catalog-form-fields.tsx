import { DoseField } from "../../dose-field";
import { MENU_ALLERGENS, menuAllergenKey } from "@pizzaos/domain";
import type { IndividualIngredient, IngredientPreparation, MenuFoodInformation } from "@pizzaos/domain";
import { IngredientPreparationChip } from "./ingredient-preparation";
import { Button } from "@pizzaos/ui";
import { useId, useRef, useState, type ReactNode } from "react";
import styles from "./operational-catalog.module.css";

export function MenuRecipeFields({ label, ingredients, recipe, onChange, singleUnit = false, help, children, preparation, onPreparationChange }: {
  label: string;
  ingredients: readonly IndividualIngredient[];
  recipe: Record<string, number | null>;
  onChange: (recipe: Record<string, number | null>) => void;
  children?: ReactNode;
  singleUnit?: boolean;
  help?: string;
  preparation?: Record<string, IngredientPreparation>;
  onPreparationChange?: (preparation: Record<string, IngredientPreparation>) => void;
}) {
  const [open, setOpen] = useState(false);
  const ingredientTrigger = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState("");
  const selected = new Set(Object.keys(recipe));
  const remaining = ingredients.filter(ingredient => !selected.has(ingredient.id));

  function removeIngredient(id: string) {
    const next = { ...recipe };
    delete next[id];
    onChange(next);
  }

  function toggle(id: string, checked: boolean) {
    const next = Object.fromEntries(Object.entries(recipe).filter(([key]) => key !== id));
    if (checked) next[id] = 1;
    onChange(next);
  }

  if (singleUnit) {
    const names = new Map(ingredients.map(ingredient => [ingredient.id, ingredient.name]));
    const matching = ingredients.filter(ingredient => ingredient.name.toLocaleLowerCase("it-IT").includes(search.toLocaleLowerCase("it-IT")));
    return <fieldset className={styles.inner}>
      <legend>{label}</legend>
      {children}
      <div className={styles.ingredientSelect} onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          ingredientTrigger.current?.focus();
        }
      }}>
        <button ref={ingredientTrigger} type="button" className={styles.selectTrigger} aria-label={`Seleziona ingredienti per ${label}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>
          <span>{selected.size ? [...selected].map(id => names.get(id) || "Ingrediente da verificare").join(", ") : "Scegli gli ingredienti"}</span><span aria-hidden="true">⌄</span>
        </button>
        {help && <p className={styles.small}>{help}</p>}
        <div className={styles.chips}>{[...selected].map(id => {
          const name = names.get(id) || "Ingrediente da verificare";
          return onPreparationChange ? <IngredientPreparationChip key={id} name={name}
            value={preparation?.[id] ?? ingredients.find(item => item.id === id)?.preparation ?? "in_cooking"}
            onChange={value => onPreparationChange({ ...preparation, [id]: value })}
            removeLabel={`Rimuovi ${name} da ${label}`} onRemove={() => toggle(id, false)} />
            : <button type="button" key={id} aria-label={`Rimuovi ${name} da ${label}`} onClick={() => toggle(id, false)}>{name} ×</button>;
        })}</div>
        {Object.entries(recipe).map(([id, value]) => <div key={id} className={styles.row}>
          <DoseField label={`Unità di ${names.get(id) ?? id}`} unit={ingredients.find(item => item.id === id)?.unit}
            value={value} onChange={dose => onChange({ ...recipe, [id]: dose })} />
        </div>)}
        {open && <div className={styles.ingredientOptions}>
          <label>Cerca ingrediente in {label}<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          {matching.map(ingredient => <label key={ingredient.id} className={styles.check}>
            <input type="checkbox" checked={selected.has(ingredient.id)} onChange={event => toggle(ingredient.id, event.target.checked)} />{ingredient.name || "Senza nome"}
          </label>)}
          {!ingredients.length ? <p>Aggiungi prima gli ingredienti in Magazzino.</p> : !matching.length && <p>Nessun ingrediente corrisponde alla ricerca.</p>}
          <Button type="button" variant="ghost" onClick={() => { setOpen(false); ingredientTrigger.current?.focus(); }}>Chiudi ingredienti</Button>
        </div>}
      </div>
    </fieldset>;
  }

  return <fieldset className={styles.inner}>
    <legend>{label}</legend>
    {children}
    {Object.entries(recipe).map(([id, units]) => {
      const name = ingredients.find(ingredient => ingredient.id === id)?.name || "Ingrediente da verificare";
      return <div className={styles.row} key={id}>
        <DoseField label={`Unità di ${name}`} unit={ingredients.find(item => item.id === id)?.unit} value={units}
          onChange={value => onChange({ ...recipe, [id]: value })} />
        <Button type="button" variant="secondary" aria-label={`Rimuovi ${name} da ${label}`} onClick={() => removeIngredient(id)}>Rimuovi</Button>
      </div>;
    })}
    {ingredients.length > 0 ? <label>Aggiungi ingrediente a {label}
      <select value="" disabled={remaining.length === 0} onChange={event => {
        if (event.target.value) onChange({ ...recipe, [event.target.value]: null });
      }}>
        <option value="">{remaining.length === 0 ? "Tutti gli ingredienti sono già inclusi" : "Scegli dal magazzino"}</option>
        {remaining.map(ingredient => <option key={ingredient.id} value={ingredient.id}>{ingredient.name || "Senza nome"}</option>)}
      </select>
    </label> : <p>Aggiungi prima gli ingredienti in Magazzino.</p>}
  </fieldset>;
}

function AllergenSelect({ title, allergens, selected, onChange }: {
  title: string;
  allergens: readonly string[];
  selected: readonly string[];
  onChange: (values: string[]) => void;
}) {
  const labelId = useId();
  const has = (value: string) => selected.some(item => menuAllergenKey(item) === menuAllergenKey(value));
  function toggle(value: string) {
    const remaining = selected.filter(item => menuAllergenKey(item) !== menuAllergenKey(value));
    onChange(has(value) ? remaining : [...remaining, value]);
  }
  return <div className={styles.allergenGroup} role="group" aria-labelledby={labelId}>
    <span id={labelId} className={styles.fieldLabel}>{title}</span>
    <div className={styles.allergenOptions}>
      {allergens.map(value => <button type="button" key={menuAllergenKey(value)}
        className={styles.allergenToggle} aria-pressed={has(value)} onClick={() => toggle(value)}>
        {has(value) && <span aria-hidden="true">✓</span>}{value}
      </button>)}
    </div>
  </div>;
}

export function MenuFoodFields({ food, onChange, additional = [] }: {
  additional?: string[];
  food?: MenuFoodInformation;
  onChange: (food: MenuFoodInformation) => void;
}) {
  const declaration = food ?? { contains: [], mayContain: [] };
  const allergens = Array.from(new Map([
    ...MENU_ALLERGENS,
    ...additional,
    ...declaration.contains,
    ...declaration.mayContain
  ].map(value => [menuAllergenKey(value), value])).values());

  return <details className={styles.food}>
    <summary>Allergeni</summary>
    <div className={styles.foodGrid}>
      {([["contains", "Contiene"], ["mayContain", "Può contenere"]] as const).map(([key, title]) =>
        <AllergenSelect key={key} title={title} allergens={allergens} selected={declaration[key]} onChange={selected => {
          const normalized = new Set(selected.map(menuAllergenKey));
          const other = key === "contains" ? "mayContain" : "contains";
          onChange({ ...declaration, [key]: selected, [other]: declaration[other].filter(value => !normalized.has(menuAllergenKey(value))) });
        }} />
      )}
    </div>
  </details>;
}

export function MenuPriceField({ label, cents, onChange, allowNegative = false }: {
  label: string;
  cents: number;
  onChange: (value: number) => void;
  allowNegative?: boolean;
}) {
  return <label>{label}
    <input type="number" min={allowNegative ? undefined : 0} step="0.01" inputMode="decimal" required
      value={cents / 100} onChange={event => onChange(Math.round(Number(event.target.value) * 100))} />
  </label>;
}
