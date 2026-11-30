import { MenuOptionForm } from "./menu-option-form";
import { BoxGroupForm } from "./menu-box-group";
import { BoxSummary, boxGroupRules } from "./menu-box-summary";
import { MenuPairingSelect } from "./menu-pairing-select";
import { menuImagePath, productType, PIZZA_EXTRA_OFFERS } from "@pizzaos/domain";
import type { IndividualIngredient, IndividualProduct, MenuOptionGroup, OrderingMenuSection } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { MenuPriceField, MenuRecipeFields } from "./catalog-form-fields";
import { MenuMealFields } from "./menu-meal-fields";
import styles from "./operational-catalog.module.css";

const groupNames: Record<MenuOptionGroup["kind"], string> = {
  dough: "Impasto", base: "Base", format: "Formato", ingredients: "Ingredienti",
  extras: "Extra", recipe: "Ricetta", selection: "Selezione"
};

function isPreviousMenuGroup(group: MenuOptionGroup) {
  return ["scegli l'impasto", "scegli la pizza"].includes(group.name.trim().toLocaleLowerCase("it-IT").replaceAll("’", "'").replace(/\s+/g, " "));
}

export function hasMenuProductChoices(product: Pick<IndividualProduct, "groups" | "options">) {
  return product.groups ? product.groups.some(group => !isPreviousMenuGroup(group)) : product.options.length > 0;
}

function MenuGroupForm({ group, product, ingredients, onChange }: {
  group: MenuOptionGroup;
  product: IndividualProduct;
  ingredients: readonly IndividualIngredient[];
  onChange: (change: Partial<IndividualProduct>) => void;
}) {
  const [expanded, setExpanded] = useState(group.optionIds.length === 0);
  const groups = product.groups ?? [];
  const options = new Map(product.options.map(option => [option.id, option]));
  function updateGroup(change: Partial<MenuOptionGroup>, nextOptions = product.options) {
    const nextGroups = groups.map(item => item.id === group.id ? { ...item, ...change } : item);
    onChange({
      groups: nextGroups,
      options: nextOptions,
      extraOffer: nextGroups.some(item => item.kind === "extras") ? product.extraOffer : undefined
    });
  }
  return <details className={styles.optionGroup} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{group.name || "Nuovo gruppo"}{productType(product) === "box" && <span className={styles.boxRules}>{boxGroupRules(group, product.options)}</span>}</summary>
    <div className={styles.stack}>
      <div className={styles.formGrid}>
        <label>Nome gruppo<input value={group.name} required maxLength={200} onChange={event => updateGroup({ name: event.target.value })} /></label>
        <label>Tipo di scelta<select value={group.kind} onChange={event => updateGroup({ kind: event.target.value as MenuOptionGroup["kind"] })}>
          {Object.entries(groupNames).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
        </select></label>
        <label>Quantità minima<input type="number" min={0} max={group.max} step={1} required value={group.min}
          onChange={event => updateGroup({ min: Number(event.target.value) })} /></label>
        <label>Quantità massima<input type="number" min={group.min} max={100} step={1} required value={group.max}
          onChange={event => updateGroup({ max: Number(event.target.value) })} /></label>
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={group.allowRepeat ?? false} onChange={event => updateGroup({ allowRepeat: event.target.checked })} />
        Consenti più unità della stessa scelta
      </label>
      {group.optionIds.map(id => {
        const option = options.get(id);
        if (!option) return <div key={id} className={styles.boxOption}>
          <p>Alternativa mancante da verificare</p>
          <Button type="button" variant="ghost" onClick={() => updateGroup({ optionIds: group.optionIds.filter(optionId => optionId !== id) })}>Rimuovi riferimento mancante</Button>
        </div>;
        return <MenuOptionForm key={id} option={option} ingredients={ingredients} baseRecipe={product.ingredients}
          onChange={change => onChange({ options: product.options.map(item => item.id === id ? { ...item, ...change } : item) })}
          onRemove={() => updateGroup({ optionIds: group.optionIds.filter(optionId => optionId !== id) }, product.options.filter(item => item.id !== id))} />;
      })}
      <div className={styles.actions}>
        <Button type="button" variant="secondary" onClick={() => {
          const option = { id: crypto.randomUUID(), name: "", priceCents: 0, ingredients: {} };
          updateGroup({ optionIds: [...group.optionIds, option.id] }, [...product.options, option]);
        }}>Aggiungi scelta</Button>
        <Button type="button" variant="ghost" onClick={() => {
          const remaining = groups.filter(item => item.id !== group.id);
          onChange({
            groups: remaining,
            options: product.options.filter(option => !group.optionIds.includes(option.id)),
            extraOffer: remaining.some(item => item.kind === "extras") ? product.extraOffer : undefined
          });
        }}>Rimuovi gruppo</Button>
      </div>
    </div>
  </details>;
}

export function MenuProductChoices({ product, ingredients, onChange }: {
  product: IndividualProduct;
  ingredients: readonly IndividualIngredient[];
  onChange: (change: Partial<IndividualProduct>) => void;
}) {
  const groups = product.groups ?? [];
  const assigned = new Set(groups.flatMap(group => group.optionIds));
  const previousOptions = product.options.filter(option => !product.groups || productType(product) === "box" && !assigned.has(option.id));
  return <>
    {groups.filter(group => product.productType === "box" || !isPreviousMenuGroup(group)).map(group =>
      productType(product) === "box" && group.kind === "selection"
        ? <BoxGroupForm key={group.id} group={group} product={product} ingredients={ingredients} onChange={onChange} />
        : <MenuGroupForm key={group.id} group={group} product={product} ingredients={ingredients} onChange={onChange} />)}
    {product.groups && previousOptions.length > 0 && <p className={styles.boxWarning}>Scelte precedenti da associare a un gruppo prima della pubblicazione. I dettagli restano modificabili.</p>}
    {previousOptions.map(option => <MenuOptionForm key={option.id} option={option} baseRecipe={product.ingredients} ingredients={ingredients}
      onChange={change => onChange({ options: product.options.map(item => item.id === option.id ? { ...item, ...change } : item) })}
      onRemove={() => onChange({ options: product.options.filter(item => item.id !== option.id) })} />)}
    {productType(product) === "box" && <Button type="button" variant="secondary" onClick={() => onChange({ groups: [...groups, {
      id: crypto.randomUUID(), name: "", kind: "selection", min: 1, max: 1, allowRepeat: false, optionIds: []
    }] })}>Aggiungi gruppo di scelte</Button>}
  </>;
}

export function MenuProductForm({ storeId, product, index, ingredients, products, sections, sectionId, onChange, onMove, onRemove, onClose, onUpload, headerActions }: {
  storeId: string;
  product: IndividualProduct;
  index: number;
  ingredients: readonly IndividualIngredient[];
  products: readonly IndividualProduct[];
  sections: readonly OrderingMenuSection[];
  sectionId?: string;
  headerActions?: ReactNode;
  onChange: (change: Partial<IndividualProduct>) => void;
  onMove: (sectionId: string) => void;
  onRemove: () => void;
  onClose: () => void;
  onUpload: (image: File) => void;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const type = productType(product);
  const imageSource = product.imageId ? menuImagePath(storeId, product.imageId) : undefined;
  const groups = product.groups ?? [];
  const presets = Object.entries(PIZZA_EXTRA_OFFERS);
  const currentOffer = product.extraOffer;
  const selectedOffer = currentOffer
    ? presets.find(([, offer]) => offer.quota === currentOffer.quota && offer.percent === currentOffer.percent)?.[0] ?? "personalizzata"
    : "";

  function changeRecipe(ingredients: Record<string, number | null>) {
    onChange({
      ingredients,
      options: product.options.map(option => option.removesIngredientIds
        ? { ...option, removesIngredientIds: option.removesIngredientIds.filter(id => Object.hasOwn(ingredients, id)) }
        : option)
    });
  }

  const secondaryContent = <>
    <MenuPairingSelect productId={product.id} products={products} selectedIds={product.pairingProductIds}
      onChange={pairingProductIds => onChange({ pairingProductIds })} />
    <section className={styles.photoCard} aria-label="Foto del prodotto">
      <h4>Foto del prodotto</h4>
      {imageSource && failedImage !== imageSource
        ? <Image src={imageSource} alt={`Foto di ${product.name || "prodotto"}`} width={480} height={320}
          unoptimized className={styles.photoPreview} onError={() => setFailedImage(imageSource)} />
        : <div className={styles.photoPlaceholder} role="img" aria-label="Nessuna foto disponibile">
          <svg aria-hidden="true" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8" cy="8" r="1.5" /><path d="m3 17 5-5 4 4 4-6 5 7" />
          </svg>
          <span>Nessuna foto disponibile</span>
        </div>}
      <label>Carica foto del prodotto<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        const file = event.currentTarget.files?.[0];
        if (file) onUpload(file);
        event.currentTarget.value = "";
      }} />
        <span className={styles.small}>JPEG, PNG o WebP · massimo 2 MB</span>
      </label>
      {product.imageId && <div><Button type="button" variant="ghost" onClick={() => onChange({ imageId: undefined })}>Rimuovi foto</Button></div>}
    </section>
  </>;

  return <section className={styles.productEditor} aria-label="Modifica prodotto">
    <div className={styles.header}>
      <h3>{product.name || "Nuovo prodotto"}</h3>
      <div className={styles.productHeaderActions}>{headerActions}
        <Button type="button" variant="ghost" onClick={onClose} aria-label="Chiudi scheda">×</Button>
      </div>
    </div>
    <div className={styles.formGrid}>
      <label>Nome prodotto{type === "box" ? "" : ` ${index + 1}`}<input value={product.name} required maxLength={200}
        onChange={event => onChange({ name: event.target.value })} /></label>
      <MenuPriceField label="Prezzo base in euro" cents={product.priceCents} onChange={priceCents => onChange({ priceCents })} />
      <label>Sezione<select value={sectionId ?? ""} onChange={event => onMove(event.target.value)}>
        {!sectionId && <option value="">Scegli una sezione</option>}
        {sections.map(section => <option key={section.id} value={section.id}>{section.name}</option>)}
      </select></label>
    </div>
    <label>Descrizione prodotto<textarea value={product.description} maxLength={2000}
      onChange={event => onChange({ description: event.target.value })} /></label>
    <label className={styles.check}><input type="checkbox" checked={product.available}
      onChange={event => onChange({ available: event.target.checked })} />Disponibile per l’ordinazione</label>
    {type !== "meal" && <MenuRecipeFields label={type === "box" ? "Sempre incluso nella box" : "Ricetta base"}
      help={type === "box" ? "Seleziona dal Magazzino ciò che è incluso in ogni box: una unità per voce." : undefined}
      recipe={product.ingredients} ingredients={ingredients} onChange={changeRecipe} singleUnit>
      {type !== "box" && <label className={styles.check}><input type="checkbox" checked={product.showRecipeInMenu !== false}
        onChange={event => onChange({ showRecipeInMenu: event.target.checked })} />visualizza ricetta nel menu</label>}
    </MenuRecipeFields>}
    {type === "box" && Object.keys(product.ingredients).length === 0 && <p className={styles.small}>Nessun contenuto fisso: il contenuto può dipendere interamente dalle scelte del cliente.</p>}
    {type === "meal" && <MenuMealFields product={product} products={products} sections={sections} onChange={onChange} />}
    {type === "sandwich" && <p className={styles.small}>Gli ingredienti inclusi sono rimovibili dal cliente. Gli extra comuni si gestiscono nel Magazzino.</p>}
    {product.allergens.length > 0 && <div className={styles.row}>
      <p className={styles.small}>Allergeni del catalogo precedente · {product.allergens.join(", ")}</p>
      <Button type="button" variant="ghost" onClick={() => onChange({ allergens: [] })}>Rimuovi diciture precedenti</Button>
    </div>}
    {type === "box" ? <section className={styles.boxSection} aria-label="Scelte del cliente">
      <h4>Scelte del cliente</h4>
      <p className={styles.small}>Definisci cosa può scegliere il cliente e in quali quantità.</p>
      <MenuProductChoices product={product} ingredients={ingredients} onChange={onChange} />
    </section> : type !== "meal" && type !== "sandwich" && <MenuProductChoices product={product} ingredients={ingredients} onChange={onChange} />}
    {type === "box" && <BoxSummary product={product} ingredients={ingredients} />}
    {type === "box" && <details className={styles.boxSecondary}>
      <summary>Foto e abbinamenti</summary>
      <p className={styles.small}>Gli abbinamenti sono suggerimenti da acquistare separatamente, non contenuti della box.</p>
      {secondaryContent}
    </details>}
    {type !== "meal" && type !== "sandwich" && (groups.some(group => group.kind === "extras") || currentOffer) && <label>Formula sconto extra
      <select value={selectedOffer} onChange={event => onChange({ extraOffer: presets.find(([name]) => name === event.target.value)?.[1] })}>
        <option value="">Nessuna formula</option>
        {selectedOffer === "personalizzata" && <option value="personalizzata">{currentOffer?.quota} extra, {currentOffer?.percent}%</option>}
        {presets.map(([name, offer]) => <option key={name} value={name}>{name} · {offer.quota} extra al −{offer.percent}%</option>)}
      </select>
    </label>}
    {type !== "box" && secondaryContent}
    <div><Button type="button" variant="ghost" onClick={onRemove}>Rimuovi prodotto dalla bozza</Button></div>
  </section>;
}
