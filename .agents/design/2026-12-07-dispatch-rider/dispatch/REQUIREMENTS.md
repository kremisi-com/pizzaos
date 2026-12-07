# Requisiti

- Per un ordine a domicilio Pronto, Avvia consegna apre una scelta singola e attende la conferma. Annulla ed Escape chiudono la scelta senza scritture.
- L'elenco contiene solo i rider abilitati della sede. Precedenza del suggerimento: rider già assegnato e abilitato, unico abilitato, rider dell'ultima consegna completata con assegnazione se ancora abilitato. Una consegna manuale non fornisce un rider per lo storico. Se nessuno è suggeribile, l'operatore seleziona un'opzione.
- Senza rider è sempre selezionabile e non è preselezionato. La conferma esplicita rimuove un'eventuale assegnazione e parte senza GPS.
- La partenza confermata aggiorna ordine e assegnazione insieme. L'operatore deve avere accesso alla sede. Stato o assegnazione cambiati, rider disabilitato o di un'altra sede impediscono la modifica. Le note indipendenti sono preservate. Un ordine già avviato non viene riassegnato dal comando di partenza.
- Dopo un esito incerto, l'admin rilegge l'ordine e l'assegnazione. Un conflitto richiede una nuova conferma consapevole. Una risposta tardiva non cambia la scheda di un altro ordine o sede. La condivisione GPS continua dall'area rider.
