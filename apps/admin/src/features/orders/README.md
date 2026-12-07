# Operational orders

Owns the admin order queue and detail views. The demo `OrdersDashboard` displays its supplied orders and reports status changes through its callback. `OperationalOrders` reuses the table and detail layout with persistent orders, actual contact and payment data, and the actions supported by the live service.

Admin composition owns the active store and the source of each dataset. Both views render their supplied orders and request changes through callbacks.

Nel dettaglio operativo, **Avvia consegna** apre una scelta singola per l'ordine pronto. La composizione fornisce la lettura delle opzioni e le invalidazioni di ordini, consegne e accessi. La conferma usa il comando canonico e il dialogo riconcilia gli esiti incerti prima di consentire altre scritture. [Flusso e casi limite](../../../../../.agents/product-definition/flows/operations-and-delivery.md#scelta-del-rider-allavvio).

Run `pnpm --filter @pizzaos/admin test` for dashboard, detail, and shell integration coverage.

`OperationalOrders` include i gruppi visibili dal primo incasso nella stessa tabella degli ordini individuali, con ricerca, filtro stato e paginazione comuni. Prima dell'invio mostra creatore, stato «Ordine di gruppo ancora in corso», anticipi attualmente pagati e trattini per contatti/orario non disponibili. La selezione apre `OperationalGroupDetails` nella colonna destra (sotto la tabella sui viewport stretti), senza comandi cucina. La Dashboard generale mostra soltanto il conteggio Gruppi aperti e rimanda alla coda per i dettagli.

La cronologia usa `createdAt` decrescente; i gruppi storici senza data restano in fondo, ordinati per ID. Una chiave di selezione stabile segue il gruppo fino all'ordine canonico e impedisce duplicati anche con letture separate ricevute in ordine diverso. La composizione fornisce `GroupOperationsApi`, invalidazioni realtime per sede e azioni di rimborso. Dopo invio `OperationalGroupPayments` resta nel dettaglio canonico: quote, residuo contanti e rimborsi appartengono al servizio. Il rimborso torna sempre al finanziatore effettivo e non riscrive la comanda inviata. [Regole correnti](../../../../../.agents/product-definition/flows/group-ordering.md).

Copertura della tabella unificata: `src/test/operational-orders-queue.test.tsx`, `src/test/shared-group-orders.test.tsx` e `pnpm exec playwright test --config playwright.group-orders-queue.config.ts` dalla root (servizio isolato 3854, admin 3852, build `.next-group-queue-e2e`).

I dettagli di Box/Menu leggono prodotti e quantità dallo snapshot della composizione; prodotti diversi dello stesso gruppo restano righe distinte e le variazioni si moltiplicano per le unità scelte. Gli aggiornamenti del catalogo non riscrivono la comanda.

Il rimborso della singola quota richiede conferma in un modal con importo; Annulla ed Escape non avviano operazioni. Una revisione cambiata invalida il modal. Regole ed evidenze nel [flusso gruppo](../../../../../.agents/product-definition/flows/group-ordering.md).
