# Estensione della superficie cliente

Conservare il trasporto HTTP e il registro del MCP cliente. Registrare Muse solo con parametri espliciti del pilota. Il provider OAuth verifica client, callback esatta, PKCE, ambito e audience. La schermata del consenso rende distinguibili le azioni. La verifica del bearer trasporta i permessi effettivi fino al dispatch senza convertirli in permessi di sede.

Usare il repository delle bozze e le operazioni canoniche di OrderingService. Proiettare i soli campi consentiti su risultati e ricevute. La chiave persistente del tentativo permette letture anche dopo una risposta persa. L'eventuale interazione di pagamento sul Client deve recuperare l'ordine autorizzato mediante il contratto pubblico, senza credenziali nell'URL. Riconciliazione tramite il servizio, webhook e job esistenti.

Verificare OAuth contro PostgreSQL isolato, registri MCP in memoria, transazioni concorrenti, browser e pnpm e2e:pilot. Richiedere revisioni indipendente e specialistica prima di integrare.

Il portale ha mostrato endpoint, guida e requisiti di accesso fino alla schermata di revisione. Non sono emersi parametri OAuth da usare in esercizio. Il profilo pubblico preregistrato S256 è condizionato alla verifica con Meta. Conservare il collegamento Dot in assenza di configurazione. Il revisore userà un account Google di test già disponibile, previa verifica con Meta del percorso senza OTP, MFA o link email. L'identità demo non è una sessione cliente.

La revisione indipendente e specialistica ha richiesto la normalizzazione degli UUID, riepiloghi con le scelte, validazione di bozze senza imporre il ritiro, lock e revoca delle concessioni, recupero passivo, separazione del pagamento aggiuntivo e verifica del venditore anche per le aggiunte. Il Client mantiene la bozza locale e seleziona ordine, conto e sede del tentativo richiesto. Le prove includono recupero da una seconda connessione PostgreSQL e selezione del pagamento con una bozza di altra sede. La pubblicazione dei termini e il rilascio del codice non attestano l'attivazione di Muse.
