"use client";

import type { CustomerDocuments, IndividualApi, IndividualSession } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./privacy.module.css";

type DocumentsApi = Pick<IndividualApi, "session" | "confirmDocuments">;

function documentKey(id: string, documents: CustomerDocuments) {
  return JSON.stringify([id, documents.termsVersion, documents.privacyVersion]);
}

export function useOrderDocuments(session: IndividualSession | null, api: DocumentsApi) {
  const [confirmed, setConfirmed] = useState("");
  const documents = session?.documents;
  const id = session?.actor?.id;
  if (!id || !documents || documents.termsAccepted && documents.privacyRead) return null;
  const key = documentKey(id, documents);
  return confirmed === key ? null : <DocumentForm key={key} api={api} documents={documents} customerId={id}
    onConfirmed={() => setConfirmed(key)} />;
}

export function DocumentForm({ api, customerId, documents, onConfirmed }: {
  api: DocumentsApi; customerId: string; documents: CustomerDocuments; onConfirmed: () => void;
}) {
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const uncertain = useRef(false);
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const ready = (documents.termsAccepted || terms) && (documents.privacyRead || privacy);
  const { termsVersion, privacyVersion } = documents;
  const changed = "Account o documenti cambiati. Ricarica la pagina per continuare.";

  async function save() {
    if (!ready || pending.current || !api.confirmDocuments) return;
    pending.current = true;
    setBusy(true); setError("");
    try {
      if (uncertain.current) {
        const session = await api.session();
        if (!active.current) return;
        const latest = session.documents;
        if (!latest || session.actor?.id !== customerId || documentKey(customerId, latest) !== documentKey(customerId, documents)) {
          setError(changed); return;
        }
        if (latest.termsAccepted && latest.privacyRead) { onConfirmed(); return; }
      }
      uncertain.current = true;
      const result = await api.confirmDocuments({ expectedCustomerId: customerId, termsVersion, privacyVersion,
        ...(terms && { termsAccepted: true }), ...(privacy && { privacyRead: true }) });
      if (!active.current) return;
      if (!result.termsAccepted || !result.privacyRead || documentKey(customerId, result) !== documentKey(customerId, documents)) {
        setError(changed); return;
      }
      onConfirmed();
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : "Conferma non riuscita. Riprova.");
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  return <section className={styles.documents} aria-label="Documenti PizzaOS">
    <strong>{documents.registration ? "Completa la registrazione" : "Prima del prossimo ordine"}</strong>
    {!documents.termsAccepted && <label className={styles.choice}>
      <input type="checkbox" checked={terms} disabled={busy} onChange={event => setTerms(event.target.checked)} />
      <span>Accetto i <a href="/termini" target="_blank" rel="noopener noreferrer">termini PizzaOS</a></span>
    </label>}
    {!documents.privacyRead && <label className={styles.choice}>
      <input type="checkbox" checked={privacy} disabled={busy} onChange={event => setPrivacy(event.target.checked)} />
      <span>Ho preso visione dell’<a href="/privacy/pizzaos.pdf" target="_blank" rel="noopener noreferrer">informativa privacy PizzaOS</a></span>
    </label>}
    <button type="button" disabled={!ready || busy || !api.confirmDocuments} onClick={() => void save()}>
      {busy ? "Conferma in corso…" : "Conferma documenti"}
    </button>
    {error && <span role="alert">{error}</span>}
  </section>;
}
