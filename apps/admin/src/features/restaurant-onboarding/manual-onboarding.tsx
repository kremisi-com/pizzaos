"use client";

import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { EditorBoundary } from "../unsaved-changes";
import styles from "./manual-onboarding.module.css";

type Step = "profile" | "rules";

export function ManualOnboarding({ profile, rules, onMenu }: { profile(onPlanning?: () => void): ReactNode; rules: ReactNode; onMenu():void }) {
  const [sandwiches,setSandwiches]=useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);

  function navigate(next: Step | null) {
    moved.current = true;
    setStep(next);
  }

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const target = step ? heading.current : trigger.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  }, [step]);

  return <>
    <div hidden={step === "rules"} className={styles.profile}>
      {!step ? <div>
        <button ref={trigger} className={styles.trigger} type="button" onClick={() => navigate("profile")}>Onboarding</button>
      </div> : step === "profile" && <Guide step={step} heading={heading} navigate={navigate} />}
      {profile(step === "profile" ? () => navigate("rules") : undefined)}
      {step==="profile" && <div className={styles.guide}>
        <label><input type="checkbox" checked={sandwiches} onChange={event=>setSandwiches(event.target.checked)}/> Vendi panini?</label>
        {sandwiches && <p>Configura il pane e l’uso del forno in «Pane e impasti dei panini». Le modifiche entrano in vigore alla pubblicazione.
          <Button type="button" onClick={onMenu}>Apri Menu</Button></p>}
      </div>}
      {step === "profile" && <div className={styles.footer}><Next onClick={() => navigate("rules")} /></div>}
    </div>
    {step === "rules" && <EditorBoundary>{confirmDiscard => {
      const leave = (next: Step | null) => { if (confirmDiscard()) navigate(next); };
      return <>
        <Guide step={step} heading={heading} navigate={leave} />
        {rules}
        <div className={styles.footer}><Button onClick={() => leave(null)}>Chiudi</Button></div>
      </>;
    }}</EditorBoundary>}
  </>;
}

function Next({ onClick }: { onClick: () => void }) {
  return <Button onClick={onClick}>Regole della bacheca <span aria-hidden="true">→</span></Button>;
}

function focusSection(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView?.({ block: "start" });
}

function Guide({ step, heading, navigate }: {
  step: Step;
  heading: RefObject<HTMLHeadingElement | null>;
  navigate(next: Step | null): void;
}) {
  return <section className={styles.guide} aria-labelledby="manual-onboarding">
    <div className={styles.header}>
      <h2 id="manual-onboarding" ref={heading} tabIndex={-1}>Onboarding</h2>
      <div className={styles.actions}>
        {step === "rules" && <Button variant="secondary" onClick={() => navigate("profile")}><span aria-hidden="true">←</span> Profilo</Button>}
        <Button variant={step === "profile" ? "secondary" : "primary"} onClick={() => navigate(null)}>Chiudi</Button>
        {step === "profile" && <Next onClick={() => navigate("rules")} />}
      </div>
    </div>
    {step === "profile" ? <>
      <p>Controlla i contatti e conferma l’indirizzo della sede. Imposta gli orari di apertura e le zone di consegna.
        Il Profilo salva le modifiche automaticamente. Poi passa alle regole di cucina e consegna.</p>
      <div className={styles.links}>
        <button type="button" onClick={() => focusSection("profile-identity")}>Identità e contatti</button>
        <button type="button" onClick={() => focusSection("profile-schedule")}>Orari di servizio</button>
        <button type="button" onClick={() => focusSection("profile-delivery")}>Zone di consegna</button>
      </div>
    </> : <>
      <p>Configura i reparti della cucina e i rider. Scegli la durata delle fasce normali e flessibili e lo sconto
        per chi accetta la fascia più ampia. Verifica il margine di sicurezza e i limiti di ogni giro.</p>
      <p>Imposta i pizzaioli e i rider previsti a pranzo e a cena. Personalizza la settimana tipo o seleziona una data. I nominativi sono facoltativi.
        Usa «Salva regole» per applicare le modifiche. La pianificazione si attiva solo se la selezioni e salvi.</p>
    </>}
    <progress aria-labelledby="manual-onboarding" max={2} value={step === "profile" ? 1 : 2} />
  </section>;
}
