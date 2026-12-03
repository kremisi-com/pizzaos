# Contratto pubblico del benchmark per entità

Nuovo entry point locale `services/checkout-api/src/benchmarks/entity-benchmark.ts`; il benchmark precedente non cambia significato. Nessun modulo applicativo dipende dal benchmark. I test indipendenti leggono soltanto questo contratto, i requisiti e le firme pubbliche dei servizi.

```ts
export interface EntityBenchmarkProfile {
  id: string;
  stores: number;
  sessions: number;
  writesPerSecond: number;
  hotStoreWritesPerSecond: number;
}
export const entityBenchmarkProfiles: readonly EntityBenchmarkProfile[];
// baseline:2/20/4/2; target100:100/1000/20/5, nello stesso ordine.
export interface EntityBenchmarkOptions {
  profiles?: readonly EntityBenchmarkProfile[];
  historyMultipliers?: readonly number[]; // default [1,5]
  durationSeconds?: number; // default10, intervallo0.1..120
  poolSize?: number; // default25, intervallo2..100
}
export interface EntityBenchmarkDistribution {
  count: number; minMs: number; p50Ms: number; p95Ms: number; maxMs: number;
}
export interface EntityBenchmarkRun {
  profile: EntityBenchmarkProfile;
  historyMultiplier: number;
  history: { orders: number; groups: number; emails: number };
  identityCounts: { operator: number; rider: number; customer: number; guest: number };
  reads: { started: number; completed: number; failed: number };
  writes: {
    offered: number; started: number; completed: number; failed: number;
    elapsedMs: number; throughputPerSecond: number; maximumInFlight: number;
    completedOfferedLoad: boolean;
  };
  timings: Readonly<Record<string, EntityBenchmarkDistribution>>;
  rows: Readonly<Record<string, { batches: number; rows: number; maxBatchRows: number }>>;
  targetNoteRows: Readonly<Record<string, { batches: number; rows: number; maxBatchRows: number }>>;
  errors: Readonly<Record<string, number>>;
}
export interface EntityBenchmarkReport {
  model: 'entities'; certified: false;
  revision: string; dirty: boolean; node: string; postgres: string;
  configuration: { durationSeconds: number; poolSize: number };
  probes: {
    sameStore: { committedWhilePeerPaused: boolean };
    differentStores: { committedWhilePeerPaused: boolean };
    sameEntity: { blockedUntilRelease: boolean };
    maximumConcurrentTransactions: number;
  };
  runs: EntityBenchmarkRun[];
}
export function runEntityBenchmark(databaseUrl: string, options?: EntityBenchmarkOptions): Promise<EntityBenchmarkReport>;
```

Precondizioni: protocollo postgres/postgresql; host localhost/127.0.0.1/[::1]; database esatto `/pizzaos_individual_test`; profili non vuoti con id non vuoto, sedi2..100, identità20..1000, frequenza intera1..100, frequenza sede calda intera1..writesPerSecond e residuo distribuibile; fattori interi1..20 senza duplicati; durata finita e pool nel relativo intervallo. Le configurazioni invalide rigettano la Promise prima della connessione. Input personalizzato minimo per i test: baseline, fattore1, durata0.1secondi, pool2. Un'operazione offerta almeno viene pianificata anche per finestre inferiori a1/frequenza; il numero offerto è `max(1,ceil(durationSeconds*writesPerSecond))`.

Postcondizioni: schema temporaneo eliminato su successo/errore, pool chiusi; nessun invio provider reale; conteggi storia corrispondenti a1000/100/5000×fattore; totali identità sommati uguali a profile.sessions; categorie autorizzate tutte rappresentate. `started=completed+failed` al termine, `offered=started` se non interviene un errore infrastrutturale fatale (in quel caso la funzione rigetta, dopo cleanup). `maximumInFlight` riguarda operazioni applicative; `maximumConcurrentTransactions` è dimostrato dalle prove controllate con connessioni distinte, non dal numero di Promise o connessioni del pool.

`timings` contiene almeno `business.checkout`, `business.read`, `business.note`, `scheduler.lag`, `repository.acquireConnection`, `repository.resourcesLockSql`, `repository.sqlClient`, `repository.serializationCpu`, `repository.cloneCpu`, `repository.domain`, `repository.admission`, `repository.realtime`, `repository.commitSql`. Le categorie SQL client comprendono protocollo/decodifica; resourcesLockSql è una sottocategoria SQL, non va sommata a sqlClient. Gli observer non possono alterare il commit né ricevere dati/identificatori. Le righe di `targetNoteRows` sono conteggi del solo probe nota; il valore `read.orders.maxBatchRows` non supera1 e `read.orders.rows` non supera4 anche quando lo storico cresce. Le distribuzioni vuote hanno count0 e durate0.

CLI: `benchmark:entities --run` richiede `PIZZAOS_ENVIRONMENT=test`, URL locale in `PIZZAOS_TEST_DATABASE_URL`; senza `--run` non apre connessioni. Env opzionali `PIZZAOS_ENTITY_BENCHMARK_DURATION_SECONDS`, `PIZZAOS_ENTITY_BENCHMARK_HISTORY_MULTIPLIERS` (CSV interi), `PIZZAOS_ENTITY_BENCHMARK_PROFILE` (`baseline`/`target100`/`all`, defaultall), `PIZZAOS_ENTITY_BENCHMARK_POOL_SIZE`. stdout contiene soltanto report JSON; errore usa messaggio fisso italiano e exitcode1, senza stampare eccezioni/connessione. Nessun uso cloud e nessuna attestazione di capacità nel nome del risultato.

Diagnostica additiva delle fasi: i timing del repository sono disponibili anche con suffisso `.initialBurst`, `.duringWrites`, `.checkout`, `.targetNote` quando appartengono rispettivamente alle letture iniziali, alle letture durante il carico, ai checkout pianificati e alla nota target. Queste partizioni usano gli stessi campioni degli aggregati; non si sommano nuovamente. Le letture `repository.acquireConnection.initialBurst`, `.duringWrites`, `.checkout` hanno count positivo per un run valido e consentono di distinguere la coda del burst iniziale dalla coda delle scritture. Le fasi non osservate in una partizione possono essere assenti. La somma dei count di una fase nelle quattro partizioni non supera il count aggregato; operazioni preparatorie restano solo nell’aggregato. Nessun identificativo o payload aggiunto. Carico, scheduler, denominatori e frequenze restano invariati.
