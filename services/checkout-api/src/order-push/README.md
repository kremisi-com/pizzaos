# Push operative dell’ordine

Questo modulo possiede iscrizioni Web Push, journal transazionale e dispatch all’acquirente/organizzatore. Il [flusso F15](../../../../.agents/product-definition/flows/order-push.md) definisce comportamento e casi limite; la [configurazione runtime](../../README.md#notifiche-push-ordine) appartiene al servizio, senza campi CMS/admin.

`withOrderPush` decora il repository condiviso prima della composizione ordine/gruppo/email: nuove transizioni e messaggi committano insieme come entità distinte. Le selezioni caricano soltanto iscrizioni dell'acquirente/sede e messaggi dell'ordine interessato; claim e finalize usano la testa della coda indicizzata per iscrizione. `createOrderPushService` autentica il contesto server, registra il browser e invia fuori dal lock, con lease, retry limitati e controllo della sessione prima di ogni consegna. I job durevoli conservano soltanto l’identificativo opaco dell’iscrizione. Assenza di iscrizioni/outbox non produce replay storico.

`http.ts` registra le route autenticate; la policy dei sottodomini verifica la sede. `sender.ts` cifra/firma con Web Push standard e applica una scadenza assoluta alla richiesta HTTPS, senza redirect. Endpoint e chiavi rimangono nello stato privato del servizio; diagnostica e payload visibili non contengono contatti, note, token o segreti VAPID. Logout invalida le iscrizioni tramite callback Auth.js; la scadenza viene controllata sul database.

Contratti indipendenti in `../order-push.contract.test.ts`; test HTTP, sessioni/logout e adapter in `../order-push.{http,auth,sender}.test.ts`. I provider sono iniettati: nessun invio remoto dai test. Le prove locali non attestano consegna cloud o su dispositivi fisici.

Le iscrizioni /v1/pilot/rider/push sono vincolate al rider attivo della sede e separate dalle campagne cliente. La coda verifica assegnazione, sessione e generazione dell’iscrizione prima di inviare l’avviso generico.

Il parametro purpose=marketing identifica una registrazione separata per le [offerte della sede](../../../../.agents/product-definition/flows/customer-marketing-preferences.md). Il client invia anche expectedCustomerId nelle mutazioni. Il servizio lo confronta con la sessione prima della scrittura. Il journal ordini esclude queste registrazioni. La registrazione non concede consensi.
