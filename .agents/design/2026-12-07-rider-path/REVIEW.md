# Verifica del percorso rider

Andrea ha approvato l'origine dal GPS, la priorità alla distanza tra fasce, il mantenimento delle consegne in corso, il fallback dalla sede e il tester con scenari simulati per operatori di sede e superadmin.

Il servizio proietta le coordinate della sede nella lista rider. La lista e il tester condividono il calcolo locale. L'accesso del tester riusa le sessioni operative senza creare nuove scritture.

- I test di contratto e HTTP coprono percorso minimo, parità, code lunghe, fallback, aggiornamento della lista, risposte GPS tardive e coordinate canoniche.
- Il browser verifica il riordino della lista aperta dopo assegnazione, riassegnazione, completamento e annullamento. La prova a due host verifica i ruoli, il blocco della demo e la simulazione con aggiunta e rimozione di tappe.
- Il tester è stato ispezionato localmente a 1440 e 390 pixel. I test di browser usano gli account della fixture locale.

Le verifiche locali non costituiscono prova di autenticazione sul pilota online.
