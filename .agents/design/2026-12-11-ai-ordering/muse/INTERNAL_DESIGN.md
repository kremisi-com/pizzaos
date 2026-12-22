# Estensione della superficie cliente

Conservare il trasporto HTTP e il registro del MCP cliente. Accettare solo l'identità CIMD ufficiale di Muse sul server cliente del pilota. Il provider OAuth verifica client, callback esatta, PKCE, ambito e audience. La schermata del consenso rende distinguibili le azioni. La verifica del bearer trasporta i permessi effettivi fino al dispatch senza convertirli in permessi di sede.

Usare il repository delle bozze e le operazioni canoniche di OrderingService. Proiettare i soli campi consentiti su risultati e ricevute. La chiave persistente del tentativo permette letture anche dopo una risposta persa. L'eventuale interazione di pagamento sul Client deve recuperare l'ordine autorizzato mediante il contratto pubblico, senza credenziali nell'URL. Riconciliazione tramite il servizio, webhook e job esistenti.

Verificare OAuth contro PostgreSQL isolato, registri MCP in memoria, transazioni concorrenti, browser e pnpm e2e:pilot. Richiedere revisioni indipendente e specialistica prima di integrare.

Dopo la verifica del dominio il portale ha rilevato CIMD e richiede due account di test senza OTP. La registrazione usa lo stesso meccanismo di Dot, con identità e callback distinte e verificate dal provider. Non acquisire documenti da URL arbitrari. L'identità demo non è una sessione cliente.

La revisione indipendente e specialistica ha richiesto la normalizzazione degli UUID, riepiloghi con le scelte, validazione di bozze senza imporre il ritiro, lock e revoca delle concessioni, recupero passivo, separazione del pagamento aggiuntivo e verifica del venditore anche per le aggiunte. Il Client mantiene la bozza locale e seleziona ordine, conto e sede del tentativo richiesto. Le prove includono recupero da una seconda connessione PostgreSQL e selezione del pagamento con una bozza di altra sede. La pubblicazione dei termini e il rilascio del codice non attestano l'attivazione di Muse.
