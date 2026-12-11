# Promozioni attivabili

Il modulo possiede contenuto editoriale, bozza/pubblicazione, ordine home e attivazioni delle offerte per sede. `createStorePromotionsService` usa il repository canonico; `registerStorePromotionRoutes` in `http.ts` registra le API sotto `/v1/pilot/stores/:id/offers`, i media `offer-images` e il workflow AI `offer-image-generation`. Il contratto pubblico è `StorePromotionsAdminApi` / `StorePromotionsClientApi` di `@pizzaos/domain`; coupon e fedeltà restano in `PromotionsApi`.

Le patch expected/value preservano campi indipendenti; l'ordine chiavi non crea false variazioni, gli array sono ordinati. Pubblicazione/sospensione usano revisioni e il riordino conserva la lista expected. Creazione e attivazione sono idempotenti per richiesta e proprietario. Il pubblicato non deriva dalla bozza durante l'editing.

L'offerta collega un prodotto o Menu/Box del catalogo, anche nascosto. L'attivazione esplicita copia condizioni e configurazione consentita, una unità per richiesta, sempre ripetibile e senza scadenza del beneficio nel carrello. Il servizio applica prezzo/sconto alla sola base; supplementi separati, poi i benefici preesistenti. `IndividualLine.promotionActivationId` non autorizza prezzi dal browser. La quotazione espone valori originari e beneficio nella riga `promotion`.

Le attivazioni sono legate all'account, oppure alla capability ospite HttpOnly già usata dal gruppo. Il trasporto individuale usa il digest soltanto come contesto server, senza salvarlo nel carrello. Il trasferimento associa l'attivazione al partecipante; un host può modificare le sue scelte consentite, ma non clonarla sul proprio contributo. La creazione dell'ordine canonico impegna l'attivazione atomicamente: cancellazione confermata prima dell'invio la libera alle condizioni originali, mentre l'ordine inviato la consuma anche in caso di rimborso successivo. Il recupero del tentativo non ripete gli effetti. Quote pagate rimangono snapshot.

L'aggiunta verifica le versioni pubbliche delle condizioni e del catalogo commerciale lette dal configuratore; una modifica richiede nuova verifica, senza acquisire precondizioni diverse in silenzio. Le modifiche alla sola bozza non cambiano la versione pubblica. Il recupero di una richiesta già confermata precede queste verifiche e funziona anche dopo sospensione o accesso dell'ospite con lo stesso browser.

Il catalogo corrente governa disponibilità e scorte; l'attivazione non prenota ingredienti. La pubblicazione menu espone un impatto autorevole e richiede il suo token se sospende offerte. Riferimenti invalidi vengono sospesi nel medesimo commit; le attivazioni confermate non vengono cancellate.

`GET /offers/schedule` restituisce le offerte attive, l'ora server e il solo istante della prossima transizione temporale di offerte pubblicate non sospese. Il client calcola un intervallo relativo all'ora server e rilegge alla scadenza con un timer singolo, senza polling, dipendenza dall'orologio del dispositivo o esposizione anticipata dei contenuti futuri. Le invalidazioni remote restano transazionali.

La generazione AI riusa il workflow menu con contesto privato `offer:`; i DTO esterni conservano l'ID promozione. Produce un media privato senza modificare la bozza. Immagini e provider appartengono al servizio, con scelta esplicita nell'admin prima dell'applicazione.

Il banner `kind: "category"` usa una categoria pubblica del menu come destinazione. L’editor salva `categoryId` con expected/value; pubblicazione, risoluzione e impatto del menu controllano il catalogo autorevole. `GET /offers/:promotionId/destination` distingue categoria e offerta pubblica e restituisce 404 per una destinazione indisponibile. Il contratto di attivazione continua ad applicarsi alle offerte acquistabili.

Il modello `monthly-award` si pubblica dall'admin e resta escluso da home, elenco, scadenze pubbliche e strumenti MCP. L'assegnazione Cliente del mese salva nella stessa transazione una copia privata con scadenza propria. L'account destinatario la legge con `GET /offers/awards` e la configura nel flusso ordinario di dettaglio. Associazione di sede, destinatario e attivazione unica fanno rispettare un solo acquisto. L'attivazione confermata si recupera anche dopo la scadenza, con le condizioni e l'eventuale carrello di gruppo originali. Le immagini del premio richiedono lo stesso account, salvo usi già pubblici o autorizzazione operatore.

Persistenza: entità `storeOffers` per sede e `offerActivations` per attivazione, caricate soltanto per sede e ID coinvolti. Risorse ordinate e ledger nel repository entity; invalidazioni admin `store/promotions` e client `public-store/catalog` nel medesimo commit. Nessuna nuova tabella o migrazione di dati commerciali, nessun seed automatico.

Verifiche locali: `src/store-promotions.contract.test.ts` e scenari browser dedicati. I test con provider iniettati non attestano generazioni, pagamenti o rilascio online.
