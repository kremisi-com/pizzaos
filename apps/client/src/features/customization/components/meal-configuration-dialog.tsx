"use client";

import { OrderNoteLabel, OrderNoteTextarea } from "@pizzaos/ui";
import { mealChoiceAvailable, mealRemovableIngredientIds, menuAllergenKey, productType, resolveMealComposition } from "@pizzaos/domain";
import type { IndividualLine, IndividualProduct, IndividualStore, MealSelection } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CollapsibleSection } from "./collapsible-section";
import { PizzaFoodDetails } from "./pizza-food-details";
import { ProductPairings } from "./product-pairings";
import { MealChoiceDialog } from "./meal-choice-dialog";
import { mealChoicePreview, newMealSelection } from "../meal-choice-model";
import choiceStyles from "./meal-choice-dialog.module.css";
import { ProductDetailCover } from "./product-detail-cover";
import styles from "./product-detail-screen.module.css";
import live from "./live-pizza-editor.module.css";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const money = (cents: number) => euro.format(cents / 100);
const delta = (cents: number) => cents === 0 ? "" : `${cents > 0 ? "+" : "−"}${money(Math.abs(cents))}`;

function validPhase(product: IndividualProduct, index: number, selection: MealSelection | undefined, products: IndividualProduct[]) {
  const step = product.meal?.steps[index];
  return Boolean(step && selection && step.id === selection.stepId && mealChoicePreview(product, selection, products).valid);
}

function firstInvalidPhase(product: IndividualProduct, selections: MealSelection[], products: IndividualProduct[]) {
  return product.meal?.steps.findIndex((step, index) => !validPhase(product, index, selections.find(item => item.stepId === step.id), products)) ?? -1;
}

export function MealConfigurationDialog({ store, product, line, quantity = 1, disabled, avoid, onClose, onSave, edit, onChoosePairing, unitPrice }: {
  store: IndividualStore; product: IndividualProduct; line?: IndividualLine; quantity?: number; disabled: boolean;
  onChoosePairing?: (product: IndividualProduct) => void;
  unitPrice?: (originalUnitCents: number) => number;
  avoid: string[]; onClose: () => void; onSave: (line: IndividualLine) => void; edit?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const openPhase = useRef<HTMLDivElement>(null);
  const choiceWasOpen = useRef(false);
  const title = useId();
  const [draft, setDraft] = useState(() => ({ selections: structuredClone(line?.mealSelections ?? []), recovered: false }));
  const [openStepId, setOpenStepId] = useState<string | null>(() => {
    const invalid = firstInvalidPhase(product, line?.mealSelections ?? [], store.products);
    return product.meal?.steps[Math.max(0, invalid)]?.id ?? null;
  });
  const [notes, setNotes] = useState(line?.notes ?? "");
  const [pending, setPending] = useState<{ selection: MealSelection } | null>(null);
  const steps = product.meal?.steps ?? [];
  const selections = draft.selections.flatMap(choice => {
    const source = store.products.find(item => item.id === choice.productId);
    if (!source || !source.available || !steps.some(step => step.id === choice.stepId && step.alternatives.some(item => item.productId === choice.productId))) return [];
    return [{ ...choice, removedIngredientIds: choice.removedIngredientIds.filter(id => mealRemovableIngredientIds(source).includes(id)) }];
  });
  const corrected = JSON.stringify(selections) !== JSON.stringify(draft.selections);
  if (corrected) setDraft({ selections, recovered: true });
  const recovered = draft.recovered || corrected;
  const catalog = JSON.stringify({ product, products: store.products });
  const [previousCatalog, setPreviousCatalog] = useState(catalog);
  if (previousCatalog !== catalog) {
    setPreviousCatalog(catalog);
    const invalid = firstInvalidPhase(product, selections, store.products);
    if (invalid >= 0) setOpenStepId(steps[invalid].id);
    else if (!steps.some(step => step.id === openStepId)) setOpenStepId(steps[0]?.id ?? null);
  }
  const preview = resolveMealComposition(product, selections, store.products);
  const displayUnitCents = unitPrice?.(preview.unitCents) ?? preview.unitCents;
  const count = line?.quantity ?? quantity;
  const orderingDisabled = disabled || !store.acceptingOrders || product.standaloneAvailable === false;
  const canSave = !orderingDisabled && product.available && preview.valid;
  const relevant = [...new Set([...preview.composition.contains, ...preview.composition.mayContain])]
    .filter(label => avoid.some(value => menuAllergenKey(label) === menuAllergenKey(value)));
  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    return () => { panel?.close(); if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    if (pending) {
      choiceWasOpen.current = true;
      return;
    }
    if (choiceWasOpen.current) {
      choiceWasOpen.current = false;
      const active = document.activeElement;
      // The child restores its trigger. Fall back to the current phase if catalog recovery removed it.
      if (active instanceof HTMLElement && dialog.current?.contains(active) && !active.closest("[inert]")) return;
    }
    const header = openPhase.current?.querySelector("button");
    header?.focus({ preventScroll: true });
    header?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [openStepId, pending]);

  function choose(index: number, productId: string, customize = false) {
    const step = steps[index];
    if (!step || orderingDisabled || !product.available) return;
    const previous = selections.find(item => item.stepId === step.id);
    const source = store.products.find(item => item.id === productId);
    if (!source) return;
    const selection = structuredClone(previous?.productId === productId ? previous
      : newMealSelection(step.id, source));
    if (!customize && !mealChoiceAvailable(product, selection, store.products)) return;
    if (customize) setPending({ selection });
    else {
      setDraft(current => ({ ...current, selections: [...current.selections.filter(item => item.stepId !== step.id), selection] }));
      const nextStepId = previous ? step.id : steps[index + 1]?.id ?? null;
      if (nextStepId === null) openPhase.current?.querySelector("button")?.focus({ preventScroll: true });
      setOpenStepId(nextStepId);
    }
  }
  function confirmChoice(selection: MealSelection) {
    if (!pending || orderingDisabled || !mealChoicePreview(product, selection, store.products).valid) return;
    setDraft(current => ({ ...current, selections: [...current.selections.filter(item => item.stepId !== selection.stepId), selection] }));
    setPending(null);
  }
  function choiceDetails(child: IndividualProduct, selection: MealSelection) {
    if (!["pizza", "sandwich"].includes(productType(child))) return null;
    const composition = mealChoicePreview(product, selection, store.products).composition.mealSteps?.[0]?.composition;
    if (!composition) return null;
    const dough = composition.choices.find(choice => child.groups?.some(group => group.kind === "dough" && group.optionIds.includes(choice.optionId)));
    return <span className={choiceStyles.details}>
      {dough && <span>Impasto: {dough.name}{dough.subtotalCents > 0 ? ` (${delta(dough.subtotalCents)})` : ""}</span>}
      {composition.ingredients.length > 0 && <span>{composition.ingredients.join(", ")}</span>}
    </span>;
  }
  function save() {
    if (!canSave) return;
    onSave({ kind: "product", productId: product.id, quantity: count, optionIds: [], notes: notes.trim(),
      mealSelections: steps.flatMap(item => selections.filter(choice => choice.stepId === item.id)) });
    onClose();
  }
  if (typeof document === "undefined") return null;
  const action = recovered ? "Conferma modifica" : edit ? "Aggiorna scelta" : "Aggiungi al carrello";
  return <>{createPortal(<dialog ref={dialog} className={live.dialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={`${styles.screen} ${live.scrollContent}`}>
      <ProductDetailCover storeId={store.id} imageId={product.imageId}>
        <section className={`${styles.hero} ${live.compactHero}`}>
          <div className={styles.heroTopRow}>
            <button type="button" className={`${styles.backButton} ${live.back}`} onClick={onClose} aria-label="Chiudi personalizzazione"><span aria-hidden="true">←</span> Menu</button>
          </div>
          <div className={styles.titleWrapper}><h1 id={title} className={styles.heroTitle}>{product.name}</h1></div>
          <p className={styles.heroDescription}>{product.description}</p>
          <div className={styles.heroMeta}><span className={styles.heroPrice}>{money(displayUnitCents)}</span></div>
          <PizzaFoodDetails productName={product.name} composition={preview.composition} emptyMessage="" />
        </section>
      </ProductDetailCover>
      {recovered && <p className={`${live.feedback} ${live.status}`} role="status">Alcune scelte del Menu non sono più disponibili e sono state rimosse. Controlla le fasi e il prezzo prima di confermare la modifica.</p>}
      {relevant.length > 0 && <p className={`${live.feedback} ${live.status}`} role="status">Da verificare per le tue preferenze: {relevant.join(", ")}.</p>}
      <div className={styles.customizationArea}>
        {steps.map((step, index) => {
          const selection = selections.find(item => item.stepId === step.id);
          const child = store.products.find(item => item.id === selection?.productId);
          const adjustment = (step.alternatives.find(item => item.productId === selection?.productId)?.priceCents ?? 0)
            + (selection ? mealChoicePreview(product, selection, store.products).unitCents : 0);
          return <div key={step.id} ref={openStepId === step.id ? openPhase : undefined}>
            <CollapsibleSection icon="🍽️" title={step.name} currentValue={child?.name ?? "Scegli una voce"}
              delta={adjustment} isOpen={openStepId === step.id}
              summary={child && selection ? <div className={choiceStyles.summary}>
                <span className={choiceStyles.selectedName}>{child.name}</span>
                <button type="button" className={choiceStyles.edit} disabled={orderingDisabled || !product.available} onClick={() => choose(index, child.id, true)}
                  aria-label={`personalizza scelta: ${step.name} — ${child.name}`}>personalizza scelta</button>
                {choiceDetails(child, selection)}
                {!validPhase(product, index, selection, store.products) && <span className={live.status}>Controlla l’impasto e le scelte del prodotto.</span>}
              </div> : undefined}
              onToggle={() => setOpenStepId(current => current === step.id ? null : step.id)}>
              <div className={styles.optionList} role="radiogroup" aria-label={step.name}>
                {step.alternatives.map(alternative => {
                  const item = store.products.find(value => value.id === alternative.productId);
                  if (!item) return null;
                  const chosen = selection?.productId === item.id;
                  const available = mealChoiceAvailable(product, { stepId: step.id, productId: item.id, removedIngredientIds: [], notes: "" }, store.products);
                  return <label key={item.id} className={`${live.optionControl} ${styles.optionRow} ${chosen ? styles.optionRowActive : ""}`}>
                    <input className={styles.hiddenInput} type="radio" name={`${title}-${step.id}`} checked={chosen}
                      disabled={orderingDisabled || !product.available || !available}
                      onChange={() => choose(index, item.id)} />
                    <span className={styles.optionInfo}><span className={styles.optionTitle}>{item.name}</span>
                      {choiceDetails(item, chosen ? selection : { stepId: step.id, productId: item.id, removedIngredientIds: [], notes: "" })}
                      {!available && <span className={styles.optionDescription}>Non disponibile</span>}</span>
                    <span className={styles.optionRight}><span className={styles.optionDelta}>{delta(alternative.priceCents)}</span>
                      <span className={`${styles.radioCircle} ${chosen ? styles.radioCircleActive : ""}`} aria-hidden="true" /></span>
                  </label>;
                })}
              </div>
            </CollapsibleSection>
          </div>;
        })}
        {!steps.length && <p className={live.feedback}>Questo Menu non contiene fasi disponibili.</p>}
      </div>
      <ProductPairings store={store} product={product} disabled={orderingDisabled} onChoose={onChoosePairing} />
      <section className={styles.noteSection} aria-labelledby={`${title}-notes`}>
        <div className={styles.noteHeader}><span className={styles.noteIcon} aria-hidden="true">📝</span>
          <div className={styles.noteCopy}><h2 id={`${title}-notes`} className={styles.noteTitle}>Note per la cucina</h2>
            <p className={styles.noteDescription}>Aggiungi richieste semplici come taglio, cottura o confezione separata.</p></div>
        </div>
        <OrderNoteLabel className={styles.noteField}><span className={styles.noteLabel}>Messaggio opzionale</span>
          <OrderNoteTextarea className={styles.noteTextarea} value={notes} maxLength={500} rows={4} disabled={orderingDisabled}
            onChange={event => setNotes(event.target.value)} /></OrderNoteLabel>
      </section>
      <div className={styles.stickyCtaWrapper} aria-live="polite">
        <button type="button" className={styles.stickyCtaButton} disabled={!canSave} onClick={save}
          aria-label={recovered ? action : `${money(displayUnitCents * count)} – ${action}`}>
          <span className={styles.ctaPrice} data-testid="customization-total-value">{money(displayUnitCents * count)}</span>
          <span className={styles.ctaDot}>·</span><span className={styles.ctaLabel}>{action}</span>
        </button>
      </div>
    </div>
  </dialog>, document.body)}
    {pending && <MealChoiceDialog store={store} menu={product} initialSelection={pending.selection} disabled={disabled} avoid={avoid}
      onClose={() => setPending(null)} onSave={confirmChoice} />}
  </>;
}
