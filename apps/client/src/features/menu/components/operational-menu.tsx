"use client";

import { customerMenuSections, isCatalogBundle, productType, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { IndividualLine, IndividualProduct, IndividualStore, MenuOptionGroup, MenuSelection, MenuTelemetryApi } from "@pizzaos/domain";
import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { BoxConfigurationDialog, LivePizzaEditor, MealConfigurationDialog, ProductDetailCover, ProductPairings, pizzaInitialSelections, pizzaPreview, useSelectionRecovery } from "../../customization";
import { menuTelemetryCellKey, useMenuTelemetry } from "../use-menu-telemetry";
import { lineChoiceLabels, lineIssue, menuMoney, menuSelections } from "../live-menu-model";
import { MenuFoodSummary, type MenuPreferences } from "./operational-food";
import { MealCompositionDetails } from "./meal-composition-details";
import styles from "./operational-menu.module.css";

function optionCount(group: MenuOptionGroup, choices: MenuSelection[]): number {
  return choices.reduce((count, choice) => count + (group.optionIds.includes(choice.optionId) ? choice.quantity : 0), 0);
}

export function MenuProductConfigurator(props: Parameters<typeof GenericConfigurationDialog>[0]) {
  const [pairing, setPairing] = useState<IndividualProduct | null>(null);
  const currentProduct = props.store.products.find(item => item.id === props.product.id) ?? props.product;
  function choosePairing(product: IndividualProduct) {
    if (props.store.products.find(item => item.id === product.id)?.standaloneAvailable === false) return;
    if (product.groups?.length || product.pizza || isCatalogBundle(product)) setPairing(product);
    else props.onSave({ productId: product.id, quantity: 1, optionIds: [], notes: "" });
  }
  const configuredProps = { ...props, product: currentProduct, disabled: props.disabled || currentProduct.standaloneAvailable === false,
    onSave: (line: IndividualLine) => { if (currentProduct.standaloneAvailable !== false) props.onSave(line); } };
  const onChoosePairing = props.line || props.quantityLimit === 1 ? undefined : choosePairing;
  return <>
    {productType(props.product) === "meal" ? <MealConfigurationDialog {...configuredProps} onChoosePairing={onChoosePairing} />
      : productType(props.product) === "box" ? <BoxConfigurationDialog {...configuredProps} onChoosePairing={onChoosePairing} />
      : props.product.pizza || productType(props.product) === "sandwich"
        ? <LivePizzaEditor {...configuredProps} onChoosePairing={onChoosePairing} />
        : <GenericConfigurationDialog {...configuredProps} onChoosePairing={onChoosePairing} />}
    {pairing && <MenuProductConfigurator {...props} product={pairing} line={undefined} quantity={1} edit={false}
      initialSelections={undefined} onClose={() => setPairing(null)} />}
  </>;
}

function GenericConfigurationDialog({ store, product, line, disabled, avoid, onClose, onSave, quantity = 1, quantityLimit = 100, unitPrice, edit = false, onChoosePairing }: {
  store: IndividualStore;
  product: IndividualProduct;
  line?: IndividualLine;
  disabled: boolean;
  avoid: string[];
  onClose: () => void;
  onSave: (line: IndividualLine) => void;
  quantity?: number;
  quantityLimit?: number;
  unitPrice?: (originalUnitCents: number) => number;
  edit?: boolean;
  initialSelections?: MenuSelection[];
  onChoosePairing?: (product: IndividualProduct) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { selections: choices, setSelections, recovered, recoveryMessage } = useSelectionRecovery(product, () => line ? menuSelections(line) : []);
  const notes = line?.notes ?? "";
  const groups = product.groups ?? [];
  const requiredGroup = groups.find(group => optionCount(group, choices) < group.min)?.id;
  const requiredRef = useRef<HTMLFieldSetElement>(null);
  const configured = groups.length > 0;
  const [lineQuantity, setLineQuantity] = useState(line?.quantity ?? quantity);
  const preview = resolveMenuComposition(product, choices);
  const displayUnitCents = unitPrice?.(preview.unitCents) ?? preview.unitCents;
  const canSave = !disabled && product.available && preview.valid;

  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    return () => {
      panel?.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => { if (requiredGroup) requiredRef.current?.focus(); }, [requiredGroup]);

  function choose(id: string, quantity: number, group?: MenuOptionGroup) {
    setSelections(current => {
      const next = current.filter(choice => choice.optionId !== id && !(group?.max === 1 && quantity > 0 && group.optionIds.includes(choice.optionId)));
      return quantity ? [...next, { optionId: id, quantity }] : next;
    });
  }

  function submit() {
    if (!canSave) return;
    onSave({
      productId: product.id, quantity: lineQuantity, notes: notes.trim(),
      optionIds: configured ? [] : choices.map(choice => choice.optionId),
      ...(configured ? { selections: choices } : {})
    });
    onClose();
  }

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={title} onCancel={event => { event.preventDefault(); onClose(); }}>
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <ProductDetailCover storeId={store.id} imageId={product.imageId}>
        <header className={styles.dialogHead}>
          <div><h2 id={title}>{product.name}</h2>{product.description && <p>{product.description}</p>}
            {preview.composition.ingredients.length > 0 && <p className={styles.ingredients}>{preview.composition.ingredients.join(", ")}</p>}
          </div>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Chiudi personalizzazione">×</button>
        </header>
      </ProductDetailCover>
      <div className={styles.dialogBody}>
        {product.standaloneAvailable === false && <p className={styles.warning} role="status">Questo prodotto non è acquistabile singolarmente.</p>}
        {recovered && <p className={styles.warning} role="status">{recoveryMessage}</p>}
        {groups.map(group => {
          const count = optionCount(group, choices);
          return <fieldset className={styles.group} key={group.id} disabled={disabled}
            ref={requiredGroup === group.id ? requiredRef : undefined} tabIndex={-1}>
            <legend>{group.name}</legend>
            {group.min > 0 && <p className={styles.groupHint}>{group.min === group.max
              ? group.min === 1 ? "Scegli una voce" : `Scegli ${group.min} unità · ${count}/${group.max}`
              : `Scegli da ${group.min} a ${group.max} · ${count}/${group.max}`}</p>}
            {group.kind === "extras" && product.extraOffer && product.extraOffer.quota > 0 && product.extraOffer.percent > 0 && <p className={styles.offer}>
              −{product.extraOffer.percent}% sui {product.extraOffer.quota} extra più costosi
            </p>}
            {group.optionIds.map(id => {
              const option = product.options.find(item => item.id === id);
              if (!option) return null;
              const quantity = choices.find(choice => choice.optionId === id)?.quantity ?? 0;
              const unavailable = option.available === false;
              const price = preview.composition.choices.find(choice => choice.optionId === id)?.subtotalCents;
              const label = <span className={styles.optionName}><strong>{option.name}</strong>
                {option.description && <small>{option.description}</small>}
                {unavailable && <small className={styles.unavailable}>Esaurito</small>}
              </span>;
              const amount = option.priceCents !== 0 && <span className={styles.optionPrice}>{option.priceCents > 0 ? "+" : ""}{menuMoney(price ?? option.priceCents)}</span>;
              return group.allowRepeat ? <div className={styles.option} key={id}>{label}{amount}
                <div className={styles.stepper}>
                  <button type="button" aria-label={`Togli ${option.name}`} disabled={quantity === 0} onClick={() => choose(id, quantity - 1, group)}>−</button>
                  <output aria-label={`Quantità ${option.name}`}>{quantity}</output>
                  <button type="button" aria-label={`Aggiungi ${option.name}`} disabled={unavailable || count >= group.max} onClick={() => choose(id, quantity + 1, group)}>+</button>
                </div>
              </div> : <label className={styles.option} key={id}><input
                type={group.max === 1 ? "radio" : "checkbox"}
                name={`${title}-${group.id}`}
                checked={quantity > 0}
                disabled={unavailable && (quantity === 0 || group.max === 1) || (group.max > 1 && quantity === 0 && count >= group.max)}
                onChange={event => choose(id, event.target.checked ? 1 : 0, group)}
              />{label}{amount}</label>;
            })}
            {group.min === 0 && group.max === 1 && count > 0 && <button type="button" className={styles.textButton} onClick={() => choose(choices.find(choice => group.optionIds.includes(choice.optionId))?.optionId ?? "", 0)}>Azzera scelta</button>}
          </fieldset>;
        })}
        {!configured && product.options.length > 0 && <fieldset className={styles.group}>
          <legend>Opzioni</legend>
          {product.options.map(option => <label className={styles.option} key={option.id}>
            <input type="checkbox" disabled={disabled || option.available === false} checked={choices.some(choice => choice.optionId === option.id)} onChange={event => choose(option.id, event.target.checked ? 1 : 0)} />
            <span className={styles.optionName}>{option.name}</span><span>{option.priceCents ? `+${menuMoney(option.priceCents)}` : ""}</span>
          </label>)}
        </fieldset>}
        <MenuFoodSummary food={preview.composition} avoid={avoid} showUnknown={Boolean(store.menu)} announce />
        <ProductPairings store={store} product={product} disabled={disabled} onChoose={onChoosePairing} />
      </div>
      <footer className={styles.dialogFoot}>
        <div className={styles.priceQuantity}>
          <div aria-live="polite"><strong>{menuMoney(displayUnitCents * lineQuantity)}</strong>
          {lineQuantity > 1 && <small>{lineQuantity} × {menuMoney(displayUnitCents)}</small>}
          {preview.composition.extraDiscountCents > 0 && <small>Sconto extra {menuMoney(preview.composition.extraDiscountCents * lineQuantity)}</small>}
          </div>
          <div className={styles.stepper} role="group" aria-label={`Quantità ${product.name}`}>
            <button type="button" aria-label={`Diminuisci quantità ${product.name}`} disabled={disabled || lineQuantity <= 1}
              onClick={() => setLineQuantity(current => Math.max(1, current - 1))}>−</button>
            <output aria-label={`Quantità ${product.name}`} aria-live="polite">{lineQuantity}</output>
            <button type="button" aria-label={`Aumenta quantità ${product.name}`} disabled={disabled || lineQuantity >= quantityLimit}
              onClick={() => setLineQuantity(current => Math.min(quantityLimit, current + 1))}>+</button>
          </div>
        </div>
        <button type="submit" disabled={!canSave}>{recovered ? "Conferma modifica" : edit ? "Aggiorna scelta" : "Aggiungi"}</button>
      </footer>
    </form>
  </dialog>;
}

export function MenuLineEditor({ store, product, line, quantity, disabled = false, avoid, onSave, className }: {
  store: IndividualStore; product: IndividualProduct; line?: IndividualLine;
  disabled?: boolean; quantity?: number; avoid: string[]; onSave: (next: IndividualLine) => void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={className ?? styles.textButton} type="button" disabled={disabled || !product.available} onClick={() => setOpen(true)}>
      {line ? `Modifica ${product.name}` : `Personalizza ${product.name}`}
    </button>
    {open && <MenuProductConfigurator store={store} product={product} line={line} quantity={quantity} disabled={disabled} avoid={avoid} onClose={() => setOpen(false)} onSave={onSave} edit={Boolean(line)} />}
  </>;
}

export function MenuLineDetails({ product, line, products = [], avoid = [], showUnknown = false }: {
  product: IndividualProduct | undefined; line: IndividualLine; products?: readonly IndividualProduct[]; avoid?: string[]; showUnknown?: boolean;
}) {
  const names = lineChoiceLabels(product, line);
  const issue = lineIssue(product, line, products);
  const preview = product && (isCatalogBundle(product)
    ? resolveMealComposition(product, line.mealSelections ?? [], products)
    : resolveMenuComposition(product, menuSelections(line)));
  return <>
    {names.length > 0 && <p className={styles.ingredients}>{names.join(", ")}</p>}
    {preview && <MealCompositionDetails composition={preview.composition} compactBox={product && productType(product) === "box"} />}
    {issue && <p className={styles.warning}>{issue}</p>}
    {preview && <MenuFoodSummary food={preview.composition} avoid={avoid} showUnknown={showUnknown} />}
  </>;
}

function MenuItem({ store, product, preferences, disabled, onAdd, onOpen }: {
  store: IndividualStore; product: IndividualProduct; preferences: MenuPreferences;
  disabled: boolean; onAdd: (line: IndividualLine) => void; onOpen?: () => void;
}) {
  const [configuring, setConfiguring] = useState(false);
  const needsChoices = Boolean(product.groups?.length) || isCatalogBundle(product);
  const initialSelections = pizzaInitialSelections(product, {});
  const preview = isCatalogBundle(product) ? resolveMealComposition(product, [], store.products) : resolveMenuComposition(product, initialSelections);
  const image = pizzaPreview(product, initialSelections, store.id);
  return <article className={`${styles.item} ${!product.available ? styles.itemUnavailable : ""}`}>
    <div className={styles.itemBody}>
      <h4 aria-label={product.name}>
        <button className={styles.itemTrigger} type="button" disabled={disabled || !product.available} onClick={() => { setConfiguring(true); onOpen?.(); }}
          aria-label={product.available ? `Aggiungi ${product.name}` : `${product.name} non disponibile`}>{product.name}</button>
        <strong className={styles.itemPrice}>{!product.pizza && !product.sandwich && needsChoices && product.groups?.some(group => group.min > 0) ? "Base " : ""}{menuMoney(preview.unitCents)}</strong>
      </h4>
      {product.description && <p>{product.description}</p>}
      {product.showRecipeInMenu !== false && preview.composition.ingredients.length > 0 && <p className={styles.ingredients}>{preview.composition.ingredients.join(", ")}</p>}
      {!product.available && <p className={styles.unavailable}>{product.soldOut ? "Esaurito" : "Non disponibile"}</p>}
      {product.extraOffer && product.extraOffer.quota > 0 && product.extraOffer.percent > 0 && <p className={styles.offer}>
        −{product.extraOffer.percent}% sui {product.extraOffer.quota} extra più costosi
      </p>}
      {!needsChoices && product.options.length > 0 && <div className={styles.itemActions}>
        <MenuLineEditor store={store} product={product} disabled={disabled} avoid={preferences.avoid} onSave={onAdd} />
      </div>}
    </div>
    {image.src && <div className={styles.productVisual}>
      <Image className={styles.photo} unoptimized src={image.src} alt="" width={160} height={160} />
      {image.overlay && <Image className={styles.photoOverlay} unoptimized src={image.overlay} alt="" width={160} height={160} />}
    </div>}
    {configuring && <MenuProductConfigurator store={store} product={product} disabled={disabled} avoid={preferences.avoid}
      initialSelections={initialSelections} onClose={() => setConfiguring(false)} onSave={onAdd} />}
  </article>;
}

const menuItemId = (productId: string) => `voce-${productId}`;

export function OperationalMenu({ store, preferences, disabled = false, followCategoryLink = false, onAdd, telemetryApi }: {
  store: IndividualStore; preferences: MenuPreferences; disabled?: boolean; followCategoryLink?: boolean; onAdd: (line: IndividualLine) => void; telemetryApi?: MenuTelemetryApi;
}) {
  const telemetry = useMenuTelemetry(telemetryApi, store);
  const [selectedSection, setSelectedSection] = useState<string | null>(null);
  const products = new Map(store.products.map(product => [product.id, product]));
  const sections = customerMenuSections(store).map(section => ({
    ...section, products: section.productIds.map(id => products.get(id)!)
  }));
  const firstSectionOfProduct = new Map<string, string>();
  for (const section of sections) {
    for (const product of section.products) {
      if (!firstSectionOfProduct.has(product.id)) firstSectionOfProduct.set(product.id, section.id);
    }
  }
  const followedCategory = useRef<string | null>(null);
  const sectionIds = sections.map(section => section.id);
  const linkedCategory = followCategoryLink && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("categoria") : null;
  // A promotion may still point to a published category containing only formulas.
  const linkedSource = linkedCategory && store.menu?.sections.find(section => !section.hidden && section.id === linkedCategory);
  const targetCategory = linkedCategory && sectionIds.includes(linkedCategory) ? linkedCategory
    : linkedSource ? linkedSource.productIds.map(id => firstSectionOfProduct.get(id)).find(Boolean) : null;
  useEffect(() => {
    if (!targetCategory || followedCategory.current === targetCategory) return;
    const target = document.getElementById(`categoria-${targetCategory}`);
    if (!target) return;
    followedCategory.current = targetCategory;
    setSelectedSection(targetCategory);
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "start" });
  }, [targetCategory]);
  const active = sections.some(section => section.id === selectedSection) ? selectedSection : sections[0]?.id;
  return <div ref={telemetry.root} className={styles.menu}>
    {sections.length > 1 && <nav className={styles.categoryPicker} aria-label="Categorie del menu">
      <h3>Da dove vuoi iniziare?</h3>
      <div className={styles.categoryCards}>{sections.map(section => <a key={section.id} href={`#categoria-${encodeURIComponent(section.id)}`}
        aria-current={active === section.id ? "location" : undefined} onClick={() => setSelectedSection(section.id)}>
        <span>{section.name}<small>{section.products.length} {section.products.length === 1 ? "proposta" : "proposte"}</small></span><span aria-hidden="true">→</span>
      </a>)}</div>
    </nav>}
    {sections.length > 1 && <nav className={styles.categoryBar} aria-label="Scorri le categorie">
      {sections.map(section => <a key={section.id} href={`#categoria-${encodeURIComponent(section.id)}`}
        aria-current={active === section.id ? "location" : undefined} onClick={() => setSelectedSection(section.id)}>{section.name}</a>)}
    </nav>}
    {!sections.length && <p>Il menu non contiene ancora prodotti.</p>}
    {sections.map(section => <section className={styles.category} key={section.id} id={`categoria-${section.id}`} tabIndex={targetCategory === section.id ? -1 : undefined}>
      {store.menu && <>{sections.length > 1 && <h3>{section.name}</h3>}{section.description && <p>{section.description}</p>}</>}
      <div className={styles.items}>{section.products.map((product, position) => {
        const cell = { sectionId: section.id, productId: product.id, position };
        return <div key={product.id} id={firstSectionOfProduct.get(product.id) === section.id ? menuItemId(product.id) : undefined}
          data-menu-telemetry-cell={telemetry.enabled ? menuTelemetryCellKey(cell) : undefined}>
          <MenuItem store={store} product={product} preferences={preferences} disabled={disabled || !store.acceptingOrders} onAdd={onAdd}
            onOpen={telemetry.enabled ? () => telemetry.click(cell) : undefined} />
        </div>;
      })}</div>
    </section>)}
  </div>;
}
