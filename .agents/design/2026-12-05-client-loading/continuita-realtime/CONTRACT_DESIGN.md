# Contratto proposto: ciclo delle risorse

```ts
import type { UpdateSignal } from "@pizzaos/domain";
export type ResourceState<T> =
  | { status: "idle" | "loading" }
  | { status: "ready"; value: T }
  | { status: "refreshing" | "stale"; value: T }
  | { status: "error"; error: Error; previous?: T };
export interface ResourceReader<T> {
  /** Snapshot dello scope corrente; non ritorna quello di un account precedente. */
  read(): ResourceState<T>;
  /** Osserva i cambiamenti; dispose non interrompe gli altri consumer. */
  subscribe(changed: () => void): () => void;
  /** Riconcilia la risorsa corrente senza inviare una mutazione operativa. */
  refresh(): Promise<void>;
}
export interface OrderingInvalidations {
  /** Topic/scope invalidano i soli dati dipendenti; revisioni opache. */
  apply(signals: readonly UpdateSignal[]): void;
  /** Un buco di connessione richiede riconciliazione delle risorse attive. */
  reconcile(): void;
  /** Cambiare identità invalida tutte le risposte private della vecchia epoca. */
  sessionChanged(): void;
}
```

Queste sono interfacce app-local proposte, non una modifica a `@pizzaos/realtime`. `read()` è osservazione, non autorizzazione economica. Un `previous` è consentito solo per stessa chiave e visibilità; dati revocati non sono un fallback. `refresh()` fallito produce errore recuperabile e non una risorsa vuota. Nessuna promessa di riuso oltre una nuova epoca autorizzativa.

Precondizione delle azioni: controlli e revisioni dei port di dominio attuali. Postcondizione dopo invalidazione durante fetch: nessuno stato ready basato soltanto sulla risposta invalidata. Esempio: lettura A avviata, revisione nuova, lettura A termina → resta da riconciliare; dopo risposta valida della nuova generazione → ready.

Mutazioni fuori dal contratto: non riscrivere precondizioni/revisioni in coda, non ritentare automaticamente checkout/pay/refund, non trasformare un errore 403 in dato precedente visibile. Esempio economico: checkout con risposta persa conserva stesso tentativo e riconcilia; il refresh delle risorse non crea un secondo ordine.
