"use client";

import type { StoreStripeAdminApi, StoreStripeReadiness, StoreStripeStatus } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import styles from "./store-stripe.module.css";

const readinessText: Record<StoreStripeReadiness, string> = {
  unlinked: "Conto da collegare",
  action_required: "Dati richiesti da Stripe",
  pending: "Verifica in corso",
  ready: "Conto abilitato agli incassi",
  restricted: "Incassi non disponibili"
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Impossibile aggiornare il collegamento Stripe.";
}

export function StoreStripePanel({ api, storeId, canManage, onboardingReturn }: {
  api: StoreStripeAdminApi;
  storeId: string;
  canManage: boolean;
  onboardingReturn?: "return" | "refresh";
}) {
  const [status, setStatus] = useState<StoreStripeStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [preview, setPreview] = useState<{ accountId: string; revision: number } | null>(null);
  const active = useRef(true);
  const pending = useRef(false);
  const requestId = useRef<string | null>(null);
  const refreshed = useRef(false);

  function follow(redirectUrl: string) {
    const url = new URL(redirectUrl);
    if (url.protocol !== "https:" || url.host !== "connect.stripe.com" || url.username || url.password) {
      throw new Error("Indirizzo Stripe non valido.");
    }
    window.location.assign(url.href);
  }

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    pending.current = true;
    setBusy(true);
    setError("");
    void (async () => {
      try {
        const observed = onboardingReturn || reload ? await api.reconcile(storeId) : await api.read(storeId);
        if (!current) return;
        setStatus(observed);
        if (onboardingReturn === "refresh" && !refreshed.current && observed.enabled
          && (observed.readiness === "action_required" || observed.readiness === "restricted")) {
          refreshed.current = true;
          requestId.current ??= crypto.randomUUID();
          const { redirectUrl } = await api.startOnboarding(storeId, { requestId: requestId.current });
          if (current) follow(redirectUrl);
        }
      } catch (failure) {
        if (current) setError(errorText(failure));
      } finally {
        if (current) {
          pending.current = false;
          setBusy(false);
        }
      }
    })();
    return () => { current = false; };
  }, [api, storeId, reload, onboardingReturn]);

  async function run(work: () => Promise<void>, confirmed?: (observed: StoreStripeStatus) => boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try { await work(); }
    catch (failure) {
      if (!active.current) return;
      setPreview(null);
      try {
        const observed = await api.read(storeId);
        if (!active.current) return;
        setStatus(observed);
        if (confirmed?.(observed)) return;
      } catch { /* Report the original error. */ }
      if (active.current) setError(errorText(failure));
    } finally {
      if (active.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  function enable(enabled: boolean, expectedRevision: number) {
    void run(async () => {
      const observed = await api.setEnabled(storeId, { enabled, expectedRevision });
      if (active.current) {
        setPreview(null);
        setStatus(observed);
      }
    }, observed => observed.enabled === enabled && observed.revision > expectedRevision);
  }

  function start() {
    void run(async () => {
      requestId.current ??= crypto.randomUUID();
      const { redirectUrl } = await api.startOnboarding(storeId, { requestId: requestId.current });
      if (active.current) follow(redirectUrl);
    });
  }

  function adopt(expectedRevision: number, confirm: boolean) {
    void run(async () => {
      const result = await api.adoptExisting(storeId, { expectedRevision, confirm });
      if (!active.current) return;
      if (confirm) {
        setStatus(result.status);
        setPreview(null);
      } else setPreview({ accountId: result.accountId, revision: result.status.revision });
    });
  }

  const onboardingAvailable = status?.enabled && !status.canAdoptExisting && status.readiness !== "ready" && status.readiness !== "pending";
  return <section className={styles.panel} aria-labelledby="store-stripe-title">
    <h2 id="store-stripe-title">Stripe</h2>
    {!status && busy && <p role="status">Verifica del collegamento Stripe…</p>}
    {status && <p role="status">{status.enabled ? readinessText[status.readiness] : "Pagamenti Stripe disabilitati"}</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <p>Conto già configurato per la sede <strong>{preview.accountId}</strong></p>}
    <div className={styles.actions}>
      {status && canManage && !preview && <Button type="button" variant="secondary" disabled={busy}
        onClick={() => enable(!status.enabled, status.revision)}>{status.enabled ? "Disabilita Stripe" : "Abilita Stripe"}</Button>}
      {canManage && status?.canAdoptExisting && !preview && <Button type="button" variant="secondary" disabled={busy}
        onClick={() => adopt(status.revision, false)}>Verifica conto esistente</Button>}
      {canManage && preview && <>
        <Button type="button" disabled={busy} onClick={() => adopt(preview.revision, true)}>Conferma conto Stripe</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => setPreview(null)}>Annulla</Button>
      </>}
      {onboardingAvailable && <Button type="button" disabled={busy}
        onClick={start}>{status.readiness === "unlinked" ? "Collega Stripe" : "Riprendi procedura"}</Button>}
      <Button type="button" variant="secondary" disabled={busy} onClick={() => { setPreview(null); setReload(value => value + 1); }}>
        Aggiorna stato
      </Button>
    </div>
  </section>;
}
