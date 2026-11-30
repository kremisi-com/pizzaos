import type { IndividualIngredient, IndividualOption, IndividualProduct } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { MenuPriceField, MenuRecipeFields } from "./catalog-form-fields";
import styles from "./operational-catalog.module.css";

export function MenuOptionForm({ option, ingredients, baseRecipe, onChange, onRemove }: {
  option: IndividualOption;
  ingredients: readonly IndividualIngredient[];
  baseRecipe: IndividualProduct["ingredients"];
  onChange: (change: Partial<IndividualOption>) => void;
  onRemove?: () => void;
}) {
  const removable = ingredients.filter(ingredient => Object.hasOwn(baseRecipe, ingredient.id));
  return <fieldset className={styles.inner}>
    <legend>{option.name || "Nuova scelta"}</legend>
    <div className={styles.formGrid}>
      <label>Nome scelta<input value={option.name} required maxLength={200} onChange={event => onChange({ name: event.target.value })} /></label>
      <MenuPriceField label="Supplemento in euro" cents={option.priceCents} onChange={priceCents => onChange({ priceCents })} />
    </div>
    <label>Descrizione scelta<textarea value={option.description ?? ""} maxLength={1000}
      onChange={event => onChange({ description: event.target.value || undefined })} /></label>
    <MenuRecipeFields label="Ingredienti aggiunti" recipe={option.ingredients} ingredients={ingredients}
      onChange={recipe => onChange({ ingredients: recipe })} />
    {removable.length > 0 && <fieldset className={styles.inner}>
      <legend>Ingredienti della ricetta da rimuovere</legend>
      <div className={styles.checkGrid}>
        {removable.map(ingredient => <label key={ingredient.id} className={styles.check}>
          <input type="checkbox" checked={option.removesIngredientIds?.includes(ingredient.id) ?? false} onChange={event => {
            const remaining = option.removesIngredientIds?.filter(id => id !== ingredient.id) ?? [];
            onChange({ removesIngredientIds: event.target.checked ? [...remaining, ingredient.id] : remaining });
          }} />
          {ingredient.name}
        </label>)}
      </div>
    </fieldset>}
    {onRemove && <div><Button type="button" variant="ghost" onClick={onRemove}>Rimuovi scelta</Button></div>}
  </fieldset>;
}
