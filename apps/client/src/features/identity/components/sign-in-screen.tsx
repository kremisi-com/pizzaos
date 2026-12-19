"use client";

import { PrivacyLinks } from "@/features/privacy";
import { PizzaLoading } from "@/features/loading";
import { useEffect, useState } from "react";
import { BRAND_ASSETS } from "@pizzaos/brand";
import { BrandLogo } from "@pizzaos/ui";
import { StoreLogo, type StoreIdentity } from "./store-logo";
import styles from "./sign-in.module.css";

export function SignInScreen({ returnTo, demoOnly = false, store }: { returnTo: string; demoOnly?: boolean; store?: StoreIdentity }) {
  // Linking the assistant requires the account. Checkout collects the order contact when needed.
  const contactReturnTo = /^\/ordina\/(?:collegamento|carrello\/assistito)\/[A-Za-z0-9_-]+$/.test(returnTo)
    ? returnTo : `/accesso/telefono?ritorno=${encodeURIComponent(returnTo)}`;
  const [csrf, setCsrf] = useState("");
  const [verification, setVerification] = useState(false);
  const [error, setError] = useState("");
  const [adult, setAdult] = useState(false);
  const [email, setEmail] = useState("");
  const [demoCsrf, setDemoCsrf] = useState("");
  const [demoEnabled, setDemoEnabled] = useState<boolean | null>(null);
  const demoEmail = email.trim().toLowerCase() === "poc@pizzaos.app";
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setVerification(params.get("verifica") === "1" || params.get("type") === "email");
    if (params.get("errore") === "invito") setError("L’accesso dalla landing è scaduto o non valido. Puoi richiedere un nuovo accesso demo.");
    else if (params.get("errore") === "demo") setError("Credenziali demo non valide oppure demo non disponibile. Controlla email e password.");
    else if (params.has("error") || params.has("errore")) setError("Accesso non riuscito. Il link potrebbe essere scaduto o già utilizzato: richiedine uno nuovo oppure accedi con Google.");
    let active = true;
    if (!demoOnly) void fetch("/api/pilot/auth/csrf", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error("Servizio di accesso non disponibile.");
      const data = await response.json() as { csrfToken?: string };
      if (!data.csrfToken) throw new Error("Impossibile preparare l'accesso. Riprova.");
      if (active) setCsrf(data.csrfToken);
    }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Accesso non disponibile."); });
    void fetch("/api/pilot/auth/demo", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error("Accesso demo non disponibile.");
      const data = await response.json() as { enabled?: boolean; csrfToken?: string };
      if (active) { setDemoEnabled(data.enabled === true); setDemoCsrf(data.csrfToken ?? ""); }
    }).catch(() => { if (active) setDemoEnabled(false); });
    return () => { active = false; };
  }, [demoOnly]);
  if (demoOnly) return <div className={styles.page}><a href={returnTo}>← Torna agli ordini</a>
    <section className={styles.card}>
      <div className={styles.brand}><BrandLogo src={BRAND_ASSETS.logo} width={172} height={43} /></div>
      <h1>Accedi alla demo PizzaOS</h1>
      <p>Esplora la demo con dati fittizi e pagamenti simulati.</p>
      {demoEnabled === null && <PizzaLoading compact label="Caricamento dell’accesso demo…" />}
      {demoEnabled === false && <p>La demo non è disponibile al momento.</p>}
      <form method="post" action="/api/pilot/auth/demo">
        <input type="hidden" name="email" value="poc@pizzaos.app" />
        <input type="hidden" name="callbackUrl" value="/poc" />
        <input type="hidden" name="csrfToken" value={demoCsrf} />
        <label>Password demo<input type="password" autoComplete="current-password" name="password" required /></label>
        <button type="submit" disabled={!demoEnabled || !demoCsrf}>Entra nella demo</button>
      </form>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  </div>;
  return <div className={styles.page}><a href={returnTo}>← Torna a PizzaOS</a><section className={styles.card}><div className={styles.brand} style={{ backgroundColor: store?.logoBackgroundColor ?? undefined }}><StoreLogo store={store} width={172} height={43} /></div>
    <h1>{verification ? "Controlla la tua email" : "Accedi e continua"}</h1>
    <PrivacyLinks storeId={store?.id} />
    {verification ? <><p>Ti abbiamo inviato un link per accedere. Aprilo sullo stesso dispositivo per ritrovare il carrello.</p><p>Se non arriva, controlla la cartella spam oppure richiedi un nuovo link.</p><a href="/accesso">Richiedi un altro link</a></> : <>
      <p>Usa Google oppure ricevi un link sicuro via email. Il carrello resta su questo dispositivo.</p>
      {!demoEmail && <label className={styles.declaration}><input type="checkbox" checked={adult}
        onChange={event => setAdult(event.target.checked)} />Dichiaro di avere almeno 18 anni</label>}
      <form method="post" action="/api/pilot/auth/signin/google"><input type="hidden" name="adult" value={adult ? "1" : "0"} /><input type="hidden" name="csrfToken" value={csrf} /><input type="hidden" name="callbackUrl" value={contactReturnTo} /><button disabled={!csrf || !adult || demoEmail} type="submit">Continua con Google</button></form>
      <div className={styles.divider}>oppure</div>
      <form method="post" action={demoEmail ? "/api/pilot/auth/demo" : "/api/pilot/auth/signin/nodemailer"}>
        {!demoEmail && <input type="hidden" name="adult" value={adult ? "1" : "0"} />}<input type="hidden" name="csrfToken" value={demoEmail ? demoCsrf : csrf} /><input type="hidden" name="callbackUrl" value={demoEmail ? returnTo : contactReturnTo} />
        <label>La tua email<input type="email" autoComplete="email" required name="email" placeholder="nome@esempio.it" value={email} onChange={event => setEmail(event.target.value)} /></label>
        {demoEmail && <><label>Password demo<input type="password" autoComplete="current-password" required name="password" /></label><p>{demoEnabled ? "Accederai alla demo con dati fittizi e operazioni simulate." : "La demo non è disponibile al momento."}</p></>}
        <button disabled={demoEmail ? !demoEnabled || !demoCsrf : !csrf || !adult} type="submit">{demoEmail ? "Entra nella demo" : "Inviami un link di accesso"}</button>
      </form>
      {demoEnabled && !demoEmail && <p>Per provare la demo, usa poc@pizzaos.app e la password dedicata.</p>}
    </>}{error && <p className={styles.error} role="alert">{error}</p>}
  </section></div>;
}

export function SignOutButton({ label = "Esci", className }: { label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true); setError("");
    try {
      const demoResponse = await fetch("/api/pilot/auth/demo", { cache: "no-store" });
      if (!demoResponse.ok) throw new Error("Impossibile uscire. Riprova.");
      const demo = await demoResponse.json() as { active?: boolean; csrfToken?: string };
      const response = demo.active ? demoResponse : await fetch("/api/pilot/auth/csrf", { cache: "no-store" });
      if (!response.ok) throw new Error("Impossibile uscire. Riprova.");
      const data = demo.active ? demo : await response.json() as { csrfToken?: string };
      if (!data.csrfToken) throw new Error("Impossibile uscire. Riprova.");
      const form = document.createElement("form"); form.method = "POST"; form.action = demo.active ? "/api/pilot/auth/demo/signout" : "/api/pilot/auth/signout";
      for (const [name, value] of Object.entries({ csrfToken: data.csrfToken, callbackUrl: "/accesso" })) { const input = document.createElement("input"); input.type = "hidden"; input.name = name; input.value = value; form.appendChild(input); }
      document.body.appendChild(form); form.submit();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Impossibile uscire."); setBusy(false); }
  }
  return <span><button className={className} type="button" disabled={busy} onClick={() => void logout()}>{busy ? "Uscita…" : label}</button>{error && <span role="alert">{error}</span>}</span>;
}
