# Stato corrente e punto zero

## Maturità e perimetro

PizzaOS è un pilota avanzato per ordinazione e operazioni, verificato nel perimetro sandbox di due sedi e venti sessioni, senza clienti o operatori reali attivi. Tre app indipendenti (`landing`, `client`, `admin`) consumano un servizio autorevole per identità, configurazione, ordini e integrazioni. Rider appartiene ad admin con host e autorizzazioni propri. [Ownership](../../docs/architecture/ownership.md).

| Capacità implementata | Fonte corrente | Limite della dichiarazione |
|---|---|---|
| Google/magic link, superadmin, operatori e rider; demo isolata per sessione | [Accessi](flows/identity-and-access.md), [demo](flows/poc-and-interface.md) | Profilo e preferenze promozionali implementati localmente; esercizio/privacy e onboarding self-service restano distinti |
| Configurazione sede, magazzino, indirizzo confermato, sottodominio e settimana tipo | [Configurazione](flows/store-configuration.md), [calendario](flows/customer-ordering-and-payment.md#calendario-e-capacità) | Eccezioni manuali per singola data escluse; controllo concorrente verificato localmente e rilasciato nella candidata integrata |
| Menu in bozza/pubblicato, ricette, preferenze/allergeni, gusti/formule, extra e consumo impasto/formato | [Menu](flows/menu-ordering.md), D79–D87 nel [registro](decisions.md) | I dati importati non verificati non diventano pubblicabili; pubblicazione del gestore distinta dal deploy del codice |
| Aggiornamento del menu attivo e garanzia dei prezzi | [Menu pubblicato](flows/menu-ordering.md#modifiche-del-menu-pubblicato), [carrello individuale](flows/customer-ordering-and-payment.md#garanzia-sui-prezzi-del-carrello) e [gruppo](flows/group-ordering.md#garanzia-condivisa-sui-prezzi) | Modifiche da Admin e MCP, garanzia con proroga e riconferma verificate localmente. Il collaudo browser copre il cambio di prezzo con un carrello già aperto e la proroga condivisa in due browser. |
| Carrello, preventivo autorevole, carta/contanti, recupero, aggiunte con delta, annullamento/rimborso | [Ordine individuale](flows/customer-ordering-and-payment.md) | Il carrello resta sul dispositivo; dispute del provider non hanno un flusso completo |
| Carrello condiviso persistente, QR, anticipi e rimborsi per quota | [Gruppo](flows/group-ordering.md), [SDD del 27 novembre](../design/2026-11-27-shared-cart/design.md) | Rilasciato nella candidata integrata; senza scadenza, con riserve degli anticipi, saldo del creatore e visibilità anticipata. Primo anticipo, 3DS e rimborso misto verificati su browser sandbox; dispositivi fisici distinti restano da provare |
| Coda/preparazione, assegnazione rider, percorso suggerito, problemi e nuovo tentativo | [Operazioni e consegne](flows/operations-and-delivery.md) | Assegnazione manuale e percorso in linea d'aria dal GPS, con fallback dalla sede e tester admin |
| Coupon/fedeltà, email operative e cinque metriche | [Promozioni](flows/promotions-and-loyalty.md), [email](flows/operational-emails.md), [analytics](flows/analytics.md) | Non comprende campagne automatiche, BI/AI, abbonamenti o fatturazione PizzaOS |
| Push ordine facoltative dopo invio individuale/gruppo | [Push operative](flows/order-push.md), [SDD](../design/2026-11-30-order-push/design.md) | Rilasciate nella candidata integrata; VAPID configurato. La ricezione reale a pagina chiusa su dispositivi fisici resta da verificare |
| Log sanitizzati, correlazione, Sentry opzionale e retry durevoli | [Diagnostica](flows/backend-observability.md) | Configurare un SDK non certifica recapito alert, retention o servizio presidiato |

La [mappa completa dei flussi](flow-inventory.md) distingue in particolare la posizione della tappa attiva (F14), le verifiche locali del warehouse (F19), il canone e l’onboarding con Stripe test (F20 e F26) e le integrazioni POS/contabilità ancora da definire (F22). Per il perimetro di ciascuna prova consultare le [evidenze datate](#evidenze-datate) e il [registro online](../../services/checkout-api/online-deployment.md).

## Criteri ancora da chiudere

Restano storico non paginato, archiviazione/retention, capacità cloud da misurare, prove su dispositivi fisici distinti, validazione commerciale dei menu dal gestore e ricezione Web Push reale. Fonte congelata e copia recuperabile sono evidenze, non altri writer; [confini per lo storico](../design/2026-12-02-entity-persistence/HISTORY_BOUNDARY.md). [Audit storico](../design/2026-11-30-neon-realtime/audit.md) e [roadmap](roadmap.md).

Prima di utenti e pagamenti reali restano le [prove T016 relative a D16/D31](flows/pilot-obligations.md), conservazione dei dati, backup con ripristino provato, monitoraggio/alert e supporto. Sono requisiti di esercizio ancora aperti; questa attività non li dichiara risolti.

## Come mantenere il punto zero

Cambiare regole e casi limite nella fonte proprietaria del flusso, architettura/comandi nel README del modulo, lacune nell'inventario e lavoro residuo nella roadmap. Aggiornare qui soltanto maturità, perimetro e riferimenti alle prove. [Workflow](README.md#manutenzione-nella-stessa-modifica).

La [mappa dell'archivio](../archive/README.md) sostituisce gli ingressi alla vecchia pianificazione. Gli SDD restano evidenze tecniche datate; nessun requisito corrente richiede di ricostruire la sequenza storica per comprendere il flusso.

## Evidenze datate

Le valutazioni che seguono descrivono ciascun incremento alla revisione indicata. Per i cambiamenti successivi usare l’inventario e le specifiche correnti.

### Integrazione dei branch — 10 dicembre 2026

Il rilascio integra mance e liquidazioni sul conto Stripe canonico dell’onboarding, OAuth duraturo Dot, apertura e collaudo sandbox MCP, stime degli import e istruzioni per ricette/allergeni. Conserva garanzia prezzi, assegnazione esplicita rider e disponibilità della carta di main. Include anche la correzione dei lock onboarding e la simulazione delle build frontend evitabili. Test locali e rilascio coordinato riusciti; i collegamenti ChatGPT precedenti richiedono un nuovo consenso con scelta della sede. [Perimetro, verifiche e stato del rilascio](../design/2026-12-10-integrazione-pilota/REVIEW.md). Le prove online dei singoli provider rimangono attribuite alle versioni registrate nel registro del servizio.


### Profilo cliente, campagne e piani — incremento locale del 4 dicembre 2026

La [richiesta recensione Google dopo ordine](flows/customer-profile.md#richiesta-recensione-google-dopo-ordine) è un incremento locale successivo: configurazione Marketing, consenso email, ore 10 del giorno seguente e limite 180 giorni cliente/sede. [Riesame e verifiche](../design/2026-12-04-review-request/REVIEW.md). Nessuna nuova prova cloud o invio SMTP reale è implicito.

Il [profilo cliente](flows/customer-profile.md) comprende dati personali/fiscali con precondizioni, coupon personali/pubblici, preferenze promozionali email/push, campagne manuali/compleanno e piani della singola sede. Configurazione e operazioni sono nell'admin; persistenza, pagamenti, riserve e job appartengono al servizio. [Riesame locale e limiti](../design/2026-12-04-customer-profile/REVIEW.md). Questo incremento non rinnova le prove online storiche sotto: migrazione e configurazione provider/ambiente restano distinte. WhatsApp rinviato, nessuna emissione fiscale o nuova dashboard di analisi.

### Consolidamento dei requisiti correnti — 3 dicembre 2026

Dopo l'integrazione dei lavori concorrenti è stata rimossa la riclassificazione superata e sono stati eliminati quattro componenti senza consumatori. Corretto il checkout gruppo che poteva perdere la conferma durante una rilettura identica; una revisione nuova continua a bloccare l'invio superato. Il gate include i flussi recenti mancanti e separa tipi e artefatti delle prove isolate. Verifica finale locale: 2902 test/280 file e 135 esecuzioni browser/28 configurazioni, zero skip o flaky, più lint/tipi/build/architettura. Schema test applicato in modo idempotente, dati e permessi verificati invariati. [Audit, prove e limiti](../design/2026-12-03-current-requirements/REVIEW.md). Runtime `0ac7889` pubblicato sul pilota test: quattro progetti Ready sulla stessa SHA e alias corrispondenti, rider sul deploy admin. Catalogo e pagine operative verificati online senza errori JavaScript; storico ancora vuoto, sessione tecnica rimossa. Le prove esterne Google/Stripe/SMTP e dispositivi fisici restano distinte e non sono state rieseguite.

### Punto zero dei dati test — 3 dicembre 2026

Il test online è stato ripulito su richiesta di Andrea: rimane soltanto La Pizza Speciale con configurazione, catalogo/bozze, immagini e accessi staff. Napo Pizza, identità esclusivamente clienti e storico operativo/economico sono eliminati; sessioni invalidate e code vuote. Nessuna nuova copia di recupero. Produzione, locale, demo e registrazioni dei provider esterni esclusi. [Esito, controlli SQL/HTTP e limiti](../design/2026-12-03-data-zero/REVIEW.md). Le verifiche a due sedi riportate sotto sono evidenze storiche, non l'inventario dati corrente.

### Stabilizzazione verificata — 1 dicembre 2026

Andrea ha approvato il pilota sandbox a due sedi/venti sessioni e l'integrazione dei lavori web concorrenti. La candidata sostituisce polling/SSE con revisioni Neon Realtime e il Daemon con job durevoli ammessi prima del commit. Conferma di uscita protegge gli autosalvataggi; la bonifica delle sole configurazioni obsolete conserva gli acquisti storici. [Scelte, audit e gate SDD](../design/2026-11-30-neon-realtime/design.md).

Il codice di runtime verificato è `f4faf8a3da9940a19c8d5461a63cf549abd78c5d`. API, client, admin/rider e landing sono stati osservati Ready con alias corrispondenti sulla stessa SHA; il successivo rilascio documentale mantiene identici i sorgenti di runtime. PostgreSQL 18 test è autorevole dal cutover del 30 novembre, fonte 17 in sola lettura e produzione separata. Il 1 dicembre: nuova ora SDK continua, 240 campioni e zero errori: segnale p95 1547 ms, rilettura p95 2188 ms, recupero massimo 3507 ms; poi le stesse 20 sessioni nelle app reali, 36 mutazioni e 72 riscontri DOM, p95 1965 ms e massimo 2075 ms. Cleanup selettivo concluso con zero residui. [Evidenze, versioni e limiti](../design/2026-11-30-neon-realtime/REVIEW.md).

La misura sulle due ore comparabili del 30 novembre conferma **19,4→0,23 GB-ore visualizzate**, circa **−98,8%**, per API/client/admin; Neon registra 1114→909 CU-secondi e 83.784.867→24.153.408 byte di egress. Sono consumi aggregati con attività di sfondo e precisione propria del provider, non importi di fattura o totale del team. [Finestre, contatori e limiti](../design/2026-11-30-neon-realtime/evidence/cost-comparison.json). Il gruppo storico autorizzato è stato annullato tramite API conservando la storia; il nuovo commerce è **PASS**: nuovo ordine contanti completato, carta individuale con 3DS reale e rimborso, primo anticipo del gruppo con 3DS e rimborso misto Stripe/contanti di 150 centesimi ciascuno su un totale di 300 centesimi, comanda conservata. Le prove storiche sotto appartengono alle versioni indicate.

Consolidamento del **25 novembre 2026**, dalla base `9c27263610a01e57ef08e3bd5e1762a76c04aa0d` con la stabilizzazione descritta nel [riesame](../design/2026-11-25-stabilization/REVIEW.md). Il checkout principale aveva lavori non committati su catalogo e configurazione Next: sono esclusi da questa fotografia e conservati nel loro checkout. Questo documento è l'ingresso corrente; i verbali datati attestano soltanto le versioni effettivamente provate.

Raccolta e moderazione delle recensioni, altre campagne dopo ordine oltre alla richiesta recensione con coupon, tracking GPS lato cliente, AI/BI avanzata, POS/contabilità, abbonamenti/fatturazione PizzaOS e CRM/onboarding restano demo, esclusi dagli incrementi o da definire secondo le decisioni esistenti. La richiesta recensione Google con coupon facoltativo, il recupero inattività, gli orari configurabili per tipo, i piani cliente della sede e le campagne manuali/compleanno hanno invece i propri incrementi locali. [Automazioni coupon e verifiche](../design/2026-12-04-marketing-automations/REVIEW.md). Il riordino documentale non ne approva il rinvio commerciale né ne attesta l'implementazione. La mappa completa dei flussi resta nell'[inventario](flow-inventory.md).

### Versione locale e ambiente pubblicato

La candidata corretta del 1 dicembre supera 2144 test in 226 file con PostgreSQL 18 locale e Node 24.22.3, zero skip/TODO. Lint, tipi, build dei 12 workspace, architettura e fixture passati; 24 configurazioni browser,102 esecuzioni/92 scenari unici, zero skip/flaky. I nuovi difetti hanno RED/GREEN indipendenti; i report dei tentativi falliti/interrotti rimangono conservati. I provider locali sono sostituiti; Stripe/SMTP reali sono verificati separatamente. [Riesame](../design/2026-11-30-neon-realtime/REVIEW.md).

La precedente stabilizzazione del 25 novembre aveva superato 1242 test, con 22 skip PostgreSQL/Auth, e le prove browser parziali registrate nel [riesame storico](../design/2026-11-25-stabilization/REVIEW.md). Quei limiti non descrivono il nuovo gate locale.

Il [registro online](../../services/checkout-api/online-deployment.md) identifica gli alias della candidata corrente e conserva il rilascio del 25 novembre da `9784e70`, che aveva risolto il disallineamento del campo `inventoryMode` e verificato il salvataggio autenticato della bozza. Una revisione superata riceve409 e conserva le modifiche locali. Il Daemon fermo per quota appartiene al runtime precedente: la candidata corrente usa Workflow on-demand nello stesso servizio. La nuova produzione è separata dal test e non serve gli alias pubblici.

Il gate browser corrente include tutti i23 casi menu passati, con isolamento dello stato per caso. I vecchi fallimenti menu restano evidenze del 25 novembre; sono superati dalla nuova esecuzione locale, non trasformati retroattivamente in successi.

Il percorso cliente → admin → rider con Stripe/3DS ed email è stato provato in sandbox il 5 e il 23 novembre, in sessioni desktop. Queste prove non certificano le modifiche successive del menu né la stabilizzazione attuale. La presenza di un deploy Ready o di `/health` 200 non sostituisce il collaudo operativo.

Le prove economiche e l'ora SDK/UI della stabilizzazione restano attribuite alla versione indicata. Il 3 dicembre il writer per entità `4d327bb` è pubblicato nel pilota test dopo conversione lossless e recupero pre-uso verificato: le mutazioni non leggono/riscrivono lo snapshot globale e usano risorse concorrenti, con job/segnali atomici. Gate locale2663test,24configurazioni browser/118esecuzioni e controllo profilo separato; sul pilota HTTP, Workflow, concorrenza fra pool, SDK20contesti e letture UI autenticate verificati. [Esiti e limiti](../design/2026-12-02-entity-persistence/REVIEW.md). La misura100sedi/1000identità è server locale, non una certificazione100sedi cloud; nessuna nuova ora di soak o prova Stripe/SMTP viene dedotta.
