# T024 — preparazione tecnica, rischio critico

## Estensione del 29 dicembre · ingressi Pilot e console

### Accettazione indipendente

- In ogni pagina della piattaforma il SuperAdmin vede Pilot anche a menu
  chiuso e dopo lo scorrimento. Da smartphone e desktop può leggere i tre
  domini. Sandbox e Produzione riportano «Non attivo». Nessuna selezione
  cambia sessione, apre un sito commerciale o invia dati.
- Un indirizzo, un filtro commerciale o una preferenza del browser non
  determina l'ambiente. In assenza di una risposta attendibile non mostrare
  un ambiente presunto. Nessun accesso aggiuntivo per altri ruoli.
- Provare la creazione e modifica di una sede con pilot e sandbox. Nessuna
  assegnazione o modifica parziale. Un'etichetta ordinaria continua a funzionare.
- Prima di aggiungere ingressi Pilot controllare collisioni con sedi e domini,
  titolarità dei progetti, TLS e destinazioni. Mantenere i vecchi indirizzi,
  le sessioni e la separazione fra ruoli. Nessun cambio commerciale.

### Contratto e implementazione

La lettura SuperAdmin di Checkout API espone il releaseTarget del runtime
verificato, distinto da environment commerciale. Nessun comando di cambio
ambiente. Il selettore descrive i domini a regime, senza abilitare promozioni.
Il servizio usa il validatore di dominio condiviso nelle transazioni esistenti
di pubblicazione e salvataggio sede. Invariati autorizzazioni, revisioni,
omissione, unicità e recupero tramite rilettura. Nessuna migrazione di sedi.
Se una destinazione è occupata fermarsi prima dell'assegnazione. Con esito
incerto rileggere il singolo dominio sul progetto prima di riprovare.

### Indirizzi permanenti approvati

Servire direttamente pilot.pizzaos.app e admin, rider, client, api sotto
.pilot.pizzaos.app, ciascuno sul progetto pilota esistente. Browser con
sessione sul vecchio host resta anonimo sul nuovo fino al nuovo accesso.
Verificare Google con ritorno all'origine iniziale tramite il callback
già registrato della stessa superficie, email sulla nuova origine, vincolo
di maggiore età sul client, divieto di accesso operatore dal client e
restrizioni rider. Niente cookie di dominio o riscrittura dell'Origin.
Le origini gemelle richiedono target pilot/test e origine preesistente
esplicita. Nessun wildcard aggiuntivo. La demo dalla nuova landing usa
inviti specifici della nuova origine. Conservare CMS, webhook, issuer MCP
e sedi sui domini canonici esistenti. Se TLS o login non funzionano
isolare il nuovo ingresso e preservare il precedente.

### Casi aggiuntivi emersi in revisione

Account multiruolo su entrambi gli ingressi client. La sessione e lo
storico sono personali. Vietare mutazioni di configurazione, azioni
operative e sottoscrizioni staff. Conservare il controllo specifico
di sede. Nessun cambiamento alle transazioni, alle revisioni o alle regole
di ripresa delle scritture autorizzate. Verificare anche la coppia del
frame CMS, la destinazione rider e i pass demo incrociati. Stripe Connect
resta sul ritorno storico. Andrea accetta l'eventuale interruzione in test.
Il monitoraggio passa da cinque a dieci ingressi dopo la prima assegnazione
verificata. Non reinterpretare i registri delle versioni precedenti.

## Estensione approvata · tre destinazioni

### Requisiti e accettazione

Il pilota tecnico riceve automaticamente main, conserva dati e sedi correnti e
resta escluso dalle conversioni. A regime usa pilot.pizzaos.app. Le pizzerie
provano una versione stabile su sandbox.pizzaos.app anche dopo il passaggio a
produzione. Su pizzaos.app la registrazione pubblica con prova e Grow assistito
con pagamento confermato creano direttamente una sede operativa, senza demo
automatica. L'ambiente non implica pubblicazione o attivazione degli ordini.
Prima del cambio approvato gli indirizzi pubblici restano sul pilota.

### Contratto di rilascio

Solo una promozione manuale può selezionare la versione già verificata nel
pilota per sandbox e poi in sandbox per produzione. Rifiutare SHA discordante,
prova mancante, destinazione non isolata, progetto errato e rilascio concorrente.
Una verifica locale, la creazione delle risorse e una build non certificano la
pubblicazione. Non riassegnare domini, abilitare incassi o invii reali senza
conferma. Dopo una risposta incerta rileggere il provider prima di riprendere.

### Progetto interno

Conservare il rilascio esistente e la sua identità GitHub Production. Separare
progetti, code, credenziali, inventario, dati e prove per le due destinazioni
commerciali. I controlli iniziali descritti sotto si applicano finché manca la
verifica dei collegamenti effettivi. Nessun segreto negli artefatti.

## Requisiti e accettazione indipendente

Una revisione può servire tre destinazioni. Il pilota tecnico esistente rimane test.
Una sede demo commerciale non deve condividere con collaudo o produzione ordini, media,
sessioni, credenziali, notifiche, Stripe, telemetria o deploy. Un solo riferimento
condiviso, mancante o ambiguo deve interrompere il piano senza invocare provider.
La prova autonoma dalla landing operativa deve arrivare all’admin di produzione
con piano e attribuzione. La richiesta demo resta separata, senza iscrizione.
Nessuna destinazione commerciale attivabile, neppure con configurazione completa.
Esclusi pannello, checkout, canoni, conversione, DNS, provisioning e invii.

## Contratto

PIZZAOS_RELEASE_TARGET distingue pilot, sandbox, production. PIZZAOS_ENVIRONMENT
rimane test, test, production rispettivamente. Il target appartiene al deploy fidato,
mai a un attributo della sede, un input HTTP o una preferenza del browser.
Conversione ammessa come futura operazione da sandbox a production con identità
e permessi verificati separatamente. Nessuna sessione, URL media privato, segreto
o storico passa tra i due runtime. Il pilota è escluso.
Solo la pipeline pilota esistente ha autorità di scrittura. Il piano commerciale
è pura lettura di inventario approvato e osservazioni redatte relative allo stesso
SHA. Nessun segreto in input. In caso di discordanza o esito incerto rileggere
i binding dal provider e ripetere la verifica prima di qualsiasi futura azione.

## Progetto interno

Vincolare ogni fase pilota prima di accedere alla rete. Per i due percorsi inattivi
confrontare gli identificativi canonici dei provider, incluse impronte delle
credenziali, con un inventario indipendente. Verificare anche la separazione fra
campi diversi e le modalità dei provider. Verifiche locali con dati sintetici,
test negativi in CI. I riferimenti non provano lo stato remoto. Attivazione,
raccolta attestazioni dai provider e verifica online richiedono lavoro separato.

## Correzione del rilascio pilota

Il run 50505427158 ha raggiunto i quattro target e il controllo della landing
ha rifiutato la configurazione a runtime. Rischio critico. In presenza di link
demo preesistenti non conformi il deploy pilota deve fornire le origini canoniche
sia in build che a runtime, indipendentemente da quelle ereditate. La build
Vercel deve fallire prima della promozione se la stessa verifica del server
rifiuta il binding. Nessun fallback da un ambiente commerciale. Verificare
l’invariante con fixture discordanti, build Next e smoke dei cinque domini.
Ripristino autorizzato alla precedente versione verificata d8a4ede4,
nove binding e cinque smoke riletti con successo. Nessuna modifica persistente
alle variabili di progetto, allo schema o al DNS.

## Sandbox simulata e preparazione di Produzione · rischio critico

### Requisiti e accettazione indipendente

Andrea autorizza la pubblicazione delle due demo simulate con raccolta
dati tramite il modulo attuale della landing. La prima apertura riguarda
solo sandbox.pizzaos.app, admin, client e api sotto tale dominio. Nessun
Rider, registrazione, sede persistente, importazione, ordine operativo,
pagamento, notifica reale, credenziale di altro ambiente, CMS o tracciatore.
La sola scrittura persistente è il contatto nel database Sandbox.
Il selettore del Pilot può aprire il modulo solo dopo il collaudo.
Produzione rimane chiusa. Nessun cambio degli indirizzi esistenti.

- Senza consenso o senza conferma del salvataggio, nessun accesso. Verificare
  invio parallelo, stesso ID con altro contenuto, timeout dopo commit, dati
  modificati durante l'attesa, cambio pagina e risposta tardiva.
- Apertura diretta, cookie Pilot, pass scaduto, pass sull'altra app, host
  imprevisto, destinatario operativo e configurazioni miste non consentono
  l'accesso. Verificare entrambe le sessioni e la disconnessione.
- Testare che la versione senza provider operativi non possa avviare API,
  processi pianificati o workflow operativi neanche con configurazioni extra.
- Rifiutare SHA, tentativo, destinazione o inventario non verificato, un
  altro rilascio in corso e DB invertiti. La verifica di schema non vale
  come pubblicazione. Questa demo non abilita la promozione in produzione.

### Contratto

Il server landing invia a POST /v1/site/leads solo kind demo, requestId,
name, contact, store e message con conferma del consenso. Niente null,
campi supplementari o attribuzione. La credenziale del proxy sito è
distinta da firma degli inviti, sessione e proxy delle app. Checkout API
valida origine e credenziale e riusa la transazione F21. Tipi e permessi
non cambiano. Identificativo univoco e confronto JSONB rendono il reinvio
identico una rilettura di conferma. Dati diversi danno 409 senza riscrivere
note o stato. In esito incerto mantenere bozza e chiave, riconciliare il
medesimo invio. Ignorare risposte obsolete. Solo il successo confermato
sblocca i pass firmati specifici di origine. Non spedire email.
Sul database la preparazione manuale riguarda un solo ambiente per volta,
con identità, schema e privilegi controllati prima della pubblicazione.
Non ripetere una mutazione incerta senza rilettura. Nessuna copia di dati.

### Progetto interno

Profilo esplicito sandbox/test/demo, runtime HTTP isolato con lista chiusa
di operazioni, quattro progetti dedicati. Usare il rilascio Pilot verificato
come fonte, preparare la revisione senza assegnazioni di domini e controllare
ogni destinazione prima di collegarla, landing per ultima. Non cambiare
domini estranei. In caso di esito incerto rileggere il singolo binding e
interrompere alla prima incongruenza. Prove e log senza segreti o contatti.
Le condizioni del rilascio commerciale completo restano invariate.

Controprove di revisione. Lo schema usa il tentativo Pilot selezionato.
Il job demo conserva la coda esclusiva fino al controllo della versione
su tutti gli ingressi. Un'altra sessione operatore, un tentativo diverso,
un job in coda o completato invalidano il piano. L'host Sandbox su una
build del Pilot non può leggere il CMS o inoltrare un contatto. Un conflitto
409 conserva la bozza, sblocca i campi e richiede un nuovo invio esplicito.
Verificare il secondo accesso dal medesimo dispositivo senza storico della
simulazione precedente.

### Prima preparazione dei database commerciali

L'inventario sullo schema esistente ha rilevato entrambe le destinazioni
vuote e prive delle nuove tabelle. Abilitare prepare esclusivamente per
questo caso anche sul database di Produzione. Nessuna promozione, nessun
accesso in scrittura ai servizi applicativi. L'operatore sceglie una
destinazione per dispatch dopo il Pilot verificato. L'API di rilascio
verifica host, database e ruolo. Sotto il lock della migrazione acquisire
i lock sulle tabelle di accessi, contatti, registrazioni, snapshot storico, entità e indice
ordini e verificare che siano ancora vuote. Un solo record, un lock
indisponibile, uno schema inatteso o una prova discordante bloccano
l'operazione senza DDL parziale. Schema e privilegi nella stessa
transazione. Con risposta incerta usare verify in sola lettura.
La preparazione delle risorse è distinta dalla promozione commerciale
che resta disabilitata. Il pilota mantiene la procedura originale.

## T024 · Controllo delle destinazioni a regime

### Requisiti e prove indipendenti

Prima della cessione degli indirizzi storici, Operations deve poter verificare
offline il piano finale dei tre ambienti. La configurazione approvata usa i
cinque ingressi permanenti del Pilot, i cinque Sandbox e quelli storici per
Produzione. Sostituire anche un solo ingresso, progetto, endpoint database,
ambiente o coda GitHub deve fallire anche se inventario e osservazione concordano.
Un piano valido non autorizza alcuna pubblicazione. Continuare a rifiutare
risorse condivise, cookie di dominio e modalità dei provider errate.

### Contratto e progetto interno

Il comando commercial-release mantiene input, uscita e assenza di scritture.
Gli identificativi pubblici già verificati dal preflight GitHub vincolano
anche il piano offline. Gli host descrivono lo stato finale desiderato.
Il controllo dei domini attivi e il consenso al passaggio restano separati.
Per correggere un errore ripetere il confronto con un inventario verificato.
Nessuna capacità applicativa o modifica del contratto MCP.

## Apertura pubblica della piattaforma senza sedi attive

### Requisiti e accettazione indipendente

Rischio critico per ordini, isolamento e gestione dei domini. Andrea può
pubblicare la piattaforma prima dell'apertura di una sede. Nessuna sede viene
attivata automaticamente. La disponibilità degli ordini dipende dalla singola
sede, dai permessi e dalle verifiche esistenti. Esclusa CoopVoce.
Provare che le pagine pubbliche non mostrino dati Pilot o Sandbox, che un
utente senza sessione non legga dati operativi e che il gestionale consenta
al SuperAdmin di gestire la pubblicazione per sede. Senza sedi il servizio
deve rispondere senza creare dati di esempio. Un alias errato, un profilo
privato, un certificato assente o una versione divergente impediscono la
conferma. Dopo un guasto confrontare revisioni e domini con il registro.

### Contratto e disegno interno

Il primo passaggio richiede la verifica della versione candidata prima di
spostare i domini già autorizzati. Il Pilot resta sui soli host dedicati.
Dopo il passaggio, il profilo pubblico del controllo rilasci è selezionato
dalla configurazione di GitHub, mai da una richiesta del browser. Conservare
il flusso SuperAdmin con conferma, claim e controllo dello schema. Confrontare
tutti i progetti e gli alias prima di ogni singola promozione Vercel. Ogni
promozione riguarda un solo progetto, senza presupporre atomicità fra progetti.
Rileggere anche dopo una risposta persa. In caso di discordanza sospendere
le scritture. Ripristinare in ordine inverso soltanto promozioni confermate.
La verifica indipendente richiede host, progetto, versione, stato applicativo
e assenza di modalità demo. Nessuna promozione tramite MCP.
