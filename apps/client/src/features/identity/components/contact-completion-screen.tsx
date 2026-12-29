"use client";

import { DocumentForm, PrivacyLinks } from "@/features/privacy";
import { PizzaLoading } from "@/features/loading";
import type { CustomerDocuments, CustomerContactApi, IndividualApi, PhoneVerificationApi, PhoneVerificationChannel } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./sign-in.module.css";
import { PhoneVerificationFields, usePhoneProof } from "./phone-verification-fields";

export function ContactCompletionScreen({ api, contactApi, verificationApi, returnTo, onContinue }: {
  api: Pick<IndividualApi, "session" | "confirmDocuments">;
  contactApi: CustomerContactApi;
  verificationApi?: PhoneVerificationApi;
  returnTo: string;
  onContinue: (target: string) => void;
}) {
  const [state, setState] = useState<"loading" | "guest" | "missing" | "failed">("loading");
  const [registration, setRegistration] = useState<{ id: string; documents: CustomerDocuments } | null>(null);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const [channels, setChannels] = useState<PhoneVerificationChannel[] | undefined>();
  const [proof, setProof] = usePhoneProof();
  const baseline = useRef(""); const uncertain = useRef<{ expected: string; value: string } | null>(null); const generation = useRef(0);
  useEffect(() => {
    const mountedGeneration = ++generation.current;
    let active = true;
    setState("loading"); setError("");
    void api.session().then(async session => {
      if (!active) return;
      if (!session.actor) { setState("guest"); return; }
      if (session.documents?.registration) {
        setRegistration({ id: session.actor.id, documents: session.documents });
        return;
      }
      // Linking an assistant and reading existing orders do not need an order phone.
      if (/^\/ordina\/(?:collegamento|carrello\/assistito|profilo|ordini)(?:[/?#]|$)/.test(returnTo)) {
        onContinue(returnTo); return;
      }
      const contact = await contactApi.get();
      if (!active) return;
      baseline.current = contact.phone; uncertain.current = null;
      setChannels(contact.availableChannels); setProof(null);
      if (contact.phone.trim() && contact.verificationStatus !== "missing") onContinue(returnTo);
      else { setPhone(current => current || contact.phone); setState("missing"); }
    }).catch(() => {
      if (active) { setState("failed"); setError("Telefono salvato non disponibile. Riprova."); }
    });
    return () => { active = false; generation.current = mountedGeneration + 1; };
  }, [api, contactApi, returnTo, onContinue, retry, setProof]);

  async function save() {
    if (saving || !phone.trim()) return;
    const needsVerification = Boolean(verificationApi && channels !== undefined);
    if (needsVerification && (!proof || proof.phone !== phone || proof.expectedPhone !== baseline.current)) return;
    setSaving(true); setError("");
    const token = generation.current;
    try {
      if (uncertain.current) {
        const original = uncertain.current; const current = await contactApi.get();
        if (token !== generation.current) return;
        if (current.phone === original.value && (!needsVerification || current.verificationStatus === "verified")) {
          baseline.current = current.phone; uncertain.current = null; onContinue(returnTo); return;
        }
        if (current.phone !== original.value && current.phone !== original.expected) throw new Error("Il telefono è cambiato da un’altra sessione. Ricarica il telefono salvato per continuare.");
        baseline.current = current.phone; uncertain.current = null;
      }
      const input = { expected: baseline.current, value: phone.trim() };
      if (input.value !== baseline.current || needsVerification) {
        try {
          const saved = proof && needsVerification
            ? await contactApi.save({ phone: input.value }, input.expected, proof.id)
            : await contactApi.save({ phone: input.value }, input.expected);
          if (token === generation.current) baseline.current = saved.phone;
        }
        catch (failure) { if (token === generation.current) uncertain.current = input; throw failure; }
      }
      if (token === generation.current) onContinue(returnTo);
    }
    catch (failure) { if (token === generation.current) { setError(failure instanceof Error ? failure.message : "Non è stato possibile salvare il telefono. Riprova."); setSaving(false); } }
  }

  if (registration) return <div className={styles.page}>
    <DocumentForm api={api} customerId={registration.id} documents={registration.documents}
      onConfirmed={() => { setRegistration(null); setRetry(value => value + 1); }} />
    <a href="/ordina/ordini">I tuoi ordini</a> · <a href="/ordina/profilo">Profilo</a>
  </div>;

  return <div className={styles.page}><section className={styles.card}>
    <h1>Telefono per l&apos;ordine</h1>
    <PrivacyLinks />
    {state === "loading" && <PizzaLoading compact label="Caricamento telefono…" />}
    {state === "guest" && <a href={`/accesso?ritorno=${encodeURIComponent(returnTo)}`}>Accedi e continua</a>}
    {state === "missing" && <>
      <p>Salva il telefono per i tuoi ordini. Potrai modificarlo dalla pagina profilo.</p>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <label>Telefono per l&apos;ordine<input type="tel" autoComplete="tel" required maxLength={100}
          disabled={saving} value={phone} onChange={event => setPhone(event.target.value)} /></label>
        {proof?.phone === phone && proof.expectedPhone === baseline.current && <p role="status">Telefono verificato. Conferma per salvare il numero.</p>}
        {verificationApi && channels !== undefined && !(proof?.phone === phone && proof.expectedPhone === baseline.current) && <PhoneVerificationFields api={verificationApi} phone={phone} expectedPhone={baseline.current} channels={channels}
          onVerified={verification => { setPhone(verification.phone); setProof(verification); }} />}
        <button type="submit" disabled={saving || !phone.trim() || Boolean(verificationApi && channels !== undefined && (!proof || proof.phone !== phone || proof.expectedPhone !== baseline.current))}>{saving ? "Salvataggio…" : "Salva telefono"}</button>
      </form>
    </>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {state === "missing" && error && <button type="button" disabled={saving} onClick={() => setRetry(value => value + 1)}>Ricarica telefono salvato</button>}
    {state === "failed" && <button type="button" onClick={() => setRetry(value => value + 1)}>Riprova</button>}
  </section></div>;
}
