# Requisiti osservabili

Ogni mutazione che richiede esecuzione futura viene salvata solo se il dispatcher è ammesso. Non disponibile entro3s: rollback e503, retry stessa chiave sicuro. Il lavoro prosegue a browser chiusi, senza scansioni globali periodiche. Un job scaduto/superato non applica effetti. Retry di pagamento/rimborso non duplica effetti; email ordinate per ordine/destinatario. Errori incerti gruppo producono diagnostica sanitizzata. Le GET non avviano riconciliazione Stripe. Workflow contiene solo ID opachi, non clientSecret/contatti/token.

La conferma autorevole che un intento carta è stato annullato termina le riconciliazioni automatiche di quell'intento. Ordine annullato e pagamento fallito conservano l'identificativo provider per lo storico; questo ID non deve causare retry perpetui dopo la certezza dell'annullamento. La conoscenza dell'esito sopravvive al salvataggio e al riavvio. La regola vale anche per gli intenti delle aggiunte: uno ancora incerto mantiene il lavoro necessario, quelli già confermati non vengono riletti continuamente.

Uno snapshot precedente privo di tale certezza non viene considerato concluso soltanto perché mostra cancelled/failed. Risposte processing/failed non equivalgono a cancellazione confermata, né lo sono timeout o errori del provider: si conserva il retry sullo stesso intento. Un incasso tardivo segue il rimborso idempotente previsto e resta in lavoro finché il rimborso è pendente. Nessun dato economico viene eliminato per rendere terminale il job.

