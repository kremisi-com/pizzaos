# Contratto proposto: disponibilità dei dati in UI

Le props precise vanno adattate agli entry pubblici esistenti; il contratto di comportamento è indipendente dal componente grafico scelto.

```ts
export type DisplayAmount =
  | { kind: "pending" }
  | { kind: "estimate"; cents: number }
  | { kind: "verified"; cents: number };
export type IdentityStatus = "pending" | "guest" | "authenticated" | "error";
export interface LoadingFeedbackProps {
  state: "loading" | "refreshing" | "error";
  hasUsableContent: boolean;
  /** Ritenta solo letture; nessuna mutazione economica implicita. */
  onRetry?: () => void;
}
```

Precondizioni: verified deriva soltanto dal preventivo/pagamento autorevole applicabile; estimate dal catalogo corretto e completo per le righe. `pending` non ha un valore numerico. `verified: 0` è valido, non equivale a pending. Guest richiede una risposta di sessione riuscita senza attore; una lettura fallita non può produrre guest.

Postcondizioni: testo/azioni riflettono la disponibilità reale dei dati; azioni economiche conservano tutti i blocchi previsti; nessuna quote o scrittura parte dal solo rendering di errore/retry. Dati precedenti solo se ammessi dallo scope corrente.

Esempi: importo mancante → nessun prezzo sostitutivo; quote zero → totale zero confermato; sessione errore → recupero lettura, nessuna identità presunta. Il testo e l'aspetto nuovi sono una scelta UX da presentare ad Andrea, non approvata da queste firme.
