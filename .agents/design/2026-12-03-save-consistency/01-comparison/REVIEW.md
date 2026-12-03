# Fase 01: confronto strutturale

Implementato il confronto condiviso per merge, snapshot e rebase: ordine chiavi oggetto ignorato, ordine array conservato. API e revisione backend invariate.

## Verifica locale

- TDD indipendente: tre regressioni fallite prima della correzione; otto test di concorrenza riusciti dopo.
- Lint e typecheck admin riusciti.
- Suite admin: 324 test riusciti su 325, un timeout a 5 secondi nel test upload/conferma indirizzo durante build concorrenti. Riesecuzione isolata dell'intera suite logo: 9/9 riusciti con timeout 15 secondi; nessun test o soglia sorgente modificati per nascondere l'esito.
- Build admin riuscito su copia isolata della fase con Node24. Il primo build nel checkout condiviso era fallito per la rimozione concorrente di un artefatto Next di un altro lavoro.
- Diff riesaminato; modifiche degli altri lavori escluse dal commit.

## Migrazione e online

Non serve DDL o conversione dati: cambia soltanto il confronto nell'admin. Il rilascio usa il deploy Git esistente. Presenza della SHA, alias e smoke HTTP saranno registrati dopo commit/push prima di iniziare la fase 02; questo riesame locale da solo non attesta il rilascio.
