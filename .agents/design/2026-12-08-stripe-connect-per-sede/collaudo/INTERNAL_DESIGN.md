# Progetto interno

- Prima dei cambiamenti implementare i test di contratto e concorrenza per ogni sottotask, utilizzando le sole specifiche e firme pubbliche. Aggiungere fixture PostgreSQL per legacy e Connect. Usare integrazioni Stripe reali solo con credenziali sandbox limitate all’ambiente di prova.
- Eseguire i controlli prescritti dei moduli toccati e `pnpm architecture:check`. Usare i flussi Playwright del checkout individuale e di gruppo, delle aggiunte e dello storico, estendendoli per la scelta del conto e i recuperi.
- Eseguire il collaudo sandbox dal browser, ricevere il webhook Connect firmato e rileggere il risultato in Stripe e nel servizio. Per il controllo del saldo usare un elenco iniziale di riferimenti e verificare gli addebiti della prova per ID, conto, importo e modalità. Verificare che gli accrediti risultino abilitati, che le commissioni Stripe risultino sul conto esercente e che la commissione applicativa sia zero. Rimborsare gli addebiti creati per il collaudo nei rispettivi conti.
- Aggiornare le fonti prodotto e il runbook alla modifica effettiva. Annotare prove locali, prove sandbox, limiti, e criteri per il passaggio commerciale. La sandbox resta separata dalla produzione.

## Verifica

- Matrice completata con esiti e output sufficienti a riprodurre le prove.
- Conferme 3DS e webhook ricevute nell’ambiente sandbox.
- Nessun incasso di ordini o mance della candidata registrato sul saldo della piattaforma.
