# Sandbox operativa e ricezione privata

## Requisiti critici

Andrea ha scelto di sostituire le demo simulate sui domini Sandbox esistenti, con gestionale, cliente e rider. Accessi nominativi tramite inviti privati, contanti di test, nessun invio o incasso esterno. Produzione solo ricezione privata e verifica della copia da SuperAdmin autenticato. Pilot resta operativo sui suoi host. Nessuna copia di pizzerie reali di iniziativa. T024, F02, F26.

## Contratti e accettazione indipendente

Le tre direzioni e il contratto di copia della PR 96 restano vincolanti. Verificare identità, media, idempotenza, visibilità iniziale e recupero. Nessun trasferimento inverso o accesso anonimo. Solo una sede esplicitamente configurata e riattivata può essere usata nel test. Provare identità cliente, operatore e rider distinte fino alla chiusura di un ordine in contanti. La produzione non espone registrazione, checkout, cron, sito o pagamenti. Vincolare le API commerciali a progetto, host DB, nome DB, ruolo e modalità. Archivi nuovi solo se vuoti sotto lock, inizializzazione transazionale e verifica di esito, senza ampliare i permessi di reset o alterare archivi attivi.

Solo il SuperAdmin Sandbox autenticato emette POST /api/pilot/auth/sandbox-invite con email, name, surface (admin, client o rider) e requestId UUID. Restituisce url privato con token in frammento su /invito, senza invii. La concessione dei ruoli sulla sede resta separata. Il bootstrap amministrativo è riservato. POST /api/pilot/auth/sandbox-redeem con token consuma una sola volta nella transazione di creazione sessione vincolata all'host. Niente login esterni. Rifiutare inviti alterati, scaduti e di altre superfici. Evitare duplicazioni su risposta persa, conservare la bozza, invalidare i risultati tardivi. Nessun segreto nei log.

## Implementazione

Profilo sandbox/test con PIZZAOS_SANDBOX_MODE=operational. admin.sandbox.pizzaos.app, rider.sandbox.pizzaos.app, client.sandbox.pizzaos.app, api.sandbox.pizzaos.app. Nessun dominio ordini wildcard. Il client seleziona la sede nel dominio generale. Il simulatore resta isolato nella sua precedente build. Ingresso privato di sola copia per il target production. Trasporto firmato con versioni coerenti. I controlli online restano separati dai test locali.

## Revisione della candidata basata su e5964a08

- QA ha identificato il blocco del sottodominio, l'assenza del trasporto aggiornamenti e il timeout sessione. In Sandbox il profilo richiede indirizzo confermato senza sottodominio, l'interfaccia rilegge gli ordini visibili ogni 10 secondi e il cliente può riprovare il controllo sessione. Il polling del gestionale e del rider non scarta letture lente.
- Security ha verificato la separazione fra diritti di gestione e storico personale anche con la stessa email. I dati degli inviti scaduti vengono eliminati alla prima operazione sugli inviti. La risposta incerta mantiene la chiave, il conflitto firmato definitivo consente un nuovo invito al clic successivo.
- Operations ha verificato il bootstrap senza reset e segnalato i rischi di configurazione parziale. Target production isolato anche senza flag di build, rifiuto di coppie di chiavi duplicate, origini mancanti e revisioni discordanti.
- Prove locali Node 24 e PostgreSQL 18, 27 test sulle cinque suite API mirate e 18 sulla ripetizione del trasporto e profili, 5 sulla UI inviti, 43 su aggiornamenti e letture lente, 18 percorsi individuali Playwright dopo ripetizione. Build Nitro separata senza cron. Le prove locali non attestano un rilascio o una consegna online.
