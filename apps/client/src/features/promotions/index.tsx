"use client";

import { PizzaLoading } from "@/features/loading";
import type { IndividualQuote, LoyaltyWallet, PromotionsApi, PromotionSelection } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./promotions.module.css";
export interface PromotionSelectionProps { api: PromotionsApi; storeId: string; selection?: PromotionSelection; disabled?: boolean; couponError?: string; onApply?: (selection: PromotionSelection) => void; refreshVersion?: number; onChange: (selection: PromotionSelection) => void; onTermsChange?: () => void; }

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
const walletTerms = (wallet: LoyaltyWallet) => JSON.stringify({ storeId: wallet.storeId, program: wallet.program,
  availablePoints: wallet.availablePoints, heldPoints: wallet.heldPoints, balancePoints: wallet.balancePoints });

function useWallet(api: PromotionsApi, storeId: string, refreshVersion = 0, onTermsChange?: () => void) {
  const [wallet, setWallet] = useState<LoyaltyWallet | null>(null);
  const [error, setError] = useState("");
  const previous = useRef<LoyaltyWallet | null>(null);
  const termsChanged = useRef(onTermsChange);
  useEffect(() => { termsChanged.current = onTermsChange; }, [onTermsChange]);
  useEffect(() => {
    if (previous.current?.storeId !== storeId) { previous.current = null; setWallet(null); }
    let active = true;
    let inFlight = false;
    const read = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await api.wallet(storeId);
        if (!active || next.storeId !== storeId) return;
        if (previous.current && walletTerms(previous.current) !== walletTerms(next)) termsChanged.current?.();
        previous.current = next; setWallet(next); setError("");
      } catch { if (active) setError("Saldo punti non disponibile. Riprova tra poco: prezzi e benefici si verificano al checkout."); }
      finally { inFlight = false; }
    };
    void read();
    return () => { active = false; };
  }, [api, storeId, refreshVersion]);
  const current = wallet?.storeId === storeId ? wallet : null;
  return { current, error };
}

export function PromotionSelectionPanel({ api, storeId, selection, disabled = false, refreshVersion = 0, onChange, onApply, couponError = "", onTermsChange }: PromotionSelectionProps) {
  const { current, error } = useWallet(api, storeId, refreshVersion, onTermsChange);
  const [codes, setCodes] = useState(selection?.couponCodes.join(", ") ?? "");
  const selectedCodes = JSON.stringify(selection?.couponCodes ?? []);
  const previousSelection = useRef({ selectedCodes, storeId });
  useEffect(() => {
    if (previousSelection.current.selectedCodes !== selectedCodes || previousSelection.current.storeId !== storeId) {
      setCodes((JSON.parse(selectedCodes) as string[]).join(", "));
      previousSelection.current = { selectedCodes, storeId };
    }
  }, [selectedCodes, storeId]);
  const couponErrorId = useId();
  const canRedeem = Boolean(current?.program.enabled && current.availablePoints >= current.program.rewardPoints);
  return <section className={styles.selection} aria-label="Coupon e fedeltà">
    {error && <p role="alert">{error}</p>}
    <div className={styles.couponRow}>
      <label>Codici coupon<input value={codes} aria-invalid={Boolean(couponError)} aria-describedby={couponError ? couponErrorId : undefined} maxLength={600} disabled={disabled} placeholder="Es. BENVENUTO, PIZZA10" onChange={event => setCodes(event.target.value)} /></label>
      <button type="button" disabled={disabled} onClick={() => (onApply ?? onChange)({ couponCodes: codes.split(",").map(code => code.trim().toUpperCase()).filter(Boolean), redeemReward: selection?.redeemReward ?? false })}>Applica coupon</button>
    </div>
    {couponError && <p id={couponErrorId} role="alert" className={styles.couponError}>{couponError}</p>}
    {(canRedeem || selection?.redeemReward) && <label className={styles.reward}><input type="checkbox" checked={selection?.redeemReward ?? false} disabled={disabled} onChange={event => onChange({ couponCodes: selection?.couponCodes ?? [], redeemReward: event.target.checked })} />Usa premio fedeltà</label>}
    <a className={styles.profileLink} href={`/ordina/profilo?sede=${encodeURIComponent(storeId)}`}>Saldo e dettagli nel profilo</a>
  </section>;
}

export function PromotionWalletPanel({ api, storeId, refreshVersion = 0, onWallet }: { api: PromotionsApi; storeId: string; refreshVersion?: number; onWallet?: (wallet: LoyaltyWallet | null) => void }) {
  const { current, error } = useWallet(api, storeId, refreshVersion);
  useEffect(() => { onWallet?.(error ? null : current); }, [current, error, onWallet]);
  return <section className={styles.details} aria-label="Coupon e fedeltà"><h3>Coupon e fedeltà</h3>
    {error && <p role="alert">{error}</p>}
    {current ? <><dl className={styles.wallet}><div><dt>Saldo punti</dt><dd>{current.balancePoints}</dd></div><div><dt>Punti impegnati</dt><dd>{current.heldPoints}</dd></div><div><dt>Punti disponibili</dt><dd>{current.availablePoints}</dd></div></dl>
      <p className={styles.small}>{current.program.enabled ? `${current.program.pointsPerEuro} ${current.program.pointsPerEuro === 1 ? "punto" : "punti"} per ogni euro netto sui prodotti, a ordine completato.` : "Il programma fedeltà è sospeso per i nuovi ordini."} Nessuna scadenza punti.</p>
      <p className={styles.small}>Un premio: {current.program.rewardPoints} {current.program.rewardPoints === 1 ? "punto" : "punti"} per {money(current.program.rewardCents)} sui prodotti.</p>
    </> : !error && <PizzaLoading compact label="Caricamento saldo punti…" />}
    {current && current.movements.length > 0 && <details><summary>Movimenti punti</summary><ul className={styles.movements}>{current.movements.map(movement => <li key={movement.id}>
      {movement.kind === "earn" ? "Accredito" : movement.status === "released" ? "Premio restituito" : movement.status === "reserved" ? "Premio impegnato" : "Premio riscattato"}: {movement.points} punti · {new Date(movement.createdAt).toLocaleDateString("it-IT")}
    </li>)}</ul></details>}
  </section>;
}

export function PromotionSummary({ quote }: { quote: IndividualQuote }) {
  const benefits = quote.promotions;
  const offers = quote.lines.flatMap(line => line.promotion ? [{ ...line.promotion, quantity: line.quantity }] : []);
  const offerDiscount = offers.reduce((total, offer) => total + offer.discountCents * offer.quantity, 0);
  if (!benefits) return offers.length ? <section className={styles.summary} aria-label="Sconti applicati"><h3>Vantaggi applicati</h3>
    <ul className={styles.movements}>{offers.map(offer => <li key={offer.activationId}>{offer.title}: −{money(offer.discountCents * offer.quantity)}</li>)}</ul>
  </section> : null;
  return <section className={styles.summary} aria-label="Sconti applicati"><h3>Vantaggi applicati</h3>
    <dl><div><dt>Prodotti prima degli sconti</dt><dd>{money(benefits.originalSubtotalCents + offerDiscount)}</dd></div></dl>
    {offers.length > 0 && <ul className={styles.movements}>{offers.map(offer => <li key={offer.activationId}>{offer.title}: −{money(offer.discountCents * offer.quantity)}</li>)}</ul>}
    {benefits.membership && <dl><div><dt>{benefits.membership.name}</dt><dd>−{money(benefits.membership.discountCents)}</dd></div></dl>}
    <p className={styles.small}>Sconti coupon</p><ul className={styles.movements}>{benefits.coupons.map(coupon => <li key={coupon.id}>{coupon.code}: −{money(coupon.discountCents)}</li>)}</ul>
    <dl><div><dt>Premio fedeltà</dt><dd>−{money(benefits.rewardDiscountCents)}{benefits.redeemedPoints > 0 ? ` (${benefits.redeemedPoints} ${benefits.redeemedPoints === 1 ? "punto" : "punti"})` : ""}</dd></div>
      {quote.flexibleDiscountCents !== undefined && <div><dt>Orario flessibile - {quote.flexiblePercent ?? 3}% sconto</dt><dd>−{money(quote.flexibleDiscountCents)}</dd></div>}
      <div><dt>Prodotti netti</dt><dd>{money(benefits.netSubtotalCents)}</dd></div><div><dt>Consegna</dt><dd>{money(quote.deliveryCents)}</dd></div>
      <div className={styles.total}><dt>Totale</dt><dd>{money(quote.totalCents)}</dd></div></dl>
    <p className={styles.small}>Il premio riduce solo i prodotti, fino al residuo disponibile. I punti maturano sul netto prodotti a ordine completato.</p>
  </section>;
}
