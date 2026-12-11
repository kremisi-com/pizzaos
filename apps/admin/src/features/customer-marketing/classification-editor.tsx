"use client";

import type { CustomerClassification, CustomerClassificationApi, CustomerClassificationMutation, CustomerClassificationWorkspace, CustomerTag } from "@pizzaos/domain";
import { useMemo, useState } from "react";
import { useConfirmNavigation } from "../unsaved-changes";
import { useCommercialDraft } from "./draft";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

export const unclassifiedCustomer: CustomerClassification = { blacklist: false, goldenlist: false, tagIds: [] };
const ruleFields = ["blacklist", "goldenlist"] as const;
const ruleLabels = { blacklist: "Blacklist · richiedi pagamento online", goldenlist: "Goldenlist · consenti prodotti riservati" };

function draftFor(value: CustomerClassification, tags: CustomerTag[]) {
  const draft: { revision: number } & Record<string, boolean | number> = { revision: 0, blacklist: value.blacklist, goldenlist: value.goldenlist };
  for (const tag of tags) draft[`tag:${tag.id}`] = value.tagIds.includes(tag.id);
  return draft;
}

export function CustomerRulesEditor({ api, storeId, customerId, value, tags, onSaved }: {
  api: CustomerClassificationApi; storeId: string; customerId: string; value: CustomerClassification; tags: CustomerTag[];
  onSaved(value: CustomerClassification): void;
}) {
  const initial = useMemo(() => draftFor(value, tags), [value, tags]);
  const editor = useCommercialDraft(initial, {
    keys: [...ruleFields, ...tags.map(tag => `tag:${tag.id}`)],
    valid: () => true,
    hasIdentity: () => true,
    command: (baseline, draft): CustomerClassificationMutation => {
      const input: CustomerClassificationMutation = {};
      for (const field of ruleFields) {
        if (Boolean(baseline[field]) !== Boolean(draft[field])) input[field] = { expected: Boolean(baseline[field]), value: Boolean(draft[field]) };
      }
      for (const tag of tags) {
        const key = `tag:${tag.id}`;
        if (Boolean(baseline[key]) !== Boolean(draft[key])) (input.tags ??= {})[tag.id] = { expected: Boolean(baseline[key]), value: Boolean(draft[key]) };
      }
      return input;
    },
    save: async input => {
      const next = await api.saveClassification(storeId, customerId, input);
      onSaved(next);
      return draftFor(next, tags);
    },
    load: async () => {
      const remote = await api.classification(storeId);
      const value = remote.customers[customerId] ?? unclassifiedCustomer;
      onSaved(value);
      return draftFor(value, tags);
    }
  });
  return <section>
    <fieldset><legend>Regole di ordinazione</legend>
      {ruleFields.map(field => <label key={field} className={styles.check}><input type="checkbox" checked={Boolean(editor.snapshot.draft[field])}
        onChange={event => editor.change(field, event.target.checked, true)} />{ruleLabels[field]}</label>)}
    </fieldset>
    {tags.length > 0 && <fieldset><legend>Tag marketing</legend>{tags.map(tag => {
      const field = `tag:${tag.id}`;
      return <label key={tag.id} className={styles.check}><input type="checkbox" checked={Boolean(editor.snapshot.draft[field])}
        onChange={event => editor.change(field, event.target.checked, true)} />{tag.name}</label>;
    })}</fieldset>}
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
  </section>;
}

function TagEditor({ api, storeId, tag, onSaved, onClose }: {
  api: CustomerClassificationApi; storeId: string; tag: { id: string; name: string | null };
  onSaved(value: CustomerClassificationWorkspace): void; onClose(): void;
}) {
  const initial = useMemo(() => ({ revision: 0, name: tag.name }), [tag.name]);
  const editor = useCommercialDraft(initial, {
    keys: ["name"],
    valid: value => value.name === null || Boolean(value.name.trim()),
    hasIdentity: () => true,
    command: (baseline, draft) => ({ expected: baseline.name, value: draft.name?.trim() ?? null }),
    save: async input => {
      const next = await api.saveTag(storeId, tag.id, input);
      onSaved(next);
      return { revision: 0, name: next.tags.find(item => item.id === tag.id)?.name ?? null };
    },
    load: async () => {
      const next = await api.classification(storeId);
      onSaved(next);
      return { revision: 0, name: next.tags.find(item => item.id === tag.id)?.name ?? null };
    }
  });
  const state = editor.snapshot.state;
  const blocked = state === "saving" || state === "uncertain" || state === "conflict";
  return <div className={styles.card}>
    <label>Nome tag<input value={editor.snapshot.draft.name ?? ""} maxLength={120} onChange={event => editor.change("name", event.target.value)} /></label>
    <div className={styles.actions}>
      <button type="button" disabled={blocked || !editor.snapshot.hasUnsavedChanges || !editor.snapshot.draft.name?.trim()} onClick={editor.flush}>Salva tag</button>
      {tag.name !== null && <button type="button" className={styles.secondary} disabled={blocked} onClick={() => {
        if (window.confirm("Eliminare il tag e rimuoverlo dai clienti associati?")) editor.change("name", null, true);
      }}>Elimina tag</button>}
      <button type="button" className={styles.secondary} onClick={onClose}>Chiudi</button>
    </div>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
  </div>;
}

export function CustomerTagsPanel({ api, storeId, workspace, onSaved }: {
  api: CustomerClassificationApi; storeId: string; workspace: CustomerClassificationWorkspace;
  onSaved(tagId: string, value: CustomerClassificationWorkspace): void;
}) {
  const confirmNavigation = useConfirmNavigation();
  const [selectedId, setSelectedId] = useState("");
  function choose(id: string) { if (confirmNavigation()) setSelectedId(id); }
  const selected = workspace.tags.find(tag => tag.id === selectedId);
  return <section className={styles.panel} aria-label="Tag marketing">
    <header className={styles.header}><h2>Tag marketing</h2><button type="button" onClick={() => choose(crypto.randomUUID())}>Nuovo tag</button></header>
    {workspace.tags.length > 0 && <ul className={styles.list}>{workspace.tags.map(tag => <li key={tag.id}>
      <button type="button" className={styles.secondary} onClick={() => choose(tag.id)}>{tag.name}</button>
    </li>)}</ul>}
    {selectedId && <TagEditor key={selectedId} api={api} storeId={storeId} tag={selected ?? { id: selectedId, name: null }}
      onSaved={value => onSaved(selectedId, value)} onClose={() => choose("")} />}
  </section>;
}
