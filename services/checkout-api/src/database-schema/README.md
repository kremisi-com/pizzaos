# Schema e rilascio

Owner server di installazione e verifica PostgreSQL. `migrateDatabase` applica SQL e grant in una transazione con lock advisory per database/schema, timeout finiti e verifica prima del commit. Conserva dati e selezione del writer. `verifyDatabaseSchema` controlla soltanto cataloghi e privilegi effettivi: colonne/tipi/nullabilità, PK, definizioni/validità degli indici, sequenze e limiti del ruolo runtime. Oggetti aggiuntivi sono ammessi; una divergenza richiesta blocca il rilascio.

Contratto della ripetizione: con le colonne già installate, la migrazione evita il lock esclusivo su `ordering_storage_control` per `writes_paused` e `rollback_open`, su `ordering_entity_push_index` per `position` e su `pizzaos_restaurant_onboarding` per `adopting_existing_store`. Una lettura runtime già aperta deve poter convivere con il rilascio senza attese reciproche su queste risorse. Se una colonna manca, viene aggiunta nella stessa transazione amministrativa; il lock advisory serializza le migrazioni concorrenti. Tipo o privilegi incompatibili continuano a impedire il commit, senza cambiare dati, writer o autorizzazioni applicative. Dopo una risposta incerta verificare schema e stato del rilascio prima di riprovare. Regressioni PostgreSQL: `../database-schema.contract.test.ts`.

`prepareDatabaseRelease` richiede connessione owner diretta e runtime dello stesso endpoint/database e ruolo esplicito, poi conferma identità/schema effettivi prima di migrare. Verifica ancora con la connessione runtime dopo il commit. Nessun fallback all'owner per servire l'app, conversione dello storage o retry dopo un esito incerto. Un errore interrompe il comando; gli output CLI non espongono eccezioni/credenziali arbitrarie.

I wrapper automatici controllano inoltre hostname/database attesi espliciti. `schema:verify` verifica l'ambiente atteso con la vera variabile server. In Vercel avviene nella build remota, perché i segreti del progetto non sono esportabili per una build locale; soltanto le aspettative non segrete vengono passate dalla CI. La normalizzazione `-pooler` vale esclusivamente per hostname Neon, non per nomi generici simili.

Lo schema atteso in `contract.ts` si aggiorna insieme al SQL tramite `pnpm schema:contract:write`, con `PIZZAOS_TEST_DATABASE_URL` del solo PostgreSQL18 loopback `pizzaos_individual_test`. Il generatore crea uno schema temporaneo in una transazione annullata; `schema:contract:check` blocca la CI se il contratto non segue il SQL. Non eseguire il generatore sul cloud. Test indipendenti in `../database-schema.contract.test.ts`.

Per le tabelle analytics, la migrazione revoca al ruolo applicativo i grant di tabella vietati dal contratto, anche quando il provider li assegna alla creazione tramite i privilegi predefiniti. La verifica controlla anche eventuali privilegi effettivi provenienti da altri ruoli.

Comandi `migrate`, `schema:verify` e `release:database` dalla root del servizio. Configurazione e recupero dei deploy nel [runbook](../../pilot-operations.md#rilascio-coordinato-con-github-actions).

La prima preparazione di Sandbox e Produzione richiede un database già
predisposto. requireEmpty blocca le scritture concorrenti con NOWAIT e
ricontrolla utenti, contatti, registrazioni, snapshot storico, entità e indice ordini prima
del DDL nella stessa transazione. Un dato presente impedisce l'operazione.
Non usare questa procedura per migrare sedi attive. Il comando schema:verify
resta in sola lettura. Il percorso pilota conserva le sue migrazioni.
