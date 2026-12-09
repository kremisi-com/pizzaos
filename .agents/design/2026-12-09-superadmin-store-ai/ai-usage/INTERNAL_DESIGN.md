# Implementazione

Prima dell’invio registrare la richiesta in PostgreSQL. Salvare i contatori validi appena il provider restituisce il JSON, prima della validazione e del deposito dell’immagine. Usare l’identificativo della generazione come chiave univoca. Aggregare il mese solare di Roma dalla data dell’invio. Il processo di migrazione inizializza una sola volta la data di attivazione.
