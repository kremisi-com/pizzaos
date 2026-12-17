import type { SiteLead, SiteMutation } from "@pizzaos/domain";
import { useState } from "react";
import { Text } from "./fields";
import styles from "./site.module.css";

const kinds = { demo: "Demo personalizzata", contact: "Richiesta generica", waitlist: "Lista d’attesa Complete", chains: "Catene" };
const states = { new: "Nuovo", contacted: "Contattato", closed: "Chiuso" };
const date = (value: string) => new Date(value).toLocaleString("it-IT", { timeZone: "Europe/Rome" });
function attribution(lead: SiteLead) {
  return lead.attribution?.assignments.map(a => a.experiment + " · " + a.variant).join(", ");
}
function columns(lead: SiteLead) {
  const { attribution: a } = lead;
  return [date(lead.createdAt), kinds[lead.kind], states[lead.status], lead.name, lead.store, lead.stores,
    lead.contact, lead.phone, lead.message, lead.interests, lead.notes, a?.revision, attribution(lead), a?.plan,
    a?.source, a?.medium, a?.campaign, a?.cta];
}

export function leadsCsv(leads: SiteLead[]) {
  const rows = [["Data", "Richiesta", "Stato", "Nome", "Pizzeria", "Sedi", "Recapito", "Telefono", "Messaggio",
    "Interessi", "Note", "Revisione", "Test e varianti", "Piano", "Origine", "Mezzo", "Campagna", "Pulsante"], ...leads.map(columns)];
  return "\ufeff" + rows.map(row => row.map(value => {
    const text = String(value ?? "");
    const escaped = /^[\s\p{Cc}]*[=+@-]/u.test(text) ? "'" + text : text;
    return '"' + escaped.replaceAll('"', '""') + '"';
  }).join(";")).join("\r\n");
}

function download(leads: SiteLead[]) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([leadsCsv(leads)], { type: "text/csv;charset=utf-8" }));
  link.download = "contatti-commerciali.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export type LeadEdit = Extract<SiteMutation, {action: "lead"}>;

export function Leads({ leads, current, edit, save }: {
  leads: SiteLead[]; current: LeadEdit | null; edit(value: LeadEdit | null): void; save(value: LeadEdit): void;
}) {
  const [query, search] = useState("");
  const [kind, filter] = useState("");
  const [status, select] = useState("");
  const matches = leads.filter(item => (!kind || item.kind === kind) && (!status || item.status === status)
    && columns(item).join(" ").toLowerCase().includes(query.toLowerCase()));
  return <>
    <div className={styles.row}><h2>Contatti commerciali · {matches.length}</h2>
      <button disabled={!matches.length} onClick={() => download(matches)}>Esporta CSV</button>
    </div>
    <div className={styles.grid}>
      <Text label="Cerca nei contatti" value={query} set={search} />
      <label>Richiesta<select value={kind} onChange={event => filter(event.target.value)}><option value="">Tutte</option>
        {Object.entries(kinds).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Stato<select value={status} onChange={event => select(event.target.value)}><option value="">Tutti</option>
        {Object.entries(states).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    {matches.map(lead => {
      const a = lead.attribution;
      const change: LeadEdit = current?.id === lead.id ? current : {
        action: "lead", id: lead.id, revision: lead.revision, status: lead.status, notes: lead.notes
      };
      const phone = lead.phone || lead.contact;
      const number = /^[+\d ()-]+$/.test(phone) ? phone.replace(/[^\d+]/g, "") : "";
      return <details key={lead.id}>
        <summary>{lead.name} · {kinds[lead.kind]} · {states[lead.status]} <small>{date(lead.createdAt)}</small></summary>
        <div className={styles.stack}>
          <div className={styles.row}>
            <strong>{lead.store} {lead.stores && "· Sedi " + lead.stores}</strong>
            {lead.contact} {lead.phone}
            {/^[^\s?&@]+@[^\s?&@]+$/.test(lead.contact) && <a href={"mailto:" + encodeURIComponent(lead.contact)}>Scrivi email</a>}
            {number && <><a href={"tel:" + number}>Chiama</a>
              <a href={"https://wa.me/" + number.replace(/^\+/, "")} target="_blank" rel="noreferrer">WhatsApp</a></>}
          </div>
          <p>{lead.message}</p>
          {lead.interests && <p>Interessi · {lead.interests}</p>}
          {a ? <><p>Versione {a.revision} · {attribution(lead) || "Nessuna variante registrata"}</p>
            <p>{[a.source, a.medium, a.campaign, a.cta, a.plan].filter(Boolean).join(" · ")}</p></> : <p>Origine non disponibile</p>}
          <fieldset disabled={!!current && current.id !== lead.id} className={styles.stack}>
            <label>Stato del contatto<select value={change.status} onChange={event => edit({ ...change, status: event.target.value as SiteLead["status"] })}>
              {Object.entries(states).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <Text label="Note e ricontatto" value={change.notes} long set={notes => edit({ ...change, notes })} />
            <div className={styles.row}>
              <button disabled={current?.id !== lead.id} onClick={() => save(change)}>Salva contatto</button>
              {current?.id === lead.id && <button onClick={() => edit(null)}>Annulla modifiche</button>}
            </div>
          </fieldset>
        </div>
      </details>;
    })}
    {!matches.length && <p>Nessun contatto.</p>}
  </>;
}
