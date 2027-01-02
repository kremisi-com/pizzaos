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

## Estensione · Produzione senza incassi

L'operatore può visitare e amministrare la piattaforma prima dell'attivazione
di Stripe. Solo il profilo pubblico ammette PIZZAOS_PAYMENTS_DISABLED=true.
Questa scelta esplicita vieta tutte le credenziali Stripe, comprese quelle
Connect. Valori ambigui o chiavi presenti devono impedire l'avvio. Senza il
flag valgono i requisiti ordinari di produzione. Non creare Stripe né fornire
chiavi fittizie. Una policy modificata non deve riabilitare il trasporto.

Il servizio Checkout API nega webhook, canoni e pagamenti elettronici prima
di chiamare provider, ricevere bonifici o registrare effetti. Sulle scritture
di ordini individuali, da banco e di gruppo, incassi in contanti e abbonamenti,
la verifica precede la mutazione nella transazione di dominio. Non cambiano
autorizzazioni su identità, configurazione delle sedi o CMS. Nessuna nuova
scrittura o esenzione dalle verifiche di concorrenza. In caso di errore
ripristinare lo stesso profilo chiuso, riconciliare il rilascio, non tentare
pagamenti. Il passaggio a Stripe richiede un altro rilascio esplicito.
Le prove devono includere contanti e carte, assenza di credenziali e callback,
impossibilità di usare credenziali introdotte per errore, policy che tenta
di attivare i pagamenti, e avvio Pilot e Sandbox invariato.

## Revisione P1 · Sedi durante il blocco degli incassi

La creazione di una sede già aperta e la transizione da chiusa ad aperta
devono fallire prima del commit anche durante il salvataggio del profilo.
Rispettare la revisione attesa, non applicare i campi concomitanti e non
alterare una preferenza preesistente durante modifiche indipendenti.
Il catalogo pubblico mostra la sede chiusa, senza pagamenti disponibili,
anche in assenza di registrazione. Una sede non pubblicata resta invisibile.
Dopo la rimozione del blocco vale nuovamente la preferenza registrata.

Il catalogo delle offerte applica la stessa sospensione. Nella transazione
di attivazione il recupero della ricevuta precede il controllo del blocco.
Una nuova richiesta viene rifiutata senza generare diritti nel carrello.

## Accesso POC dalla landing pubblica

Il solo Pilot dedicato riceve una chiave pubblica Ed25519 SPKI PEM in base64.
Accetta POST dalla landing https://www.pizzaos.app verso client e admin
Pilot con pass firmato sul primo segmento base64url UTF-8. Solo purpose
landing-demo, origin esatto e expires entro dieci minuti sono ammessi.
Nessuna identità reale, persistenza o segreto condiviso. La verifica della
firma precede la sessione. Chiave assente, origine diversa, pass scaduto
o firma non valida non producono cookie. Restano separati gli inviti HMAC
del Pilot tecnico e della Sandbox.
