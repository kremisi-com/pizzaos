import type { CustomerPrivacyApi, PrivacyExport, PrivacyIntent, PrivacyReceipt } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./profile.module.css";

const states = { queued: "Richiesta ricevuta", waiting: "In attesa della chiusura degli ordini o dei benefici già pagati",
  review: "In verifica con PizzaOS", done: "Completata" };

function Receipt({ value }: { value: PrivacyReceipt }) {
  return <p role="status">{value.kind === "erase" ? "Cancellazione" : "Assistenza"} · {value.storeId ?? "Intero account"} · {states[value.status]}</p>;
}

export function ProfilePrivacy({ api, customerId, storeId, storeName, edit, refresh }: {
  api: CustomerPrivacyApi; customerId: string; storeId: string; storeName?: string; edit(): void; refresh(): void;
}) {
  const [data, setData] = useState<PrivacyExport>();
  const [scope, setScope] = useState<"account" | "store">();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<PrivacyIntent>();
  const retry = useRef<PrivacyIntent | undefined>(undefined);
  const [receipt, setReceipt] = useState<PrivacyReceipt>();
  const [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const selected = scope === "store" ? storeId : null;
  const reset = () => { setScope(undefined); setConfirmed(false); };
  function acknowledge(result: PrivacyReceipt) {
    retry.current = undefined;
    setReceipt(result); setData(undefined); setUncertain(undefined); reset(); refresh();
  }
  async function read(pending?: PrivacyIntent) {
    setBusy(true); setError(""); setData(undefined);
    try {
      const result = await api.read(customerId);
      if (!active.current) return;
      if (result.customerId !== customerId) throw new Error();
      const saved = pending && result.requests.find(item => item.kind === pending.kind && item.storeId === pending.storeId
        && (item.id === pending.requestId || item.aliases?.includes(pending.requestId)));
      if (saved) acknowledge(saved);
      else {
        setData(result); setReceipt(undefined); setUncertain(undefined);
        if (pending) setError("Richiesta non trovata. Verifica i dati prima di riprovare.");
      }
    } catch { if (active.current) setError("Esito non verificabile. Rileggi i dati o accedi nuovamente."); }
    finally { if (active.current) setBusy(false); }
  }
  async function send(kind: PrivacyIntent["kind"]) {
    if (!scope || busy || uncertain || kind === "erase" && !confirmed) return;
    const previous = retry.current;
    const requestId = previous?.kind === kind && previous.storeId === selected ? previous.requestId : crypto.randomUUID();
    const base = { requestId, expectedCustomerId: customerId, storeId: selected };
    const input: PrivacyIntent = kind === "erase" ? { ...base, kind, confirmScope: scope, forfeitPointsAndCoupons: true } : { ...base, kind };
    retry.current = input;
    setBusy(true); setError(""); setReceipt(undefined); setData(undefined);
    try {
      const result = await api.submit(input);
      if (active.current) acknowledge(result);
    } catch {
      if (!active.current) return;
      setUncertain(input);
      await read(input);
    } finally { if (active.current) setBusy(false); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = "pizzaos.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className={styles.form}>
    <p>PizzaOS gestisce le richieste anche per conto della sede, su sue istruzioni. Puoi scrivere a <a href="mailto:privacy@pizzaos.app">privacy@pizzaos.app</a>.</p>
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={() => void read(uncertain)}>{uncertain ? "Verifica esito" : "Consulta i miei dati"}</button>
      <button type="button" className={styles.secondary} onClick={edit}>Correggi i dati personali</button>
    </div>
    {data && <div className={styles.card}>
      {data.requests.map(item => <Receipt key={item.id} value={item} />)}
      <details><summary>Dati dell’account e delle sedi</summary><pre style={{ whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:"18rem",overflow:"auto" }}>{JSON.stringify(data.data,null,2)}</pre></details>
      <button type="button" onClick={download}>Scarica i dati in JSON</button>
    </div>}
    <label>Ambito della richiesta
      <select value={scope ?? ""} disabled={busy || !!uncertain} onChange={event => {
        setScope(event.target.value === "account" ? "account" : event.target.value === "store" ? "store" : undefined);
        retry.current = undefined; setConfirmed(false); setError("");
      }}>
        <option value="">Scegli l’ambito</option>
        {storeId && <option value="store">Solo questa sede · {storeName}</option>}
        <option value="account">Intero account e tutte le sedi</option>
      </select>
    </label>
    {scope && <div className={styles.card}>
      <button type="button" className={styles.secondary} disabled={busy || !!uncertain} onClick={() => void send("assistance")}>Richiedi assistenza per un caso complesso</button>
      <h3>{scope === "store" ? "Cancella i dati di questa sede" : "Cancella l’account"}</h3>
      <p>{scope === "store" ? "Il profilo e i dati delle altre sedi restano disponibili." : "La richiesta riguarda tutte le sedi. Al termine non potrai più accedere all’account."}</p>
      <p>Disattiveremo i rinnovi. Potrai utilizzare le card già pagate fino a esaurimento o scadenza. Conserveremo solo i dati necessari per questi utilizzi, gli ordini aperti, gli obblighi e le contestazioni. Al termine completeremo la cancellazione.</p>
      <label className={styles.check}><input type="checkbox" checked={confirmed} disabled={busy || !!uncertain} onChange={event => setConfirmed(event.target.checked)} />
        Confermo la perdita dei punti e dei coupon promozionali inutilizzati {scope === "store" ? "di questa sede" : "di tutte le sedi"}.</label>
      <button type="button" disabled={!confirmed || busy || !!uncertain} onClick={() => void send("erase")}>Conferma cancellazione {scope === "store" ? "per questa sede" : "dell’account"}</button>
    </div>}
    {busy && <p role="status">Verifica in corso…</p>}
    {error && <p role="alert">{error}</p>}
    {receipt && <Receipt value={receipt} />}
  </div>;
}
