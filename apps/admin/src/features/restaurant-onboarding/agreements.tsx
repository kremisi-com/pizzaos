"use client";

import type {
  AgreementAcceptance, AgreementDocument, AgreementEdition, AgreementNotice, AgreementPage, AgreementReceipt, AgreementSummary
} from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./restaurant-onboarding.module.css";
import layout from "./agreements.module.css";

const names = {
  condizioni: "Condizioni di servizio",
  trattamento: "Accordo sul trattamento dei dati (art. 28)",
  privacy: "Informativa privacy"
};
const confirmations = {
  condizioni: "Accetto le condizioni di servizio.",
  trattamento: "Accetto l’accordo sul trattamento dei dati ai sensi dell’art. 28.",
  privacy: "Ho preso visione dell’informativa privacy."
};
const keys: AgreementDocument[] = ["condizioni", "trattamento", "privacy"];
const date = (value: string) => new Date(value).toLocaleString("it-IT", { timeZone: "Europe/Rome", timeZoneName: "short" });

function missedCurrent(summary: AgreementSummary) {
  return Boolean(summary.missedDeadlines?.some(item => item.version === summary.version));
}

function Deadline({ summary }: { summary: AgreementSummary }) {
  return summary.effectiveAt && summary.announcedAt ? <p>
    Modifiche sostanziali comunicate il {date(summary.announcedAt)}. Decorrenza prevista il {date(summary.effectiveAt)}.
    {!summary.receipt && (missedCurrent(summary)
      ? " Accettazione mancante. La situazione richiede una valutazione manuale del SuperAdmin."
      : " Serve una nuova accettazione esplicita prima della decorrenza.")}
  </p> : null;
}

export function AgreementPrompt({ summary, href }: { summary: AgreementSummary; href: string }) {
  return <aside className={styles.card}>
    <strong>Accordi della pizzeria da confermare</strong>
    <Deadline summary={summary} />
    {!summary.effectiveAt && <p>Puoi continuare a configurare la sede. Prima della pubblicazione serve la conferma del titolare o legale rappresentante.</p>}
    <a className={styles.textButton} href={href}>Vai agli accordi</a>
  </aside>;
}

export function AgreementProof({ receipt }: { receipt: AgreementReceipt }) {
  return <p>{receipt.restaurant} · {receipt.fullName} ({receipt.email}) · {receipt.capacity === "owner" ? "Titolare" : "Legale rappresentante"}<br />
    Condizioni e accordo sul trattamento accettati, informativa privacy presa in visione il {date(receipt.acceptedAt)}.
    {receipt.checkedAt && <> Visura verificata il {date(receipt.checkedAt)}.</>}
  </p>;
}

function Documents({ edition, signing = false }: { edition: AgreementEdition; signing?: boolean }) {
  return <div className={layout.documents}>
    <small>Versione {edition.version}</small>
    {keys.map(key => <div key={key} className={layout.document}>
      <details>
        <summary>{names[key]}</summary>
        <iframe sandbox="" title={names[key]} srcDoc={edition.documents[key].html} />
        <small>SHA-256 · {edition.documents[key].digest}</small>
      </details>
      {signing && <label><input type="checkbox" name={key} required />{confirmations[key]}</label>}
    </div>)}
  </div>;
}

type Read = (storeId: string, signal: AbortSignal, input?: AgreementAcceptance) => Promise<AgreementPage>;
export function AgreementsPanel({ storeId, read, refresh, overview }: {
  storeId: string; read: Read; refresh: () => void; overview?: AgreementSummary;
}) {
  const [page, setPage] = useState<AgreementPage>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async (input?: AgreementAcceptance) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      let result: AgreementPage;
      try {
        result = await read(storeId, controller.signal, input);
      } catch (error) {
        if (!input || controller.signal.aborted) throw error;
        result = await read(storeId, controller.signal);
      }
      if (controller.signal.aborted) return;
      setPage(result);
      setUncertain(false);
      if (input) {
        refresh();
        if (result.expected !== input.expected) setMessage("I dati sono cambiati. Leggi la nuova versione prima di confermare.");
        else if (result.summary.receipt?.capacity !== input.capacity) setMessage("Invio non confermato. Controlla i dati della sede.");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setMessage(error instanceof Error ? error.message : "Impossibile verificare gli accordi.");
      setUncertain(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [storeId, read, refresh]);
  useEffect(() => {
    void load();
    return () => { request.current?.abort(); request.current = null; };
  }, [load]);
  const stale = Boolean(page && overview && (
    overview.version && overview.version !== page.current.version ||
    overview.receipt && overview.receipt.id !== page.summary.receipt?.id ||
    missedCurrent(overview) !== missedCurrent(page.summary)
  ));
  const signing = page?.summary.canSign && !page.summary.receipt;
  return <section className={styles.card}>
    {busy && <p role="status">Verifica degli accordi in corso…</p>}
    {message && <p role="alert">{message}</p>}
    {!busy && (uncertain || stale) && <Button onClick={() => { refresh(); void load(); }}>Rileggi gli accordi</Button>}
    {stale && <p>Lo stato è cambiato. Rileggi gli accordi.</p>}
    {page && <div className={layout.content}>
      <h2>{page.restaurant}</h2>
      <p>{page.fullName} · {page.email}</p>
      {!stale && <Deadline summary={page.summary} />}
      {page.summary.receipt && <AgreementProof receipt={page.summary.receipt} />}
      {!page.summary.canSign && <p>Solo il titolare o legale rappresentante della pizzeria può confermare gli accordi.</p>}
      <form key={page.expected} onSubmit={event => {
        event.preventDefault();
        if (busy || uncertain || stale || !signing) return;
        const form = new FormData(event.currentTarget);
        const capacity = form.get("capacity");
        if ((capacity !== "owner" && capacity !== "representative") || !keys.every(key => form.has(key))) return;
        void load({ expected: page.expected, capacity, conditions: true, processing: true, privacyRead: true });
      }}>
        <fieldset className={layout.fields} disabled={busy || uncertain || stale}>
          {signing && <label>Confermo per la pizzeria in qualità di
            <select name="capacity" required defaultValue="">
              <option value="" disabled>Seleziona il ruolo</option>
              <option value="owner">Titolare</option><option value="representative">Legale rappresentante</option>
            </select>
          </label>}
          <Documents edition={page.current} signing={signing} />
          {signing && <Button type="submit">Conferma gli accordi</Button>}
        </fieldset>
      </form>
      {page.history.filter(item => item.receipt.id !== page.summary.receipt?.id).map(item =>
        <details key={item.receipt.id}>
          <summary>Conferma del {date(item.receipt.acceptedAt)}</summary>
          <AgreementProof receipt={item.receipt} />
          <Documents edition={item.edition} />
        </details>)}
    </div>}
  </section>;
}

export type NoticeAction = (signal: AbortSignal, input?: AgreementNotice) => Promise<AgreementNotice>;
export function AgreementUpdates({ action, refresh }: { action: NoticeAction; refresh: () => void }) {
  const [preview, setPreview] = useState<AgreementNotice>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function check(input?: AgreementNotice) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("");
    setPreview(undefined);
    try {
      const result = await action(controller.signal, input);
      if (controller.signal.aborted) return;
      setPreview(result);
      if (result.previous === result.candidate) setMessage("Edizione già registrata.");
      refresh();
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error instanceof Error ? error.message : "Verifica non riuscita.") +
        " Ricontrolla i documenti prima di procedere.");
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setBusy(false); }
    }
  }
  return <details className={layout.content}>
    <summary>Versioni degli accordi delle pizzerie</summary>
    <div className={styles.actions}>{keys.map(key =>
      <a key={key} className={styles.textButton} href={`/accordi/${key}.html`} target="_blank" rel="noreferrer">{names[key]}</a>)}</div>
    <Button type="button" disabled={busy} variant="secondary" onClick={() => void check()}>Controlla i documenti</Button>
    {message && <p role="status">{message}</p>}
    {preview && <p>Versione disponibile · {preview.candidate}</p>}
    {preview && preview.candidate !== preview.previous && <>
      {preview.previous && <p>Le pizzerie vedranno un preavviso di 30 giorni e dovranno accettare nuovamente. Le mancate accettazioni saranno segnalate senza sospensioni automatiche.</p>}
      <Button type="button" disabled={busy} onClick={() => void check(preview)}>
        {preview.previous ? "Comunica le modifiche sostanziali" : "Registra la prima versione"}
      </Button>
    </>}
  </details>;
}
