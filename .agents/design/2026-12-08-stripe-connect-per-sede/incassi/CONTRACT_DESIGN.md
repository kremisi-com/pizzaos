# Contratto pubblico

Estendere i contratti esistenti di disponibilità carta e recupero dei pagamenti per preventivo individuale, gruppo, aggiunte e mance. Mantenere separati importi dell’ordine e mancia.

```ts
type StoreCardAvailability =
  | { available: true; accountId: string }
  | { available: false };
type CardAttemptContext =
  | { scope: "connected"; accountId: string }
  | { scope: "historical_platform" };
interface CardConfirmation {
  context: CardAttemptContext;
  clientSecret: string;
  authenticationRequired?: boolean;
}
```

Il backend emette la disponibilità a partire dalla sede canonica prima del montaggio dei campi carta. Al submit la verifica si ripete. Il risultato di creazione o recupero restituisce, quando serve conferma, il contesto del tentativo e il segreto effimero. Il contesto di piattaforma riguarda il recupero di tentativi esistenti. Il client può rimontare Elements con il contesto corretto dopo un cambio sede. L’input del cliente conserva la selezione del metodo e l’identità dell’operazione già previste; la scelta del conto resta autorevole sul server. L’indisponibilità della carta è un esito esplicito, non un contesto implicito.
