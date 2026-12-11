# Disegno interno

- Meta adapter server-only invia template autenticazione italiano con token Bearer, timeout e errori sanitizzati. Versione Graph esplicita da configurazione.
- Codice generato con randomInt, digest HMAC-SHA256 legato all'ID prova, confronto timingSafeEqual. Database conserva solo digest; plaintext esiste solamente nell'invocazione dell'invio.
- provider_name persiste meta/twilio; integration_id conserva policy e attribuzione budget. Twilio rimane provider di controllo remoto; Meta confronta il codice localmente nella transazione.
- Lock quote globale negli invii; policy integrazione prima del lock account sia negli invii sia nei controlli, poi prova: creazione e consumo serializzati sull'account; aggiornamenti tardivi condizionati a stato e claim. Nuovo invio rende superseded tutte le prove non consumate precedenti.
- UI distingue canale scelto dalla richiesta corrente, conserva marker idempotente dopo incertezza e scarta risposte di tentativi superati.
- Migrazione in phoneVerificationSchemaSql: colonne OTP/policy, vincolo di stato esteso e marker one-shot per separare impostazioni disattivate. Contratto schema aggiornato insieme al SQL.

Checklist: canali indipendenti; limiti condivisi; budget separati; segreti server; OTP non persistito in chiaro; idempotenza; sostituzione; controllo/consumo atomici; recupero incerto; legacy invariato; nessun collaudo remoto dichiarato.

Twilio gestisce il proprio PIN: un reinvio durante la finestra può mantenere le stesse cifre. La sostituzione invalida la precedente richiesta/prova PizzaOS, non promette rotazione del PIN Twilio. Scadenza ricontrollata al ritorno del controllo remoto e nella vista pubblica.
