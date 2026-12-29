# Operational orders

Owns the admin order queue and detail views. The demo `OrdersDashboard` displays its supplied orders and reports status changes through its callback. `OperationalOrders` reuses the table and detail layout with persistent orders, actual contact and payment data, and the actions supported by the live service.

Admin composition owns the active store and the source of each dataset. Both views render their supplied orders and request changes through callbacks.

Nel dettaglio operativo, **Avvia consegna** richiede la scelta esplicita **Senza rider**. La partenza con rider spetta alla webapp rider. La composizione fornisce la lettura delle opzioni e le invalidazioni di ordini, consegne e accessi. La conferma usa il comando canonico e il dialogo riconcilia gli esiti incerti prima di consentire altre scritture. [Flusso e casi limite](../../../../../.agents/product-definition/flows/operations-and-delivery.md#scelta-del-rider-allavvio).

Run `pnpm --filter @pizzaos/admin test` for dashboard, detail, and shell integration coverage.

`OperationalOrders` include i gruppi visibili dal primo incasso nella stessa tabella degli ordini individuali, con ricerca, filtro stato e paginazione comuni. Prima dell'invio mostra creatore, stato «Ordine di gruppo ancora in corso», anticipi attualmente pagati e trattini per contatti/orario non disponibili. La selezione apre `OperationalGroupDetails` nella colonna destra (sotto la tabella sui viewport stretti), senza comandi cucina. La Dashboard generale mostra soltanto il conteggio Gruppi aperti e rimanda alla coda per i dettagli.

La cronologia usa `createdAt` decrescente; i gruppi storici senza data restano in fondo, ordinati per ID. Una chiave di selezione stabile segue il gruppo fino all'ordine canonico e impedisce duplicati anche con letture separate ricevute in ordine diverso. La composizione fornisce `GroupOperationsApi`, invalidazioni realtime per sede e azioni di rimborso. Dopo invio `OperationalGroupPayments` resta nel dettaglio canonico: quote, residuo contanti e rimborsi appartengono al servizio. Il rimborso torna sempre al finanziatore effettivo e non riscrive la comanda inviata. [Regole correnti](../../../../../.agents/product-definition/flows/group-ordering.md).

Copertura della tabella unificata: `src/test/operational-orders-queue.test.tsx`, `src/test/shared-group-orders.test.tsx` e `pnpm exec playwright test --config playwright.group-orders-queue.config.ts` dalla root (servizio isolato 3854, admin 3852, build `.next-group-queue-e2e`).

I dettagli di Box/Menu leggono prodotti e quantità dallo snapshot della composizione; prodotti diversi dello stesso gruppo restano righe distinte e le variazioni si moltiplicano per le unità scelte. Gli aggiornamenti del catalogo non riscrivono la comanda.

Il rimborso della singola quota richiede conferma in un modal con importo; Annulla ed Escape non avviano operazioni. Una revisione cambiata invalida il modal. Regole ed evidenze nel [flusso gruppo](../../../../../.agents/product-definition/flows/group-ordering.md).

**Visualizzazione Operativa** usa le comande confermate, i filtri di reparto e gli orari del piano autorevole. Regole, conferme di reparto e cambi orario passano dal contratto pubblico del servizio attraverso la composizione. La tabella Ordini resta l'accesso amministrativo allo storico e al dettaglio. [Flusso e casi limite](../../../../../.agents/product-definition/flows/operations-and-delivery.md#visualizzazione-operativa). Verifica browser isolata dalla radice con `pnpm exec playwright test --config playwright.operational-board.config.ts`.

## Visualizzazione Operativa

Solo nelle schede della bacheca, `OrderCard` omette il destinatario dalle note delle righe originali di gruppo. Il dettaglio usa la nota completa.

`OrderAudio` osserva le comande del piano prima dei filtri e usa Web Audio per avvisare una volta per nuovo ID. Il controllo accanto all'orologio conserva il silenzioso per sede nel browser. Il primo piano è silenzioso anche al rientro nella vista.

L’[Onboarding manuale](../../../../../.agents/product-definition/flows/restaurant-onboarding.md#onboarding-manuale-nel-profilo) presenta lo stesso `OperationalRules` nel Profilo della sede. Le quattro schede condividono la bozza. `RulePanel` permette di confermare localmente o annullare una singola modifica. La configurazione guidata accompagna il gestore nelle stesse schede. Restano invariati bozza, salvataggio esplicito, controlli di conflitto e contratto operativo.

Da **Ordini** si apre la vista della sede, con la fascia di ritorno e i filtri di reparto. La composizione legge il piano canonico, riceve invalidazioni Neon e riconcilia gli esiti incerti prima di altre azioni. La vista conferma avanzamento e cambi di fascia tramite `OperationalBoardApi`. Regole usa un salvataggio esplicito, con valori attesi per campo e protezione della bozza su uscita.

Comandi e dati autorevoli appartengono al servizio. Il dettaglio Ordini indirizza alla vista le lavorazioni gestite per reparto. [Flusso operativo](../../../../../.agents/product-definition/flows/operations-and-delivery.md) · [Contratto](../../../../../.agents/design/2026-12-11-visualizzazione-operativa/board/CONTRACT_DESIGN.md).

## Ordini inseriti dal personale

Ordini e Visualizzazione Operativa iniettano lo stesso compositore. La bacheca limita la scelta a oggi nel fuso sede. Il preventivo non impegna capacità. Il salvataggio richiede una nuova conferma in presenza di sovraccarico o lavorazioni avviate. Durante una modifica la revisione resta quella di apertura, anche se la coda viene aggiornata. I gruppi consentono solo note e orario. Alla modifica di un numero vengono scartati i dati recuperati tramite il precedente. Un esito incerto richiede una rilettura per sede e chiave prima di riprovare la stessa richiesta.

Verifiche locali in `src/test/order-composer.test.tsx`, compresa la composizione reale della bacheca con trasporto HTTP simulato.

Il [dettaglio per la cassa](../../../../../.agents/product-definition/flows/t016-operazioni.md) presenta i dati della vendita, anticipi e rimborsi. La pizzeria emette nel proprio sistema.
