# Salvataggio automatico

Modulo app-local generico, senza regole di sede, inventario o trasporto. L'entry point `index.ts` espone `createAutosaveController`, i contratti e `useAutosaveController(initial, adapter)`, che restituisce `{ controller, snapshot }`. Il proprietario dell'editor mantiene identità della risorsa, trigger, validazione, trasporto, confronto semantico e rebase a tre vie nell'adapter.

`setDraft` aggiorna soltanto la bozza. `enqueue` richiede un salvataggio e accorpa l'ultima richiesta in attesa; esiste una sola richiesta attiva. `canSave=false` conserva `pending` senza timer: un successivo invio esplicito riprende la coda. La snapshot resta stabile fino alla prossima transizione e `subscribe` supporta gli external store React.

La risposta canonica aggiorna baseline, bozza e richiesta accodata soltanto dopo tutti i rebase. Un conflitto conserva la bozza e arresta la coda. Errori noti e `false` richiedono un tentativo esplicito; gli errori non classificati sono `failed`. Un esito `uncertain` conserva la richiesta originale: `retry` e `enqueue` riconciliano prima quella richiesta, anche quando la nuova bozza è diversa. Solo la prova `confirmed` o `unapplied` permette di proseguire; nessun retry automatico con nuove precondizioni.

`receiveRemote` adotta dati soltanto a editor pulito, senza coda, errore o richiesta. `reset` è esplicito e rifiuta una richiesta attiva. `dispose` impedisce ulteriori mutazioni, notifiche e richieste accodate. Il hook mantiene il controller tra render e usa callback adapter aggiornate; il rilascio differito distingue il vero unmount dal ciclo cleanup/setup di StrictMode. L'owner deve montare un editor distinto quando cambia risorsa.
