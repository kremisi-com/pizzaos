import type { SiteContent, SitePlan, SitePlanId } from "@pizzaos/domain";
import { useState, type ReactNode } from "react";
import { money } from "./scenes";

const fields = [
  "Ordini mensili",
  "Scontrino medio (€)",
  "Commissioni (%)",
  "Ordini trasferibili (%)",
  "Canone mensile (€)",
  "Pagamento extra per ordine (€)",
  "Consegna extra per ordine (€)",
];
export function savings([
  count,
  average,
  commission,
  share,
  price,
  payment,
  delivery,
]: number[]) {
  return (
    ((count * share) / 100) *
      ((average * commission) / 100 - payment - delivery) -
    price
  );
}

export function Calculator({ plans }: { plans: SitePlan[] }) {
  const [values, set] = useState([
    600,
    22,
    22,
    50,
    plans[1].priceCents / 100,
    0,
    0,
  ]);
  const monthly = savings(values);
  function change(index: number, value: number) {
    set(
      values.map((v, i) =>
        i === index
          ? Math.max(
              0,
              Math.min(index === 2 || index === 3 ? 100 : 1000000, value),
            )
          : v,
      ),
    );
  }
  return (
    <div className="calculator">
      <div className="grid">
        {fields.map((label, i) => (
          <label key={label}>
            {label}
            <input
              type="number"
              min="0"
              max={i === 2 || i === 3 ? 100 : 1000000}
              step={i === 0 ? 1 : 0.01}
              value={values[i] || ""}
              placeholder="0"
              onChange={(event) => change(i, Number(event.target.value))}
            />
          </label>
        ))}
        <label>
          Piano
          <select
            value={
              plans.find((p) => p.priceCents === Math.round(values[4] * 100))
                ?.id ?? ""
            }
            onChange={(event) =>
              change(
                4,
                (plans.find((p) => p.id === event.target.value)?.priceCents ??
                  0) / 100,
              )
            }
          >
            <option value="" disabled>
              Personalizzato
            </option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.availability === "waitlist" ? " · In arrivo" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <output className="panel">
        <span>Risparmio mensile stimato</span>
        <strong>{money(monthly)}</strong>
        <span>In un anno</span>
        <b>{money(monthly * 12)}</b>
        <small>
          Stima a regime per 12 mesi a pagamento. Dalle commissioni evitate
          sottraiamo canone ed extra sui soli ordini trasferiti.
        </small>
      </output>
    </div>
  );
}

type Props = Pick<SiteContent, "features" | "plans">;
const rank: Record<SitePlanId, number> = { essential: 0, grow: 1, complete: 2 };
const unique = (values: string[]) => Array.from(new Set(values));

export function Pricing({
  features,
  plans,
  action,
}: Props & { action: (plan: SitePlan) => ReactNode }) {
  return (
    <>
      <div className="cards">
        {plans.map((plan) => (
          <article key={plan.id} className={"panel " + plan.id}>
            <small>
              {plan.id === "grow"
                ? "Consigliato"
                : plan.availability === "waitlist"
                  ? "Lista d’attesa"
                  : "Per sede"}
            </small>
            <h3>{plan.name}</h3>
            <b>
              <strong>{money(plan.priceCents / 100)}</strong> / mese
            </b>
            <p>{plan.description}</p>
            <ul>
              <li>{plan.verifications} verifiche al mese</li>
              {plan.emails !== null && <li>{plan.emails} email al mese</li>}
              {plan.photos !== null && (
                <li>{plan.photos} fotografie AI al mese</li>
              )}
              {features
                .filter((f) => f.plan === plan.id && !f.upcoming)
                .slice(0, 3)
                .map((f) => (
                  <li key={f.id}>{f.name}</li>
                ))}
            </ul>
            {action(plan)}
          </article>
        ))}
      </div>
    </>
  );
}

// Priorità per categoria. A parità di priorità e piano vale l’ordine del CMS.
const comparisonHighlights = [
  ["f53", "f55", "f19", "f40"], // Ordini online, illimitati, al banco, pagamenti
  ["f54", "f20", "f26", "f27"], // Sito, menu QR, Pizza Builder, box
  ["f56", "f44", "f23", "f42"], // Commissioni, orari, capacità, staff
  ["f50", "f49", "f28", "f30"], // Clienti, profilo, fedeltà, promozioni
  ["f39", "grow39", "f71"], // Report, statistiche clienti, esportazione
];
const priority = new Map(
  comparisonHighlights.flatMap((ids) => ids.map((id, i) => [id, i] as const)),
);

export function Comparison({ features, plans }: Props) {
  function upcoming(feature: Props["features"][number]) {
    return feature.upcoming || !plans.some(
      (plan) => rank[plan.id] >= rank[feature.plan] && plan.availability !== "waitlist",
    );
  }

  return (
    <div className="compare">
      <p>
        Le verifiche aggiuntive si acquistano in pacchetti. Complete è in lista
        d’attesa.
      </p>
      {unique(features.map((f) => f.category)).map((category) => (
        <div key={category} className="tableWrap">
          <table>
            <caption>{category}</caption>
            <thead>
              <tr>
                <th>Funzionalità</th>
                {plans.map((p) => (
                  <th scope="col" key={p.id}>{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {features
                .filter((f) => f.category === category)
                .sort((a, b) =>
                  Number(upcoming(a)) - Number(upcoming(b)) ||
                  (priority.get(a.id) ?? priority.size) -
                    (priority.get(b.id) ?? priority.size) ||
                  rank[a.plan] - rank[b.plan],
                )
                .map((f) => (
                  <tr key={f.id}>
                    <th scope="row">
                      {f.name}
                      <small>{f.description}</small>
                    </th>
                    {plans.map((p) => (
                      <td key={p.id}>
                        {rank[p.id] < rank[f.plan]
                          ? "—"
                          : f.upcoming || p.availability === "waitlist"
                            ? "In arrivo"
                            : "Inclusa"}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

export function Catalog({ features, plans, full }: Props & { full: boolean }) {
  const [query, search] = useState("");
  const [category, group] = useState("");
  const [plan, select] = useState("");
  const [status, filter] = useState("");
  const current = plans.find((p) => p.id === plan);
  const upcoming = (feature: Props["features"][number]) =>
    feature.upcoming ||
    current?.availability === "waitlist" ||
    plans.find((p) => p.id === feature.plan)?.availability === "waitlist";
  const items = full
    ? features.filter(
        (f) =>
          (!category || f.category === category) &&
          (!current || rank[current.id] >= rank[f.plan]) &&
          (!status || (status === "future") === upcoming(f)) &&
          (f.name + " " + f.description)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      )
    : unique(features.map((f) => f.category))
        .flatMap((c) => features.filter((f) => f.category === c).slice(0, 1))
        .slice(0, 6);
  return (
    <>
      {full && (
        <div className="grid">
          <label>
            Ricerca
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label>
            Piano
            <select value={plan} onChange={(e) => select(e.target.value)}>
              <option value="">Tutti</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Categoria
            <select value={category} onChange={(e) => group(e.target.value)}>
              <option value="">Tutte</option>
              {unique(features.map((f) => f.category)).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Disponibilità
            <select value={status} onChange={(e) => filter(e.target.value)}>
              <option value="">Tutte</option>
              <option value="live">Al lancio</option>
              <option value="future">In arrivo</option>
            </select>
          </label>
        </div>
      )}
      {!items.length && (
        <p role="status">Nessuna funzionalità corrisponde ai filtri scelti.</p>
      )}
      <div className="cards">
        {items.map((f) => (
          <article key={f.id} className="panel">
            <small>{f.category}</small>
            <h3>{f.name}</h3>
            <p>{f.description}</p>
            <b>
              {upcoming(f) ? "In arrivo" : "Al lancio"} ·{" "}
              {plans.find((p) => p.id === f.plan)?.name}
            </b>
          </article>
        ))}
      </div>
    </>
  );
}

export function Questions({ faq }: Pick<SiteContent, "faq">) {
  return (
    <div className="questions">
      {unique(faq.map((f) => f.category)).map((category) => (
        <article key={category}>
          <h3>{category}</h3>
          {faq
            .filter((f) => f.category === category)
            .map((f) => (
              <details key={f.question}>
                <summary>{f.question}</summary>
                <p>{f.answer}</p>
              </details>
            ))}
        </article>
      ))}
    </div>
  );
}
