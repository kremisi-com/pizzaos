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

## Integrazioni e sandbox

Checkout API autorizza solo il titolare della sede provisionata, inclusa la sede pilota adottata. POST stores/:id/connect riceve new o existing e restituisce un URL temporaneo. Per existing il consenso OAuth Standard richiede ambiente corretto, read_write e stato monouso del titolare. Nessun aggiornamento automatico delle capacità dei conti esistenti. Un altro conto non può sostituire quello salvato.

Per new la creazione è riservata sulla registrazione sotto lock prima della chiamata esterna. Lo stato temporaneo della procedura è esclusivo con OAuth. Dopo una risposta incerta si rilegge la sede e si usa solo la stessa chiave entro la finestra di idempotenza, oltre si blocca per riconciliazione. Il salvataggio atomico di conto, stato, fine procedura ed eventuale attivazione precede il link. Un errore del link o un doppio clic non crea un secondo conto. Le risposte tardive non cambiano la sede selezionata.

Accettazione critica con Stripe simulato e PostgreSQL locale. Un nuovo conto test richiede carte e Satispay prima del link, anche sulla sede adottata. Il rifiuto della capacità facoltativa lascia proseguire le carte. Stripe raccoglie i requisiti. Carte attive con addebiti e accrediti abilitati bastano per ready, Satispay richiede conferma separata al pagamento. Un collaboratore, un callback ripetuto e un tentativo di sostituzione non devono modificare il collegamento.

### Dipendenza della capacità carta

Regressione critica rilevata su Stripe Acacia nel pilota. La creazione deve richiedere insieme card_payments e transfers. Verificare il corpo HTTP effettivo anche dopo un rifiuto 400 e un nuovo tentativo sulla stessa sede. Nessun movimento di fondi, nuovo endpoint di pagamento, aggiornamento del conto esistente o cambio della chiave di idempotenza. Satispay resta una richiesta separata in test.

### Ripresa dopo il rifiuto della richiesta senza transfers

Rischio critico per la creazione di conti. Si mantiene POST connect new del titolare di una sede predisposta. Solo per sandbox senza conto, entro la prenotazione e sotto lock, dopo il conflitto di idempotenza Stripe sui parametri correnti si verifica la risposta della richiesta precedente con parametri originari e medesima chiave. Se ritorna un conto si usa solo quello. Se Stripe conferma l'esatto 400 per transfers mancante con `Idempotent-Replayed: true`, registrare in modo durevole il passaggio a una sola chiave corretta prima di usarla. Nessun reset della scadenza. Nessun passaggio per errori diversi, risposte incerte, scadenza o produzione.

Accettazione pubblica con Stripe simulato. Il titolare già bloccato riprende dalla sede senza intervento manuale. Un timeout durante il recupero non autorizza una nuova chiave. Una risposta persa dopo la creazione corretta permette di riprendere solo con quella chiave. Doppio clic e cambio di titolare non consentono sostituzioni. OAuth, conti esistenti, capacità facoltativa e incassi restano invariati.

Regressione critica Acacia osservata nel collaudo di #57. L'errore originale può contenere anche la frase con il collegamento Stripe alla documentazione sulle carte. Accettare la risposta completa osservata e la forma breve già coperta. Rifiutare altri suffissi, errori di tipo diverso o privi di conferma del replay. Restano invariati titolarità, scadenza, blocco e persistenza della scelta. Verificare tramite SDK e HTTP simulato prima del nuovo collaudo sandbox.
