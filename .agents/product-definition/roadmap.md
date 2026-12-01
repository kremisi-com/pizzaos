# Lavoro residuo e criteri di rilascio

## Blocco operativo corrente — 1 dicembre 2026

Il codice corretto `716dc4e5df21ace577f833948220bb7158b8be05` è committato e il push su `origin/main` è verificato. Il deploy è rifiutato con `402 resource_creation_blocked`: il team Hobby ha `softBlock` per `FAIR_USE_LIMITS_EXCEEDED`, metrica `fluidDuration`, dal 1 dicembre alle 12:52:04 UTC. Il provider indica sblocco automatico il 31 dicembre alle 12:52:04 UTC (13:52 italiane). Nessuna modifica di piano, fatturazione, limiti o team è stata applicata; Andrea deve scegliere come sbloccare.

Alle 14:19 UTC API, client, admin e landing rispondono tutti `402 DEPLOYMENT_DISABLED`. Il control plane conserva quattro deploy Ready e alias corrispondenti sulla precedente `1107bf4`: Ready non equivale a disponibilità HTTP. La nuova candidata non è online. Nuovi acquisti/3DS/rimborsi, riconciliazione legacy e nuova ora SDK/UI non sono avviati. Migrazione PG18 e misure dei consumi già concluse restano valide per le versioni registrate; la riduzione del traffico non azzera quota o blocco accumulati.

Localmente la candidata corretta supera 2144 test/226 file, lint/tipi/fixture/architettura/build di 12 workspace e 24 configurazioni browser: 102 esecuzioni/92 scenari unici, zero skip/flaky nella matrice completata. L'assessment combina le fasi già concluse e una nuova esecuzione integrale dei 23 comandi operativi sullo stesso sorgente congelato: il precedente `verify:web` rimane FAIL per una navigazione locale senza risposta HTTP, di causa non accertata. Non è stato riclassificato. PostgreSQL locale dedicato fermato preservando i dati; nessun processo di collaudo necessario durante il blocco.

[Versioni, stato HTTP e prove del blocco](../design/2026-11-30-neon-realtime/evidence/deployment-block-716dc4e.json). Le sezioni successive conservano le precedenti fotografie; non attestano disponibilità attuale o collaudi della nuova candidata.

Punto zero del 25 novembre 2026, aggiornato alle prove della candidata Realtime del 1 dicembre. Il [perimetro corrente](current-state.md) e l'[inventario F01–F24](flow-inventory.md) distinguono implementazione e lacune; la precedente [tabella degli incrementi](../archive/2026-11-25-pilot-progress.md) è archiviata. Questo ordine tecnico non modifica decisioni commerciali.

## Versione candidata per un pilota controllato

| Passo | Condizione osservabile | Stato / fonte |
|---|---|---|
| Stabilizzazione locale | Suite raccolte, calendario deterministico, salvataggi sede atomici, chiamanti coerenti | Gate locale completo nella candidata integrata; il [riesame del 25 novembre](../design/2026-11-25-stabilization/REVIEW.md) resta storico. Rilascio effettivo nel [registro online](../../services/checkout-api/online-deployment.md) |
| Integrazione dei lavori paralleli | Realtime, logo, informazioni della sede, push ordine e attribuzione landing convivono su una revisione precisa | Candidata `0cfb9546f037c96c4e4f4146ac4203fd6131c76b`,2129 test e 102 esecuzioni browser passati, quattro progetti pubblicati (API, client, admin/rider, landing); [riesame corrente](../design/2026-11-30-neon-realtime/REVIEW.md) |
| Contratto servizio/admin | API e admin della candidata pubblicati insieme, vecchie sessioni/configurazioni rilette | `configurationRevision` obbligatoria per aggiornare sedi esistenti; [flusso](flows/store-configuration.md) |
| Dati della sede | Menu, prezzi, dosi, scorte, allergeni e foto verificati dal gestore e pubblicati dal pannello | Bozze/importazioni non certificano i dati; [menu](flows/menu-ordering.md) |
| Esecuzione automatica | Dispatcher e job Workflow del rilascio attivi; scadenze, riconciliazioni e outbox avanzano con browser chiusi | Smoke Workflow cloud passato; bootstrap8 job, 3 ordini oltre deadline annullati ed email senza pending con browser chiusi. Nuovo acquisto/3DS/rimborso resta un collaudo distinto |
| Aggiornamenti push e carico | Due sedi/venti sessioni, 1000 ordini/100 gruppi/5000 email; aggiornamenti p95≤3s, recupero≤5s, un'ora senza errori; Fluid Provisioned Memory dei progetti operativi in quiete ridotta≥90% contro baseline equivalente | PASS 1 dicembre: ora SDK completa,240 campioni/0 errori, p95 rilettura 2325 ms e recupero massimo 3355 ms; fase UI distinta 20 app/36 mutazioni/72 DOM, p95 2028 ms e massimo 2127 ms; cleanup0 residui. [Consumi](../design/2026-11-30-neon-realtime/evidence/cost-comparison.json):19,4→0,23 GB-ore visualizzate, circa−98,8%, non importi di fattura |
| Collaudo candidato | Cliente, operatore e rider su dispositivi fisici distinti: login, sottodominio, indirizzo, carta/3DS, contanti, consegna/ritiro, email | Nuovo commerce individuale e del gruppo misto in corso sulla candidata; nessun esito finale ancora attestato. La prova su dispositivi fisici distinti resta aperta |
| Errori e isolamento | Conflitto scorte/configurazioni, ultimo slot, doppio invio, pagamento incerto, annullamento/rimborso/retry, revoca rider e altra sede | Test locali distinti dal collaudo cloud della stessa versione |
| Esercizio misurato | Traffico Neon in finestre comparabili, `x-request-id` dai proxy pubblicati, alert ricevuti e retention verificata | [Misura provider conclusa](../design/2026-11-30-neon-realtime/evidence/cost-comparison.json):1114→909 CU-secondi,83.784.867→24.153.408 byte egress. Correlazione proxy, recapito e retention alert restano verifiche distinte |

## Prima dell'apertura a utenti e pagamenti reali

D16/D31 restano rinviate: privacy, obblighi operativi/fiscali e conservazione dei dati vanno definiti senza considerarli risolti dalle prove con dati fittizi. Mancano inoltre una procedura di backup con ripristino provato, monitoraggio presidiato, supporto e gestione delle anomalie economiche. La produzione separata deve essere preparata e collaudata con configurazioni proprie; l'alias Vercel Production del pilota serve oggi ambiente test.

## Capacità fuori dal perimetro operativo corrente

Abbonamenti cliente/PizzaOS e fatturazione, marketing automatico, recensioni, AI/BI avanzata, export analytics, GPS/ottimizzazione, POS/contabilità, CRM/trial e onboarding self-service restano esclusi dagli incrementi o da definire secondo il [registro decisioni](decisions.md). La loro priorità commerciale richiede una scelta esplicita; questa roadmap non ne approva il rinvio generale. Coupon/fedeltà, gruppo, email operative e aggiunte con delta sono già nel perimetro implementato e non vanno riproposti come capacità da autorizzare.

Ogni avanzamento aggiorna la fonte proprietaria, il criterio residuo e l'evidenza con versione e ambiente. Una prova locale non chiude una riga che richiede il rilascio online.

## Incremento cinque tipi di prodotto

L'incremento [carrello condiviso e pagamenti per quota](../design/2026-11-27-shared-cart/design.md) sostituisce il gruppo con deadline e unico pagante ed è pubblicato nella candidata integrata. I job durevoli del rilascio sono verificati online; commerce con più paganti e rimborsi resta in corso e distinto da smoke Workflow e test locali. Il gruppo storico autorizzato è stato annullato tramite API conservando la storia economica.

Il [carrello unico operativo](../design/2026-11-30-single-cart/design.md) del 30 novembre sostituisce sospensione e selezione di carrelli paralleli con ingresso confermato, uscita e annullamento espliciti. La bonifica dei quattro gruppi di sviluppo è registrata separatamente dalle verifiche del nuovo flusso; la prova online della nuova navigazione e dei recuperi su dispositivi fisici resta distinta dalle suite locali.

Pizza, Panino, Prodotto, Box e Menu sequenziale sono approvati nella [specifica proprietaria](flows/menu-ordering.md#tipi-di-prodotto-panino-box-e-menu). Il [riesame SDD del 26 novembre](../design/2026-11-26-product-types/REVIEW.md) attesta implementazione e verifiche locali di quell'incremento; il successivo rilascio coordinato API/admin/client è nella candidata `0cfb954` del 30 novembre. Il collaudo economico online corrente resta distinto e in corso.


## Notifiche push ordine

L’incremento [push operative F15](flows/order-push.md) comprende consenso post-invio individuale/gruppo e dispatch durevole. Client/servizio rilasciati insieme e VAPID configurato nel sandbox. Rimane la prova di ricezione a pagina chiusa su desktop/Android e iPhone dalla Home: test automatici con provider simulato e configurazione cloud non la certificano.
