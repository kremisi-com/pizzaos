# Esercizio del pilota test

Runbook aggiornato per l'incremento Realtime del 30 novembre 2026. [Runtime e comandi](README.md), [ultimo stato registrato e cronologia](online-deployment.md), [lavoro residuo](../../.agents/product-definition/roadmap.md). Non sostituisce una procedura di produzione né attesta nuovi controlli cloud.

## Prima di un rilascio

Per il backend il branch autorizzato è `main`. Il progetto Vercel esistente deve essere collegato a `kremisi-com/pizzaos`, con root `services/checkout-api` e accesso ai file esterni; il manifest del servizio definisce installazione, controlli e handler Nitro/Workflow. Verificare che il deployment avviato dal push sia Ready e che l'alias `api.pizzaos.app` punti al suo commit. Una build fallita conserva il precedente alias: il push riuscito da solo non prova un rilascio. Non riavviare il vecchio Daemon: l'esecuzione automatica della candidata usa job durevoli.

Identificare commit candidato, progetto backend `pizzaos-api` nel team corretto, database `pizzaos_test`, origini app e chiavi Stripe sandbox. Non usare il nome Vercel Production come prova di un ambiente commerciale: gli alias pubblici del pilota servono test. Il database commerciale separato non va usato dalle prove.

Eseguire `pnpm verify:web` con PostgreSQL18 locale dedicato: lint, tipi, architettura, tutti i test senza skip, build e suite browser esplicite. Il build hosting esegue lint/tipi/build: non tenta di usare il database dedicato locale. Applicare lo schema con la connessione diretta del database corretto. Durante il cutover conservare dump recuperabile, impedire scritture sulla fonte, copiare i dati aggiornati e verificare conteggi/hash; applicare bonifica selettiva e bootstrap prima della promozione. Pubblicare servizio/admin/client coordinati e far rileggere le configurazioni prima del salvataggio. Non aprire una sede durante un disallineamento.

Controllare health e letture via proxy, 403 senza credenziale, cookie/ruoli per host, `x-request-id` su risposte/errori e log sanitizzati. Un health positivo non prova dispatch email o avanzamento delle scadenze.

## Job durevoli e apertura controllata

Verificare URL e secret Realtime abbinati al database18, origini esatte e capability rinnovate. Prima di attivare un nuovo sottodominio della sede, verificare la sua origine nella allowlist Realtime dell'ambiente oltre al mapping del dominio nelle app: il collaudo a due sedi non certifica automaticamente nuove origini. Registrare la configurazione e provare la sottoscrizione dal nuovo host. Il bootstrap parte in dry-run; `--apply` richiede un World Workflow attivo per il deployment esplicito. Nessun pending job deve essere lasciato senza dispatcher ammesso. Durante il collaudo verificare stato delle operazioni pendenti, modalità email/destinatari e costo/quote disponibili sull'account attuale. Non riattivare vecchi ordini o invii senza riesaminarli.

Aprire solo la sede di prova con capacità controllata e dati validati. Provare ordine contanti e carta/3DS, coda, ritiro/consegna, email e scadenza con viste chiuse; controllare ordini, scorte, riserve, punti e rimborsi dopo riavvio. Provare revoche, logout e recupero rete nelle sottoscrizioni private. Registrare data, commit di ogni superficie, ID ordine/pagamento/invio, dispositivi e limiti. Lasciare espliciti lo stato finale di sede e job.

## Misura del traffico

Annotare piano corrente, contatori disponibili e ritardo di aggiornamento mostrato dalla piattaforma. Confrontare finestre equivalenti con20sessioni e2sedi: aggiornamenti UI in quiete prima/dopo, poi attività controllata. Registrare separatamente GB-ore Fluid Memory Vercel, invocazioni e durata, CU/tempo compute e traffico Neon; distinguere attività estranee e aggregazioni di progetto. I rinnovi di capability restano richieste brevi e le sottoscrizioni possono mantenere Neon sveglio. La misura su [PostgreSQL locale](../../.agents/design/2026-11-20-snapshot-traffic/REVIEW.md) verifica l'ottimizzazione ma non il traffico fatturabile o le GB-ore.

Il vecchio piano di attesa del reset Free è [archiviato](../../.agents/archive/2026-11-20-restore-test-after-quota.md), superato dal ripristino su Launch. Non usarlo come azione pendente. Quote/prezzi e piani vanno letti sulla piattaforma al momento dell'azione, non dedotti da verbali precedenti.

## Guasti e limiti

Correlare errori con la [diagnostica](observability.md). Un pagamento incerto si recupera sullo stesso tentativo; un rimborso fallito si ritenta dalla gestione ordine; email e job automatici non autorizzano duplicazioni manuali. Un conflitto configurazione richiede rilettura e revisione della bozza.

Backup con ripristino provato, retention, alert recapitati, supporto e D16/D31 restano criteri aperti prima dell'uso commerciale. Il ripristino della connessione dopo una quota non è una prova di ripristino da backup.

## Writer per entità

Per conversione, pausa, recupero dei Workflow e riapertura usare il [runbook del cambio writer](entity-storage-cutover.md). È una migrazione di struttura nello stesso PostgreSQL18 test; non ripetere il precedente trasferimento tra progetti. Il gate della candidata e il verbale online restano obbligatori.
