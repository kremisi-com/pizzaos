# Contratto pubblico del gate database

Entry point `services/checkout-api/src/database-schema/index.ts`:

```ts
import type { Pool } from 'pg';
export interface DatabaseReleaseConfiguration {
  migrationUrl: string;
  runtimeUrl: string;
  applicationRole: string;
}
// Validazione sincrona: nessuna connessione o mutazione; errore sicuro su input invalido.
export function validateReleaseConfiguration(configuration: DatabaseReleaseConfiguration): void;
// Verifica hostname e nome database espliciti, prima di ogni connessione.
export function validateDatabaseTarget(url: string, expected: { hostname: string; database: string }): void;
// Il pool seleziona il search_path. Il chiamante possiede e chiude il pool.
// Atomica, idempotente e serializzata per database/schema; verifica prima del commit.
// applicationRole omesso conserva la migrazione manuale senza concessioni al ruolo.
export function migrateDatabase(pool: Pool, options?: { applicationRole?: string }): Promise<void>;
// Sola lettura. Il pool seleziona lo schema da verificare. Richiede il ruolo esplicito.
// Verifica struttura e privilegi effettivi, senza correggere schema o grant.
export function verifyDatabaseSchema(pool: Pool, options: { applicationRole: string }): Promise<void>;
// Valida target prima di creare pool. Migra con owner, verifica con runtime, chiude i pool.
export function prepareDatabaseRelease(configuration: DatabaseReleaseConfiguration): Promise<void>;
```

Errori: promise rifiutata (o throw sincrono per validazione), con `Error.message` sicuro. Nessun contratto su testo specifico o codice interno. Nessun successo parziale. Le funzioni SQL operano sullo schema corrente, rendendo possibili fixture isolate nel solo PostgreSQL locale `pizzaos_individual_test`. Non creare, alterare o eliminare ruoli globali nei test; usare il ruolo locale esistente `pizzaos_entity_limited_test`.

Il contratto struttura minima richiede tutte le relazioni e colonne definite dagli schemi correnti del servizio, con i tipi PostgreSQL corrispondenti; indici espliciti validi; chiavi primarie. Oggetti aggiuntivi non richiesti sono tollerati. La verifica dei grant deve usare i privilegi effettivi, compresi quelli ereditati/PUBLIC.
