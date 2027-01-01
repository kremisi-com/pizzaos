# Operazioni, clienti e comunicazioni

[Checkout API](README.md)

## Orari, produzione e tempi di consegna

Le sedi configurano **Orari di servizio** e **Capacità della cucina** prima di riaprire gli ordini. Non convertire il vecchio limite in posti forno. Il contratto `orderSchedule.services` è revisionato per sede. Il server convalida intervalli, risorse e deroghe, ricalcola le proiezioni settimanali e autorizza la conferma in transazione.

Il checkout automatico usa `GOOGLE_ROUTES_API_KEY` se presente. `CHECKOUT_ROUTES_DAILY_ELEMENTS` vale 500 per impostazione iniziale, condivisi tra processi e sedi nel giorno di Roma. Zero disattiva le richieste del checkout. Ogni tentativo andata e ritorno costa due elementi di quota anche in caso di timeout. Nessuna quota aggiuntiva per la bacheca. OSRM è confinato al laboratorio.

Eseguire la migrazione prima della pubblicazione. Il reset del pilota conserva la quota e scarta i conteggi della domanda. La sessione opzionale `x-pizzaos-checkout-session` è un UUID v4 non autenticante. Il workflow `demandExpiryWorkflow` scade a 24 ore. Verifica gli esiti con HMAC e aggrega nella stessa scrittura che rimuove il dettaglio. Le scadenze arretrate sono incluse nel giro successivo. I dati non modificano mai i turni né le decisioni di vendita.

## Visualizzazione Operativa

`/v1/pilot/stores/:storeId/operational-board` restituisce il piano operatore. I suffissi `/settings`, `/orders/:orderId/work`, `/depart` e `/orders/:orderId/reschedule` gestiscono le transazioni di sede. Configurazione e lavorazioni sono conservate nelle entità canoniche esistenti. Il cambio di fascia aggiorna proiezioni di occupazione, orario cliente e outbox nella stessa transazione. [Flusso](../../.agents/product-definition/flows/operations-and-delivery.md#visualizzazione-operativa).

`GOOGLE_ROUTES_API_KEY` configura una chiave server per Compute Route Matrix. In assenza della chiave o di una tratta valida il servizio applica la velocità di riserva della sede e contrassegna la stima. [Documentazione del provider](https://developers.google.com/maps/documentation/routes/compute_route_matrix).

## Integrazioni piattaforma e verifica telefono

Il [registro delle integrazioni](src/platform-integrations/README.md) consente al superadmin controlli separati su Meta WhatsApp, Twilio SMS, Stripe ed email, con ambienti test/produzione distinti. La [verifica account SMS/WhatsApp](src/phone-verification/README.md) protegge numeri nuovi e modificati; migrazione legacy una sola volta, prove consumate atomicamente nel profilo/contatto. Applicare `pnpm migrate` prima del runtime. Configurazione e collaudo reale seguono il [flusso proprietario](../../.agents/product-definition/flows/platform-integrations.md).

## Profilo cliente, marketing e piani

La [richiesta recensione Google dopo ordine](src/customer-engagement/review-requests/README.md) è configurabile in Marketing tramite GET/PATCH `/v1/pilot/stores/:id/review-request`: interruttore e link HTTPS, expected/value e autorizzazione operatore nel commit. Al completamento effettivo, il repository autorevole registra atomicamente richiesta e Workflow per le 10 del giorno locale successivo, con consenso email e limite 180 giorni cliente/sede. Il provider è quello marketing esistente; nessun nuovo schema oltre alle tabelle engagement già previste da `pnpm migrate`. Verifiche locali e collaudo email/cloud restano distinti.

Owner server di [profilo account](src/customer-profile/README.md), [comunicazioni e campagne](src/customer-engagement/README.md) e [piani cliente](src/customer-memberships/README.md). [Regole correnti](../../.agents/product-definition/flows/customer-profile.md). Il runtime registra i contratti HTTP per profilo, preferenze, coupon, directory, campagne, compleanno e piani; il webhook Stripe verificato e i job durevoli riconciliano gli abbonamenti. Gli schemi profilo/audit/marketing e i relativi grant sono inclusi nella migrazione obbligatoria del rilascio; `pnpm migrate` resta disponibile per l'amministrazione esplicita. Nessuna migrazione automatica all'avvio HTTP.

Marketing usa `MARKETING_EMAIL_MODE=test` (default, allowlist `MARKETING_TEST_RECIPIENTS` vuota), oppure `test_open` solo in ambiente test, oppure `live` solo in produzione. SMTP e mittente sono `MARKETING_SMTP_URL` e `MARKETING_EMAIL_FROM`, indipendenti dalle email operative. `MARKETING_PUSH_ENABLED=true` riusa le credenziali VAPID già configurate e le iscrizioni/sessioni valide. Senza provider o destinatari abilitati non vengono dichiarati invii riusciti. WhatsApp rinviato. Piani Stripe usano la configurazione pagamento server esistente, distinta dal billing PizzaOS; i test locali non certificano la configurazione online.

## Promozioni attivabili

Le [promozioni editoriali](src/store-promotions/README.md) collegano prodotti e Menu/Box anche nascosti, con bozza/pubblicazione, attivazioni personali e condizioni economiche congelate. Le offerte precedono coupon/fedeltà nel prezzo canonico e mantengono gli extra separati. Pubblicazione menu e sospensione delle offerte coinvolte sono atomiche dopo anteprima autorevole; le immagini riusano deposito e workflow AI del menu. [Specifica corrente](../../.agents/design/2026-12-04-store-promotions/design.md).

L'anteprima di pubblicazione simula la bozza con gli extra correnti del Magazzino senza salvarla o pubblicarla. Una vecchia firma extra non impedisce la revisione visiva; permessi, revisione menu e validità del catalogo restano verificati. La pubblicazione diretta di una bozza non riallineata resta rifiutata. [Contratto indipendente](src/menu-publication-preview.contract.test.ts), [incremento](../../.agents/design/2026-12-05-menu-publication-preview/design.md).

## Automazioni coupon e orari promozionali

`customer-engagement` configura per sede recupero inattività, coupon abbinato alla recensione e orari per tipo. GET/PATCH `/v1/pilot/stores/:id/marketing-automations`, GET `/v1/pilot/stores/:id/marketing-automations/deliveries`; sessione operatore, precondizioni per campo e ruoli verificati nel commit. Scheduler e assegnazione idempotenti riusano le tabelle engagement e il repository canonico, senza nuove migrazioni. [Flusso proprietario](../../.agents/product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine), [verifiche](../../.agents/design/2026-12-04-marketing-automations/REVIEW.md). L'inattività usa solo date effettive del journal completamenti; nessuna retrodatazione da createdAt. Nessuna attivazione o invio remoto implicito.

## Notifiche push ordine

Il modulo `src/order-push` possiede iscrizioni Web Push e messaggi outbox canonici distinti. Il repository decorato è condiviso da ordine, rider e gruppo; registra solo nuove transizioni per iscrizioni già presenti. Il dispatcher `push` usa i job durevoli esistenti, invia fuori dal lock, con lease di 60 secondi, deadline assoluta HTTP di 15 secondi e massimo dieci tentativi con backoff fino a quindici minuti. Rispetta Retry-After limitato alla stessa finestra; 404/410 disattivano l’endpoint. I retry esterni restano at-least-once; il tag stabile aiuta il dispositivo a sostituire il duplicato dello stesso evento.

Le route autenticate sono `GET /v1/pilot/push?storeId=...&endpoint=...`, `POST /v1/pilot/push/subscriptions` con `{storeId,subscription}` e `POST /v1/pilot/push/unsubscribe` con `{storeId,endpoint}`. L’endpoint nel GET è facoltativo: `subscribed` si riferisce al solo browser/sessione corrente. Mutazioni richiedono la stessa origine verificata dal proxy; sui sottodomini la sede deve coincidere con quella assegnata. Demo, identità nel body e destinazioni push non ammesse vengono rifiutate. Gli endpoint sono limitati ai provider FCM, Mozilla, Apple e Windows su HTTPS, senza redirect.

La registrazione lega account, origine, sede ed hash della sessione Auth.js senza salvare token di autenticazione. Logout disattiva tutte le iscrizioni di quella sessione; ogni dispatch ricontrolla sul database che essa esista e non sia scaduta. Le notifiche degli ordini gruppo vanno all’organizzatore, usando i risultati aggregati dei rimborsi senza rivelare dati dei partecipanti. I payload includono solo stato, ordine e tag, senza contatti, indirizzi o note.

Abilitare esplicitamente `ORDER_PUSH_ENABLED=true` e configurare `ORDER_PUSH_VAPID_PUBLIC_KEY`, `ORDER_PUSH_VAPID_PRIVATE_KEY`, `ORDER_PUSH_VAPID_SUBJECT` (URL HTTPS o contatto mailto operativo). Generare una sola coppia VAPID per ambiente; mantenere privata la chiave segreta. Il client riceve solo la chiave pubblica dall’API. Assenza di abilitazione disattiva l’invito; configurazione abilitata ma incompleta/non valida impedisce l’avvio invece di promettere consegna. Nessun CMS o campo admin gestisce queste credenziali infrastrutturali.

Prima del rilascio applicare `pnpm --filter @pizzaos/checkout-api migrate`: la migrazione estende in modo additivo il vincolo dei tipi di job per includere `push`, senza eliminare code esistenti. Nessuna tabella aggiuntiva per iscrizioni o messaggi. Usare chiavi e origini dell’ambiente corretto e provare una push reale su dispositivi consentiti. L’implementazione e i test locali non attestano pubblicazione o consegna remota.

Verifica locale dedicata: `pnpm exec vitest run services/checkout-api/src/order-push.contract.test.ts services/checkout-api/src/order-push.http.test.ts services/checkout-api/src/order-push.auth.test.ts services/checkout-api/src/order-push.sender.test.ts --maxWorkers=2`; provider e sessioni sono iniettati, senza invii remoti.

## Conservazione dei dati dei clienti

Il workflow `retention.yml` usa il ruolo di migrazione già riservato a GitHub sul solo database del pilota. Esegue ogni giorno alle 03:37 UTC un lotto con `pnpm --filter @pizzaos/checkout-api exec tsx src/retention-command.ts --apply`. Per una lettura senza scritture sostituire l’ultimo argomento con `--preview`. Richiede `PIZZAOS_MIGRATION_DATABASE_URL`, `PIZZAOS_EXPECTED_DATABASE_HOST` e `PIZZAOS_EXPECTED_DATABASE_NAME`. Nessun parametro HTTP, Admin o MCP. Eseguire esclusivamente sullo schema migrato con writer a entità. I conteggi non contengono recapiti. Un errore dopo il commit può riguardare l’invio, eseguire una nuova simulazione e verificare lo stato prima di intervenire.

Per un’istanza individuale verificata, il gestore tecnico imposta insieme `RETENTION_USER_ID` e `RETENTION_EMAIL` in un ambiente riservato, prima in simulazione poi in applicazione. La richiesta non avvia altre pulizie. Se il risultato non è un singolo account, riesaminare identità, sessioni, ordini, ruoli, diritti e vincoli. Non forzare l’eliminazione. Per una sospensione serializzare la gestione in una transazione con SELECT FOR UPDATE su ordering_storage_control id 1, aggiornare customer_retention.held sulla singola identità verificata e confermare la riga prima del commit. Usare anche order_note_holds per la contestazione sul singolo ordine. La revoca segue gli stessi lock. Un vincolo non recupera dati già cancellati.

La chiusura per inattività richiede `PIZZAOS_SUPERADMIN_EMAILS` completa. Sul pilota solo SMTP di test con `OPERATIONAL_EMAIL_TEST_RECIPIENTS`, `OPERATIONAL_EMAIL_FROM` e `OPERATIONAL_SMTP_URL` nei segreti dell’ambiente. La configurazione è da completare prima dei primi avvisi. Nessun fallback verso destinatari reali. Se configurationMissing o uncertain sono positivi, verificare gli invii con l’identificativo warning_id e il fornitore. Solo dopo riconciliazione certa si può confermare l’istante di accettazione o liberare una prenotazione sicuramente non inviata, sotto lo stesso lock, a parità di utente e warning_id. Non anticipare mai la data. Il nuovo accesso invalida la prenotazione.

Lotti per esecuzione fino a 50 ordini e 50 gruppi, 100 messaggi per canale e 100 coupon. Monitorare gli arretrati e rieseguire in caso di saturazione. Le copie esterne, i log di piattaforma, la casella di assistenza e la bonifica dopo ripristino richiedono controlli distinti. Prima di riaprire un database ripristinato riconciliare sospensioni, richieste e cancellazioni con evidenze successive al backup.

La [procedura di backup e ripristino](../../scripts/pilot-backup/README.md) copre lo schema applicativo e i media. La prova tecnica distrugge il cluster isolato e non esegue azioni del cliente. Non sostituisce la riconciliazione post-ripristino.

La manutenzione giornaliera delle coordinate parte dal tredicesimo giorno dall’acquisizione. Rimuove anche quelle senza data, escludendo le sedi e proteggendo ordini e gruppi con consegne in corso. Controllare il conteggio coordinates e la successiva chiusura dei casi differiti. Gli avvisi di inattività del pilota usano solo il trasporto di test con mittente, SMTP e destinatari autorizzati. Non registrare un avviso riuscito se manca la consegna al trasporto. Proteggere gli account indicati in PIZZAOS_SUPERADMIN_EMAILS.
