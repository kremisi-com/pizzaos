# Contratto di collaudo

Usare le API pubbliche e le schermate ordinarie. La configurazione test determina ambiente, sede A, sede B e SHA candidata. Ogni prova restituisce un verbale ripetibile.

```ts
interface SandboxScenarioEvidence {
  commit: string;
  scenario: string;
  storeRef: string;
  paymentRef?: string;
  chargeRef?: string;
  accountRef?: string;
  webhookResult?: number;
  result: "passed" | "failed" | "unverified";
}
```

Un addebito è confermato quando Stripe lo restituisce sul conto atteso e PizzaOS ne espone lo stato autorevole. Verificare che l’altro conto non possa leggere lo stesso addebito e che il conto piattaforma non presenti l’incasso del tentativo. Conservare solo identificativi, esiti e importi. Nessun segreto, dato di carta o dato KYC nel verbale.
