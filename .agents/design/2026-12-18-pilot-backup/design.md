# Backup e ripristino del pilota

Rischio critico per dati personali, credenziali, pagamenti, isolamento e continuità del servizio.

## Requisiti e prove indipendenti

- Attore operativo autorizzato sul solo progetto del pilota. Finestra Neon 604800 secondi. Una copia giornaliera alle 04:00 Europe/Rome, anche nei cambi ora. Ritardo, avvio duplicato, interruzione, giorno mancante e destinazione diversa devono essere osservabili.
- Solo copie cifrate su R2 UE, scadenza a 14 giorni. Chiave privata separata, nessun materiale segreto nei log. Prove con chiave errata, bit alterato, risposta incerta dopo scrittura e oggetto già presente.
- PostgreSQL 18, dump consistente con dati e media. Ripristino su cluster nuovo senza servizi applicativi o chiamate esterne. Verificare tabelle, vincoli, sequenze, ordini, idempotenza, quote e byte delle immagini con riferimento allo stesso istante. Misurare separatamente il tempo tecnico e la riapertura.
- Prova di recupero in quarantena. Le operazioni posteriori alla copia, inclusi vincoli, cancellazioni individuali e accessi, devono essere riconciliate prima di qualsiasi riapertura. In mancanza di evidenze indipendenti la riapertura resta bloccata. Nessuna promozione o sostituzione del pilota.

## Contratto operativo

Il workflow di esercizio possiede il backup. Esecuzione solo da main in ambiente Production. Origine vincolata al database pizzaos_test sull’endpoint del rilascio. Nessun input da richieste web, amministrazione o MCP. Una sola scrittura condizionale per data civile, senza sovrascrittura. Verifica di integrità della copia remota prima del successo. Dopo una risposta incerta rileggere il contenuto e confrontare il digest. Non dedurre il successo dalla sola presenza di un file. Una nuova esecuzione non rimpiazza una copia esistente. Scadenza indipendente dal runner. Nessuna operazione di ripristino sul database sorgente.

## Progetto interno

GitHub Actions usa timezone Europe/Rome. La seconda esecuzione controlla integrità e continuità del calendario. La transazione esporta lo snapshot per pg_dump, cifra in memoria con age e usa un oggetto per data con If-None-Match. La prova verifica il digest del log GitHub e ripristina in PostgreSQL 18 temporaneo senza rete o accesso ai file dell’host. La chiave privata rimane sulla postazione. Le istruzioni e le eccezioni sono nel [contratto operativo](../../../scripts/pilot-backup/README.md).

## Evidenze

La revisione generale ha richiesto la verifica del digest indipendente, della continuità del calendario e delle sequenze. La revisione specialistica ha richiesto l’esclusione dei log Docker e l’isolamento senza rete, volumi host o daemon remoto. Correzioni riesaminate, nessun blocco residuo rilevato. Tredici test locali superati. Il collaudo aggiuntivo della fixture applicativa PostgreSQL 18 ha verificato 76 tabelle, 509 vincoli e 6 sequenze. L’esecuzione su R2 e il recupero del pilota richiedono riscontri separati.

La copertura MCP resta esclusa per manutenzione con credenziali tecniche. Nessun cambiamento ai contratti degli strumenti del prodotto.

## Correzione del collegamento al database

Rischio critico. Il primo avvio e il secondo tentativo del run 50477040672 hanno riportato OperationalError prima del caricamento. L’immagine PostgreSQL non contiene un archivio CA di sistema. Accettazione indipendente per i due client PostgreSQL, entrambi con verifica completa di catena e nome DNS anche in assenza dei certificati di sistema, rifiuto di un certificato estraneo, nessuna stampa di credenziali o errori grezzi. Un errore non produce un oggetto né disattiva la verifica. La verifica live richiede una copia riletta e un ripristino isolato.

La prima eccezione è del client Python. Non basta per stabilirne la causa. Il controllo TLS senza autorità attendibili sullo stesso endpoint ha rifiutato il certificato, quello con il pacchetto CA ha negoziato TLS 1.3. Verifiche locali superate con 14 test e un ripristino della fixture a 76 tabelle. Revisione generale e specialistica senza blocchi residui.

## T017 · Prova di recupero con guasto sintetico

Rischio critico per ordini pagati, revoche e perdita di dati. Andrea ha approvato RPO di 15 minuti e RTO di 2 ore, inclusa la riconciliazione obbligatoria. Fanno fede T017, N32 e N34 del confronto requisiti. L'esercizio tecnico non autorizza la riapertura del pilota.

### Requisiti e accettazione indipendente

- Guasto in due sedi simulate, con una transazione interrotta. Il punto verificato precede il guasto di al massimo 900 secondi. Rifiutare un millisecondo in più, punto futuro o ignoto, prove parziali anche se la somma torna. Distinguere l'età della copia dall'eventuale recupero successivo.
- Cronometro unico dal guasto, compresi rilevazione, ritentativi, verifica della copia, risoluzione e controllo finale con letture limitate a cliente e operatore. 7.200 secondi inclusi, un millisecondo oltre fuori obiettivo. Nessun azzeramento al secondo tentativo.
- Confrontare in entrambi i versi ordini, incassi e quote fino al guasto con riscontro indipendente per sede, ordine, pagatore, importo, valuta, stato, identificativo e idempotenza. Un pagato dell'ultimo minuto mancante blocca anche entro i 15 minuti. Duplicati, scambi a somma invariata, rimborso incerto e fonte incompleta richiedono quarantena. Mai ripetere operazioni finanziarie.
- Verificare digest esterno, integrità di righe e immagini di menu e sito, riferimenti, vincoli e sequenze. Un byte diverso a parità di lunghezza blocca. Ripristinare vincoli e revoche prima di cancellazioni, consensi, sessioni e notifiche. Distinguere account ricreato con stessa email. Controllare scadenze su più lotti, sospensioni e seconda esecuzione senza effetti.

### Contratto e progetto interno

Il responsabile tecnico esegue un comando senza dati o parametri esterni. Soltanto PostgreSQL locale effimero senza rete, sorgente sintetica separata dal recupero. Nessun accesso a servizi, dati o chiavi del pilota. Copia cifrata e riferimenti indipendenti preparati prima del guasto. Orari dello scenario UTC separati dai tempi misurati. Evidenza aggregata, errore con stato non riuscito per controlli mancanti. Nessuna esposizione MCP, è una prova interna.

La bonifica e la ricostruzione delle sole righe sintetiche comprovate appartengono alla fixture. Un solo writer isolato, transazione unica con controlli prima del commit, rilettura dopo. Assenza di concorrenza esterna per costruzione. Una risposta incerta interrompe la prova, il cluster viene scartato e ogni nuova prova riparte da zero. Nessuna correzione automatica su un archivio reale. Il servizio mantiene la proprietà della manutenzione e dei dati economici. Le sue suite e il collaudo browser sono prove separate. Esclusi promozione, variazioni di piano o scadenze, scambio con fornitori e decisione della sede.
