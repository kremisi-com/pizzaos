# Sentry nel pannello Agenti

## REQUIREMENTS

Rischio critico per autorizzazioni e rilascio. Il superadmin già abilitato agli
Agenti vede una sola scheda per issue e i cambiamenti in ordine temporale.
1C/1D risolte dopo #1, 1P/1S diagnosi incerta e log 403, 1Q/1R #54 #57 #60
con run 50510901646 ma senza prova di onboarding. Nessuna scrittura Stripe.
Non stimare conteggi, date o severità mancanti. Nessun testo libero di provider,
identità, log o segreto nel pannello. Nessun secondo polling di Sentry o nuova PR
per causa nota. Il processo locale è fermo a PC spento.

Monitoraggio ammette diagnosi e rapporti, Assistita anche patch, test e PR,
Automatica anche coda e pubblicazione sul pilota. Restano vincolanti i blocchi
per cause incerte, terzi, pagamenti, permessi, sicurezza, credenziali,
migrazioni operative e comportamento commerciale. Con utenti reali solo letture
fino a nuova autorizzazione. Risoluzione solo dopo percorso riuscito sulla
versione servita e almeno 30 minuti senza regressioni.

## CONTRACT_DESIGN

Il servizio restaurant-onboarding possiede lo stato. GET e POST
/platform/agents/sentry privati senza cache richiedono ruolo e grant ID/email.
POST contiene l'azione esplicita e la revisione attesa. Il publisher privato
via /mcp/agents legge il quadro e registra una singola osservazione completa
con revisione della configurazione e dell'issue. Nessuna modifica implicita
alle altre issue. Campi obbligatori, null solo per assenza di prova.
Confronto semantico, ordine degli array significativo. Controllo del grant,
precondizioni e append atomici. Una risposta persa impone rilettura e confronto
prima di riprovare. Rifiutare revisioni superate anche dopo ritorno allo stesso
livello. Nessuna scrittura accodata dall'editor. Conservare intenzione incerta,
ignorare letture tardive e nascondere dati su perdita di accesso o cambio sessione.

Rilettura all'inizio e prima di ogni mutazione locale o esterna. Stato ignoto,
mancante o servizio irraggiungibile impediscono azioni. Verifica obbligatoria
anche nel gruppo di merge e prima della promozione per correzioni Sentry.
Una modifica successiva non annulla operazioni già completate.

## INTERNAL_DESIGN

Estendere dashboard e canale privato del coordinatore, mantenere indipendenti
la coda giornaliera e il singolo heartbeat esistente. Riconoscere le PR
dell'automazione dal ramo dedicato codex/sentry-fix- e verificare la provenienza
GitHub anche per rilasci cumulativi. Nessuna credenziale di produzione in CI.

Il pulsante Approva merge e rilascio conferma in Assistita solo la terna
PR, SHA e revisione osservata con la configurazione corrente. L'ultima PR
dell'osservazione è quella candidata. Ogni cambio livello invalida la prova
anche al ritorno allo stesso valore. Una nuova osservazione del publisher
deve confermare la nuova revisione. Il controllo CI riceve solo un esito
senza corpo per PR e SHA esatti. Nessun segreto di produzione in coda.
Ultima verifica dopo gli altri job, prima della migrazione e di ogni
promozione. GitHub e Vercel non partecipano alla transazione PostgreSQL,
quindi una revoca dopo il controllo non ferma una chiamata già partita.
