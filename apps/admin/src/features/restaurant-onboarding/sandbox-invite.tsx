"use client";

import { sandboxDemoOrigins, sandboxRiderOrigin } from "@pizzaos/domain";
import { Button, ShellCard } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import styles from "./sandbox-invite.module.css";

const origins = { admin: sandboxDemoOrigins.admin, rider: sandboxRiderOrigin, client: sandboxDemoOrigins.client };
type Invite = { name: string; email: string; surface: keyof typeof origins };

function useInvitation() {
  const request = useRef<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [link, setLink] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    request.current = null;
    setError(false);
    setLink("");
  }
  async function send(invite?: Invite) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(false);
    try {
      request.current ??= crypto.randomUUID();
      const response = await fetch(invite ? "/api/pilot/auth/sandbox-invite" : "/api/pilot/v1/pilot/sandbox-access", {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...invite, requestId: request.current })
      });
      if (response.status === 409 && (await response.json())?.code === "revision_conflict") {
        request.current = null;
        throw new Error();
      }
      const result = response.ok && await response.json();
      const prefix = origins[invite?.surface ?? "admin"] + "/invito#token=";
      if (typeof result?.url !== "string" || !result.url.startsWith(prefix) ||
          !/^[\w-]{43}\.[\w-]{43}$/.test(result.url.slice(prefix.length))) throw new Error();
      if (controller.signal.aborted) return;
      if (invite) setLink(result.url);
      else window.location.assign(result.url);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return { busy, error, link, reset, send };
}

export function SandboxAccess() {
  const { busy, error, send } = useInvitation();
  return <>
    <Button variant="secondary" disabled={busy} onClick={() => void send()}>Sandbox</Button>
    <small>admin.sandbox.pizzaos.app</small>
    {error && <small role="alert">Accesso non confermato. Riprova.</small>}
  </>;
}

export function SandboxInvite() {
  const { busy, error, link, reset, send } = useInvitation();
  return <ShellCard title="Invito privato">
    <p>Condividi il link solo con il destinatario. I permessi sulla sede si assegnano separatamente.</p>
    <form onChange={reset} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const surface = data.get("surface");
      if (surface === "admin" || surface === "client" || surface === "rider") {
        void send({ surface, name: String(data.get("name")).trim(), email: String(data.get("email")).trim() });
      }
    }}>
      <fieldset className={styles.fields} disabled={busy}>
        <label>Nome<input name="name" required maxLength={255} /></label>
        <label>Email<input type="email" maxLength={254} name="email" required /></label>
        <label>Area<select name="surface" required>
          <option value="admin">Gestionale</option><option value="client">Cliente</option><option value="rider">Rider</option>
        </select></label>
        <Button type="submit" disabled={!!link}>{busy ? "Creazione…" : "Crea invito"}</Button>
      </fieldset>
      {error && <p role="alert">Invito non confermato. Riprova senza modificare i dati.</p>}
      {link && <div className={styles.fields}>
        <label>Link personale<input type="text" readOnly value={link} onFocus={event => event.target.select()} /></label>
        <Button variant="secondary" onClick={reset}>Chiudi</Button>
      </div>}
    </form>
  </ShellCard>;
}
