# Manutenibilità e verifiche finali

## Requisiti

Base e936d9de, rischio critico. Invarianti dei flussi F05, F08, F09, F11, F17 e F23. Nessun nuovo testo, prodotto, canale o potere. Verificare che due attori che usano la stessa chiave non condividano una ricevuta. I tentativi con la stessa identità devono ritrovare il proprio risultato. Le riserve, la capienza e il rimborso rimangono atomici nei rispettivi confini. Un utente estraneo non può ottenere il carrello privato. Accesso fallito, risposta incerta e modifiche concorrenti devono preservare le bozze e le precondizioni originarie. Conservare le regole e le prove storiche. Verificare i quattro fallimenti preesistenti sulla versione pubblicata.

## Contratti

Nessuna nuova mutazione, migrazione o API. I tipi pubblici, gli errori HTTP, le regole di autenticazione, i progetti MCP e gli esiti economici restano invariati. Ogni lettura dello storage mantiene la connessione, la fase e la selezione del chiamante. Nessuna cache tra transazioni. I controlli incrementali devono respingere un peggioramento misurabile sul codice nuovo e lasciare espliciti i limiti statistici.

## Struttura prevista

- apps/client e apps/admin mantengono le proprie feature. I rispettivi hook e trasformazioni locali non attraversano applicazioni.
- services/checkout-api/src mantiene la composizione e i contratti. Il catalogo, la validazione e le politiche economiche restano nell’API.
- group possiede selezione delle ricevute, partecipanti, viste e validazione. group-service conserva la regia delle transazioni.
- entity-ordering-storage separa lettura dei record, disponibilità e benefici dalla scelta delle risorse in materialize.
- scripts possiede le analisi. Configurazioni e test condividono la preparazione solo a parità di isolamento.

## Verifiche

Confronto per SHA, esempi avversi e test delle transazioni, controllo separato di architettura, MCP, build, suite browser e rilascio. Il collaudo manuale resta ad Andrea.
