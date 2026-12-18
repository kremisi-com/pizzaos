"use client";

import { OrderNoteLabel, OrderNoteTextarea } from "@pizzaos/ui";
import { catalogStepRules, isCatalogAlternative, mealChoiceAvailable, mealRemovableIngredientIds, menuAllergenKey, resolveMealComposition } from "@pizzaos/domain";
import type { IndividualLine, IndividualProduct, IndividualStore, MealSelection } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mealChoicePreview, newMealSelection } from "../meal-choice-model";
import { CollapsibleSection } from "./collapsible-section";
import { MealChoiceDialog } from "./meal-choice-dialog";
import { PizzaFoodDetails } from "./pizza-food-details";
import { ProductPairings } from "./product-pairings";
import { ProductDetailCover } from "./product-detail-cover";
import styles from "./product-detail-screen.module.css";
import live from "./live-pizza-editor.module.css";
import box from "./box-configuration-dialog.module.css";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const money = (cents: number) => euro.format(cents / 100);
const delta = (cents: number) => cents === 0 ? "" : `${cents > 0 ? "+" : "−"}${money(Math.abs(cents))}`;
const sameChoice = (left: MealSelection, right: MealSelection) => left.stepId === right.stepId && left.productId === right.productId;

export function BoxConfigurationDialog({ store, product, line, quantity = 1, disabled, avoid, onClose, onSave, edit, onChoosePairing, unitPrice }: {
  store: IndividualStore; product: IndividualProduct; line?: IndividualLine; quantity?: number; disabled: boolean;
  avoid: string[]; onClose: () => void; onSave: (line: IndividualLine) => void; edit?: boolean;
  onChoosePairing?: (product: IndividualProduct) => void;
  unitPrice?: (originalUnitCents: number) => number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState(() => ({ selections: structuredClone(line?.mealSelections ?? []), recovered: Boolean(line?.optionIds.length || line?.selections?.length) }));
  const [notes, setNotes] = useState(line?.notes ?? "");
  const [openStepId, setOpenStepId] = useState<string | null>(() => product.meal?.steps[0]?.id ?? null);
  const [pending, setPending] = useState<MealSelection | null>(null);
  const steps = product.meal?.steps ?? [];
  const choices = draft.selections.flatMap(choice => {
    const child = store.products.find(item => item.id === choice.productId);
    if (!child || !child.available || !isCatalogAlternative(child)
      || !steps.some(step => step.id === choice.stepId && step.alternatives.some(item => item.productId === choice.productId))) return [];
    return [{ ...choice, quantity: choice.quantity ?? 1,
      removedIngredientIds: choice.removedIngredientIds.filter(id => mealRemovableIngredientIds(child).includes(id)) }];
  });
  const identity = (items: MealSelection[]) => JSON.stringify(items.map(choice =>
    [choice.stepId, choice.productId, choice.quantity ?? 1, choice.removedIngredientIds, choice.notes, choice.doughOptionId]));
  const recoveryNeeded = identity(choices) !== identity(draft.selections);
  if (recoveryNeeded) setDraft({ selections: choices, recovered: true });
  const recovered = draft.recovered || recoveryNeeded;
  const preview = resolveMealComposition(product, choices, store.products);
  const displayUnitCents = unitPrice?.(preview.unitCents) ?? preview.unitCents;
  const orderingDisabled = disabled || !store.acceptingOrders || !product.available || product.standaloneAvailable === false;
  const count = line?.quantity ?? quantity;
  const canSave = !orderingDisabled && preview.valid;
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

  function changeQuantity(stepId: string, productId: string, units: number) {
    if (orderingDisabled) return;
    const child = store.products.find(item => item.id === productId);
    if (!child) return;
    const key = newMealSelection(stepId, child);
    setDraft(current => {
      const previous = current.selections.find(item => sameChoice(item, key));
      const remaining = current.selections.filter(item => !sameChoice(item, key));
      return { ...current, selections: units > 0 ? [...remaining, { ...previous ?? key, quantity: units }] : remaining };
    });
  }

  function save() {
    if (!canSave) return;
    onSave({ kind: "product", productId: product.id, quantity: count, optionIds: [], notes: notes.trim(),
      mealSelections: steps.flatMap(step => choices.filter(choice => choice.stepId === step.id)) });
    onClose();
  }

  if (typeof document === "undefined") return null;
  const action = recovered ? "Conferma modifica" : edit ? "Aggiorna scelta" : "Aggiungi al carrello";
  return <>{createPortal(<dialog ref={dialog} className={`${live.dialog} ${box.dialog}`} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={`${live.scrollContent} ${box.scrollContent}`}><div className={`${styles.screen} ${box.screen}`}>
      <ProductDetailCover storeId={store.id} imageId={product.imageId}>
        <section className={`${styles.hero} ${live.compactHero}`}>
          <div className={styles.heroTopRow}><button type="button" className={`${styles.backButton} ${live.back}`} onClick={onClose}
            aria-label="Chiudi personalizzazione"><span aria-hidden="true">←</span> Menu</button></div>
          <div className={styles.titleWrapper}><h1 id={title} className={styles.heroTitle}>{product.name}</h1></div>
          <p className={styles.heroDescription}>{product.description}</p>
          <div className={styles.heroMeta}><span className={styles.heroPrice}>{money(displayUnitCents)}</span></div>
          <PizzaFoodDetails productName={product.name} composition={preview.composition} emptyMessage="" />
        </section>
      </ProductDetailCover>
      {recovered && <p className={`${live.feedback} ${live.status}`} role="status">Alcune scelte della box non sono più disponibili e sono state rimosse. Controlla le quantità e il prezzo prima di confermare la modifica.</p>}
      {relevant.length > 0 && <p className={`${live.feedback} ${live.status}`} role="status">Da verificare per le tue preferenze: {relevant.join(", ")}.</p>}
      {Boolean(product.meal?.included?.length) && <section className={box.included} aria-label="Sempre incluso nella box">
        <h2>Sempre incluso nella box</h2>
        {product.meal?.included?.map(item => {
          const child = store.products.find(value => value.id === item.productId);
          return <p key={item.productId}>{child?.name ?? "Prodotto non più disponibile"}{child?.available === false && " · Non disponibile"}</p>;
        })}
      </section>}
      <div className={styles.customizationArea}>
        {steps.map(step => {
          const rules = catalogStepRules(product, step);
          const selected = choices.filter(choice => choice.stepId === step.id);
          const units = selected.reduce((sum, choice) => sum + (choice.quantity ?? 1), 0);
          const rule = rules.min === rules.max ? `Scegli ${rules.min}` : rules.min === 0 ? `Fino a ${rules.max}` : `Da ${rules.min} a ${rules.max}`;
          const adjustment = selected.reduce((sum, choice) => sum + (choice.quantity ?? 1)
            * ((step.alternatives.find(item => item.productId === choice.productId)?.priceCents ?? 0) + mealChoicePreview(product, choice, store.products).unitCents), 0);
          return <CollapsibleSection key={step.id} icon="📦" title={step.name} currentValue={`${units} / ${rules.max} · ${rule}`}
            delta={adjustment} isOpen={openStepId === step.id} onToggle={() => setOpenStepId(current => current === step.id ? null : step.id)}>
            <fieldset className={box.group} aria-label={step.name}>
              <legend className={box.rule}>{rule}{rules.allowRepeat ? " · Puoi ripetere le scelte" : " · Scelte diverse"}</legend>
              {step.alternatives.map(alternative => {
                const child = store.products.find(item => item.id === alternative.productId);
                if (!child) return null;
                const choice = selected.find(item => item.productId === child.id);
                const amount = choice?.quantity ?? (choice ? 1 : 0);
                const available = mealChoiceAvailable(product, { stepId: step.id, productId: child.id, removedIngredientIds: [], notes: "" }, store.products);
                const childPreview = choice ? mealChoicePreview(product, choice, store.products) : undefined;
                const dough = childPreview?.composition.mealSteps?.[0]?.composition.choices.find(item => child.groups?.some(group => group.kind === "dough" && group.optionIds.includes(item.optionId)));
                return <div className={box.alternative} key={child.id}>
                  <div className={box.row}>
                    <div className={box.name}><strong>{child.name}</strong>{delta(alternative.priceCents) && <span>{delta(alternative.priceCents)} per unità</span>}
                      {!available && <span>Non disponibile</span>}</div>
                    {rules.allowRepeat ? <div className={box.counter}>
                      <button type="button" aria-label={`Diminuisci ${child.name}`} disabled={orderingDisabled || amount === 0}
                        onClick={() => changeQuantity(step.id, child.id, amount - 1)}>−</button>
                      <output aria-label={`Quantità ${child.name}`}>{amount}</output>
                      <button type="button" aria-label={`Aumenta ${child.name}`} disabled={orderingDisabled || !available || units >= rules.max || amount >= 100}
                        onClick={() => changeQuantity(step.id, child.id, amount + 1)}>+</button>
                    </div> : <label className={box.check}><input type="checkbox" aria-label={child.name} checked={amount > 0}
                      disabled={orderingDisabled || !available && !choice || !choice && units >= rules.max}
                      onChange={event => changeQuantity(step.id, child.id, event.target.checked ? 1 : 0)} /><span>{amount ? "Incluso" : "Aggiungi"}</span></label>}
                  </div>
                  {choice && <>
                    <button type="button" className={box.personalize} disabled={orderingDisabled}
                      aria-label={`Personalizza Scelta: ${step.name} — ${child.name}`} onClick={() => setPending(structuredClone(choice))}>Personalizza Scelta</button>
                    {dough && <p className={box.detail}>Impasto: {dough.name}{dough.subtotalCents > 0 ? ` (${delta(dough.subtotalCents)} per unità)` : ""}</p>}
                    {!childPreview?.valid && <p className={live.status}>Controlla l’impasto e le scelte del prodotto.</p>}
                    {choice.removedIngredientIds.length > 0 && <p className={box.detail}>{choice.removedIngredientIds.map(id => `Senza ${child.foodIngredients?.find(item => item.id === id)?.name ?? id}`).join(", ")}</p>}
                    {choice.notes && <p className={box.detail}>Note cucina: {choice.notes}</p>}
                  </>}
                </div>;
              })}
            </fieldset>
          </CollapsibleSection>;
        })}
        {!product.meal && <p className={live.feedback}>Questa box deve essere riconfigurata dal ristorante.</p>}
      </div>
      <ProductPairings store={store} product={product} disabled={orderingDisabled} onChoose={onChoosePairing} />
      <section className={styles.noteSection} aria-labelledby={`${title}-notes`}>
        <h2 id={`${title}-notes`} className={styles.noteTitle}>Note per la cucina</h2>
        <OrderNoteLabel className={styles.noteField}><span className={styles.noteLabel}>Messaggio opzionale</span>
          <OrderNoteTextarea className={styles.noteTextarea} value={notes} maxLength={500} rows={4} disabled={orderingDisabled}
            onChange={event => setNotes(event.target.value)} /></OrderNoteLabel>
      </section>
    </div></div>
      <div className={`${styles.stickyCtaWrapper} ${box.cta}`} aria-live="polite">
        <button type="button" className={styles.stickyCtaButton} disabled={!canSave} onClick={save}
          aria-label={recovered ? action : `${money(displayUnitCents * count)} – ${action}`}>
          <span className={styles.ctaPrice} data-testid="customization-total-value">{money(displayUnitCents * count)}</span>
          <span className={styles.ctaDot}>·</span><span className={styles.ctaLabel}>{action}</span>
        </button>
      </div>
  </dialog>, document.body)}
    {pending && <MealChoiceDialog store={store} menu={product} initialSelection={pending} disabled={orderingDisabled} avoid={avoid}
      onClose={() => setPending(null)} onSave={selection => {
        if (orderingDisabled || !mealChoicePreview(product, selection, store.products).valid) return;
        setDraft(current => ({ ...current, selections: current.selections.map(choice => sameChoice(choice, selection) ? selection : choice) }));
        setPending(null);
      }} />}
  </>;
}
