import type { SiteAttribution, SiteLeadInput } from "@pizzaos/domain";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { POLICY_LINKS } from "../home/policy-links";
import { trackDemoAcquisition } from "../home/acquisition-analytics";
import type { DemoAccess } from "../home/demo-handoff";
export type Intent = SiteLeadInput["kind"] | "free";
const titles = {
  free: "Apri la demo",
  contact: "Contattaci",
  chains: "Catene",
  waitlist: "Lista d’attesa Complete",
  demo: "Dimostrazione personalizzata",
};

function Demo() {
  const [access, set] = useState<DemoAccess | null>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/demo-access", {
      method: "POST",
      headers: { "x-pizzaos-demo": "open" },
      signal: controller.signal,
    })
      .then(async (r) => set(r.ok ? await r.json() : null))
      .catch(() => {
        if (!controller.signal.aborted) set(null);
      });
    return () => controller.abort();
  }, []);
  if (!access)
    return (
      <p role="status">
        {access === null
          ? "Demo non disponibile. Riprova più tardi."
          : "Preparazione demo…"}
      </p>
    );
  return (
    <>
      <p>Senza registrazione e senza transazioni reali.</p>
      {[access.client, access.admin].map(({ action, pass }, i) => (
        <form
          key={i}
          action={action}
          method={pass ? "post" : "get"}
          target="_blank"
          rel="noopener"
        >
          {pass && <input name="pass" type="hidden" value={pass} />}
          <button className="action" type="submit">
            {i ? "Demo Dashboard Admin" : "Demo Web-App Cliente"}
          </button>
        </form>
      ))}
    </>
  );
}

type Props = {
  intent: Intent;
  attribution: SiteAttribution;
  close: () => void;
};
export function Dialog({ intent, attribution, close }: Props) {
  const node = useRef<HTMLDialogElement>(null);
  const retry = useRef<SiteLeadInput | null>(null);
  const [state, set] = useState<
    "ready" | "pending" | "success" | "retry" | "invalid"
  >("ready");
  const pending = state === "pending";
  useEffect(() => {
    const dialog = node.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || intent === "free") return;
    if (!retry.current) {
      const data = new FormData(event.currentTarget);
      const field = (key: string) => String(data.get(key) ?? "").trim();
      retry.current = {
        requestId: crypto.randomUUID(),
        kind: intent,
        name: field("name"),
        contact: field("contact"),
        message: field("message"),
        phone: field("phone") || undefined,
        store: field("store") || undefined,
        interests: field("interests") || undefined,
        stores: intent === "chains" ? Number(field("stores")) : undefined,
        attribution,
      };
    }
    set("pending");
    try {
      const response = await fetch("/api/site/leads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(retry.current),
        signal: AbortSignal.timeout(9000),
      });
      if (response.ok && (await response.json()).ok === true) {
        set("success");
        if (intent === "demo")
          trackDemoAcquisition("generate_lead", "demo-access");
      } else if (response.status === 400) {
        retry.current = null;
        set("invalid");
      } else set("retry");
    } catch {
      set("retry");
    }
  }
  return (
    <dialog
      ref={node}
      aria-labelledby="modal-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) close();
      }}
    >
      <button
        className="close"
        type="button"
        disabled={pending}
        aria-label="Chiudi"
        onClick={close}
      >
        ×
      </button>
      <h3 id="modal-heading">{titles[intent]}</h3>
      {intent === "free" ? (
        <Demo />
      ) : state === "success" ? (
        <p role="status">
          Richiesta ricevuta. Ti ricontatteremo al recapito indicato.
        </p>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={pending || state === "retry"}>
            <label>
              Nome e cognome
              <input autoComplete="name" name="name" required maxLength={100} />
            </label>
            <label>
              Email
              <input
                autoComplete="email"
                name="contact"
                type="email"
                required
                maxLength={200}
              />
            </label>
            <label>
              Telefono
              <input
                autoComplete="tel"
                name="phone"
                type="tel"
                maxLength={30}
              />
            </label>
            <label>
              Nome della pizzeria
              <input
                name="store"
                maxLength={100}
                required={intent === "chains"}
              />
            </label>
            {intent === "chains" && (
              <label>
                Numero di sedi
                <input
                  name="stores"
                  type="number"
                  min={2}
                  max={9999}
                  required
                />
              </label>
            )}
            <label>
              Interessi
              <input name="interests" maxLength={150} />
            </label>
            <label>
              Messaggio
              <textarea
                name="message"
                maxLength={1000}
                required={intent === "contact"}
              />
            </label>
            <label>
              <input type="checkbox" required /> Ho letto la{" "}
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={POLICY_LINKS.privacy.href}
              >
                Privacy Policy
              </a>{" "}
              e la{" "}
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={POLICY_LINKS.cookie.href}
              >
                Cookie Policy
              </a>
              .
            </label>
          </fieldset>
          {state === "invalid" && (
            <p role="alert">Controlla i dati inseriti.</p>
          )}
          {state === "retry" && (
            <p role="alert">
              Invio non confermato. Riprova con la stessa richiesta.
            </p>
          )}
          <button className="action" type="submit" disabled={pending}>
            {pending
              ? "Invio…"
              : state === "retry"
                ? "Riprova"
                : "Invia richiesta"}
          </button>
        </form>
      )}
    </dialog>
  );
}
