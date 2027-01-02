# Ambienti e rilasci

Il Pilot espone /v1/pilot/platform/releases attraverso il proxy del gestionale
per SuperAdmin autenticati. Il contratto pubblico è in @pizzaos/domain.
Le richieste interne su /v1/internal/releases sono autenticate separatamente.
La persistenza usa i namespace release-version, release-history e release-monitor
del database Pilot. Una transazione con lock serializza le prenotazioni brevi.
Ogni operazione GitHub o Vercel avviene fuori dal lock. Una richiesta ripetuta
con lo stesso UUID e contenuto restituisce la ricevuta, senza nuovi dispatch.
Il primo claim entro 45 minuti associa la singola esecuzione. Il primo tentativo
di GitHub è l'unico autorizzabile. Gli esiti incerti di promozione richiedono
una verifica esplicita. Eventuali nuovi tentativi usano una nuova richiesta.

## Configurazione

L'API Pilot usa PIZZAOS_RELEASE_APP_ID, PIZZAOS_RELEASE_INSTALLATION_ID e
PIZZAOS_RELEASE_APP_KEY (PEM in base64) per ottenere un token di installazione
GitHub App limitato a pizzaos, con Actions in scrittura e contenuti in lettura.
GitHub Actions usa l'ambiente Production protetto su main per VERCEL_TOKEN,
VERCEL_BYPASS_PRODUCTION_API e VERCEL_BYPASS_SANDBOX_API. Tre credenziali
distinte sono condivise solo con il servizio Pilot per le callback
PIZZAOS_RELEASE_MONITOR_AUTH, PIZZAOS_SANDBOX_RELEASE_AUTH e
PIZZAOS_PRODUCTION_RELEASE_AUTH. Il controllo DB avviene nell'ambiente
pizzaos-sandbox o pizzaos-production con il rispettivo ruolo applicativo.
Non inviare token alla UI o nei log.

Il registro riceve soltanto run Pilot di main riusciti con job release e
manifest verificabili. Per recuperare una registrazione mancante eseguire
release-registry.yml su main con source_run. Il monitoraggio usa
release-monitor.yml su main dopo il rilascio o manualmente, ogni 15 minuti
se PIZZAOS_RELEASE_MONITOR_ENABLED vale true. L'orario dello scheduler non
è garantito. Un ritardo di oltre un'ora è mostrato nel pannello.
Il controllo backup verifica le prove esistenti del Pilot, non una nuova
prova di ripristino né un backup della Produzione.

## Recupero indipendente dal pannello

Consultare run e tentativo 1 di release-control.yml, registro dei deployment,
ID e alias di ogni progetto Vercel. In presenza di una promozione pendente
attendere e rileggere. Se la console è indisponibile ripristinare per primo
il Pilot attraverso pilot-release.yml su main verificato. Se gli alias sono
divisi fermare le scritture di rilascio, verificare profilo, database e
provenienza prima di ripromuovere i deployment precedenti registrati.
Non ripristinare i dati a partire dal manifest software. Dopo il riallineamento
eseguire il monitoraggio e Verifica dal SuperAdmin. Prima del trasferimento è
ammesso solo il ricevitore privato. Per la [prima apertura](../../../../.agents/product-definition/architecture/pilot-deployment.md#prima-apertura-pubblica-senza-incassi)
preparare i quattro progetti separatamente. La pubblicazione ordinaria
richiede un set già coerente. Con Pilot dedicato la ricevuta di Produzione
deve contenere quattro deployment distinti con lo stesso SHA. Il monitor
verifica anche il wildcard sul Client, la superficie di ciascun host e
l'effettivo blocco degli incassi nella risposta di /health.
