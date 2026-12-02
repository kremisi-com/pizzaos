# Persistenza per entità e concorrenza

## Stato e autorizzazione

Andrea ha richiesto «implementa piano» il 2 dicembre 2026. Base osservata: `e3a0f0838bd496766ad7467b484793ed31a8e5d1`, working tree pulito. Questo documento avvia l'implementazione SDD; non attesta migrazione, attivazione o collaudo cloud. Andrea ha poi autorizzato il ritiro del contratto eventi se inutilizzato, delegato il dimensionamento di un punto uno con 100 sedi e autorizzato una breve sospensione delle mutazioni sandbox con recupero verificato. Nessun contenuto commerciale viene modificato.

Obiettivo di prova scelto nell'ambito della delega: punto zero ripete due sedi/20 sessioni e dataset1000/100/5000; punto uno usa 100 sedi/1000 sessioni, 20 mutazioni al secondo aggregate e picco5/s sulla medesima sede. Si tratta di target da dimostrare, non capacità già certificata; il report distingue sessioni SDK, app effettivamente montate, scritture completate e latenza. Non autorizza nuovi piani a pagamento. L'inventario rileva adapter events ancora implementati ma nessun consumer runtime: vanno aggiornati insieme a route, tipi e fixture.

## Problema e requisiti invarianti

Il repository corrente serializza tutte le mutazioni sullo snapshot id=1; parsing, confronto e decoratori attraversano stato estraneo all'operazione. Le letture committate sono già separate e non vanno confuse con questa contesa. Non è corretto rimuovere soltanto FOR UPDATE.

Prezzi e composizioni acquistati restano snapshot economici immutabili; pagamenti e rimborsi conservano finanziatori, chiavi e allocazioni. Scorte, capacità, idempotenza, singolo gruppo operativo e benefici sono protetti anche tra istanze. Riserve nulle/ignote non diventano quantità inventate. Completed occupa ancora la propria fascia secondo la regola corrente; non equivale a capacità liberata. La terminalità operativa non esclude lavoro finanziario futuro.

## Ownership e struttura destinazione

Tutto il dato canonico rimane in checkout-api/PostgreSQL. Le app consumano contratti HTTP; nessun package importa il servizio. Il runtime comune coordina contratti pubblici dei moduli, senza importare internals di fratelli.

Struttura destinazione (i moduli dominio esistenti conservano ownership):

```
services/checkout-api/src/
  persistence/             transazioni PostgreSQL, risorse, storage per entità
  ordering-contract.ts    contratti server canonici ristretti
  ordering-service.ts     prezzi, ordine, capacità e riserve
  group/                  partecipazioni, quote, allocazioni, contesto
  promotions/             impegni coupon/punti e movimenti
  operational-emails/     outbox e invio
  order-push/              iscrizioni/outbox e invio
  analytics/              journal e aggregazioni
  delivery/               rider, assegnazioni e problemi
  realtime/               scope/grant e invalidazioni atomiche
  jobs/                   intenzioni, ammissione ed esecuzione durevole
  execution-runtime.ts    coordinamento delle transazioni di dominio
```

Non introdurre un documento globale o per sede come nuova fonte autorevole. Il livello transazionale di base usa risorse identificate esplicitamente; ogni chiamante deve dichiarare il proprio insieme di scrittura/invarianti. Gli snapshot JSONB sono locali all'entità. Non tenere copie modificabili parallele dello stesso fatto.

## Unità coerenti

1. Fondazione: transazioni su risorse esplicite, letture coerenti, scritture protette, atomicità SQL/hook e rollback. Test indipendenti prima dell'adapter.
2. Modello commerciale: ordini, gruppi/quote, pagamenti, richieste idempotenti, scorte/riserve/fasce e benefici. Definire contatori e vincoli senza dipendere da scansioni dello storico.
3. Effetti: outbox, journal, rider, scope/grant e planner mirati, senza ricostruire lo stato globale.
4. Migrazione e integrazione: inventario completo, confronto semantico, un solo writer, aggiornamento di tutti gli accessi SQL e script, prova recupero dei workflow esistenti.
5. Accettazione: regressioni complete, concorrenza reale, volume crescente e prove cloud attribuite alla candidata.

Le unità preparatorie non chiudono da sole il debito. Non attivare il nuovo writer finché tutti i percorsi necessari sono integrati e verificati. Non pubblicare una modifica che richiede schema non ancora disponibile agli alias sandbox.

## Migrazione e recupero

Schema additivo e prove su copia. Il vecchio writer rimane autorevole durante la preparazione. Freeze include HTTP, webhook, job e vecchi deployment; un workflow già entrato nell'esecutore non è fermato dalla sola verifica iniziale della generazione. Conversione finale e confronto avvengono sotto esclusione del vecchio writer. Dopo nuove scritture nel modello nuovo il vecchio snapshot non è un rollback valido: recupero in avanti o conversione inversa verificata a scritture ferme. Stripe/SMTP esterni richiedono riconciliazione, non vengono annullati dal ripristino del database.

Non ripetere il cutover PG17→18. Non azzerare revisioni, cambiare ID economici, ricostruire email o retroaccreditare punti. Inventariare run sul deployment iniziale e conservare generazioni/chiavi; riemettere soltanto lavoro necessario con ammissione prima del commit.

## Confine con storico e retention

Fornire ID e relazioni stabili, date originali/terminali, revisione, scope sede/cliente, snapshot acquistato e stato del lavoro economico pendente. Paginazione e storico consumano lo stesso storage canonico. Proiezioni eventualmente ricostruibili non sono writer economici. Nessuna cancellazione o durata di retention è autorizzata da questo refactoring.

## Verifica

Misurare separatamente pool, attesa lock, SQL/protocollo, serializzazione/copie, dominio/effetti, ammissione e commit. Baseline 1000 ordini/100 gruppi/5000 email, poi volumi crescenti. Concorrenza con pool/processi distinti e barriere, stessa sede con risorse disgiunte/condivise e sedi diverse. Ultimo slot/scorta, doppio invio, crash/rollback, webhook duplicati, rimborso dopo completamento, revoche e riavvio sono gate obbligatori. I risultati storici non attestano HEAD.
