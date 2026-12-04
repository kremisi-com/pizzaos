import type { MenuAdminApi, MenuWorkspace } from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAutosaveController } from "../../autosave";
import { useUnsavedChanges } from "../../unsaved-changes";
import { useAdminToast } from "../../notifications";
import { createPublishedSuggestionsAdapter, suggestionsFrom } from "../published-suggestions";
import { MenuPairingSelect } from "./menu-pairing-select";
import styles from "./operational-catalog.module.css";

export function PublishedSuggestionsEditor({ api, storeId, workspace, productId, onSaved, onDirtyChange }: {
  api: MenuAdminApi; storeId: string; workspace: MenuWorkspace; productId: string;
  onSaved: (workspace: MenuWorkspace) => void; onDirtyChange: (productId: string, dirty: boolean) => void;
}) {
  const initial = useMemo(() => suggestionsFrom(workspace, productId), [workspace, productId]);
  const confirmedLocally = useRef(false);
  const adapter = createPublishedSuggestionsAdapter(api, storeId);
  const { controller, snapshot } = useAutosaveController(initial, { ...adapter,
    save: async mutation => {
      const saved = await adapter.save(mutation);
      if (saved !== false) confirmedLocally.current = true;
      return saved;
    },
    reconcile: async (baseline, submitted, changes) => {
      const result = await adapter.reconcile!(baseline, submitted, changes);
      if (result.kind === "confirmed") confirmedLocally.current = true;
      return result;
    }
  });
  const notify = useAdminToast();
  const reported = useRef(initial.workspace.revision);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState("");
  const lifetime = useRef({ generation: 0 });
  const latest = useRef({ onSaved, onDirtyChange });
  latest.current = { onSaved, onDirtyChange };
  useUnsavedChanges(snapshot.hasUnsavedChanges);
  useEffect(() => { controller.receiveRemote(initial); }, [controller, initial]);
  useEffect(() => {
    latest.current.onDirtyChange(productId, snapshot.hasUnsavedChanges);
  }, [productId, snapshot.hasUnsavedChanges]);
  useEffect(() => {
    const active = lifetime.current;
    ++active.generation;
    return () => { ++active.generation; latest.current.onDirtyChange(productId, false); };
  }, [productId]);
  useEffect(() => {
    if (["conflict", "failed"].includes(snapshot.state)) confirmedLocally.current = false;
    if (!confirmedLocally.current || snapshot.state !== "idle" || snapshot.hasUnsavedChanges || snapshot.baseline.workspace.revision === reported.current) return;
    confirmedLocally.current = false;
    reported.current = snapshot.baseline.workspace.revision;
    latest.current.onSaved(snapshot.baseline.workspace);
    notify("Suggerimenti salvati.", "success");
  }, [notify, snapshot]);
  const value = snapshot.draft;
  const product = workspace.published.products.find(item => item.id === productId)!;
  const usedInBundle = workspace.published.products.some(item => item.meal?.included?.some(child => child.productId === productId)
    || item.meal?.steps.some(step => step.alternatives.some(child => child.productId === productId)));
  const allowed = new Set(product.groups?.filter(group => group.kind === "dough").flatMap(group => group.optionIds));
  const doughs = product.options.filter(option => option.pizza?.kind === "dough" && (!product.groups || allowed.has(option.id)));
  const failed = ["failed", "conflict", "uncertain"].includes(snapshot.state);
  async function reload() {
    const generation = lifetime.current.generation;
    setReloading(true); setReloadError("");
    try {
      const current = await api.workspace(storeId);
      if (generation !== lifetime.current.generation) return;
      // Discard is explicit; a changed publication is handled by the parent resource key.
      if (current.published.id === value.menuId && current.published.products.some(item => item.id === productId)) controller.reset(suggestionsFrom(current, productId));
      latest.current.onSaved(current);
    } catch (failure) {
      if (generation === lifetime.current.generation) setReloadError(failure instanceof Error ? failure.message : "Lettura non riuscita.");
    } finally { if (generation === lifetime.current.generation) setReloading(false); }
  }
  return <fieldset className={styles.suggestions} disabled={reloading}>
    <legend className={styles.screenReaderOnly}>Suggerimenti per {product.name}</legend>
    {product.pizza && !usedInBundle && doughs.length > 0 && <label>Impasto consigliato<select value={value.recommendedDoughId ?? ""}
      onChange={event => controller.enqueue({ ...controller.getSnapshot().draft, recommendedDoughId: event.target.value || null })}>
      <option value="">Nessuno</option>
      {doughs.map(option => <option key={option.id} value={option.pizza!.sourceId}>{option.name}</option>)}
    </select></label>}
    <MenuPairingSelect productId={productId} products={workspace.published.products} selectedIds={value.pairingProductIds}
      onChange={pairingProductIds => controller.enqueue({ ...controller.getSnapshot().draft, pairingProductIds })} />
    {snapshot.state === "saving" && <p role="status" className={styles.small}>Salvataggio suggerimenti…</p>}
    {failed && <div className={styles.stack}>
      <p role="alert">{snapshot.error instanceof Error ? snapshot.error.message : "Salvataggio non riuscito."}</p>
      {snapshot.state !== "conflict" && <button type="button" className={styles.addProductSelect} onClick={() => controller.retry()}>Riprova salvataggio</button>}
      <button type="button" className={styles.addProductSelect} onClick={() => void reload()}>Ricarica e scarta le modifiche locali</button>
    </div>}
    {reloadError && <p role="alert">{reloadError}</p>}
  </fieldset>;
}
