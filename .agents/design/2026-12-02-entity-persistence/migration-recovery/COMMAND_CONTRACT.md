# Comando operativo di conversione

`pnpm --filter @pizzaos/checkout-api storage:convert` è dry-run per default. Non attiva il writer. `--apply --expected-source-hash=<sha256>` applica soltanto la conversione confrontata. `--activate --expected-source-hash=<sha256> --writers-stopped` attiva soltanto una conversione già applicata e richiede sospensione/drain verificati nel runbook. Apply e activate sono mutuamente esclusivi; hash richiesto in entrambe,64cifre esadecimali minuscole. Flag sconosciuti/duplicati, valore hash mancante/non valido, writers-stopped senza activate sono rifiutati prima di aprire connessioni.

Il parser puro pubblico `parseOrderingStorageArguments(args: readonly string[]): OrderingStorageCommand` è in `ordering-storage-command.ts`; risultato `{operation:'preview'|'apply'|'activate',expectedSourceHash?:string,writersStopped:boolean}`. Errore input espone code invalid_storage_arguments. Parser non legge env o rete.

Il comando eseguibile `convert-ordering-storage.ts` richiede PIZZAOS_ENVIRONMENT=test e DATABASE_URL per database pizzaos_test oppure pizzaos_individual_test; non passa credenziali negli argomenti o log. Non cambia schema automaticamente; migrate è separato. Output JSON solo report aggregato (hash/conteggi/stato), errori sanitizzati senza URL/query/stack grezzo. Esito nonzero su input/ambiente/hash/fence non validi, nessuna attivazione automatica dopo --apply.

La precondizione writers-stopped non attesta da sola workflow fermati: invocazione online dipende dal runbook, inventario run, freeze e prova recupero. Nessun comando ripristina automaticamente lo snapshot congelato dopo nuove scritture.
