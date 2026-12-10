# Contratto pubblico

Il contratto Admin espone solo lo stato di collegamento autorizzato per sede. La selezione della sede è esplicita nella richiesta. I valori mostrati sono proposti nel design, con copy italiano da concordare durante l’implementazione.

```ts
type StoreStripeReadiness = "unlinked" | "action_required" | "pending" | "ready" | "restricted";
interface StoreStripeStatus {
  revision: number;
  enabled: boolean;
  readiness: StoreStripeReadiness;
  canAdoptExisting?: boolean;
}
interface StoreStripeAdminApi {
  /** Restituisce la configurazione della sede per un operatore autorizzato. */
  read(storeId: string): Promise<StoreStripeStatus>;
  /** Rilegge Stripe al ritorno dall’onboarding o su richiesta del gestore. */
  reconcile(storeId: string): Promise<StoreStripeStatus>;
  /** Registra l’abilitazione del team. Ripetendo il comando confermato restituisce lo stato canonico. */
  setEnabled(storeId: string, input: { enabled: boolean; expectedRevision: number }): Promise<StoreStripeStatus>;
  /** Avvia o riprende la procedura Stripe del conto associato alla sede. */
  startOnboarding(storeId: string, input: { requestId: string }): Promise<{ redirectUrl: string }>;
  /** Il team verifica e poi conferma il conto già configurato per la sede. */
  adoptExisting(storeId: string, input: { expectedRevision: number; confirm: boolean }): Promise<{ accountId: string; status: StoreStripeStatus }>;
}
```

Il team PizzaOS può cambiare l’abilitazione. Un gestore autorizzato usa il link solo per una sede abilitata. Revoca dei permessi o cambio di sede richiedono una verifica nuova. Un conto non pronto restituisce il relativo stato, anche dopo il ritorno da Stripe. Ruoli non autorizzati ricevono un errore di accesso e una revisione incompatibile produce conflitto. I comandi richiedono tutti i campi, con valori nulli rifiutati. Il link è effimero e leggibile solo dal richiedente autenticato. Nessun account ID arbitrario è accettato dal normale avvio Admin.
