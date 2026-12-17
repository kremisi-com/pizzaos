"use client";

import { BRAND_ASSETS } from "@pizzaos/brand";
import { attribution } from "./registration-query";
import type { RestaurantTrial, RestaurantTrialPlan, RestaurantRegistrationInput, RestaurantRegistrationView } from "@pizzaos/domain";
import { BrandLogo, Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "../identity/components/sign-in-screen";
import { errorMessage, formatDate, formatMoney, openStripePage } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

export interface RegistrationActions {
  registration(signal?: AbortSignal, trialId?: string): Promise<RestaurantRegistrationView>;
  register(input: RestaurantRegistrationInput): Promise<RestaurantRegistrationView>;
  trial?(input: RestaurantTrial): Promise<RestaurantRegistrationView>;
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
  const [plan, setPlan] = useState<RestaurantTrialPlan>("essential");
  const [additional, setAdditional] = useState(false);
  const request = useRef<RestaurantTrial | null>(null);
  const [details, setDetails] = useState(emptyDetails);
  const [saving, setPending] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const pending = saving || reconciling;
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const alive = useRef(false);
  const writing = useRef(false);
  const generation = useRef(0);
  const stage = view?.registration?.stage;

  useEffect(() => {
    alive.current = true;
    if (new URLSearchParams(window.location.search).get("plan") === "grow") setPlan("grow");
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
        const result = await api.registration(controller.signal, request.current?.requestId);
        if (!controller.signal.aborted && current === generation.current) {
          setView(result);
          setReconciling(false);
          if (request.current && result.registration && result.trialRequestId === request.current.requestId) {
            setAdditional(false);
            setError("");
            request.current = null;
          }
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

  async function submit(startPayment = false, resume = false) {
    if (writing.current || reconciling) return;
    writing.current = true;
    generation.current++;
    setPending(true);
    setError("");
    try {
      if (startPayment) {
        const result = await api.checkout();
        if (alive.current) openStripePage(result.url);
      } else {
        let result: RestaurantRegistrationView;
        if (view?.offer && api.trial) {
          const attempt = request.current;
          const current: RestaurantTrial = resume && view.registration && view.initialPlan && view.trialRequestId
            ? { details: view.registration.details, plan: view.initialPlan, requestId: view.trialRequestId, revision: view.offer.revision }
            : attempt && attempt.details === details && attempt.revision === view.offer.revision && attempt.plan === plan
              ? attempt
              : { details, plan, requestId: crypto.randomUUID(), revision: view.offer.revision,
                attribution: attribution(new URLSearchParams(window.location.search).get("site")) };
          request.current = current;
          result = await api.trial(current);
          request.current = null;
          if (alive.current) setAdditional(false);
        } else result = await api.register(details);
        if (alive.current) setView(result);
      }
    } catch (failure) {
      if (alive.current) {
        if (request.current) setReconciling(true);
        setError(errorMessage(failure));
        setRefresh(count => count + 1);
      }
    } finally {
      writing.current = false;
      if (alive.current) setPending(false);
    }
  }

  const registration = additional ? null : view?.registration;
  return <main className={styles.registration}>
    <header className={styles.registrationHeader}>
      <div className={styles.brand}><BrandLogo src={BRAND_ASSETS.logo} width={156} /></div>
      <SignOutButton allowDemo={false} />
    </header>
    <section className={styles.card}>
      <h1>Registra la tua pizzeria</h1>
      {(readError || error) && <p className={styles.error} role="alert">{readError || error}</p>}
      {reconciling && readError && <Button type="button" onClick={() => {
        setReadError("");
        setRefresh(count => count + 1);
      }}>Riprova</Button>}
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
        {view.offer && <fieldset className={styles.fields}>
          <legend>Piano della sede</legend>
          {view.offer.plans.map(option => <label key={option.id}>
            <input type="radio" name="plan" value={option.id} checked={plan === option.id} disabled={pending}
              onChange={() => setPlan(option.id)} /> {option.name} · {formatMoney(option.cents)} al mese
          </label>)}
          <p>{view.offer.months} mesi gratuiti dalla registrazione della sede. Nessuna carta richiesta.</p>
        </fieldset>}
        <Button type="submit" disabled={pending || Boolean(view.offer && !view.offer.plans.some(option => option.id === plan))}>
          {pending ? "Invio in corso…" : view.offer ? "Inizia la prova gratuita" : "Continua al piano"}
        </Button>
      </form>}
      {view?.trialRequestId && registration && !registration.storeId &&
        <Button type="button" disabled={pending} onClick={() => void submit(false, true)}>Riprendi la registrazione</Button>}
      {view && !view.trialRequestId && registration && stage !== "preparation" && <>
        <p>{registration.details.restaurantName} · {registration.email}</p>
        <div className={styles.plan}>
          <h2>{view.plan.name}</h2>
          <p><strong>{formatMoney(view.plan.amountCents)}</strong> al mese</p>
          <p>Il primo addebito avviene al pagamento e l’abbonamento si rinnova automaticamente ogni mese.</p>
        </div>
        {stage === "payment_pending" && <p role="status">In attesa della conferma del pagamento da Stripe.</p>}
        <Button type="button" disabled={pending} onClick={() => void submit(true)}>
          {pending ? "Apertura di Stripe…" : stage === "payment_pending" ? "Riprendi il pagamento" : "Vai al pagamento"}
        </Button>
      </>}
      {registration && stage === "preparation" && <div className={styles.fields}>
        {view?.trialEndsAt ? <p role="status">{registration.details.restaurantName} · {view.plan.name} · Fine prova il {formatDate(view.trialEndsAt)}.</p>
          : <p role="status">Pagamento confermato. Puoi preparare {registration?.details.restaurantName} e collegare Stripe per gli ordini.</p>}
        {registration?.storeId && <a className={styles.primaryLink}
          href={`/operazioni/integrazioni?${new URLSearchParams({ sede: registration.storeId })}`}>Continua con Stripe</a>}
        {view?.offer && <Button type="button" variant="secondary" onClick={() => {
          setDetails({ ...registration.details, restaurantName: "", address: "" });
          setAdditional(true);
          setError("");
        }}>Registra un’altra sede</Button>}
      </div>}
    </section>
  </main>;
}
