"use client";

import type { IndividualIngredient, MenuAdminApi, MenuDraft, MenuWorkspace, OutOfStockBehavior, StoreClientPalette } from "@pizzaos/domain";
import { materializePizzaMenu, syncPizzaInventory } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { useAdminToast } from "../../notifications";
import { useConfirmNavigation, useUnsavedChanges } from "../../unsaved-changes";
import { projectSandwichMenu } from "../sandwich-menu";
import { MenuDraftEditor } from "./menu-draft-editor";
import { MenuPreview } from "./menu-preview";
import { MenuExtraChanges } from "./menu-extra-changes";
import { PublishedMenuEditor } from "./published-menu-editor";
import styles from "./operational-catalog.module.css";

function message(failure: unknown) {
  return failure instanceof Error ? failure.message : "Operazione non riuscita. Riprova.";
}

function isTextEdit(event: SyntheticEvent) {
  const target = event.target;
  return target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement
    && !["checkbox", "radio", "file", "button", "submit"].includes(target.type);
}

export function OperationalCatalog({ api, storeId, ingredients, onPublished, onInventory, loadIngredients, outOfStockBehavior, refreshVersion = 0, initialProduct, palette }: {
  api: MenuAdminApi;
  storeId: string;
  ingredients: readonly IndividualIngredient[];
  onPublished: () => void;
  onInventory?: () => void;
  loadIngredients?: (storeId: string) => Promise<readonly IndividualIngredient[]>;
  outOfStockBehavior?: OutOfStockBehavior;
  refreshVersion?: number;
  initialProduct?: { menuId: string; productId: string; published?: boolean };
  palette?: StoreClientPalette | null;
}) {
  const showToast = useAdminToast();
  const confirmNavigation = useConfirmNavigation();
  const suggestionEdits = useRef(new Set<string>());
  const [suggestionsDirty, setSuggestionsDirty] = useState(false);
  const [publishedDirty, setPublishedDirty] = useState(false);
  const suggestionsChanged = useCallback((productId: string, dirty: boolean) => {
    if (dirty) suggestionEdits.current.add(productId); else suggestionEdits.current.delete(productId);
    setSuggestionsDirty(suggestionEdits.current.size > 0);
  }, []);
  const suggestionsSaved = useCallback((updated: MenuWorkspace) => {
    setWorkspace(current => !current || current.revision <= updated.revision ? updated : current);
    onPublished();
  }, [onPublished]);
  const [workspace, setWorkspace] = useState<MenuWorkspace | null>(null);
  const [edits, setEdits] = useState<Record<string, MenuDraft>>({});
  const [queued, setQueued] = useState<Record<string, MenuDraft>>({});
  const editingText = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialProduct?.published ? null : initialProduct?.menuId ?? null);
  const [viewPreview, setViewPreview] = useState(() => Boolean(api.updatePublished) && (!initialProduct || initialProduct.published === true));
  const [confirmation, setConfirmation] = useState<"publish" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [failedDraft, setFailedDraft] = useState<MenuDraft | null>(null);
  const saveInFlight = useRef(false);
  const unsaved = useRef(false);
  unsaved.current = suggestionsDirty || publishedDirty || busy || saving || Object.keys(edits).length > 0 || failedDraft !== null;
  const publishDialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [publicationReview, setPublicationReview] = useState<{ draft: MenuDraft; ingredients: readonly IndividualIngredient[];
    promotionImpact?: { promotions: { id: string; title: string }[]; promotionRevision: string } } | null>(null);

  useEffect(() => {
    if (!confirmation) return;
    const dialog = confirmation === "publish" ? publishDialog.current : deleteDialog.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, [confirmation]);

  useEffect(() => {
    const draft = Object.values(queued)[0];
    if (!workspace || !draft || busy || saveInFlight.current || draft === failedDraft) return;
    saveInFlight.current = true;
    setSaving(true);
    setError("");
    void api.saveDraft(storeId, workspace.revision, draft).then(updated => {
      setWorkspace(updated);
      setFailedDraft(null);
      setQueued(current => {
        if (current[draft.id] !== draft) return current;
        const next = { ...current };
        delete next[draft.id];
        return next;
      });
      setEdits(current => {
        if (current[draft.id] !== draft) return current;
        const next = { ...current };
        delete next[draft.id];
        return next;
      });
      showToast("Bozza salvata.", "success");
    }).catch((failure: unknown) => {
      const text = message(failure);
      setFailedDraft(draft);
      setError(text);
      showToast(text, "error");
    }).finally(() => {
      saveInFlight.current = false;
      setSaving(false);
    });
  }, [api, busy, queued, failedDraft, saving, showToast, storeId, workspace]);

  useEffect(() => {
    if (unsaved.current) return;
    let active = true;
    void api.workspace(storeId).then(result => {
      if (active && !suggestionEdits.current.size) setWorkspace(current => !current || current.revision <= result.revision ? result : current);
    }).catch((failure: unknown) => {
      if (active) { setError(message(failure)); showToast(message(failure), "error"); }
    });
    return () => { active = false; };
  }, [api, showToast, storeId, reload, refreshVersion, publishedDirty]);

  function select(id: string | null) {
    if ((suggestionEdits.current.size || publishedDirty) && !confirmNavigation()) return false;
    setSelectedId(id);
    setViewPreview(id === null && Boolean(api.updatePublished));
    setConfirmation(null);
    return true;
  }

  function change(source: MenuDraft) {
    const draft = projectSandwichMenu(source, ingredients);
    setEdits(current => ({ ...current, [draft.id]: draft }));
    if (!editingText.current) setQueued(current => ({ ...current, [draft.id]: draft }));
  }

  function reloadWorkspace() {
    if (!select(null)) return;
    setWorkspace(null);
    setError("");
    setEdits({});
    setQueued({});
    editingText.current = false;
    setFailedDraft(null);
    setReload(version => version + 1);
  }

  function newDraft(source?: MenuDraft) {
    const draft: MenuDraft = source
      ? { ...structuredClone(source), id: crypto.randomUUID(), name: `Copia di ${source.name}` }
      : { id: crypto.randomUUID(), name: "Nuovo menu", sections: [], products: [] };
    change(draft);
    select(draft.id);
  }

  async function perform(operation: () => Promise<void>, errorPlacement: "toast" | "dialog" = "toast") {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (failure) {
      const text = message(failure);
      setError(text);
      if (errorPlacement === "toast") showToast(text, "error");
    } finally {
      setBusy(false);
    }
  }

  const selectedDraft = selectedId && (edits[selectedId] ?? workspace?.drafts.find(draft => draft.id === selectedId));
  const menuSource = selectedDraft || workspace?.published;
  const menu = useMemo(() => menuSource ? projectSandwichMenu(menuSource, ingredients) : undefined, [menuSource, ingredients]);
  const dirty = Object.keys(edits).length > 0;
  const pending = busy || saving || dirty;
  useUnsavedChanges(pending || failedDraft !== null);

  async function reviewPublication() {
    if (!selectedDraft || !workspace || pending) return;
    setPublicationReview(null);
    setConfirmation("publish");
    await perform(async () => {
      const [latest, promotionImpact] = await Promise.all([
        loadIngredients ? loadIngredients(storeId) : Promise.resolve(ingredients),
        api.previewPublication?.(storeId, workspace.revision, selectedDraft.id)
      ]);
      setPublicationReview({ draft: selectedDraft, ingredients: latest, promotionImpact });
    }, "dialog");
  }

  const reviewedMenu = useMemo(() => publicationReview && syncPizzaInventory(publicationReview.draft, publicationReview.ingredients), [publicationReview]);
  const extrasChanged = reviewedMenu?.pizzaCatalog?.inventorySignature !== publicationReview?.draft.pizzaCatalog?.inventorySignature;

  async function publish() {
    if (!workspace || !selectedDraft || pending || !publicationReview || !reviewedMenu) return;
    await perform(async () => {
      let current = workspace;
      const prepared = syncPizzaInventory(selectedDraft, publicationReview.ingredients);
      if (prepared.pizzaCatalog?.inventorySignature !== selectedDraft.pizzaCatalog?.inventorySignature) {
        current = await api.saveDraft(storeId, current.revision, prepared);
        setWorkspace(current);
        const saved = current.drafts.find(draft => draft.id === selectedDraft.id);
        if (!saved || saved.pizzaCatalog?.inventorySignature !== prepared.pizzaCatalog?.inventorySignature) {
          setPublicationReview(null);
          throw new Error("Gli extra sono cambiati durante la conferma. Ricontrolla le modifiche prima di pubblicare.");
        }
      }
      if (api.previewPublication && publicationReview.promotionImpact) {
        const checked = await api.previewPublication(storeId, current.revision, selectedDraft.id);
        if (checked.promotionRevision !== publicationReview.promotionImpact.promotionRevision) {
          setPublicationReview(null);
          throw new Error("Le promozioni coinvolte sono cambiate. Chiudi e riapri la conferma per verificarle prima di pubblicare.");
        }
      }
      const updated = publicationReview.promotionImpact
        ? await api.publish(storeId, current.revision, selectedDraft.id, publicationReview.promotionImpact.promotionRevision)
        : await api.publish(storeId, current.revision, selectedDraft.id);
      setWorkspace(updated);
      select(null);
      showToast("Menu pubblicato.", "success");
      onPublished();
    }, "dialog");
  }

  async function deleteDraft() {
    if (!workspace || !selectedDraft || pending) return;
    await perform(async () => {
      const updated = await api.removeDraft(storeId, workspace.revision, selectedDraft.id);
      setWorkspace(updated);
      select(null);
      showToast("Bozza eliminata.", "success");
    }, "dialog");
  }

  async function uploadPhoto(productId: string, file: File) {
    if (!selectedDraft || busy) return;
    await perform(async () => {
      if (file.size > 2 * 1024 * 1024) throw new Error("Scegli una foto da 2 MB o meno.");
      const image = await api.uploadImage(storeId, file);
      change(materializePizzaMenu({
        ...selectedDraft,
        ...(selectedDraft.pizzaCatalog ? { pizzaCatalog: { ...selectedDraft.pizzaCatalog,
          tastes: selectedDraft.pizzaCatalog.tastes.map(entry => entry.id === productId ? { ...entry, imageId: image.id } : entry),
          formulas: selectedDraft.pizzaCatalog.formulas.map(entry => entry.id === productId ? { ...entry, imageId: image.id } : entry)
        } } : {}),
        products: selectedDraft.products.map(product => product.id === productId ? { ...product, imageId: image.id } : product)
      }));
      showToast("Foto caricata. Salvataggio automatico in corso.", "info");
    });
  }

  const availableDrafts = new Map((workspace?.drafts ?? []).map(draft => [draft.id, draft]));
  for (const draft of Object.values(edits)) availableDrafts.set(draft.id, draft);

  return <div className={styles.catalog} aria-busy={busy || saving}>
    {outOfStockBehavior === "allow" && ingredients.some(item => item.stock === 0) && <p role="alert">
      Scorte esaurite: {ingredients.filter(item => item.stock === 0).map(item => item.name).join(", ")}. I prodotti restano visibili e ordinabili secondo la scelta in Profilo.
    </p>}
    {error && !confirmation && <div className={styles.actions}>
      <p role="alert">{error}</p>
      {failedDraft && <Button type="button" variant="secondary" disabled={busy || saving} onClick={() => setFailedDraft(null)}>Riprova salvataggio</Button>}
      <Button type="button" variant="secondary" disabled={busy || saving} onClick={reloadWorkspace}>
        {Object.keys(edits).length > 0 ? "Ricarica e scarta le modifiche locali" : "Ricarica menu"}
      </Button>
    </div>}
    {!workspace && !error && <p role="status">Caricamento del menu…</p>}
    {workspace && menu && <div className={styles.catalogPage}>
      <header className={styles.catalogHeader}>
        <div className={styles.catalogTitle}><h1>Il tuo menu</h1><p>Aggiungi le pizze, scegli il prezzo. Il resto solo se ti serve.</p></div>
        <div className={styles.headerActions}>
          <span role="status" className={selectedDraft && !failedDraft && (saving || !dirty) ? styles.saveStatus : styles.small}>
            {selectedDraft && !failedDraft && (saving || !dirty) ? <>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={saving ? styles.saveSpinner : undefined}>
                {saving ? <path d="M12 3a9 9 0 1 1-9 9" /> : <>
                  <path d="M7 18H6a4 4 0 0 1-.8-7.92 7 7 0 0 1 13.6 0A4 4 0 0 1 18 18h-1" />
                  <path d="m9 17 2 2 4-4" />
                </>}
              </svg>
              <span className={styles.screenReaderOnly}>{saving ? "Salvataggio automatico…" : "Bozza salvata"}</span>
            </> : selectedDraft ? failedDraft ? "Salvataggio non riuscito" : "Modifiche da salvare" : "Menu pubblicato"}
          </span>
          <Button type="button" variant="secondary" disabled={busy} aria-pressed={viewPreview} onClick={() => setViewPreview(value => !value)}>{viewPreview ? "Torna alla modifica" : "Anteprima"}</Button>
          <label className={styles.menuSelect}>Menu da modificare<select value={selectedId ?? ""} disabled={busy} onChange={event => select(event.target.value || null)}>
            <option value="">{workspace.published.name} (pubblicato)</option>
            {Array.from(availableDrafts.values()).map(draft => <option key={draft.id} value={draft.id}>{draft.name || "Bozza senza nome"}</option>)}
          </select></label>
          {selectedDraft && <Button type="button" disabled={pending} aria-haspopup="dialog" onClick={() => void reviewPublication()}>Pubblica menu</Button>}
        </div>
      </header>
      <div className={styles.menuTools}>
        <Button type="button" variant="ghost" disabled={busy || suggestionsDirty || publishedDirty} onClick={() => newDraft()}>Nuovo menu</Button>
        <Button type="button" variant="ghost" disabled={busy || suggestionsDirty || publishedDirty} onClick={() => newDraft(menu)}>Duplica menu</Button>
        {selectedDraft && <Button type="button" variant="ghost" disabled={pending} aria-haspopup="dialog" onClick={() => { setError(""); setConfirmation("delete"); }}>Elimina bozza</Button>}
        {!selectedDraft && !api.updatePublished && <p className={styles.small}>Duplica il menu pubblicato per modificare ricette, prezzi e scelte.</p>}
      </div>
      <section>
        {selectedDraft ? <form className={styles.form} onSubmit={event => event.preventDefault()}
          onChangeCapture={event => { editingText.current = isTextEdit(event); }}
          onBlur={event => {
            if (!isTextEdit(event)) return;
            editingText.current = false;
            setQueued(current => ({ ...current, ...edits }));
          }}>
          {viewPreview ? <MenuPreview menu={menu} storeId={storeId} ingredients={ingredients} outOfStockBehavior={outOfStockBehavior} /> : <fieldset className={styles.editor} disabled={busy}>
            <legend className={styles.screenReaderOnly}>Impostazioni della bozza</legend>
            <MenuDraftEditor key={selectedDraft.id} draft={selectedDraft} storeId={storeId} ingredients={ingredients}
              imageGeneration={api.imageGeneration} imageGenerationDisabled={pending || failedDraft !== null}
              uploadGenerationPhoto={file => api.uploadImage(storeId, file)} palette={palette}
              initialProductId={selectedDraft.id === initialProduct?.menuId ? initialProduct.productId : undefined}
              onChange={change} onUpload={(id, file) => void uploadPhoto(id, file)} onInventory={onInventory ? () => {
                if (Object.keys(edits).length) { showToast("Attendi il salvataggio automatico delle bozze prima di aprire il Magazzino.", "info"); return; }
                onInventory();
              } : undefined} />
          </fieldset>}
        </form> : api.updatePublished ? <PublishedMenuEditor key={`${storeId}:${workspace.published.id}`}
          api={api} workspace={workspace} storeId={storeId} ingredients={ingredients} preview={viewPreview}
          productId={initialProduct?.published ? initialProduct.productId : undefined} palette={palette}
          outOfStockBehavior={outOfStockBehavior} onSaved={suggestionsSaved} onDirty={setPublishedDirty} onInventory={onInventory}
          suggestions={api.updatePublishedSuggestions ? { onSaved: suggestionsSaved, onDirtyChange: suggestionsChanged } : undefined} />
          : <MenuPreview menu={menu} storeId={storeId} ingredients={ingredients}
          published={api.updatePublishedSuggestions ? { api, workspace: workspace, onSaved: suggestionsSaved, onDirtyChange: suggestionsChanged } : undefined}
          outOfStockBehavior={outOfStockBehavior}
          focusedProductId={initialProduct?.published ? initialProduct.productId : undefined} />}
      </section>
    </div>}
    {confirmation === "delete" && selectedDraft && <dialog ref={deleteDialog} className={styles.publishDialog}
      aria-labelledby="delete-menu-title" aria-describedby="delete-menu-description"
      onCancel={event => { event.preventDefault(); if (!busy) setConfirmation(null); }}>
      <h2 id="delete-menu-title">Eliminare {selectedDraft.name}?</h2>
      <p id="delete-menu-description">La bozza sarà rimossa dal pannello.</p>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => void deleteDraft()}>Conferma eliminazione</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>Annulla</Button>
      </div>
    </dialog>}
    {confirmation === "publish" && selectedDraft && <dialog ref={publishDialog} className={styles.publishDialog}
      aria-labelledby="publish-menu-title" aria-describedby="publish-menu-description"
      onCancel={event => { event.preventDefault(); if (!busy) setConfirmation(null); }}>
      <h2 id="publish-menu-title">Pubblicare {selectedDraft.name}?</h2>
      <p id="publish-menu-description">Questo menu diventerà visibile ai clienti della sede.</p>
      {publicationReview?.promotionImpact && publicationReview.promotionImpact.promotions.length > 0 && <section aria-label="Promozioni che saranno sospese">
        <h3>Promozioni che saranno sospese</h3><p>I prodotti collegati non saranno più validi nel nuovo menu. Le attivazioni già confermate conservano le proprie condizioni, subordinatamente alla disponibilità.</p>
        <ul>{publicationReview.promotionImpact.promotions.map(promotion => <li key={promotion.id}>{promotion.title}</li>)}</ul>
      </section>}
      {extrasChanged && publicationReview && reviewedMenu && <MenuExtraChanges before={publicationReview.draft} after={reviewedMenu} ingredients={publicationReview.ingredients} />}
      {busy && !publicationReview && <p role="status">Controllo degli extra del Magazzino…</p>}
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button type="button" disabled={pending || !publicationReview} onClick={() => void publish()}>Conferma pubblicazione</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>Annulla</Button>
      </div>
    </dialog>}
  </div>;
}
