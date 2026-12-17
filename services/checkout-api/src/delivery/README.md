# Pilot delivery operations

Owns rider-only memberships, manual assignments, failure reports, minimized rider views, and the transaction-local rider progress guard. Operator memberships remain in the canonical ordering service and are never created by a rider invitation.

`createDeliveryService` uses the existing `OrderingRepository`; its optional `delivery` state is persisted with canonical orders. The `progress` gateway must use the actual rider identity and recheck `isRiderProgressAllowed` within the same transaction that applies dispatch/completion. The canonical service retains responsibility for stock, cash settlement, and all cancellation/refund behavior.

Il gestore assegna con PUT /v1/pilot/orders/:id/assignment fornendo riderId ed expectedRevision. L’azione dispatch del gestore accetta soltanto riderId nullo e assegnazione attesa. Il servizio mantiene distinta la simulazione MCP isolata del rider di prova.

Il carico si legge da GET /v1/pilot/rider/stores/:storeId/load. POST sulla stessa base con suffisso depart richiede expectedVersion, requestId e orderIds ordinati. Il comando availability verifica riderId, expectedVersion ed expectedTrip anche quando nulli per la prima modifica. Solo il rider interessato o un gestore della sede può cambiare la disponibilità o confermare il rientro. [Contratto](../../../../.agents/design/2026-12-17-rider-auto/design.md).

Le selezioni dello storage per entità possono materializzare soltanto una parte di `delivery`: ogni scrittura inizializza separatamente le mappe mancanti di rider, assegnazioni e problemi, preservando quelle già lette. Il test PostgreSQL `../review-request.postgres.test.ts` percorre invito, assegnazione, partenza e completamento reali, verificando che soltanto il completamento canonico programmi la richiesta recensione. Lo stesso test copre l'ordine di gruppo con quota anticipata: l'email riguarda esclusivamente l'organizzatore.

The service must be exposed through dedicated authenticated rider endpoints. Those endpoints return `RiderDelivery`, never `IndividualOrder`. Generic operator/customer routes must not gain rider access as a side effect of the progress guard.

`RiderDelivery.storeLocation` proietta latitudine e longitudine della sede canonica già letta per l'ordine assegnato. Il client rider usa il campo come origine quando il GPS del dispositivo non è disponibile. `slotStartsAt` e l'eventuale `slotEndsAt` sono gli istanti salvati nella quote dell'ordine. La proiezione conserva le fasce promesse dopo modifiche al calendario della sede. La lista HTTP resta ordinata per fascia e ID come base stabile.

La condivisione usa ingressi rider dedicati e `GET /v1/pilot/orders/:id/tracking` per l'acquirente. Un'unica riga per account conserva la tappa, la versione, la sessione Auth.js e il punto più recente. Scrittura e revoca ricontrollano i dati operativi e aggiornano le revisioni nello stesso commit. La posizione scade per la lettura dopo 45 secondi e viene rimossa dalla riga alla chiusura o al cambio della condivisione. Lo schema è installato da `migrate`. [Contratto HTTP](../../../../.agents/design/2026-12-07-live-delivery/tracking/CONTRACT_DESIGN.md)

Current behavior: [operations and deliveries](../../../../.agents/product-definition/flows/operations-and-delivery.md). Historical design and integration checklist: [rider SDD](../../../../.agents/design/2026-11-05-rider-deliveries/design.md).

From the repository root, run `pnpm exec vitest run services/checkout-api/src/delivery/delivery-service.test.ts`, then checkout-api typecheck/build and integration checks after runtime wiring is complete.

## Incasso delle comande inserite dal personale

Per una comanda manuale ancora da incassare il rider assegnato riceve `collectionRevision` e la cifra dovuta. Su `POST /v1/pilot/rider/deliveries/:id/complete` invia `collection` con `method` scelto fra `cash` ed `external` e `expectedRevision` uguale alla revisione mostrata. Il completamento operatore usa lo stesso campo. L'assegnazione e la revisione vengono verificate nella transazione di completamento. Una comanda già incassata o un ordine online rifiutano un nuovo incasso. L'elettronico esterno è una registrazione senza chiamate a Stripe, anche in annullamento. Per annullare una comanda con importo esterno già incassato la sede restituisce l'intero importo e conferma via `cancel.externalReturn` con `confirmed: true`, `expectedRevision` e `amountCents` dell’intero totale corrente. Il servizio conserva operatore, importo e istante nella transazione di annullamento. Un retry identico recupera l’esito e una conferma superata è respinta.
