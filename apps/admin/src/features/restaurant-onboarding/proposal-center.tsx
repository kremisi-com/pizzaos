"use client";
import { useEffect, useState } from "react";
import type {
  DeliveryResult,
  ProposalApi,
  ProposalCommand,
  ProposalDesk,
  ProposalDraft,
  ProposalRecord,
  RestaurantPlatformOverview
} from "@pizzaos/domain";
import { asDraft, newDraft, ProposalEditor } from "./proposal-editor";
import { Offer, ProposalLogo } from "./proposal-offer";
import { Journey } from "./personal-proposal";
import { ProfileSummary, Proof } from "./proposal-shared";
import { ProposalPreferences } from "./proposal-preferences";
import { errorMessage } from "./presentation";
import s from "./proposals.module.css";

const states = {
  draft: "Bozza",
  open: "Link pronto",
  viewed: "Visualizzata",
  expired: "Scaduta",
  revoked: "Revocata",
  accepted: "Confermata"
};
const delivery = { sent: "Inviata", failed: "Invio non riuscito", uncertain: "Esito da verificare" };
function status(value?: DeliveryResult) {
  return value && delivery[value];
}
type Edit = { id: string; revision: number; initial: ProposalDraft };
export function ProposalCenter({
  api,
  view,
  selected
}: {
  api: ProposalApi;
  view: RestaurantPlatformOverview;
  selected: string;
}) {
  function includeStores(data: ProposalDesk) {
    const contacts = [...data.contacts];
    for (const row of view.restaurants) {
      if (!contacts.some((c) => c.storeId && c.storeId === row.storeId)) {
        contacts.push({
          storeId: row.storeId ?? "",
          name: row.name,
          email: row.email ?? "",
          published: !!row.subdomain,
          profile: { restaurantName: row.name }
        });
      }
    }
    return { ...data, contacts };
  }
  const [desk, set] = useState<ProposalDesk>();
  const [busy, wait] = useState(true);
  const [error, fail] = useState("");
  const [id, choose] = useState("");
  const [editor, edit] = useState<Edit>();
  useEffect(() => {
    const abort = new AbortController();
    const task = setTimeout(
      () =>
        void api({ action: "read" }, abort.signal)
          .then((data) => {
            if (!abort.signal.aborted) set(data);
          })
          .catch((e) => {
            if (!abort.signal.aborted) fail(errorMessage(e));
          })
          .finally(() => {
            if (!abort.signal.aborted) wait(false);
          }),
      0
    );
    return () => {
      clearTimeout(task);
      abort.abort();
    };
  }, [api]);
  async function run(cmd: ProposalCommand) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      const data = await api(cmd);
      set(data);
      if (cmd.action === "save") {
        edit(undefined);
        choose(cmd.id);
      }
    } catch (e) {
      fail(errorMessage(e));
      if (cmd.action !== "read")
        try {
          const data = await api({ action: "read" });
          set(data);
          if ("id" in cmd) choose(cmd.id);
        } catch {
          fail("Esito non verificato. Aggiorna prima di riprovare.");
        }
    } finally {
      wait(false);
    }
  }
  const combined = desk && includeStores(desk);
  const selectedRow = view.restaurants.find((row) => (row.registrationId ?? row.storeId) === selected);
  const p = desk?.proposals.find((x) => x.id === id);
  return (
    <section className={s.center} aria-label="Proposte commerciali">
      <div className={s.actions}>
        <h2>Proposte commerciali</h2>
        <a className={s.secondary} href="/piattaforma/pizzerie">
          Torna alle pizzerie
        </a>
        {!editor && (
          <button disabled={busy} onClick={() => void run({ action: "read" })}>
            Aggiorna
          </button>
        )}
      </div>
      {
        <>
          {busy && <p role="status">Attendi…</p>}
          {error && <p role="alert">{error}</p>}
          {desk && combined && (
            <div className={s.stack}>
              {editor ? (
                <ProposalEditor
                  key={editor.id}
                  initial={editor.initial}
                  desk={combined}
                  busy={busy}
                  close={() => edit(undefined)}
                  save={(draft) => void run({ action: "save", draft, id: editor.id, revision: editor.revision })}
                />
              ) : (
                <>
                  <div className={s.actions}>
                    <button
                      disabled={busy}
                      onClick={() =>
                        edit({
                          id: crypto.randomUUID(),
                          revision: 0,
                          initial: newDraft(
                            desk,
                            combined.contacts.find((c) => selectedRow && c.storeId && c.storeId === selectedRow.storeId)
                          )
                        })
                      }
                    >
                      Nuova proposta
                    </button>
                    {p && (
                      <button className={s.secondary} onClick={() => choose("")}>
                        Tutte le proposte
                      </button>
                    )}
                  </div>
                  {p ? (
                    <Detail key={p.id + ":" + p.revision} p={p} desk={combined} edit={edit} busy={busy} run={run} />
                  ) : (
                    <>
                      {desk.proposals.map((item) => (
                        <button type="button" className={s.row} key={item.id} onClick={() => choose(item.id)}>
                          <span>
                            {item.profile.restaurantName || item.recipient}
                            <small>{item.recipient}</small>
                          </span>
                          <span>{item.planName}</span>
                          <span>
                            {states[item.state]}
                            <small>{status(item.delivery)}</small>
                          </span>
                          <span>
                            {item.verified ? "Verificata" : "Da verificare"}
                            <small>{status(item.paymentDelivery)}</small>
                          </span>
                        </button>
                      ))}
                      <ProposalPreferences desk={desk} run={run} busy={busy} />
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </>
      }
    </section>
  );
}
function Detail({
  p,
  desk,
  edit,
  busy,
  run
}: {
  p: ProposalRecord;
  desk: ProposalDesk;
  edit: (e: Edit) => void;
  busy: boolean;
  run: (cmd: ProposalCommand) => Promise<void>;
}) {
  const [store, select] = useState(p.storeId);
  const [checked, verify] = useState(false);
  const [preview, show] = useState<"mobile" | "desktop">();
  const [info, notify] = useState("");
  const key = { id: p.id, revision: p.revision };
  const action = (name: "issue" | "revoke" | "email" | "payment" | "receipt") => void run({ ...key, action: name });
  const active = p.state === "open" || p.state === "viewed";
  return (
    <fieldset disabled={busy}>
      <legend>
        {p.profile.restaurantName || p.recipient} · {states[p.state]}
      </legend>
      <p>
        {p.recipient} {p.delivery && " · Email di invito · " + status(p.delivery)}
      </p>
      {p.proof ? (
        <>
          <Proof p={p} />
          <p>Ricevuta · {status(p.receiptDelivery)}</p>
          <button className={s.secondary} onClick={() => action("receipt")}>
            Reinvia ricevuta
          </button>
          {p.pilot ? (
            <p>Sede già presente senza registrazione commerciale. Conferma archiviata, nessun canone modificato.</p>
          ) : !p.storeId && !p.verified ? (
            <p>Il destinatario deve completare la registrazione dalla proposta con la stessa email.</p>
          ) : !p.verified ? (
            <fieldset>
              <legend>Verifica e associazione</legend>
              <label>
                Sede registrata
                <select
                  value={store}
                  disabled={!!p.storeId}
                  onChange={(e) => {
                    select(e.target.value);
                    verify(false);
                  }}
                >
                  <option value="">Scegli una sede</option>
                  {desk.contacts
                    .filter((c) => c.storeId)
                    .map((c) => (
                      <option key={c.storeId} value={c.storeId}>
                        {c.name} · {c.email}
                      </option>
                    ))}
                </select>
              </label>
              <label className={s.check}>
                <input type="checkbox" checked={checked} onChange={(e) => verify(e.target.checked)} />
                Ho verificato la visura, i poteri e la corrispondenza dei dati della sede.
              </label>
              <p>La verifica applica l’offerta alle nuove sedi in prova. I canoni attivi restano invariati.</p>
              <button
                disabled={!checked || !store}
                onClick={() => void run({ ...key, action: "verify", storeId: store, checkedRegister: true })}
              >
                Conferma verifica
              </button>
            </fieldset>
          ) : (
            <>
              <p>
                Verificata il {new Date(p.verified.at).toLocaleDateString("it-IT")} · {status(p.paymentDelivery)}
              </p>
              {p.canRequest ? (
                <button onClick={() => action("payment")}>
                  {p.terms.method === "wire" ? "Invia coordinate bancarie" : "Invia link Stripe"}
                </button>
              ) : (
                <p>
                  {p.applied
                    ? "Nessun pagamento da richiedere ora."
                    : "Conferma archiviata. Le condizioni del canone esistente non sono cambiate."}
                </p>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <Offer p={p} />
          <ProfileSummary profile={p.profile} />
          <p>{p.message}</p>
          <div className={s.actions}>
            {p.state === "draft" && (
              <button className={s.secondary} onClick={() => edit({ ...key, initial: asDraft(p) })}>
                Modifica bozza
              </button>
            )}
            {p.state === "draft" && <button onClick={() => action("issue")}>Genera link personale</button>}
            {active && p.url && (
              <>
                <button onClick={() => action("email")}>{p.delivery ? "Reinvia email" : "Invia email"}</button>
                <button
                  className={s.secondary}
                  onClick={() =>
                    void navigator.clipboard.writeText(p.url ?? "").then(
                      () => notify("Link copiato."),
                      () => notify("Copia non riuscita.")
                    )
                  }
                >
                  Copia link
                </button>
                <button
                  className={s.secondary}
                  onClick={() =>
                    void navigator.clipboard.writeText(p.message + "\n" + p.url).then(
                      () => {
                        notify("Messaggio e link copiati. Incollali nella chat del destinatario.");
                      },
                      () => notify("Copia non riuscita.")
                    )
                  }
                >
                  Copia messaggio WhatsApp
                </button>
                <a target="_blank" rel="noreferrer" href="https://web.whatsapp.com/">
                  Apri WhatsApp
                </a>
                <button className={s.secondary} onClick={() => action("issue")}>
                  Sostituisci link
                </button>
                <button className={s.secondary} onClick={() => action("revoke")}>
                  Revoca link
                </button>
                <button className={s.secondary} onClick={() => show("mobile")}>
                  Anteprima smartphone
                </button>
                <button className={s.secondary} onClick={() => show("desktop")}>
                  Anteprima desktop
                </button>
              </>
            )}
          </div>
          {info && <p role="status">{info}</p>}
          {preview && p.edition && (
            <div className={preview === "mobile" ? s.mobile : s.wrap}>
              <button className={s.secondary} onClick={() => show(undefined)}>
                Chiudi anteprima
              </button>
              <div className={s.preview}>
                <ProposalLogo />
                <Journey
                  preview
                  token=""
                  api={async () => {
                    throw new Error("Anteprima");
                  }}
                  initial={{ ...p, edition: p.edition }}
                />
              </div>
            </div>
          )}
        </>
      )}
      <button
        className={s.link}
        onClick={() => edit({ id: crypto.randomUUID(), revision: 0, initial: { ...asDraft(p), expiry: "" } })}
      >
        Prepara nuova versione
      </button>
    </fieldset>
  );
}
