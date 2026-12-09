"use client";

import type { IndividualIngredient, MenuAdminApi, MenuDraft, MenuWorkspace, OutOfStockBehavior, StoreClientPalette } from "@pizzaos/domain";
import { materializePizzaMenu } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { useAutosaveController } from "../../autosave";
import { useAdminToast } from "../../notifications";
import { useUnsavedChanges } from "../../unsaved-changes";
import { createPublishedMenuAdapter, publishedMenuEdit } from "../published-menu";
import { MenuDraftEditor } from "./menu-draft-editor";
import { MenuPreview } from "./menu-preview";
import styles from "./operational-catalog.module.css";

const isTextEdit = (event: SyntheticEvent) => event.target instanceof HTMLTextAreaElement
  || event.target instanceof HTMLInputElement && !["checkbox", "radio", "file", "button", "submit"].includes(event.target.type);

function replaceProductImage(menu: MenuDraft, productId: string, imageId: string): MenuDraft {
  const catalog = menu.pizzaCatalog;
  return materializePizzaMenu({
    ...menu,
    products: menu.products.map(item => item.id === productId ? { ...item, imageId } : item),
    ...(catalog ? { pizzaCatalog: { ...catalog,
      tastes: catalog.tastes.map(item => item.id === productId ? { ...item, imageId } : item),
      formulas: catalog.formulas.map(item => item.id === productId ? { ...item, imageId } : item)
    } } : {})
  });
}

export function PublishedMenuEditor({ api, workspace, storeId, ingredients, preview, productId, palette, outOfStockBehavior, onSaved, onDirty, onInventory, suggestions }: {
  api: MenuAdminApi;
  workspace: MenuWorkspace;
  storeId: string;
  ingredients: readonly IndividualIngredient[];
  preview: boolean;
  productId?: string;
  palette?: StoreClientPalette | null;
  outOfStockBehavior?: OutOfStockBehavior;
  onSaved: (workspace: MenuWorkspace) => void;
  onDirty: (dirty: boolean) => void;
  onInventory?: () => void;
  suggestions?: { onSaved: (workspace: MenuWorkspace) => void; onDirtyChange: (productId: string, dirty: boolean) => void };
}) {
  const toast = useAdminToast();
  const { controller, snapshot } = useAutosaveController(publishedMenuEdit(workspace), createPublishedMenuAdapter(api, storeId));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const editingText = useRef(false);
  const lastReported = useRef(workspace.revision);
  const mounted = useRef(false);
  const cancelPhotoConfirmation = useRef<(() => void) | null>(null);
  const dirty = snapshot.hasUnsavedChanges || uploading;
  const failed = ["conflict", "failed", "uncertain"].includes(snapshot.state);
  useUnsavedChanges(dirty);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancelPhotoConfirmation.current?.(); onDirty(false); };
  }, [onDirty]);
  useEffect(() => { onDirty(dirty); }, [onDirty, dirty]);
  useEffect(() => {
    if (workspace.revision > controller.getSnapshot().baseline.workspace.revision && controller.receiveRemote(publishedMenuEdit(workspace))) {
      lastReported.current = workspace.revision;
    }
  }, [controller, workspace, snapshot.hasUnsavedChanges]);
  useEffect(() => {
    if (snapshot.state !== "idle" || snapshot.hasUnsavedChanges || snapshot.baseline.workspace.revision <= lastReported.current) return;
    lastReported.current = snapshot.baseline.workspace.revision;
    onSaved(snapshot.baseline.workspace);
    toast("Menu pubblicato.", "success");
  }, [onSaved, snapshot, toast]);

  function change(menu: MenuDraft) {
    const next = { ...controller.getSnapshot().draft, menu };
    if (editingText.current) controller.setDraft(next);
    else controller.enqueue(next);
  }

  async function upload(productId: string, file: File) {
    const before = controller.getSnapshot().draft.menu.products.find(item => item.id === productId);
    if (!before) return;
    setUploading(true);
    setUploadError("");
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Scegli una foto da 2 MB o meno.");
      const image = await api.uploadImage(storeId, file);
      if (!mounted.current) return;
      const latest = controller.getSnapshot().draft.menu;
      const product = latest.products.find(item => item.id === productId);
      if (!product || product.imageId !== before.imageId) throw new Error("La foto è cambiata. Riapri il prodotto prima di sostituirla.");
      change(replaceProductImage(latest, productId, image.id));
    } catch (failure) {
      if (mounted.current) setUploadError(failure instanceof Error ? failure.message : "Caricamento foto non riuscito.");
    } finally { if (mounted.current) setUploading(false); }
  }

  async function applyGeneratedPhoto(productId: string, expectedImageId: string | undefined, imageId: string): Promise<boolean> {
    const current = controller.getSnapshot();
    if (!mounted.current || uploading || current.hasUnsavedChanges || cancelPhotoConfirmation.current) return false;
    const product = current.draft.menu.products.find(item => item.id === productId);
    if (!product || product.imageId !== expectedImageId) return false;
    if (product.imageId === imageId) return true;
    const next = { ...current.draft, menu: replaceProductImage(current.draft.menu, productId, imageId) };

    return new Promise((resolve, reject) => {
      function finish() {
        unsubscribe();
        cancelPhotoConfirmation.current = null;
      }
      const unsubscribe = controller.subscribe(() => {
        const saved = controller.getSnapshot();
        if (saved.state === "pending" || saved.state === "saving") return;
        finish();
        if (saved.error) {
          reject(saved.error);
          return;
        }
        resolve(saved.state === "idle" && !saved.hasUnsavedChanges &&
          saved.baseline.menu.products.find(item => item.id === productId)?.imageId === imageId);
      });
      cancelPhotoConfirmation.current = () => { finish(); resolve(false); };
      controller.enqueue(next);
    });
  }

  async function reload() {
    const previous = controller.getSnapshot();
    try {
      const remote = await api.workspace(storeId);
      if (!mounted.current || controller.getSnapshot() !== previous) return;
      controller.reset(publishedMenuEdit(remote));
      lastReported.current = remote.revision;
      onSaved(remote);
      setUploadError("");
    } catch (failure) {
      if (mounted.current) setUploadError(failure instanceof Error ? failure.message : "Caricamento del menu non riuscito.");
    }
  }

  const current = snapshot.draft.menu;
  return <>
    {snapshot.state === "saving" && <p role="status">Salvataggio automatico…</p>}
    {(failed || uploadError) && <div className={styles.actions}>
      <p role="alert">{uploadError || (snapshot.error instanceof Error ? snapshot.error.message : "Salvataggio non riuscito.")}</p>
      {failed && <Button type="button" variant="secondary" onClick={() => controller.retry()}>Riprova salvataggio</Button>}
      {failed && <Button type="button" variant="secondary" onClick={() => void reload()}>Ricarica e scarta le modifiche locali</Button>}
    </div>}
    {preview ? <MenuPreview menu={current} storeId={storeId} ingredients={ingredients} outOfStockBehavior={outOfStockBehavior}
      focusedProductId={productId} published={suggestions && !dirty ? { api, workspace, ...suggestions } : undefined} /> :
      <form className={styles.form} onSubmit={event => event.preventDefault()} aria-busy={snapshot.state === "saving" || uploading}
        onChangeCapture={event => { editingText.current = isTextEdit(event); }} onBlur={event => {
          if (!isTextEdit(event)) return;
          editingText.current = false;
          if (controller.getSnapshot().hasUnsavedChanges) controller.enqueue(controller.getSnapshot().draft);
        }}>
        <MenuDraftEditor draft={current} storeId={storeId} ingredients={ingredients} initialProductId={productId}
          palette={palette} onChange={change} onUpload={(id, file) => void upload(id, file)} onInventory={dirty ? undefined : onInventory}
          imageGeneration={api.imageGeneration} imageGenerationDisabled={dirty}
          uploadGenerationPhoto={file => api.uploadImage(storeId, file)}
          publishedPhoto={{
            imageId: id => snapshot.baseline.menu.products.find(item => item.id === id)?.imageId,
            apply: applyGeneratedPhoto
          }} published />
      </form>}
  </>;
}
