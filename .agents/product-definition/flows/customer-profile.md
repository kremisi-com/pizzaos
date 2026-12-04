# Profilo cliente, vantaggi e comunicazioni

Owner: `services/checkout-api` per dati, autorizzazioni, economia e provider; client per profilo mobile; admin per configurazione e operazioni della sede. Le decisioni approvate il 4 dicembre 2026 sono implementate nel codice locale. [Specifica e riesame](../../design/2026-12-04-customer-profile/design.md). Nessun rilascio online di questo incremento è implicito.

## Profilo e dati account

`/ordina/profilo` presenta riepiloghi di saldo e abbonamento e sette sezioni indipendenti, espandibili contemporaneamente: Dati personali, Allergeni e preferenze, Fedeltà e vantaggi, Abbonamento, Notifiche e comunicazioni, Dati di fatturazione, Accesso e account. Sede conservata dal checkout; sul dominio assegnato è limitata dal servizio. Ospite invitato ad accedere, senza letture private.

Nome e telefono sono autosalvati al blur; email e modalità di accesso sono consultabili. Il telefono è condiviso con il completamento dopo login e i prossimi ordini. La nascita completa, anno incluso, è facoltativa e richiede prima conferma esplicita. Successivamente l'operatore di una sede collegata può correggerla con precondizione e audit. Il gestore può leggere solo clienti della sede con ordine, piano o comunicazioni attive; la nascita fornita è consultabile anche per future analisi, senza introdurre nuove dashboard.

Rubrica fiscale unica privata/azienda. Privato: nome/cognome, codice fiscale e indirizzo italiano. Azienda: ragione sociale, partita IVA, codice fiscale se diverso, indirizzo e codice destinatario/PEC. Salvataggio automatico dei dati completi; rimozione esplicita. Nessuna richiesta, emissione o consegna di documenti fiscali.

Owner delle scritture è il servizio profilo. Unità atomica: campi intenzionali dello stesso account, identità/contatto condivisi e audit; omissione conserva, null svuota facoltativi. Expected/value per campo e confronto semantico dei dati fiscali. Nome/telefono indipendenti convivono; precondizione dello stesso campo superata rifiuta l'intero comando. Retry già applicato innocuo. Il completamento telefono invia il valore letto come expectedPhone e usa il medesimo lock account. Ordini storici immutati. Revisioni account aggiornate nella stessa transazione.

Il client conserva draft e precondizioni durante coda, letture tardive e invalidazioni. Dopo esito incerto rilegge prima del retry; un conflitto non acquisisce un nuovo expected in silenzio. Riprova o scelta esplicita dei dati salvati; successo solo con risultato confermato ed editor consistente. Cambio risorsa/smontaggio interrompe la coda, non il commit già inviato.

L'uscita dalla pagina con modifiche o richieste non riconciliate richiede conferma del browser. Un cambio sede con preferenze promozionali non salvate richiede una scelta esplicita prima di lasciare la bozza della sede precedente.

## Fedeltà e coupon

Saldo, punti impegnati/disponibili, premi, regole e movimenti riusano il [flusso fedeltà](promotions-and-loyalty.md). Il profilo elenca coupon personali assegnati dall'admin e coupon esplicitamente pubblici, con condizioni, validità e disponibilità. Il cliente copia il codice; nessuna modifica automatica al carrello. Codici non pubblicizzati restano utilizzabili da chi li conosce.

L'assegnazione autorizzata crea un coupon riservato al destinatario con condizioni congelate, ID/codice deterministici per richiesta e limiti autorevoli. Non pubblica il template e non concede utilizzo ad altri account. Assegnazione/retry e invalidazioni appartengono alla transazione promozioni; preventivo e checkout verificano destinatario, periodo e utilizzi, senza fidarsi della lista visualizzata.

## Card e abbonamenti della sede

Admin configura bozze con nome, prezzo, mesi, rinnovo sì/no, sconto percentuale (basis point) o fisso (centesimi), prodotti ammessi e limite ordini opzionale per periodo. Nessun minimo/tetto supplementare. Pubblicazione esplicita; le modifiche a una bozza non cambiano l'offerta pubblicata né le condizioni acquistate, conservate anche ai rinnovi. Un piano attivo/pending per cliente/sede; cambio dopo scadenza, nessun upgrade/conguaglio.

Acquisto separato carta Stripe; non usa coupon/punti e non matura punti. Benefici solo dopo pagamento confermato. ClientSecret effimero e carta soltanto Elements. Periodo in mesi dalla decorrenza confermata, fine mese limitata al giorno disponibile. Disdetta interrompe il rinnovo alla fine del periodo pagato. Mancato rinnovo sospende alla scadenza; recupero pagamento conserva la membership. Il primo acquisto pendente si recupera con la stessa richiesta: non esiste un comando di abbandono/sostituzione di un tentativo incerto.

Rimborso assistito intero periodo: admin richiede, provider riconciliato, benefici revocati soltanto a conferma. Richiesta pendente/risposta incerta non è successo e non consente di perdere il recupero sostituendo la membership. Ordini precedenti e loro prezzi restano invariati.

Un fallimento definitivo del rimborso conserva i benefici e arresta i tentativi automatici: l'operatore può avviare un nuovo tentativo esplicito, con nuova chiave, sul periodo originale. Non si presenta come fallimento un esito ancora incerto.

Sconto automatico sui prodotti ammessi, consegna esclusa: piano → coupon percentuali → coupon fissi → premio → eventuale sconto flessibile esistente. Esempio: 20 euro, piano 10%, coupon 10% = 16,20 euro prima del premio. Fisso mai oltre prodotti ammessi. Gruppo: piano dell'organizzatore sul residuo non pagato; anticipi invariati. Aggiunte successive senza nuova applicazione.

Quote non riserva. Checkout impegna utilizzo e relativi benefici atomicamente con ordine/scorte/slot nelle entità autorevoli. Submission consuma; annullamento/fallimento definitivo restituisce una volta. Rimborso monetario su ordine conservato non restituisce utilizzi. Ultimo utilizzo conteso da due checkout consente un solo impegno. Provider fuori dai lock, marker/idempotenza prima degli effetti, webhook verificati per firma/ambiente e job durevoli per rinnovi/recuperi. Risposte tardive non annullano una disdetta o rimborso più recente.

## Comunicazioni e campagne

Gestione push operative per dispositivo riusa attivazione, permessi negati, compatibilità e istruzioni iOS del [flusso push](order-push.md). Preferenze promozionali email/push inizialmente disattivate, indipendenti per cliente/sede e canale. WhatsApp rinviato: futuro telefono account verificato e priorità WhatsApp/email/push, oggi email/push. Nessun SMS.

Campagne manuali admin: bozza autosalvata, destinatari tutti idonei o selezionati, titolo/testo, coupon opzionale, anteprima e invio confermato immediato/programmazione. Creazione idempotente requestId; revisione per modifiche/invio; consegne/claim persistenti per destinatario. Preferenze rilette subito prima del dispatch. Un solo canale: email prima di push; fallback solo dopo rifiuto certo. Esito incerto resta da verificare, senza invii alla cieca su altri canali. Senza evidenza del provider l'esito può restare incerto e richiedere verifica assistita. Le email marketing hanno configurazione e destinatari test separati dalle email ordine.

Ruolo operatore e preferenza del canale sono ricontrollati sotto lock nella stessa transazione del claim. Il claim confermato è il confine di ammissione dell'invio: una revoca precedente lo impedisce, una successiva riguarda i claim futuri e non ritira una richiesta già ammessa al provider. Le chiamate esterne restano fuori dai lock; la finalizzazione registra l'esito senza richiedere che il vecchio operatore sia ancora abilitato.

Compleanno configurabile per sede: coupon, titolo/testo e giorni prima/dopo. Richiede nascita e almeno un canale attivo, massimo un beneficio cliente/sede/anno. Il 29 febbraio diventa 28 febbraio negli anni non bisestili. Iscrizione o nascita aggiunta dentro la finestra assegna subito senza proroga. Correzioni/retry non duplicano beneficio o invio. Scansione Workflow alla mezzanotte locale della sede, rispettando DST, e recupero dopo attivazione/nascita. Campagne per inattività/dopo ordine e segmentazione avanzata restano escluse.

## Verifica e attivazione

Test indipendenti profilo/engagement/piani, concorrenza PostgreSQL tra pool, economia individuale/gruppo e browser nelle rispettive suite. [Riesame dell'incremento](../../design/2026-12-04-customer-profile/REVIEW.md) registra risultati e limiti effettivi. Schema/migrazioni e variabili sono nei README del servizio; nessuna migrazione remota o invio promozionale automatico è stato eseguito per implementare il codice. Collaudi con provider reali, ricezione fisica push e D16/D31 restano distinti dai test locali.
