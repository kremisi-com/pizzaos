# Analytics operative

Owner: modulo analytics del checkout-api per journal e aggregazioni; admin per filtri e presentazione. Copre la parte persistente di F19, D59/D60. Il rapporto originario costituisce il riferimento per le cinque metriche.

L'operatore autorizzato sceglie sede e periodo: oggi, ultimi 7/30 giorni inclusi oggi, oppure date personalizzate inclusive. Il servizio usa il fuso IANA della sede (Europe/Rome per vecchie sedi senza fuso), non quello del browser. Restituisce date locali ed estremi UTC con fine esclusa; i cambi d'ora rispettano anche giornate di 23/25 ore.

Il rapporto mostra ordini completati, vendite in centesimi EUR, media ordine arrotondata al centesimo, annullati e prodotti più ordinati. Due completati da 1.200 e 1.801 centesimi producono 2 ordini, 3.001 vendite e media 1.501; annullati e stati intermedi non aumentano le vendite. Carta e contanti completati contano allo stesso modo. Il totale comprende la consegna; non rappresenta utile o saldo contabile.

La data è quella della transizione terminale, non di creazione. Retry, letture e aggiornamenti del rimborso non duplicano conteggi. Il journal è salvato nella stessa transazione dell'ordine e sopravvive al riavvio. Gli ordini storici terminali senza journal non vengono retrodatati usando createdAt.

Per il [carrello condiviso](group-ordering.md), i rimborsi monetari riusciti dopo l'invio riducono vendite e media ordine, conservando conteggio, data di completamento e prodotti della comanda. Esempio: ordine completato da 1.700 centesimi, quota rimborsata da 800 -> 900 centesimi di vendite; rimborso pending/fallito resta a 1.700 fino a esito positivo. Quote annullate prima dell'invio sono già escluse dal totale finale, senza seconda sottrazione. Verifica indipendente: [notifiche, analytics e fedeltà](../../../services/checkout-api/src/group/shared-cart-notifications.contract.test.ts).

I prodotti usano ID, quantità e nome degli snapshot acquistati, indipendentemente dal catalogo corrente. Ordinamento per quantità decrescente, poi ID crescente; nome dallo snapshot più recente nel periodo, a parità istante orderId crescente. Un periodo vuoto produce zeri ed elenco vuoto. Date inesistenti, mancanti/invertite o fuso invalido sono rifiutati.

Sessione assente: 401; cliente/rider senza ruolo operatore: 403. Rapporti non espongono contatti cliente o dati provider. I filtri restano selezionati durante gli aggiornamenti operativi.

[Test aggregazioni e fuso](../../../services/checkout-api/src/analytics/analytics.test.ts), [integrazione HTTP/journal](../../../services/checkout-api/src/pilot-extensions.test.ts), [UI](../../../apps/admin/src/test/pilot-analytics.test.tsx), [browser](../../../tests/e2e/pilot-extensions.spec.ts), [README proprietario](../../../services/checkout-api/src/analytics/README.md). Le prove online di un ordine non certificano tutti i filtri e i casi DST.

## Data warehouse e Dot

La scheda **Analytics & AI** usa il rapporto della sede o il consolidato delle sedi assegnate dello stesso marchio. L'associazione è registrata con data di decorrenza. I dati precedenti al trasferimento di una sede appartengono al marchio del relativo intervallo. Il consolidato somma centesimi e conteggi e ricalcola lo scontrino medio. La classifica identifica ogni prodotto nella propria sede.

Gli aggregati sono pubblicati da un processo indipendente. Una baseline circoscritta conserva le sedi ammesse per la generazione. Solo quelle sedi alimentano gli aggregati e la telemetria, e il consolidato usa l'intersezione con le assegnazioni di marchio e operatore. La scheda mostra la fonte, la copertura e l'ultimo aggiornamento. Oltre 15 minuti di ritardo indica dati non aggiornati. Il riepilogo operativo della sede resta disponibile quando la pubblicazione analitica manca o il servizio precedente espone il solo rapporto originale. La dashboard mantiene il contratto originario. Il passaggio della dashboard alla nuova fonte richiede riconciliazione e attivazione esplicita.

Carico e previsione usano la fascia assegnata e la capacità osservata. Dalle 03:00 locali il processo elabora una volta la previsione per il giorno seguente. La baseline è la mediana delle fasce comparabili dello stesso giorno della settimana nelle ultime otto settimane, con almeno quattro osservazioni. Chiusura, saturazione o copertura assente non diventano zero di domanda. Il servizio conserva i campioni e l'istante di emissione per misurare errore e copertura sui dati successivi.

Dot in Admin usa domande guidate su vendite, prodotti e carico quando è configurato il provider. Riceve una vista limitata dei dati precalcolati. Via ChatGPT sono disponibili quattro strumenti aggregati in sola lettura per la sede autorizzata. Dati mancanti, periodo parziale, cambio di sede e revoca hanno un esito esplicito. La telemetria di test registra impressioni e clic per posizione/revisione, senza identificativi del visitatore. Il pannello mostra il rapporto fra clic e impressioni quando il denominatore è disponibile.

Una proposta di prezzo usa un candidato indicato dall'operatore e le quantità osservate. La bozza dura 30 minuti. La conferma è esplicita e riusa l'aggiornamento autorevole del menu pubblicato, con confronto di prezzo e menu, verifica delle promozioni e commit congiunto del registro della proposta. Dopo perdita di risposta il client rilegge l'esito. I percorsi automatici di listino, il margine per ingrediente e le previsioni scorte restano legati ai futuri contratti operativi.

[Rilascio, ruoli e recupero](../../../services/checkout-api/src/analytics-warehouse/README.md) · [Specifiche](../../design/2026-12-11-analytics-warehouse/design.md) · [Prove PostgreSQL](../../../services/checkout-api/src/analytics-warehouse/service.postgres.test.ts)

## Domanda, produzione e turni

Il campione di checkout distingue prima richiesta misurabile e scelta finale. Le comande manuali entrano nel carico confermato della sede. Non si può ricostruire la domanda rifiutata prima dell’inserimento. Gli spostamenti di orario cambiano il carico promesso. I dati dei prodotti mancanti restano ignoti.

Per sede, servizio e giorno il warehouse preferisce lo storico nativo all’aggregato locale XMenu. Senza quattro osservazioni confrontabili mostra solo gli impegni conosciuti. Confronta cronologicamente ultimo campione, media e mediana di quattro settimane. Gli impegni sono un minimo. Separare ordini, pizze, posti forno e unità dei reparti. L’intervallo osservato e gli scenari +20% e +40% non costituiscono garanzie. Confrontare consuntivi ed emissioni immutabili a parità di anticipo.

Il titolare confronta la copertura in minuti a ore costanti o aggiuntive, indica la durata del giro e conferma esplicitamente le modifiche della settimana successiva. Il servizio verifica permesso, calendario e impostazioni prima di scrivere insieme le eccezioni interessate. In caso di conflitto rileggere il piano. I turni nominativi sovrapposti e i servizi con fasce personalizzate sono esclusi. La puntualità effettiva richiede misure in servizio. [Criteri di verifica](../../design/2026-12-17-operator-demand/validation.md).
