# Evidenza locale del nuovo writer

Verifica indipendente finale su Node24/PostgreSQL18:31test benchmark,18test degli effetti canonici e4test bootstrap, tutti superati. Il gate include FIFO dopo migrazione di5000email, webhook ordine+gruppo dopo restart, ultimo utilizzo coupon/punti concorrente, ammissione sospesa e inizializzazione del calendario legacy. Typecheck del servizio e lint del codice modificato superati; queste verifiche locali restano distinte dal gate completo del repository e dal collaudo cloud.

Misura su Node24.22.3/PostgreSQL18.7 locale, revisione di base `521bb6f1592e9274a8927490baf74e0a681b1a4b` con working tree modificato. Non è evidenza della sola revisione committata né di un rilascio cloud. Due pool, capacità totale25connessioni, finestre di10secondi per combinazione, provider economici vietati e ammissione Workflow simulata. Host Windows/Docker condiviso: non è un ambiente di certificazione.

La [prima matrice completa](local-baseline-and-target.json) contiene i risultati integrali senza contatti o segreti:

| Sedi/identità | Storico ordini/gruppi/email | Checkout completati/offerti | Throughput effettivo/s | p95 checkout ms | Righe ordine del probe nota |
| --- | --- | --- | --- | --- | --- |
| 2/20 | 1000/100/5000 | 40/40 | 4,05 | 175 | 2 |
| 2/20 | 5000/500/25000 | 40/40 | 4,03 | 206 | 2 |
| 100/1000 | 1000/100/5000 | 200/200 | 19,84 | 228 | 2 |
| 100/1000 | 5000/500/25000 | 200/200 | 19,81 | 250 | 2 |

Tutte le letture e scritture completate hanno zero errori registrati. I probe controllati verificano il commit di un checkout disgiunto durante l'ammissione sospesa di un altro, nella stessa sede e fra sedi diverse; due transazioni sono state realmente sovrapposte. Due mutazioni della stessa entità attendono invece il rilascio del primo writer e conservano l'esito finale previsto. La nota target trasferisce2righe ordine, massimo1per batch, anche moltiplicando per5lo storico estraneo. Questo è un limite osservato del trasferimento locale, non una dimostrazione di costo cloud.

La prima misura aggregava letture del burst iniziale e letture durante il carico. Il burst di1000identità accodate insieme ha p95 vicino a6secondi: non va nascosto dietro i checkout rapidi. La [seconda misura con fasi di lettura separate](local-target-read-stages.json) conserva anche la distribuzione aggregata:

| Storico | Checkout/offerti | p95 checkout ms | p95 burst iniziale1000 letture ms | p95 letture durante200checkout ms | p95 ritardo scheduler ms |
| --- | --- | --- | --- | --- | --- |
| 1000/100/5000 | 200/200 | 310 | 6302 | 35 | 1,16 |
| 5000/500/25000 | 200/200 | 275 | 5968 | 22 | 0,51 |

In questa ripetizione il throughput effettivo è19,78e19,70checkout/s, includendo il drenaggio finale. Il massimo lavoro applicativo simultaneo è8e10operazioni; questo numero è distinto dal probe che dimostra transazioni simultanee. Il p95 di acquisizione connessione, aggregato anche sul burst, è4253e3979ms. L'accodamento al pool è quindi un fatto osservato; questi dati non attribuiscono ogni millisecondo della lettura a una sola causa. `resourcesLockSql` misura query di lock con protocollo/attesa/decodifica, non il puro tempo interno PostgreSQL; i dettagli SQL e CPU restano separati nel JSON. I tempi delle fasi annidate non si sommano.

Il carico offerto di20checkout/s con5sulla sede calda è stato completato in queste finestre corte. Questo non certifica100sedi in produzione,1000browser/WebSocket, comportamento su rete reale, Stripe/SMTP/Workflow remoti, durata prolungata, costo Vercel o le soglie live3s/5s. Il burst iniziale misurato supera3secondi; resta una limitazione esplicita da valutare nel collaudo pertinente. Il report mantiene sempre `certified:false`.

Il primo tentativo della matrice ha esposto un costo quadratico del bootstrap grant: la lista di chiavi duplicate veniva unita con tutte le fonti storiche. La deduplica delle chiavi logiche prima del join ha permesso il completamento senza aumentare il timeout10s. Il tentativo interrotto non è incluso nelle statistiche di successo e lo schema temporaneo rimasto dopo l'errore di connessione è stato identificato ed eliminato. La gestione della perdita di connessione nel bootstrap resta un controllo operativo distinto; non è stata modificata la soglia per ottenere un risultato favorevole.
