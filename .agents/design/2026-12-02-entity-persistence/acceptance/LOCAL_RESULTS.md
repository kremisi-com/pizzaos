# Evidenza locale del benchmark per entità

Misure del 3 dicembre 2026 su Node24.22.3 e PostgreSQL18.7 in Docker locale. Entrambi i risultati registrano `dirty:true`: descrivono il checkout condiviso misurato e non certificano la sola revisione Git né un deployment. I dati sono sintetici; Stripe/SMTP/Web Push e Workflow reali sono vietati dal runner. Nessuna credenziale, contatto reale o capability entra nel report.

## Esecuzione esplorativa

Il primo run comprende baseline2sedi/20identità e obiettivo100sedi/1000identità, ciascuno con storia×1e×5. Revisione osservata `1066e6b0353d5e23ff14657fee0196552f7f1fde`, dirty. Finestra offerta10s per combinazione, pool25. Altre suite indipendenti erano attive sullo stesso host: i tempi non isolano la capacità del writer.

Tutti i40checkout per scenario baseline e i200per scenario obiettivo sono terminati senza errori; letture60/60 e1200/1200 rispettivamente. Il throughput effettivo, comprensivo di drenaggio, era3.73/4.02checkout/s baseline e15.42/17.25checkout/s obiettivo. Non si interpreta il risultato più veloce dello storico×5 come miglioramento causato dalla crescita. Report locale ignorato da Git: `.codex/checks/entity-benchmark-local.json`.

## Ripetizione senza altre suite

La ripetizione obiettivo100 è stata eseguita dopo il completamento delle suite indipendenti e prima del gate web completo. Revisione osservata `a34aa936545c377b2fb3e1c63c4f41ef0960e870`, dirty. Pool25, finestra offerta10s,20checkout/s aggregati e5sulla sede calda; il carico non è stato ridotto. Le partizioni dei timing sono additive e verificabili: gli stessi campioni compaiono nell’aggregato e nella fase pertinente, senza essere sommati due volte.

| Misura | Storia×1 | Storia×5 |
|---|---:|---:|
| Ordini/gruppi/email iniziali |1000/100/5000|5000/500/25000|
| Checkout offerti/riusciti/falliti |200/200/0|200/200/0|
| Letture iniziate/riuscite/fallite |1200/1200/0|1200/1200/0|
| Durata scritture con drenaggio |10124ms|10132ms|
| Throughput effettivo con drenaggio |19.755/s|19.739/s|
| Massimo lavoro applicativo simultaneo |12|8|
| Checkout p95 / max |505ms /589ms|336ms /390ms|
| Letture durante scritture p95 |55ms|36ms|
| Burst iniziale1000identità p95 |7145ms|7006ms|
| Acquisizione connessione, burst iniziale p95 |5010ms|5007ms|
| Acquisizione connessione, checkout p95 |0.08ms|0.10ms|
| SQL client dei checkout p95 |4.25ms|3.80ms|
| Query risorse/lock dei checkout p95 |4.51ms|4.07ms|
| Serializzazione CPU dei checkout p95 |2.08ms|2.08ms|
| Clone CPU dei checkout p95 |0.08ms|0.07ms|
| Callback dominio dei checkout p95 |1.13ms|1.14ms|
| Ammissione simulata e SQL job p95 |10.31ms|8.93ms|
| Pubblicazione Realtime p95 |21.56ms|18.55ms|
| Nota target: righe ordine totali / massimo batch |2 /1|2 /1|

I percentili delle fasi hanno denominatori diversi: ad esempio800transazioni repository e200operazioni checkout per scenario. Le query risorse/lock sono una sottocategoria del tempo SQL client e comprendono protocollo, decodifica e attesa: non sono il puro tempo interno PostgreSQL di contesa. La somma dei percentili non rappresenta una durata end-to-end. Il burst iniziale ha2000acquisizioni di connessione; i suoi tempi non descrivono la coda delle scritture, che è esposta separatamente.

Le prove controllate attestano che una seconda scrittura disgiunta committa mentre l’ammissione della prima è sospesa, sia nella medesima sede sia fra sedi diverse. La stessa entità attende il rilascio del primo writer e conserva la nota finale. Due transazioni sono state osservate contemporaneamente nell’hook di commit, su connessioni distinte. Il probe nota carica due righe ordine in due batch di massimo una riga, anche con lo storico quintuplicato. Non è ottenuto eliminando la storia né usando una lettura di elenco come confronto.

Report locale ignorato da Git: `.codex/checks/entity-benchmark-target100-quiet.json`. Comando riproducibile: `pnpm --filter @pizzaos/checkout-api benchmark:entities --run`, con ambiente test esplicito, URL loopback sul database dedicato `pizzaos_individual_test`, profilo `target100`, fattori `1,5`, durata10e pool25 secondo il README del benchmark. Le credenziali sono fornite dall’ambiente e non fanno parte del comando.

## Limiti dell’evidenza

`certified:false` in entrambi i report. Sono stati completati200checkout offerti a20/s con un drenaggio di circa0.13s oltre la finestra; una prova di10s non certifica20/s sostenuti,1000browser/WebSocket, latenza delle revisioni browser, recupero Workflow reale, costi cloud o capacità commerciale100sedi. Queste verifiche restano distinte dal modello di concorrenza e dalla località delle righe, che qui sono osservati. La differenza fra prima e seconda esecuzione non è attribuita automaticamente a una modifica del modello: host, carico concorrente e revisione dirty sono dichiarati.
