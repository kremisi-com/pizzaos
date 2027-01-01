# Profilo cliente, vantaggi e comunicazioni

Owner: `services/checkout-api` per dati, autorizzazioni, economia e provider; client per profilo mobile; admin per configurazione e operazioni della sede. Le decisioni approvate il 4 dicembre 2026 sono implementate nel codice locale. [Specifica e riesame](../../design/2026-12-04-customer-profile/design.md). Nessun rilascio online di questo incremento è implicito.

## Profilo e dati account

Per un telefono nuovo o modificato, la [verifica SMS/WhatsApp](platform-integrations.md#verifica-del-numero-cliente) precede «Conferma nuovi dati». La prova è consumata atomicamente con i campi intenzionali; nome e nascita non vengono salvati anticipatamente. Contatti legacy utilizzabili senza verifica. L'attivazione delle verifiche appartiene al superadmin, non alla sede.

Per il collaudo, **Accesso e account** contiene «posizione rider simulata». Lo switch è spento inizialmente e si applica al browser e all'account corrente. [Comportamento nel dettaglio Ordini](customer-ordering-and-payment.md#posizione-del-rider-e-arrivo-stimato)

`/ordina/profilo` presenta riepiloghi di saldo e abbonamento e sei sezioni indipendenti, espandibili contemporaneamente: Dati personali, Fedeltà e vantaggi, Abbonamento, Notifiche e comunicazioni, Dati di fatturazione, Accesso e account. Sede conservata dal checkout; sul dominio assegnato è limitata dal servizio. Ospite invitato ad accedere, senza letture private.

Nome e telefono sono modificabili. Il compleanno è facoltativo e riguarda una sola pizzeria. Email e modalità di accesso sono consultabili. I campi modificabili hanno icona matita e fondo chiaro; quelli consultabili hanno lucchetto e fondo attenuato. «Conferma nuovi dati» valida il form e invia insieme soltanto nome e telefono cambiati, con le rispettive precondizioni originali, attraverso CustomerProfileApi.save. Il blur non salva.

Il compleanno si gestisce in **Notifiche e comunicazioni**. Le vecchie informazioni globali sono escluse dal contratto profilo e dagli usi promozionali. [Scelte per sede](customer-marketing-preferences.md).

Errori o conflitti conservano le bozze e usano Riprova per la riconciliazione; modifiche successive confermate durante una scrittura entrano in coda, quelle non confermate restano bozze. Un campo indipendente aggiornato altrove non viene riscritto; un conflitto su uno dei campi inviati rifiuta l’intera conferma, senza salvataggi parziali.

Copertura locale: `apps/client/src/test/customer-profile-complete.contract.test.tsx` (campi indipendenti e in conflitto, coda, bozze non confermate, risposta persa, letture tardive e smontaggio) e `tests/e2e/checkout-profile.spec.ts` (persistenza, compleanno facoltativo e layout mobile). Nessuna prova online implicita.

Il telefono è condiviso con il completamento dopo login e i prossimi ordini. Solo una sede collegata e autorizzata vede la data e può correggerla, con precondizione, verifica al commit e audit. Il cambio di sede non trasferisce il consenso.

Rubrica fiscale unica privata/azienda. Privato: nome/cognome, codice fiscale e indirizzo italiano. Azienda: ragione sociale, partita IVA, codice fiscale se diverso, indirizzo e codice destinatario/PEC. Salvataggio automatico dei dati completi; rimozione esplicita. Nessuna richiesta, emissione o consegna di documenti fiscali.

Owner delle scritture è il servizio profilo. Unità atomica: campi intenzionali dello stesso account, identità/contatto condivisi e audit; omissione conserva, null svuota facoltativi. Expected/value per campo e confronto semantico dei dati fiscali. Nome/telefono indipendenti convivono; precondizione dello stesso campo superata rifiuta l'intero comando. Retry già applicato innocuo. Il completamento telefono invia il valore letto come expectedPhone e usa il medesimo lock account. Ordini storici immutati. Revisioni account aggiornate nella stessa transazione.

Il client conserva draft e precondizioni durante coda, letture tardive e invalidazioni. Dopo esito incerto rilegge prima del retry; un conflitto non acquisisce un nuovo expected in silenzio. Riprova o scelta esplicita dei dati salvati; successo solo con risultato confermato ed editor consistente. Cambio risorsa/smontaggio interrompe la coda, non il commit già inviato.

L'uscita dalla pagina con modifiche o richieste non riconciliate richiede conferma del browser. Un cambio sede con preferenze promozionali non salvate richiede una scelta esplicita prima di lasciare la bozza della sede precedente.

## Fedeltà e coupon

## Clienti della sede e tag marketing

La directory si apre da **Clienti**. Il gestore cerca per nome, email o telefono e filtra per lista o tag. La scheda cliente include correzione del compleanno autorizzato e assegnazione dei coupon personali. I clienti già classificati rimangono in directory per consentire la rimozione dell'assegnazione anche dopo la revoca delle comunicazioni.

Il gestore crea, rinomina e rimuove i tag della sede. La rinomina conserva le associazioni e la rimozione le cancella. In Marketing i tag e la Goldenlist filtrano la selezione esplicita dei destinatari. L'anteprima e l'invio usano le selezioni già previste e i consensi vengono ricontrollati prima dell'invio.

[Contratti e casi verificati](../../design/2026-12-11-customer-classification/design.md).

Saldo, punti impegnati/disponibili, premi, regole e movimenti riusano il [flusso fedeltà](promotions-and-loyalty.md). Il profilo elenca coupon personali assegnati dall'admin e coupon esplicitamente pubblici, con condizioni, validità e disponibilità. Il cliente copia il codice; nessuna modifica automatica al carrello. Codici non pubblicizzati restano utilizzabili da chi li conosce.

L'assegnazione autorizzata crea un coupon riservato al destinatario con condizioni congelate, ID/codice deterministici per richiesta e limiti autorevoli. Non pubblica il template e non concede utilizzo ad altri account. Assegnazione/retry e invalidazioni appartengono alla transazione promozioni; preventivo e checkout verificano destinatario, periodo e utilizzi, senza fidarsi della lista visualizzata.

## Card e abbonamenti della sede

Per il pilota valgono le [decisioni T016](../decisions.md#t016--pilota-reale). Il nuovo acquisto è vincolato all’identità visualizzata. Se cambia la sessione ricaricare il profilo. Il writer verifica nella stessa transazione account, dichiarazione di maggiore età e completamento della prima registrazione. Non tratta un accesso esclusivamente amministrativo come un accesso cliente. Restano distinti recupero di un pagamento esistente, disdetta, [recesso con ricevuta](customer-withdrawals.md) e [cancellazione dei dati](customer-privacy-rights.md).

Admin configura bozze con nome, prezzo, mesi, rinnovo sì/no, sconto percentuale (basis point) o fisso (centesimi), prodotti ammessi e limite ordini opzionale per periodo. Nessun minimo/tetto supplementare. Pubblicazione esplicita; le modifiche a una bozza non cambiano l'offerta pubblicata né le condizioni acquistate, conservate anche ai rinnovi. Un piano attivo/pending per cliente/sede; cambio dopo scadenza, nessun upgrade/conguaglio.

Acquisto separato carta Stripe; non usa coupon/punti e non matura punti. Benefici solo dopo pagamento confermato. ClientSecret effimero e carta soltanto Elements. Periodo in mesi dalla decorrenza confermata, fine mese limitata al giorno disponibile. Disdetta interrompe il rinnovo alla fine del periodo pagato. Mancato rinnovo sospende alla scadenza; recupero pagamento conserva la membership. Il primo acquisto pendente si recupera con la stessa richiesta: non esiste un comando di abbandono/sostituzione di un tentativo incerto.

Rimborso assistito intero periodo: admin richiede, provider riconciliato, benefici revocati soltanto a conferma. Richiesta pendente/risposta incerta non è successo e non consente di perdere il recupero sostituendo la membership. Ordini precedenti e loro prezzi restano invariati.

Un fallimento definitivo del rimborso conserva i benefici e arresta i tentativi automatici: l'operatore può avviare un nuovo tentativo esplicito, con nuova chiave, sul periodo originale. Non si presenta come fallimento un esito ancora incerto.

Sconto automatico sui prodotti ammessi, consegna esclusa: piano → coupon percentuali → coupon fissi → premio → eventuale sconto flessibile esistente. Esempio: 20 euro, piano 10%, coupon 10% = 16,20 euro prima del premio. Fisso mai oltre prodotti ammessi. Gruppo: piano dell'organizzatore sul residuo non pagato; anticipi invariati. Aggiunte successive senza nuova applicazione.

Quote non riserva. Checkout impegna utilizzo e relativi benefici atomicamente con ordine/scorte/slot nelle entità autorevoli. Submission consuma; annullamento/fallimento definitivo restituisce una volta. Rimborso monetario su ordine conservato non restituisce utilizzi. Ultimo utilizzo conteso da due checkout consente un solo impegno. Provider fuori dai lock, marker/idempotenza prima degli effetti, webhook verificati per firma/ambiente e job durevoli per rinnovi/recuperi. Risposte tardive non annullano una disdetta o rimborso più recente.

## Comunicazioni e campagne

[Consensi, revoche e prova per sede](customer-marketing-preferences.md).

Gestione push operative per dispositivo riusa attivazione, permessi negati, compatibilità e istruzioni iOS del [flusso push](order-push.md). Preferenze promozionali email/push inizialmente disattivate, indipendenti per cliente/sede e canale. WhatsApp rinviato: futuro telefono account verificato e priorità WhatsApp/email/push, oggi email/push. Nessun SMS.

Campagne manuali admin: bozza autosalvata, destinatari tutti idonei o selezionati, titolo/testo, coupon opzionale, anteprima e invio confermato immediato/programmazione. Creazione idempotente requestId; revisione per modifiche/invio; consegne/claim persistenti per destinatario. Preferenze rilette subito prima del dispatch. Un solo canale: email prima di push; fallback solo dopo rifiuto certo. Esito incerto resta da verificare, senza invii alla cieca su altri canali. Senza evidenza del provider l'esito può restare incerto e richiedere verifica assistita. Le email marketing hanno configurazione e destinatari test separati dalle email ordine.

Ruolo operatore e preferenza del canale sono ricontrollati sotto lock nella stessa transazione del claim. Il claim confermato è il confine di ammissione dell'invio: una revoca precedente lo impedisce, una successiva riguarda i claim futuri e non ritira una richiesta già ammessa al provider. Le chiamate esterne restano fuori dai lock; la finalizzazione registra l'esito senza richiedere che il vecchio operatore sia ancora abilitato.

Compleanno configurabile per sede: coupon, titolo/testo e giorni prima/dopo. Richiede autorizzazione compleanno alla sede e almeno un canale attivo, massimo un beneficio cliente/sede/anno. Il 29 febbraio diventa 28 febbraio negli anni non bisestili. Iscrizione o nascita aggiunta dentro la finestra assegna subito senza proroga. Correzioni/retry non duplicano beneficio o invio. Scansione Workflow alla mezzanotte locale della sede, rispettando DST, e recupero dopo attivazione/nascita. Il messaggio compleanno segue l'orario configurato, al prossimo istante utile dentro la finestra; il beneficio resta assegnato subito. Segmentazione avanzata esclusa; recupero inattività nel relativo incremento sotto.

### Campagne collegate alle promozioni

Da una promozione pubblicata in **Marketing → Promozioni**, il gestore apre l’editor Campagne con titolo e testo modificabili e il collegamento generato da PizzaOS. Può selezionare email, push o entrambe e riusare l’anteprima, la conferma e la programmazione esistenti. Quando entrambi i canali sono ammessi, email precede push. Il consenso è verificato per sede e canale al claim. Una risposta certa di rifiuto permette il tentativo sull’altro canale selezionato. Un invio incerto resta da riconciliare con la stessa chiave.

Alla conferma il servizio registra la destinazione pubblicata per l’orario di invio. Prima di ogni nuovo claim ricontrolla ruolo, consenso e destinazione sotto lock; la sola modifica alla visibilità nel menu lascia valida la campagna. Una promozione scaduta, sospesa o con destinazione cambiata comporta lo scarto dei nuovi invii. Gli invii già ammessi mantengono il proprio esito e il relativo percorso di riconciliazione. Email contiene l’URL della sede e la push apre il collegamento locale alla promozione. Se la promozione diventa indisponibile dopo il recapito, il link apre il menu generale della stessa sede.

WhatsApp segue in un incremento successivo. [Requisiti e contratti](../../design/2026-12-11-promotion-campaigns/design.md).

### Richiesta recensione Google dopo ordine

In Marketing l'operatore configura «Richiesta recensione Google»: interruttore inizialmente disattivato e link HTTPS senza credenziali, obbligatorio per attivare. Oggetto e testo sono fissi, approvati nella decisione del 4 dicembre 2026; il contenuto chiede com'è stata l'esperienza e invita a lasciare una recensione, senza filtri sul giudizio. L'eventuale coupon personale è un beneficio separato, già disponibile indipendentemente dal rilascio della recensione, come descritto sotto.

Il primo completamento effettivo, da operatore o rider, di un ordine a domicilio o con ritiro programma l'orario recensione configurato (inizialmente 10:00) del giorno locale successivo, rispettando il fuso della sede e i cambi d'ora. Il destinatario è l'acquirente; per i gruppi soltanto l'organizzatore. Non si elaborano ordini già completati prima dell'attivazione. Consenso email promozionali cliente/sede richiesto alla programmazione e ricontrollato nel claim autorevole prima dell'invio: privacy generica e consenso push non bastano. Revoca precedente al claim scarta la richiesta; successiva non ritira una richiesta già ammessa al provider.

Una sola richiesta pendente per cliente/sede; al massimo un invio riuscito ogni 180 giorni, misurati dall'esito confermato. Scaduto il limite occorre un nuovo ordine: gli ordini esclusi non restano in attesa. Una richiesta incerta blocca ulteriori richieste finché riconciliata. Sedi diverse restano indipendenti. La disattivazione ferma soltanto nuove programmazioni; le pendenti continuano. Nome sede e link sono congelati alla programmazione. Modificare il link non modifica i messaggi pendenti. Se manca un nome cliente, saluto «Ciao!» senza ricavare nomi dall'email.

Owner delle scritture è customer-engagement nel checkout service. Completamento, richiesta, prenotazione cliente/sede e ammissione del job condividono la transazione PostgreSQL autorevole; nessuna finestra tra commit ordine e registrazione del lavoro. Claim, consenso e prenotazione sono serializzati anche tra processi diversi. Il provider marketing viene chiamato fuori dai lock, con chiave stabile per tentativo ed evidenza persistente prima della chiamata. Esito incerto: riconciliazione senza reinvio alla cieca; rifiuto certo o indisponibilità: nuova esecuzione al successivo orario locale congelato nella richiesta, senza recupero fuori orario. Nessun fallback push o email operativa.

La configurazione usa expected/value per soli campi intenzionali: omissione conserva; null rimuove il link solo se la configurazione risultante è disattivata. Permessi operatore ricontrollati nel commit; scritture indipendenti convivono, conflitto sullo stesso campo rifiuta tutto. L'editor riusa autosave, conserva draft e precondizioni su coda/invalidazioni/letture tardive e riconcilia le risposte incerte prima del retry. Cambio sede o smontaggio arresta la coda locale, senza annullare una richiesta già inviata.

Verifiche dell'incremento e limiti sono nel [riesame dedicato](../../design/2026-12-04-review-request/REVIEW.md). Le prove con provider simulati e PostgreSQL locale non attestano un invio marketing reale o un rilascio online.

## Verifica e attivazione

Test indipendenti profilo/engagement/piani, concorrenza PostgreSQL tra pool, economia individuale/gruppo e browser nelle rispettive suite. [Riesame dell'incremento](../../design/2026-12-04-customer-profile/REVIEW.md) registra risultati e limiti effettivi. Schema/migrazioni e variabili sono nei README del servizio; nessuna migrazione remota o invio promozionale automatico è stato eseguito per implementare il codice. Collaudi con provider reali, ricezione fisica push e D16/D31 restano distinti dai test locali.

## Coupon automatici per inattività e dopo ordine

Il [Cliente del mese](promotions-and-loyalty.md#cliente-del-mese) riusa le preferenze di recapito per sede. Il vincitore consulta in Fedeltà e vantaggi il coupon personale o l'offerta riservata assegnata.

Decisioni approvate il 4 dicembre 2026, implementazione locale nel [disegno dedicato](../../design/2026-12-04-marketing-automations/design.md). Owner: customer-engagement per configurazione, calendario e consegne; servizio promozioni per assegnazione e utilizzo autorevoli. Si usano esclusivamente i coupon di Coupon e fedeltà, separati dalle offerte attivabili della sede.

Configurazione per sede inizialmente disattivata. Recupero inattività: soglia 30/60/90 giorni di calendario locale dall'ultimo ordine completato del cliente nella sede, inclusi clienti già inattivi, esclusi quelli senza completamenti. Sono usate le date effettive di completamento del journal autorevole; record terminali storici privi di quella data non vengono retrodatati usando la creazione. Un beneficio per periodo; nuovo completamento prima del claim annulla la pendente e fa ripartire il conteggio. Dopo il claim non si ritira un messaggio già ammesso al provider. Nel gruppo conta l'acquirente/organizzatore. Titolo, testo, coupon, durata e orario sono configurabili. Email prima di push secondo consensi e disponibilità; fallback solo dopo rifiuto certo, esito incerto richiede riconciliazione.

La promozione dopo ordine ha interruttore indipendente, modello coupon e durata: viene assegnata soltanto insieme alla richiesta recensione idonea, mantenendo email, consenso e limite 180 giorni. Non crea un secondo messaggio. Con recensioni disattivate non si programmano nuovi benefici dopo ordine. Il testo fisso recensione riceve un blocco separato con codice, sconto, minimo, prodotti ammessi e scadenza, consultabile in anteprima. Il beneficio non richiede una recensione.

Entrambe generano coupon personali a uso singolo con condizioni economiche correnti del modello al momento dell'assegnazione. Il modello deve essere attivo e temporalmente valido, pubblico oppure nascosto; nasconderlo non ferma l'automazione. Durata separata configurabile, inizialmente 14 giorni dalla generazione, senza ereditare date e contatori condivisi del modello. Retry recupera lo stesso coupon senza proroghe. Modifiche successive non riscrivono benefici assegnati. Modello invalido: per inattività niente messaggio e rivalutazione alla prossima scansione; per recensione messaggio senza coupon. Automazioni indipendenti e cumulabilità checkout esistente.

Orari distinti per inattività, compleanno e recensione, inizialmente 10:00, nel fuso sede con DST. Campagne manuali mantengono data e ora. Nuove impostazioni valgono per nuove programmazioni; pendenti conservano configurazione, orario e riferimento al modello anche dopo disattivazione, ricontrollando consenso, idoneità e condizioni correnti del modello. Invii che perdono l'orario slittano al prossimo orario giornaliero; compleanno solo dentro la finestra.

Configurazione expected/value per soli campi intenzionali: omissione conserva; null svuota collegamenti solo se configurazione risultante disattivata. Permessi verificati nel commit, campi indipendenti conservati e conflitto stesso campo rifiuta l'intero comando. Editor autosave conserva bozze/precondizioni su coda, letture tardive, invalidazioni e cambio sede; esiti incerti riletti prima del retry. Ultimo completamento, claim e assegnazione sono serializzati nel servizio autorevole, senza dipendere da letture del browser. Provider esterni ai lock, chiavi stabili e registro durevole distinguono pendente, inviato, saltato, fallito e incerto. Nessuna prova online implicita. Verifiche e limiti dell’incremento nel [riesame](../../design/2026-12-04-marketing-automations/REVIEW.md).


## Selezione delle intolleranze

Le preferenze alimentari sono implementate ma temporaneamente nascoste. La lista associata al cliente può rivelare dati sulla salute. Prima della riattivazione occorre verificare le garanzie privacy e la compatibilità con i contratti dei fornitori. Il client non espone l’editor, neppure con il vecchio collegamento diretto, e non legge, applica o aggiorna le preferenze personali. Restano disponibili le informazioni sui prodotti, inclusi allergeni e tracce della composizione effettiva. Note, API del servizio e dati salvati restano invariati. La sospensione nel client non blocca le chiamate dirette autorizzate al servizio.

Il caso browser in `tests/e2e/checkout-profile.spec.ts` controlla la sospensione con una preferenza preesistente, alle larghezze 320, 390 e 1280. Il comportamento seguente descrive l’editor conservato per una futura riattivazione.

Grafica approvata il 5 dicembre 2026: il pannello usa pillole a due colonne con indicatore e nome dell'allergene all'interno, secondo i controlli ingredienti. Senza preferenze salvate tutte le pillole sono inizialmente non selezionate, attivabili con clic, Invio o Spazio; un secondo azionamento deseleziona. Le preferenze salvate vengono ripristinate. Lo stato usa aria-pressed; caricamento e salvataggio bloccano temporaneamente i controlli.

La selezione resta in bozza fino a Salva; Cancella svuota le preferenze tramite FoodPreferencesApi esistente. I pulsanti sono affiancati e dividono in parti uguali lo spazio disponibile, al netto della distanza. Proprietario, autorizzazioni e semantica delle scritture esistenti restano invariati. In caso di errore la bozza rimane modificabile. Copertura browser: verificare nuovamente selezione, tastiera, salvataggio, ripristino e cancellazione prima di riattivare l’editor.


Verifica storica dell’editor visibile: lint, typecheck, build client isolata, 614 test client e prova browser dedicata superati. Screenshot controllati alle tre larghezze; nessuna prova online eseguita.

## Rubrica della sede

In una comanda manuale il telefono è facoltativo. Con il numero completo l’operatore autorizzato può recuperare nome e indirizzi della stessa sede. La proiezione si aggiorna automaticamente dagli ordini inviati, anche per gli ospiti. Esclude corrispondenze ambigue, dettaglio acquisti, credenziali e consensi. Nessun account o iscrizione marketing impliciti. Dopo dodici mesi dall’ultimo ordine ospite i relativi suggerimenti scadono. Un nuovo ordine dopo la scadenza non riattiva gli indirizzi scaduti. Lo storico contabile resta separato. Prima dell’uso con clienti verificare informativa, conservazione e accessi. [Test di isolamento e scadenza](../../../services/checkout-api/src/operator-contact.contract.test.ts).

## Conservazione dei dati dei clienti

Checkout API avvia il conteggio per gli account privi di storico affidabile dalla migrazione. Creazione, cambio email e creazione o rinnovo della sessione lo riavviano. Il gestore può trattare una richiesta verificata secondo la [procedura tecnica](../../../services/checkout-api/README.md#conservazione-dei-dati-dei-clienti). Altrimenti dopo 23 mesi è previsto l’avviso. Per eliminare credenziali, profilo, rubrica personale e preferenze servono 24 mesi e almeno 30 giorni dall’avviso confermato. Nessuna cancellazione automatica con accessi attivi, ruoli protetti, vincoli o dipendenze da verificare. I tentativi telefonici conclusi scadono dopo 90 giorni, quelli incerti restano da riconciliare. I suggerimenti della rubrica della sede non possono recuperare i recapiti già rimossi dagli ordini.

[Test PostgreSQL](../../../services/checkout-api/src/retention/maintenance.test.ts). Il percorso SMTP è provato con un simulatore. Restano separati l’esame marketing, i termini delle prove di consenso, i trattamenti esterni e i test di ripristino.

Il [backup del pilota](../../../scripts/pilot-backup/README.md) è cifrato e ha scadenza a 14 giorni. Il ripristino di prova resta isolato. Senza evidenza di sospensioni, cancellazioni e revoche successive è vietata la riapertura. Una richiesta per un vecchio account non si estende al nuovo account con lo stesso indirizzo. [Prove](../../../scripts/pilot-backup/test_rehearsal.py). La [simulazione isolata](../../../scripts/pilot-backup/README.md#prova-sintetica-t017) verifica anche la bonifica dopo il recupero e la riconciliazione obbligatoria dei pagati. [Casi di errore](../../../scripts/pilot-backup/test_drill.py). Restano separati la prova con i fornitori e il rientro operativo con la sede entro due ore dal guasto, con perdita massima di 15 minuti.

## Informative clienti

Prima dell’accesso cliente e nel profilo è disponibile il PDF generale PizzaOS. La sede selezionata determina l’eventuale documento locale. Nel pilota La Pizza Speciale corrisponde a verifica-online. Nessuna corrispondenza per nome, indirizzo digitato o sede di un’altra scheda. Se manca una sede riconosciuta resta disponibile il documento generale. Un cambio sede aggiorna i link senza richiedere un consenso e senza modificare il profilo.

Le informative devono aprirsi senza sessione, in una nuova scheda e senza trasmettere il referrer. Verificare che siano raggiungibili prima della conferma degli ordini individuali e di gruppo e che i documenti non siano scambiati. I PDF pubblicati appartengono al client. Per una nuova sede verificare la titolarità del documento e la corrispondenza dell’identificativo prima di aggiungerla.
