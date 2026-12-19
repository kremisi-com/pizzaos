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
