import type { StoreCopyOptions, StoreCopyRequest, StoreCopyResult } from "@pizzaos/domain";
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

export function DuplicateStore({ api, actorId, storeId, disabled, refresh }: {
  api: CopyActions; actorId: string; storeId: string; disabled: boolean; refresh(): void;
}) {
  const key = "pizzaos:duplicate:" + JSON.stringify([actorId, storeId]);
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
        refresh();
      }
    } catch (error) {
      if (!active.current) return;
      const status = error instanceof Error && "status" in error ? Number(error.status) : 0;
      if (input.mode === "apply" && [400, 403, 404, 409, 422].includes(status)) {
        sessionStorage.removeItem(key);
        setPending(undefined);
      }
      setMessage(error instanceof Error ? error.message : "Operazione non riuscita.");
    } finally {
      locked.current = false;
      if (active.current) setBusy(false);
    }
  }

  if (result?.status === "created") return <p role="status">Sede creata con ordini sospesi.{" "}
    <Link href={`/operazioni?${new URLSearchParams({ sede: result.storeId })}`}>Apri {result.name}</Link>
  </p>;
  return <div className={styles.copy}>
    {message && <p role="alert">{message}</p>}
    {pending ? <>
      <p role="status">{result?.status === "absent" ? "Copia non trovata." : "Verifica la creazione della sede"} {pending.name}</p>
      <Button type="button" disabled={busy || disabled} onClick={() => void send(result?.status === "absent"
        ? pending : { mode: "status", requestId: pending.requestId })}>
        {result?.status === "absent" ? "Riprova" : "Verifica esito"}
      </Button>
    </> : result?.status === "preview" ? <form onSubmit={event => {
      event.preventDefault();
      if (name.trim()) void send({ mode: "apply", name: name.trim(), options, revision: result.revision, requestId: crypto.randomUUID() });
    }}>
      <fieldset disabled={disabled || busy}>
        <legend>Duplica sede</legend>
        <p>{result.products} prodotti · {result.promotions} promozioni pubblicate</p>
        <label>Nome della nuova sede
          <input type="text" required maxLength={200} value={name} onChange={event => setName(event.target.value)} />
        </label>
        <div className={styles.options}>{choices.map(([field, label]) =>
          <label key={field}><input type="checkbox" checked={options[field]}
            disabled={!options.menu && (field === "photos" || field === "promotions")}
            onChange={event => {
              const checked = event.target.checked;
              setOptions({ ...options, [field]: checked, ...(field === "menu" && !checked && { photos: false, promotions: false }) });
            }} /> {label}</label>)}</div>
        <p>Ordini sospesi. Indirizzo, sottodominio, contatti, accessi, giacenze, storico e pagamenti restano esclusi.</p>
        <div className={styles.actions}>
          <Button type="button" variant="secondary" onClick={() => setResult(undefined)}>Annulla</Button>
          <Button type="submit" disabled={!name.trim()}>Crea copia</Button>
        </div>
      </fieldset>
    </form> : <Button type="button" variant="secondary" disabled={disabled || busy} onClick={() => void send({ mode: "preview" })}>
      {message ? "Aggiorna anteprima" : "Duplica sede"}
    </Button>}
  </div>;
}
