# Lavoro residuo e criteri di rilascio

Punto zero del 25 novembre 2026, con stabilizzazione Realtime in corso il30novembre. Il [perimetro corrente](current-state.md) e l'[inventario F01–F24](flow-inventory.md) distinguono implementazione e lacune; la precedente [tabella degli incrementi](../archive/2026-11-25-pilot-progress.md) è archiviata. Questo ordine tecnico non modifica decisioni commerciali.

## Versione candidata per un pilota controllato

| Passo | Condizione osservabile | Stato / fonte |
|---|---|---|
| Stabilizzazione locale | Suite raccolte, calendario deterministico, salvataggi sede atomici, chiamanti coerenti | Modifiche e verifiche nel [riesame](../design/2026-11-25-stabilization/REVIEW.md); deploy non eseguito |
| Integrazione dei lavori paralleli | Realtime, logo, informazioni della sede, push ordine e attribuzione landing convivono su una revisione precisa | Integrazione autorizzata da Andrea il30novembre; gate unico in corso, [riesame corrente](../design/2026-11-30-neon-realtime/REVIEW.md) |
| Contratto servizio/admin | API e admin della candidata pubblicati insieme, vecchie sessioni/configurazioni rilette | `configurationRevision` obbligatoria per aggiornare sedi esistenti; [flusso](flows/store-configuration.md) |
| Dati della sede | Menu, prezzi, dosi, scorte, allergeni e foto verificati dal gestore e pubblicati dal pannello | Bozze/importazioni non certificano i dati; [menu](flows/menu-ordering.md) |
| Esecuzione automatica | Dispatcher e job Workflow del rilascio attivi; scadenze, riconciliazioni e outbox avanzano con browser chiusi | Sostituzione del Daemon approvata e provata localmente; collaudo del nuovo deployment distinto dal vecchio worker fermo |
| Aggiornamenti push e carico | Due sedi/venti sessioni,1000ordini/100gruppi/5000email; aggiornamenti p95≤3s, recupero≤5s, un'ora senza errori; memoria UI in quiete ridotta≥90% contro baseline equivalente | Prove PostgreSQL/browser/provider distinte; misure cloud/fatturabili richieste nel [gate SDD](../design/2026-11-30-neon-realtime/design.md) |
| Collaudo candidato | Cliente, operatore e rider su dispositivi fisici distinti: login, sottodominio, indirizzo, carta/3DS, contanti, consegna/ritiro, email | Prove online precedenti su sessioni desktop, non rinnovate dal punto zero |
| Errori e isolamento | Conflitto scorte/configurazioni, ultimo slot, doppio invio, pagamento incerto, annullamento/rimborso/retry, revoca rider e altra sede | Test locali distinti dal collaudo cloud della stessa versione |
| Esercizio misurato | Traffico Neon in finestre comparabili, `x-request-id` dai proxy pubblicati, alert ricevuti e retention verificata | La misura locale dello snapshot e l'evento Sentry ricevuto non chiudono queste prove |

## Prima dell'apertura a utenti e pagamenti reali

D16/D31 restano rinviate: privacy, obblighi operativi/fiscali e conservazione dei dati vanno definiti senza considerarli risolti dalle prove con dati fittizi. Mancano inoltre una procedura di backup con ripristino provato, monitoraggio presidiato, supporto e gestione delle anomalie economiche. La produzione separata deve essere preparata e collaudata con configurazioni proprie; l'alias Vercel Production del pilota serve oggi ambiente test.

## Capacità fuori dal perimetro operativo corrente

Abbonamenti cliente/PizzaOS e fatturazione, marketing automatico, recensioni, AI/BI avanzata, export analytics, GPS/ottimizzazione, POS/contabilità, CRM/trial e onboarding self-service restano esclusi dagli incrementi o da definire secondo il [registro decisioni](decisions.md). La loro priorità commerciale richiede una scelta esplicita; questa roadmap non ne approva il rinvio generale. Coupon/fedeltà, gruppo, email operative e aggiunte con delta sono già nel perimetro implementato e non vanno riproposti come capacità da autorizzare.

Ogni avanzamento aggiorna la fonte proprietaria, il criterio residuo e l'evidenza con versione e ambiente. Una prova locale non chiude una riga che richiede il rilascio online.

## Incremento cinque tipi di prodotto

L'incremento [carrello condiviso e pagamenti per quota](../design/2026-11-27-shared-cart/design.md) sostituisce il gruppo con deadline e unico pagante. Rimangono distinti implementazione/verifiche locali e collaudo online, soprattutto riconciliazione a browser chiusi, riserve indefinite, più paganti e rimborsi. I job durevoli del rilascio restano un criterio da verificare online, non certificato dai test locali.

Il [carrello unico operativo](../design/2026-11-30-single-cart/design.md) del 30 novembre sostituisce sospensione e selezione di carrelli paralleli con ingresso confermato, uscita e annullamento espliciti. La bonifica dei quattro gruppi di sviluppo è registrata separatamente dalle verifiche del nuovo flusso; la prova online della nuova navigazione e dei recuperi su dispositivi fisici resta distinta dalle suite locali.

Pizza, Panino, Prodotto, Box e Menu sequenziale sono approvati nella [specifica proprietaria](flows/menu-ordering.md#tipi-di-prodotto-panino-box-e-menu). Implementazione e verifiche locali nel [riesame SDD](../design/2026-11-26-product-types/REVIEW.md). Resta separato il rilascio coordinato API/admin/client e il collaudo online; nessun deploy incluso nell'incremento.


## Notifiche push ordine

L’incremento [push operative F15](flows/order-push.md) comprende consenso post-invio individuale/gruppo e dispatch durevole. Restano separati configurazione VAPID per ambiente, rilascio coordinato client/servizio e prova a pagina chiusa su desktop/Android e iPhone dalla Home. Test automatici con provider simulato e riesame locale non chiudono queste verifiche online.
