# Requisiti della prima tranche Magazzino

- Un operatore della sede può passare da 0 a 100 usando la scorta attesa, anche ad ordini aperti. Anche una scorta non tracciata può diventare numerica. Il passaggio inverso è fuori da questa tranche.
- Se la scorta è cambiata da 20 a 19, un comando con valore atteso 20 fallisce e preserva 19. Il cambio di nome, prezzo dell'extra o scorta di un altro ingrediente non fa fallire il comando e resta salvato.
- Una scorta numerica inferiore alle riserve di ordini individuali o di gruppo è rifiutata. Zero è una scorta valida e applica la politica di disponibilità vigente.
- Il cliente MCP può rileggere la quantità persistita. Se perde una risposta, legge con la stessa sede e lo stesso ingrediente prima di decidere come procedere. Una rilettura uguale al valore richiesto verifica lo stato osservabile, senza attribuire una scrittura specifica. Una rilettura discordante resta da risolvere con l'operatore.
- Il rifiuto non modifica alcun dato. Cliente, rider e operatore di un'altra sede non possono usare il comando. Client e pannello condividono la stessa scrittura del servizio.
- La risposta è limitata a sede, ingrediente, scorta e identificativo di correlazione quando disponibile. La traccia HTTP distingue l'esito applicativo del comando, anche quando il trasporto MCP risponde 200.
