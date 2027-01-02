# T025 e T027 · Produzione e ordini in contanti

## Requisiti critici

Checkout API governa apertura, prenotazione e incasso. Il SuperAdmin può autorizzare
una singola sede a ricevere ordini in contanti senza account Stripe. Nessuna sede si
attiva con il rilascio, la copia, una pubblicazione o una preferenza operatore già
salvata. Il gestore può sospendere il servizio. Un operatore o un cliente non può
attribuirsi il permesso. Restano necessari sito disponibile e pubblicato, indirizzo,
menu, contanti ammessi e, se presente, accesso commerciale valido. Non modificare
La Pizza Speciale. Nessun contatto con CoopVoce, acquisto o incasso effettivo.

## Contratto pubblico

Il dettaglio SuperAdmin in Produzione senza Stripe espone cashOrders per sede
con enabled e revision opaca. PATCH /v1/pilot/restaurant-onboarding/stores/:id/cash-orders
richiede enabled booleano ed expectedRevision, senza altri campi né null.
Il servizio confronta la revisione dell'autorizzazione, verifica l'idoneità
per l'apertura e salva insieme autorizzazione e accettazione ordini. La revoca
è sempre possibile anche a sito oscurato. Una richiesta identica sullo stesso
stato non sovrascrive una pausa. In caso di conflitto rileggere, mantenere la
scelta dell'operatore e richiedere un'azione esplicita sullo stato aggiornato.
Una conferma si riferisce solo alla sede richiesta e alla revisione riletta.
Il payload del profilo non può impostare l'autorizzazione e conserva il valore
corrente. La pausa operativa resta distinta dalla revoca della facoltà.

## Contratto e accettazione indipendente

* Su due sedi A e B, un'autorizzazione esplicita per A abilita soltanto A.
  Una sede oscurata o con canone fuori validità non riceve ordini. La configurazione
  privata deve essere esclusa da copie, input del profilo e catalogo.
* Con Stripe spento, catalogo e checkout consentono contanti, mai carte, Satispay,
  anticipi elettronici, pagamenti esterni, canoni, mance, webhook o acquisti di
  abbonamenti. I normali limiti su telefono, cliente, fascia e scorte rimangono.
* Una revoca tra preventivo e conferma blocca la prenotazione, senza consumi.
  Un ordine confermato prima della revoca può essere preparato, consegnato e saldato.
  Ritentare dopo risposta persa con la stessa chiave conserva un solo ordine.
* Autorizzazione e apertura appartengono alla stessa transazione esclusiva della
  sede. Riesaminare permessi, revisione e dati correnti sotto lock. Il checkout
  legge la sede con lock condiviso e verifica il canone nella transazione.
  Nessuna ripetizione automatica dopo esito incerto, rilettura e confronto prima
  di un nuovo invio. Non sovrascrivere modifiche indipendenti o cambi di sede.
* Pilot e Sandbox mantengono le politiche esistenti. Separare le prove locali
  di identità e recapito T027 dalla verifica sui domini definitivi. Per T025
  il controllo della predisposizione Stripe è distinto dal rilascio e da T026.

## Passaggio della piattaforma a Stripe Live

Il permesso di ordinare senza Connect deve sopravvivere al cambio di profilo
della piattaforma. In Produzione con Stripe Live il SuperAdmin vede lo stesso
comando per le sedi prive di Connect operativo. Una sede con Connect operativo
mantiene le regole ordinarie. Lo stato Connect viene verificato nella transazione
e una conferma ormai superata non cambia l'apertura della sede con carte attive.
Una sede senza Connect e senza permesso resta chiusa. La revoca fatta prima del
passaggio resta efficace dopo. Verificare anche la compresenza di sedi con e
senza Connect e il mancato contatto con Stripe per la sede in contanti.

La proiezione operatore di IndividualStore può indicare cashOnly. Il servizio
ignora il campo in scrittura, determina il vincolo al momento della prenotazione
e lo conserva su operator.cashOnly nell'ordine manuale. L'assegnazione rider
espone cashOnly per lo stesso ordine. Il completamento conserva il vincolo
anche se la disponibilità dei pagamenti cambia tra ordine e consegna.

## Implementazione e verifiche

Checkout API conserva il permesso con identificativo della sede nella sua
entità, separato dal profilo e dalla configurazione da copiare. La revisione
è opaca e cambia solo nelle transizioni. Il lock esclusivo della sede e la
lettura protetta di pubblicazione, canone e Connect serializzano la scrittura
con il checkout. Le proiezioni per offerta, catalogo, gruppo e acquisto
ricontrollano i requisiti. L'assenza degli orari di servizio mantiene chiuso
il catalogo. Il blocco globale di Stripe ha effetto anche sulle mance e sui
webhook. Con Stripe Live il rimborso di una quota precedente continua a
usare il conto originale se la sede perde Connect.

Il pannello riusa la rilettura della piattaforma. Se la revisione cambia
mentre è aperta la conferma, il comando richiede una nuova scelta. Per le
comande una scelta esterna già presente va tolta prima della conferma
se la sede diventa solo contanti. Il recupero per chiave rimane separato.
Il profilo omette il permesso in scrittura. Nessun nuovo strumento MCP.

Prove locali con PostgreSQL isolato, doppia connessione, Fastify, Vitest e
Playwright. La revisione indipendente e specialistica ha portato a coprire
la restituzione fisica dei gruppi, la scomparsa del menu, la modifica del
profilo, il cambio di Connect, il calendario, le mance e gli ambienti misti.
Il [preflight](../../../docs/stripe-production-preflight.md) usa un trasporto
simulato nei test, compresi prezzi trasformati e risposte incomplete.
Le verifiche locali non attestano un conto Live, l'invio di messaggi,
il recapito su dispositivi o la pubblicazione su domini commerciali.
