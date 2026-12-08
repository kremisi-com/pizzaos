# Progettazione interna

Usare il lock PostgreSQL della registrazione per rinnovo, aggiornamenti al cliente, carta e selezione delle fatture. Confrontare i campi scalari richiesti con il dato Stripe corrente. Registrare la sostituzione IVA prima degli effetti, con chiave idempotente per creare la nuova voce e letture del cliente prima di eliminare quella precedente. Riprendere la sostituzione dalla stessa operazione anche dopo una risposta persa.

Mantenere gli intenti Stripe esistenti di fattura e usare Elements solo al momento dell'azione. Esporre i segreti client per una singola azione autorizzata, senza persistenza. Riusare la proiezione Billing per pagamenti confermati e la riconciliazione dei webhook. Il proxy admin applica i controlli di origine esistenti. L'interfaccia aggancia ogni editor alla sede, salva solo campi cambiati e usa la riconciliazione degli esiti incerti.
