# Requisiti osservabili

Dopo commit di modifica catalogo, ordine, gruppo, wallet, email, consegna o accessi, solo i soggetti autorizzati ricevono una revisione cambiata. Nessun segnale dopo rollback. Catalogo pubblico separato da dati operatori; revoca rimuove accesso. Ospite gruppo usa la capability HttpOnly senza esporla. Una revisione non contiene contatti, pagamenti o payload ordine. Due cambi rapidi producono stato finale senza fetch parallele obsolete. Nessuna lettura periodica dei dati durante quiete; rinnovo autorizzazione prima scadenza è ammesso. In caso disconnessione si riallinea stato autorevole.

