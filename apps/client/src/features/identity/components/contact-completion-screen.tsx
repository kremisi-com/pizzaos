"use client";

import type { CustomerContactApi, IndividualApi } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import styles from "./sign-in.module.css";

export function ContactCompletionScreen({ api, contactApi, returnTo, onContinue }: {
  api: Pick<IndividualApi, "session">;
  contactApi: CustomerContactApi;
  returnTo: string;
  onContinue: (target: string) => void;
}) {
  const [state, setState] = useState<"loading" | "guest" | "missing" | "failed">("loading");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState("loading"); setError("");
    void api.session().then(async session => {
      if (!active) return;
      if (!session.actor) { setState("guest"); return; }
      const contact = await contactApi.get();
      if (!active) return;
      if (contact.phone.trim()) onContinue(returnTo);
      else setState("missing");
    }).catch(() => {
      if (active) { setState("failed"); setError("Telefono salvato non disponibile. Riprova."); }
    });
    return () => { active = false; };
  }, [api, contactApi, returnTo, onContinue, retry]);

  async function save() {
    if (saving || !phone.trim()) return;
    setSaving(true); setError("");
    try { await contactApi.save({ phone: phone.trim() }); onContinue(returnTo); }
    catch { setError("Non è stato possibile salvare il telefono. Riprova."); setSaving(false); }
  }

  return <div className={styles.page}><section className={styles.card}>
    <h1>Telefono per l&apos;ordine</h1>
    {state === "loading" && <p role="status">Caricamento telefono…</p>}
    {state === "guest" && <a href={`/accesso?ritorno=${encodeURIComponent(returnTo)}`}>Accedi e continua</a>}
    {state === "missing" && <>
      <p>Salva il telefono per i tuoi ordini. Potrai modificarlo dalla pagina profilo.</p>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <label>Telefono per l&apos;ordine<input type="tel" autoComplete="tel" required maxLength={100}
          disabled={saving} value={phone} onChange={event => setPhone(event.target.value)} /></label>
        <button type="submit" disabled={saving || !phone.trim()}>{saving ? "Salvataggio…" : "Salva telefono"}</button>
      </form>
    </>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {state === "failed" && <button type="button" onClick={() => setRetry(value => value + 1)}>Riprova</button>}
  </section></div>;
}
