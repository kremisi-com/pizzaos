"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ShellCard } from "./card-and-button";

/** One-use link. Keep the fragment out of navigation, persistent storage and logs. */
export function PrivateInvitation({ endpoint, requireAdult = false }: { endpoint: string; requireAdult?: boolean }) {
  const token = useRef("");
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<"missing" | "ready" | "busy" | "invalid" | "uncertain">("missing");
  const [adult, setAdult] = useState(false);
  useEffect(() => {
    const read = () => {
      active.current?.abort();
      active.current = null;
      const hash = window.location.hash;
      if (hash) {
        token.current = /^#token=([\w.-]+)$/.exec(hash)?.[1] ?? "";
        window.history.replaceState(window.history.state, "", window.location.pathname);
      }
      setAdult(false);
      setState(token.current ? "ready" : "missing");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => {
      window.removeEventListener("hashchange", read);
      active.current?.abort();
    };
  }, []);
  async function accept() {
    if (!token.current || active.current || (requireAdult && !adult)) return;
    const controller = new AbortController();
    active.current = controller;
    setState("busy");
    try {
      const response = await fetch(endpoint, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token.current, ...(requireAdult && { adult: true }) })
      });
      const confirmed = response.ok && (await response.json())?.ok === true;
      if (controller.signal.aborted) return;
      if (confirmed) window.location.replace("/");
      else setState(response.status >= 400 && response.status < 500 ? "invalid" : "uncertain");
    } catch {
      if (!controller.signal.aborted) setState("uncertain");
    }
  }
  return <section style={{ maxWidth: "32rem", margin: "10vh auto", padding: "1rem" }}>
    <ShellCard title="Accesso su invito">
      <p>Sandbox PizzaOS · Ordini di prova senza incassi reali.</p>
      {state === "missing" && <p>Apri il link personale ricevuto dall’amministratore.</p>}
      {state === "invalid" && <p role="alert">Invito non valido o già utilizzato. Richiedi un nuovo link.</p>}
      {state === "uncertain" && <p role="alert">Accesso da verificare. <a href="/">Controlla la sessione</a> prima di riaprire il link.</p>}
      {(state === "ready" || state === "busy") && <>
        {requireAdult && <p><label><input type="checkbox" checked={adult} disabled={state === "busy"}
          onChange={event => setAdult(event.target.checked)} /> Dichiaro di avere almeno 18 anni.</label></p>}
        <Button type="button" disabled={state === "busy" || (requireAdult && !adult)}
          onClick={() => void accept()}>{state === "busy" ? "Accesso…" : "Entra"}</Button>
      </>}
    </ShellCard>
  </section>;
}
