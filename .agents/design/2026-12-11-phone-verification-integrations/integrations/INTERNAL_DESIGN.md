# Interni

Tabelle configurazione JSON per integrazione e audit; lock per integrazione. Adapter e guardie nel composition root condiviso HTTP/job. Non bloccare recuperi webhook o refund. Prima richiesta inizializza default coerenti senza convertire runtime esistente. Modifiche Stripe onboarding consentono produzione con coerenza chiave privata/pubblica e webhook. SMTP avvolto con controllo policy prima del dispatch; marketing conserva semantica skipped/uncertain. Auth separata.

Checklist: permessi nel commit; confronti array con ordine significativo, oggetti canonici; atomicità; no segreti; niente promesse di consegna; ambiente immutabile; guardie in job e HTTP; prove PostgreSQL concorrenza.

L'ammissione usa un pool policy separato (massimo 2 connessioni, attesa connessione 4 secondi), perché onboarding può chiamarla mentre detiene una connessione del pool operativo. Le query nelle transazioni quote telefono usano invece la connessione già passata al contratto. Chiusura e fallimenti runtime chiudono entrambi i pool.
