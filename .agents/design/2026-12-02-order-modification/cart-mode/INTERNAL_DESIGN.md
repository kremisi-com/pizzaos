# Disegno interno

Composizione: rilevare draft modifica attraverso storage/focus, instradare le tre viste alla feature; ingresso da storico con guardie server/account/gruppo/pagamenti. Carrello standard mai riscritto per entrare/uscire.

Feature: storage validato usando copyIndividualCart/isIndividualCart, id sessione contro scritture stale, TTL sette giorni. Screen rilegge dati canonici; OperationalMenu per aggiunte, CartProductRow senza callback per snapshot, IndividualCartScreen con presentazione adattabile per nuove righe. Condividere il pagamento aggiunte già esistente, conservando idempotenza e reconcile. CSS locale usa token e stili carrello; nessun selettore dipendente da antenato di altra schermata.

Checklist: ingresso e ripristino; nuove righe soltanto; navigazione/reload; snapshot immutabili; quote invalidata; delta canonico e recupero; transizioni bloccate; niente dati sensibili; responsive; documentazione/test/commit/push.
