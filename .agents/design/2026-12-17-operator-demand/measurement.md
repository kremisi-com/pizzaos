# Domanda osservata e storico locale

## Fase 5

Checkout API misura solo le sessioni già ammesse. Nessun campo personale, testo della comanda o dettaglio prodotto viene copiato. La prima preferenza espressa congela anche le quantità richieste in quella fascia. Senza preferenza vale il carrello più recente prima della conferma. La scelta finale può cambiare fino alla conversione. I tentativi non sono vendite. Un tentativo a carico nullo è distinto da una misura mancante. Il campione comprende pizze, posti forno e quantità per ID di reparto, con contatore delle sessioni misurabili e delle sessioni completamente assegnate. Non stimare il carico mancante.

La chiave sede e sessione governa il singolo aggiornamento condizionale. La scadenza dopo 24 ore cancella la sessione e somma gli aggregati in un solo comando SQL. Verificare retry, prima preferenza spostata, doppia scadenza concorrente, sedi distinte e campioni storici senza quantità. La produzione confermata proviene dagli ordini canonici, mai dalla somma dei tentativi.

## Fase 6

Laboratorio Python locale su file esterni alla repository. Controllare schema, sovrapposizioni, riconciliazione importi e copertura prodotto. Formato JSON versione 1 con fonte xmenu, copertura e fasce locali di quindici minuti per modalità. Nessun identificativo o altro campo libero negli aggregati. Il comando amministrativo importa per singola sede esplicita solo nel warehouse locale in transazione. Una replica identica non aggiorna la data di acquisizione. Rifiutare i conflitti e ripetere una lettura dopo esito incerto. Nessuna scrittura economica, anagrafica o operativa. Prove soltanto con dati sintetici. Nessuna esposizione MCP di sessioni o importazioni.
