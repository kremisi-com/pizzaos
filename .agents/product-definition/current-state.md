# Stato corrente e punto zero

## Blocco operativo corrente — 1 dicembre 2026

Il codice corretto `716dc4e5df21ace577f833948220bb7158b8be05` è committato e il push su `origin/main` è verificato. Il deploy è rifiutato con `402 resource_creation_blocked`: il team Hobby ha `softBlock` per `FAIR_USE_LIMITS_EXCEEDED`, metrica `fluidDuration`, dal 1 dicembre alle 12:52:04 UTC. Il provider indica sblocco automatico il 31 dicembre alle 12:52:04 UTC (13:52 italiane). Nessuna modifica di piano, fatturazione, limiti o team è stata applicata; Andrea deve scegliere come sbloccare.

Alle 14:19 UTC API, client, admin e landing rispondono tutti `402 DEPLOYMENT_DISABLED`. Il control plane conserva quattro deploy Ready e alias corrispondenti sulla precedente `1107bf4`: Ready non equivale a disponibilità HTTP. La nuova candidata non è online. Nuovi acquisti/3DS/rimborsi, riconciliazione legacy e nuova ora SDK/UI non sono avviati. Migrazione PG18 e misure dei consumi già concluse restano valide per le versioni registrate; la riduzione del traffico non azzera quota o blocco accumulati.

Localmente la candidata corretta supera 2144 test/226 file, lint/tipi/fixture/architettura/build di 12 workspace e 24 configurazioni browser: 102 esecuzioni/92 scenari unici, zero skip/flaky nella matrice completata. L'assessment combina le fasi già concluse e una nuova esecuzione integrale dei 23 comandi operativi sullo stesso sorgente congelato: il precedente `verify:web` rimane FAIL per una navigazione locale senza risposta HTTP, di causa non accertata. Non è stato riclassificato. PostgreSQL locale dedicato fermato preservando i dati; nessun processo di collaudo necessario durante il blocco.

[Versioni, stato HTTP e prove del blocco](../design/2026-11-30-neon-realtime/evidence/deployment-block-716dc4e.json). Le sezioni successive conservano le precedenti fotografie; non attestano disponibilità attuale o collaudi della nuova candidata.

## Stabilizzazione in corso — 1 dicembre 2026

Andrea ha approvato il pilota sandbox a due sedi/venti sessioni e l'integrazione dei lavori web concorrenti. La candidata sostituisce polling/SSE con revisioni Neon Realtime e il Daemon con job durevoli ammessi prima del commit. Conferma di uscita protegge gli autosalvataggi; la bonifica delle sole configurazioni obsolete conserva gli acquisti storici. [Scelte, audit e gate SDD](../design/2026-11-30-neon-realtime/design.md).

La candidata `0cfb9546f037c96c4e4f4146ac4203fd6131c76b` è pubblicata su API, client, admin/rider e landing. Il 30 novembre alle 19:40 UTC il nuovo PostgreSQL 18 test diventa autorevole dopo confronto di conteggi/hash delle 9 tabelle; il ruolo applicativo della fonte 17 resta in sola lettura. Produzione separata. Workflow cloud e bootstrap delle scadenze arretrate sono verificati. Il 1 dicembre una nuova ora SDK completa supera 240 campioni senza errori, p95 di rilettura 2325 ms e recupero massimo 3355 ms; una prova UI distinta supera 20 app, 36 mutazioni e 72 riscontri DOM, p95 2028 ms e massimo 2127 ms. Cleanup selettivo concluso senza residui. [Evidenze e limiti correnti](../design/2026-11-30-neon-realtime/REVIEW.md).

La misura sulle due ore comparabili del 30 novembre conferma **19,4→0,23 GB-ore visualizzate**, circa **−98,8%**, per API/client/admin; Neon registra 1114→909 CU-secondi e 83.784.867→24.153.408 byte di egress. Sono consumi aggregati con attività di sfondo e precisione propria del provider, non importi di fattura o totale del team. [Finestre, contatori e limiti](../design/2026-11-30-neon-realtime/evidence/cost-comparison.json). Il gruppo storico autorizzato è stato annullato tramite API conservando la storia; il nuovo commerce individuale e del gruppo misto è **in corso**, senza esito finale attestato. Le prove storiche sotto appartengono alle versioni indicate.

Consolidamento del **25 novembre 2026**, dalla base `9c27263610a01e57ef08e3bd5e1762a76c04aa0d` con la stabilizzazione descritta nel [riesame](../design/2026-11-25-stabilization/REVIEW.md). Il checkout principale aveva lavori non committati su catalogo e configurazione Next: sono esclusi da questa fotografia e conservati nel loro checkout. Questo documento è l'ingresso corrente; i verbali datati attestano soltanto le versioni effettivamente provate.

## Maturità e perimetro

PizzaOS è un pilota avanzato per ordinazione e operazioni, verificato nel perimetro sandbox di due sedi e venti sessioni, senza clienti o operatori reali attivi. Tre app indipendenti (`landing`, `client`, `admin`) consumano un servizio autorevole per identità, configurazione, ordini e integrazioni. Rider appartiene ad admin con host e autorizzazioni propri. [Ownership](../../docs/architecture/ownership.md).

| Capacità implementata | Fonte corrente | Limite della dichiarazione |
|---|---|---|
| Google/magic link, superadmin, operatori e rider; demo isolata per sessione | [Accessi](flows/identity-and-access.md), [demo](flows/poc-and-interface.md) | Profilo/consensi commerciali e onboarding self-service non completati |
| Configurazione sede, magazzino, indirizzo confermato, sottodominio e settimana tipo | [Configurazione](flows/store-configuration.md), [calendario](flows/customer-ordering-and-payment.md#calendario-e-capacità) | Eccezioni manuali per singola data escluse; controllo concorrente verificato localmente e rilasciato nella candidata integrata |
| Menu in bozza/pubblicato, ricette, preferenze/allergeni, gusti/formule, extra e consumo impasto/formato | [Menu](flows/menu-ordering.md), D79–D87 nel [registro](decisions.md) | I dati importati non verificati non diventano pubblicabili; pubblicazione del gestore distinta dal deploy del codice |
| Carrello, preventivo autorevole, carta/contanti, recupero, aggiunte con delta, annullamento/rimborso | [Ordine individuale](flows/customer-ordering-and-payment.md) | Il carrello resta sul dispositivo; dispute del provider non hanno un flusso completo |
| Carrello condiviso persistente, QR, anticipi e rimborsi per quota | [Gruppo](flows/group-ordering.md), [SDD del 27 novembre](../design/2026-11-27-shared-cart/design.md) | Rilasciato nella candidata integrata; senza scadenza, con riserve degli anticipi, saldo del creatore e visibilità anticipata. Commerce del gruppo misto in corso; le prove precedenti non ne attestano l'esito |
| Coda/preparazione, assegnazione rider, problemi e nuovo tentativo | [Operazioni e consegne](flows/operations-and-delivery.md) | Assegnazione manuale; GPS e ottimizzazione percorsi esclusi |
| Coupon/fedeltà, email operative e cinque metriche | [Promozioni](flows/promotions-and-loyalty.md), [email](flows/operational-emails.md), [analytics](flows/analytics.md) | Non comprende campagne automatiche, BI/AI, abbonamenti o fatturazione PizzaOS |
| Push ordine facoltative dopo invio individuale/gruppo | [Push operative](flows/order-push.md), [SDD](../design/2026-11-30-order-push/design.md) | Rilasciate nella candidata integrata; VAPID configurato. La ricezione reale a pagina chiusa su dispositivi fisici resta da verificare |
| Log sanitizzati, correlazione, Sentry opzionale e retry durevoli | [Diagnostica](flows/backend-observability.md) | Configurare un SDK non certifica recapito alert, retention o servizio presidiato |

Recensioni, abbonamenti, marketing automatico, GPS, AI/BI avanzata, POS/contabilità, fatturazione PizzaOS e CRM/onboarding restano demo, esclusi dagli incrementi o da definire secondo le decisioni esistenti. Il riordino documentale non ne approva il rinvio commerciale né ne attesta l'implementazione. La mappa completa F01–F24 resta nell'[inventario](flow-inventory.md).

## Versione locale e ambiente pubblicato

La candidata del 30 novembre ha superato 2129 test in 222 file con PostgreSQL 18 reale locale, zero skip/TODO, sia con Node 25 sia con Node 24.22.3; lint, tipi e build dei 12 workspace, architettura e tipi fixture passati. Browser: 24 configurazioni, 102 esecuzioni passate, 92 scenari unici, zero skip/flaky. I browser locali usano provider sostituiti e non attestano Stripe/SMTP reali. Comandi, RED indipendenti, report e limiti nel [riesame corrente](../design/2026-11-30-neon-realtime/REVIEW.md).

La precedente stabilizzazione del 25 novembre aveva superato 1242 test, con 22 skip PostgreSQL/Auth, e le prove browser parziali registrate nel [riesame storico](../design/2026-11-25-stabilization/REVIEW.md). Quei limiti non descrivono il nuovo gate locale.

Il [registro online](../../services/checkout-api/online-deployment.md) identifica gli alias della candidata corrente e conserva il rilascio del 25 novembre da `9784e70`, che aveva risolto il disallineamento del campo `inventoryMode` e verificato il salvataggio autenticato della bozza. Una revisione superata riceve409 e conserva le modifiche locali. Il Daemon fermo per quota appartiene al runtime precedente: la candidata corrente usa Workflow on-demand nello stesso servizio. La nuova produzione è separata dal test e non serve gli alias pubblici.

Il gate browser corrente include tutti i23 casi menu passati, con isolamento dello stato per caso. I vecchi fallimenti menu restano evidenze del 25 novembre; sono superati dalla nuova esecuzione locale, non trasformati retroattivamente in successi.

Il percorso cliente → admin → rider con Stripe/3DS ed email è stato provato in sandbox il 5 e il 23 novembre, in sessioni desktop. Queste prove non certificano le modifiche successive del menu né la stabilizzazione attuale. La presenza di un deploy Ready o di `/health` 200 non sostituisce il collaudo operativo.

## Criteri ancora da chiudere

Per il pilota controllato: concludere il commerce individuale e di gruppo in corso, con carta/3DS/rimborsi; verificare accessi e ordine su dispositivi fisici distinti, dati menu validati dal gestore e ricezione Web Push reale. Ora SDK, fase UI distinta, misura dei consumi e motore Workflow del rilascio sono verificati su cloud; non sostituiscono le prove economiche ancora aperte. Procedura e lacune sono nella [roadmap](roadmap.md).

Prima di utenti e pagamenti reali restano D16/D31, conservazione dei dati, backup con ripristino provato, monitoraggio/alert e supporto. Sono requisiti di esercizio ancora aperti; questa attività non li dichiara risolti.

## Come mantenere il punto zero

Cambiare regole e casi limite nella fonte proprietaria del flusso, architettura/comandi nel README del modulo, lacune nell'inventario e lavoro residuo nella roadmap. Aggiornare qui soltanto maturità, perimetro e riferimenti alle prove. [Workflow](README.md#manutenzione-nella-stessa-modifica).

La [mappa dell'archivio](../archive/README.md) sostituisce gli ingressi alla vecchia pianificazione. Gli SDD restano evidenze tecniche datate; nessun requisito corrente richiede di ricostruire la sequenza storica per comprendere il flusso.
