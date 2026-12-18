"use client";

import { OrderNoteLabel, OrderNoteTextarea } from "@pizzaos/ui";
import { mealDoughOptions, mealIncludedDoughOptionId, mealRemovableIngredientIds, menuAllergenKey, productType } from "@pizzaos/domain";
import type { IndividualProduct, IndividualStore, MealSelection } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mealChoicePreview } from "../meal-choice-model";
import { CollapsibleSection } from "./collapsible-section";
import { PizzaFoodDetails } from "./pizza-food-details";
import { ProductDetailCover } from "./product-detail-cover";
import styles from "./product-detail-screen.module.css";
import live from "./live-pizza-editor.module.css";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

export function MealChoiceDialog({ store, menu, initialSelection, disabled, avoid, onClose, onSave }: {
  store: IndividualStore; menu: IndividualProduct; initialSelection: MealSelection;
  disabled: boolean; avoid: string[]; onClose: () => void; onSave: (selection: MealSelection) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState(() => ({ selection: structuredClone(initialSelection), recovered: false }));
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  const [doughOpen, setDoughOpen] = useState<boolean | null>(null);
  const product = store.products.find(item => item.id === initialSelection.productId);
  // Preserve the title if the product disappears while its sheet is open.
  const [initialName] = useState(() => product?.name ?? "");
  const step = menu.meal?.steps.find(item => item.id === initialSelection.stepId);
  const alternative = step?.alternatives.find(item => item.productId === initialSelection.productId);
  const removable = product ? mealRemovableIngredientIds(product) : [];
  const selection = { ...draft.selection, removedIngredientIds: product
    ? draft.selection.removedIngredientIds.filter(id => removable.includes(id)) : draft.selection.removedIngredientIds };
  const corrected = selection.removedIngredientIds.length !== draft.selection.removedIngredientIds.length;
  if (corrected) setDraft({ selection, recovered: true });
  const doughs = product ? mealDoughOptions(product) : [];
  const selectedDoughId = selection.doughOptionId ?? (product ? mealIncludedDoughOptionId(product) : undefined);
  const selectedDough = doughs.find(option => option.optionId === selectedDoughId);
  const needsDough = Boolean(product && (productType(product) === "pizza" || Boolean(product.sandwich)) && (!selectedDough || !selectedDough.available));
  const showDough = doughs.filter(option => option.available).length > 1 || needsDough;
  const preview = mealChoicePreview(menu, selection, store.products);
  const orderingDisabled = disabled || !store.acceptingOrders;
  const canSave = !orderingDisabled && Boolean(product && alternative) && preview.valid;
  const adjustment = (alternative?.priceCents ?? 0) + preview.unitCents;
  const variation = adjustment === 0 ? "" : `${adjustment > 0 ? "+" : "−"}${euro.format(Math.abs(adjustment) / 100)}`;
  const relevant = [...new Set([...preview.composition.contains, ...preview.composition.mayContain])]
    .filter(label => avoid.some(value => menuAllergenKey(label) === menuAllergenKey(value)));

  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    panel?.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      panel?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(<dialog ref={dialog} className={live.dialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={`${styles.screen} ${live.scrollContent}`}>
      <ProductDetailCover storeId={store.id} imageId={product?.imageId}>
        <section className={`${styles.hero} ${live.compactHero}`}>
          <div className={styles.heroTopRow}>
            <button type="button" className={`${styles.backButton} ${live.back}`} onClick={onClose} aria-label="Chiudi personalizzazione"><span aria-hidden="true">←</span> Menu</button>
          </div>
          <div className={styles.titleWrapper}><h1 id={title} className={styles.heroTitle}>{product?.name ?? initialName}</h1></div>
          <p className={styles.heroDescription}>{product?.description}</p>
          {variation && <div className={styles.heroMeta}><span className={styles.heroPrice}>{variation}</span></div>}
          <PizzaFoodDetails productName={product?.name ?? initialName} composition={preview.composition} emptyMessage="" />
        </section>
      </ProductDetailCover>
      {(draft.recovered || corrected) && <p className={`${live.feedback} ${live.status}`} role="status">Alcune scelte del Menu non sono più disponibili e sono state rimosse. Controlla le fasi e il prezzo prima di confermare la modifica.</p>}
      {!preview.valid && <p className={`${live.feedback} ${live.status}`} role="status">{needsDough
        ? "Scegli un impasto disponibile e controlla il supplemento prima di confermare."
        : "Questa scelta non è più disponibile. Controlla il prodotto selezionato."}</p>}
      {relevant.length > 0 && <p className={`${live.feedback} ${live.status}`} role="status">Da verificare per le tue preferenze: {relevant.join(", ")}.</p>}
      {showDough && <div className={`${styles.customizationArea} ${live.compactSections}`}>
        <CollapsibleSection icon="🫓" title="Impasto" currentValue={selectedDough?.name ?? "Scegli una voce"}
          delta={selectedDough?.priceCents ?? 0} isOpen={doughOpen ?? needsDough} onToggle={() => setDoughOpen(current => !(current ?? needsDough))}>
          <div className={styles.optionList} role="radiogroup" aria-label="Scelta impasto">
            {doughs.map(option => {
              const chosen = selectedDoughId === option.optionId;
              return <label key={option.optionId} className={`${live.optionControl} ${styles.optionRow} ${chosen ? styles.optionRowActive : ""}`}>
                <input className={styles.hiddenInput} type="radio" name={`${title}-dough`} checked={chosen}
                  disabled={orderingDisabled || !menu.available || !product?.available || !alternative || !option.available}
                  onChange={() => setDraft(current => ({ ...current, selection: { ...current.selection, doughOptionId: option.optionId } }))} />
                <span className={styles.optionInfo}><span className={styles.optionTitle}>{option.name}</span>
                  {!option.available && <span className={styles.optionDescription}>Non disponibile</span>}</span>
                <span className={styles.optionRight}><span className={styles.optionDelta}>{option.priceCents > 0 ? `+${euro.format(option.priceCents / 100)}` : ""}</span>
                  <span className={`${styles.radioCircle} ${chosen ? styles.radioCircleActive : ""}`} aria-hidden="true" /></span>
              </label>;
            })}
          </div>
        </CollapsibleSection>
      </div>}
      {removable.length > 0 && <div className={styles.customizationArea}>
        <CollapsibleSection icon="🧀" title="Ingredienti" currentValue={selection.removedIngredientIds.length
          ? selection.removedIngredientIds.map(id => `Senza ${product?.foodIngredients?.find(item => item.id === id)?.name ?? id}`).join(", ")
          : "Ricetta originale"} delta={0} isOpen={ingredientsOpen} onToggle={() => setIngredientsOpen(current => !current)}>
          <div className={styles.ingredientList}>
            {removable.map(id => {
              const name = product?.foodIngredients?.find(item => item.id === id)?.name ?? id;
              const included = !selection.removedIngredientIds.includes(id);
              return <div key={id} className={`${styles.ingredientRow} ${live.ingredientRow}`}>
                <div className={styles.ingredientInfo}><h3 className={styles.ingredientName}>{name}</h3></div>
                <button type="button" className={`${styles.ingredientToggle} ${included ? styles.ingredientToggleActive : ""}`}
                  aria-label={`${name} ${included ? "incluso" : "escluso"}`} aria-pressed={included}
                  disabled={orderingDisabled || !menu.available || !product?.available || !alternative}
                  onClick={() => setDraft(current => ({ ...current, selection: { ...current.selection, removedIngredientIds: included
                    ? [...current.selection.removedIngredientIds, id] : current.selection.removedIngredientIds.filter(value => value !== id) } }))}>
                  <span className={styles.ingredientToggleIndicator} aria-hidden="true" />
                  <span className={styles.ingredientToggleLabel}>{included ? "Incluso" : "Escluso"}</span>
                </button>
              </div>;
            })}
          </div>
        </CollapsibleSection>
      </div>}
      <section className={styles.noteSection}>
        <OrderNoteLabel className={styles.noteField}><span className={styles.noteLabel}>Note per la cucina</span>
          <OrderNoteTextarea className={styles.noteTextarea} value={selection.notes} maxLength={1000} rows={4} disabled={orderingDisabled}
            onChange={event => setDraft(current => ({ ...current, selection: { ...current.selection, notes: event.target.value } }))} /></OrderNoteLabel>
      </section>
      <div className={styles.stickyCtaWrapper}>
        <button type="button" className={styles.stickyCtaButton} disabled={!canSave}
          onClick={() => { if (canSave) onSave({ ...selection, notes: selection.notes.trim() }); }}>
          <span className={styles.ctaLabel}>{productType(menu) === "box" ? "Aggiungi alla box" : "Aggiungi al menu"}</span>
        </button>
      </div>
    </div>
  </dialog>, document.body);
}
