import type { ReleaseTarget, StoreCopyDestination, StoreCopyOptions, StoreCopyRequest, StoreCopyResult } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./duplicate-store.module.css";

export interface CopyActions {
  duplicateStore(storeId: string, input: StoreCopyRequest): Promise<StoreCopyResult>;
}
type Apply = Extract<StoreCopyRequest, { mode: "apply" }>;
export const choices = [
  ["menu", "Menu e prezzi"], ["photos", "Foto"], ["promotions", "Promozioni"],
  ["schedule", "Orari e capacità"], ["delivery", "Zone di consegna"], ["branding", "Logo e colori"]
] as const;

export function DuplicateStore({ api, actorId, storeId, disabled, refresh, source, destination, connected }: {
  connected?: boolean;
  source?: ReleaseTarget; destination?: StoreCopyDestination;
  api: CopyActions; actorId: string; storeId: string; disabled: boolean; refresh(): void;
}) {
  const route = destination ? { destination } : {};
  const label = destination === "sandbox" ? "Copia in Sandbox" : destination ? "Copia in Produzione" : "Duplica sede";
  const [editing, setEditing] = useState(false);
  const key = (process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1" ? "production." : "") + "pizzaos:duplicate:" + JSON.stringify(destination ? [actorId, storeId, source, destination] : [actorId, storeId]);
  const [name, setName] = useState("");
  const [options, setOptions] = useState<StoreCopyOptions>({
    menu: true, photos: true, promotions: true, schedule: true, delivery: true, branding: false
  });
  const [result, setResult] = useState<StoreCopyResult>();
  const [pending, setPending] = useState<Apply>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const locked = useRef(false);
  useEffect(() => {
    active.current = true;
    const saved = sessionStorage.getItem(key);
    if (saved) {
      const draft: Apply = JSON.parse(saved);
      setName(draft.name);
      setOptions(draft.options);
      setPending(draft);
    }
    return () => { active.current = false; };
  }, [key]);

  async function send(input: StoreCopyRequest) {
    if (locked.current || disabled) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (input.mode === "apply") {
        sessionStorage.setItem(key, JSON.stringify(input));
        setPending(input);
        setResult(undefined);
      }
      const response = await api.duplicateStore(storeId, input);
      if (!active.current) return;
      setResult(response);
      if (response.status === "created") {
        sessionStorage.removeItem(key);
        setPending(undefined);
        if (!destination) refresh();
      }
    } catch (error) {
      if (!active.current) return;
      const status = error instanceof Error && "status" in error ? Number(error.status) : 0;
      if (input.mode === "apply" && [400, 403, 404, 409, 422].includes(status)) {
        sessionStorage.removeItem(key);
        setPending(undefined);
        if (destination) setEditing(true);
      }
      setMessage(error instanceof Error ? error.message : "Operazione non riuscita.");
    } finally {
      locked.current = false;
      if (active.current) setBusy(false);
    }
  }

  if (destination && !connected && !pending) return <Button type="button" variant="secondary" disabled>{label} · Non attivo</Button>;
  if (destination && result?.status === "created") return <p role="status">{label} completata. {result.name} · Ordini sospesi.</p>;
  if (result?.status === "created") return <p role="status">Sede creata con ordini sospesi.{" "}
    <Link href={`/operazioni?${new URLSearchParams({ sede: result.storeId })}`}>Apri {result.name}</Link>
  </p>;
  return <div className={styles.copy}>
    {message && <p role="alert">{message}</p>}
    {pending ? <>
      <p role="status">{destination && label + " · "}{result?.status === "absent" ? "Copia non trovata." : "Verifica la creazione della sede"} {pending.name}</p>
      <Button type="button" disabled={busy || disabled} onClick={() => void send(result?.status === "absent"
        ? pending : { ...route, mode: "status", requestId: pending.requestId })}>
        {result?.status === "absent" ? "Riprova" : "Verifica esito"}
      </Button>
      {destination === "sandbox" && source && <a target="_blank" rel="noopener noreferrer"
        href={`https://admin.sandbox.pizzaos.app/piattaforma/pizzerie#${new URLSearchParams({ copia: pending.requestId, origine: source, sede: storeId })}`}>
        Verifica esito · Sandbox
      </a>}
    </> : editing || result?.status === "preview" ? <form onSubmit={event => {
      event.preventDefault();
      if (!name.trim()) return;
      if (result?.status === "preview") void send({ ...route, mode: "apply", name: name.trim(), options,
        revision: result.revision, requestId: crypto.randomUUID() });
      else if (destination) void send({ destination, mode: "preview", name: name.trim(), options });
    }}>
      <fieldset disabled={disabled || busy}>
        <legend>{label}</legend>
        {destination && <p>{source === "pilot" ? "Pilot" : "Sandbox"} → {destination === "sandbox" ? "Sandbox" : "Produzione"}</p>}
        {result?.status === "preview" && <p>{result.products} prodotti · {result.promotions} promozioni pubblicate</p>}
        <label>Nome della nuova sede
          <input type="text" required maxLength={200} value={name} onChange={event => { setName(event.target.value); if (destination) setResult(undefined); }} />
        </label>
        <div className={styles.options}>{choices.map(([field, label]) =>
          <label key={field}><input type="checkbox" checked={options[field]}
            disabled={!options.menu && (field === "photos" || field === "promotions")}
            onChange={event => {
              const checked = event.target.checked;
              if (destination) setResult(undefined);
              setOptions({ ...options, [field]: checked, ...(field === "menu" && !checked && { photos: false, promotions: false }) });
            }} /> {label}</label>)}</div>
        <p>Ordini sospesi. Indirizzo, sottodominio, contatti, accessi, giacenze, storico e pagamenti restano esclusi.</p>
        <div className={styles.actions}>
          <Button type="button" variant="secondary" onClick={() => { setResult(undefined); setEditing(false); setMessage(""); }}>Annulla</Button>
          <Button type="submit" disabled={!name.trim() || (!!destination && !Object.values(options).some(Boolean))}>{destination && result?.status !== "preview" ? "Aggiorna anteprima" : "Crea copia"}</Button>
        </div>
      </fieldset>
    </form> : <Button type="button" variant="secondary" disabled={disabled || busy} onClick={() => destination ? setEditing(true) : void send({ mode: "preview" })}>
      {message ? "Aggiorna anteprima" : label}
    </Button>}
  </div>;
}

export function CopyReceipt({ api, target }: { api: CopyActions; target?: ReleaseTarget }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!target || target === "pilot") return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const requestId = params.get("copia");
    const origin = params.get("origine");
    const store = params.get("sede");
    if (!requestId || !store?.trim() || store.length > 200 || [".", "..", "__proto__", "constructor", "prototype"].includes(store) || (origin !== "pilot" && origin !== "sandbox")) return;
    let active = true;
    void api.duplicateStore(store, { mode: "status", destination: target, origin, requestId }).then(result => {
      if (active) setMessage(result.status === "created" ? "Sede creata con ordini sospesi. " + result.name : "Copia non trovata.");
    }, () => { if (active) setMessage("Verifica della copia non riuscita."); });
    return () => { active = false; };
  }, [api, target]);
  return message ? <p role="status">{message}</p> : null;
}
