# T016 · Accordi per la pizzeria

Lotto documentale admin, base fe2e0ae9. Rischio critico per l'affidamento sui testi relativi a rappresentanza, isolamento e cancellazione. Il contratto di lettura non esegue scritture.

## Requisiti e accettazione indipendente

Il gestore deve poter leggere prima della registrazione e conservare su carta condizioni B2B, accordo ex art. 28 con allegati e informativa gestore. Scenari raccolti prima dell'implementazione per F20, F24 e F26.

- Un dipendente che visita le pagine non accetta. Solo titolare o legale rappresentante nell'atto distinto che identifica impresa, sede, persona, ora, versione e documento. Visura manuale prima della pubblicazione, nessun codice aggiuntivo.
- Trascorso il preavviso di 30 giorni salvo legge, il silenzio su modifiche sostanziali non vale accettazione. Nuova accettazione prima dell'efficacia, segnalazione al SuperAdmin per esame manuale, nessun blocco automatico per mancata risposta.
- Il consenso email della sede A non copre push, acquisti profilati, compleanno, sede B o marketing PizzaOS. Dopo la revoca anche una campagna già programmata deve rispettare la scelta. Distinguere assistenza ordinaria su istruzioni ed eccezioni.
- Cancellazione nella sola sede A con ordine aperto, punti, coupon promozionali, periodo pagato e utilizzi pagati residui delle card. Avvertire e richiedere conferma delle decadenze, fermare i rinnovi, preservare prestazioni e soli dati necessari, eliminare alla fine senza effetti su B. D14 riguarda le sole card esistenti, senza portafoglio. Per D17 ChatGPT può preparare il carrello previa autorizzazione esplicita revocabile, conferma e pagamento online solo sul sito della sede.
- Senza script o sessione, anche a 320 px e in stampa A4, restano disponibili avvertenze, contatti, allegati, misure e limiti. Nessuna scadenza, condizione economica, identità legale o garanzia di fornitore dedotta da esempi.

## Contratto pubblico

GET anonima su `/accordi/condizioni.html`, `/accordi/trattamento.html` e `/accordi/privacy.html`. Nessun parametro di sede, dato personale di utenti, autorizzazione, invio o scrittura. Non attribuire una prova di accettazione alla visita, alla stampa o al testo corrente di un URL modificabile. L'atto e la conservazione del documento nella versione accettata appartengono al lotto di adesione. In caso di errore di lettura si può riprovare senza effetti. Distinguere le lacune fattuali prima dell'uso dalla successiva revisione professionale.

## Disegno interno

HTML semantico in italiano nel public admin, foglio di stile locale, navigazione tra i documenti e indice interno. Contenuto leggibile anche senza CSS. Nessuna dipendenza dal CMS della landing. Verifiche DOM sui file distribuiti, prova anonima del sito locale e della stampa, riesame separato di contenuto e privacy. Controlli integrati e pubblicazione a cura del coordinatore.

## Verifiche locali e limiti

- Superati lint e build admin, controllo TypeScript e sette prove mirate di `restaurant-agreements.test.ts`. Dopo le integrazioni ai test, ripetuti lint del file e controllo TypeScript. Build avviata durante la redazione delle pagine statiche. Verifiche browser sull'HTML finale servito dall'admin locale sulla porta 4310.
- Chromium e WebKit senza sessione né JavaScript, 320 e 1280 px. Risposte HTML 200 senza cookie di risposta, nessuno scorrimento orizzontale, indice e salto al contenuto. In Chromium Tab ed Enter, in WebKit attivazione con Enter dopo focus esplicito perché il primo Tab del browser di prova non selezionava il collegamento.
- Stampa Chromium A4, due facciate per le condizioni, quattro per l'accordo e tre per l'informativa. Controllo visivo e confronto con tutti i 118 titoli, paragrafi e punti di elenco del corpo, tenendo conto dell'indirizzo del Garante espanso in stampa.
- Riesame indipendente e specialistico senza rilievi residui dopo correzioni su revoche, destinatari, misurazione del pannello, canale privacy del gestore e test incrociati. In memoria verificati cinque controesempi su blocco automatico, perdita degli utilizzi, preselezione, raccolta dati e mancata comunicazione delle rettifiche.
- Controlli dei link locali, `git diff --cached --check` e [copertura MCP](../../product-definition/mcp-coverage/t016-accordi.md) superati.
- Suite admin estesa interrotta dopo 16 errori in nove file diversi dai test di questo lotto. Nel tentativo isolato il test della fattura con carta salvata in `restaurant-onboarding-ui.contract.test.tsx` ha superato il limite di 5 secondi. Esecuzione locale con Node 25.2.1, avviso relativo a Node 24 per checkout-api. Non è accertata la causa di tutti gli errori. Nessun test esistente modificato.
- Nessuna verifica su dati operativi, invii, pubblicazione o attivazione. Controlli complessivi, inclusi e2e:pilot e rilascio, demandati al coordinatore.
