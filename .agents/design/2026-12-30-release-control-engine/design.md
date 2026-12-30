# Motore di pubblicazione dal SuperAdmin

## Requisiti e prove indipendenti

Rischio critico per l'autorità sui domini e l'isolamento dei dati. Il proprietario
dell'attivazione è il workflow release-control. Il servizio Pilot conserva il
consenso del SuperAdmin e registra l'operazione. Nessun tool MCP deve poterla
avviare. Pubblicare e ripristinare seguono lo stesso percorso di verifica.

- Un SuperAdmin autorizza una revisione verificata nel Pilot, anche precedente,
  in Sandbox o sul solo ricevitore privato di Produzione. Le sedi e gli ordini
  restano invariati. Nessun comando DDL, credenziale di migrazione o apertura commerciale.
- Un invio diretto da GitHub senza richiesta valida, un secondo utilizzo della
  stessa autorizzazione, una provenienza diversa da main, una revisione non
  collaudata o un contratto di schema diverso non devono pubblicare.
- La verifica misura la versione corrente senza costruire o promuovere nulla.
  La chiusura del browser non interrompe le operazioni.
- Una variazione di dominio o progetto tra preparazione e attivazione blocca
  la scrittura. Se il provider accetta la promozione ma perde la risposta,
  occorre rileggere i domini prima di decidere l'esito. Una pubblicazione
  parziale deve lasciare una prova, compresi i casi in cui il recupero fallisce.
- Un esito successivo perso dal pannello non deve provocare una seconda
  pubblicazione. Il registro del workflow resta disponibile per riconciliazione.

## Contratto

Il workflow parte solo su main con target sandbox o production, operation
publish, restore o verify, source_run numerico del Pilot, expected_sha della
API attualmente attiva e request_id UUID. Il servizio Pilot autorizza una volta
la tupla con runId, attempt e sourceAttempt tramite POST autenticata a /v1/internal/releases/claim.
Ripristino e conferma della Produzione sono autorizzati dal servizio quando
registra la richiesta. L'endpoint di probe verifica la destinazione dopo il
cambio degli alias. Il risultato contiene outcome success, failed, uncertain o recovered
e deployments per componente con id e sha. Un componente con stato ignoto
viene omesso. Una risposta persa consente di ripetere solo il risultato identico.

## Vincoli di esecuzione

Il contratto di schema generato e scripts/release-profile.json devono essere
identici a main per pubblicare. Aggiornare il profilo ogni volta che cambiano
i prerequisiti operativi in modo incompatibile. Il codice di controllo in uso
è sempre quello di main. La revisione candidata entra solo nel pacchetto da
costruire isolato, mai nel processo locale con le credenziali del workflow.

Lo schema si verifica con il ruolo applicativo nell'ambiente dedicato.
La coda di ciascun ambiente è condivisa con le procedure di verifica database.
L'unità di scrittura del provider è una promozione del singolo progetto. Gli
alias dei quattro progetti Sandbox non costituiscono una transazione unica.
Serve l'esclusività della coda anche durante il recupero. Vietare pubblicazioni
manuali concorrenti sul provider. Si rileggono ID e alias prima di ogni scrittura.
Si ripristinano solo gli ID iniziali dei componenti cambiati da questa esecuzione
se tutti i riferimenti sono certi. Un ID estraneo o una promozione incerta
impone la riconciliazione esterna prima di procedere. Nessun rollback dei dati.

## Recupero esterno

In caso di errore verificare il riepilogo del run GitHub e le destinazioni
effettive su Vercel. Confrontare ID di progetto, revisione, deployment e alias
prima e dopo. In caso di discordanza sospendere i rilasci sul target, attendere
che ogni promozione pendente sia terminata e verificare la compatibilità dello
schema. Da Vercel si possono ripromuovere gli ID precedenti confermati, in
ordine inverso, verificando ciascun alias. Usare il controllo del pannello
dopo il recupero. Non ripetere lo stesso run né riavviare automaticamente la
scrittura. L'eventuale nuovo consenso deve riferirsi alla destinazione riletta.

## Monitoraggio

release-monitor parte da main senza usare artefatti o cache di altri workflow.
Esegue una lettura dopo i rilasci riusciti e su richiesta. La variabile di
repository PIZZAOS_RELEASE_MONITOR_ENABLED impostata a true abilita anche
il controllo ogni 15 minuti. Gli orari dello scheduler possono slittare.
Il controllo identifica i progetti, gli alias compreso il rider, la modalità
del ricevitore, la disponibilità delle applicazioni e la revisione dei singoli
deployment. Per il backup del Pilot esige due prove distinte nelle ultime
30 ore, la copia giornaliera e il controllo di integrità. Queste prove non
certificano un ripristino né un backup della Sandbox o della Produzione.

La registrazione avviene solo sul Pilot, con l'ora di inizio UTC, gli ID e le
revisioni osservati e avvisi privi di payload dei provider. Componenti senza
conferma vengono omessi e segnalati. Il Pilot completa la verifica mediante
le sonde firmate dei collegamenti e rifiuta letture tardive. Un errore di
registrazione fa fallire il workflow e richiede di verificare dal pannello
la data dell'ultima lettura.

## Configurazione

Gli ambienti GitHub pizzaos-sandbox e pizzaos-production conservano il
binding pubblico, il ruolo applicativo e la connessione runtime già usati
nella verifica schema. L'ambiente GitHub Production ospita VERCEL_TOKEN e,
separatamente per ciascuna destinazione, PIZZAOS_SANDBOX_RELEASE_AUTH,
PIZZAOS_PRODUCTION_RELEASE_AUTH, VERCEL_BYPASS_SANDBOX_API e
VERCEL_BYPASS_PRODUCTION_API. Per il monitoraggio serve
PIZZAOS_RELEASE_MONITOR_AUTH. Allineare le sole credenziali di callback al
Pilot, mantenere quelle di accesso ai provider e di protezione dei deployment
nello specifico contesto di esecuzione. Limitare gli ambienti al ramo main.

## Conferma dei domini e operazioni incerte

Le letture del progetto richiedono rollbackInfo=true. Una richiesta di cambio
alias pendente, in corso o incoerente con il progetto impedisce di considerare
attiva la revisione. Il team, il progetto, l’ID di destinazione e l’alias del
ricevitore vengono convalidati prima di usare la credenziale di protezione di
Produzione. La verifica anonima richiede un rifiuto. Attraversata la protezione
del provider, la sessione pubblica deve restare assente e la copia senza firma
deve ancora essere rifiutata. Queste prove valgono anche per il monitoraggio.

Un timeout dopo una possibile scrittura produce uncertain anche se gli alias
sono ancora quelli precedenti. Lo stesso vale se il recupero resta ambiguo o se
l’ultima lettura non conferma quanto pubblicato. Prima di ogni nuova scrittura
serve una verifica esplicita, senza promozioni, della revisione attesa. Devono
concordare stato del provider, deployment, alias, controlli delle applicazioni,
sonda firmata e lettura finale. Se i componenti restano discordanti o un cambio
è pendente, la verifica non può risolvere l’incertezza.
