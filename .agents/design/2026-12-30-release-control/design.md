# Ambienti e rilasci

Rischio critico per autorizzazioni, stato distribuito e migrazioni. Il Pilot resta automatico. Solo un SuperAdmin autenticato sul gestionale Pilot può scegliere un run Pilot verificato, una destinazione e un'operazione. La Produzione richiede conferma esplicita e mantiene soltanto il ricevitore. Nessun aggiornamento di dati commerciali, segreti dal browser o migrazione distruttiva. La Sandbox rimane separata. Il ripristino non riavvolge il database.

## Contratto e accettazione indipendente

- GET /v1/pilot/platform/releases restituisce stato osservato, versioni, esiti e avvisi. Letture tardive non sostituiscono il contesto corrente. La chiusura del pannello non annulla un lavoro.
- POST sullo stesso percorso riceve l'intera richiesta immutabile con UUID, operazione, ambiente, versione attesa, run di origine e conferma. Nessun campo omissibile o nullo. Confronto sui valori normalizzati. Un tentativo identico rilegge l'esito, un riuso discordante fallisce. Due scritture sullo stesso ambiente non possono entrambe partire. Un altro ambiente rimane indipendente.
- Il servizio checkout-api del Pilot registra richiesta e attore in una transazione PostgreSQL con blocco per destinazione prima di contattare GitHub. Dopo risposta incerta riconcilia per UUID e run senza reinvio automatico. Il workflow autorizzato rivendica una sola esecuzione per UUID e ricontrolla la versione installata prima di intervenire. Un tentativo scaduto non è autorizzabile. Le callback richiedono credenziali distinte e vincolo al run. Un esito incerto non è un successo.
- Pubblicazione subordinata a revisione verificata, profilo, contratto schema e controlli di isolamento. Ripristino soltanto a una pubblicazione riuscita per la stessa destinazione. Più componenti non cambiano atomicamente, quindi verificare gli alias e riconciliare anche gli errori intermedi.
- Prove avverse con operatore, origine errata, callback alterata, doppio clic, risposta persa, cambio stato remoto, refresh e incompatibilità. Prova finale dal pannello con revisione effettiva, controlli firma e verifica dati. Nessuna sede in Produzione.

## Incrementi

Compatibilità e inviti, registro e motore di pubblicazione, console e monitoraggio, pagamenti Stripe di prova. Revisioni indipendenti e specialistiche prima dell'integrazione. Verifiche online distinte dalla CI.

## Correzione critica degli addebiti diretti in Sandbox

### Requisiti e prove indipendenti

Solo in Sandbox, un cliente invitato deve poter pagare una Margherita da 5 € con carta Stripe di test. Servono un rifiuto effettivo senza ordine evadibile, un pagamento riuscito, una sfida 3DS completata e un rimborso confermato da Stripe dopo annullamento. Verificare su gestionale, provider e archivio. Un errore di configurazione prima del PaymentIntent non conta come rifiuto. Nessuna esenzione, modifica a incassi Pilot o pubblicazione commerciale.

### Contratto e recupero

La checkout API mantiene il contratto di pagamento esistente e abilita la carta solo per la sede associata nel database isolato. Autorizzazione tramite copia o ingresso firmato del SuperAdmin. Prima della conferma su Stripe restano i contanti. La piattaforma di test deve riconoscere il conto italiano della sede con commissioni e perdite gestite da Stripe, senza dashboard del venditore. Un conto di altra sede, un profilo non conforme o credenziali errate non autorizzano nuovi pagamenti.

### Disegno interno

Nuova ricevuta sandbox-stripe-direct per sede. Conservare il precedente archivio Custom, che al passaggio contiene solo tentativi privi di intento. Verificare questa precondizione prima del rilascio. Prima di creare, cercare anche i conti già configurati con il marcatore della piattaforma e sede. Non scegliere in caso di ambiguità. Creazione idempotente, recupero per metadati dopo risposta persa, aggiornamento condizionato alla versione della ricevuta. Nessun aggiornamento diretto del database da browser. Conferma simulata solo su Stripe. Nessuna accettazione automatica di termini.
