# Proposte commerciali private

T016, F20, F24 e F26. [Decisioni](../decisions.md#proposte-private) e [accordi](restaurant-agreements.md). Le condizioni pubbliche della [registrazione autonoma](restaurant-onboarding.md) restano invariate.

## Preparazione

Il SuperAdmin apre **Pizzerie → Gestisci proposte**. La pagina dedicata è /piattaforma/proposte sul dominio Admin. Per la prova scegliere una sede dalla ricerca o usare un indirizzo di test controllato. I contatti demo provengono dalle richieste del sito. La selezione di una registrazione precompila l’anagrafica e vincola l’email del titolare. Per una sede esistente priva di registrazione commerciale si indica il destinatario manualmente, con decorrenza esplicita. In questo caso la conferma rimane archiviata e non crea una seconda sede.

Il listino pubblicato fornisce i tre piani. Il SuperAdmin può personalizzare il canone mensile, i giorni o mesi gratuiti, la decorrenza, il numero di mesi promozionali e il loro prezzo, l’attivazione una tantum, il trattamento IVA, le condizioni, il messaggio, la scadenza, il metodo e la prima richiesta di pagamento. Gli importi sono totali in euro. Complete rimane in lista d’attesa sul sito e comprende tutte le funzioni rilasciate senza contingentamento per piano. La prova dalla pubblicazione è riservata alle sedi da pubblicare. Una data futura non abilita la pubblicazione anticipata.

Il salvataggio della bozza, la generazione del link e l’anteprima non inviano email. L’anteprima desktop o smartphone è disponibile dopo la generazione, senza conferma o salvataggio del destinatario. Copiare il link oppure il messaggio completo da incollare nella chat WhatsApp desiderata. L’invio email è esplicito e soggetto alla configurazione operativa e alle restrizioni sui destinatari. Un esito incerto non autorizza la ripetizione automatica. Per una variazione preparare una nuova versione e revocare il link precedente ancora aperto. La sostituzione del link invalida subito quello precedente.

## Consultazione del piano

Rischio standard. Il destinatario e il SuperAdmin vedono lo stesso riepilogo economico e le stesse funzioni per una proposta salvata. I periodi gratuiti e scontati compaiono solo se previsti. Importi, IVA, scadenze e condizioni restano leggibili anche a 320 px. L’anteprima prima del salvataggio riporta la descrizione del piano.

«Cosa comprende il piano» apre una finestra centrata su desktop e dal basso su smartphone. Si espande una categoria per consultarne le voci. Il ritorno alla proposta, la chiusura e il tasto Esc restituiscono il focus senza cambiare passo, assensi o dati. Nessuna chiamata in apertura o chiusura. Restano visibili tutte e sole le voci dell’offerta, anche con nomi lunghi o categorie nuove. La dicitura senza limiti riguarda Complete.

Checkout API salva le categorie del CMS insieme ai nomi delle funzioni nella stessa scrittura della bozza previa verifica SuperAdmin e revisione. Il server determina entrambi gli elenchi nello stesso ordine. Il client non può inviarli. Le proposte precedenti mantengono le voci originali, raggruppate dove riconoscibili dal catalogo di base. Nessuna riscrittura, variazione degli importi o modifica alle regole di recupero.

## Percorso del destinatario

Il frammento di /proposta contiene una credenziale personale. Chiunque lo riceva può consultare e completare i dati fino alla scadenza inclusa, calcolata in Italia. Non inoltrarlo e non registrarlo in report o log. Apertura e lettura non provano l’identità. Il destinatario vede importi e condizioni, completa dati aziendali, rappresentante e fatturazione, indica PEC o SDI e apre i tre documenti. Le caselle per le condizioni e per l’accordo sul trattamento sono separate dalla presa visione dell’informativa. Nel riepilogo conferma qualifica, poteri e offerta. Le modifiche dei dati sono salvate per campo con controllo del valore atteso. In caso di conflitto conservare le modifiche locali prima di scartarle. Un’edizione superata richiede un nuovo invito.

La conferma registra una sola volta istante del database, email, identità dichiarata, ruolo, importi, condizioni, attestazioni e copie dell’edizione. La pagina offre stampa e download. L’email contiene ricevuta e documenti e il SuperAdmin viene avvisato. L’esito del trasporto è separato dalla registrazione della conferma. Un destinatario senza sede usa la registrazione autenticata con la stessa email per riservare la sede dall’offerta, senza reinserire l’anagrafica. La verifica manuale della visura collega la prova alla registrazione. Si preservano le condizioni di un servizio attivo. Le correzioni dei dati di fatturazione non sovrascrivono un profilo Stripe esistente. Resta il controllo del SuperAdmin alla pubblicazione.

## Canone e avvisi

Per le nuove sedi in prova il servizio applica la proposta verificata. La decorrenza alla pubblicazione viene registrata nella stessa transazione e non riparte su un nuovo tentativo. Alla prima rata si somma l’attivazione. Il bonifico richiede coordinate configurate, causale per rata e conferma manuale dell’incasso. I rinnovi mensili generano un promemoria. Stripe Checkout gestisce la sottoscrizione, con eventuale sconto a durata limitata. Un incasso Stripe dipende dalla conferma del provider. Non avviare un secondo canale per una rata già vincolata.

Configurare in **Bonifici e monitoraggio AI** i costi medi, le soglie e un’email SuperAdmin. Le stime si basano sui token misurati. Le chiamate prive di conteggio sono evidenziate. Nessun avviso limita il servizio. Il job giornaliero richiede CRON_SECRET, pianificazione Vercel operativa e recapito autorizzato. La verifica di un’offerta con prima richiesta immediata invia la richiesta solo se già dovuta.

## Collaudo

[Contratti PostgreSQL](../../../services/checkout-api/src/restaurant-proposals.postgres.contract.test.ts) e [percorso browser](../../../tests/e2e/restaurant-proposal.spec.ts). Le prove isolate non attestano un invio a una pizzeria, una verifica della visura, l’esecuzione pianificata in cloud, un incasso reale o il completamento delle verifiche sui testi di T016.
