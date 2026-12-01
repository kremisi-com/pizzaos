# Evidenze della stabilizzazione Realtime

## Candidata corretta

[`candidate-release.json`](candidate-release.json) identifica il runtime `f4faf8a3da9940a19c8d5461a63cf549abd78c5d`, distribuzioni/alias, smoke Workflow e HTTP, configurazione SHA diagnostico e target della migrazione. Il commit successivo di sola documentazione mantiene identici i sorgenti e viene verificato separatamente dopo il push.

[`hosted-acceptance.json`](hosted-acceptance.json): 3600009 ms continui, 240 campioni, zero errori: segnale p95 1547 ms, rilettura autorevole p95 2188 ms, recupero massimo 3507 ms. Dopo l'ora, le stesse 20 sessioni montano le app reali: 36 mutazioni e 72 osservazioni DOM, p95 1965 ms, massimo 2075 ms. Dataset1000/100/5000,20contesti su2sedi, nuova ora e UI negli stessi contesti. Nessun minuto riusato. Cleanup selettivo0 residui e conferme provider preservate. Non certifica carico attivo di5000email/pagamenti, dispositivi fisici o capacità commerciali.

[`native-commerce.json`](native-commerce.json): primo pagamento individuale/gruppo con Elements e3DS, contanti e rimborsi canonici PASS. History conservata, sessioni rimosse; SMTP sent è accettazione. [`regressions-individual-continuity.json`](regressions-individual-continuity.json): gate 2144test/24configurazioni, fonte congelata e RED/GREEN indipendenti. [`regressions-final.json`](regressions-final.json) resta il gate precedente della1107bf4.

## Misura dei consumi e prove storiche

[`cost-comparison.json`](cost-comparison.json) conserva due ore UTC complete del30novembre e tre letture Vercel, ultima dopo ingestione il 1 dicembre. API/client/admin19,4→0,23GB-ore visualizzate, circa−98,8%; Neon 1114→909 CU-secondi ed egress83.784.867→24.153.408 byte. Aggregati arrotondati con attività di sfondo, non importi di fattura/totale del team. Attribuiti a0cf, non alla nuova SHA. Tail AFTER52minuti senza GET dati; warmup/confine calendario separati.

[`cloud-release.json`](cloud-release.json) conserva cutover/bootstrap della0cf:9digest uguali, fonte in sola lettura, nuovo target e job reali. [`hosted-acceptance-0cfb954.json`](hosted-acceptance-0cfb954.json) conserva la precedente ora SDK e la sua UI distinta. Il run interrotto58minuti e il primo soak3090ms restano rispettivamente incompleto e fallito.

[`native-attempt-1107bf4.json`](native-attempt-1107bf4.json) conserva primo pagamento FAIL e distinta scadenza naturale PASS, senza replay. [`poc-development-failure.json`](poc-development-failure.json) conserva la trace RSC: errore primario, HMR concomitante, CTA secondario nel teardown; nessuna causa retroattiva inventata per il precedente timeout. POC finale su build/start di produzione, stessi casi/worker/retry/soglie.

[`native-harness-attempt-f4faf8a.json`](native-harness-attempt-f4faf8a.json) conserva il primo tentativo nativo f4 interrotto sul preventivo, nessun ordine creato e correzione deterministica dell'encoding del solo strumento. Il tentativo successivo usa log e provenienza distinti; il FAIL rimane nella cronologia.

I report pubblici omettono snapshot, contatti e credenziali; i grezzi privati sono identificati da hash. SHA256 dei test indica i byte locali congelati; i blob Git identificano il sorgente normalizzato tra sistemi con fine riga diversi.

## Prove locali

Le tre prove del 30 novembre usano Node 24.22.3, PostgreSQL 18 locale in Docker Desktop Windows e dati sintetici:1000 ordini, 100 gruppi, 5000 email,due sedi, 20 identità. JSON4.171.217 byte, JSONB testuale4.459.016 byte, dato compresso288.542 byte. I file non contengono snapshot, PII o credenziali. Lo schema casuale indicato in ogni report è stato eliminato dalla prova.

- `benchmark-before-read.json`: prima del port `read`, cache/backend indipendenti. Coldp953393 ms, warmp951106 ms; il tempo lettura/lock/decodifica p95 2570 ms domina il callback con journal (16,6 ms). Questa prima strumentazione non include ancora il decoratore push, quindi non va usata per confrontare puntualmente il suo costo con i report successivi.
- `benchmark-before-writer-cache.json`: port `read` e tutti i decoratori operativi, prima di conservare la cache del writer dopo COMMIT. Runtime condiviso: coldp951326 ms, warmp95280 ms, scrittura→20letturep951707 ms.
- `benchmark-local-final.json`: port `read` e cache locale del writer committato. Runtime condiviso: coldp95 1661 ms, warmp95 299 ms, scrittura→20letturep95 738 ms (letture dopo scrittura276 ms). Stress aggiuntivo di20cachebackend indipendenti: coldp951906 ms, warmp95381 ms. Scritture autorizzate con proiezione p95 598 ms; hash puro209 ms.

La cache viene valorizzata dopo COMMIT con la versione restituita dal trigger PostgreSQL. Ogni successiva lettura verifica comunque la versione nel database: un commit esterno invalida la copia precedente, un rollback non pubblica il draft e un database indisponibile produce errore. Non esistono coalescing o cache globali aggiuntive.

Le prove hanno20/20controlli di proprietà di risultati/grant, zero chiamate provider e zero admission. Le sessioni sono logiche e chiamano servizi reali; i report non dimostrano browser o WebSocket online, aggiornamenti UI3s, recupero5s, soak di un'ora, workload di pagamenti/email attivi o risparmio di GB-hour Vercel. Le soglie prodotto e admission3s restano identiche.

La precedente osservazione di100SELECT1 in circa12s non è un limite fisso di Docker. Nel report finale le 100 query host hanno mediana0,826 ms e p95 22,306 ms; 100 query via socket Unix nel container richiedono complessivamente circa10 ms. `EXPLAIN ANALYZE SELECT1` misura il solo server in circa0,01 ms. Una prova iniziale sotto carico ha mostrato coldp955,1s, mentre le ripetizioni quiete stanno sotto2s: scheduling e carico del percorso host influenzano le misure. Questi probe non isolano ulteriormente Windows, bridge Docker e altri processi; attribuire120 ms fissi al database o a una sua CPU satura sarebbe privo di evidenza.

Verifiche finali:6contratti read PostgreSQL indipendenti, 4regressioni getter PostgreSQL, 4invarianti repository e 6accettazioni snapshot/protocollo passati.195regressioni di ordini/gruppi/email/rider/statistiche/calendario passate; typecheck e lint mirati passati. Le4regressioni getter verificano versione invariata e assenza hook/provider nelle letture pure, migrazione calendario ancora committata dalla prima lettura, associazione guest→actor ancora atomica, semantica JSON della cache e rollback. Sono prove locali, distinte dal gate completo e dalle evidenze cloud del capogruppo.
