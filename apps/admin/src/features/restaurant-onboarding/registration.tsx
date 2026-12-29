"use client";

import { BRAND_ASSETS } from "@pizzaos/brand";
import { attribution } from "./registration-query";
import type { RestaurantTrial, RestaurantTrialPlan, RestaurantRegistrationInput, RestaurantRegistrationView } from "@pizzaos/domain";
import { BrandLogo, Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "../identity/components/sign-in-screen";
import { errorMessage, formatDate, formatMoney, openStripePage } from "./presentation";
import layout from "./registration.module.css";
import styles from "./restaurant-onboarding.module.css";

export interface RegistrationActions {
  registration(signal?: AbortSignal, trialId?: string): Promise<RestaurantRegistrationView>;
  claimProposal?(id:string):Promise<RestaurantRegistrationView>;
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
          const current: RestaurantTrial = resume && view.registration && view.initialPlan && view.initialPlan !== "complete" && view.trialRequestId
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
  return <main className={layout.page}>
    <div className={layout.panel}>
      <div className={layout.brand}>
        <BrandLogo src={BRAND_ASSETS.logo} width={242} />
      </div>
      <section className={layout.content}>
        <div className={layout.exit}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 3H4v18h6M9 12h12m-5-5 5 5-5 5" /></svg>
          <SignOutButton allowDemo={false} />
        </div>
        <h1>Registra la tua pizzeria</h1>
        {view?.privateProposals?.map(p=><div key={p.id} className={styles.fields}>
          <p>Hai già confermato la proposta {p.plan} per {p.name}. Puoi utilizzare i dati inseriti.</p>
          <Button type="button" disabled={pending} onClick={async()=>{
            if(writing.current||!api.claimProposal)return;
            writing.current=true;generation.current++;setPending(true);setError("");
            try{const result=await api.claimProposal(p.id);if(alive.current){setAdditional(false);setView(result);}}
            catch(e){if(alive.current){setError(errorMessage(e));setRefresh(n=>n+1);}}
            finally{writing.current=false;if(alive.current)setPending(false);}
          }}>Registra {p.name} con la proposta</Button>
        </div>)}
        {(readError || error) && <p className={styles.error} role="alert">{readError || error}</p>}
        {reconciling && readError && <Button type="button" onClick={() => {
          setReadError("");
          setRefresh(count => count + 1);
        }}>Riprova</Button>}
        {!view && (readError ? <Button type="button" onClick={() => { setReadError(""); setRefresh(count => count + 1); }}>Riprova</Button>
          : <p role="status">Caricamento della registrazione…</p>)}
        {view && !registration && <form className={layout.form} onSubmit={event => { event.preventDefault(); void submit(); }}>
          <div className={styles.formGrid}>
            {fields.map(field => <label key={field.name}>{field.label}
              <span className={layout.control}>
                {field.name === "address" && <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2" />
                </svg>}
                <input name={field.name} value={details[field.name]} type={field.name === "phone" ? "tel" : "text"}
                  maxLength={field.limit} autoComplete={field.autoComplete} required disabled={pending}
                  onChange={event => setDetails(current => ({ ...current, [field.name]: event.target.value }))} />
              </span>
            </label>)}
          </div>
          {view.offer && <fieldset className={layout.offer}>
            <legend>Piano della sede</legend>
            <div className={layout.options}>
              {view.offer.plans.map(option => <label key={option.id}>
                <input type="radio" name="plan" value={option.id} checked={plan === option.id} disabled={pending}
                  onChange={() => setPlan(option.id)} />
                <span><strong>{option.name}</strong>{formatMoney(option.cents)} al mese</span>
              </label>)}
            </div>
            <p>
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M2 8h20v4H2zM4 12v9h16v-9M12 8v13M12 8C1 8 5-4 12 8c7-12 11 0 0 0Z" />
              </svg>
              {view.offer.months} mesi gratuiti dalla registrazione della sede. Nessuna carta richiesta.
            </p>
          </fieldset>}
          <Button type="submit" disabled={pending || Boolean(view.offer && !view.offer.plans.some(option => option.id === plan))}>
            {pending ? "Invio in corso…" : view.offer ? "Inizia la prova gratuita" : "Continua al piano"}
            {!pending && <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12h18m-7-7 7 7-7 7" /></svg>}
          </Button>
        </form>}
        {view?.trialRequestId && !view.privateProposals?.some(p=>p.id===view.trialRequestId) && registration && !registration.storeId &&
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
          {view?.trialRequestId && !view.trialEndsAt ? <p role="status">Sede registrata con il piano {view.plan.name}. Puoi procedere alla configurazione.</p> : view?.trialEndsAt ? <p role="status">{registration.details.restaurantName} · {view.plan.name} · Fine prova il {formatDate(view.trialEndsAt)}.</p>
            : <p role="status">Pagamento confermato. Puoi preparare {registration?.details.restaurantName} e collegare Stripe per gli ordini.</p>}
          {registration?.storeId && <a className={styles.primaryLink}
            href={`/operazioni/integrazioni?${new URLSearchParams({ sede: registration.storeId })}`}>Continua con Stripe</a>}
          {registration.storeId && <a className={styles.textButton}
            href={`/operazioni/accordi?${new URLSearchParams({ sede: registration.storeId })}`}>Consulta gli accordi della pizzeria</a>}
          {view?.offer && <Button type="button" variant="secondary" onClick={() => {
            setDetails({ ...registration.details, restaurantName: "", address: "" });
            setAdditional(true);
            setError("");
          }}>Registra un’altra sede</Button>}
        </div>}
      </section>
    </div>
  </main>;
}
