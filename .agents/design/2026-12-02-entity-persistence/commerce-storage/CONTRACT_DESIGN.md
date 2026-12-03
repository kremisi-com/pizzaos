# Contratto integrazione

Entry point nuovo `services/checkout-api/src/entity-ordering-repository.ts`:

```
createEntityOrderingRepository(pool: Pool, hooks?: OrderingRepositoryHooks): OrderingRepository;
```

Il repository si inietta nelle factory server esistenti: createOperationalEmailServices(options), createGroupOrderingService({repository: operational.repository, ordering: operational.service, payments, ...}), createOrderPushService(options). Le firme e i risultati dei metodi OrderingService, GroupOrderingService, PromotionsService, OperationalEmailService, DeliveryService e OrderPushService restano il contratto pubblico del comportamento. Si possono estendere i contratti server di storage con selezioni/contesti espliciti; le app non importano tali internals. I vecchi adapter in-memory restano fixture e non diventano fallback di produzione.

Schema preparato esplicitamente dall'export `entityOrderingSchemaSql` nello stesso entry point. Nessun accesso cloud o creazione schema automatica aprendo il repository. Il factory rifiuta lo storage non attivato con `service_unavailable`, senza scrivere nello snapshot. Timeout/ammissione restano quelli del contratto corrente.

L'import e attivazione sono operazioni operative distinte:

```
interface OrderingStorageConversionOptions {
  apply: boolean;
  environment: 'test';
  expectedSourceHash?: string;
}
convertOrderingStorage(pool: Pool, options: OrderingStorageConversionOptions): Promise<OrderingStorageConversionReport>;
```

Il rapporto non contiene snapshot o contatti; riporta applied, sourceHash, restoredHash, matches e conteggi per entità. Dry-run legge soltanto; apply richiede expectedSourceHash esatto e database di test esplicito, non attiva da solo il writer online. La definizione finale del fence e l'attivazione esplicita appartengono all'unità migration-recovery e devono essere pubblicate nel relativo contratto prima dei test di cutover.

I test possono inizializzare un database locale isolato con lo schema legacy corrente, inserire uno snapshot sintetico attraverso SQL di fixture, applicare schema nuovo e conversione. Per collaudare il writer dopo import si userà il comando di attivazione esplicito definito dal contratto del fence; nessuna credenziale reale. I requisiti economici si verificano chiamando le factory/metodi pubblici, senza ispezionare implementazioni. I test del protocollo storage possono osservare query/lock/versioni attraverso PostgreSQL, senza alterare dati applicativi fuori dallo schema isolato.

Precisazioni per il setup pubblico dei test: tutti gli export di questo contratto sono disponibili da `./entity-ordering-repository`. `createEntityOrderingRepository` è sincrono; prima dell'attivazione sono le operazioni del repository a rifiutare con service_unavailable. Lo schema legacy pubblico è `schema.sql` (leggibile come contratto DDL, non codice implementazione): fonte `individual_ordering_state`, PK id=1, snapshot JSONB, snapshot_version UUID e updated_at timestamp. Il test può applicarlo soltanto nel proprio schema isolato.

`OrderingStorageConversionReport` contiene almeno `{applied:boolean,sourceHash:string,restoredHash:string,matches:boolean,counts:Record<string,number>}`. Dry-run senza sorgente usa lo stato vuoto documentato (stores/orders/idempotency={},memberships=[],events=[],cursor=0). Apply richiede expectedSourceHash del dry-run; input cambiato produce `storage_conversion_conflict` e nessun dato parziale.

Attivazione esplicita, dopo conversione applicata:

```
activateOrderingEntityStorage(pool: Pool, options: {
  environment: 'test';
  expectedSourceHash: string;
  writersStopped: true;
}): Promise<{mode:'entities';activated:boolean;sourceHash:string}>;
```

Entrambe le operazioni operative accettano solo database chiamato esattamente pizzaos_individual_test (prove isolate) o pizzaos_test (pilota sandbox) con environment test. L'assert writersStopped è precondizione operativa esplicita, non prova del drenaggio cloud. L'attivazione verifica conversione e uguaglianza della sorgente corrente sotto arbitraggio database, abilita il solo writer nuovo e rende INSERT/UPDATE/DELETE della riga snapshot rifiutati anche da connessioni vecchie. Le query/letture dello snapshot congelato restano possibili. Ripetizione senza cambiamenti è innocua activated=false. Un attivo già mutato non viene riconvertito dalla fonte vecchia. Niente rollback automatico alla copia vecchia dopo l'attivazione.

Il cutover cloud ha inoltre inventario e arresto/riemissione controllata dei run; questa API non annulla provider esterni né dichiara fermati run originali. Se esiste lavoro durevole preesistente non riconciliato, il comando di rilascio deve completarne la gestione prima di invocare l'attivazione: i test economici del repository possono iniziare con tabelle job vuote e ammissione iniettata nei hook.

## Sospensione e recupero prima dell'uso

Per mantenere il freeze durante build/Ready e bootstrap, activate accetta inoltre `keepWritesPaused?:true` (defaultfalse per l'uso diretto già specificato) e restituisce anche `writesPaused:boolean`. Su attivazione ripetuta non cambia implicitamente la pausa già esistente. Letture canoniche consentite durante pausa; transact rifiuta con503 senza eseguire callback/provider/effetti. Il vecchio writer viene bloccato dalla pausa anche prima del cambio modello. La sospensione SQL non attesta che chiamate provider/workflow esterne siano terminate: il runbook le drena separatamente.

```
pauseOrderingStorageWrites(pool, {environment:'test'}):
  Promise<{mode:'snapshot'|'converted'|'entities';paused:true}>;
resumeOrderingStorageWrites(pool, {environment:'test';expectedSourceHash:string}):
  Promise<{mode:'snapshot'|'converted'|'entities';paused:false}>;
rollbackOrderingEntityActivation(pool, {environment:'test';expectedSourceHash:string;writersStopped:true}):
  Promise<{mode:'converted';paused:true;rolledBack:boolean;sourceHash:string}>;
```

Tutti sono export di entity-ordering-repository e condividono guardie environment/database. Pause è idempotente e drena transazioni SQL in corso prima di ritornare; non contiene un counter globale aggiornato da ogni mutazione. Resume verifica la fonte/hash destinataria e chiude definitivamente la finestra di rollback di quell'attivazione; non converte né cambia modello. In modalità snapshot prima del primo apply verifica l'hash della fonte corrente.

Rollback è consentito soltanto nella finestra aperta, a writer sospesi, con zero transazioni canoniche cambiate e confronto completo ancora coincidente con sourceHash. Ogni transazione cambiata in tale finestra lascia una ricevuta UUID append-only senza dati personali: nessun aggiornamento serializzante comune. Dopo resume la finestra è chiusa e queste ricevute NON vengono più prodotte, evitando crescita permanente per una prova transitoria. Anche una mutazione seguita da cancellazione/ritorno ai valori iniziali impedisce rollback. Rifiuto con storage_conversion_conflict, stato e dati intatti. Non richiede o cancella pagamenti esterni; non ripristina dati dopo uso reale. Ripetizione di rollback già riuscito è innocua se fonte e record non sono cambiati.

Il control mode è letto con lock condiviso dai writer ordinari; pause/activate/rollback lo arbitra in esclusiva soltanto come manutenzione. Le mutazioni indipendenti continuano ad avanzare insieme. Nessun fallback automatico alla copia snapshot.

Osservabilità opzionale del nuovo adapter attraverso OrderingRepositoryHooks: `observeEntityBatch?(batch:{operation:'read'|'write';entityKind:string;rows:number}):void`. Riferisce righe effettivamente trasferite dai batch SQL, incluse preflight/materializzazione, non soltanto il numero di entità rimaste dopo un filtro in memoria. I kind canonici sono quelli dei root sorgente (orders,groups,stores,...); metadati/indici non vengono spacciati per ordini economici. Nessun identificativo/payload/parametro. L'osservazione è diagnostica, non altera commit in caso di eccezione. Insieme al beforeCommit locale consente provare che una nota ordine, con1000ordini estranei, trasferisca soltanto l'ordine target (eventuali riletture bounded ammesse), non storico poi scartato.

API server per il solo bootstrap amministrativo esplicito, non endpoint:

```
lockOrderingMaintenance(connection: PoolClient): Promise<void>;
readOrderingMaintenanceState(connection: PoolClient): Promise<OrderingState>;
```

Entrambe usano una connessione già in transazione; il caller ne possiede commit/rollback. Apply acquisisce il lock manutenzione prima della lettura e proietta revisioni/ACL/job sulla stessa connessione: il lock impedisce scritture economiche concorrenti durante questo comando raro e controllato, non serializza le mutazioni ordinarie. Dry-run usa REPEATABLE READ READ ONLY senza lock esclusivi. Read ricompone una fotografia amministrativa canonica, senza leggere il vecchio snapshot o ripristinare il manifest. Non deve essere chiamata dalle normali API. Non si azzerano revisioni o ledger economici.
