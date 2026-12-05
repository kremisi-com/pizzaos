# Requisiti osservabili: stati e verifica

R1. Prima della risposta una risorsa non appare vuota, indisponibile o pari a zero. Esempio: catalogo sospeso mantiene lo stato di caricamento; catalogo ricevuto senza prodotti mostra il vero risultato vuoto; errore catalogo offre recupero senza cancellare draft.

R2. Importo mancante non produce «Conferma e paga 0,00 €». Una quote autorevole di zero conserva il checkout previsto, senza Stripe. Stima e totale verificato restano distinguibili e nessuna stima include costi inventati.

R3. Sessione ancora in lettura non viene presentata come ospite accertato; nessun cambio account apparente. Aspetto/copy nuovi devono essere proposti ad Andrea prima di applicarli, senza rinominare titoli o etichette già approvati.

R4. Errore iniziale e fallimento di refresh sono distinti; il refresh fallito conserva contenuti ammessi e campi modificati. Retry della lettura fallita non rifà operazioni economiche né cancella le altre risorse sane. La revoca non conserva dati riservati.

R5. Il caricamento carrello continua a nascondere righe/ID/checkout fino al catalogo corretto. La modalità resta corretta durante riconciliazione; nessun flash individuale prima del gruppo. Gli errori operativi non vengono cancellati da un refresh riuscito.

R6. Stati accessibili, senza spostamenti di focus inattesi, annunci ripetitivi a ogni evento o remount Stripe. Su viewport mobili e testo ingrandito navbar, footer e dock non si sovrappongono al contenuto.

R7. L'incremento termina con test locali pertinenti e rapporto prima/dopo confrontabile. Documentazione di proprietà allineata; risultati online dichiarati solo se effettivamente ottenuti. Il loader animato non è incluso né approvato.
# Risultati tardivi dopo uscita dalla schermata

Se una scrittura checkout individuale termina dopo lo smontaggio della schermata (anche per cambio di identità), non deve sovrascrivere o cancellare il draft o il marker di recupero corrente e non deve avviare una nuova conferma provider. Il tentativo originale salvato prima della scrittura resta recuperabile. Nel gruppo, una risposta a checkout o pagamento quota dopo smontaggio non avvia conferme o nuove riconciliazioni dalla schermata chiusa, non pubblica snapshot e non esegue callback di uscita. Un pagamento già confermato dal provider rimane di competenza del servizio e del recupero esistente. Una schermata ancora montata conserva il flusso attuale.

Un input coupon inserito subito dopo la comparsa del pannello deve restare digitato anche se gli effetti iniziali o la prima lettura del wallet terminano dopo. «Applica coupon» deve trasmettere quel testo normalizzato, senza azzerarlo per la sola inizializzazione. Un cambio esplicito di selezione o sede continua a riallineare il campo alla nuova selezione.

Durante il recupero del contesto, i controlli locali bloccati devono risultare disabilitati anche nei dialog nativi aperti, che possono sfuggire all'inert dell'antenato. Una personalizzazione già aperta resta montata con le scelte conservate: «Aggiungi» non chiude il dialog ignorando il contenuto; dopo contesto valido torna azionabile. Nel checkout individuale campi coupon, modalità, indirizzo e note indicano lo stesso blocco del contenitore e riprendono senza perdere testo. Non rimontare i campi Stripe per questo recupero.

Se l'organizzatore avvia la conferma gruppo mentre il contesto è pronto e la rilettura finale del preventivo è già in corso, un recupero in background della stessa epoca non annulla silenziosamente quel clic. A preventivo equivalente, stessa revisione/gruppo e stessi dettagli procede una sola scrittura originale; nessun retry automatico. Risposte superate, cambio identità/unmount o modifiche effettive conservano i guard esistenti. Nuovi comandi iniziati quando il contesto è già pending restano bloccati.

Una riconciliazione in background, con ultimo contesto riuscito della stessa epoca, non disabilita i controlli nel mezzo del clic che riattiva la finestra. Rimane distinta dall'inizializzazione senza contesto, dall'errore precedente e da cambio sede o marker storage: questi richiedono un nuovo contesto prima di ulteriori azioni. Segnali groups/context/access invalidano e riconciliano immediatamente; il nuovo snapshot ritira la modalità precedente quando cambia. Letture e scritture protette attendono l'identità corrente se invalidata e il servizio valida atomicamente modalità, revisione e permessi. Un errore della riconciliazione blocca e propone retry mantenendo il draft.

Un preventivo già verificato per le stesse scelte e la stessa revisione non diventa un prezzo temporaneo soltanto perché si ricontrollano risorse equivalenti in background. Le modifiche effettive a scelte/revisione/catalogo/benefici ne mantengono l'invalidazione; un errore della nuova verifica rimuove il preventivo azionabile. Ogni invio esplicito mantiene la propria verifica finale autorevole e richiede nuova conferma se cambiano i termini.

Quando esiste una precedente identità confermata e la sessione è invalidata, contesti/letture protette e scritture attendono la verifica della sessione corrente. Se l'epoca cambia, l'intento della vecchia epoca viene scartato prima di chiamare il port, senza ripeterlo per il nuovo account. Identità invariata consente una sola delega originale. Le operazioni già inviate conservano i contratti di risultato/errore e i guard tardivi esistenti. Le scritture restano validate atomicamente dal servizio, incluso il divieto del checkout individuale quando il carrello appartiene a un gruppo.
