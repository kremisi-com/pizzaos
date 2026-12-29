"use client";
import { useState } from "react";
import {
  proposalFields,
  type ProposalField,
  type ProposalProfile,
  type ProposalView,
  type ProposalRecord,
  type AgreementEdition
} from "@pizzaos/domain";
import { Offer } from "./proposal-offer";
export { Offer };
import s from "./proposals.module.css";

export const labels: Record<ProposalField, string> = {
  restaurantName: "Nome della pizzeria",
  company: "Ragione sociale",
  vat: "Partita IVA",
  taxCode: "Codice fiscale se diverso",
  legalAddress: "Sede legale",
  address: "Indirizzo della pizzeria",
  firstName: "Nome",
  lastName: "Cognome",
  phone: "Telefono",
  billingEmail: "Email di fatturazione",
  pec: "PEC",
  sdi: "Codice destinatario SDI"
};
const autocomplete: Partial<Record<ProposalField, string>> = {
  company: "organization",
  legalAddress: "billing street-address",
  address: "street-address",
  firstName: "given-name",
  lastName: "family-name",
  phone: "tel",
  billingEmail: "email"
};
export function ProfileFields({
  profile,
  update,
  recipient,
  optional = false
}: {
  profile: ProposalProfile;
  update: (p: ProposalProfile) => void;
  recipient: string;
  optional?: boolean;
}) {
  const [same, setSame] = useState(Boolean(profile.address && profile.address === profile.legalAddress));
  const field = (k: ProposalField) => (
    <label key={k}>
      {labels[k]}
      <input
        value={profile[k]}
        autoComplete={autocomplete[k]}
        maxLength={k === "sdi" ? 7 : k === "vat" ? 11 : 250}
        required={
          !optional &&
          k !== "taxCode" &&
          ((k !== "pec" && k !== "sdi") || (!profile.pec && !profile.sdi && k === "pec"))
        }
        type={k === "pec" || k === "billingEmail" ? "email" : k === "phone" ? "tel" : "text"}
        pattern={k === "vat" ? "[0-9]{11}" : k === "sdi" ? "[a-zA-Z0-9]{7}" : undefined}
        inputMode={k === "vat" ? "numeric" : undefined}
        onChange={(e) =>
          update({
            ...profile,
            [k]: e.target.value,
            ...(k === "legalAddress" && same ? { address: e.target.value } : {})
          })
        }
      />
    </label>
  );
  return (
    <div className={s.stack}>
      <fieldset>
        <legend>La pizzeria</legend>
        {field("restaurantName")}
        {field("company")}
        <div className={s.grid}>
          {field("vat")}
          {field("taxCode")}
        </div>
        {field("legalAddress")}
        <label className={s.check}>
          <input
            type="checkbox"
            checked={same}
            onChange={(e) => {
              setSame(e.target.checked);
              if (e.target.checked) update({ ...profile, address: profile.legalAddress });
            }}
          />
          La pizzeria si trova presso la sede legale
        </label>
        {!same && field("address")}
      </fieldset>
      <fieldset>
        <legend>Chi rappresenta la pizzeria</legend>
        <div className={s.grid}>
          {field("firstName")}
          {field("lastName")}
        </div>
        {field("phone")}
      </fieldset>
      <fieldset>
        <legend>Fatturazione</legend>
        {field("billingEmail")}
        {recipient && recipient !== profile.billingEmail && (
          <button type="button" className={s.link} onClick={() => update({ ...profile, billingEmail: recipient })}>
            Usa {recipient}
          </button>
        )}
        <p>Indica la PEC o il codice destinatario.</p>
        <div className={s.grid}>
          {field("pec")}
          {field("sdi")}
        </div>
      </fieldset>
    </div>
  );
}
export function ProfileSummary({ profile }: { profile: ProposalProfile }) {
  return (
    <dl>
      {proposalFields.map(
        (k) =>
          profile[k] && (
            <div key={k}>
              <dt>{labels[k]}</dt>
              <dd>{profile[k]}</dd>
            </div>
          )
      )}
    </dl>
  );
}
export const documents = [
  ["condizioni", "Condizioni di servizio", "Accetto le condizioni di servizio."],
  [
    "trattamento",
    "Accordo sul trattamento dei dati",
    "Accetto l’accordo sul trattamento dei dati ai sensi dell’art. 28."
  ],
  ["privacy", "Informativa privacy", "Ho preso visione dell’informativa privacy."]
] as const;
export type DocKey = (typeof documents)[number][0];
export function download(name: string, content: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type: type + ";charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function Copies({ edition }: { edition: AgreementEdition }) {
  return (
    <div className={s.actions}>
      {documents.map(([key, title]) => (
        <button
          className={s.link}
          key={key}
          type="button"
          onClick={() => download(key + ".html", edition.documents[key].html, "text/html")}
        >
          Scarica {title.toLowerCase()}
        </button>
      ))}
    </div>
  );
}
export function Proof({ p }: { p: ProposalView | ProposalRecord }) {
  return (
    <div className={s.stack}>
      <h2>Conferma ricevuta</h2>
      <p>
        {p.proof?.acceptedAt && new Date(p.proof.acceptedAt).toLocaleString("it-IT")} · {p.recipient}
      </p>
      <p>Offerta, condizioni e accordo sul trattamento accettati. Presa visione dell’informativa privacy.</p>
      <button
        type="button"
        onClick={() =>
          download(
            "ricevuta-" + p.id + ".json",
            JSON.stringify(
              {
                id: p.id,
                destinatario: p.recipient,
                profilo: p.profile,
                offerta: p.terms,
                importi: "centesimi EUR",
                piano: p.planName,
                incluse: p.benefits,
                scadenza: p.expiry,
                conferma: p.proof,
                edizione: p.edition
              },
              null,
              2
            ),
            "application/json"
          )
        }
      >
        Scarica ricevuta completa
      </button>
      <button type="button" className={s.secondary} onClick={() => window.print()}>
        Stampa o salva in PDF
      </button>
      {p.edition && <Copies edition={p.edition} />}
      <Offer p={p} />
      <ProfileSummary profile={p.profile} />
    </div>
  );
}
