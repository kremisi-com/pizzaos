# Confine con storico, paginazione e retention

Lo storico consuma il medesimo writer/storage canonico di checkout-api. Non leggere `individual_ordering_state` o il manifest di conversione per servire pagine, non copiare il ledger economico in una seconda autorità e non importare gli interni dal client/admin. L'entry point del servizio è `entity-ordering-repository.ts`; i contratti server di lettura sono `OrderingSelection`/`OrderingRepository.read` e i contratti HTTP restano proprietari dei servizi.

## Disponibile nell'incremento

- Ordine `ordering-orders` con ID dominio, revisione e date originali nel documento; aggiunte con identità propria. Quote/prezzi/composizioni acquistati restano snapshot economici locali. L'indice `ordering_entity_order_index` espone id, store_id, customer_id, status, payment, slot_id/slot_starts_at, created_at, group_id, submitted_at, is_group, needs_work. Gli indici correnti filtrano sede/cliente/stato e ID; non esiste ancora un indice dedicato all'ordinamento cursor per data.
- Gruppi, partecipanti e pagamenti hanno ID stabili; `ordering_entity_group_index` e `ordering_entity_group_orders` conservano collegamenti anche a ordini precedenti e permettono lookup provider multi-target. Le chiavi idempotenti non devono cambiare ambito durante l'archiviazione.
- Journal analytics posseduto dal modulo analytics: timestamp terminale originale, totale e rettifiche senza duplicare la transizione. Ordini terminali senza journal non vengono retrodatati. Non usare il solo createdAt come data di completamento.
- Outbox e code hanno ID, ordine destinatario/sottoscrizione, stato/lease e generazione di appartenenza. Job/intenti e ricevute webhook sono relazionali. Terminalità operativa, assenza di lavoro futuro e cancellabilità sono concetti diversi: un rimborso o una quota possono richiedere attività dopo completed/submitted.

## Progettazione parallela e integrazione

L'altra attività può definire UX, filtri, forma delle pagine/cursori, esclusioni e requisiti di archiviazione senza aspettare la pubblicazione. L'implementazione SQL si integra dopo questo modello: aggiungere ordinamento stabile e indici coerenti con il cursore approvato (scope autorizzato, data originale, ID di spareggio), limiti e selezioni bounded nello stesso owner. Aggiornare in una sola modifica servizio, chiamanti e test. Nessun offset o durata di retention viene introdotto qui implicitamente.

Prima di rimuovere o archiviare un'entità verificare legami economici, idempotenza, provider, quote, riserve, capacità, movimenti/crediti, outbox e lavoro durevole ancora recuperabile. Completed continua a occupare la fascia originaria secondo il comportamento corrente; togliere il documento dallo storico non autorizza liberazione di capacità o punti. I totali/indici derivati mantengono un solo writer, con ricostruzione amministrativa soltanto a scritture ferme o protetta dal lock manutenzione.

La fonte congelata è un'evidenza del confronto e della finestra di recupero, non una sorgente di storico. Nessuna cancellazione o durata è autorizzata dal refactoring. La sua dismissione richiede una migrazione esplicita, backup verificato e adeguamento dei comandi di controllo che oggi usano l'hash della fonte congelata; non cancellarla direttamente mentre pausa/resume/rollback ne dipendono. Nessuna duplicazione canonica permanente viene progettata per il piano storico.
