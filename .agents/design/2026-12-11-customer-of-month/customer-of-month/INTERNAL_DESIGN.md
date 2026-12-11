# Disegno interno

- Conservare configurazione e risultato nei documenti engagement già migrati. La configurazione conserva la prima competenza pianificata e la generazione del Workflow. Calcolare i confini UTC dal calendario della sede e recuperare le competenze maturate dall'attivazione, in ordine.
- Aggregare il journal fedeltà e il conteggio degli ordini completati nel repository entity, per sede e intervallo chiuso a sinistra. Il worker usa il sender per valutare disponibilità e preferenze. La callback di assegnazione rilegge configurazione, classifica e consenso dopo i lock e rinvia una lettura diventata obsoleta. La chiave sede/mese serializza i worker.
- Mutare coupon o promozione tramite le funzioni proprietarie. Il hook PostgreSQL scrive esito, richiesta di notifica e revisioni nella stessa transazione. Una ricevuta confermata torna prima di ulteriori mutazioni. Un errore del commit annulla anche il premio.
- Una promozione riservata assegna un'istantanea al vincitore e ha un unico ID di attivazione. Il motore esistente conserva proprietà, prezzo, configurazione, prenotazione e consumo. Le proiezioni pubbliche escludono modelli e premi.
- Il worker invia fuori dalla transazione, dopo claim su documento e consenso. Il sender conserva la ricevuta per chiave di canale. Dopo un'interruzione il worker riconcilia la ricevuta esistente. Una chiave senza ricevuta può riprendere la stessa richiesta soltanto dopo la scadenza del claim.

Verificare calendario, ranking, preferenze, unicità di esito/premio/notifica, riservatezza dell'offerta, uso singolo al checkout, recupero dopo errori e autosalvataggio.
