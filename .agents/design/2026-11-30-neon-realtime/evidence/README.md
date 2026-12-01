# Evidenze benchmark PostgreSQL locale

## Versione corretta e blocco attuale

[`regressions-individual-continuity.json`](regressions-individual-continuity.json) registra il gate locale della correzione pubblicata nel commit `716dc4e`. [`deployment-block-716dc4e.json`](deployment-block-716dc4e.json) distingue push verificato, deploy rifiutato per quota Fluid, vecchi alias Ready e HTTP402 su tutte le superfici. Nessuna prova cloud della nuova candidata è stata avviata. I risultati storici sotto non ne certificano il comportamento.

## Misura dei consumi

[`cost-comparison.json`](cost-comparison.json) conserva le due finestre UTC complete del 30 novembre e la lettura finale dopo ingestione del 1 dicembre. Sui tre progetti operativi, Fluid Memory visualizzata 19,4→0,23 GB-ore (circa −98,8%); Neon 1114→909 CU-secondi e 83.784.867→24.153.408 byte. Contatori, arrotondamenti e sensibilità sono distinti dai costi monetari o dal totale del team. I report di rete restano separati: il segmento iniziale contiene il warmup, mentre il tail AFTER di circa 52 minuti ha zero GET dati. Non è il certificato del successivo soak, delle prove economiche o dei dispositivi fisici.

## Prove cloud della candidata

[`cloud-release.json`](cloud-release.json) registra la candidata `0cfb9546f037c96c4e4f4146ac4203fd6131c76b`: confronto delle 9 tabelle nel cutover, privilegi fonte/destinazione, run Workflow reali e avanzamento delle scadenze arretrate, probe delle 20 app pubblicate e riepilogo del gate locale. I file grezzi privati sono identificati da SHA256; snapshot, credenziali, indirizzi e token non sono inclusi. Le prove economiche e il rilascio documentale finale sono distinti; ricezione Web Push fisica non attestata.

[`hosted-acceptance-0cfb954.json`](hosted-acceptance-0cfb954.json) riassume la nuova ora continua SDK del 1 dicembre: 240 campioni, zero errori, rilettura p95 2325 ms e recupero massimo 3355 ms. La prova distinta delle 20 app reali completa 36 mutazioni e 72 osservazioni DOM, p95 2028 ms, zero errori. Il primo tentativo UI fallito per una callback dello strumento resta conservato con la correzione di sola strumentazione; non sono rimossi campioni né uniti minuti di run interrotti. Entrambe le prove usano il dataset completo 1000/100/5000 e concludono con cleanup selettivo. Il report espone hash delle prove grezze e limiti del carico.

## Prove locali

Le tre prove del 30 novembre usano Node 24.22.3, PostgreSQL 18 locale in Docker Desktop Windows e dati sintetici:1000 ordini, 100 gruppi, 5000 email,due sedi, 20 identità. JSON4.171.217 byte, JSONB testuale4.459.016 byte, dato compresso288.542 byte. I file non contengono snapshot, PII o credenziali. Lo schema casuale indicato in ogni report è stato eliminato dalla prova.

- `benchmark-before-read.json`: prima del port `read`, cache/backend indipendenti. Coldp953393 ms, warmp951106 ms; il tempo lettura/lock/decodifica p95 2570 ms domina il callback con journal (16,6 ms). Questa prima strumentazione non include ancora il decoratore push, quindi non va usata per confrontare puntualmente il suo costo con i report successivi.
- `benchmark-before-writer-cache.json`: port `read` e tutti i decoratori operativi, prima di conservare la cache del writer dopo COMMIT. Runtime condiviso: coldp951326 ms, warmp95280 ms, scrittura→20letturep951707 ms.
- `benchmark-local-final.json`: port `read` e cache locale del writer committato. Runtime condiviso: coldp95 1661 ms, warmp95 299 ms, scrittura→20letturep95 738 ms (letture dopo scrittura276 ms). Stress aggiuntivo di20cachebackend indipendenti: coldp951906 ms, warmp95381 ms. Scritture autorizzate con proiezione p95 598 ms; hash puro209 ms.

La cache viene valorizzata dopo COMMIT con la versione restituita dal trigger PostgreSQL. Ogni successiva lettura verifica comunque la versione nel database: un commit esterno invalida la copia precedente, un rollback non pubblica il draft e un database indisponibile produce errore. Non esistono coalescing o cache globali aggiuntive.

Le prove hanno20/20controlli di proprietà di risultati/grant, zero chiamate provider e zero admission. Le sessioni sono logiche e chiamano servizi reali; i report non dimostrano browser o WebSocket online, aggiornamenti UI3s, recupero5s, soak di un'ora, workload di pagamenti/email attivi o risparmio di GB-hour Vercel. Le soglie prodotto e admission3s restano identiche.

La precedente osservazione di100SELECT1 in circa12s non è un limite fisso di Docker. Nel report finale le 100 query host hanno mediana0,826 ms e p95 22,306 ms; 100 query via socket Unix nel container richiedono complessivamente circa10 ms. `EXPLAIN ANALYZE SELECT1` misura il solo server in circa0,01 ms. Una prova iniziale sotto carico ha mostrato coldp955,1s, mentre le ripetizioni quiete stanno sotto2s: scheduling e carico del percorso host influenzano le misure. Questi probe non isolano ulteriormente Windows, bridge Docker e altri processi; attribuire120 ms fissi al database o a una sua CPU satura sarebbe privo di evidenza.

Verifiche finali:6contratti read PostgreSQL indipendenti, 4regressioni getter PostgreSQL, 4invarianti repository e 6accettazioni snapshot/protocollo passati.195regressioni di ordini/gruppi/email/rider/statistiche/calendario passate; typecheck e lint mirati passati. Le4regressioni getter verificano versione invariata e assenza hook/provider nelle letture pure, migrazione calendario ancora committata dalla prima lettura, associazione guest→actor ancora atomica, semantica JSON della cache e rollback. Sono prove locali, distinte dal gate completo e dalle evidenze cloud del capogruppo.
