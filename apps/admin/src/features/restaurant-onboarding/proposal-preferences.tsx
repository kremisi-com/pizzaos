"use client";
import { useState } from "react";
import type { ProposalDesk, ProposalCommand } from "@pizzaos/domain";
import { Numeric } from "./proposal-editor";
import { formatMoney } from "./presentation";
import s from "./proposals.module.css";

export function ProposalPreferences({
  desk,
  run,
  busy
}: {
  desk: ProposalDesk;
  run: (cmd: ProposalCommand) => Promise<void>;
  busy: boolean;
}) {
  const [draft, change] = useState<{ values: ProposalDesk["settings"]; revision: number }>();
  const values = draft?.values ?? desk.settings;
  const set = (next: typeof values) => change({ values: next, revision: draft?.revision ?? desk.settingsRevision });
  const stale = draft && draft.revision !== desk.settingsRevision;
  const applied =
    stale && Object.entries(draft.values).every(([key, v]) => desk.settings[key as keyof typeof values] === v);
  if (applied) change(undefined);
  const stores = [...new Set(desk.usage.map((row) => row.storeId))];
  const field = (k: "account" | "iban" | "bic" | "instructions" | "alertEmail", label: string) => (
    <label>
      {label}
      <input
        type={k === "alertEmail" ? "email" : "text"}
        value={values[k]}
        onChange={(e) => set({ ...values, [k]: e.target.value })}
      />
    </label>
  );
  return (
    <details>
      <summary>Bonifici e monitoraggio AI</summary>
      <form
        className={s.stack}
        onSubmit={(e) => {
          e.preventDefault();
          void run({ action: "settings", revision: desk.settingsRevision, settings: values });
        }}
      >
        <fieldset disabled={busy}>
          <legend>Coordinate per i bonifici</legend>
          {field("account", "Intestatario")}
          {field("iban", "IBAN")}
          {field("bic", "BIC / SWIFT")}
          {field("instructions", "Istruzioni aggiuntive")}
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Avvisi AI riservati</legend>
          <p>
            Inserisci i costi medi per stimare la spesa. Le soglie a zero sono disattivate. Nessun blocco per le
            pizzerie.
          </p>
          {field("alertEmail", "Email SuperAdmin")}
          <div className={s.grid}>
            <Numeric
              label="Euro per milione di token in ingresso"
              value={values.inputPerMillion}
              amount
              update={(inputPerMillion) => set({ ...values, inputPerMillion })}
            />
            <Numeric
              label="Euro per milione di token in uscita"
              value={values.outputPerMillion}
              amount
              update={(outputPerMillion) => set({ ...values, outputPerMillion })}
            />
            <Numeric
              label="Soglia di spesa mensile in euro"
              value={values.costLimit}
              amount
              update={(costLimit) => set({ ...values, costLimit })}
            />
            <Numeric
              label="Incremento giornaliero %"
              value={values.spikePercent}
              update={(spikePercent) => set({ ...values, spikePercent })}
            />
            <Numeric
              label="Percentuale del canone"
              value={values.sharePercent}
              update={(sharePercent) => set({ ...values, sharePercent })}
            />
          </div>
        </fieldset>
        {stale && (
          <p role="alert">
            Le impostazioni sono cambiate altrove. Le tue modifiche restano visibili.
            <button type="button" onClick={() => change(undefined)}>
              Scarta e rileggi
            </button>
          </p>
        )}
        <button disabled={busy || stale}>Salva impostazioni</button>
      </form>
      {stores.map((id) => {
        const rows = desk.usage.filter((r) => r.storeId === id);
        const month = rows[0].month;
        const cost =
          rows
            .filter((r) => r.month === month)
            .reduce((sum, r) => sum + r.input * values.inputPerMillion + r.output * values.outputPerMillion, 0) / 1e6;
        return (
          <details key={id}>
            <summary>
              {desk.contacts.find((c) => c.storeId === id)?.name ?? id} · {month} · {formatMoney(cost)} stimati
            </summary>
            {rows.map((r, i) => (
              <p key={i}>
                {r.day} · {r.action} · {r.input + r.output} token · {r.missing} senza conteggio
              </p>
            ))}
          </details>
        );
      })}
    </details>
  );
}
