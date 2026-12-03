"use client";

import { createDefaultWeeklyOrderSchedule } from "@pizzaos/domain";
import type { IndividualProduct, IndividualStore, StoreAddressApi, StoreAddressCandidate, StoreLogoApi, StoreHeaderApi, IngredientRemovalApi } from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { duplicateIngredientIds, initialInventoryFilters, inventoryUsage, matchesInventoryFilters } from "../inventory-filters";
import { InventoryFilterToolbar } from "./inventory-filter-toolbar";
import { IngredientUsage } from "./ingredient-usage";
import type { MenuAdminApi } from "@pizzaos/domain";
import { IngredientRemovalDialog } from "./ingredient-removal-dialog";
import { InventoryExtraOrderDialog } from "./inventory-extra-order-dialog";
import { MenuFoodFields, MenuRecipeFields } from "../../catalog";
import { StoreAddressField } from "./store-address-field";
import { WeeklyOrderCalendar } from "./weekly-order-calendar";
import { StoreHeaderField } from "./store-header-field";
import { StoreClientPaletteField } from "./store-client-palette-field";
import { StoreLogoField } from "./store-logo-field";
import { useUnsavedChanges } from "../../unsaved-changes";
import { sameStoreValue, storeValueSnapshot } from "../store-comparison";
import { rebaseIngredients } from "../inventory-changes";
import styles from "./individual-operations.module.css";

export type StoreConfigurationSection = "inventory" | "profile";

function withIngredientFood(store: IndividualStore): IndividualStore {
  return { ...store, ingredients: store.ingredients.map(ingredient => ({ ...ingredient, food: ingredient.food ?? { contains: [], mayContain: [] } })) };
}

const storeSnapshot = storeValueSnapshot;

function rebaseSavedStore(local: IndividualStore, submitted: IndividualStore, saved: IndividualStore): IndividualStore {
  const next = { ...local };
  function apply<K extends keyof IndividualStore>(key: K) {
    if (sameStoreValue(local[key], submitted[key])) next[key] = saved[key];
  }
  (Object.keys({ ...local, ...saved }) as (keyof IndividualStore)[]).forEach(apply);
  next.ingredients = rebaseIngredients(local.ingredients, submitted.ingredients, saved.ingredients);
  if (next.orderSchedule && saved.orderSchedule) {
    next.orderSchedule = { ...next.orderSchedule, revision: saved.orderSchedule.revision };
  }
  return next;
}

interface StoreConfigurationProps {
  store: IndividualStore;
  isNew: boolean;
  section: StoreConfigurationSection;
  busy: boolean;
  orderingDomain?: string;
  canPublish?: boolean;
  loadMenuWorkspace?: MenuAdminApi["workspace"];
  productHref?: (menuId: string, productId: string, published: boolean) => string;
  onSearchAddress: StoreAddressApi["searchStoreAddresses"];
  onUploadHeader?: StoreHeaderApi["uploadHeader"];
  onUploadLogo?: StoreLogoApi["uploadLogo"];
  ingredientRemovalApi?: IngredientRemovalApi;
  onIngredientRemoved?: (store: IndividualStore) => void;
  onSave: (draft: IndividualStore, original: IndividualStore, addressConfirmation?: string) => Promise<IndividualStore | boolean | void>;
}

export function StoreConfiguration(props: StoreConfigurationProps) {
  return <StoreConfigurationForm key={props.store.id} {...props} />;
}

function StoreConfigurationForm({ store, isNew, section, busy, orderingDomain, canPublish, loadMenuWorkspace, productHref, onSearchAddress, onSave, onUploadLogo, onUploadHeader, ingredientRemovalApi, onIngredientRemoved }: StoreConfigurationProps) {
  const [original] = useState(store);
  const [draft, setDraft] = useState(() => isNew || section === "inventory" ? withIngredientFood(store) : store);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const automatic = !isNew;
  const [confirmedAddress, setConfirmedAddress] = useState<StoreAddressCandidate | null>(null);
  const baseline = useRef(store);
  const observedStore = useRef(store);
  const savedAddressConfirmation = useRef<string | undefined>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const editingText = useRef(false);
  const inFlight = useRef(false);
  const [queued, setQueued] = useState<{ draft: IndividualStore; addressConfirmation?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [inventoryFilters, setInventoryFilters] = useState(initialInventoryFilters);
  const [editingIngredientId, setEditingIngredientId] = useState<string | null>(null);
  const [removingIngredientId, setRemovingIngredientId] = useState<string | null>(null);
  const [orderingExtras, setOrderingExtras] = useState(false);
  const usedIngredients = useMemo(() => inventoryUsage(draft), [draft]);
  const loadWorkspace = useMemo(() => {
    if (!loadMenuWorkspace) return undefined;
    let request: ReturnType<MenuAdminApi["workspace"]> | undefined;
    return () => {
      request ??= loadMenuWorkspace(store.id).catch((error: unknown) => { request = undefined; throw error; });
      return request;
    };
  }, [loadMenuWorkspace, store]);
  const duplicateIds = useMemo(() => duplicateIngredientIds(draft.ingredients), [draft.ingredients]);
  const visibleIngredientIds = new Set(draft.ingredients.filter(ingredient =>
    ingredient.id === editingIngredientId || matchesInventoryFilters(ingredient, inventoryFilters, usedIngredients, duplicateIds)).map(ingredient => ingredient.id));

  useEffect(() => {
    if (!automatic || !queued || failed || inFlight.current || !form.current?.checkValidity()) return;
    const addressConfirmation = queued.addressConfirmation !== savedAddressConfirmation.current ? queued.addressConfirmation : undefined;
    const comparable = section === "inventory" ? withIngredientFood(baseline.current) : baseline.current;
    if (storeSnapshot(queued.draft) === storeSnapshot(comparable) && !addressConfirmation) return;
    const submitted = queued;
    // Revisions belong to the last canonical response, including events queued before React renders it.
    const submittedDraft: IndividualStore = { ...submitted.draft, configurationRevision: baseline.current.configurationRevision,
      ...(submitted.draft.orderSchedule && baseline.current.orderSchedule ? {
        orderSchedule: { ...submitted.draft.orderSchedule, revision: baseline.current.orderSchedule.revision }
      } : {}) };
    inFlight.current = true;
    setSaving(true);
    void onSave(submittedDraft, baseline.current, addressConfirmation).then(result => {
      if (result === false) { setFailed(true); return; }
      const saved = typeof result === "object" ? result : submittedDraft;
      const displayed = section === "inventory" ? withIngredientFood(saved) : saved;
      const rebased = rebaseSavedStore(draftRef.current, submitted.draft, displayed);
      baseline.current = saved;
      if (addressConfirmation) savedAddressConfirmation.current = addressConfirmation;
      draftRef.current = rebased;
      setDraft(rebased);
      setQueued(current => current === submitted || !current ? null : {
        ...current, draft: rebaseSavedStore(current.draft, submitted.draft, displayed)
      });
    }).catch(() => setFailed(true)).finally(() => {
      inFlight.current = false;
      setSaving(false);
    });
  }, [automatic, queued, failed, saving, onSave, section]);

  function queueSave(next: IndividualStore, addressConfirmation = confirmedAddress?.confirmation) {
    setFailed(false);
    setQueued({ draft: next, addressConfirmation });
  }
  const [address, setAddress] = useState(store.address ?? "");
  const comparableBaseline = isNew || section === "inventory" ? withIngredientFood(baseline.current) : baseline.current;
  const unsaved = saving || failed || busy || storeSnapshot(draft) !== storeSnapshot(comparableBaseline)
    || address.trim() !== (baseline.current.address ?? "").trim();
  useUnsavedChanges(unsaved || removingIngredientId !== null);
  useEffect(() => {
    if (isNew || unsaved || inFlight.current || observedStore.current === store) return;
    // A queued passive effect may run after an input event has already changed
    // the draft ref. Recheck that live draft before applying a remote baseline.
    const currentBaseline = section === "inventory" ? withIngredientFood(baseline.current) : baseline.current;
    if (editingText.current || storeSnapshot(draftRef.current) !== storeSnapshot(currentBaseline)) return;
    observedStore.current = store;
    baseline.current = store;
    const next = section === "inventory" ? withIngredientFood(store) : store;
    draftRef.current = next;
    setDraft(current => storeSnapshot(current) === storeSnapshot(next) ? current : next);
    setAddress(store.address ?? "");
  }, [store, isNew, section, unsaved]);
  const needsConfirmation = (isNew || address.trim() !== (store.address ?? "")) && !confirmedAddress;
  const update = <K extends keyof IndividualStore>(key: K, value: IndividualStore[K], immediate = false) => {
    const next = { ...draftRef.current, [key]: value, ...(key === "logoImageId" ? { logoCrop: null } : {}) };
    draftRef.current = next;
    setDraft(next);
    if (automatic && (immediate || key === "headerImageId" || key === "logoImageId" || key === "logoCrop" || !editingText.current)) queueSave(next);
  };
  function productChange(index: number, change: Partial<IndividualProduct>) { update("products", draft.products.map((product, i) => i === index ? { ...product, ...change } : product)); }
  return <><form ref={form} className={`${styles.page} ${styles.configuration}`}
    onChangeCapture={event => {
      const target = event.target;
      if (target instanceof Element && target.closest('[role="search"]')) return;
      editingText.current = target instanceof HTMLTextAreaElement && target.hasAttribute("data-public-information")
        || target instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(target.type);
    }}
    onClickCapture={event => {
      if (event.target instanceof Element && event.target.closest("button")) editingText.current = false;
    }}
    onBlur={event => {
      if (event.target instanceof Element && event.target.closest('[role="search"]')) return;
      if (!automatic || !(event.target instanceof HTMLInputElement
        || event.target instanceof HTMLTextAreaElement && event.target.hasAttribute("data-public-information"))
        || event.target instanceof HTMLInputElement && ["checkbox", "radio", "search", "file"].includes(event.target.type)) return;
      editingText.current = false;
      queueSave(draftRef.current);
    }} onSubmit={event => {
    event.preventDefault();
    if (automatic) { queueSave(draft); return; }
    if (!busy && !needsConfirmation) void onSave(draft, original, confirmedAddress?.confirmation);
  }}>
    <h2>{isNew ? "Crea una sede" : section === "inventory" ? "Magazzino ingredienti" : "Configurazione della sede"}</h2><p>{!automatic && "Le modifiche vengono applicate quando salvi. "}Le risorse già impegnate dagli ordini devono restare disponibili.</p>
    {(isNew || section === "profile") && <fieldset disabled={busy && !automatic}><legend>Identità e contatti</legend>
    {!isNew && onUploadLogo && <StoreLogoField storeId={store.id} name={draft.name} imageId={draft.logoImageId} onUpload={onUploadLogo}
      crop={draft.logoCrop} backgroundColor={draft.logoBackgroundColor}
      onBackgroundChange={(color, immediate) => update("logoBackgroundColor", color, immediate)} onCropChange={crop => update("logoCrop", crop)}
      onChange={id => update("logoImageId", id)} />}
    {!isNew && <StoreClientPaletteField palette={draft.clientPalette} onChange={(palette, immediate) => update("clientPalette", palette, immediate)} />}
    {!isNew && onUploadHeader && <StoreHeaderField storeId={store.id} imageId={draft.headerImageId}
      onUpload={onUploadHeader} onChange={id => update("headerImageId", id)} />}
    <div className={styles.formGrid}>
      <label>Identificativo sede<input required value={draft.id} disabled={!isNew} pattern="[a-zA-Z0-9_-]+" onChange={event => {
        update("id", event.target.value);
        setConfirmedAddress(null);
      }} /></label>
      <label>Nome sede<input required maxLength={150} value={draft.name} onChange={event => update("name", event.target.value)} /></label>
      {orderingDomain && (store.orderingSubdomain ? <div>
        <p>Sito ordini</p>
        <a href={`https://${store.orderingSubdomain}.${orderingDomain}`}>{store.orderingSubdomain}.{orderingDomain}</a>
      </div> : canPublish && <label>Sottodominio ordini
        <input value={draft.orderingSubdomain ?? ""} maxLength={63} placeholder="lapizzaspeciale"
          pattern={String.raw`[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?`}
          autoCapitalize="none" spellCheck={false} onChange={event => update("orderingSubdomain", event.target.value.toLowerCase() || undefined)} />
        <span>{draft.orderingSubdomain && `${draft.orderingSubdomain}.`}{orderingDomain}. L’indirizzo resta fisso dopo il salvataggio.</span>
      </label>)}
      <label>Fuso orario della sede<input required maxLength={100} value={draft.timeZone ?? "Europe/Rome"} placeholder="Europe/Rome" onChange={event => update("timeZone", event.target.value)} /><span>Usato per il calendario degli ordini e le statistiche.</span></label>
      <label>Email del ristorante<input type="email" value={draft.contactEmail ?? ""} onChange={event => update("contactEmail", event.target.value)} /></label>
      <label>WhatsApp del ristorante<input type="tel" placeholder="+39…" value={draft.contactPhone ?? ""} onChange={event => update("contactPhone", event.target.value)} /></label>
    </div>
    <StoreAddressField key={draft.id} storeId={draft.id} address={address} savedAddress={store.address}
      needsConfirmation={needsConfirmation} onSearch={onSearchAddress}
      onEdit={value => { setAddress(value); setConfirmedAddress(null); }}
      onConfirm={candidate => {
        setAddress(candidate.address);
        setConfirmedAddress(candidate);
        if (automatic) {
          const next = { ...draft, address: candidate.address };
          setDraft(next);
          queueSave(next, candidate.confirmation);
        }
      }} />
    <label className={styles.check}><input type="checkbox" checked={draft.acceptingOrders} onChange={event => update("acceptingOrders", event.target.checked)} />Accetta nuovi ordini</label></fieldset>}

    {(isNew || section === "profile") && <fieldset disabled={busy && !automatic}><legend>Informazioni pubbliche</legend>
      <p>Mostrate nella pagina informazioni del locale. Lascia vuoti i campi che non vuoi pubblicare.</p>
      <div className={styles.formGrid}>
        {([
          ["websiteUrl", "Sito web"], ["facebookUrl", "Facebook"], ["instagramUrl", "Instagram"]
        ] as const).map(([key, label]) => <label key={key}>{label}<input type="url" maxLength={2048}
          value={draft.publicInformation?.[key] ?? ""} onChange={event => {
            const value = event.target.value;
            let valid = value === "";
            try { const url = new URL(value); valid = ["http:", "https:"].includes(url.protocol) && !url.username && !url.password; } catch { /* Empty values remain optional. */ }
            event.target.setCustomValidity(valid ? "" : "Inserisci un link http o https senza credenziali.");
            update("publicInformation", { ...draftRef.current.publicInformation, [key]: value });
          }} /></label>)}
      </div>
      {([
        ["notice", "Avviso informativo"], ["allergenNotice", "Informazioni sugli allergeni"],
        ["services", "Servizi disponibili"], ["paymentMethods", "Metodi di pagamento"]
      ] as const).map(([key, label]) => <label key={key}>{label}<textarea aria-label={label} data-public-information maxLength={2000} rows={3}
        value={draft.publicInformation?.[key] ?? ""} onChange={event => update("publicInformation", { ...draftRef.current.publicInformation, [key]: event.target.value })} /></label>)}
      <p>Servizi e metodi di pagamento descrivono il locale; non modificano le opzioni del checkout.</p>
    </fieldset>}

    {(isNew || section === "profile") && <fieldset disabled={busy && !automatic}><legend>Disponibilità dei prodotti</legend>
      <label>Prodotti con ingredienti esauriti<select value={draft.outOfStockBehavior ?? "disable"} onChange={event => {
        const value = event.target.value;
        if (value === "allow" || value === "disable" || value === "hide") update("outOfStockBehavior", value);
      }}>
        <option value="allow">Visibili e ordinabili</option>
        <option value="disable">Visibili con Esaurito</option>
        <option value="hide">Nascosti</option>
      </select></label>
      <p>La scelta vale quando un ingrediente ha scorta zero. Le scorte vuote non sono tracciate e non bloccano la pubblicazione o gli ordini.</p>
      {draft.outOfStockBehavior === "allow" && <p>I prodotti restano ordinabili anche con ingredienti esauriti. Gli avvisi sono visibili soltanto nell’admin.</p>}
    </fieldset>}

    {(isNew || section === "inventory") && <>
      {!isNew && <button className={styles.secondary} type="button" onClick={() => setOrderingExtras(true)}>Imposta ordine extra</button>}
      {orderingExtras && <InventoryExtraOrderDialog ingredients={draft.ingredients}
        onChange={ingredients => update("ingredients", ingredients, true)} onClose={() => setOrderingExtras(false)} />}
      <InventoryFilterToolbar filters={inventoryFilters} onChange={setInventoryFilters} count={visibleIngredientIds.size}
        total={draft.ingredients.length} allergens={draft.ingredients.flatMap(ingredient => [...(ingredient.food?.contains ?? []), ...(ingredient.food?.mayContain ?? [])])} />
      <fieldset disabled={busy && !automatic}><legend>Magazzino ingredienti</legend><p>Le quantità sono espresse nelle stesse unità delle ricette. La disponibilità per nuovi ordini tiene conto delle riserve. Una scorta vuota non è tracciata; inserisci zero solo se l’ingrediente è esaurito. Il comportamento dei prodotti esauriti si sceglie in Profilo.</p>
      {draft.ingredients.map((ingredient, index) => <div className={styles.productEditor} key={ingredient.id}
        onFocusCapture={() => setEditingIngredientId(ingredient.id)}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setEditingIngredientId(null); }}
        hidden={!visibleIngredientIds.has(ingredient.id)} style={!visibleIngredientIds.has(ingredient.id) ? { display: "none" } : undefined}>
        <div className={`${styles.repeatRow} ${styles.ingredientRow}`}>
          <label>Nome ingrediente {index + 1}<input required value={ingredient.name} onChange={event => update("ingredients", draft.ingredients.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} /></label>
          <label>Scorta {ingredient.name || index + 1}<input type="number" min="0" step="1" placeholder="Da verificare" value={ingredient.stock ?? ""} onChange={event => update("ingredients", draft.ingredients.map((item, i) => i === index ? { ...item, stock: event.target.value === "" ? null : Number(event.target.value) } : item))} /></label>
          <button className={styles.secondary} type="button" disabled={automatic && Boolean(ingredientRemovalApi) && (unsaved || queued !== null)}
            onClick={() => {
              if (automatic && ingredientRemovalApi) setRemovingIngredientId(ingredient.id);
              else update("ingredients", draft.ingredients.filter((_, i) => i !== index));
            }}>Rimuovi ingrediente</button>
        </div>
        <div className={styles.ingredientTools}>
        <label className={styles.check}><input type="checkbox" aria-label={`Possibile extra ${ingredient.name || index + 1}`} checked={ingredient.extra?.enabled ?? false}
          onChange={event => update("ingredients", draft.ingredients.map(item => item.id === ingredient.id ? {
            ...item, extra: { ...item.extra, enabled: event.target.checked, priceCents: item.extra?.priceCents ?? null, dose: item.extra?.dose ?? null }
          } : item))} />Possibile extra</label>
        <IngredientUsage ingredientId={ingredient.id} store={draft} loadWorkspace={loadWorkspace} productHref={productHref} />
        </div>
        {ingredient.extra?.enabled && <div className={styles.formGrid}>
          <label>Prezzo extra {ingredient.name || index + 1} in euro<input type="number" min="0" step="0.01" placeholder="Da verificare"
            value={ingredient.extra.priceCents === null ? "" : ingredient.extra.priceCents / 100}
            onChange={event => update("ingredients", draft.ingredients.map(item => item.id === ingredient.id ? { ...item,
              extra: { ...item.extra, enabled: true, dose: item.extra?.dose ?? null, priceCents: event.target.value === "" ? null : Math.round(Number(event.target.value) * 100) }
            } : item))} /></label>
          <label>Dose per aggiunta {ingredient.name || index + 1}<input type="number" min="1" step="1" placeholder="Da verificare"
            value={ingredient.extra.dose ?? ""} onChange={event => update("ingredients", draft.ingredients.map(item => item.id === ingredient.id ? { ...item,
              extra: { ...item.extra, enabled: true, priceCents: item.extra?.priceCents ?? null, dose: event.target.value === "" ? null : Number(event.target.value) }
            } : item))} /></label>
        </div>}
        <MenuFoodFields food={ingredient.food} onChange={food => update("ingredients", draft.ingredients.map(item =>
          item.id === ingredient.id ? { ...item, food } : item))} />
      </div>)}<button className={styles.secondary} type="button" onClick={() => {
        setInventoryFilters(initialInventoryFilters);
        update("ingredients", [...draft.ingredients, { id: crypto.randomUUID(), name: "", stock: 0, food: { contains: [], mayContain: [] } }]);
      }}>Aggiungi ingrediente</button>
    </fieldset></>}

    {isNew && <fieldset disabled={busy && !automatic}><legend>Menu e prodotti</legend>
      {draft.products.map((product, index) => <article className={styles.productEditor} key={product.id}><h3>{product.name || `Nuovo prodotto ${index + 1}`}</h3><div className={styles.formGrid}>
        <label>Nome prodotto {index + 1}<input required value={product.name} onChange={event => productChange(index, { name: event.target.value })} /></label>
        <label>Prezzo prodotto {index + 1} in centesimi<input required type="number" min="0" step="1" value={product.priceCents} onChange={event => productChange(index, { priceCents: Number(event.target.value) })} /></label>
      </div><label>Descrizione prodotto {index + 1}<textarea maxLength={2000} value={product.description} onChange={event => productChange(index, { description: event.target.value })} /></label>
        <label>Allergeni prodotto {index + 1}, separati da virgola<input value={product.allergens.join(", ")} onChange={event => productChange(index, { allergens: event.target.value.split(",").map(value => value.trim()) })} onBlur={() => productChange(index, { allergens: product.allergens.filter(Boolean) })} /></label>
        <label className={styles.check}><input type="checkbox" checked={product.available} onChange={event => productChange(index, { available: event.target.checked })} />Prodotto {index + 1} disponibile</label>
        <MenuRecipeFields label={`Ricetta ${product.name || index + 1}`} ingredients={draft.ingredients} recipe={product.ingredients} onChange={ingredients => productChange(index, { ingredients })} />
        {product.options.map((option, optionIndex) => <fieldset className={styles.optionEditor} key={option.id}><legend>Personalizzazione {optionIndex + 1}</legend><div className={styles.formGrid}>
          <label>Nome opzione {index + 1}.{optionIndex + 1}<input required value={option.name} onChange={event => productChange(index, { options: product.options.map((item, i) => i === optionIndex ? { ...item, name: event.target.value } : item) })} /></label>
          <label>Supplemento opzione {index + 1}.{optionIndex + 1} in centesimi<input type="number" required min="0" step="1" value={option.priceCents} onChange={event => productChange(index, { options: product.options.map((item, i) => i === optionIndex ? { ...item, priceCents: Number(event.target.value) } : item) })} /></label>
        </div><MenuRecipeFields label={`Ingredienti aggiuntivi ${option.name || optionIndex + 1}`} ingredients={draft.ingredients} recipe={option.ingredients} onChange={ingredients => productChange(index, { options: product.options.map((item, i) => i === optionIndex ? { ...item, ingredients } : item) })} />
          <button className={styles.secondary} type="button" onClick={() => productChange(index, { options: product.options.filter((_, i) => i !== optionIndex) })}>Rimuovi opzione</button>
        </fieldset>)}
        <div className={styles.actions}><button className={styles.danger} type="button" onClick={() => update("products", draft.products.filter((_, i) => i !== index))}>Rimuovi prodotto</button></div>
      </article>)}
      <button className={styles.secondary} type="button" onClick={() => update("products", [...draft.products, { id: crypto.randomUUID(), name: "", description: "", priceCents: 0, available: true, allergens: [], ingredients: {}, options: [] }])}>Aggiungi prodotto</button>
    </fieldset>}

    {(isNew || section === "profile") && <fieldset disabled={busy && !automatic}><legend>Fasce orarie e capacità</legend>
      <WeeklyOrderCalendar schedule={draft.orderSchedule ?? createDefaultWeeklyOrderSchedule()}
        protectedDates={store.protectedOrderDates ?? []} timeZone={draft.timeZone ?? "Europe/Rome"}
        onChange={schedule => update("orderSchedule", schedule)} />
    </fieldset>}

    {(isNew || section === "profile") && <fieldset disabled={busy && !automatic}><legend>Zone di consegna</legend><p>Il raggio è calcolato dalla sede. Il minimo riguarda i prodotti, prima del costo di consegna.</p>
      {draft.deliveryBands.map((band, index) => <div className={styles.repeatRow} key={index}>
        <label>Raggio massimo fascia {index + 1} in km<input required type="number" min="0.1" step="0.1" value={band.upToKm} onChange={event => update("deliveryBands", draft.deliveryBands.map((item, i) => i === index ? { ...item, upToKm: Number(event.target.value) } : item))} /></label>
        <label>Costo consegna fascia {index + 1} in centesimi<input required type="number" min="0" step="1" value={band.feeCents} onChange={event => update("deliveryBands", draft.deliveryBands.map((item, i) => i === index ? { ...item, feeCents: Number(event.target.value) } : item))} /></label>
        <label>Ordine minimo fascia {index + 1} in centesimi<input required type="number" min="0" step="1" value={band.minimumCents} onChange={event => update("deliveryBands", draft.deliveryBands.map((item, i) => i === index ? { ...item, minimumCents: Number(event.target.value) } : item))} /></label>
        <button className={styles.secondary} type="button" onClick={() => update("deliveryBands", draft.deliveryBands.filter((_, i) => i !== index))}>Rimuovi zona</button>
      </div>)}<button className={styles.secondary} type="button" onClick={() => update("deliveryBands", [...draft.deliveryBands, { upToKm: (draft.deliveryBands.at(-1)?.upToKm ?? 0) + 1, feeCents: 0, minimumCents: 0 }])}>Aggiungi zona di consegna</button>
    </fieldset>}
    {automatic ? failed && <button type="button" onClick={() => queueSave(draft)}>Riprova salvataggio</button>
      : <button type="submit" disabled={busy || needsConfirmation}>{busy ? "Salvataggio…" : isNew ? "Crea sede" : "Salva configurazione"}</button>}
  </form>
    {removingIngredientId && ingredientRemovalApi && <IngredientRemovalDialog api={ingredientRemovalApi} storeId={draft.id} ingredientId={removingIngredientId}
      onClose={() => setRemovingIngredientId(null)} onRemoved={saved => {
        const next = withIngredientFood(saved);
        baseline.current = saved;
        observedStore.current = store;
        draftRef.current = next;
        setQueued(null);
        setFailed(false);
        setDraft(next);
        setRemovingIngredientId(null);
        onIngredientRemoved?.(saved);
      }} />}
  </>;
}
