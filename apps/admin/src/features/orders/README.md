# Operational orders

Owns the admin order queue and detail views. The demo `OrdersDashboard` displays its supplied orders and reports status changes through its callback. `OperationalOrders` reuses the table and detail layout with persistent orders, actual contact and payment data, and the actions supported by the live service.

Admin composition owns the active store and the source of each dataset. Both views render their supplied orders and request changes through callbacks.

Run `pnpm --filter @pizzaos/admin test` for dashboard, detail, and shell integration coverage.

`OperationalGroupOrders` mostra i gruppi al primo incasso con «Ordine di gruppo ancora in corso», senza comandi cucina. La composizione fornisce `GroupOperationsApi`, polling revisionato per sede e azioni di rimborso. Dopo invio `OperationalGroupPayments` resta nel dettaglio canonico: quote, residuo contanti e rimborsi appartengono al servizio. Il rimborso torna sempre al finanziatore effettivo e non riscrive la comanda inviata. [Regole correnti](../../../../../.agents/product-definition/flows/group-ordering.md).

I dettagli di Box/Menu leggono prodotti e quantità dallo snapshot della composizione; prodotti diversi dello stesso gruppo restano righe distinte e le variazioni si moltiplicano per le unità scelte. Gli aggiornamenti del catalogo non riscrivono la comanda.

Il rimborso della singola quota richiede conferma in un modal con importo; Annulla ed Escape non avviano operazioni. Una revisione cambiata invalida il modal. Regole ed evidenze nel [flusso gruppo](../../../../../.agents/product-definition/flows/group-ordering.md).
