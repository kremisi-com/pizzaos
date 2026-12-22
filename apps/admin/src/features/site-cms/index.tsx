"use client";

import { useEffect, useRef, useState } from "react";
import type { SiteConsole, SiteContent, SiteMutation, SiteSnapshot } from "@pizzaos/domain";
import { useUnsavedChanges } from "../unsaved-changes";
import { Catalog, Details, Sections } from "./content";
import { Experiments } from "./experiments";
import { Leads, type LeadEdit } from "./leads";
import { Topics } from "./topics";
import { Preview } from "./preview";
import { confirmed, fileData, same, type SiteApi } from "./session";
import styles from "./site.module.css";

export type { SiteApi } from "./session";

const tabs = ["Sezioni", "Pagine Tematiche", "Piani", "FAQ, contatti e SEO", "Test A/B", "Contatti commerciali", "Anteprima", "Storico"] as const;
const success = { save: "Bozza salvata.", lead: "Contatto salvato.", restore: "Versione ripristinata nella bozza.", publish: "Sito pubblicato." };
type Pending = { change: SiteMutation; target?: SiteContent };
const message = (error: unknown) => error instanceof Error ? error.message : "Operazione non confermata.";

export function SiteCmsScreen({ api, origin }: { api: SiteApi; origin: string }) {
  const [view, setView] = useState<SiteConsole>();
  const [draft, setDraft] = useState<SiteContent>();
  const [lead, setLead] = useState<LeadEdit | null>(null);
  const [history, inspect] = useState<SiteSnapshot>();
  const [tab, select] = useState<typeof tabs[number]>("Sezioni");
  const [pending, verify] = useState<Pending>();
  const [feedback, notify] = useState("");
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const lock = useRef(false);
  const dirty = !same(draft, view?.draft.content);
  useUnsavedChanges(dirty || !!pending || !!lead || (busy && !!view));

  function accept(data: SiteConsole) {
    setView(data);
    setDraft(data.draft.content);
    setLead(null);
    verify(undefined);
    inspect(undefined);
  }
  useEffect(() => {
    const id = ++generation.current;
    api.read().then(data => {
      if (id === generation.current) accept(data);
    }).catch(error => {
      if (id === generation.current) fail(message(error));
    }).finally(() => {
      if (id === generation.current) setBusy(false);
    });
    return () => { generation.current = id + 1; };
  }, [api]);

  function run<T>(operation: () => Promise<T>, apply: (data: T) => void, reject?: (error: unknown) => void) {
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true); notify(""); fail("");
    const id = generation.current;
    operation().then(result => {
      if (id === generation.current) apply(result);
    }).catch(error => {
      if (id === generation.current) {
        fail(message(error));
        reject?.(error);
      }
    }).finally(() => {
      lock.current = false;
      if (id === generation.current) setBusy(false);
    });
  }

  function reload() {
    if ((dirty || lead || pending) && !window.confirm("Scartare le modifiche locali e caricare i dati salvati?")) return;
    run(() => api.read(), accept);
  }
  function finish(data: SiteConsole, change: SiteMutation) {
    if (change.action === "lead" && dirty && view) {
      // A contact write must never rebase a separate editorial draft.
      setView({ ...view, leads: data.leads, metrics: data.metrics });
      setLead(null);
      verify(undefined);
    } else accept(data);
    notify(success[change.action]);
  }
  function write(change: SiteMutation, target?: SiteContent) {
    run(() => api.write(change), data => finish(data, change), error => {
      if (error instanceof Error && "status" in error && typeof error.status === "number" && error.status >= 400 && error.status < 500 && error.status !== 408) return;
      verify({ change, target });
    });
  }
  function reconcile() {
    if (!pending) return;
    run(() => api.read(), data => {
      if (confirmed(pending.change, data, pending.target)) finish(data, pending.change);
      else {
        verify(undefined);
        fail("Modifica non confermata. Le modifiche locali sono conservate. Verifica prima di riprovare o ricarica i dati salvati.");
      }
    });
  }

  if (!view || !draft) return error ? <div role="alert">{error} <button disabled={busy} onClick={reload}>Riprova</button></div> : <p role="status">Caricamento…</p>;
  const { published, draft: base } = view;
  const editor = {
    draft,
    edit(patch: Partial<SiteContent>) {
      if (lock.current || pending) return;
      const sections = patch.sections;
      const experiments = sections ? draft.experiments.map(e => {
        if (e.archived || !(e.active || e.winner)) return e;
        const before = draft.sections.find(s => s.id === e.section);
        const after = sections.find(s => s.id === e.section);
        if (!before || !after || before === after) return e;
        return { ...e, variants: e.variants.map(v => {
          const variant = { ...v };
          for (const key of ["title", "subtitle", "cta", "href", "image"] as const) {
            if (v[key] === before[key] && v[key]) variant[key] = after[key];
          }
          if (v.original === before.original) variant.original = after.original;
          return variant;
        }) };
      }) : patch.experiments ?? draft.experiments;
      setDraft({ ...draft, ...patch, experiments });
      notify("");
    },
    upload(file: File, complete: (url: string) => void) {
      run(async () => api.upload(await fileData(file)), ({ url }) => {
        lock.current = false;
        complete(url);
      });
    }
  };
  return <section className={styles.root}>
    <div className={styles.tools}>
      <div className={styles.row}>
        <strong>Bozza {base.revision}{dirty && " · Modifiche locali"}</strong>
        <span>Pubblicata {published.revision}</span>
        <button disabled={busy} onClick={reload}>Ricarica</button>
        {pending ? <button disabled={busy} onClick={reconcile}>Verifica esito</button> : <>
          <button disabled={busy || !dirty || !!lead} onClick={() => write({ action: "save", expected: base, content: draft })}>Salva bozza</button>
          <button className={styles.primary} disabled={busy || dirty || !!lead || same(base.content, published.content)}
            onClick={() => {
              const price = base.content.plans.some(p => p.priceCents !== published.content.plans.find(old => old.id === p.id)?.priceCents);
              if (window.confirm("Pubblicare la bozza " + base.revision + "?" + (price ? " I prezzi aggiornati si applicano alle nuove sottoscrizioni dalla pubblicazione." : ""))) {
                write({ action: "publish", draftRevision: base.revision, publishedRevision: published.revision }, base.content);
              }
            }}>Pubblica</button>
        </>}
      </div>
      {(error || pending) && <p role="alert">{error} {pending && "Verifica l’esito prima di continuare."}</p>}
      {(busy || feedback) && <p role="status">{busy ? "Operazione in corso…" : feedback}</p>}
      {lead && <p>Salva o annulla le modifiche al contatto per proseguire.</p>}
    </div>
    <div className={styles.row}>
      {tabs.map(name => <button key={name} disabled={busy} aria-pressed={tab === name} onClick={() => select(name)}>{name}</button>)}
    </div>
    <fieldset className={styles.panel} disabled={busy || !!pending}>
      {tab === "Sezioni" && <Sections {...editor} />}
      {tab === "FAQ, contatti e SEO" && <Details {...editor} />}
      {tab === "Pagine Tematiche" && <Topics {...editor} />}
      {tab === "Piani" && <Catalog {...editor} />}
      {tab === "Test A/B" && <Experiments {...editor} metrics={view.metrics} />}
      {tab === "Contatti commerciali" && <Leads leads={view.leads} current={lead} edit={value => { setLead(value); notify(""); }} save={change => write(change)} />}
      {tab === "Anteprima" && <>
        <Preview title="Bozza" content={draft} origin={origin} />
        <Preview title="Pubblicata" content={published.content} origin={origin} />
      </>}
      {tab === "Storico" && <>
        <h2>Storico</h2>
        {history && <>
          <button disabled={dirty || !!lead} onClick={() => {
            if (window.confirm("Sostituire la bozza con la versione " + history.revision + "? Il sito pubblicato resta invariato.")) {
              write({ action: "restore", revision: history.revision, draftRevision: base.revision }, history.content);
            }
          }}>Ripristina nella bozza</button>
          <Preview title={"Versione " + history.revision} content={history.content} origin={origin} />
        </>}
        {view.history.map(item => <div className={styles.row} key={item.revision}>
          <button onClick={() => run(() => api.version(item.revision), inspect)}>Vedi versione {item.revision}</button>
          <span>{new Date(item.createdAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" })} · {item.author}</span>
        </div>)}
        {!view.history.some(item => item.revision === 0) && <div className={styles.row}>
          <button onClick={() => run(() => api.version(0), inspect)}>Vedi versione 0</button>
          <span>Configurazione iniziale</span>
        </div>}
      </>}
    </fieldset>
  </section>;
}
