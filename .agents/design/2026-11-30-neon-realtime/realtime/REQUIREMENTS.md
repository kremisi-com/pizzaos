# Requisiti osservabili

Dopo commit di modifica catalogo, ordine, gruppo, wallet, email, consegna o accessi, solo i soggetti autorizzati ricevono una revisione cambiata. Nessun segnale dopo rollback. Catalogo pubblico separato da dati operatori; revoca rimuove accesso. Ospite gruppo usa la capability HttpOnly senza esporla. Una revisione non contiene contatti, pagamenti o payload ordine. Due cambi rapidi producono stato finale senza fetch parallele obsolete. Nessuna lettura periodica dei dati durante quiete; rinnovo autorizzazione prima scadenza è ammesso. In caso disconnessione si riallinea stato autorevole.

Una lettura pura osserva un intero stato committato, senza attendere un writer non committato e senza pubblicare revisioni, generare job o aggiornare lo snapshot. Modificare accidentalmente il risultato restituito non modifica una successiva lettura. Anche con cache già popolata, un database indisponibile produce errore: non si restituisce una copia locale come dato autorevole. Le operazioni che richiedono mutazioni, riserve o migrazione di dati mantengono la transazione serializzata.

L'eliminazione del polling conserva anche gli aggiornamenti determinati dal tempo: il primo confine tra slot, inizio/fine coupon e cambio di giorno locale programma un solo riallineamento. Il cambio di giorno aggiorna finestre di calendario e statistiche per data anche senza scritture. Un cambiamento dell'uso di un coupon che modifica il preventivo o i conteggi operativi invalida il relativo topic; nessun contatto o codice coupon viene trasmesso nello stream.

