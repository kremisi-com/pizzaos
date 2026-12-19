import type { CommercialStore, DemoTransferRequest, DemoTransferResult, StoreCopyOptions } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { choices } from "./duplicate-store";
import styles from "./duplicate-store.module.css";

export interface TransferActions {
  transferDemo?(id: string, input: DemoTransferRequest): Promise<DemoTransferResult>;
}
type Apply = Extract<DemoTransferRequest, { mode: "apply" }>;
type Props = { api: TransferActions; actorId: string; disabled: boolean; refresh(): void };
const initial = { menu: true, photos: true, promotions: false, branding: true, schedule: true, delivery: true };

export function CommercialDirectory({ rows, query, ...props }: Props & { rows: CommercialStore[]; query: string }) {
  const [environment, filter] = useState("");
  const [status, select] = useState("");
  const label = (row: CommercialStore) => row.environment === "production" ? row.status : row.linked ? "Già registrata" : "Demo";
  return <section>
    <label>Ambiente<select value={environment} onChange={event => filter(event.target.value)}>
      <option value="">Tutti</option><option value="sandbox">Sandbox</option><option value="production">Produzione</option>
    </select></label>
    <label>Stato commerciale<select value={status} onChange={event => select(event.target.value)}>
      <option value="">Tutti</option>{Array.from(new Set(rows.map(label)), value => <option key={value}>{value}</option>)}
    </select></label>
    {rows.map(row => <div key={JSON.stringify([props.actorId, row.environment, row.id])}
      hidden={Boolean((environment && environment !== row.environment) || (status && label(row) !== status)
        || !row.name.toLocaleLowerCase("it-IT").includes(query))}>
      <strong>{row.name}</strong> · {row.environment === "sandbox" ? "Sandbox" : "Produzione"} · {label(row)}
      {row.environment === "sandbox" && <Transfer {...props} id={row.id} linked={row.linked} />}
    </div>)}
  </section>;
}

function Transfer({ api, actorId, id, disabled, refresh, linked }: Props & { id: string; linked: boolean }) {
  const key = "transfer:" + JSON.stringify([actorId, id]);
  const [open, show] = useState(false);
  const [options, choose] = useState<StoreCopyOptions>(initial);
  const [result, receive] = useState<DemoTransferResult>();
  const [pending, save] = useState<Apply>();
  const [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  const active = useRef(false);
  const lock = useRef(false);
  useEffect(() => {
    active.current = true;
    try {
      const value = sessionStorage.getItem(key);
      if (value) {
        const draft: Apply = JSON.parse(value);
        save(draft);
        choose(draft.options);
        show(true);
      }
    } catch { fail(true); }
    return () => { active.current = false; };
  }, [key]);

  async function send(input: DemoTransferRequest) {
    if (disabled || lock.current || !api.transferDemo) return;
    lock.current = true;
    wait(true);
    fail(false);
    try {
      if (input.mode === "apply") {
        sessionStorage.setItem(key, JSON.stringify(input));
        save(input);
        receive(undefined);
      }
      const response = await api.transferDemo(id, input);
      if (!active.current) return;
      receive(response);
      if (response.status === "created" || response.status === "linked") {
        sessionStorage.removeItem(key);
        save(undefined);
        refresh();
      }
    } catch (reason) {
      if (!active.current) return;
      fail(true);
      if (reason instanceof Error && "status" in reason
        && ((input.mode === "apply" && [400, 403, 404, 409, 422].includes(Number(reason.status)))
          || (input.mode === "status" && reason.status === 409))) {
        receive(undefined);
        refresh();
        sessionStorage.removeItem(key);
        save(undefined);
      }
    } finally {
      lock.current = false;
      if (active.current) wait(false);
    }
  }

  if (result?.status === "created" || result?.status === "linked") return <p role="status">{result.name} · {
    result.status === "created" ? "Sede creata con ordini sospesi" : "Già registrata"}</p>;
  if (linked && !pending) return null;
  if (!api.transferDemo) return <p>Trasferimento non disponibile</p>;
  if (!open) return <Button type="button" disabled={disabled} onClick={() => show(true)}>Trasferisci in produzione</Button>;
  return <fieldset className={styles.copy} disabled={disabled || busy}>
    <legend>Trasferisci in produzione</legend>
    {error && <p role="alert">Trasferimento non disponibile</p>}
    {pending ? <Button type="button" onClick={() => void send(result?.status === "absent"
      ? pending : { mode: "status", requestId: pending.requestId })}>
      {result?.status === "absent" ? "Riprova" : "Verifica esito"}</Button> : <>
      <div className={styles.options}>{choices.map(([field, label]) =>
        <label key={field}><input type="checkbox" checked={options[field]}
          disabled={!options.menu && (field === "photos" || field === "promotions")}
          onChange={event => {
            const checked = event.target.checked;
            choose({ ...options, [field]: checked, ...(field === "menu" && !checked ? { photos: false, promotions: false } : {}) });
            receive(undefined);
          }} />{label}</label>)}</div>
      {result?.status === "preview" ? <form key={result.revision} onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (!fields.has("owner") || (result.promotions.length && !fields.has("verified"))) return;
        void send({ mode: "apply", requestId: crypto.randomUUID(), revision: result.revision, options,
          ownershipVerified: true, promotionsVerified: fields.has("verified") });
      }}>
        <p>{result.ownerEmail} · {result.address}</p>
        <p>{result.existing !== null ? "Già registrata · " + result.existing : result.products + " prodotti · Indirizzo da riconfermare"}</p>
        {result.promotions.length > 0 && <><p>{result.promotions.join(" · ")}</p>
          <label><input type="checkbox" required name="verified" />Promozioni verificate</label></>}
        <label><input type="checkbox" required name="owner" />Titolare verificato</label>
        <Button type="submit">Conferma trasferimento</Button>
      </form> : <Button type="button" onClick={() => void send({ mode: "preview", options })}>Anteprima</Button>}
      <Button type="button" onClick={() => { show(false); receive(undefined); }}>Annulla</Button>
    </>}
  </fieldset>;
}
