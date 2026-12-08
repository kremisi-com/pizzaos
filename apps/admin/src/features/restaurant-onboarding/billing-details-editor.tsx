"use client";

import type { RestaurantBillingDetails, RestaurantBillingDetailsPatch } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { useAutosaveController } from "../autosave";
import { useUnsavedChanges } from "../unsaved-changes";
import type { RestaurantBillingApi } from "./billing-contract";
import { useBillingAction } from "./use-billing-action";
import { errorMessage } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

const fields = [
  { key: "name", label: "Ragione sociale", autocomplete: "organization", maxLength: 150 },
  { key: "email", label: "Email di fatturazione", autocomplete: "email", maxLength: 254 },
  { key: "line1", label: "Indirizzo", autocomplete: "address-line1", maxLength: 200 },
  { key: "line2", label: "Indirizzo aggiuntivo", autocomplete: "address-line2", maxLength: 200, optional: true },
  { key: "city", label: "Comune", autocomplete: "address-level2", maxLength: 100 },
  { key: "state", label: "Provincia", autocomplete: "address-level1", maxLength: 100, optional: true },
  { key: "postalCode", label: "CAP", autocomplete: "postal-code", maxLength: 32 },
  { key: "country", label: "Paese (codice ISO)", autocomplete: "country", maxLength: 2 }
] as const;

function conflicts() {
  return new Error("Un dato di fatturazione è cambiato altrove. Le modifiche inserite sono conservate.");
}

function classify(failure: unknown) {
  const status = failure && typeof failure === "object" && "status" in failure ? failure.status : null;
  if (status === 409) return "conflict";
  return typeof status === "number" && status >= 400 && status < 500 ? "failed" : "uncertain";
}

export function BillingDetailsEditor({ storeId, api, initial, onConfirmed }: {
  storeId: string;
  api: Pick<RestaurantBillingApi, "billingProfile" | "saveBillingDetails">;
  initial: RestaurantBillingDetails;
  onConfirmed: (details: RestaurantBillingDetails) => void;
}) {
  const [submitted, setSubmitted] = useState(false);
  const cancel = useBillingAction();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { controller, snapshot } = useAutosaveController<RestaurantBillingDetails, RestaurantBillingDetailsPatch>(initial, {
    same: (left, right) => fields.every(({ key }) => left[key] === right[key]),
    changes: (baseline, value) => {
      const patch: RestaurantBillingDetailsPatch = {};
      for (const { key } of fields) if (value[key] !== baseline[key]) patch[key] = { expected: baseline[key], value: value[key] };
      return Object.keys(patch).length ? patch : null;
    },
    save: async patch => {
      const details = await api.saveBillingDetails(storeId, patch);
      if (mounted.current) onConfirmed(details);
      return details;
    },
    classify,
    rebase: (local, sent, confirmed) => {
      const merged = { ...confirmed };
      for (const { key } of fields) if (local[key] !== sent[key]) {
        if (confirmed[key] !== sent[key]) throw conflicts();
        merged[key] = local[key];
      }
      return merged;
    },
    reconcile: async (_baseline, _submitted, patch) => {
      const { details } = await api.billingProfile(storeId);
      if (fields.every(({ key }) => !patch[key] || patch[key].value === details[key])) {
        if (mounted.current) onConfirmed(details);
        return { kind: "confirmed", value: details };
      }
      if (fields.every(({ key }) => !patch[key] || patch[key].expected === details[key])) return { kind: "unapplied" };
      return { kind: "conflict", error: conflicts() };
    }
  });
  useEffect(() => { controller.receiveRemote(initial); }, [controller, initial]);
  useUnsavedChanges(snapshot.hasUnsavedChanges);
  const failure = snapshot.state === "failed" || snapshot.state === "uncertain" || snapshot.state === "conflict";

  return <form className={styles.fields} onSubmit={event => {
    event.preventDefault();
    const draft = { ...controller.getSnapshot().draft };
    for (const { key } of fields) draft[key] = draft[key]?.trim() || null;
    if (draft.country) draft.country = draft.country.toUpperCase();
    setSubmitted(true);
    controller.enqueue(draft);
  }}>
    <div className={styles.formGrid}>
      {fields.map(field => <label key={field.key}>{field.label}
        <input type={field.key === "email" ? "email" : "text"} value={snapshot.draft[field.key] ?? ""}
          autoComplete={field.autocomplete} maxLength={field.maxLength} required={!("optional" in field) && snapshot.baseline[field.key] !== null}
          pattern={field.key === "country" ? "[A-Za-z]{2}" : undefined} disabled={cancel.busy}
          onChange={event => controller.setDraft({ ...controller.getSnapshot().draft, [field.key]: event.target.value })} />
      </label>)}
    </div>
    {snapshot.state === "saving" && <p role="status">Salvataggio in corso…</p>}
    {submitted && snapshot.state === "idle" && !snapshot.hasUnsavedChanges && <p role="status">Dati di fatturazione salvati.</p>}
    {failure && <p role="alert" className={styles.error}>{snapshot.state === "uncertain"
      ? "Esito del salvataggio da verificare. Le modifiche inserite sono conservate."
      : errorMessage(snapshot.error)}</p>}
    {cancel.error && <p role="alert" className={styles.error}>{cancel.error}</p>}
    <div className={styles.actions}>
      <Button type="submit" disabled={!snapshot.hasUnsavedChanges || snapshot.state === "conflict" || cancel.busy}>Salva</Button>
      {snapshot.hasUnsavedChanges && <Button type="button" variant="secondary" disabled={snapshot.state === "saving" || cancel.busy}
        onClick={() => void cancel.run(async active => {
          const remote = await api.billingProfile(storeId);
          if (!active()) return;
          controller.reset(remote.details);
          onConfirmed(remote.details);
          setSubmitted(false);
        })}>Annulla</Button>}
    </div>
  </form>;
}
