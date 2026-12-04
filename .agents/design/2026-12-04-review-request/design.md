# Richiesta recensione Google dopo ordine

Automazione per sede posseduta da customer-engagement, configurata in Marketing. Dopo primo completamento di consegna o ritiro, consenso email richiesto, invio alle 10 locali del giorno successivo. Massimo una richiesta pendente/incerta per cliente/sede e 180 giorni dall'ultimo invio riuscito. Disattivare non annulla le pendenti. Nessuna retroattività. Testo approvato fisso, link e identità congelati. Invio fallito certo/servizio non disponibile: prossima mattina; incerto: sola riconciliazione.

L'ordine, prenotazione e ammissione workflow condividono la transazione PostgreSQL autorevole. Provider fuori lock. Nessun fallback push o invio promozionale remoto nel lavoro locale.
