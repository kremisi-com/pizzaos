"use client";

import type { RestaurantBillingCard, RestaurantBillingProfile, RestaurantInvoice } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { BillingCardEditor } from "./billing-card-editor";
import type { RestaurantBillingApi } from "./billing-contract";
import { BillingDetailsEditor } from "./billing-details-editor";
import { BillingVatEditor } from "./billing-vat-editor";
import { errorMessage } from "./presentation";
import { RestaurantInvoices } from "./restaurant-invoices";
import styles from "./restaurant-onboarding.module.css";

const InvoicePayment = lazy(() => import("./invoice-payment"));

interface BillingRead { profile: RestaurantBillingProfile | null; version: number; error: string }
interface SelectedInvoice { invoice: RestaurantInvoice; card: RestaurantBillingCard | null }

export function RestaurantBillingManagement({ storeId, api, invoices, overviewReading, canChangeCard, onRefresh }: {
  storeId: string;
  api: RestaurantBillingApi;
  invoices: RestaurantInvoice[];
  overviewReading: boolean;
  canChangeCard: boolean;
  onRefresh: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [read, setRead] = useState<BillingRead>({ profile: null, version: -1, error: "" });
  const [selection, setSelection] = useState<SelectedInvoice | null>(null);
  const [paidId, setPaidId] = useState<string | null>(null);
  const confirmed = useRef({ card: 0, details: 0, vatIds: 0 });
  const paymentTrigger = useRef<HTMLButtonElement | null>(null);
  const previousOverviewReading = useRef(overviewReading);

  useEffect(() => {
    if (previousOverviewReading.current && !overviewReading) setVersion(current => current + 1);
    previousOverviewReading.current = overviewReading;
  }, [overviewReading]);

  useEffect(() => {
    const request = new AbortController();
    const revision = { ...confirmed.current };
    void api.billingProfile(storeId, request.signal).then(profile => {
      if (request.signal.aborted) return;
      setRead(previous => {
        const current = previous.profile;
        return { version, error: "", profile: !current ? profile : {
          card: revision.card === confirmed.current.card ? profile.card : current.card,
          details: revision.details === confirmed.current.details ? profile.details : current.details,
          vatIds: revision.vatIds === confirmed.current.vatIds ? profile.vatIds : current.vatIds,
          pendingVat: revision.vatIds === confirmed.current.vatIds ? profile.pendingVat : current.pendingVat
        } };
      });
    }).catch(failure => {
      if (!request.signal.aborted) setRead(previous => ({ ...previous, version, error: errorMessage(failure) }));
    });
    return () => request.abort();
  }, [api, storeId, version]);

  const reading = read.version !== version;
  const profile = read.profile;
  function reload() { setVersion(current => current + 1); }
  function accept<K extends "card" | "details" | "vatIds">(key: K, value: RestaurantBillingProfile[K]) {
    confirmed.current[key]++;
    setRead(previous => ({ ...previous, profile: previous.profile && {
      ...previous.profile, [key]: value, ...(key === "vatIds" ? { pendingVat: undefined } : {})
    } }));
  }

  function closePayment() {
    setSelection(null);
    requestAnimationFrame(() => paymentTrigger.current?.focus());
  }

  return <>
    {reading && <p role="status">Caricamento dei dati di fatturazione…</p>}
    {!reading && read.error && <div className={styles.card}>
      <p className={styles.error} role="alert">{read.error}</p>
      <Button type="button" variant="secondary" onClick={reload}>Riprova</Button>
    </div>}
    {profile && <>
      <BillingCardEditor storeId={storeId} api={api} card={profile.card} canChangeCard={canChangeCard}
        onChanged={reload} onSaved={card => accept("card", card)} />
      <section className={styles.card}>
        <h3>Dati di fatturazione</h3>
        <p>Le modifiche si applicano alle fatture future.</p>
        <BillingDetailsEditor storeId={storeId} api={api} initial={profile.details} onConfirmed={details => accept("details", details)} />
        <BillingVatEditor storeId={storeId} api={api} profile={profile} onConfirmed={vatIds => accept("vatIds", vatIds)} />
      </section>
    </>}
    <section className={styles.card}>
      <RestaurantInvoices invoices={invoices} pdfHref={id => api.invoicePdf(storeId, id)} selectedId={selection?.invoice.id} paidId={paidId}
        onPay={profile || (!reading && read.error) ? (invoice, trigger) => {
          paymentTrigger.current = trigger;
          setSelection({ invoice, card: profile?.card ?? null });
        } : undefined} />
      {selection && <Suspense fallback={<p role="status">Caricamento…</p>}>
        <InvoicePayment key={selection.invoice.id} storeId={storeId} api={api} invoice={selection.invoice} card={selection.card}
          onCancel={closePayment} onChanged={() => { onRefresh(); reload(); }} onConfirmed={() => {
            setPaidId(selection.invoice.id);
            closePayment();
            onRefresh();
          }} />
      </Suspense>}
    </section>
  </>;
}
