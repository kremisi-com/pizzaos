# Schema e rilascio

Owner server di installazione e verifica PostgreSQL. `migrateDatabase` applica SQL e grant in una transazione con lock advisory per database/schema, timeout finiti e verifica prima del commit. Conserva dati e selezione del writer. `verifyDatabaseSchema` controlla soltanto cataloghi e privilegi effettivi: colonne/tipi/nullabilità, PK, definizioni/validità degli indici, sequenze e limiti del ruolo runtime. Oggetti aggiuntivi sono ammessi; una divergenza richiesta blocca il rilascio.

`prepareDatabaseRelease` richiede connessione owner diretta e runtime dello stesso endpoint/database e ruolo esplicito, poi conferma identità/schema effettivi prima di migrare. Verifica ancora con la connessione runtime dopo il commit. Nessun fallback all'owner per servire l'app, conversione dello storage o retry dopo un esito incerto. Un errore interrompe il comando; gli output CLI non espongono eccezioni/credenziali arbitrarie.

I wrapper automatici controllano inoltre hostname/database attesi espliciti. `schema:verify` verifica l'ambiente atteso con la vera variabile server. In Vercel avviene nella build remota, perché i segreti del progetto non sono esportabili per una build locale; soltanto le aspettative non segrete vengono passate dalla CI. La normalizzazione `-pooler` vale esclusivamente per hostname Neon, non per nomi generici simili.

Lo schema atteso in `contract.ts` si aggiorna insieme al SQL tramite `pnpm schema:contract:write`, con `PIZZAOS_TEST_DATABASE_URL` del solo PostgreSQL18 loopback `pizzaos_individual_test`. Il generatore crea uno schema temporaneo in una transazione annullata; `schema:contract:check` blocca la CI se il contratto non segue il SQL. Non eseguire il generatore sul cloud. Test indipendenti in `../database-schema.contract.test.ts`.

Comandi `migrate`, `schema:verify` e `release:database` dalla root del servizio. Configurazione e recupero dei deploy nel [runbook](../../pilot-operations.md#rilascio-coordinato-con-github-actions).
