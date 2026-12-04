import { PIZZA_EXTRA_OFFERS } from "@pizzaos/domain";
import type { MenuDraft, PizzaComponent, SandwichBread } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useId, useRef } from "react";
import type { ReactNode } from "react";
import styles from "./operational-catalog.module.css";

const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

function SummaryDialog({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  return <>
    <Button type="button" variant="secondary" aria-haspopup="dialog"
      onClick={event => { trigger.current = event.currentTarget; dialog.current?.showModal(); }}>{title}</Button>
    <dialog ref={dialog} className={styles.publishDialog} aria-labelledby={titleId}
      onClose={() => trigger.current?.focus()}>
      <div className={styles.stack}>
        <h2 id={titleId}>{title}</h2>
        {children}
        <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>Chiudi</Button>
      </div>
    </dialog>
  </>;
}

function ComponentSummary({ title, items, standardId }: {
  title: string; items: readonly (PizzaComponent | SandwichBread)[]; standardId?: string;
}) {
  const standard = items.find(item => item.id === standardId);
  return items.length > 0 && <section aria-label={title}>
    <h3>{title}</h3>
    <ul className={styles.summaryList}>{items.map(item => <li key={item.id}>
      <strong>{item.name}</strong>
      {item.id === standardId && <span> · Standard</span>}
      <span> · {money.format((item.priceCents - (standard?.priceCents ?? 0)) / 100)}</span>
      {!item.available && <span> · Non disponibile</span>}
      {item.description && <p className={styles.small}>{item.description}</p>}
    </li>)}</ul>
  </section>;
}

export function MenuPreviewSettings({ menu }: { menu: MenuDraft }) {
  const pizza = menu.pizzaCatalog;
  const bread = menu.sandwichBreadCatalog;
  const reference = pizza?.tastes[0] ?? pizza?.formulas[0];
  const doughId = pizza?.defaults?.doughId ?? reference?.standardDoughId;
  const formatId = pizza?.defaults?.formatId ?? reference?.standardFormatId;
  const breads = bread?.mode === "dedicated" ? bread.breads : bread?.mode === "pizza" ? pizza?.doughs ?? [] : [];
  return <div className={styles.previewHeader}>
    <h3>{menu.name}</h3>
    <div className={styles.previewSettings}>
      {pizza && (pizza.doughs.length > 0 || pizza.formats.length > 0) && <SummaryDialog title="Impasti e Formati">
        <ComponentSummary title="Impasti" items={pizza.doughs} standardId={doughId} />
        <ComponentSummary title="Formati" items={pizza.formats} standardId={formatId} />
      </SummaryDialog>}
      {breads.length > 0 && <SummaryDialog title="Pane e impasti dei panini">
        <ComponentSummary title={bread?.mode === "pizza" ? "Impasti" : "Tipi di pane dedicati"}
          items={breads} standardId={bread?.mode === "pizza" ? doughId : bread?.standardBreadId} />
      </SummaryDialog>}
      {pizza && pizza.customEnabled !== false && pizza.formulas.length > 0 && <SummaryDialog title="Pizza custom">
        {pizza.formulas.map(formula => {
          const offer = formula.extraOffer ?? (formula.offer ? PIZZA_EXTRA_OFFERS[formula.offer] : undefined);
          return <section key={formula.id} aria-label={formula.name}>
            <h3>{formula.name}</h3>
            <p>{money.format(formula.priceCents / 100)}{!formula.available && " · Non disponibile"}</p>
            {formula.description && <p>{formula.description}</p>}
            {offer && <p>{offer.percent}% di sconto sui {offer.quota} extra più costosi. Gli altri extra restano a prezzo pieno. Il prezzo base non viene scontato.</p>}
          </section>;
        })}
      </SummaryDialog>}
    </div>
  </div>;
}
