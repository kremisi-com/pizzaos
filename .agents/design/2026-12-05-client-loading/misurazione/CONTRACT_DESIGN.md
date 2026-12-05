# Contratto proposto: evidenze di caricamento

Owner: test e composizione client. Non è un nuovo port di dominio né un SDK di analytics.

Stub di interfaccia del report, da concretizzare dopo autorizzazione:

```ts
export interface LoadingSample {
  scenario: string;
  build: string;
  evidence: "local-fixture" | "local-service" | "online";
  navigation: "cold" | "warm";
  usableAfterMs: number;
  requests: readonly RequestSample[];
}
export interface RequestSample {
  resource: "session" | "stores" | "context" | "catalog" | "orders" | "contact" | "subscription";
  cause: "navigation" | "invalidation" | "retry" | "reconnect";
  durationMs: number;
  outcome: "success" | "failure" | "cancelled";
}
/** Produce solo statistiche di campioni della stessa classe comparabile. */
export declare function summarizeLoading(samples: readonly LoadingSample[]): LoadingSummary;
export interface LoadingSummary {
  count: number;
  medianMs: number;
  p95Ms: number;
}
```

Precondizioni: unità temporali e inizio task coerenti; campioni non negativi e stessa classe. Classi eterogenee devono produrre errore di validazione anziché una media fuorviante. Postcondizione: nessuna scrittura operativa, nessun body/header sensibile nel report. Esempio: 20 ritorni caldi non vengono mescolati ai 20 ingressi freddi.
