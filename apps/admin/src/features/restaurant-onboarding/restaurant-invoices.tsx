import type { RestaurantInvoice } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { formatDate, formatMoney, invoiceStatuses } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

export function RestaurantInvoices({ invoices, pdfHref, onPay, selectedId, paidId }: {
  invoices: RestaurantInvoice[];
  pdfHref?: (invoiceId: string) => string;
  onPay?: (invoice: RestaurantInvoice, trigger: HTMLButtonElement) => void;
  selectedId?: string | null;
  paidId?: string | null;
}) {
  return <section className={styles.invoices}>
    <h3>{pdfHref ? "Fatture" : "Fatture Stripe"}</h3>
    {paidId && <p role="status">Pagamento della fattura confermato.</p>}
    {!invoices.length ? <p>Nessuna fattura disponibile.</p> : <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead><tr><th>Numero</th><th>Data</th><th>Stato</th><th>Importo</th><th>Documento</th></tr></thead>
        <tbody>{invoices.map(invoice => {
          const paid = invoice.id === paidId;
          const downloadable = pdfHref && (invoice.hasPdf ?? Boolean(invoice.number || invoice.url));
          const hosted = !pdfHref && invoice.url?.startsWith("https://") ? invoice.url : null;
          const payable = onPay && invoice.status === "open" && invoice.dueCents > 0 && !paid;
          return <tr key={invoice.id}>
            <th scope="row">{invoice.number ?? "—"}</th>
            <td>{formatDate((pdfHref && invoice.issuedAt) || invoice.createdAt)}</td>
            <td>{invoiceStatuses[paid ? "paid" : invoice.status] ?? "Stato non disponibile"}</td>
            <td>{formatMoney(invoice.totalCents)}</td>
            <td><div className={styles.invoiceActions}>
              {downloadable && <a href={pdfHref(invoice.id)} target="_blank" rel="noreferrer" download
                aria-label={invoice.number ? `Scarica PDF fattura ${invoice.number}` : undefined}>Scarica PDF</a>}
              {hosted && <a href={hosted} target="_blank" rel="noreferrer">Apri fattura{invoice.number ? ` ${invoice.number}` : ""}</a>}
              {payable && <Button type="button" variant="secondary" aria-expanded={selectedId === invoice.id}
                disabled={Boolean(selectedId)} onClick={event => onPay(invoice, event.currentTarget)}>Paga fattura</Button>}
              {!downloadable && !hosted && !payable && "—"}
            </div></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </section>;
}
