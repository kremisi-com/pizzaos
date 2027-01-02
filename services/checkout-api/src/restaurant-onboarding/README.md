# Onboarding e canone PizzaOS

## Esecuzione autonoma

GET e POST /platform/agents/execution solo pilota e SuperAdmin abilitato.
Il contratto ExecutionChange richiede operation UUID ed expected della politica
o della singola task con scope. Nessun aggiornamento parziale implicito.
Il servizio verifica classificazione, criterio, dipendenze e revisione del
consenso. Un incarico sconosciuto o modificato richiede verifica umana.
Per una task mista il publisher riceve solo il criterio locale in lettura.
L’esito dell’agente non modifica lo stato del foglio.
Per T017, T052 e T055 preparationOnly distingue il lavoro autonomo locale
dopo la conferma umana. waiting misura l'attesa per la sola preparazione.
Il publisher riceve la proiezione senza i prerequisiti di chiusura, che
restano nel rapporto e nella verifica ricorsiva delle attività a valle.
T016 conserva il vincolo T001. I criteri approvati fanno parte dello scope.
Solo agents_execution sul MCP del publisher riceve le attestazioni di esecuzione.
Il controllo /v1/pilot/execution/check risponde solo 204 o rifiuto per ID, PR
e SHA. Un conflitto impone di rileggere il registro immutabile.
[Contratto](../../../../.agents/design/2026-12-28-coordinator-execution/design.md).

Lo stesso registro immutabile conserva Vision, quote e decisioni del lettore
designato. Il publisher può proporre revisioni, rivalutare e registrare esiti,
senza usare i comandi riservati all’operatore. I permessi per categoria sono
controllati anche sulla patch della PR. [Contratto](../../../../.agents/design/2026-12-28-vision-roadmap/design.md).

## PC Andrea

GET e POST /platform/agents/power sul solo pilota controllano il programma
riservato al superadmin abilitato. Il publisher esistente usa agents_power
per comunicare il contatto e leggere lo stato. Contratto, permessi, orari
e recupero nel [disegno](../../../../.agents/design/2026-12-28-pc-power/design.md).
La riga pizzaos_agent_power è conservata con gli altri dati degli agenti.

## Rapporti degli agenti

GET /v1/pilot/restaurant-onboarding/platform/agents restituisce AgentReport[]
in ordine temporale decrescente senza cache. Il permesso canReadAgents della
panoramica serve solo alla navigazione. Ogni richiesta richiede superadmin
e corrispondenza del lettore unico con ID ed email della sessione.
GET /platform/agents/run e POST della stessa risorsa con expectedId esplicito
(UUID osservato oppure null) restituiscono { run } con l'ultimo stato.
Nuova richiesta solo se il precedente è terminato e coincide con la base.
A esito incerto rileggere. Il processo applicativo può solo leggere i grant,
aggiungere rapporti e aggiornare la coda. Il [contratto del coordinatore](../../../../.agents/design/2026-12-20-daily-coordinator/design.md)
descrive precondizioni, scadenze e strumenti privati del pilota.
Il reset dei dati operativi preserva rapporti e lettore.

Su /mcp/agents del solo pilota il publisher autorizzato legge versione e
incarichi con agents_roadmap_read. agents_roadmap_sync riceve expected,
modifiedAt UTC con millisecondi e tasks completi nell'ordine del foglio.
L'API verifica i permessi, la versione dell'intero rapporto e gli ID sotto
lo stesso lock di claim e finish. Non sono ammesse eliminazioni, campi null
o sovrascritture di assegnazioni. Una fotografia identica è confermata
senza duplicare il rapporto. Una diversa diventa un unico rapporto, a parità di
analisi e revisione Git. Su busy, conflict o invalid fermarsi. Dopo perdita
della risposta rileggere senza sostituire la versione attesa.
La tabella append-only pizzaos_agent_roadmap_versions registra le versioni
verificate del foglio anche a contenuti invariati, nella stessa transazione.
Il reset le conserva. Il ruolo applicativo può solo leggerle e inserirle.
Vedere [T076](../../../../.agents/design/2026-12-24-roadmap/design.md).

Acquisizione manuale riservata al proprietario del database nel solo ambiente
concordato. Validare il contenuto con reportContent, escludere dati personali
e segreti. In una transazione verificare account univoco e lettore atteso,
inserire il primo grant solo se assente e un rapporto completo con istante UTC
univoco. Nessuna sovrascrittura. In caso di conflitto o esito incerto verificare
grant, istante e uguaglianza JSONB prima di ogni tentativo. Conservare l'ordine
delle attività. La revoca del grant impedisce la lettura anche dello storico.
[Requisiti e recupero](../../../../.agents/design/2026-12-20-agents/design.md).

## Invito Stripe

Dal dettaglio sede il superadmin può invitare il titolare registrato per un conto da collegare, completare o ripristinare. La richiesta POST `/stores/:id/connect/invite` accetta solo `expectedRevision` dall'ultima lettura della piattaforma. La revisione dipende dalla sede, dal titolare, dal recapito, dallo stato Stripe e dall'ultimo tentativo. Il servizio blocca la registrazione e riserva una sola spedizione per revisione. Applica la policy di Email operative anche in sandbox. L'indirizzo deve essere consentito nel pannello. Nessun parametro del link conferisce accesso.

Il dettaglio mostra l'ultima ricevuta del titolare separatamente dallo stato Connect. `sent` indica accettazione SMTP. Per `failed` verificare configurazione, destinatari ammessi e disponibilità del server prima di un nuovo clic. Se manca la risposta HTTP, aggiornare il dettaglio. Con `uncertain` non reinviare. Usare il Message-ID `<connect-{attemptId}@pizzaos.app>` della ricevuta per verificare l'accettazione nei registri del provider. In assenza di conferma mantenere il blocco e coinvolgere l'assistenza. Il pannello non sblocca automaticamente gli esiti incerti. Il titolare può comunque aprire Integrazioni direttamente.

Questo modulo gestisce registrazione, pagamenti Stripe Billing, titolarità, Stripe Connect e pubblicazione. I DTO sono esposti da `@pizzaos/domain`. Le API sono sotto `/v1/pilot/restaurant-onboarding` e usano sessione Auth.js e il proxy admin. [Flusso di prodotto](../../../../.agents/product-definition/flows/restaurant-onboarding.md).

## Prove e incassi

Il listino pubblicato determina piano e durata di ogni nuova prova. La richiesta autenticata POST `/registration/trial` riserva indirizzo normalizzato e identificativo, salva prezzi e attribuzione nella stessa transazione e riprende il provisioning idempotente se interrotto. Una sede ha scadenza e permessi indipendenti. Il campo `paid_initial` resta falso durante la prova. Disponibilità economica e requisiti di pubblicazione controllano separatamente prova, canone, conto e catalogo.

Le azioni POST `/stores/:id/commercial` richiedono revisione attesa. Titolare per piano e disdetta sul bonifico. Super admin per proroga, prezzo e conferma incasso. La ricevuta del bonifico registra l’incasso interno senza emettere un documento fiscale Stripe. Un’azione concorrente perde il confronto di revisione. Rileggere stato, periodo e documenti prima di riprovare con una nuova conferma. La transizione alla carta passa da POST `/stores/:id/commercial/checkout` alla fine della prova e conserva il prezzo della sede. La creazione del cliente Stripe impedisce il bonifico concorrente anche in caso di esito incerto. Solo il webhook applica la prima fattura saldata. Per i limiti di copertura vedere il flusso di prodotto.

## Produzione e pubblicazione

Solo il target produzione consulta l’elenco delle demo autorizzate e ammette il trasferimento tramite adattatore. L’ambiente delle sedi locali appartiene al runtime. Sandbox rifiuta la registrazione e il suo checkout. In produzione prova, Grow diretto e conversione condividono la riserva per indirizzo. [Vincoli e stato dell’attivazione](../../../../.agents/product-definition/flows/restaurant-onboarding.md#conversione-demo-commerciale).

La registrazione pubblica usa la prova del listino. Per Grow diretto il titolare autenticato usa PUT `/registration` e POST `/registration/checkout` nel percorso assistito. È prevista una registrazione diretta per titolare. Il webhook del primo pagamento confermato abilita il provisioning. La conversione demo gestisce separatamente i dati da trasferire. Nessun pagamento simulato in produzione.

POST `/stores/:id/publish` è riservato al super admin. La prima pubblicazione assegna il sottodominio e sospende gli ordini nella stessa transazione. Sono necessari sede predisposta, prova o canone ancora attivo senza insoluto e autorizzazione economica non scaduta, dominio, indirizzo e menu visibile. La prima pubblicazione richiede sia `period_ends_at` sia `billing_allowed_until` nel futuro. Solo una sede già pubblicata può continuare a operare in tolleranza. I contanti sono ammessi per omissione. Se `cashAllowed` è falso serve Connect pronto con identificativo di conto. Il checkout applica anche i vincoli del cliente e dell'ordine. Dopo un esito incerto rileggere il dettaglio. Ripetere il nome già assegnato conserva l'eventuale apertura successiva. Un altro nome genera conflitto.

### Trasferimento commerciale predisposto

`commercialTransferAdapter` implementa la porta `transfers` in Produzione.
`sandboxExporter` possiede l’esportazione. Entrambi sono scollegati. Nessun
client riceve chiavi o credenziali tra ambienti. La configurazione fidata
fornisce per ogni lato chiave privata Ed25519, chiave pubblica dell’altro lato,
revisione T024 verificata e SuperAdmin. Le autorizzazioni associano la demo
a ID ed email verificati locali. In Produzione servono anche i dati di
registrazione, con nome e indirizzo coerenti. Il trasporto privato deve usare TLS,
non inoltrare cookie e non registrare i corpi. Le richieste firmate hanno una
sfida distinta e una finestra di 20 secondi. Il manifesto include le impronte
dei file. Solo la conferma richiede i byte in lotti di massimo quattro immagini.

La migrazione separa le righe `transferred` dall’unicità di Grow diretto,
conservando il vincolo di indirizzo. La tabella `pizzaos_demo_transfer_receipts`
ammette sola lettura e inserimento per il ruolo applicativo. Il reset del
pilota conserva il registro. Dopo risposta incerta usare status con lo stesso
UUID prima di riprovare. Riferimenti nel [contratto](../../../../.agents/design/2026-12-19-demo-conversion/design.md)
e nelle [prove PostgreSQL](demo-transfer-adapter.postgres.test.ts).

## Apertura in contanti

PATCH `/stores/:id/cash-orders` è riservato al SuperAdmin della Produzione pubblica
quando Stripe è disattivato o la sede è senza Connect operativo. Il controllo
di Connect avviene anche sotto lock. Input obbligatorio con enabled booleano ed expectedRevision del
campo cashOrders nel dettaglio o nell'elenco della piattaforma. Nessun campo
aggiuntivo o nullo. La risposta restituisce enabled e revision. Il permesso
è privato della sede. La prima abilitazione e la revoca aggiornano anche
acceptingOrders nella stessa transazione. Una ripetizione a parità di stato
e revisione preserva la pausa del gestore. Rileggere dopo conflitto o errore
incerto. [Contratto](../../../../.agents/design/2027-01-02-cash-superadmin/design.md).

## Configurazione sandbox

1. Applicare la migrazione PostgreSQL della release prima di avviare API e worker. Con `PIZZAOS_ENVIRONMENT=test`, impostare `PIZZAOS_ONBOARDING_ORIGIN` sull'origine HTTPS esatta già ammessa da `PIZZAOS_ALLOWED_ORIGINS`. L'app admin usa la stessa origine.
2. In Stripe test configurare il prezzo mensile ricorrente Grow in EUR a 99 € e impostare `PIZZAOS_GROW_STRIPE_PRICE_ID`. Impostare `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` nell’admin e ricostruire l’app usando la chiave pubblicabile dello stesso account test di `STRIPE_SECRET_KEY` del servizio. Abilitare in Stripe Billing l'email per carta rifiutata. [Configurazione delle email Stripe](https://docs.stripe.com/billing/revenue-recovery/customer-emails#failed-payment-notifications)
3. Abilitare Connect e impostare il client ID test in `PIZZAOS_STRIPE_CONNECT_CLIENT_ID`. Registrare la redirect URI esatta `<origine-admin>/api/pilot/v1/pilot/restaurant-onboarding/connect/callback` per l'OAuth dei conti esistenti. Il conto nuovo usa Account Links, dashboard Stripe completa e richiesta congiunta di `card_payments` e `transfers`, obbligatoria per il conto italiano. La richiesta non avvia trasferimenti di fondi. Solo in test, prima del link, Checkout API richiede anche `satispay_payments` tramite POST alla capacità del nuovo conto. La chiamata separata mantiene stabile la richiesta idempotente di creazione e permette di proseguire con le carte se Stripe rifiuta Satispay. L'SDK Acacia accetta l'identificatore nel percorso. Verificare sulla Dashboard sandbox la disponibilità e gli eventuali requisiti. L'abilitazione effettiva è distinta dalla richiesta. Per OAuth servono un conto Standard compatibile, consenso read_write e lo stesso ambiente. Stripe esclude i conti Standard controllati da un'altra piattaforma. Non si modificano le capacità dei conti esistenti.
4. Registrare gli eventi della piattaforma su `/v1/stripe/webhook` come da configurazione esistente. Per Billing aggiungere `checkout.session.completed`, `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.updated`, `invoice.voided`, `invoice.marked_uncollectible` e gli eventi `customer.subscription.created`, `updated` e `deleted`. Creare una destinazione distinta per gli eventi dei conti Connect su `/v1/stripe/connect-webhook` con `PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET`. Includere aggiornamenti/deautorizzazione conto, aggiornamenti capability e gli eventi ordini, rimborsi e piani cliente usati dall'integrazione Stripe esistente. L'SDK Stripe usa la versione Acacia `2025-02-24.acacia`.
5. Aprire `/registrazione` nell'admin di test e verificare sia un conto test nuovo sia un conto esistente idoneo. Nella scheda Abbonamento provare disdetta e ripristino, modifica dei dati e della partita IVA, cambio carta con 3D Secure, download PDF e saldo della fattura insoluta con la carta di rinnovo e con un’altra carta. Verificare anche la pubblicazione, un pagamento ordine e il relativo rimborso sul conto della sede.

Le variabili Stripe del modulo si configurano insieme. L'onboarding supporta test e produzione con chiavi e risorse coerenti; il runtime rifiuta chiavi test in produzione e chiavi live nel test. La policy [integrazioni piattaforma](../platform-integrations/README.md) controlla nuove operazioni, mantenendo recuperi e webhook. Per produzione configurare anche `PIZZAOS_STRIPE_PUBLISHABLE_KEY`, coerente con i frontend. Le suite usano PostgreSQL locale e provider Stripe simulato; nessun collaudo online implicito.

## Recupero delle date di emissione storiche

Dopo l'aggiornamento del Checkout API nel pilota e prima del collaudo della vista fatture, dalla root eseguire `pnpm --filter @pizzaos/checkout-api invoices:recover-issue-dates` con `PIZZAOS_ENVIRONMENT=test`, `DATABASE_URL` sul database `pizzaos_test` e la chiave `STRIPE_SECRET_KEY` dell'account test associato. Caricare i valori dall'ambiente del processo o da un file locale ignorato.

Il comando legge da Stripe le fatture già registrate senza `issuedAt`, verifica registrazione, cliente e abbonamento e aggiunge soltanto il campo mancante. La data è quella effettiva del documento, con ripiego sulla finalizzazione. Per una bozza recuperata salva `null`.

Il riepilogo riporta gli aggiornamenti, le bozze, le scritture concorrenti e gli errori. Un codice di uscita 2 richiede una nuova esecuzione per verificare gli elementi ancora mancanti. Le righe già aggiornate vengono saltate.

## Collega Grow a una sede pilota esistente

Dopo il rilascio del supporto, il responsabile del pilota può eseguire [la preparazione parametrizzata](prepare-existing-grow.sql) in `pizzaos_test` con l'ID della sede già pubblicata e l'email Auth.js verificata di un suo operatore. La query inserisce soltanto l'associazione pendente. Se non inserisce righe, verificare l'associazione esistente e i conflitti di titolare o sede prima di procedere. Il titolare apre `/registrazione` per Checkout e `/operazioni/integrazioni` per Connect. La verifica online include il confronto di identità, sottodominio, menu, accessi e storico e la conferma della fattura sandbox nei canoni.

## Ripresa Connect

Lo stato temporaneo della registrazione distingue hash OAuth, scambio già consumato e creazione riservata. Dopo un errore OAuth ripartire da Integrazioni con un nuovo consenso, senza ripresentare il codice. Il primo rifiuto esplicito di validazione libera la prenotazione. In caso di esito incerto, riprendere la creazione entro 23 ore con la stessa chiave. Oltre tale termine bloccare nuovi tentativi e verificare nella sandbox la registrazione tramite metadata prima di qualsiasi intervento. Il link è emesso dopo il salvataggio del conto. Nessuna riassociazione automatica.

Riferimenti Stripe per [capacità](https://docs.stripe.com/api/capabilities/update), [Satispay](https://docs.stripe.com/payments/satispay) e [OAuth Standard](https://docs.stripe.com/connect/oauth-standard-accounts).

In sandbox, se Stripe segnala un conflitto di idempotenza con il corpo aggiornato, il servizio ripresenta il corpo precedente senza transfers con la stessa chiave. Un conto restituito viene riutilizzato. Solo il preciso errore di validazione per la dipendenza carta/transfers con [conferma del replay](https://docs.stripe.com/error-low-level) (`Idempotent-Replayed: true`) consente di registrare una prenotazione `create:transfers:` e usare la chiave specifica della richiesta corretta. Dopo il commit di questo passaggio ogni ripresa usa direttamente quella chiave. Il limite di 23 ore resta invariato. Il messaggio Acacia può includere la frase finale con il collegamento alla documentazione Stripe sulle carte. Altri suffissi, altri errori o una risposta persa non autorizzano ulteriori chiavi. [Idempotenza Stripe API v1](https://docs.stripe.com/api/idempotent_requests).

Sul pilota, GET e POST /platform/agents/sentry restituiscono SentryState.
Le scritture SentryChange discriminano livello e approvazione. Il canale MCP
privato espone sentry_read e sentry_report al solo publisher, con ultime
osservazioni e terne PR/SHA ammesse nella revisione corrente. Il controllo
POST /v1/pilot/sentry/check restituisce solo 204 per coppia pr/head ammessa.
[Regole e recupero](../../../../.agents/design/2026-12-21-sentry/design.md).

## Copia selettiva fra ambienti

POST /v1/pilot/stores/:id/duplicate usa StoreCopyRequest. Il campo destination
seleziona il percorso remoto. Lo status con origin esplicita esegue soltanto una
lettura nel destinatario con l'identità SuperAdmin locale. Le ricevute sono
storeCopyReceipts, separate per direzione, sede, operatore e UUID. La scrittura
è atomica con catalogo, promozioni e immagini. Copertura solo nel pannello.

Ogni ambiente operativo espone il proprio SHA verificato con PIZZAOS_RELEASE_SHA
o VERCEL_GIT_COMMIT_SHA. Se entrambi valorizzati devono coincidere localmente.
Usare PIZZAOS_COPY_PRIVATE_KEY (PEM Ed25519 dedicata). Per il peer X fra PILOT,
SANDBOX e PRODUCTION configurare PIZZAOS_COPY_X_PUBLIC_KEY (PEM) e
PIZZAOS_COPY_X_PRIVATE_ORIGIN (origine HTTPS privata senza slash finale).
Consentire POST /v1/internal/store-copy/:from solo tra servizi sul trasporto privato,
in entrambe le direzioni per le riletture. Non inoltrare cookie né segreti proxy.
Verificare il collegamento in entrambi i sensi prima di abilitare l'uso.
Nessun accesso diretto al database remoto. Mai configurare sul simulatore.
La transazione dura al massimo 20 secondi. Eseguire il collaudo di carico con
cataloghi e latenza rappresentativi prima dell'attivazione.

Il formato firmato `pizzaos-copy-1` comprende i comandi e i dati selezionati.
Una perdita di campi durante la proiezione della destinazione interrompe la
transazione. `pizzaos-sandbox-access-1` identifica separatamente gli inviti.
La modifica incompatibile di un contratto richiede una nuova versione del
relativo protocollo. Le revisioni Git possono divergere tra servizi. La
richiesta firmata `pizzaos-peer-probe-1` sullo stesso endpoint privato
confronta le versioni senza leggere sedi o emettere inviti. Il riscontro
verso Sandbox riporta anche lo stato della tratta Sandbox → Produzione.
Una verifica positiva non autorizza alcuna scrittura. Al ripristino di un
ricevitore precedente che richiede uno SHA identico, la verifica risulta
indisponibile e la destinazione può rifiutare i comandi.
