"use client";

import type { PhoneVerification, PhoneVerificationApi, PhoneVerificationChannel, PhoneVerificationStart } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./phone-verification.module.css";

export function usePhoneProof() {
  const [proof, setProof] = useState<PhoneVerification | null>(null);
  useEffect(() => {
    if (!proof) return;
    const timer = window.setTimeout(() => setProof(current => current === proof ? null : current),
      Math.max(0, Date.parse(proof.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [proof]);
  return [proof, setProof] as const;
}

export interface PhoneVerificationFieldsProps {
  api: PhoneVerificationApi;
  phone: string;
  expectedPhone: string;
  channels?: PhoneVerificationChannel[];
  onVerified: (verification: PhoneVerification) => void;
}

// Used only to compare a reply with the entered candidate; the service validates it.
function comparable(phone: string) {
  const compact = phone.replace(/[\s().-]/g, "");
  return compact.startsWith("+") ? compact : compact.startsWith("00") ? `+${compact.slice(2)}` : `+39${compact}`;
}

/** Approval is returned to the owning form; this widget never saves the contact. */
export function PhoneVerificationFields(props: PhoneVerificationFieldsProps) {
  return <VerificationAttempt key={JSON.stringify([props.phone, props.expectedPhone])} {...props} />;
}

function VerificationAttempt({ api, phone, expectedPhone, channels = ["whatsapp", "sms"], onVerified }: PhoneVerificationFieldsProps) {
  const preferredChannel = channels.includes("whatsapp") ? "whatsapp" : "sms";
  const [chosenChannel, setChannel] = useState<PhoneVerificationChannel>(preferredChannel);
  const channel = channels.includes(chosenChannel) ? chosenChannel : preferredChannel;
  const [verification, setVerification] = useState<PhoneVerification | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [requestedAt, setRequestedAt] = useState<number | null>(null);
  const alive = useRef(false);
  const writing = useRef(false);
  const uncertainCheck = useRef(false);
  const send = useRef<PhoneVerificationStart | null>(null);
  const operation = useRef(0);
  const currentChannel = useRef(channel);
  currentChannel.current = channel;
  useEffect(() => {
    alive.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { alive.current = false; operation.current += 1; window.clearInterval(timer); };
  }, [api]);

  function accept(result: PhoneVerification, attempt: number, expectedChannel: PhoneVerificationChannel, expectedId?: string) {
    if (!alive.current || operation.current !== attempt || currentChannel.current !== expectedChannel) return;
    if (comparable(result.phone) !== comparable(phone) || result.expectedPhone !== expectedPhone) {
      setError("Il telefono è cambiato. Richiedi una nuova verifica."); return;
    }
    if (result.channel !== expectedChannel || expectedId !== undefined && result.id !== expectedId) {
      setError("La risposta non corrisponde alla verifica richiesta. Riprova per controllarne l’esito."); return;
    }
    setVerification(result);
    if (result.status === "approved") { setCode(""); onVerified(result); }
    else if (result.status === "uncertain") setError("Invio da verificare. Puoi controllare l’esito prima di richiedere un altro codice.");
    else if (result.status === "expired" || result.status === "failed" || result.status === "superseded") setError("La verifica non è più valida. Richiedi un nuovo codice.");
  }
  function chooseChannel(next: PhoneVerificationChannel) {
    if (writing.current || !channels.includes(next)) return;
    operation.current += 1;
    currentChannel.current = next;
    setChannel(next); setCode(""); setError(""); uncertainCheck.current = false;
    // Choosing an alternative is explicit abandonment of an unconfirmed send.
    // The local cooldown survives; a new request is sent only on the next click.
    send.current = null;
  }
  async function start() {
    if (writing.current || !phone.trim() || !channels.includes(channel)) return;
    if (!send.current && remaining > 0) return;
    writing.current = true; setBusy(true); setError("");
    const recovering = send.current !== null;
    const input = send.current ?? { requestId: crypto.randomUUID(), phone, expectedPhone, channel };
    send.current = input;
    const attempt = ++operation.current;
    if (!recovering) {
      const dispatchedAt = Date.now();
      setRequestedAt(dispatchedAt); setNow(dispatchedAt);
    }
    try {
      const result = await api.start(input);
      if (!alive.current || operation.current !== attempt || currentChannel.current !== input.channel) return;
      if (result.channel !== input.channel || comparable(result.phone) !== comparable(phone) || result.expectedPhone !== expectedPhone) {
        setError("La risposta non corrisponde alla verifica richiesta. Riprova per controllarne l’esito."); return;
      }
      send.current = null; uncertainCheck.current = false; setCode(""); accept(result, attempt, input.channel);
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : "Invio non confermato. Riprova per verificarne l’esito.");
    } finally { writing.current = false; if (alive.current) setBusy(false); }
  }
  async function check() {
    if (writing.current || !verification || verification.channel !== channel || !channels.includes(channel)) return;
    writing.current = true; setBusy(true); setError("");
    const attempt = ++operation.current;
    try {
      if (uncertainCheck.current || verification.status === "uncertain" && (channel !== "whatsapp" || !code)) {
        const result = await api.get(verification.id);
        if (!alive.current) return;
        accept(result, attempt, channel, verification.id); uncertainCheck.current = false;
        // A recovery click only reads. A pending code can be checked explicitly next.
        return;
      }
      try { accept(await api.check(verification.id, code), attempt, channel, verification.id); }
      catch (failure) {
        const uncertain = failure instanceof TypeError || Boolean(failure && typeof failure === "object" && "uncertain" in failure && failure.uncertain);
        uncertainCheck.current = uncertain;
        throw failure;
      }
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : "Verifica non confermata. Riprova per controllarne l’esito.");
    } finally { writing.current = false; if (alive.current) setBusy(false); }
  }
  const resendAt = Math.max(verification ? Date.parse(verification.resendAt) : 0, requestedAt === null ? 0 : requestedAt + 60_000);
  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const activeVerification = verification?.channel === channel ? verification : null;
  const terminal = activeVerification && ["expired", "failed", "superseded"].includes(activeVerification.status);
  return <fieldset className={styles.fields} disabled={busy}>
    <legend>Verifica del telefono</legend>
    {channels.length === 0 ? <p role="status">Verifica del telefono temporaneamente non disponibile. Riprova più tardi.</p> : <>
      <button type="button" disabled={!phone.trim() || !send.current && remaining > 0 || activeVerification?.status === "approved"} onClick={() => void start()}>
        {send.current ? "Verifica invio" : channel === "whatsapp" ? "Ricevi il codice su WhatsApp" : "Ricevi il codice via SMS"}
      </button>
      {channel === "whatsapp" && channels.includes("sms") && activeVerification?.status !== "approved" && <button className={styles.alternative} type="button" onClick={() => chooseChannel("sms")}>
        {verification || send.current ? "Non ricevi il codice? Prova via SMS" : "Non ho WhatsApp"}
      </button>}
      {remaining > 0 && <p role="status">Puoi richiedere un nuovo codice tra {remaining} secondi.</p>}
      {activeVerification && activeVerification.status !== "approved" && !terminal && <>
        <p>Codice richiesto per {activeVerification.phone} tramite {activeVerification.channel === "sms" ? "SMS" : "WhatsApp"}.</p>
        <label>Codice di verifica<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code}
          onChange={event => setCode(event.target.value.replace(/\D/g, ""))} /></label>
        <button type="button" disabled={!code && !uncertainCheck.current && activeVerification.status !== "uncertain"} onClick={() => void check()}>
          {uncertainCheck.current || activeVerification.status === "uncertain" && (channel !== "whatsapp" || !code) ? "Verifica esito" : "Verifica codice"}
        </button>
      </>}
      {activeVerification?.status === "approved" && <p role="status">Telefono verificato. Conferma per salvare il numero.</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
