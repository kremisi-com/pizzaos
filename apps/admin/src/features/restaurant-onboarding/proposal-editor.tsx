"use client";
import { useState } from "react";
import {
  emptyProposalProfile,
  proposalCharge,
  type ProposalDesk,
  type ProposalDraft,
  type ProposalRecord,
  type ProposalTerms
} from "@pizzaos/domain";
import { Offer } from "./proposal-offer";
import { ProfileFields } from "./proposal-shared";
import { formatMoney } from "./presentation";
import s from "./proposals.module.css";

type Contacts = ProposalDesk["contacts"];
export function newDraft(desk: ProposalDesk, contact?: Contacts[number]): ProposalDraft {
  const plan = desk.plans[0];
  return {
    recipient: contact?.email ?? "",
    storeId: contact?.storeId ?? "",
    expiry: "",
    message:
      "Ciao, ecco la proposta PizzaOS per la tua pizzeria. Apri il link personale per consultare i documenti e completare i dati.",
    profile: { ...emptyProposalProfile(), ...contact?.profile },
    terms: {
      plan: plan.id,
      monthly: plan.priceCents,
      free: desk.months,
      unit: "months",
      start: "",
      discountMonths: 0,
      discounted: 0,
      activation: 0,
      tax: "",
      notes: "",
      method: "stripe",
      request: "manual"
    }
  };
}
export function asDraft(p: ProposalDraft): ProposalDraft {
  const { recipient, storeId, profile, terms, message, expiry } = p;
  return { recipient, storeId, profile, terms, message, expiry };
}
export function Numeric({
  label,
  value,
  update,
  amount = false
}: {
  label: string;
  value: number;
  update: (x: number) => void;
  amount?: boolean;
}) {
  const scale = amount ? 100 : 1;
  return (
    <label>
      {label}
      <input
        type="number"
        step={1 / scale}
        min="0"
        inputMode={amount ? "decimal" : "numeric"}
        value={value === 0 ? "" : value / scale}
        placeholder="0"
        onChange={(e) => update(Math.round(Number(e.target.value) * scale))}
      />
    </label>
  );
}
export function ProposalEditor({
  desk,
  initial,
  save,
  close,
  busy
}: {
  desk: ProposalDesk;
  initial: ProposalDraft;
  save: (draft: ProposalDraft) => void;
  close: () => void;
  busy: boolean;
}) {
  const [draft, set] = useState(initial);
  const [step, go] = useState(1);
  const t = draft.terms;
  const [custom, customize] = useState(Boolean(t.start));
  const contact = desk.contacts.find((c) =>
    c.storeId ? c.storeId === draft.storeId : !!c.published && c.name === draft.profile.restaurantName
  );
  const setTerms = (patch: Partial<ProposalTerms>) => set({ ...draft, terms: { ...t, ...patch } });
  const selected = desk.plans.find((p) => p.id === t.plan);
  const [discount, showDiscount] = useState(Boolean(t.discountMonths));
  const [activation, showActivation] = useState(Boolean(t.activation));
  const [query, filter] = useState("");
  const record: ProposalRecord = {
    ...draft,
    id: "",
    revision: 0,
    planName: selected?.name ?? "",
    benefits: selected ? [selected.description] : [],
    state: "draft"
  };
  const paid = Math.max(0, 12 - t.free);
  const revenue = Array.from({ length: paid }, (_, i) => proposalCharge(t, i)).reduce((a, b) => a + b, 0);
  return (
    <form
      className={s.stack}
      onSubmit={(e) => {
        e.preventDefault();
        if (step < 3) go(step + 1);
        else save(asDraft(draft));
      }}
    >
      <div className={s.progress}>
        {["Destinatario", "Offerta", "Anteprima"].map((item, i) => (
          <span key={item} data-done={step >= i + 1}>
            {i + 1}. {item}
          </span>
        ))}
      </div>
      <fieldset disabled={busy}>
        {step === 1 && (
          <>
            <legend>Chi riceverà la proposta?</legend>
            <label>
              Cerca una pizzeria o un contatto demo
              <input type="search" placeholder="Nome o email" value={query} onChange={(e) => filter(e.target.value)} />
            </label>
            {query && (
              <div className={s.stack}>
                {desk.contacts
                  .filter((c) => (c.name + " " + c.email).toLowerCase().includes(query.toLowerCase()))
                  .map((c, i) => (
                    <button
                      type="button"
                      className={s.secondary}
                      key={i}
                      onClick={() => {
                        set({
                          ...draft,
                          recipient: c.email,
                          profile: { ...emptyProposalProfile(), ...c.profile },
                          storeId: c.storeId
                        });
                        filter("");
                      }}
                    >
                      {c.name} · {c.email || "Completa l’email"}
                    </button>
                  ))}
              </div>
            )}
            {contact && (
              <p>
                Sede associata · {contact.name}{" "}
                <button
                  type="button"
                  className={s.link}
                  onClick={() => set({ ...draft, storeId: "", recipient: "", profile: emptyProposalProfile() })}
                >
                  Rimuovi
                </button>
              </p>
            )}
            <label>
              Email destinatario
              <input
                type="email"
                readOnly={!!contact?.email && !!contact.storeId}
                required
                value={draft.recipient}
                onChange={(e) => set({ ...draft, recipient: e.target.value })}
              />
            </label>
            <details>
              <summary>Dati da precompilare · facoltativi</summary>
              <ProfileFields
                optional
                profile={draft.profile}
                update={(profile) => set({ ...draft, profile })}
                recipient={draft.recipient}
              />
            </details>
            <p>
              Il link personale permette di vedere i dati inseriti senza login. Verifica il destinatario prima di
              condividerlo.
            </p>
          </>
        )}
        {step === 2 && (
          <>
            <legend>Personalizza il piano</legend>
            <div className={s.plans}>
              {desk.plans.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  aria-pressed={t.plan === plan.id}
                  className={t.plan === plan.id ? "" : s.secondary}
                  onClick={() => setTerms({ plan: plan.id, monthly: plan.priceCents })}
                >
                  {plan.name}
                  <small>{formatMoney(plan.priceCents)} / mese</small>
                </button>
              ))}
            </div>
            <div className={s.grid}>
              <Numeric
                label="Canone mensile in euro"
                amount
                value={t.monthly}
                update={(monthly) => setTerms({ monthly })}
              />
              <label>
                Trattamento IVA
                <select value={t.tax} onChange={(e) => setTerms({ tax: e.target.value })}>
                  <option value="">Scegli prima dell’invio</option>
                  <option>IVA inclusa</option>
                  <option>IVA non applicabile</option>
                </select>
              </label>
            </div>
            <div className={s.grid}>
              <Numeric label="Periodo gratuito" value={t.free} update={(free) => setTerms({ free })} />
              <label>
                Durata
                <select
                  value={t.unit}
                  onChange={(e) => setTerms({ unit: e.target.value === "days" ? "days" : "months" })}
                >
                  <option value="months">Mesi</option>
                  <option value="days">Giorni</option>
                </select>
              </label>
            </div>
            {!contact?.published && t.free > 0 && (
              <label className={s.check}>
                <input
                  type="checkbox"
                  checked={!custom}
                  onChange={(e) => {
                    customize(!e.target.checked);
                    if (e.target.checked) setTerms({ start: "" });
                  }}
                />
                Inizia alla pubblicazione
              </label>
            )}
            {(custom || contact?.published || !t.free) && (
              <label>
                Data di decorrenza
                <input type="date" value={t.start} onChange={(e) => setTerms({ start: e.target.value })} />
              </label>
            )}
            <label className={s.check}>
              <input
                type="checkbox"
                checked={discount}
                onChange={(e) => {
                  showDiscount(e.target.checked);
                  if (!e.target.checked) setTerms({ discounted: 0, discountMonths: 0 });
                }}
              />
              Applica una promozione
            </label>
            {discount && (
              <div className={s.grid}>
                <Numeric
                  label="Mesi a prezzo ridotto"
                  value={t.discountMonths}
                  update={(discountMonths) => setTerms({ discountMonths })}
                />
                <Numeric
                  label="Prezzo promozionale in euro"
                  amount
                  value={t.discounted}
                  update={(discounted) => setTerms({ discounted })}
                />
              </div>
            )}
            <label className={s.check}>
              <input
                type="checkbox"
                checked={activation}
                onChange={(e) => {
                  showActivation(e.target.checked);
                  if (!e.target.checked) setTerms({ activation: 0 });
                }}
              />
              Costo di attivazione
            </label>
            {activation && (
              <Numeric
                label="Attivazione in euro"
                amount
                value={t.activation}
                update={(value) => setTerms({ activation: value })}
              />
            )}
            <div className={s.grid}>
              <label>
                Pagamento
                <select
                  value={t.method}
                  onChange={(e) => setTerms({ method: e.target.value === "wire" ? "wire" : "stripe" })}
                >
                  <option value="stripe">Stripe</option>
                  <option value="wire">Bonifico bancario</option>
                </select>
              </label>
              <label>
                Prima richiesta di pagamento
                <select
                  value={t.request}
                  onChange={(e) => setTerms({ request: e.target.value as ProposalTerms["request"] })}
                >
                  <option value="manual">Quando lo decido io</option>
                  <option value="due">Alla scadenza della prova</option>
                  <option value="acceptance">Alla verifica, se dovuto</option>
                </select>
              </label>
            </div>
            {t.method === "wire" && <p>Dopo il primo incasso, PizzaOS invia un promemoria mensile per il bonifico.</p>}
            <label>
              Scadenza della proposta
              <input type="date" value={draft.expiry} onChange={(e) => set({ ...draft, expiry: e.target.value })} />
            </label>
            <label>
              Condizioni particolari
              <textarea maxLength={3000} value={t.notes} onChange={(e) => setTerms({ notes: e.target.value })} />
            </label>
            {t.unit === "months" && <b>Totale previsto nei primi 12 mesi · {formatMoney(revenue)}</b>}
          </>
        )}
        {step === 3 && (
          <>
            <legend>Controlla la proposta</legend>
            <p>
              {draft.profile.restaurantName} · {draft.recipient}
            </p>
            <Offer p={record} />
            <label>
              Messaggio di accompagnamento
              <textarea
                rows={4}
                maxLength={3000}
                value={draft.message}
                onChange={(e) => set({ ...draft, message: e.target.value })}
              />
            </label>
            <p>
              Salvando la bozza non invii nulla. Potrai provare il percorso e generare il link dalla scheda della
              proposta.
            </p>
          </>
        )}
      </fieldset>
      <div className={s.actions}>
        <button type="button" disabled={busy} className={s.secondary} onClick={close}>
          Annulla
        </button>
        {step > 1 && (
          <button type="button" disabled={busy} className={s.secondary} onClick={() => go(step - 1)}>
            Indietro
          </button>
        )}
        {step < 3 && (
          <button
            type="button"
            disabled={busy || !draft.recipient}
            className={s.secondary}
            onClick={() => save(asDraft(draft))}
          >
            Salva bozza
          </button>
        )}
        <button type="submit" disabled={busy}>
          {step === 3 ? "Salva bozza" : "Continua"}
        </button>
      </div>
    </form>
  );
}
