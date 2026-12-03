# Contratto del lifecycle admin proposto

```ts
interface SaveAdapter<T, C> {
  /** Calcola i soli cambiamenti richiesti fra baseline e bozza. */
  changes(baseline: T, draft: T): C | null;
  /** Conferma dati canonici; errori non sono successi impliciti. */
  save(changes: C): Promise<T>;
  /** Conserva le modifiche successive all'invio usando i dati confermati. */
  rebase(local: T, submitted: T, confirmed: T): T;
}
type SaveState = 'idle' | 'pending' | 'saving' | 'failed' | 'conflict' | 'uncertain';
interface AutosaveController<T> {
  readonly draft: T;
  readonly state: SaveState;
  readonly hasUnsavedChanges: boolean;
  /** Accoda la bozza al trigger previsto dal form. */
  enqueue(draft: T): void;
  /** Avvia recupero esplicito senza sostituire precondizioni di nascosto. */
  retry(): void;
  /** Applica dati remoti senza cancellare una bozza locale. */
  receiveRemote(value: T): void;
  /** Impedisce effetti di risposte tardive sull'editor chiuso. */
  dispose(): void;
}
```

È un contratto tecnico interno all'app, non un nuovo contratto di dominio o UI. Le stringhe di stato non sono etichette visibili. Una coda dipendente si ferma su errore; uncertain richiede riconciliazione in lettura prima di un nuovo invio. Le regole di indirizzo/calendario/upload sono degli adapter proprietari e non del controller. Nessun retry che adotti automaticamente dati remoti in conflitto.
