# Data warehouse per Analytics & AI

Il pannello espone una sede o le sedi autorizzate dello stesso marchio. Rende disponibili vendite, performance prodotto, carico per fascia e la previsione del giorno seguente. Il target di freschezza durante il servizio è 15 minuti. Dot legge gli stessi aggregati con il consenso di una sede per collegamento ChatGPT. Le proposte vengono confermate in Admin.

L'ordinazione mantiene la responsabilità per ordine, pagamenti, menu e prenotazioni. Un outbox scritto nel commit locale alimenta un warehouse PostgreSQL separato per ambiente. Il processo di importazione applica rettifiche, pubblica aggregati coerenti e assorbe duplicati, ritardi e reset. Il giornale originario resta disponibile alle dipendenze operative e al confronto prima del cambio di fonte.

Grane iniziali: vendita e rettifica per ordine, quantità per riga acquistata, transizione ordine, capacità e comande per fascia di sede, previsione emessa per sede e fascia. Clic e impressioni, scorte con movimenti e costi, fiscalità e consegne sono estensioni alimentate dagli owner quando esiste la relativa fonte. Nessuna risposta analitica presenta margini senza costi o statistiche su interazioni mai osservate.
