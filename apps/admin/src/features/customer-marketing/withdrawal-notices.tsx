"use client";

import type { StoreWithdrawalApi } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import styles from "./customer-marketing.module.css";

export function WithdrawalNotices({ api, storeId, refreshVersion }: { refreshVersion: number; api: StoreWithdrawalApi; storeId: string }) {
  const [items, setItems] = useState<Awaited<ReturnType<StoreWithdrawalApi["withdrawalNotices"]>>>([]);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void api.withdrawalNotices(storeId).then(result => {
      if (!current) return;
      setItems(result.filter(item => item.storeId === storeId));
      setFailed(false);
    }).catch(() => { if (current) { setFailed(true); setItems([]); } });
    return () => { current = false; };
  }, [api, storeId, retry, refreshVersion]);

  return <section aria-label="Dichiarazioni di recesso">
    <h4>Dichiarazioni di recesso</h4>
    <button className={styles.secondary} type="button" onClick={() => setRetry(value => value + 1)}>Aggiorna recessi</button>
    {failed && <p role="alert">Impossibile leggere i recessi. Riprova.</p>}
    {items.map(item => <details key={item.membershipId} className={styles.card}>
      <summary>{item.name} · {new Date(item.transmittedAt).toLocaleString("it-IT")} · Dichiarazione di recesso</summary>
      <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{item.text}</p>
      <p>Cliente · {item.customerId}</p>
    </details>)}
  </section>;
}
