"use client";

import { InventoryQuantities } from "./inventory-quantities";
import { compatibleUnits, isMeasureUnit, measureUnits } from "@pizzaos/domain";
import { createDefaultWeeklyOrderSchedule, isOrderingSubdomain } from "@pizzaos/domain";
import type { InventoryApi, InventoryMutation, IndividualProduct, IndividualStore, StoreAddressApi, StoreAddressCandidate, StoreLogoApi, StoreHeaderApi, IngredientRemovalApi } from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { duplicateIngredientIds, initialInventoryFilters, inventoryUsage, matchesInventoryFilters } from "../inventory-filters";
import { InventoryFilterToolbar } from "./inventory-filter-toolbar";
import { IngredientUsage } from "./ingredient-usage";
import type { MenuAdminApi } from "@pizzaos/domain";
import { IngredientRemovalDialog } from "./ingredient-removal-dialog";
import { InventoryAiDialog } from "./inventory-ai-dialog";
import ai from "./inventory-ai.module.css";
import { InventoryExtraOrderDialog } from "./inventory-extra-order-dialog";
import { MenuFoodFields, MenuRecipeFields } from "../../catalog";
import { StoreAddressField } from "./store-address-field";
import { WeeklyOrderCalendar } from "./weekly-order-calendar";
import { StoreHeaderField } from "./store-header-field";
import { StoreClientPaletteField } from "./store-client-palette-field";
import { StoreLogoField } from "./store-logo-field";
import { useUnsavedChanges } from "../../unsaved-changes";
import { sameStoreValue } from "../store-comparison";
import { classifyStoreFailure, rebaseSavedStore, withIngredientFood } from "../store-draft";
import { useAutosaveController, type Reconciliation } from "../../autosave";
import { useAdminToast } from "../../notifications";
import styles from "./individual-operations.module.css";

export type StoreConfigurationSection = "inventory" | "profile";

interface ConfigurationDraft { store: IndividualStore; confirmation?: string; confirmedSubdomain?: string; }
interface ConfigurationChange { draft: IndividualStore; original: IndividualStore; confirmation?: string; recordedConfirmation?: string; }

interface StoreConfigurationProps {
  planningHref?: string;
  onPlanning?: () => void;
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
  onReconcile?: (draft: IndividualStore, original: IndividualStore) => Promise<Reconciliation<IndividualStore>>;
  onSaved?: () => void;
  generateQuantities?: InventoryApi["suggestQuantities"];
  generateAllergens?: InventoryApi["suggestAllergens"];
  onSave: (draft: IndividualStore, original: IndividualStore, addressConfirmation?: string, reviewed?: InventoryMutation) => Promise<IndividualStore | boolean | void>;
}

function validPublicLink(value: string) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function StoreConfiguration(props: StoreConfigurationProps) {
  return <StoreConfigurationForm key={props.store.id} {...props} />;
}

function StoreConfigurationForm({ generateQuantities, generateAllergens, planningHref, onPlanning, store, isNew, section, busy, orderingDomain, canPublish, loadMenuWorkspace, productHref, onSearchAddress, onSave, onReconcile, onSaved, onUploadLogo, onUploadHeader, ingredientRemovalApi, onIngredientRemoved }: StoreConfigurationProps) {
  const [original] = useState(store);
  const [aiOpen, setAiOpen] = useState<{ quantities: boolean; revision?: string } | null>(null);
  const generate = aiOpen?.quantities ? generateQuantities : generateAllergens;
  const automatic = !isNew;
  const [confirmedAddress, setConfirmedAddress] = useState<StoreAddressCandidate | null>(null);
  const [subdomain, setSubdomain] = useState("");
  const observedStore = useRef(store);
  const form = useRef<HTMLFormElement>(null);
  const editingText = useRef(false);
  const draftRef = useRef(store);
  const notify = useAdminToast();
  const pendingSuccess = useRef(false);
  const [initial] = useState<ConfigurationDraft>(() => ({ store }));
  const { controller, snapshot } = useAutosaveController<ConfigurationDraft, ConfigurationChange>(initial, {
    same: (left, right) => left.confirmedSubdomain === right.confirmedSubdomain && left.confirmation === right.confirmation && sameStoreValue(
      isNew || section === "inventory" ? withIngredientFood(left.store) : left.store,
      isNew || section === "inventory" ? withIngredientFood(right.store) : right.store
    ),
    canSave: () => automatic && draftRef.current.ingredients.every(ingredient => ingredient.name.trim().length > 0) && form.current?.checkValidity() === true,
    classify: classifyStoreFailure,
    changes: (baseline, queued) => {
      const confirmation = queued.confirmation !== baseline.confirmation ? queued.confirmation : undefined;
      const confirmedSubdomain = baseline.store.orderingSubdomain ? undefined : queued.confirmedSubdomain;
      if (sameStoreValue(section === "inventory" ? withIngredientFood(baseline.store) : baseline.store, section === "inventory" ? withIngredientFood(queued.store) : queued.store) && !confirmation && !confirmedSubdomain) return null;
      const draft = { ...queued.store, configurationRevision: baseline.store.configurationRevision,
        ...(confirmedSubdomain ? { orderingSubdomain: confirmedSubdomain } : {}),
        ...(queued.store.orderSchedule && baseline.store.orderSchedule ? {
          orderSchedule: { ...queued.store.orderSchedule, revision: baseline.store.orderSchedule.revision }
        } : {}) };
      return { draft, original: baseline.store, confirmation, recordedConfirmation: queued.confirmation };
    },
    save: async change => {
      const result = await onSave(change.draft, change.original, change.confirmation);
      if (result === false) return false;
      pendingSuccess.current = true;
      const saved = typeof result === "object" && result ? result : change.draft;
      return { store: saved, confirmation: change.recordedConfirmation };
    },
    rebase: (local, submitted, saved) => ({
      store: rebaseSavedStore(local.store, submitted.store, saved.store),
      confirmation: local.confirmation === submitted.confirmation ? saved.confirmation : local.confirmation,
      confirmedSubdomain: saved.store.orderingSubdomain ? undefined : local.confirmedSubdomain
    }),
    ...(onReconcile ? { reconcile: async (baseline: ConfigurationDraft, submitted: ConfigurationDraft, change: ConfigurationChange) => {
      const result = await onReconcile(change.draft, baseline.store);
      if (result.kind === "confirmed") pendingSuccess.current = true;
      return result.kind === "confirmed" ? { kind: "confirmed" as const, value: {
        store: result.value,
        confirmation: submitted.confirmation
      } } : result;
    } } : {})
  });
  const draft = useMemo(() => isNew || section === "inventory" ? withIngredientFood(snapshot.draft.store) : snapshot.draft.store, [snapshot.draft.store, isNew, section]);
  const baseline = snapshot.baseline.store;
  const queued = snapshot.queued;
  const failed = ["failed", "conflict", "uncertain"].includes(snapshot.state);
  draftRef.current = draft;
  function setDraft(update: IndividualStore | ((current: IndividualStore) => IndividualStore)) {
    const current = controller.getSnapshot().draft;
    const next = typeof update === "function" ? update(current.store) : update;
    draftRef.current = next;
    controller.setDraft({ ...current, store: next });
  }
  function queueSave(next: IndividualStore, confirmation = confirmedAddress?.confirmation, confirmedSubdomain?: string) {
    const current = controller.getSnapshot();
    const services = next.orderSchedule?.services;
    if (services && (services.interval < 5 || services.age < 1 ||
        services.ovens.some(oven => !oven.size || !oven.cycle) ||
        [...services.week, ...Object.values(services.exceptions)].some(day =>
          day.changes?.some(c=>c.ovens.some(oven=>!oven.size||!oven.cycle)) || [day.kitchen, day.pickup, day.delivery,day.changes??[]].some(ranges =>
            ranges.some((range, i) => range.from < 0 || range.until <= range.from ||
              ranges.some((other, j) => i !== j && range.from < other.until && other.from < range.until)))))) return;
    const pendingSubdomain = ["pending", "saving"].includes(current.state) ? current.draft.confirmedSubdomain : undefined;
    controller.enqueue({ store: next, confirmation, confirmedSubdomain: confirmedSubdomain ?? pendingSubdomain });
  }
  useEffect(() => {
    if (failed) pendingSuccess.current = false;
    if (snapshot.error instanceof Error) notify(snapshot.error.message, "error");
  }, [snapshot.error, failed, notify]);
  useEffect(() => {
    if (pendingSuccess.current && snapshot.state === "idle" && !snapshot.hasUnsavedChanges) {
      pendingSuccess.current = false;
      onSaved?.();
    }
  }, [snapshot.state, snapshot.hasUnsavedChanges, onSaved]);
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

  const [address, setAddressState] = useState(store.address ?? "");
  const addressRef = useRef(address);
  addressRef.current = address;
  function setAddress(value: string) { addressRef.current = value; setAddressState(value); }
  const unsaved = snapshot.hasUnsavedChanges || busy || address.trim() !== (baseline.address ?? "").trim();
  const assignedSubdomain = store.orderingSubdomain ?? baseline.orderingSubdomain;
  const subdomainPending = Boolean(snapshot.draft.confirmedSubdomain) && !failed;
  const canRetryProfile = failed && (assignedSubdomain || !snapshot.draft.confirmedSubdomain
    || !sameStoreValue(draft, baseline) || snapshot.draft.confirmation !== snapshot.baseline.confirmation);
  useUnsavedChanges(Boolean(aiOpen) || unsaved || removingIngredientId !== null || (!assignedSubdomain && Boolean(subdomain)));
  useEffect(() => {
    if (isNew || busy || unsaved || observedStore.current === store || editingText.current) return;
    if (addressRef.current.trim() !== (controller.getSnapshot().baseline.store.address ?? "").trim()) return;
    const next = section === "inventory" ? withIngredientFood(store) : store;
    if (!controller.receiveRemote({ store, confirmation: controller.getSnapshot().baseline.confirmation })) return;
    observedStore.current = store;
    draftRef.current = next;
    addressRef.current = store.address ?? "";
    setAddressState(store.address ?? "");
  }, [store, isNew, section, busy, unsaved, controller]);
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
      if (target instanceof Element && target.closest('[role="search"], [data-explicit-subdomain]')) return;
      editingText.current = target instanceof HTMLTextAreaElement && target.hasAttribute("data-public-information")
        || target instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(target.type);
    }}
    onClickCapture={event => {
      if (event.target instanceof Element && event.target.closest("button")) editingText.current = false;
    }}
    onBlur={event => {
      if (event.target instanceof Element && event.target.closest('[role="search"], [data-explicit-subdomain]')) return;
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
    <div className={!isNew && section === "inventory" ? styles.configurationHeader : undefined}>
      <div><h2>{isNew ? "Crea una sede" : section === "inventory" ? "Magazzino ingredienti" : "Configurazione della sede"}</h2><p>{!automatic && "Le modifiche vengono applicate quando salvi. "}Le risorse già impegnate dagli ordini devono restare disponibili.</p></div>
      {!isNew && section === "inventory" && <section className={ai.tools}><button className={`${styles.secondary} ${styles.extraOrderButton}`} type="button" onClick={() => setOrderingExtras(true)}>
        <span>Ordine di visualizzazione<br /> degli ingredienti extra</span>
      </button>
      {generateAllergens && <button className={ai.ai} type="button" disabled={unsaved || Boolean(queued) || !draft.ingredients.length}
        onClick={() => setAiOpen({ quantities: false })}><span aria-hidden="true">✦</span> Allergeni AI</button>}
      {generateQuantities && <button className={ai.ai} type="button" disabled={unsaved || Boolean(queued) || !draft.ingredients.length}
        onClick={() => setAiOpen({ quantities: true, revision: baseline.configurationRevision })}><span aria-hidden="true">✦</span> Unità e Quantità AI</button>}
      </section>}
    </div>
    {(isNew || section === "profile") && <fieldset id="profile-identity" tabIndex={-1} disabled={busy && !automatic}><legend>Identità e contatti</legend>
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
      {orderingDomain && (assignedSubdomain ? <div>
        <p>Sito ordini</p>
        <a href={`https://${assignedSubdomain}.${orderingDomain}`}>{assignedSubdomain}.{orderingDomain}</a>
      </div> : canPublish && (automatic ? <div data-explicit-subdomain>
        <label>Sottodominio ordini
          <input value={subdomain} maxLength={63} placeholder="lapizzaspeciale" disabled={subdomainPending}
            autoCapitalize="none" spellCheck={false} onChange={event => setSubdomain(event.target.value.toLowerCase())}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
          <span>{subdomain && `${subdomain}.`}{orderingDomain}. L’indirizzo resta fisso dopo il salvataggio.</span>
        </label>
        <button type="button" disabled={subdomainPending || !isOrderingSubdomain(subdomain)}
          onClick={() => queueSave(draftRef.current, confirmedAddress?.confirmation, subdomain)}>Salva e conferma</button>
      </div> : <label>Sottodominio ordini
        <input value={draft.orderingSubdomain ?? ""} maxLength={63} placeholder="lapizzaspeciale"
          pattern={String.raw`[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?`}
          autoCapitalize="none" spellCheck={false} onChange={event => update("orderingSubdomain", event.target.value.toLowerCase() || undefined)} />
        <span>{draft.orderingSubdomain && `${draft.orderingSubdomain}.`}{orderingDomain}. L’indirizzo resta fisso dopo il salvataggio.</span>
      </label>))}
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
            event.target.setCustomValidity(validPublicLink(value) ? "" : "Inserisci un link http o https senza credenziali.");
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
          <label>Unità di misura<select aria-label={`Unità di misura ${ingredient.name || index + 1}`} value={ingredient.unit ?? "pz"}
            disabled={automatic && (unsaved || queued) && store.ingredients.some(item => item.id === ingredient.id)}
            onChange={event => {
              const unit = event.target.value;
              if (!isMeasureUnit(unit)) return;
              const from = ingredient.unit ?? "pz";
              if (!compatibleUnits(from, unit) && store.ingredients.some(item => item.id === ingredient.id)) {
                if (!window.confirm([`${ingredient.name} · ${from} → ${unit}`, "Giacenza e dosi, incluse bozze ed extra, manterranno gli stessi numeri."].join("\n"))) return;
              }
              update("ingredients", draft.ingredients.map(item => item.id === ingredient.id ? { ...item, unit } : item), true);
            }}>{measureUnits.map(unit => <option key={unit}>{unit}</option>)}</select></label>
          <InventoryQuantities ingredient={ingredient} reserved={draft.reservedIngredients?.[ingredient.id] ?? 0}
            index={index} onChange={change => update("ingredients", draft.ingredients.map((item, i) => i === index ? { ...item, ...change } : item))} />
          <button className={styles.secondary} type="button" disabled={automatic && Boolean(ingredientRemovalApi) && (unsaved || queued)}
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
        <div className={styles.preparation} role="group" aria-label={`Preparazione abituale ${ingredient.name || index + 1}`}>
          <strong>Preparazione abituale</strong>
          <div>{([["in_cooking", "In cottura"], ["post_cooking", "Post cottura"], ["separate", "A parte"]] as const).map(([value, label]) =>
            <button type="button" key={value} aria-pressed={(ingredient.preparation ?? "in_cooking") === value}
              onClick={() => { if ((ingredient.preparation ?? "in_cooking") !== value) update("ingredients", draft.ingredients.map(item => item.id === ingredient.id ? { ...item, preparation: value } : item), true); }}>{label}</button>
          )}</div>
        </div>
        </div>
        {ingredient.extra?.enabled && <div className={styles.formGrid}>
          <label>Prezzo extra {ingredient.name || index + 1} in euro<input type="number" min="0" step="0.01" placeholder="Da verificare"
            value={ingredient.extra.priceCents === null ? "" : ingredient.extra.priceCents / 100}
            onChange={event => update("ingredients", draft.ingredients.map(item => item.id === ingredient.id ? { ...item,
              extra: { ...item.extra, enabled: true, dose: item.extra?.dose ?? null, priceCents: event.target.value === "" ? null : Math.round(Number(event.target.value) * 100) }
            } : item))} /></label>
        </div>}
        <MenuFoodFields food={ingredient.food} onChange={food => update("ingredients", draft.ingredients.map(item =>
          item.id === ingredient.id ? { ...item, food } : item))} />
      </div>)}<button className={styles.secondary} type="button" onClick={() => {
        setInventoryFilters(initialInventoryFilters);
        update("ingredients", [...draft.ingredients, { id: crypto.randomUUID(), name: "", stock: 0, productDose: null, food: { contains: [], mayContain: [] } }]);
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

    {(isNew || section === "profile") && <fieldset id="profile-schedule" tabIndex={-1} disabled={busy && !automatic}><legend>Orari di servizio</legend>
      {onPlanning ? <button className={styles.secondary} type="button" onClick={onPlanning}>Pianificazione di cucina e consegne</button>
        : planningHref && <a href={planningHref}>Pianificazione di cucina e consegne</a>}
      <WeeklyOrderCalendar schedule={draft.orderSchedule ?? createDefaultWeeklyOrderSchedule()}
        protectedDates={store.protectedOrderDates ?? []} timeZone={draft.timeZone ?? "Europe/Rome"}
        onChange={schedule => update("orderSchedule", schedule)} />
    </fieldset>}

    {(isNew || section === "profile") && <fieldset id="profile-delivery" tabIndex={-1} disabled={busy && !automatic}><legend>Zone di consegna</legend><p>Il raggio è calcolato dalla sede. Il minimo riguarda i prodotti, prima del costo di consegna.</p>
      {draft.deliveryBands.map((band, index) => <div className={`${styles.repeatRow} ${styles.deliveryBandRow}`} key={index}>
        <label>Raggio massimo fascia {index + 1} in km<input required type="number" min="0.1" step="0.1" value={band.upToKm} onChange={event => update("deliveryBands", draft.deliveryBands.map((item, i) => i === index ? { ...item, upToKm: Number(event.target.value) } : item))} /></label>
        <label>Costo consegna fascia {index + 1} in centesimi<input required type="number" min="0" step="1" value={band.feeCents} onChange={event => update("deliveryBands", draft.deliveryBands.map((item, i) => i === index ? { ...item, feeCents: Number(event.target.value) } : item))} /></label>
        <label>Ordine minimo fascia {index + 1} in centesimi<input required type="number" min="0" step="1" value={band.minimumCents} onChange={event => update("deliveryBands", draft.deliveryBands.map((item, i) => i === index ? { ...item, minimumCents: Number(event.target.value) } : item))} /></label>
        <button className={styles.secondary} type="button" onClick={() => update("deliveryBands", draft.deliveryBands.filter((_, i) => i !== index))}>Rimuovi zona</button>
      </div>)}<button className={styles.secondary} type="button" onClick={() => update("deliveryBands", [...draft.deliveryBands, { upToKm: (draft.deliveryBands.at(-1)?.upToKm ?? 0) + 1, feeCents: 0, minimumCents: 0 }])}>Aggiungi zona di consegna</button>
    </fieldset>}
    {automatic ? canRetryProfile && <button type="button" onClick={() => queueSave(draft)}>Riprova salvataggio</button>
      : <button type="submit" disabled={busy || needsConfirmation}>{busy ? "Salvataggio…" : isNew ? "Crea sede" : "Salva configurazione"}</button>}
  </form>
    {aiOpen && generate && <InventoryAiDialog storeId={store.id} ingredients={draft.ingredients} generate={generate} quantities={aiOpen.quantities}
      revisionChanged={aiOpen.revision !== baseline.configurationRevision}
      onClose={() => setAiOpen(null)} onConfirm={async updates => {
        if (controller.getSnapshot().hasUnsavedChanges) throw new Error();
        const saved = await onSave(draft, baseline, undefined, { updates, creations: [],
          ...(updates.some(update => update.changes.unit) ? { expectedRevision: aiOpen.revision } : {}) });
        if (!saved || typeof saved !== "object" || controller.getSnapshot().hasUnsavedChanges) throw new Error();
        observedStore.current = store;
        draftRef.current = withIngredientFood(saved);
        setAddress(saved.address ?? "");
        controller.reset({ store: saved, confirmation: controller.getSnapshot().baseline.confirmation });
        onSaved?.();
      }} />}
    {removingIngredientId && ingredientRemovalApi && <IngredientRemovalDialog api={ingredientRemovalApi} storeId={draft.id} ingredientId={removingIngredientId}
      onClose={() => setRemovingIngredientId(null)} onRemoved={saved => {
        const next = withIngredientFood(saved);
        pendingSuccess.current = false;
        observedStore.current = store;
        draftRef.current = next;
        controller.reset({ store: saved, confirmation: controller.getSnapshot().baseline.confirmation });
        setRemovingIngredientId(null);
        onIngredientRemoved?.(saved);
      }} />}
  </>;
}
