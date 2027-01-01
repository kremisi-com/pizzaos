"use client";
import { useEffect, useRef, useState } from "react";
import {
  proposalFields,
  type ProposalView,
  type ProposalProfile,
  type ProposalPatch,
  type RecipientApi
} from "@pizzaos/domain";
import { useAutosaveController } from "../autosave";
import { documents, type DocKey, ProfileFields, ProfileSummary, Proof, download } from "./proposal-shared";
import { errorMessage } from "./presentation";
import { Offer, ProposalIcon, ProposalLogo } from "./proposal-offer";
import s from "./proposals.module.css";

export function PersonalProposal({ api }: { api: RecipientApi }) {
  const [token, set] = useState("");
  useEffect(() => {
    const update = () => set(location.hash.slice(1));
    update();
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return (
    <main className={s.page}>
      <div className={s.wrap}>
        <ProposalLogo />
        {token ? <Load key={token} api={api} token={token} /> : <p>Apri il link completo ricevuto da PizzaOS.</p>}
      </div>
    </main>
  );
}
function Load({ api, token }: { api: RecipientApi; token: string }) {
  const [data, set] = useState<ProposalView>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    api({ token, action: "read" }, abort.signal)
      .then((p) => {
        if (!abort.signal.aborted) set(p);
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(errorMessage(e));
      });
    return () => abort.abort();
  }, [api, token, attempt]);
  return data ? (
    <Journey api={api} token={token} initial={data} />
  ) : error ? (
    <div role="alert">
      {error}
      <button
        onClick={() => {
          fail("");
          retry((x) => x + 1);
        }}
      >
        Riprova
      </button>
    </div>
  ) : (
    <p role="status">Apro la proposta…</p>
  );
}
const clash = () => new Error("I dati sono cambiati su un altro dispositivo. La tua bozza è conservata.");
export function Journey({
  api,
  token,
  initial,
  preview = false
}: {
  api: RecipientApi;
  token: string;
  initial: ProposalView;
  preview?: boolean;
}) {
  const [p, set] = useState(initial);
  const [step, go] = useState(0);
  const [doc, open] = useState<DocKey>();
  const [seen, mark] = useState<Partial<Record<DocKey, boolean>>>({});
  const [checks, tick] = useState<Partial<Record<DocKey, boolean>>>({});
  const [role, capacity] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [uncertain, check] = useState(false);
  const [obsolete, stop] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const read = () => api({ token, action: "read" });
  const { controller, snapshot } = useAutosaveController<ProposalProfile, ProposalPatch>(initial.profile, {
    same: (a, b) => proposalFields.every((k) => a[k] === b[k]),
    changes: (a, b) => {
      const patch: ProposalPatch = {};
      for (const k of proposalFields) if (a[k] !== b[k]) patch[k] = { expected: a[k], value: b[k] };
      return patch;
    },
    save: async (patch) => {
      const result = await api({ token, action: "patch", patch });
      set(result);
      return result.profile;
    },
    rebase: (draft, sent, confirmed) => {
      const next = { ...confirmed };
      for (const k of proposalFields)
        if (draft[k] !== sent[k]) {
          if (confirmed[k] !== sent[k]) throw clash();
          next[k] = draft[k];
        }
      return next;
    },
    classify: (e) => {
      const code = e && typeof e === "object" && "status" in e ? Number(e.status) : 0;
      return code === 409 ? "conflict" : code >= 400 && code < 500 ? "failed" : "uncertain";
    },
    reconcile: async (_before, _after, patch) => {
      const current = await read();
      if (proposalFields.every((k) => !patch[k] || current.profile[k] === patch[k].value)) {
        set(current);
        return { kind: "confirmed", value: current.profile };
      }
      if (proposalFields.every((k) => !patch[k] || current.profile[k] === patch[k].expected))
        return { kind: "unapplied" };
      return { kind: "conflict", error: clash() };
    }
  });
  const dirty = snapshot.hasUnsavedChanges;
  const failed = ["failed", "conflict", "uncertain"].includes(snapshot.state);
  useEffect(() => {
    if (!dirty || failed || preview) return;
    const timeout = setTimeout(() => controller.enqueue(controller.getSnapshot().draft), 450);
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("beforeunload", warn);
    };
  }, [snapshot.draft, dirty, controller, failed, preview]);
  useEffect(() => {
    if (!preview) heading.current?.focus();
  }, [step, preview]);
  useEffect(() => {
    if (doc) dialog.current?.showModal();
  }, [doc]);
  async function send() {
    if (preview || busy) return;
    wait(true);
    fail("");
    try {
      if (uncertain) {
        const current = await read();
        if (current.proof) set(current);
        else if (current.revision !== p.revision) {
          controller.reset(current.profile);
          set(current);
          tick({});
          mark({});
          capacity("");
          check(false);
          go(1);
          fail("I dati sono cambiati. Ricontrollali e rileggi i documenti prima di confermare.");
        } else {
          check(false);
          fail("Conferma non registrata. Puoi riprovare.");
        }
        return;
      }
      const result = await api({
        token,
        action: "accept",
        revision: p.revision,
        statements: {
          offer: true,
          authority: true,
          privacyRead: true,
          conditions: true,
          processing: true,
          capacity: role === "owner" ? "owner" : "representative"
        }
      });
      set(result);
    } catch (e) {
      if (
        e instanceof Error &&
        "status" in e &&
        (e.status === 404 || (e.status === 409 && e.message.includes("documenti sono cambiati")))
      ) {
        stop(true);
      } else if (!uncertain && e instanceof Error && "status" in e && e.status === 400) {
        check(false);
        go(1);
      } else check(true);
      fail(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  if (obsolete) return <p role="alert">{error}</p>;
  if (p.proof)
    return (
      <section className={s.card}>
        <p>
          {p.receiptDelivery === "sent"
            ? "Abbiamo inviato la ricevuta via email."
            : "Puoi scaricare subito la ricevuta. La consegna via email non è confermata."}
        </p>
        <Proof p={p} />
        <a href="/registrazione">Vai alla registrazione</a>
      </section>
    );
  const ready = documents.every(([key]) => checks[key]);
  return (
    <section className={s.card} data-intro={step === 0}>
      {step > 0 && (
        <div className={s.progress}>
          {["Dati", "Documenti", "Conferma"].map((item, i) => (
            <span key={item} aria-current={step === i + 1 ? "step" : undefined} data-done={step >= i + 1}>
              {i + 1}. {item}
            </span>
          ))}
        </div>
      )}
      <h1 ref={heading} tabIndex={-1}>
        {["La tua proposta", "I tuoi dati", "Documenti", "Riepilogo"][step]}
      </h1>
      <form
        className={s.stack}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || (!preview && dirty) || (step === 2 && !ready)) return;
          if (step === 3) void send();
          else go(step + 1);
        }}
      >
        {step === 0 && (
          <>
            <p className={s.restaurant}><ProposalIcon name="store" />{p.profile.restaurantName || p.recipient}</p>
            <Offer p={p}>
              <p className={s.hint}>
                <ProposalIcon name="info" />
                Potrai controllare tutti i dati prima di confermare. Conserva il link personale per riprendere la
                compilazione.
              </p>
            </Offer>
          </>
        )}
        {step === 1 && (
          <>
            <ProfileFields
              profile={snapshot.draft}
              update={(draft) => controller.setDraft(draft)}
              recipient={p.recipient}
            />
            {failed ? (
              <div role="alert">
                {errorMessage(snapshot.error)}
                {snapshot.state !== "conflict" && (
                  <button type="button" onClick={() => controller.retry()}>
                    Verifica e riprova
                  </button>
                )}
                <button
                  type="button"
                  className={s.secondary}
                  onClick={() =>
                    void read()
                      .then((current) => {
                        controller.reset(current.profile);
                        set(current);
                        tick({});
                        mark({});
                      })
                      .catch((e) => fail(errorMessage(e)))
                  }
                >
                  Scarta modifiche locali e rileggi
                </button>
              </div>
            ) : (
              !preview && <small role="status">{dirty ? "Salvataggio…" : "Dati salvati"}</small>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <p>Apri ogni documento per consultarlo. Seleziona le caselle solo dopo averlo letto.</p>
            {documents.map(([key, title, label]) => (
              <fieldset key={key}>
                <legend>{title}</legend>
                <div className={s.actions}>
                  <button type="button" className={s.secondary} onClick={() => open(key)}>
                    {seen[key] ? "Rileggi" : "Leggi"}
                  </button>
                  <button
                    type="button"
                    className={s.link}
                    onClick={() => download(key + ".html", p.edition.documents[key].html, "text/html")}
                  >
                    Scarica
                  </button>
                </div>
                <label className={s.check}>
                  <input
                    type="checkbox"
                    required
                    disabled={!seen[key]}
                    checked={!!checks[key]}
                    onChange={(e) => tick({ ...checks, [key]: e.target.checked })}
                  />
                  {label}
                </label>
              </fieldset>
            ))}
          </>
        )}
        {step === 3 && (
          <>
            <Offer p={p} />
            <ProfileSummary profile={snapshot.draft} />
            <button type="button" className={s.link} disabled={busy || uncertain} onClick={() => go(1)}>
              Modifica i dati
            </button>
            {documents.map(([key, , label]) => (
              <div key={key}>✓ {label}</div>
            ))}
            <label>
              Qualifica
              <select required value={role} onChange={(e) => capacity(e.target.value)}>
                <option value="">Seleziona</option>
                <option value="owner">Titolare</option>
                <option value="representative">Legale rappresentante</option>
              </select>
            </label>
            <label className={s.check}>
              <input type="checkbox" required />
              Dichiaro di avere i poteri per rappresentare la pizzeria.
            </label>
            <label className={s.check}>
              <input type="checkbox" required />
              Accetto la proposta economica e le condizioni indicate.
            </label>
            <p>La ricevuta sarà inviata a {p.recipient}.</p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className={s.sticky}>
          {step > 0 && (
            <button type="button" className={s.secondary} disabled={busy || uncertain} onClick={() => go(step - 1)}>
              Indietro
            </button>
          )}
          <button type="submit" disabled={busy || (preview ? step === 3 : dirty || failed) || (step === 2 && !ready)}>
            {step === 3 ? (uncertain ? "Verifica esito" : "Conferma proposta") : step === 2 ? "Riepilogo" : "Continua"}
            {step === 0 && <ProposalIcon name="arrow" />}
          </button>
        </div>
      </form>
      {doc && (
        <dialog ref={dialog} className={s.reader} onClose={() => open(undefined)}>
          <button type="button" onClick={() => dialog.current?.close()}>
            Torna ai documenti
          </button>
          <iframe
            title={documents.find(([k]) => k === doc)?.[1]}
            sandbox=""
            referrerPolicy="no-referrer"
            onLoad={() => mark((previous) => ({ ...previous, [doc]: true }))}
            srcDoc={p.edition.documents[doc].html.replace("<head>", '<head><base href="/accordi/">')}
          />
        </dialog>
      )}
    </section>
  );
}
