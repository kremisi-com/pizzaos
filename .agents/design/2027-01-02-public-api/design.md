# T024 · API pubblica di Produzione

## Requisiti e prove indipendenti

Rischio critico per destinazione dei dati, identità, denaro e rilascio.
Una piattaforma vuota deve poter rispondere senza creare sedi né ordini.
Sul progetto API di Produzione, soltanto il rilascio pubblico esplicito può
attestare la disponibilità commerciale con GET /health. Il client non sceglie
il profilo. Nessun errore di configurazione deve rivelare dati riservati.
Provare destinazione, ruolo, database, revisione, modalità, indirizzi, demo,
segreti e chiavi di prova errati. Il ricevitore privato resta limitato alle
copie firmate. Pilot dedicato accetta solo i suoi host. Pilot transitorio
mantiene gli alias. Sandbox non acquisisce operazioni reali.

## Contratto

Checkout API legge la configurazione server all'avvio, prima dei provider.
PIZZAOS_PRODUCTION_MODE=public richiede destinazione e ambiente production,
progetto, database e ruolo vincolati, TLS, revisione, Google, SMTP, Stripe
live e origini esatte. Prima di dichiararsi disponibile, verifica lo stato
operativo dello schema con il ruolo applicativo. GET /health risponde 200
con status ok, target production, mode public e sha, senza cache.
Il segreto CMS distinto consente soltanto le tre operazioni pubbliche del
sito, senza cookie. Nessuna nuova scrittura di dominio o modifica ai permessi
delle sedi. Nessuna attivazione automatica di ordini o cron.

## Implementazione e recupero

Nitro separa la build pubblica da quella del ricevitore. Il runtime riusa
i vincoli di progetto e database commerciali. Nessun ripiego tra profili.
Su errore sospendere il cambio degli host, ripristinare il rilascio precedente
con la sua configurazione e verificare nuovamente /health. Non ripetere
scritture o copiare dati. I controlli locali non certificano la pubblicazione.
MCP resta disattivato in Produzione. Nessuna nuova operazione da esporre.
