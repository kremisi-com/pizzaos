# Onboarding pizzerie e canone PizzaOS

## Ambienti e rilasci

Dal Pilot, il SuperAdmin apre **Ambienti e rilasci** nella barra laterale.
La console mostra le revisioni attive per componente, la cronologia Pilot con
numero di esecuzione, modifiche, collegamenti alle prove, anomalie e compatibilità
delle copie. Il Pilot resta automatico. Il comando Aggiorna apre la scelta della
versione verificata. Dopo il trasferimento, la stessa abilitazione del selettore
mostra **Piattaforma pubblica** e la conferma indica la piattaforma pubblica di Produzione.
Con il valore assente o diverso da `true`, la scheda mostra **Solo ricezione privata**
e la conferma indica la sola API privata. L'indicazione di build non autorizza rilasci
e non attiva pagamenti o sedi.

Verifica non pubblica. Il controllo finale comprende il dominio e la sonda
firmata della destinazione. L'accesso Sandbox deve risultare compatibile.
Un problema del tratto Sandbox verso Produzione è segnalato separatamente.
La cronologia conserva l'attore e lo stato anche a pagina chiusa. Dopo una
risposta incerta si rilegge la richiesta. La console non invia automaticamente
un nuovo comando. Se la versione attiva cambia occorre riconfermare la scelta.
Un esito di promozione da chiarire blocca ulteriori pubblicazioni fino a una
verifica positiva. Se i componenti non concordano serve un intervento tecnico.

Ripristina pubblica nuovamente il sorgente di una versione già rilasciata
con successo nella stessa destinazione e ancora compatibile. Lo schema deve
corrispondere, nessun dato è riavvolto. Non sono disponibili versioni anteriori
all'introduzione del registro. I controlli online e le eventuali limitazioni
operative sono distinti dai test automatici. Vedi la [procedura di rilascio](../../../services/checkout-api/src/release-control/README.md).

## Ambiente della console

Il SuperAdmin vede l'ambiente nella testata di ogni sezione di piattaforma,
anche nella pagina dedicata alle proposte private.
Aprendo il selettore consulta Pilot, Sandbox e Produzione con i rispettivi
domini a regime. Le destinazioni inattive restano prive di collegamenti.
La lettura della piattaforma fornisce `releaseTarget` dal servizio.
Un errore o una destinazione sconosciuta non identifica l'ambiente.
Il filtro commerciale delle pizzerie è indipendente. Nessuna selezione
trasferisce sessioni, sedi o dati. [Ingressi T024](../architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

Da Sandbox, Pilot apre nella stessa scheda la dashboard
`https://admin.pilot.pizzaos.app/piattaforma`, senza parametri, frammento,
referrer o invito. La sessione Sandbox resta sul suo dominio. Il Pilot verifica
la propria sessione e i permessi, richiedendo l'accesso se necessario.
Da Pilot resta disponibile l'ingresso in Sandbox tramite invito personale
quando abilitato. La voce Produzione resta inattiva fino alla verifica
del trasferimento. Con NEXT_PUBLIC_PIZZAOS_PRODUCTION_AVAILABLE=true nella build
del gestionale Pilot e Sandbox apre la dashboard su admin.pizzaos.app senza
parametri, referrer o trasferimenti di credenziali.
Prove del [selettore](../../../apps/admin/src/test/sandbox-link.test.tsx) e del
[ritorno nel browser con sessioni simulate](../../../tests/e2e/individual-ordering.spec.ts).

F20 e F26. Il servizio Checkout API gestisce registrazioni, canoni, Stripe Connect e abilitazione agli ordini. L'admin gestisce il percorso del titolare, il lavoro sulla singola sede e la dashboard della piattaforma.

Il percorso [proposte private](restaurant-proposals.md) copre gli inviti prima e dopo la registrazione. Le condizioni della prova pubblica descritte sotto valgono per la registrazione autonoma.

## Agenti AI

Nel pilota il SuperAdmin abilitato gestisce Vision, Roadmap ed Esecuzione autonoma.
Il foglio conserva i propri incarichi da autorizzare singolarmente. Le nuove
proposte degli agenti vivono nel pannello.

In Autorizza e nella scheda Attività dell’ultimo rapporto, la riga indica
Richiede intervento umano, Mista o Delegabile. Il filtro Delegabili ora mostra
solo gli incarichi autorizzabili con prerequisiti risolti e coda disponibile.
Per la cronologia o una versione diversa da quella corrente la scheda resta
in sola lettura. Le due viste usano lo stesso comando, la stessa ricevuta e
la stessa coda. La risposta di Checkout API prevale sullo stato del rapporto.

Per le attività miste il lettore vede entrambi i criteri. Il publisher riceve
unicamente la verifica locale in sola lettura. L’esito conclude quella parte
nel registro di esecuzione. La prova umana resta necessaria e le dipendenze
seguono il completamento nel foglio. T004 richiede configurazione umana.
T005 attende T004 e permette solo la verifica locale di scadenze e attese.
T032 attende T013 e T014. Le modifiche ai requisiti rendono inefficace il
consenso precedente. [Contratto](../../design/2026-12-29-delegazione-attivita/design.md).

Per T016, T017, T052 e T055 la sintesi approvata fa parte del criterio
sincronizzato (colonna G). Lo storico di F rimane nel foglio. Per T016,
dopo T001, l'agente prepara il riscontro documentale e distingue gli accordi
e le prove effettive della sede. La parte umana di T017, T052 e T055 è già
confermata. Il SuperAdmin può autorizzare separatamente il confronto locale
degli obiettivi di ripristino, la stima delle quote e la preparazione della
procedura manuale di fatturazione. Queste tre preparazioni possono partire
con prerequisiti presenti e ancora aperti. La chiusura richiede comunque
le dipendenze integrali della roadmap. Il risultato parziale non le sblocca.
Il servizio riconosce le quattro attività in corso solo con titolo, priorità,
criterio e dipendenze concordati. Ogni nuova decisione richiede riesame.

Solo il lettore SuperAdmin designato
può salvare obiettivi, priorità, vincoli e quote. Vision e limiti usano bozze
separate. Una risposta persa viene riconciliata con la ricevuta, un conflitto
mantiene la bozza da annullare o riesaminare. Una nuova Vision ferma gli avvii
basati su quella precedente e richiede rivalutazione delle proposte ancora aperte.
Il rapporto giornaliero riceve gli obiettivi in vigore al suo avvio.

Ogni specialista valuta se una revisione sia utile. Il coordinatore sceglie
in base a Vision e modifiche recenti. Una revisione in lettura produce da zero
al massimo configurato di proposte motivate, mai altre revisioni. Confronto
semantico con proposte e foglio da parte del coordinatore e di un revisore
indipendente, unicità di titolo o criterio normalizzati verificata dal servizio.
Un duplicato successivo nel foglio blocca la proposta anche se poi rimosso.
La selezione automatica riguarda solo categorie abilitate e rischio basso.
Una modifica manuale richiede nuova approvazione. Rinvia sospende fino alla
decisione di Andrea. Rifiuta non consente ripresa. Nessun rinvio supera un
blocco. Le decisioni superate o senza prove non possono avviare lavoro.
Le categorie tecniche ammesse e i limiti sono descritti nel
[contratto](../../design/2026-12-28-vision-roadmap/design.md).
Pausa, Riprendi e Revoca richiedono conferma del server. Il registro conserva
avvii, agente, correzioni, blocchi, verifiche e riferimenti a PR e rilascio.
Il consenso riguarda i requisiti visualizzati. Una modifica li invalida.
Il coordinatore sceglie una task pronta per priorità e ID e lo specialista
fra responsabile e collaboratori. Le dipendenze devono risultare completate
nel registro. Gli intervalli includono tutti gli ID. Condizioni incerte
restano in attesa. I casi critici o ambigui si fermano nel pannello.

Solo il pilota, una task in corso, limite iniziale di 16 avvii al giorno,
massimo 4 revisioni e 12 interventi a Roma dalle 08 incluse
alle 21 escluse. Due correzioni fallite bloccano l'incarico. Per ogni modifica
servono controlli locali, revisione indipendente, CI, coda e verifica online.
Pausa e revoca impediscono nuovi passi ai controlli successivi. Un effetto
già iniziato richiede riconciliazione. La cronologia delle esecuzioni non cambia
la roadmap. I rapporti consultivi mantengono il proprio comando e storico.
[Contratto e limiti](../../design/2026-12-28-coordinator-execution/design.md).
Prove in execution-policy.test.ts, agent-runs.contract.test.ts, execution.test.tsx,
test_execution.py, sentry-gate.test.mjs e individual-ordering.spec.ts con dati
simulati. planning.test.ts verifica anche le quote e i cambi di Vision. Il primo ciclo reale con proposte richiede verifica separata.

Nel pilota il superadmin abilitato agli agenti gestisce PC Andrea. Il programma
giornaliero italiano mantiene il PC sveglio dalle 08 alle 23 anche a sessione
bloccata. Dalle 23 alle 07 incluse controlla ogni 15 minuti. Dopo 30 minuti
senza input e in assenza di finestre personali o lavoro in corso, preavviso
di 60 secondi. Annulla sul desktop salta il tentativo. Mantieni acceso stanotte
interrompe anche il preavviso a schermo bloccato e vale fino al prossimo
risveglio, salvo Ripristina programma. La deroga richiede la conferma del
server prima della decisione finale. Non riattiva un PC già ibernato.

Salva modifica solo i campi cambiati. Un conflitto mantiene la bozza, un
esito incerto richiede rilettura. Il contatto del PC distingue ricezione
e salvataggio. In caso di dati incerti o rete assente resta acceso.
L'automazione disattivata rilascia timer e richiesta di veglia. Le modifiche
a PC già ibernato saranno ricevute al successivo contatto. Il PIN resta
obbligatorio e dopo riavvio è necessario il primo accesso.
[Contratto e criteri](../../design/2026-12-28-pc-power/design.md).
Prove in test_pc_power.py, pc-power.test.tsx, agent-runs.contract.test.ts,
restaurant-onboarding.http.contract.test.ts e individual-ordering.spec.ts.
Il test browser usa dati simulati. La notte completa richiede verifica fisica.

Estensione interna di F26. In /piattaforma/agenti il superadmin espressamente
autorizzato consulta l'ultimo rapporto o seleziona un rapporto precedente.
La cronologia identifica data di acquisizione e revisione delle fonti.
Le priorità sono ordinate per livello e poi secondo l'ordine del rapporto.
Le schede contano solo incarichi principali aperti, il filtro per agente
include anche le collaborazioni. Dipendenze e criteri si leggono nel dettaglio.
Lo stato appartiene all'attività. Le assegnazioni restano proposte.
Avvia coordinatore accoda un'analisi anche a PC spento. Mostrare attesa,
esecuzione o esito e aggiornare lo storico senza cambiare il rapporto selezionato.
La prima disponibilità giornaliera di Codex (Roma) copre anche la richiesta
in attesa. Ulteriori clic dopo la conclusione richiedono un'altra analisi.
Le valutazioni riportano l'ultima verifica del singolo agente. Nessuna nuova Issue.

L'API richiede ruolo e grant per ID ed email a ogni lettura. Negare accessi
diretti non autorizzati senza dati. Su errore impedire la visualizzazione di
dati precedenti. Ripetere la lettura al ritorno nella scheda. Distinguere
errore, archivio vuoto e ricerca vuota. Il processo locale ha un MCP privato
separato da operatori e clienti. I rapporti contengono analisi e proposte. La verifica giornaliera
Sheets trasferisce il registro completo, comprese le attività future condizionali,
con il [publisher privato](../../../scripts/coordinator/README.md#roadmap).
Per ID aggiorna i campi del foglio mantenendo le assegnazioni. L'importazione
non avvia sviluppi e non rinnova le valutazioni degli agenti. Se incompleta,
superata o in conflitto con un'analisi conserva l'ultimo registro valido.
Il pannello già aperto rilegge l'importazione al ritorno nella scheda
o alla successiva analisi, conservando l'eventuale selezione storica.
Vedere agent-runs.contract.test.ts per concorrenza e revoca.
[Contratto](../../../services/checkout-api/src/restaurant-onboarding/README.md#rapporti-degli-agenti).
Test in apps/admin/src/test/agents.test.tsx, restaurant-onboarding-ui.contract.test.tsx,
restaurant-onboarding.lifecycle.test.ts e restaurant-onboarding.http.contract.test.ts.

## Duplicazione da Pizzerie

Nel dettaglio della sede il SuperAdmin usa **Duplica sede**, controlla i conteggi e indica il nuovo nome. Menu e prezzi comprende ricette, varianti e ingredienti senza giacenze. Foto e Promozioni dipendono dal menu. Senza foto vengono escluse anche le immagini delle offerte. Orari e capacità comprende la settimana ordinaria senza deroghe. Zone di consegna e Logo e colori sono separati. Senza marchio personalizzato si applica PizzaOS.

La copia contiene solo il pubblicato. Non trasferisce contatti, accessi, storico, ordini, fatturazione, credenziali, indirizzo o sottodominio. Resta a ordini sospesi fino alla configurazione di indirizzo e sottodominio e all'attivazione esplicita. Una sorgente cambiata richiede una nuova anteprima. Le immagini mancanti annullano l'intera scrittura. In caso di risposta incerta, **Verifica esito** recupera la ricevuta per account e sede nella stessa scheda. Se assente, **Riprova** riutilizza la richiesta.

Verifiche locali in `store-promotions.postgres.contract.test.ts`, `http-app.test.ts` e `restaurant-onboarding-ui.contract.test.tsx`. La duplicazione è riservata al pannello.

## Ordini in contanti in Produzione

Il SuperAdmin apre Pizzerie e sceglie una sede. Il comando è disponibile con
Stripe disattivato e, dopo l'attivazione di Stripe, per le sedi senza Connect
operativo. La configurazione della piattaforma conserva permessi e revoche.
Quando Connect è pronto si applicano le regole ordinarie della sede.
«Abilita ordini in contanti» richiede conferma per quella pizzeria. Il servizio
verifica sotto lock sottodominio, sito visibile, copia completata, indirizzo,
menu visibile, ammissione dei contanti e validità commerciale per le sedi
registrate. Abilitazione e accettazione iniziale sono atomiche. Prima del
collaudo configurare gli orari dei servizi e controllare dal menu cliente
che ci sia una fascia prenotabile. Senza calendario il catalogo resta chiuso.
Un gestore
può poi sospendere o riprendere da «Accetta nuovi ordini» nel Profilo.
«Disabilita ordini in contanti» revoca il permesso e chiude i nuovi ordini
anche se il sito è oscurato. Una sede copiata non eredita il permesso.

Il comando cambia dopo rilettura della stessa sede. Un conflitto richiede una
nuova scelta. Una risposta persa non provoca un secondo invio. La conferma
non si trasferisce a un'altra sede. Nessun comando MCP in Produzione.
[Contratto e verifiche](../../design/2027-01-02-cash-superadmin/design.md).
Per gli incassi elettronici serve un [controllo Stripe separato](../../../docs/stripe-production-preflight.md).

## Copia selettiva fra ambienti operativi

In Pizzerie il SuperAdmin vede **Copia in Sandbox** e **Copia in Produzione** dal Pilot,
solo **Copia in Produzione** dalla Sandbox operativa. Prima del trasferimento il ricevitore privato non espone il pannello.
Il profilo pubblico permette al SuperAdmin di gestire le sedi senza
attivarne alcuna al primo avvio. Il SuperAdmin può autorizzare i contanti per singola sede. La demo pubblica conserva il POC del Pilot
dopo il salvataggio del contatto. Le sessioni non attraversano gli ambienti. Senza collegamento configurato l'azione remota è disattivata. Il simulatore
Sandbox non contiene questa funzione. L'ambiente di destinazione deve consentire
l'accesso a un SuperAdmin verificato con la stessa email. Nessuna sessione viene copiata.

Scegliere il nome e almeno un gruppo di **Duplica sede**. Valgono le stesse dipendenze
ed esclusioni. Controllare direzione e conteggi, poi confermare. Cambiare nome o scelte
richiede una nuova anteprima. Cambiamenti ai contenuti selezionati o ai media
invalidano la conferma. La copia nasce nascosta e a ordini sospesi, con nuovi ID
e senza titolare. In Sandbox il gestionale, il cliente e il rider usano il normale
percorso di test dopo la configurazione degli accessi, dell'indirizzo e la riattivazione esplicita sul dominio cliente condiviso. In Produzione restano necessarie le condizioni
di apertura della sede. La copia non equivale alla conversione commerciale.

Se la risposta manca, **Verifica esito** interroga la ricevuta della destinazione.
Per Sandbox il collegamento diretto apre Pizzerie con la sessione locale e legge
solo la ricevuta. Per Produzione si verifica l'esito dalla sorgente. Se assente, riprovare dalla scheda di origine con la stessa richiesta.
La disattivazione della sorgente impedisce nuove copie. Nessun aggiornamento automatico
delle copie già create.

Il SuperAdmin autenticato nel Pilot apre Sandbox dal selettore tramite un invito
monouso associato alla stessa email verificata. Dalla Dashboard PizzaOS in Sandbox emette
inviti nominativi distinti per gestionale, cliente e rider. Condivide privatamente
i link, validi 15 minuti. Una sessione dura 12 ore ed è vincolata al dominio.
L'invito non concede incarichi sulla sede. Assegnarli dal gestionale dopo il primo
accesso. La prima operazione sugli inviti dopo la scadenza elimina i dati nominativi
scaduti conservando il riferimento opaco contro i duplicati.

Il cliente di prova conferma maggiore età e documenti e usa il numero simulato.
Indirizzi e coordinate sono simulati, senza geocodifica esterna. Sono ammessi
contanti di prova e, con piattaforma Stripe Sandbox dedicata, [carte di prova](customer-ordering-and-payment.md#carte-stripe-nella-sandbox-operativa).
Restano esclusi email, notifiche push e incassi reali. Dopo la copia confermata
o la verifica di una copia esistente si associa un conto Connect di prova per
sede. La creazione del conto è separata dalla transazione di copia.
Chi gestisce la Sandbox completa la registrazione simulata del nuovo conto
su Stripe. L'ingresso autenticato del SuperAdmin da Pilot ripete il controllo
delle sedi in attesa. Se manca la conferma o Stripe è indisponibile, la sede
resta disponibile per i contanti. La Produzione
riceve richieste firmate, con verifica dell'identità anche in destinazione.
Il Pilot, la Sandbox e il ricevitore privato possono utilizzare revisioni Git
diverse. Sono distinti il protocollo di copia e quello di ingresso. Il
SuperAdmin verifica separatamente la disponibilità dei due percorsi. Un
formato di copia incompatibile o una proiezione che perde dati impediscono
di completare la copia. L'ingresso resta possibile se il suo protocollo è
compatibile. Un collegamento non verificabile richiede un controllo e non
costituisce conferma di esito di un'operazione già inviata.
Un cambio di formato invalida l'anteprima aperta e richiede di ripeterla.
Le ricevute delle copie già completate restano consultabili.

[Specifica](../../design/2026-12-29-store-environment-copy/design.md) e
[profilo operativo](../../design/2026-12-29-operational-copy/design.md).
Prove con PostgreSQL in sandbox-operational.contract.test.ts, sandbox-invites.contract.test.ts
e initialization.contract.test.ts. Il collaudo online richiede verifiche separate per ambiente.
Prove locali in copy-compatibility.test.ts, demo-transfer-adapter.postgres.test.ts, restaurant-onboarding-ui.contract.test.tsx
e restaurant-proposal.spec.ts con risposte simulate del pannello. T024 resta aperta per
l'abilitazione e il collaudo degli ambienti reali.

## Conversione demo commerciale

Nell’admin di produzione, **Pizzerie** mostra le registrazioni locali come
Produzione e le demo autorizzate come Sandbox. Ambiente e Avanzamento si
combinano con la ricerca. Aprire una demo mostra solo il suo trasferimento.
Gli ID dei due ambienti possono coincidere. Cambiando dettaglio si conservano
le scelte della scheda per operatore e demo, ma serve una nuova anteprima.
Dopo il collegamento la demo resta in elenco e continua a funzionare nella
sandbox indipendentemente dalla sede di produzione.

La prova gratuita è una condizione del canone. La registrazione pubblica con
prova e il percorso Grow assistito dopo pagamento confermato creano direttamente
una sede di produzione, senza creare una demo. Il primo salvataggio Grow in
produzione riserva lo stesso indirizzo normalizzato utilizzato dalla prova e
dal trasferimento. Un altro titolare riceve un conflitto. Le registrazioni
di collaudo nel pilota rimangono nel pilota. La sandbox rifiuta iscrizioni e
avvio del checkout di registrazione.

T024 resta da verificare online. L’adattatore del servizio è predisposto
ma scollegato dal runtime. Nessun endpoint di esportazione attivo. Il pilota
non mostra le sedi come commerciali e non partecipa al trasferimento.

Da una demo sandbox il SuperAdmin seleziona i gruppi di **Duplica sede** e
verifica l'anteprima, inclusi account di produzione verificato e indirizzo.
La conferma registra la verifica manuale di titolarità. Le promozioni selezionate
richiedono un controllo esplicito. La nuova sede ha ordini sospesi e indirizzo
da riconfermare. Valgono le esclusioni della duplicazione. La demo non cambia.
Se la sede risulta già registrata dallo stesso titolare, si registra solo il
collegamento, senza importare contenuti o modificare la prova. Registrazioni
in preparazione, dati ambigui e conflitti richiedono una nuova verifica.

POST `/v1/pilot/restaurant-onboarding/platform/demos/:id/transfer` usa il
contratto `DemoTransferRequest`. Revisione e ricevuta vincolano soggetto,
sorgente, destinazione e scelta. Dopo risposta incerta rileggere l'esito
prima di riprovare con la stessa richiesta. Il contratto transazionale
richiede la stessa riserva di indirizzo di registrazione e un'installazione
atomica con media, verifica e ricevuta. Solo pannello, nessuna azione MCP.

Per il trasferimento servono autorizzazioni indipendenti nei due ambienti.
Sandbox controlla la demo commerciale autorizzata, il titolare verificato
assegnato alla sede e il SuperAdmin. Produzione verifica il proprio SuperAdmin,
l’identità locale del titolare e i dati di registrazione autorizzati. Il contatto
pubblico non basta. I due servizi autenticano richiesta e risposta sulla stessa
versione verificata. Una variazione di identità, contenuti selezionati, media,
indirizzo o registrazione invalida l’anteprima. Una revoca durante la conferma
annulla la scrittura se rilevata entro l’attestazione finale.

La nuova registrazione riserva l’indirizzo senza consumare l’ingresso Grow
diretto del titolare. Non avvia una prova, un pagamento o la pubblicazione.
Solo il titolare locale riceve l’accesso e le autorizzazioni agli aggiornamenti
in tempo reale. Le immagini selezionate sono lette per sede, verificate e
riscritte con nuovi ID. La ricevuta è recuperabile in Produzione anche con
Sandbox irraggiungibile, a parità di operatore, titolare, demo e richiesta.

`demo-transfer-adapter.postgres.test.ts` usa due schemi PostgreSQL isolati,
chiavi effimere e un canale locale. `demo-transfer*.test.ts` copre anche
le precondizioni e la concorrenza con la registrazione. Le prove browser
`restaurant-onboarding-ui.contract.test.tsx` e `individual-ordering.spec.ts`
usano risposte simulate. Prima dell’abilitazione restano la verifica T024,
la configurazione dei permessi, delle chiavi e del trasporto privato,
il collegamento al runtime e il collaudo online separato.

## Registrazione, canone e configurazione

1. Il titolare apre il link diretto `/registrazione` sull'host admin e verifica l'email con Google o magic link. Invia nome, cognome, telefono, nome e indirizzo della pizzeria. Lo stesso account ritrova la propria registrazione dopo un nuovo accesso. Ogni registrazione e ogni canone corrispondono a una sede, anche quando il medesimo titolare ne gestisce più di una.
2. Sceglie Essential o Grow alle condizioni pubblicate nel CMS. Complete resta in lista d’attesa. La registrazione della sede dà accesso alla prova senza carta e concede il permesso operativo al titolare. Durata iniziale di due mesi di calendario dalla registrazione della sede, con giorno ridotto all’ultimo disponibile in UTC. Il titolare configura la sede e conferma la posizione tramite il Profilo.
3. In **Integrazioni** il titolare avvia su Stripe un conto nuovo o autorizza un conto esistente compatibile. In sandbox, anche per la sede pilota adottata, il nuovo conto richiede le carte insieme alla capacità Stripe transfers necessaria e poi Satispay. La richiesta non movimenta denaro. Carte, addebiti e accrediti abilitati bastano per gli incassi con carta anche quando Satispay è in verifica o indisponibile. Il checkout verifica separatamente Satispay sul conto della sede. Il consenso OAuth per un conto Standard compatibile non ne modifica le capacità. Le richieste di verifica e i dati bancari restano su Stripe. Un codice OAuth già scambiato non si riutilizza nemmeno dopo un errore. Un link interrotto si rigenera sullo stesso conto. Un esito di creazione incerto blocca il cambio di percorso fino alla riconciliazione. In sandbox il titolare può riprendere anche dopo il rifiuto per transfers mancante. Il servizio verifica con Stripe il rifiuto originale, anche nella forma completa con il collegamento alla documentazione sulle carte, prima di cambiare la chiave e conserva la scadenza della prenotazione. Il titolare può riprendere la verifica. Gli stati riflettono i dati confermati del conto. Il collegamento già associato alla sede può essere ripreso sullo stesso conto. Un conto assegnato a un'altra sede richiede un intervento di assistenza. Le email operative restano consultabili nella stessa pagina.
4. Il super admin pubblica con un sottodominio disponibile, prova o canone della sede ancora attivo, indirizzo confermato e almeno un prodotto disponibile in una categoria visibile del menu pubblicato. La pubblicazione esplicita autorizza i contanti di default anche senza Connect. Se la sede esclude i contanti serve il conto della sede pronto. Restano validi i divieti per cliente e ordine. Carte e Satispay richiedono comunque il conto idoneo e le rispettive abilitazioni. La tolleranza vale solo per sedi già pubblicate. Alla scadenza del periodo, anche con una proroga della tolleranza, una prima pubblicazione viene respinta. Se la scadenza interviene dopo la lettura, il super admin deve aggiornare il dettaglio e attendere la conferma del rinnovo prima di riprovare.
5. La prima pubblicazione lascia gli ordini sospesi. L'operatore li attiva separatamente, con i controlli di configurazione e disponibilità. Dopo una risposta incerta il super admin rilegge la sede. Ripetere lo stesso sottodominio conserva lo stato operativo corrente. Il test PostgreSQL restaurant-merchant-fulfillment.postgres.contract.test.ts verifica pubblicazione concorrente, canone, apertura e tentativi di pagamento.

In produzione la registrazione autonoma segue la prova del listino pubblicato. Grow diretto resta assistito via API e richiede il primo pagamento confermato prima della creazione della sede. La provenienza da demo non autorizza incassi, pubblicazione o apertura. Il trasferimento dei dati è separato.

## Prova e canone della singola sede

- La scelta proveniente dalla landing sopravvive all’accesso. L’attribuzione marketing facoltativa non determina il prezzo. Il servizio rilegge l’offerta sotto lock di pubblicazione e conserva i prezzi dei due piani. Il cambio in prova lascia invariati periodo, sede e consumi. Dopo sette giorni di tolleranza senza incasso sono sospesi i nuovi impegni economici. Le lavorazioni in corso restano possibili.
- Una richiesta con gli stessi dati e lo stesso identificativo può riprendere la preparazione della sede senza generare una seconda prova. Il vincolo sull’indirizzo normalizzato intercetta duplicati anche su altri account. Non certifica la corrispondenza fisica, gli indirizzi condivisi o ambigui richiedono verifica. L’avvio coincide con l’invio dei dati del ristorante, non con un precedente login a titolo diverso.
- Al termine della prova il titolare può pagare con Stripe Checkout. Avviare il pagamento vincola quel canone a Stripe per impedire incassi concorrenti. Una sessione aperta è riprendibile, una scaduta può essere rigenerata. L’attivazione richiede la fattura pagata. Per i rapporti precedenti con Checkout già avviato resta la creazione della sede dopo il primo pagamento.
- In alternativa, il super admin conferma il bonifico mensile dalla sede. Una conferma registra l’incasso e aggiorna la scadenza nella stessa transazione. Un mese decorre dalla scadenza durante la tolleranza oppure dalla conferma dopo la sospensione. Sul bonifico il passaggio a Grow avviene soltanto dopo conferma del conguaglio calcolato sul periodo residuo alla richiesta. Il passaggio a Essential decorre dal rinnovo. La disdetta conserva l’accesso al servizio fino alla fine del periodo. Il super admin può prorogare la tolleranza e personalizzare il canone prima del passaggio a Stripe.
- Limiti di questa modifica. Il riepilogo mostra il termine di recupero a 90 giorni. Restano da implementare il vincolo temporale dell’export per i soli dati autorizzati e le regole di conservazione distinte per dati globali e documenti contabili. Il cambio piano dopo conversione a Stripe, il controllo dei diritti per ogni singola funzione e i consumi specifici di piano richiedono i flussi proprietari. Nessuna offerta annuale nel pannello.
- Prove locali con PostgreSQL 18 e provider simulato in restaurant-onboarding.lifecycle.test.ts, restaurant-onboarding.commercial.test.ts e restaurant-onboarding-ui.contract.test.tsx. La conferma online richiede separatamente registrazione, pubblicazione, un rinnovo e il recupero nei rispettivi ambienti.

## Onboarding manuale nel Profilo

Il gestore di una sede già assegnata apre **Profilo** e seleziona **Onboarding**. L’azione è disponibile anche per una sede già configurata. Registrazione, login, pagamento, link diretti e ricaricamento non avviano il percorso. La creazione sede e la demo restano separate.

La guida mostra **Vendi panini?**. Solo una risposta positiva mostra il collegamento al Menu. Pane, impasti e uso del forno si configurano interamente nel Menu. Il collegamento non sceglie, modifica o pubblica bozze.

1. Nel [Profilo](store-configuration.md) verifica identità e contatti, conferma l’indirizzo, imposta aperture e zone di consegna. I collegamenti interni portano ai campi del form corrente. Restano attivi l’autosalvataggio e le conferme dei singoli campi. Con la guida aperta anche **Pianificazione di cucina e consegne** nel calendario porta al secondo passo. Fuori dalla guida rimane il collegamento ordinario alle Regole.
2. In [Regole della bacheca](operations-and-delivery.md#visualizzazione-operativa) configura reparti, capacità, smistamento, priorità e rider. Le schede Cucina, Consegne, Fasce orarie e Turni condividono una bozza. Configurazione guidata permette di percorrerle in ordine. Le schede raccolgono fascia normale e flessibile, intervallo delle proposte, sconto, preparazione e margine, capienza della borsa, consegne per giro, soste e tempo massimo dalla sfornata. Con gli orari del Profilo salvati, **Pranzo e cena** permette di indicare pizzaioli e rider per ciascun servizio aperto. Il gestore regola **Inizio cena** (16:00) e **Mezzo predefinito** (auto), quindi può aprire **Personalizza la settimana** per modificare soltanto alcuni giorni o fasce. Le regole dei [posti senza nominativo](operations-and-delivery.md#personale-a-pranzo-e-a-cena) si applicano con la pianificazione attiva. Le eccezioni valgono per la sola data scelta. Il gestore applica le modifiche con **Salva regole**. Attivare la pianificazione richiede una scelta esplicita.

Apertura, passaggio tra le sezioni e chiusura non salvano configurazioni né abilitano gli ordini. La bozza del Profilo rimane montata mentre si consultano le Regole. Un errore di lettura consente un nuovo tentativo. Una modifica concorrente incompatibile blocca l’invio delle Regole e una risposta incerta richiede la rilettura. L’uscita dalle Regole chiede conferma per le relative modifiche pendenti. Annullando si conserva la bozza. Cambiare sezione o sede dopo la conferma chiude la guida. Il percorso si può riaprire dal primo passo e non persiste avanzamento.

[Test del pannello](../../../apps/admin/src/test/manual-onboarding.test.tsx) · [Percorso Chromium con servizio isolato](../../../tests/e2e/operational-board.spec.ts) · [Requisiti e verifiche](../../design/2026-12-15-manual-onboarding/design.md)

## Abbonamento e controllo della piattaforma

La sezione **Abbonamento** rilegge periodicamente il riepilogo mentre la pagina è visibile e quando torna visibile. Se il caricamento fallisce, mostra l’errore e il pulsante **Riprova**. Il pulsante scompare durante il nuovo tentativo e dopo una lettura riuscita. Il [test UI](../../../apps/admin/src/test/restaurant-onboarding-ui.contract.test.tsx) verifica la disponibilità del pulsante e l’avvio del nuovo tentativo.

In **Abbonamento** il titolare consulta il piano, le scadenze e le fatture della sede, scarica i PDF e può programmare la disdetta o riattivare il rinnovo prima della fine del periodo. Può cambiare la carta di rinnovo con il modulo Stripe integrato e aggiornare ragione sociale, email di fatturazione, indirizzo e partita IVA. Le fatture già finalizzate conservano i dati di emissione.

Il primo tentativo fallito di un rinnovo apre 7 giorni di tolleranza. I tentativi successivi conservano la scadenza. Durante la tolleranza e la sospensione l'admin mostra al titolare un avviso con collegamento ad **Abbonamento**. Una fattura aperta e pagabile si salda con la carta di rinnovo o un’altra carta. Stripe conferma l’addebito, gestisce l’eventuale verifica bancaria e mantiene la scelta della carta di rinnovo. La conferma di pagamento ripristina l'abilitazione secondo la configurazione della sede. Il pagamento di un insoluto dopo la scadenza del canone salda il documento senza riattivare il servizio. La fine della tolleranza o la scadenza del periodo disdetto bloccano i nuovi impegni economici. Storico, gestione degli ordini già ricevuti e riconciliazioni restano disponibili. A canone operativo, una restrizione Stripe della carta lascia disponibili i contanti nelle sedi che li prevedono.

La console del super admin ha tre viste. **Dashboard PizzaOS** mostra indicatori e anteprima delle pizzerie. **Pizzerie** mostra ricerca, filtri e dettaglio laterale della sede selezionata, raggiungibile anche tramite URL. Il dettaglio mostra i requisiti mancanti per la pubblicazione, incluse le fasi di primo pagamento e creazione sede, e le azioni disponibili. Le sedi pilota seguono il loro flusso di configurazione. **Canoni PizzaOS** mostra le fatture Stripe del canone di tutte le pizzerie per data di emissione e permette di aprire il documento e il dettaglio della sede. Il dettaglio conserva lo storico delle fatture della singola pizzeria.

Gli incassi sommano i pagamenti fattura confermati nel periodo selezionato, nel fuso Europe/Rome. Una fattura emessa in un mese e saldata nel successivo compare nella tabella del primo e contribuisce agli incassi del secondo. Gli insoluti derivano dalle fatture aperte e inesigibili. I rinnovi imminenti comprendono i canoni attivi con rinnovo nei prossimi 30 giorni. Gli incassi degli ordini confluiscono direttamente nello Stripe della pizzeria. Le fatture del canone appartengono allo Stripe PizzaOS.

Il super admin può disdire a fine periodo o ripristinare il rinnovo prima della scadenza. Se Stripe ha già cambiato lo stato, la dashboard mostra lo stato riconciliato e richiede una nuova azione. Quando il super admin entra nella sede, la fascia con il nome della pizzeria rimane visibile e offre il ritorno alla piattaforma. I collaboratori conservano l'accesso operativo sulle sedi assegnate. Fatture e azioni finanziarie sono riservate ai ruoli previsti dal contratto.

## Oscuramento del sito di una sede

In **Pizzerie**, il superadmin apre una sede già creata e conferma **Oscura sito**. L’elenco mostra **Sito oscurato**. Il menu, le promozioni e le immagini pubbliche diventano indisponibili e il servizio rifiuta nuovi ordini e pagamenti. Gli operatori possono continuare a lavorare dalla sede. I clienti autorizzati possono accedere allo storico, seguire gli ordini e completare i pagamenti già impegnati.

Il client carica i media delle sedi attraverso il proxy ordini per applicare il controllo di visibilità a ogni richiesta. Next.js ottimizza solo le risorse statiche incluse nell’app.

**Riattiva sito** ripristina le regole ordinarie di pubblicazione e ordinazione della sede. Il servizio mantiene l’indirizzo pubblico e i dati e confronta la revisione dell’oscuramento nella stessa transazione che aggiorna la sede. Dopo un conflitto o una risposta persa, il pannello rilegge lo stato prima di consentire un altro comando.

## Consumo AI della piattaforma

**Dashboard PizzaOS → Consumo AI** mostra i token rilevati in ingresso, in uscita e in totale per il mese corrente in Europe/Rome. Indica l’inizio della rilevazione e quante richieste inviate nel mese sono prive di conteggio. Le generazioni per catalogo e promozioni contribuiscono allo stesso riepilogo. La funzione è di monitoraggio. **Apri fatturazione OpenAI** apre il saldo prepagato nel portale del provider.

I [contratti locali](../../../services/checkout-api/src/superadmin-store-ai.contract.test.ts) verificano permessi, revisione, accesso agli ordini e conteggio con risposte simulate. Il [flusso browser](../../../tests/e2e/operational-domains.spec.ts) verifica i comandi e il riquadro nel pannello. Il collaudo nel pilota richiede il rilascio coordinato e una generazione reale.

## Associazione di una sede già pubblicata nel pilota

Per una sede pilota già pubblicata l'operazione amministrativa può preparare Grow sull'ID esistente, con un account titolare già verificato e abilitato sulla sede. Il titolare usa il Checkout sandbox del flusso di registrazione e collega Stripe per gli ordini dalla schermata Integrazioni. Il sito continua a usare le regole del pilota mentre manca uno dei due passaggi. Quando il servizio ha confermato il primo pagamento, il canone attivo e l'abilitazione del conto Connect, Billing o Connect attivano le regole Grow nella propria transazione. Gli ordini successivi seguono le regole del canone. Identità, sottodominio, menu, permessi e storico appartengono alla sede originaria.

Il superadmin può aprire lo stesso Checkout sandbox dal dettaglio della sede predisposta. La suite locale PostgreSQL verifica il passaggio in entrambi gli ordini di conferma Stripe, la ripresa del Checkout e la continuità del sito. [Test del collegamento](../../../services/checkout-api/src/restaurant-merchant-fulfillment.postgres.contract.test.ts)

## Casi limite e verifica

- Sessioni scadute e link Connect interrotti consentono di riprendere il percorso dopo l'accesso. Il callback richiede la stessa identità titolare che ha avviato la richiesta. L'abilitazione del conto si basa sulle capacità confermate da Stripe.
- Il collegamento diretto a Integrazioni con sede esplicita conserva la destinazione durante l'accesso Google o email. Se la sede non è più accessibile o il parametro è ambiguo, il pannello non propone le azioni Stripe di un'altra pizzeria. Aprire il collegamento non avvia operazioni Stripe.
- Il superadmin usa **Invita a configurare Stripe** dal dettaglio di una sede predisposta con titolare e conto da collegare o completare. Email operative applica i destinatari consentiti. La ricevuta del tentativo resta separata dallo stato del conto. Due richieste sulla stessa revisione producono al massimo un invio. Una risposta persa richiede la rilettura e un esito SMTP incerto impedisce una nuova spedizione. Solo il titolare autenticato può scegliere il conto, dare il consenso e riprendere la configurazione.
- Doppio invio, webhook duplicati, risposta inattesa e aggiornamenti fuori ordine preservano una singola registrazione e un solo addebito iniziale. Il servizio protegge la transizione di pubblicazione e le prenotazioni economiche con precondizioni nella transazione di scrittura.
- Se un requisito di pubblicazione cambia dopo la lettura, la transazione verifica lo stato corrente. La console conserva il sottodominio inserito e rilegge la sede prima di un nuovo invio in caso di esito incerto. La verifica locale usa PostgreSQL e Stripe simulato. Il recupero delle date storiche da Stripe test è documentato nella configurazione del servizio.
- Le modifiche di fatturazione preservano i campi indipendenti e segnalano i conflitti sullo stesso campo. Dopo un esito incerto si verifica il risultato prima di ripetere una scrittura. La sostituzione della partita IVA può riprendere la stessa operazione dopo un’interruzione. Il pagamento riprende l’intento Stripe della fattura e mostra l’esito pagato dopo la conferma del documento.
- Stripe test è il perimetro di attivazione. Il collaudo con Google, email e Stripe esterni e l'apertura commerciale restano evidenze distinte. D16/D31 includono la decisione sul trattamento IVA e sugli adempimenti fiscali.

Per la console, la verifica locale copre il contratto della UI, i requisiti nel servizio con PostgreSQL e Stripe simulato, e la navigazione sui domini admin e rider. Il recupero dello storico sul progetto Stripe test richiede le credenziali dell'ambiente associato.

[Disegno SDD dell'onboarding](../../design/2026-12-08-restaurant-onboarding/design.md) · [Verifiche locali dell'onboarding](../../design/2026-12-08-restaurant-onboarding/REVIEW.md) · [Disegno SDD della console](../../design/2026-12-08-platform-console/design.md) · [Test UI della console](../../../apps/admin/src/test/restaurant-onboarding-ui.contract.test.tsx) · [Test di pubblicazione](../../../services/checkout-api/src/restaurant-merchant-fulfillment.postgres.contract.test.ts) · [Test delle fatture](../../../services/checkout-api/src/restaurant-onboarding.lifecycle.test.ts) · [Test browser](../../../tests/e2e/operational-domains.spec.ts) · [Configurazione del servizio](../../../services/checkout-api/src/restaurant-onboarding/README.md)

### Sentry nel pannello Agenti del pilota

Nella vista Panoramica di Agenti, Sentry compare subito sotto la Squadra. Il
lettore superadmin esplicitamente autorizzato può selezionare Monitoraggio,
Assistita o Automatica, iniziale sul pilota. In Assistita conferma con Approva
merge e rilascio dopo aver controllato PR e SHA. In caso di conflitto o risposta
incerta il pannello rilegge senza ripetere la scrittura, mantiene l'intenzione
non confermata e richiede una nuova azione. Ogni cambio livello invalida la
prova precedente. La [diagnosi](backend-observability.md#sentry-nel-pilota)
e le verifiche di rilascio sono indipendenti dai rapporti giornalieri.
