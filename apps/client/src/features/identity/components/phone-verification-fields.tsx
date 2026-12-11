"use client";

import type { PhoneVerification, PhoneVerificationApi, PhoneVerificationChannel, PhoneVerificationStart } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./phone-verification.module.css";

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

function VerificationAttempt({ api, phone, expectedPhone, channels = ["sms", "whatsapp"], onVerified }: PhoneVerificationFieldsProps) {
  const [channel, setChannel] = useState<PhoneVerificationChannel>(channels[0] ?? "sms");
  const [verification, setVerification] = useState<PhoneVerification | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const alive = useRef(false);
  const writing = useRef(false);
  const uncertainCheck = useRef(false);
  const send = useRef<PhoneVerificationStart | null>(null);
  useEffect(() => {
    alive.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [api]);

  function accept(result: PhoneVerification) {
    if (!alive.current) return;
    if (comparable(result.phone) !== comparable(phone) || result.expectedPhone !== expectedPhone) {
      setError("Il telefono è cambiato. Richiedi una nuova verifica."); return;
    }
    setVerification(result);
    if (result.status === "approved") { setCode(""); onVerified(result); }
    else if (result.status === "uncertain") setError("Invio da verificare. Puoi controllare l’esito prima di richiedere un altro codice.");
    else if (result.status === "expired" || result.status === "failed") setError("La verifica non è più valida. Richiedi un nuovo codice.");
  }
  async function start() {
    if (writing.current || !phone.trim() || !channels.includes(channel)) return;
    writing.current = true; setBusy(true); setError("");
    const input = send.current ?? { requestId: crypto.randomUUID(), phone, expectedPhone, channel };
    send.current = input;
    try {
      const result = await api.start(input);
      if (!alive.current) return;
      send.current = null; uncertainCheck.current = false; setCode(""); accept(result);
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : "Invio non confermato. Riprova per verificarne l’esito.");
    } finally { writing.current = false; if (alive.current) setBusy(false); }
  }
  async function check() {
    if (writing.current || !verification) return;
    writing.current = true; setBusy(true); setError("");
    try {
      if (uncertainCheck.current || verification.status === "uncertain") {
        const result = await api.get(verification.id);
        if (!alive.current) return;
        accept(result); uncertainCheck.current = false;
        // A recovery click only reads. A pending code can be checked explicitly next.
        return;
      }
      try { accept(await api.check(verification.id, code)); }
      catch (failure) {
        const uncertain = failure instanceof TypeError || Boolean(failure && typeof failure === "object" && "uncertain" in failure && failure.uncertain);
        uncertainCheck.current = uncertain;
        throw failure;
      }
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : "Verifica non confermata. Riprova per controllarne l’esito.");
    } finally { writing.current = false; if (alive.current) setBusy(false); }
  }
  const remaining = verification ? Math.max(0, Math.ceil((Date.parse(verification.resendAt) - now) / 1000)) : 0;
  return <fieldset className={styles.fields} disabled={busy}>
    <legend>Verifica del telefono</legend>
    {channels.length === 0 ? <p role="status">Verifica del telefono temporaneamente non disponibile. Riprova più tardi.</p> : <>
      <label>Ricevi il codice tramite<select value={channel} disabled={Boolean(send.current)} onChange={event => {
        setChannel(event.target.value === "whatsapp" ? "whatsapp" : "sms");
      }}>{channels.map(item => <option key={item} value={item}>{item === "sms" ? "SMS" : "WhatsApp"}</option>)}</select></label>
      <button type="button" disabled={!phone.trim() || remaining > 0 || verification?.status === "approved"} onClick={() => void start()}>
        {send.current ? "Verifica invio" : verification ? "Invia un nuovo codice" : "Invia codice"}
      </button>
      {remaining > 0 && <p role="status">Puoi richiedere un nuovo codice tra {remaining} secondi.</p>}
      {verification && verification.status !== "approved" && <>
        <p>Codice richiesto per {verification.phone} tramite {verification.channel === "sms" ? "SMS" : "WhatsApp"}.</p>
        <label>Codice di verifica<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code}
          onChange={event => setCode(event.target.value.replace(/\D/g, ""))} /></label>
        <button type="button" disabled={!code && !uncertainCheck.current && verification.status !== "uncertain"} onClick={() => void check()}>
          {uncertainCheck.current || verification.status === "uncertain" ? "Verifica esito" : "Verifica codice"}
        </button>
      </>}
      {verification?.status === "approved" && <p role="status">Telefono verificato. Conferma per salvare il numero.</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
