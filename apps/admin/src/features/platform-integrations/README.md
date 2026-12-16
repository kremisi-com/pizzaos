# Integrazioni della piattaforma

La console superadmin presenta configurazione e requisiti delle integrazioni dell'ambiente corrente tramite `PlatformIntegrationsApi`. Ogni scheda conserva la baseline originale e invia soltanto le modifiche intenzionali expected/value con salvataggio esplicito. Un errore conserva la bozza; Riprova legge prima di ritentare e non acquisisce automaticamente precondizioni conflittuali. Credenziali e policy effettive appartengono al servizio.

Il controllo «Passaggio a operativo» rilegge l'intero registro e presenta i requisiti: non cambia ambiente, non sposta dati e non attiva tutte le integrazioni. Test e produzione hanno risorse separate. Verifiche locali e collaudo provider remoto restano distinti.

La composizione riusa `UnsavedChangesProvider`: bozze, scritture pendenti ed esiti da riconciliare richiedono conferma prima di lasciare la console. Le risposte di una scheda aggiornano soltanto quella scheda; una rilettura comune iniziata prima di una conferma non ripristina dati superati.

Le schede «Meta WhatsApp» e «Twilio SMS» sono indipendenti e mostrano budget, costo stimato, allowlist e soglia giornaliera. Il conteggio antiabuso resta condiviso tra i canali; credenziali e template Meta si configurano soltanto sul server.

Il selettore Pizzeria distingue configurazione globale del profilo e OTP del checkout per singola sede. Le schede mantengono bozze e conferme separate. Sandbox richiede destinatari autorizzati, Produzione è selezionabile solo sul deployment operativo. Il registro restituisce requisiti per modalità e ID opachi per PATCH con query id.
