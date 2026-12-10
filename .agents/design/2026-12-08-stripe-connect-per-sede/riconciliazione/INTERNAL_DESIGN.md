# Progetto interno

- Estendere gli indici provider con ambiente, ambito del conto e ID di intent/rimborso. Determinare i target da riferimenti persistiti. Per gli eventi Connect usare il conto verificato dal payload firmato e controllare la corrispondenza con la titolarità del tentativo. I metadati orientano la ricerca. La coppia conto e riferimento provider autorizza il target.
- Riutilizzare i job durevoli di riconciliazione e ricevute d’evento. Prima degli effetti consultare lo stato attuale del provider con il conto salvato. Usare revisioni e precondizioni canoniche per evitare che una lettura tardiva annulli un esito più recente. Per un rimborso con risposta incerta riprendere il riferimento già assegnato oppure la stessa chiave.
- Contrassegnare come storici i tentativi di piattaforma precedenti al passaggio, compresi quelli riservati in attesa di risposta. Per i casi ambigui ricostruire il conto a partire da evidenza verificabile. Il job resta in recupero se manca la prova. Per una sede sospesa, un nuovo tentativo è bloccato e i riferimenti precedenti conservano la propria titolarità.
- Rendere disponibili anteprima, verifica della migrazione e procedura di sospensione dei nuovi incassi. Per gruppi con pagamenti aperti, completare riconciliazione, annullamento o rimborso secondo il caso prima di aprire la sede al nuovo flusso.

## Verifica

- Un evento ripetuto, fuori ordine o del conto sbagliato non altera importi o destinatari.
- Rimborsi vecchi e nuovi funzionano dopo il cambio del conto attivo.
- La sospensione lascia operativi i recuperi dei movimenti esistenti.
