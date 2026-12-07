# Disegno interno del servizio

Il servizio usa una riga di condivisione per account con versione opaca, tappa e sessione opzionali e ultimo campione sovrascritto. Le mutazioni serializzano per account e usano i lock operativi di ordine e rider. Il servizio rilegge l'assegnazione dopo il lock. La revoca canonica usa la stessa transazione dell'ordine o del rider. La relazione con la sessione elimina la posizione al logout. Il topic `delivery-tracking` nella tabella delle revisioni entra nella query Neon del cliente autenticato.

Verificare versione e sessione, tappa unica, autorizzazione per sede e ordine, scadenza server, rollback e assenza di coordinate nella revisione.
