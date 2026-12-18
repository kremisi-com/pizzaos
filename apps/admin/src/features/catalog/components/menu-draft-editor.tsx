import { materializePizzaMenu, productType, PIZZA_EXTRA_OFFERS, PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX, simplifyPizzaInventory, syncPizzaInventory } from "@pizzaos/domain";
import type { IndividualIngredient, IndividualProduct, MenuDraft, OrderingMenuSection, PizzaEntry, ProductType, MenuImageGenerationApi, StoreClientPalette } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useLayoutEffect, useRef, useState } from "react";
import { MenuProductForm } from "./menu-product-form";
import { blankPizzaCatalog, createPizzaEntry, PizzaCustomCard, PizzaSettingsPanel, PizzaTastePanel } from "./menu-pizza-panels";
import styles from "./operational-catalog.module.css";
import { projectSandwichMenu } from "../sandwich-menu";
import { SandwichSettingsPanel, sandwichBreadModes } from "./menu-sandwich-panel";
import { CategoryVisibilitySwitch } from "./category-visibility-switch";
import { MenuImageGenerator } from "./menu-image-generator";
import type { MenuPhotoContent } from "./menu-product-photo";

const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

function CategoryDescription({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    function resize() {
      if (!textarea) return;
      textarea.style.height = "auto";
      const borderHeight = textarea.offsetHeight - textarea.clientHeight;
      textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
    }
    resize();
    let previousWidth = -1;
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === previousWidth) return;
      previousWidth = entry.contentRect.width;
      resize();
    });
    observer?.observe(textarea);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [value]);

  return <label className={styles.categoryDescription}><span>Descrizione</span>
    <textarea ref={ref} value={value} rows={3} maxLength={1000} onChange={event => onChange(event.target.value)} />
  </label>;
}

function move<T>(items: readonly T[], index: number, offset: -1 | 1): T[] {
  const next = [...items];
  const target = index + offset;
  if (target >= 0 && target < next.length) {
    [next[index], next[target]] = [next[target], next[index]];
  }
  return next;
}

function MoveButtons({ label, index, count, onMove }: {
  label: string;
  index: number;
  count: number;
  onMove: (offset: -1 | 1) => void;
}) {
  return <>
    <Button type="button" variant="ghost" aria-label={`Sposta ${label} su`} disabled={index === 0}
      onClick={() => onMove(-1)}>↑</Button>
    <Button type="button" variant="ghost" aria-label={`Sposta ${label} giù`} disabled={index === count - 1}
      onClick={() => onMove(1)}>↓</Button>
  </>;
}

function AddProductSelect({ onAdd }: { onAdd: (type: ProductType) => void }) {
  return <div className={styles.actions}>
    <select className={styles.addProductSelect} aria-label="Aggiungi prodotto" value="" onChange={event => {
      const type = event.target.value as ProductType;
      if (type) onAdd(type);
    }}><option value="" disabled>Aggiungi prodotto</option><option value="pizza">Pizza</option><option value="sandwich">Panino</option><option value="product">Prodotto</option><option value="box">Box</option><option value="meal">Menu</option></select>
  </div>;
}

export function MenuDraftEditor({ draft: sourceDraft, storeId, ingredients, onChange: onDraftChange, onUpload, onInventory, initialProductId = "", imageGeneration, imageGenerationDisabled, uploadGenerationPhoto, palette, published = false, publishedPhoto }: {
  draft: MenuDraft;
  storeId: string;
  ingredients: readonly IndividualIngredient[];
  onChange: (draft: MenuDraft) => void;
  onUpload: (productId: string, file: File) => void;
  onInventory?: () => void;
  initialProductId?: string;
  imageGeneration?: MenuImageGenerationApi;
  imageGenerationDisabled?: boolean;
  uploadGenerationPhoto?: (file: File) => Promise<{ id: string }>;
  palette?: StoreClientPalette | null;
  published?: boolean;
  publishedPhoto?: {
    imageId(productId: string): string | undefined;
    apply(productId: string, expectedImageId: string | undefined, imageId: string): Promise<boolean>;
  };
}) {
  const draft = projectSandwichMenu(published ? sourceDraft : simplifyPizzaInventory(sourceDraft, ingredients), ingredients);
  function onChange(next: MenuDraft) { onDraftChange(projectSandwichMenu(next, ingredients)); }
  const imageEditor = useRef({ draft: sourceDraft, onChange: onDraftChange, storeId });
  imageEditor.current = { draft: sourceDraft, onChange: onDraftChange, storeId };
  function imageGenerator(productId: string, imageId?: string, photoContent?: MenuPhotoContent) {
    if (!imageGeneration || !uploadGenerationPhoto) return undefined;
    const generationImageId = publishedPhoto ? publishedPhoto.imageId(productId) : imageId;
    const contextId = publishedPhoto ? PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX + draft.id : draft.id;
    return <MenuImageGenerator key={productId} api={imageGeneration} storeId={storeId} draftId={contextId} productId={productId}
      photoContent={photoContent} imageId={generationImageId} disabled={imageGenerationDisabled} palette={palette}
      uploadImage={uploadGenerationPhoto} published={Boolean(publishedPhoto)}
      onUse={nextImageId => {
        if (publishedPhoto) return publishedPhoto.apply(productId, generationImageId, nextImageId);
        const latest = imageEditor.current;
        if (latest.storeId !== storeId || latest.draft.id !== draft.id) return false;
        const product = latest.draft.products.find(item => item.id === productId);
        const pizza = latest.draft.pizzaCatalog;
        const entry = pizza?.tastes.find(item => item.id === productId) ?? pizza?.formulas.find(item => item.id === productId);
        if ((!product && !entry) || (entry?.imageId ?? product?.imageId) !== imageId) return false;
        const next = { ...latest.draft, products: latest.draft.products.map(item => item.id === productId ? { ...item, imageId: nextImageId } : item) };
        latest.onChange(pizza && entry ? { ...next, pizzaCatalog: { ...pizza,
          tastes: pizza.tastes.map(item => item.id === productId ? { ...item, imageId: nextImageId } : item),
          formulas: pizza.formulas.map(item => item.id === productId ? { ...item, imageId: nextImageId } : item)
        } } : next);
        return true;
      }} />;
  }
  const detail = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const panel = detail.current;
    const main = panel?.closest("main");
    const workspace = panel?.parentElement;
    if (!panel || !main || !workspace || typeof ResizeObserver === "undefined") return;

    // The header can still be visible before the panel reaches its sticky position.
    const measure = () => {
      const bounds = main.getBoundingClientRect();
      const remaining = bounds.bottom - Math.max(bounds.top, workspace.getBoundingClientRect().top);
      panel.style.setProperty("--menu-detail-space", `${remaining}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    const catalog = panel.closest(`.${styles.catalogPage}`);
    if (catalog) observer.observe(catalog);
    main.addEventListener("scroll", measure);
    measure();
    return () => {
      main.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    if (!initialProductId) return;
    detail.current?.focus();
    detail.current?.scrollIntoView?.({ block: "start" });
  }, [initialProductId]);
  const [editingId, setEditingId] = useState(initialProductId);
  const [removingId, setRemovingId] = useState("");
  const [editingSectionId, setEditingSectionId] = useState("");
  const [settings, setSettings] = useState<"pizza" | "sandwich" | null>(null);
  const [activeSectionId, setActiveSectionId] = useState(() => draft.sections.find(section => section.productIds.includes(initialProductId))?.id ?? "");
  const productIndex = draft.products.findIndex(product => product.id === editingId);
  const editing = draft.products[productIndex];
  const editingSection = draft.sections.find(section => section.productIds.includes(editingId));
  const products = new Map(draft.products.map(product => [product.id, product]));
  const activeSection = draft.sections.find(section => section.id === activeSectionId) ?? draft.sections[0];
  const catalog = draft.pizzaCatalog ?? blankPizzaCatalog();
  const taste = catalog.tastes.find(item => item.id === editingId);

  function ingredientSummary(product: IndividualProduct) {
    const entry = catalog.tastes.find(item => item.id === product.id);
    if (!entry) return product.description;
    return [...new Set([
      ...catalog.toppings.filter(item => entry.includedToppingIds.includes(item.id)).map(item => item.name)
    ])].join(", ");
  }

  function updateSection(id: string, change: Partial<OrderingMenuSection>) {
    onChange({ ...draft, sections: draft.sections.map(section => section.id === id ? { ...section, ...change } : section) });
  }

  function addProduct(section: OrderingMenuSection, source?: IndividualProduct, type: ProductType = "product") {
    if (source?.pizza) { addPizza(section, source.pizza.kind, source.id); return; }
    if (!source && type === "pizza") { addPizza(section, "taste"); return; }
    const id = crypto.randomUUID();
    const product: IndividualProduct = source
      ? { ...structuredClone(source), productType: productType(source), id, name: `Copia di ${source.name}` }
      : { id, productType: type, name: "", description: "", priceCents: 0, available: true, allergens: [], ingredients: {}, options: [], ...(type === "box" ? { meal: { steps: [], included: [] } } : {}), ...(type === "meal" ? { meal: { steps: [] } } : {}) };
    onChange({
      ...draft,
      products: [...draft.products, product],
      sections: draft.sections.map(item => item.id === section.id ? { ...item, productIds: [...item.productIds, id] } : item)
    });
    setEditingId(id);
    setSettings(null);
  }

  function addPizza(section: OrderingMenuSection, kind: "taste" | "formula", sourceId?: string) {
    const catalog = draft.pizzaCatalog ?? blankPizzaCatalog();
    const source = (kind === "taste" ? catalog.tastes : catalog.formulas).find(entry => entry.id === sourceId);
    const id = crypto.randomUUID();
    const entry: PizzaEntry = source ? { ...structuredClone(source), id, name: `Copia di ${source.name}` } : { ...createPizzaEntry(catalog, kind), id };
    const pizzaCatalog = kind === "taste" ? { ...catalog, tastes: [...catalog.tastes,
      { ...entry, includedToppingIds: source?.includedToppingIds ?? [] }] }
      : { ...catalog, customEnabled: true, inventoryExtras: source ? catalog.inventoryExtras : true, formulas: [...catalog.formulas,
        { ...entry, extraOffer: source && "extraOffer" in source && source.extraOffer ? source.extraOffer
          : source && "offer" in source && source.offer ? PIZZA_EXTRA_OFFERS[source.offer] : { quota: 0, percent: 0 } }] };
    onChange(materializePizzaMenu(syncPizzaInventory({ ...draft, pizzaCatalog,
      sections: draft.sections.map(item => item.id === section.id ? { ...item, productIds: [...item.productIds, id] } : item) }, ingredients)));
    if (kind === "taste") { setEditingId(id); setSettings(null); }
  }

  function productReferenced(id: string) {
    return draft.products.some(product => product.meal?.steps.some(step => step.alternatives.some(alternative => alternative.productId === id))
      || product.meal?.included?.some(item => item.productId === id));
  }

  function removeProduct(id: string) {
    setRemovingId(id);
  }

  function confirmRemoveProduct(id: string) {
    if (productReferenced(id)) return;
    onChange({
      ...draft,
      ...(draft.pizzaCatalog ? { pizzaCatalog: { ...draft.pizzaCatalog,
        tastes: draft.pizzaCatalog.tastes.filter(item => item.id !== id).map(item => ({ ...item, pairingProductIds: item.pairingProductIds?.filter(reference => reference !== id) })),
        formulas: draft.pizzaCatalog.formulas.filter(item => item.id !== id).map(item => ({ ...item, pairingProductIds: item.pairingProductIds?.filter(reference => reference !== id) }))
      } } : {}),
      products: draft.products.filter(item => item.id !== id).map(product => product.pairingProductIds?.includes(id)
        ? { ...product, pairingProductIds: product.pairingProductIds.filter(reference => reference !== id) }
        : product),
      sections: draft.sections.map(section => ({ ...section, productIds: section.productIds.filter(reference => reference !== id) }))
    });
    if (editingId === id) setEditingId("");
    setRemovingId("");
  }

  return <div className={styles.menuWorkspace}>
    <div className={styles.menuMain}>
    <div className={styles.menuMetadata}>
      <label><span className={styles.screenReaderOnly}>Nome menu</span><input className={styles.menuNameInput} value={draft.name} required maxLength={200} onChange={event => onChange({ ...draft, name: event.target.value })} /></label>
    </div>
    <nav className={styles.categoryTabs} aria-label="Categorie del menu">
      <Button type="button" variant="secondary" style={{ borderColor: "var(--pizzaos-color-primary)" }} onClick={() => onChange({
        ...draft, sections: [...draft.sections, { id: crypto.randomUUID(), name: "Nuova sezione", productIds: [] }]
      })}>+ Categoria</Button>
      {draft.sections.map(section => <Button type="button" key={section.id}
      variant={activeSection?.id === section.id ? "primary" : "ghost"} onClick={() => setActiveSectionId(section.id)}>{section.name || "Nuova sezione"}</Button>)}</nav>
    {draft.sections.filter(section => section.id === activeSection?.id).map(section => { const index = draft.sections.findIndex(item => item.id === section.id); return <section key={section.id} className={`${styles.section} ${styles.menuCategory}`} aria-label={section.name || "Nuova sezione"}>
      <div className={styles.header}>
        <div className={styles.sectionTitle}>
          {editingSectionId === section.id ? <input aria-label={`Nome sezione ${index + 1}`}
            value={section.name} required maxLength={200} autoFocus
            onFocus={event => event.target.select()}
            onChange={event => updateSection(section.id, { name: event.target.value })}
            onBlur={() => setEditingSectionId("")}
            onKeyDown={event => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (event.currentTarget.reportValidity()) event.currentTarget.blur();
              }
            }} /> : <h3>{section.name || "Nuova sezione"}</h3>}
        </div>
        <div className={styles.actions}>
          <div className={styles.categoryNameActions}>
            <Button type="button" variant="ghost" onClick={() => setEditingSectionId(section.id)}>Modifica nome</Button>
            <CategoryVisibilitySwitch name={section.name || "Nuova sezione"} hidden={section.hidden === true}
              onChange={hidden => updateSection(section.id, { hidden })} />
          </div>
          <MoveButtons label={section.name || "sezione"} index={index} count={draft.sections.length}
            onMove={offset => onChange({ ...draft, sections: move(draft.sections, index, offset) })} />
          {section.productIds.length === 0 && <Button type="button" variant="ghost" onClick={() => onChange({
            ...draft, sections: draft.sections.filter(item => item.id !== section.id)
          })}>Rimuovi sezione</Button>}
        </div>
      </div>
      <CategoryDescription value={section.description ?? ""}
        onChange={description => updateSection(section.id, { description: description || undefined })} />
      <AddProductSelect onAdd={type => addProduct(section, undefined, type)} />
      <ul className={styles.productList}>
        {section.productIds.map((id, position) => {
          const product = products.get(id);
          if (!product) return null;
          return <li key={id}>
            <div className={`${styles.productRow} ${editingId === id && !settings ? styles.selectedRow : ""}`}>
              <div>
                <Button type="button" variant="ghost" className={styles.productNameButton} onClick={() => { setEditingId(id); setSettings(null); }}
                  aria-label={`Modifica ${product.name || "prodotto"}`}>{product.name || "Nuovo prodotto"}</Button>
                <p className={`${styles.small} ${styles.ingredientSummary}`}>{ingredientSummary(product)}{!product.available && " · Esaurito"}</p>
              </div>
              <strong className={styles.rowPrice}>{money.format(product.priceCents / 100)}</strong>
              <div className={styles.actions}>
                <MoveButtons label={product.name || "prodotto"} index={position} count={section.productIds.length}
                  onMove={offset => updateSection(section.id, { productIds: move(section.productIds, position, offset) })} />
                <Button type="button" variant="ghost" onClick={() => addProduct(section, product)}
                  aria-label={`Duplica ${product.name || "prodotto"}`} title="Duplica">⧉</Button>
                <Button type="button" variant="ghost" onClick={() => removeProduct(id)}
                  aria-label={`Elimina ${product.name || "prodotto"} dal menu`}
                  aria-expanded={removingId === id} title="Elimina">×</Button>
              </div>
            </div>
            {removingId === id && <fieldset className={styles.confirm}>
              <legend>Eliminare {product.name || "questo prodotto"} dal menu?</legend>
              <p>{published ? "Il prodotto e i suoi abbinamenti saranno rimossi dal menu."
                : "Il prodotto e i suoi abbinamenti saranno rimossi dalla bozza. Pubblica il menu per aggiornare quello visibile ai clienti."}</p>
              {productReferenced(id) && <p role="alert">Rimuovi prima questo prodotto dai Menu e dalle Box che lo utilizzano.</p>}
              <div className={styles.actions}>
                <Button type="button" variant="secondary" disabled={productReferenced(id)} onClick={() => confirmRemoveProduct(id)}>Conferma eliminazione prodotto</Button>
                <Button type="button" variant="ghost" onClick={() => setRemovingId("")}>Annulla</Button>
              </div>
            </fieldset>}
          </li>;
        })}
      </ul>
      <AddProductSelect onAdd={type => addProduct(section, undefined, type)} />
    </section>; })}
    <button type="button" className={`${styles.settingsCard} ${settings === "pizza" ? styles.selectedCard : ""}`} onClick={() => {
      setSettings("pizza"); setEditingId("");
    }}><strong>Impasti e formati</strong><span>{settings === "pizza" ? "In modifica" : "Personalizza"}</span>
      <small>{catalog.doughs.find(item => item.id === catalog.defaults?.doughId)?.name ?? catalog.doughs[0]?.name ?? "Configura impasto"} · {catalog.formats.find(item => item.id === catalog.defaults?.formatId)?.name ?? catalog.formats[0]?.name ?? "formato"}</small>
      <small>Valgono per tutte le pizze. Cambiali solo se offri alternative.</small></button>
    <button type="button" className={`${styles.settingsCard} ${settings === "sandwich" ? styles.selectedCard : ""}`} onClick={() => {
      setSettings("sandwich"); setEditingId("");
    }}><strong>Pane e impasti dei panini</strong><span>{settings === "sandwich" ? "In modifica" : "Personalizza"}</span>
      <small>{sandwichBreadModes[draft.sandwichBreadCatalog?.mode ?? "none"]}</small>
      <small>Valgono per tutti i panini del menu.</small></button>
    <PizzaCustomCard draft={draft} ingredients={ingredients} onChange={onChange} onInventory={onInventory}
      imageGenerator={imageGenerator}
      onRemove={removeProduct} onAdd={() => {
        const section = activeSection ?? { id: crypto.randomUUID(), name: "Pizza custom", productIds: [] };
        if (!activeSection) {
          const entry = createPizzaEntry(catalog, "formula");
          onChange(materializePizzaMenu(syncPizzaInventory({ ...draft, sections: [...draft.sections, { ...section, productIds: [entry.id] }],
            pizzaCatalog: { ...catalog, customEnabled: true, inventoryExtras: true, formulas: [...catalog.formulas, { ...entry, extraOffer: { quota: 0, percent: 0 } }] } }, ingredients)));
        } else addPizza(section, "formula");
      }} />
    {removingId && !draft.products.some(product => product.id === removingId) && <fieldset className={styles.confirm}>
      <legend>Eliminare {catalog.formulas.find(item => item.id === removingId)?.name || "combinazione"} dal menu?</legend>
      <Button type="button" onClick={() => confirmRemoveProduct(removingId)}>Conferma eliminazione prodotto</Button>
      <Button type="button" variant="ghost" onClick={() => setRemovingId("")}>Annulla</Button>
    </fieldset>}
    </div>
    <aside ref={detail} tabIndex={initialProductId ? -1 : undefined} className={styles.menuDetail} aria-label="Scheda di modifica">
      {settings === "sandwich" ? <SandwichSettingsPanel draft={draft} ingredients={ingredients} onChange={onChange} onClose={() => setSettings(null)} />
      : settings === "pizza" ? <PizzaSettingsPanel draft={draft} ingredients={ingredients} onChange={onChange} onClose={() => setSettings(null)} /> : taste ? <PizzaTastePanel storeId={storeId} key={taste.id} draft={draft} taste={taste} ingredients={ingredients} onChange={onChange}
        imageGenerator={content => imageGenerator(taste.id, taste.imageId, content)} published={published}
        headerActions={<span>Pizza</span>} onClose={() => setEditingId("")} onRemove={() => removeProduct(taste.id)} onUpload={file => onUpload(taste.id, file)} />
      : editing && !editing.pizza ? <MenuProductForm key={editing.id} storeId={storeId} product={editing} index={productIndex}
        imageGenerator={content => imageGenerator(editing.id, editing.imageId, content)} published={published}
        ingredients={ingredients} products={draft.products} sections={draft.sections} sectionId={editingSection?.id}
        headerActions={<span>{({ pizza: "Pizza", sandwich: "Panino", product: "Prodotto", box: "Box", meal: "Menu" })[productType(editing)]}</span>}
        onChange={change => onChange({ ...draft, products: draft.products.map(product => product.id === editing.id ? { ...product, ...change } : product) })}
        onMove={sectionId => onChange({ ...draft, sections: draft.sections.map(section => ({ ...section,
          productIds: section.id === sectionId ? [...section.productIds.filter(id => id !== editing.id), editing.id] : section.productIds.filter(id => id !== editing.id)
        })) })} onRemove={() => removeProduct(editing.id)} onClose={() => setEditingId("")} onUpload={file => onUpload(editing.id, file)} />
      : <section className={styles.productEditor}><h3>Il tuo menu, una pizza alla volta</h3><p>Scegli una pizza da modificare oppure personalizza impasti, basi e formati.</p></section>}
    </aside>
  </div>;
}
