# Analytics & AI

La scheda operativa mostra vendite, ordini e prodotti per sede. Se il servizio autorizza il riepilogo di marchio, l'operatore può estendere la visualizzazione alle sole sedi autorizzate dello stesso marchio. Accanto alle statistiche del warehouse indica aggiornamento e copertura. Carico e previsioni per fascia mostrano capacità, ordini osservati o attesi e l'intervallo stimato quando disponibile.

La composizione inietta il port pubblico `PilotAnalyticsApi` e passa i nomi e i fusi delle sedi già disponibili all'operatore. L'adapter usa il proxy same-origin senza cache. Il servizio applica i permessi a ogni richiesta. La scheda aggiorna il rapporto ogni minuto quando è visibile e conserva la selezione durante l'aggiornamento. La dashboard conserva la lettura del rapporto operativo. La scheda usa lo stesso rapporto se il warehouse della sede è indisponibile o il servizio precedente non espone l'endpoint avanzato. Un rifiuto di accesso non attiva il ripiego.

Se il servizio restituisce le interazioni della sede, la scheda raggruppa impressioni e clic per menu e revisione del layout. Il colore illustra la quantità di impressioni e il rapporto clic su impressioni. Una posizione senza impressioni mostra il conteggio dei clic e lascia il rapporto indeterminato. Un elenco troncato resta riconoscibile.

Con dati correnti e Dot abilitato dal servizio, l'operatore sceglie una domanda guidata su vendite, prodotti o fasce. La richiesta eredita periodo e ambito della scheda e la risposta espone aggiornamento e versione dei dati. Un nuovo periodo, ambito o insieme di sedi autorizzate rende invisibile la risposta precedente.

Con dati correnti e ambito sede l'operatore può preparare una proposta per un prodotto in classifica, inserire un prezzo in euro e valutarne la motivazione. La conferma richiede una seconda azione esplicita sul riepilogo del prezzo corrente e proposto. Il port rilegge l'esito prima di mostrare l'applicazione o consentire un altro tentativo. Il cambio di sede scarta le risposte della sede precedente. Il cambio di ambito mantiene il prezzo in bozza per la sede corrente.

Verifiche locali:

```powershell
pnpm exec vitest run apps/admin/src/test/pilot-analytics.test.tsx apps/admin/src/test/pilot-analytics-warehouse.test.tsx
```

Le previsioni settimanali sono visibili per la sede corrente quando il servizio restituisce i nuovi aggregati. Il dettaglio separa pranzo e cena, domanda, capacità forno e carichi per reparto. Le prenotazioni sono incluse nel totale stimato. Gli scenari di picco al 20% e al 40% sono simulazioni. I consuntivi distinguono il giorno previsto e l’anticipo, con errore assoluto solo quando entrambi i valori sono disponibili. La tabella per fascia resta separata.

Il confronto turni usa i minuti medi indicati dal gestore per ciascuna consegna, incluso il rientro. Stima il rapporto tra minuti coperti e richiesti per servizio, senza simulare la puntualità dei singoli giri. La proposta a ore costanti sposta un posto tra servizi di uguale durata soltanto se il servizio di origine conserva capacità sufficiente. Il confronto esclude fasce personalizzate e turni nominativi sovrapposti. La conferma richiede il permesso del titolare, i valori iniziali di calendario e regole, una verifica esplicita e una rilettura in caso di esito incerto.
