# Requisiti osservabili

Tutti gli aggiornamenti operativi arrivano da push; nessun setInterval HTTP o EventSource nelle nove sorgenti operative. Caricamento, azioni, focus/reconnect e rinnovo restano leciti. Dopo revoca rider/gruppo il vecchio ambito si chiude. Stato ordinazione non avanza da timer client. L'utente che chiude/ricarica/cambia sede o pagina con autosave dirty/saving/failed riceve conferma; annullare conserva modifiche/coda, confermare consente uscita senza affermare salvataggio. Nessuna conferma quando già salvato.

Nel Profilo le modifiche consecutive del calendario restano editabili durante il salvataggio. Se una risposta canonica aggiorna la revisione della settimana mentre un'altra modifica è in coda o arriva nello stesso passaggio di interazione (blur e clic su una nuova azione), il salvataggio successivo conserva i valori dell'utente e usa la revisione canonica appena ricevuta. Non deve produrre un conflitto contro un precedente salvataggio dello stesso form. Una vera modifica concorrente esterna resta soggetta al normale confronto di configurazione: errore e bozza vengono conservati, senza retry automatico che sovrascriva il remoto.

Il collaudo conserva la regola già approvata del dettaglio pizza: la voce di Magazzino dell'impasto non compare tra gli ingredienti visibili, mentre i suoi allergeni e i consumi autorevoli rimangono. Questo vale anche sul catalogo pubblico che omette le dosi. Le ricette dei menu precedenti continuano a presentare i propri ingredienti ordinari. Nessuna deduzione da nomi o ID commerciali.

