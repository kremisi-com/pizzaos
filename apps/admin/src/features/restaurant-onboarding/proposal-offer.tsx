"use client";

import { useId, useRef, type ReactNode } from "react";
import { defaultSiteContent, type ProposalRecord, type ProposalView } from "@pizzaos/domain";
import { BRAND_ASSETS } from "@pizzaos/brand";
import { BrandLogo } from "@pizzaos/ui";
import { formatMoney } from "./presentation";
import s from "./proposal-offer.module.css";

const paths = {
  store: "M3 11v10h18V11M2 9l2-6h16l2 6a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0ZM7 9l1-6m4 6V3m5 6-1-6M9 21v-6h6v6",
  calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18",
  power: "M12 2v10M6 5a9 9 0 1 0 12 0",
  renew: "M3 12a9 9 0 0 1 17-4M20 3v5h-5m6 4a9 9 0 0 1-17 4m0 5v-5h5",
  check: "M4 13l5 5L20 6",
  chevron: "M5 9l7 7 7-7",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10v.3",
  arrow: "M3 12h18m-7-7 7 7-7 7",
  close: "M5 5l14 14m0-14L5 19",
  menu: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4m-4 4h4m6-4h4m-4 4h4",
  delivery: "M2 6h12v11H8m-6-4v4h1m11-8h4l4 5v3h-1m-7 0h2M3 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Zm13 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM1 10h7",
  people: "M7 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-6 9v-1a6 6 0 0 1 12 0v1M15 4a3.5 3.5 0 0 1 0 7m2 3q5 0 5 6",
  chart: "M3 21v-8h4v8ZM10 21V8h4v13ZM17 21V3h4v18Z",
  settings: "M4 7h3m5 0h8M4 17h8m5 0h3M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Zm5 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Z"
};
type Icon = keyof typeof paths | "expiry";

export function ProposalIcon({ name }: { name: Icon }) {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
      <path d={name === "expiry" ? paths.calendar + "M9 15l2 2 4-4" : paths[name]} />
    </svg>
  );
}

export function ProposalLogo() {
  return <BrandLogo className={s.logo} src={BRAND_ASSETS.logo} width={202} />;
}

type Proposal = ProposalView | ProposalRecord;
const sections = new Map<string, Icon>([
  ["Menu e sito", "menu"],
  ["Ordini e consegne", "delivery"],
  ["Clienti e marketing", "people"],
  ["Statistiche e report", "chart"],
  ["Gestione", "settings"]
]);
const legacyCategories = new Map(defaultSiteContent.features.map(f => [f.name, f.category]));

function planGroups(p: Proposal) {
  const groups = new Map<string, string[]>();
  for (const category of sections.keys()) groups.set(category, []);
  p.benefits.forEach((benefit, index) => {
    const category = (p.benefitCategories ? p.benefitCategories[index] : legacyCategories.get(benefit))?.trim() || "";
    const items = groups.get(category) ?? [];
    items.push(benefit);
    groups.set(category, items);
  });
  return [...groups].filter(([, items]) => items.length);
}

function Benefits({ items }: { items: string[] }) {
  return <ul>{items.map((item, index) => <li key={index}><ProposalIcon name="check" />{item}</li>)}</ul>;
}

function PlanDetails({ p }: { p: Proposal }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const close = () => dialog.current?.close();
  const groups = planGroups(p);
  const heading = "Cosa comprende il piano";
  const complete = p.terms.plan === "complete" && (
    <p>Tutte le funzionalità disponibili in produzione, anche future, senza limiti di piano. AI inclusa.</p>
  );
  return (
    <>
      <button className={s.open} type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {heading}<ProposalIcon name="chevron" />
      </button>
      <dialog className={s.dialog} ref={dialog} aria-labelledby={title}>
        <header>
          <h2 id={title}>{heading}</h2>
          <button type="button" className={s.close} aria-label="Chiudi" onClick={close}><ProposalIcon name="close" /></button>
        </header>
        <div className={s.scroll}>
          <div className={s.banner}>
            <strong>{p.planName}</strong>
            {complete}
          </div>
          {groups.map(([category, items], i) => category ? (
            <details key={category} name={title} open={i === 0}>
              <summary>
                <span><ProposalIcon name={sections.get(category) ?? "menu"} /></span>
                {category}
                <ProposalIcon name="chevron" />
              </summary>
              <Benefits items={items} />
            </details>
          ) : <Benefits items={items} key={category} />)}
        </div>
        <footer>
          <button type="button" className={s.back} onClick={close}>
            <ProposalIcon name="arrow" />Torna alla proposta
          </button>
        </footer>
      </dialog>
      <section className={s.print}>
        <h2>{heading}</h2>
        {complete}
        <ul>{p.benefits.map((benefit, index) => <li key={index}>{benefit}</li>)}</ul>
      </section>
    </>
  );
}

function Fact({ icon, label, children }: { icon: Icon; label: string; children: ReactNode }) {
  return <div><dt><ProposalIcon name={icon} />{label}</dt><dd>{children}</dd></div>;
}

export function Offer({ p, children }: { p: Proposal; children?: ReactNode }) {
  const t = p.terms;
  const months = (n: number) => (n === 1 ? "1 mese" : n + " mesi");
  const introductory = t.free > 0 || t.discountMonths > 0;
  return (
    <div className={s.offer}>
      <div className={s.hero}>
        <div className={s.kicker}>PizzaOS · {p.planName}</div>
        <ol>
          {t.free > 0 && <li>{t.unit === "days" ? t.free + (t.free === 1 ? " giorno" : " giorni") : months(t.free)} a costo zero</li>}
          {t.discountMonths > 0 && <li><b>{formatMoney(t.discounted)}</b> al mese per {months(t.discountMonths)}</li>}
          <li>{introductory ? <>Poi {formatMoney(t.monthly)}</> : <b>{formatMoney(t.monthly)}</b>} al mese</li>
        </ol>
        {t.tax && <p>{t.tax}</p>}
      </div>
      <div className={s.facts}>
        <dl>
          <Fact icon="calendar" label="Decorrenza">{t.start ? t.start.split("-").reverse().join("/") : "Dalla pubblicazione"}</Fact>
          <Fact icon="power" label="Attivazione">{t.activation ? formatMoney(t.activation) + " sul primo pagamento" : "Gratuita"}</Fact>
          <Fact icon="renew" label="Rinnovo mensile">{t.method === "wire" ? "Bonifico" : "Automatico con Stripe"}</Fact>
          <Fact icon="expiry" label="Offerta valida fino al">{p.expiry.split("-").reverse().join("/")}</Fact>
        </dl>
        {t.notes && <section><b>Condizioni particolari</b><p>{t.notes}</p></section>}
        <PlanDetails p={p} />
        {children}
      </div>
    </div>
  );
}
