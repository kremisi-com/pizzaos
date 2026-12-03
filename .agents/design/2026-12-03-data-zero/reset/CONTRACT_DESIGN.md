# Contratto

Entry point `services/checkout-api/src/reset-development-data.ts`:

```ts
import type { Pool } from 'pg';
export interface ResetDevelopmentDataOptions {
  environment: 'test'; keepStoreId: string; superadminEmails: string[];
  apply: boolean; expectedFingerprint?: string;
}
export interface ResetDevelopmentDataReport {
  applied: boolean; fingerprint: string; preservedFingerprint: string;
  before: Record<string, number>; after: Record<string, number>;
}
export declare function resetDevelopmentData(pool: Pool, options: ResetDevelopmentDataOptions): Promise<ResetDevelopmentDataReport>;
```

Anteprima senza mutazioni con apply=false. Per apply=true l'impronta deve coincidere con quella attuale. Errori lanciati prima del commit preservano integralmente i dati. Il report contiene solo impronte e conteggi. L'operazione non crea/rimuove tabelle o privilegi e non contatta servizi esterni.
