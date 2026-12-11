# Riesame dell'incremento

L'incremento comprende l'acquisizione outbox, migrazioni operative e analitiche, sincronizzazione separata, read model per la scheda Admin, forecast per fascia, Dot con aggregati e proposta di prezzo confermata. La telemetria richiede il rilascio esplicito nell'ambiente test.

Le verifiche locali esercitano PostgreSQL 18, conservazione del giornale operativo, parità con rettifiche, reset e replay, permessi di sede/marchio, snapshot previsti, revisione del listino, contratto MCP e rendering Admin. Il test di indisponibilità e rilettura mantiene distinta la disponibilità dell'ordinazione da quella del warehouse.

Restano da misurare nell'ambiente online latenza, ritardo fonte-pannello e qualità delle previsioni con storico rappresentativo. L'associazione dei marchi e le credenziali dei processi si configurano nel rilascio del pilota. Movimenti/costi, consensi per la telemetria oltre il test e le altre fonti operative future hanno incrementi propri.
