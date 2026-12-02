"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { IngredientRemovalApi, IngredientRemovalPlan, IndividualStore } from "@pizzaos/domain";
import styles from "./individual-operations.module.css";

export function IngredientRemovalDialog({ api, storeId, ingredientId, onRemoved, onClose }: {
  api: IngredientRemovalApi; storeId: string; ingredientId: string;
  onRemoved: (store: IndividualStore) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();
  const [plan, setPlan] = useState<IngredientRemovalPlan | null>(null);
  const [choices, setChoices] = useState<Record<string, { action: string; replacementId: string }>>({});
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  useEffect(() => {
    const modal = dialog.current;
    const opener = document.activeElement;
    modal?.showModal();
    return () => { modal?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setPlan(null);
    setError("");
    setConflict(false);
    void api.previewIngredientRemoval(storeId, ingredientId).then(result => {
      if (!active) return;
      setPlan(result);
      setChoices({});
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Impossibile caricare i prodotti coinvolti.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, storeId, ingredientId, attempt]);

  const complete = plan !== null && plan.targets.every(target => {
    const choice = choices[target.id];
    return choice?.action === "remove" && !target.replacementOnly
      || choice?.action === "replace" && plan.replacements.some(item => item.id === choice.replacementId && item.id !== ingredientId);
  });
  async function confirm() {
    if (!plan || !complete || loading || conflict || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    try {
      const saved = await api.removeIngredient(storeId, ingredientId, {
        revision: plan.revision, choices: plan.targets.map(target => ({ targetId: target.id,
          replacementId: choices[target.id].action === "remove" ? null : choices[target.id].replacementId }))
      });
      onRemoved(saved);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Impossibile eliminare l’ingrediente. Riprova.");
      setConflict(typeof failure === "object" && failure !== null && "code" in failure && failure.code === "revision_conflict");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  return <dialog ref={dialog} className={`${styles.page} ${styles.removalDialog}`} aria-labelledby={title} aria-describedby={description}
    aria-busy={loading || submitting} onCancel={event => { event.preventDefault(); if (!submittingRef.current) onClose(); }}>
    <h2 id={title}>Elimina ingrediente</h2>
    <p id={description}>{plan ? <>Stai eliminando <strong>{plan.ingredient.name}</strong> dal Magazzino. Scegli come aggiornare ogni ricetta nel menu pubblicato e nelle bozze salvate.</>
      : "Caricamento delle ricette nel menu pubblicato e nelle bozze salvate."}</p>
    {loading && <p role="status">Caricamento prodotti coinvolti…</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!loading && (!plan || conflict) && <button type="button" disabled={submitting} onClick={() => setAttempt(value => value + 1)}>{conflict ? "Ricarica piano" : "Riprova"}</button>}
    {!loading && plan && <>
      {plan.ingredient.extra?.enabled && <p>L’extra {plan.ingredient.name} non sarà più proposto ai clienti. Le scelte qui sotto aggiornano le ricette che lo contengono.</p>}
      {plan.targets.length === 0 && <p>L’ingrediente non è utilizzato nelle ricette dei menu salvati.</p>}
      {plan.targets.map((target, index) => {
        const choice = choices[target.id] ?? { action: "", replacementId: "" };
        return <fieldset key={target.id} className={styles.removalTarget} disabled={submitting || conflict}>
          <legend>{target.name}</legend>
          <p>{target.menuName} · {target.published ? "Pubblicato" : "Bozza"}</p>
          {target.productNames.length > 0 && <p>Prodotti coinvolti: {target.productNames.join(", ")}</p>}
          {target.replacementOnly && <p>Questo impasto richiede un ingrediente sostitutivo.</p>}
          <div className={styles.formGrid}>
            <label htmlFor={`${title}-action-${index}`}>Azione {target.name}</label>
            <select id={`${title}-action-${index}`} value={choice.action} onChange={event => setChoices(current => ({ ...current,
              [target.id]: { action: event.target.value, replacementId: "" } }))}>
              <option value="">Scegli un’azione</option>
              {!target.replacementOnly && <option value="remove">Rimuovi ingrediente dalla ricetta</option>}
              <option value="replace">Sostituisci ingrediente</option>
            </select>
            {choice.action === "replace" && <>
              <label htmlFor={`${title}-replacement-${index}`}>Sostituisci in {target.name}</label>
              <select id={`${title}-replacement-${index}`} value={choice.replacementId} onChange={event => setChoices(current => ({ ...current,
                [target.id]: { ...choice, replacementId: event.target.value } }))}>
                <option value="">Scegli un ingrediente</option>
                {plan.replacements.filter(item => item.id !== ingredientId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              {plan.replacements.length === 0 && <p>Nessun ingrediente sostitutivo disponibile nel Magazzino.</p>}
            </>}
          </div>
        </fieldset>;
      })}
    </>}
    <div className={styles.actions}>
      <button type="button" className={styles.secondary} disabled={submitting} onClick={onClose}>Annulla</button>
      <button type="button" disabled={!complete || loading || submitting || conflict} onClick={() => { void confirm(); }}>{submitting ? "Eliminazione…" : "Conferma eliminazione"}</button>
    </div>
  </dialog>;
}
