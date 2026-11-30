# Requisiti osservabili

Tutti gli aggiornamenti operativi arrivano da push; nessun setInterval HTTP o EventSource nelle nove sorgenti operative. Caricamento, azioni, focus/reconnect e rinnovo restano leciti. Dopo revoca rider/gruppo il vecchio ambito si chiude. Stato ordinazione non avanza da timer client. L'utente che chiude/ricarica/cambia sede o pagina con autosave dirty/saving/failed riceve conferma; annullare conserva modifiche/coda, confermare consente uscita senza affermare salvataggio. Nessuna conferma quando già salvato.

