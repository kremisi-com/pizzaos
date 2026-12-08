"use client";

import { BRAND_ASSETS } from "@pizzaos/brand";
import type { RestaurantRegistrationInput, RestaurantRegistrationView } from "@pizzaos/domain";
import { BrandLogo, Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "../identity/components/sign-in-screen";
import { errorMessage, formatMoney, openStripePage } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

export interface RegistrationActions {
  registration(signal?: AbortSignal): Promise<RestaurantRegistrationView>;
  register(input: RestaurantRegistrationInput): Promise<RestaurantRegistrationView>;
  checkout(): Promise<{ url: string }>;
}

const fields = [
  { name: "firstName", label: "Nome", autoComplete: "given-name", limit: 100 },
  { name: "lastName", label: "Cognome", autoComplete: "family-name", limit: 100 },
  { name: "phone", label: "Telefono", autoComplete: "tel", limit: 32 },
  { name: "restaurantName", label: "Nome della pizzeria", autoComplete: "organization", limit: 150 },
  { name: "address", label: "Indirizzo della sede", autoComplete: "street-address", limit: 250 }
] as const;
const emptyDetails: RestaurantRegistrationInput = { firstName: "", lastName: "", phone: "", restaurantName: "", address: "" };

export function RestaurantRegistrationScreen({ api }: { api: RegistrationActions }) {
  const [view, setView] = useState<RestaurantRegistrationView | null>(null);
  const [details, setDetails] = useState(emptyDetails);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const alive = useRef(false);
  const writing = useRef(false);
  const generation = useRef(0);
  const stage = view?.registration?.stage;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let reading = false;
    const load = async () => {
      if (reading || writing.current) return;
      reading = true;
      const current = generation.current;
      try {
        const result = await api.registration(controller.signal);
        if (!controller.signal.aborted && current === generation.current) {
          setView(result);
          setReadError("");
        }
      } catch (failure) {
        if (!controller.signal.aborted && current === generation.current) setReadError(errorMessage(failure));
      } finally {
        reading = false;
      }
    };
    void load();
    const timer = stage === "payment_pending" ? window.setInterval(() => void load(), 5000) : undefined;
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [api, refresh, stage]);

  async function submit(startPayment = false) {
    if (writing.current) return;
    writing.current = true;
    generation.current++;
    setPending(true);
    setError("");
    try {
      if (startPayment) {
        const result = await api.checkout();
        if (alive.current) openStripePage(result.url);
      } else {
        const result = await api.register(details);
        if (alive.current) setView(result);
      }
    } catch (failure) {
      if (alive.current) {
        setError(errorMessage(failure));
        setRefresh(count => count + 1);
      }
    } finally {
      writing.current = false;
      if (alive.current) setPending(false);
    }
  }

  const registration = view?.registration;
  return <main className={styles.registration}>
    <header className={styles.registrationHeader}>
      <div className={styles.brand}><BrandLogo src={BRAND_ASSETS.logo} width={156} /></div>
      <SignOutButton allowDemo={false} />
    </header>
    <section className={styles.card}>
      <h1>Registra la tua pizzeria</h1>
      {(readError || error) && <p className={styles.error} role="alert">{readError || error}</p>}
      {!view && (readError ? <Button type="button" onClick={() => { setReadError(""); setRefresh(count => count + 1); }}>Riprova</Button>
        : <p role="status">Caricamento della registrazione…</p>)}
      {view && !registration && <form className={styles.fields} onSubmit={event => { event.preventDefault(); void submit(); }}>
        <div className={styles.formGrid}>
          {fields.map(field => <label key={field.name}>{field.label}
            <input name={field.name} value={details[field.name]} type={field.name === "phone" ? "tel" : "text"}
              maxLength={field.limit} autoComplete={field.autoComplete} required disabled={pending}
              onChange={event => setDetails(current => ({ ...current, [field.name]: event.target.value }))} />
          </label>)}
        </div>
        <Button type="submit" disabled={pending}>{pending ? "Invio in corso…" : "Continua al piano"}</Button>
      </form>}
      {view && registration && stage !== "preparation" && <>
        <p>{registration.details.restaurantName} · {registration.email}</p>
        <div className={styles.plan}>
          <h2>{view.plan.name}</h2>
          <p><strong>{formatMoney(view.plan.amountCents)}</strong> al mese</p>
          <p>Tutte le funzionalità PizzaOS. Il primo addebito avviene al pagamento e l’abbonamento si rinnova automaticamente ogni mese.</p>
        </div>
        {stage === "payment_pending" && <p role="status">In attesa della conferma del pagamento da Stripe.</p>}
        <Button type="button" disabled={pending} onClick={() => void submit(true)}>
          {pending ? "Apertura di Stripe…" : stage === "payment_pending" ? "Riprendi il pagamento" : "Vai al pagamento"}
        </Button>
      </>}
      {stage === "preparation" && <div className={styles.fields}>
        <p role="status">Pagamento confermato. Puoi preparare {registration?.details.restaurantName} e collegare Stripe per gli ordini.</p>
        {registration?.storeId && <a className={styles.primaryLink}
          href={`/operazioni/integrazioni?${new URLSearchParams({ sede: registration.storeId })}`}>Continua con Stripe</a>}
      </div>}
    </section>
  </main>;
}
