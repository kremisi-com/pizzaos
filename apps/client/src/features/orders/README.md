# Customer orders

Lo storico iniziale attende sessione e una lettura autorevole prima dell’header. Una lettura nuova accettata conclude il bootstrap anche se una precedente è ancora sospesa; versioni e account continuano a proteggere dati tardivi. Il layout possiede la presentazione della pizza; le riletture successive conservano dati e note.

Nel percorso operativo l'aggiunta non usa più il selettore inline: la composizione apre il carrello in modalità modifica dell'ordine, conservando quello standard. Il recupero di un'aggiunta in verifica resta raggiungibile anche se l'ordine non ammette più nuove righe. [Flusso e casi limite](../../../../../.agents/product-definition/flows/customer-ordering-and-payment.md#modifica-ordine-nel-carrello).

Owns customer order presentation. `OperationalOrdersScreen`, exported from `index.ts`, renders the authenticated customer's persistent history and active orders from `IndividualApi`: purchased snapshots, delivery/pickup timeline, payment/refund states, notes, cancellation and payment reconciliation. It never advances an order locally. Composition supplies draft reorder and the existing additions capability; features do not import composition internals.

`/ordina/ordini` riusa l'intestazione e lo storico compatto del POC. La pagina gestisce gli stati ospite, caricamento, insieme vuoto, errore temporaneo e sessione scaduta. L'aggiornamento conserva le note in modifica e l'ultima lettura riuscita. Le generazioni delle richieste scartano le risposte superate.

Il dettaglio aperto di un ordine in consegna usa `CustomerDeliveryTrackingApi` e la revisione `delivery-tracking`. Carica Google Maps e Routes al primo punto valido, aggiorna il marker senza ricaricare gli ordini e rimuove mappa e stima alla scadenza del punto. Il percorso usa il profilo auto per auto e scooter e il profilo bici per bici. Un errore Routes lascia visibili i marker. [Flusso cliente](../../../../../.agents/product-definition/flows/customer-ordering-and-payment.md#posizione-del-rider-e-arrivo-stimato)

L'aggiornamento manuale usa una piccola icona secondary a destra di «Storico», con nome accessibile «Aggiorna ordini». La stessa icona ruota durante le riletture automatiche e manuali: completa almeno un giro, continua finché tutte le letture sono terminate e si ferma anche dopo errori. Durante l'aggiornamento o un comando il pulsante è disabilitato; con movimento ridotto l'indicatore conserva lo stato accessibile senza rotazione. Snapshot dell’incremento verificato localmente con lint, typecheck, 532 test client, build di produzione e quattro scenari Playwright sulla build isolata; nessuna nuova verifica online.

Le schede operative mostrano data e ora di creazione al posto del codice, nel formato `2 dicembre 2026 - 16:43` e nel fuso già previsto dalla sede. La data non si ripete sotto i prodotti. Il codice completo compare nei dettagli sotto «Codice Ordine:».

Con «posizione rider simulata» attivo dal Profilo, il dettaglio indica la modalità e simula nel browser lo spostamento dalla sede alla destinazione in due minuti. Alla riapertura del dettaglio il movimento riparte. La simulazione usa soltanto ordini reali a domicilio in consegna, senza leggere il GPS del rider o pubblicare punti nel servizio. [Prova browser](../../../../../tests/e2e/delivery-tracking.spec.ts)

The separate demo `OrdersScreen` continues to use local orders, notifications, deterministic progression, simulated tracking and feedback. `orders-model` belongs to that demo; it is not used by the persistent screen.

Run `pnpm --filter @pizzaos/client test` for model, demo and persistent screen coverage. Browser acceptance: `pnpm exec playwright test --config playwright.customer-orders.config.ts` from the repository root.

La composizione può fornire `OrderPushApi` per riprendere l’attivazione delle [push operative](../order-push/README.md) su iPhone/iPad dopo aggiunta alla Home. Il recupero è proposto solo nell’app standalone per un ordine inviato e ancora in corso; non costituisce un centro notifiche.

Nello storico operativo lo stato compare nella colonna destra sotto il totale. «Riordina» è un pulsante solo testo, senza bordo e in colore secondary della sede, allineato a destra sulla stessa riga di «Vedi dettagli». Aprire i dettagli non sposta il riordino sotto il contenuto; focus da tastiera e blocchi durante comandi o pagamenti irrisolti restano disponibili.

Nel dettaglio operativo, «Aggiorna note» e «Aggiungi prodotti» condividono una riga a larghezza piena; la singola azione disponibile si estende sulla riga. «Annulla ordine» occupa la riga successiva con il bordo rosso semantico, indipendente dalla palette della sede.

Il dettaglio operativo di una consegna completata monta la mancia all'apertura e usa `CustomerTipApi`. La selezione e Stripe Elements appartengono alla mancia. Reload e riconciliazione usano il tentativo dell'ordine. [Flusso cliente](../../../../../.agents/product-definition/flows/customer-ordering-and-payment.md#mancia-dopo-la-consegna).

«Aggiungi prodotti» resta disponibile nello stato `accepted` incluso e scompare all’avvio della preparazione; l’annullamento cliente conserva il limite precedente all’accettazione.
