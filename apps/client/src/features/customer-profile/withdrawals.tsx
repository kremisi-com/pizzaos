"use client";

import type { CustomerMembershipApi, CustomerWithdrawalApi, CustomerWithdrawals, WithdrawalContract, WithdrawalReceipt } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./profile.module.css";

function accessDenied(error: unknown) {
  return error && typeof error === "object" && "code" in error &&
    (error.code === "unauthorized" || error.code === "forbidden" || error.code === "demo_session");
}

function download(receipt: WithdrawalReceipt) {
  return `data:text/plain;charset=utf-8,${encodeURIComponent(receipt.text)}`;
}

function Receipt({ value }: { value: WithdrawalReceipt }) {
  return <article className={styles.card}>
    <h3 role="status">Dichiarazione di recesso ricevuta</h3>
    <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{value.text}</p>
    <a download="ricevuta-recesso.txt" href={download(value)}>Scarica ricevuta di recesso</a>
  </article>;
}

function Declaration({ api, contract, account, refresh, blocked }: {
  api: CustomerWithdrawalApi; contract: WithdrawalContract; account: CustomerWithdrawals; refresh: () => void; blocked: boolean;
}) {
  const [name, setName] = useState(account.name);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [saved, setSaved] = useState<WithdrawalReceipt | null>(null);
  const live = useRef(true);
  const sending = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const { membershipId } = contract;
  const { storeId, actorId } = account;
  async function submit() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api.withdraw(storeId, membershipId, {
        name: name.trim(), expectedActorId: actorId, channel: "profile", confirm: true
      });
      if (!live.current) return;
      if (result.membershipId !== membershipId || result.storeId !== storeId || result.name !== name.trim() || !result.text) throw new Error();
      setSaved(result);
      const link = document.createElement("a");
      link.download = "ricevuta-recesso.txt";
      link.href = download(result);
      link.click();
    } catch {
      if (!live.current) return;
      setUncertain(true);
      refresh();
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }

  const receipt = saved ?? contract.receipt;
  if (receipt) return <>
    {open && name.trim() !== receipt.name && <p role="alert">È già presente una dichiarazione con un altro nome. Verifica la ricevuta originale.</p>}
    <Receipt value={receipt} />
  </>;
  return <article className={styles.card}>
    <h3>{contract.recurring ? "Abbonamento" : "Card"} · {contract.planName}</h3>
    <p>{contract.previous ? "Acquisto precedente" : "Ultimo acquisto"}
      {contract.periodStart && ` · Periodo dal ${new Date(contract.periodStart).toLocaleDateString("it-IT")}`}</p>
    <p>{account.storeName} · Contratto <code>{membershipId}</code></p>
    {!open ? <button type="button" onClick={() => setOpen(true)}>Recedere dal contratto qui</button> : <>
      <label>Nome e cognome<input autoComplete="name" disabled={busy} maxLength={150} value={name}
        onChange={event => { setName(event.target.value); setError(""); }} /></label>
      <p>Io, {name.trim()}, dichiaro di recedere dal contratto indicato.</p>
      <p>Riceverai subito la ricevuta nel tuo profilo e come file di testo. Conservala sul dispositivo.</p>
      <p>La sede valuterà gli effetti economici. Nessun rimborso automatico. Il recesso è distinto dalla disdetta del rinnovo e dalla cancellazione dell’account.</p>
      {uncertain && <p role="alert">{blocked ? "Invio non confermato. Verifica la ricevuta prima di riprovare." : "Nessuna ricevuta trovata. Puoi confermare di nuovo."}</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy || blocked || !name.trim()} onClick={() => {
        if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name.trim())) setError("Controlla il nome inserito.");
        else void submit();
      }}>Conferma recesso</button>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => setOpen(false)}>Indietro</button>
    </>}
  </article>;
}

/** Keep access to purchased contracts even when the catalog is no longer listed. */
export function WithdrawalAccess({ api, actorId, stores, refreshVersion, selectedId, purchaseId }: {
  selectedId: string; purchaseId?: string;
  api: Pick<CustomerMembershipApi, "withdrawalStores" | "withdrawals" | "withdraw">; actorId: string; stores: { id: string }[]; refreshVersion: number;
}) {
  const [pinned, setPinned] = useState<string[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void api.withdrawalStores().then(result => {
      if (!current) return;
      setIds(result);
      setFailed(false);
    }).catch((error: unknown) => {
      if (!current) return;
      if (accessDenied(error)) setIds([]);
      setFailed(true);
    });
    return () => { current = false; };
  }, [api, actorId, refreshVersion, retry]);

  // Keep the same keyed editor when a missing catalog returns during confirmation.
  const missing = ids.filter(id => pinned.includes(id) || !stores.some(store => store.id === id));
  const shown = new Set(selectedId ? [selectedId, ...missing] : missing);
  return <div className={styles.form}>
    {failed && <button type="button" onClick={() => setRetry(value => value + 1)}>Riprova a caricare gli altri contratti</button>}
    {[...shown].map(id => <div key={id} onFocus={() => {
      if (id !== selectedId && !pinned.includes(id)) setPinned(values => [...values, id]);
    }}>
      <ProfileWithdrawals api={api} storeId={id} actorId={actorId} refreshVersion={refreshVersion}
        purchaseId={id === selectedId ? purchaseId : undefined} />
    </div>)}
  </div>;
}

export function ProfileWithdrawals({ api, storeId, actorId, refreshVersion, purchaseId }: {
  api: CustomerWithdrawalApi; storeId: string; actorId: string; refreshVersion: number; purchaseId?: string;
}) {
  const [account, setAccount] = useState<CustomerWithdrawals | null>(null);
  const [retry, setRetry] = useState(0);
  const [failure, setFailure] = useState(false);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    let current = true;
    setChecking(true);
    void api.withdrawals(storeId).then(result => {
      if (!current) return;
      if (result.actorId !== actorId || result.storeId !== storeId) {
        setAccount(null);
        setFailure(true);
        return;
      }
      setAccount(result);
      setFailure(false);
    }).catch((error: unknown) => {
      if (!current) return;
      if (accessDenied(error)) setAccount(null);
      setFailure(true);
    })
      .finally(() => { if (current) setChecking(false); });
    return () => { current = false; };
  }, [api, storeId, actorId, refreshVersion, purchaseId, retry]);

  const refresh = () => { setChecking(true); setRetry(value => value + 1); };
  return <>
    {failure && <div role="alert">Impossibile verificare i recessi.
      <button type="button" disabled={checking} onClick={refresh}>Verifica recessi</button>
    </div>}
    {account?.contracts.map(contract => <Declaration key={contract.membershipId} api={api} account={account}
      contract={contract} refresh={refresh} blocked={checking || failure} />)}
  </>;
}
