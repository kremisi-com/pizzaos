"use client";

import type { CustomerMarketingApi, CustomerReviewRequestConfiguration, CustomerReviewRequestMutation } from "@pizzaos/domain";
import { useEffect, useRef } from "react";
import { useAutosaveController } from "../autosave";
import { useUnsavedChanges } from "../unsaved-changes";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

const keys = ["enabled", "googleReviewUrl"] as const;
const same = (left: CustomerReviewRequestConfiguration, right: CustomerReviewRequestConfiguration) => keys.every(key => left[key] === right[key]);
const conflict = () => Object.assign(new Error("Il campo è cambiato altrove. La bozza è conservata."), { code: "revision_conflict" });
function validUrl(value: string | null) {
  if (value === null) return true;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; }
  catch { return false; }
}
function valid(value: CustomerReviewRequestConfiguration) { return validUrl(value.googleReviewUrl) && (!value.enabled || value.googleReviewUrl !== null); }

/** Expected/value adapter: retries never replace conflicting original preconditions. */
export function CustomerReviewRequestEditor({ api, storeId, initial, sendTime, onSaved }: {
  api: Pick<CustomerMarketingApi, "reviewRequest" | "saveReviewRequest">; storeId: string; initial: CustomerReviewRequestConfiguration;
  onSaved(value: CustomerReviewRequestConfiguration): void;
  sendTime?: string;
}) {
  const active = useRef(true);
  const draft = useRef(initial);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const editor = useAutosaveController<CustomerReviewRequestConfiguration, CustomerReviewRequestMutation>(initial, {
    same,
    changes: (baseline, value) => {
      const input: CustomerReviewRequestMutation = {};
      if (baseline.enabled !== value.enabled) input.enabled = { expected: baseline.enabled, value: value.enabled };
      if (baseline.googleReviewUrl !== value.googleReviewUrl) input.googleReviewUrl = { expected: baseline.googleReviewUrl, value: value.googleReviewUrl };
      return Object.keys(input).length ? input : null;
    },
    canSave: () => valid(draft.current),
    save: async input => {
      const saved = await api.saveReviewRequest(storeId, input);
      if (active.current) onSaved(saved);
      return saved;
    },
    classify: error => {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      return code === "revision_conflict" ? "conflict"
        : ["invalid_input", "forbidden", "unauthorized", "not_found"].includes(String(code)) ? "failed" : "uncertain";
    },
    rebase: (local, submitted, confirmed) => {
      const merged = { ...confirmed };
      for (const key of keys) if (local[key] !== submitted[key]) {
        if (confirmed[key] !== submitted[key]) throw conflict();
        if (key === "enabled") merged.enabled = local.enabled;
        else merged.googleReviewUrl = local.googleReviewUrl;
      }
      return merged;
    },
    reconcile: async (_baseline, _submitted, input) => {
      const remote = await api.reviewRequest(storeId);
      if (!active.current) throw new Error("L'editor è stato chiuso.");
      const applied = (!input.enabled || remote.enabled === input.enabled.value)
        && (!input.googleReviewUrl || remote.googleReviewUrl === input.googleReviewUrl.value);
      if (applied) return { kind: "confirmed", value: remote };
      const unapplied = (!input.enabled || remote.enabled === input.enabled.expected)
        && (!input.googleReviewUrl || remote.googleReviewUrl === input.googleReviewUrl.expected);
      return unapplied ? { kind: "unapplied" } : { kind: "conflict", error: conflict() };
    }
  });
  draft.current = editor.snapshot.draft;
  useUnsavedChanges(editor.snapshot.hasUnsavedChanges);
  useEffect(() => { editor.controller.receiveRemote(initial); }, [initial, editor.controller]);
  function change(value: CustomerReviewRequestConfiguration, immediate = false) {
    draft.current = value;
    if (immediate) editor.controller.enqueue(value); else editor.controller.setDraft(value);
  }
  const value = editor.snapshot.draft;
  return <section className={styles.card} aria-label="Richiesta recensione Google"><h3>Richiesta recensione Google</h3>
    <p className={styles.small}>Email {sendTime ? `alle ${sendTime}` : "all’orario configurato"} del giorno successivo alla consegna o al ritiro, nel fuso della sede, solo con consenso alle email promozionali. Massimo una richiesta ogni 180 giorni per cliente e sede.</p>
    <label>Link Google per la recensione<input type="url" value={value.googleReviewUrl ?? ""} onChange={event => change({ ...value, googleReviewUrl: event.target.value || null })} onBlur={() => editor.controller.enqueue(editor.controller.getSnapshot().draft)} /></label>
    <label className={styles.check}><input type="checkbox" checked={value.enabled} disabled={!value.enabled && (!value.googleReviewUrl || !validUrl(value.googleReviewUrl))} onChange={event => change({ ...value, enabled: event.target.checked }, true)} />Richiesta recensione attiva</label>
    <p className={styles.small}>La disattivazione ferma le nuove programmazioni. Le richieste già programmate mantengono il link salvato e verificano ancora il consenso prima dell’invio.</p>
    <div className={styles.small}><p><strong>Oggetto:</strong> Com’è stata la tua esperienza con {"{nome sede}"}?</p>
      <p>Ciao {"{nome}"}, grazie per aver scelto {"{nome sede}"}! Com’è stata la tua esperienza? Se ti va, raccontala con una recensione su Google: {"{link Google}"}. Grazie per il tuo tempo! Il team di {"{nome sede}"}.</p>
      <p>Senza nome cliente, il saluto è «Ciao!».</p></div>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
  </section>;
}
