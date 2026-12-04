# Migrazione e verifica prima della pubblicazione

Andrea richiede migrazione e verifica dello schema bloccanti prima della pubblicazione e sceglie GitHub Actions, con credenziale amministrativa solo nella CI. Owner: `services/checkout-api` per schema, transazione e verifica; `.github/workflows` e `scripts` per coordinamento del rilascio pilota su `main`.

Un unico workflow serializzato verifica la candidata, migra il database del runtime e verifica schema/permessi, prepara API/admin/client/landing della stessa SHA senza assegnare i domini, ricontrolla schema e SHA corrente e promuove soltanto dopo tutti gli esiti positivi. I deploy Git automatici dei quattro progetti sono disabilitati nei rispettivi manifest. Credenziali in GitHub environment `Production`, limitato a `main`; owner disponibile soltanto nello step migrazione. Nessun segreto owner su Vercel o negli artefatti.

Migrazione: lock PostgreSQL condiviso fra esecuzioni del comando; DDL e grant in una transazione, rollback su errore o verifica negativa. Connessione owner diretta e connessione runtime devono indicare stesso endpoint/database; il ruolo runtime deve coincidere con il nome esplicito, distinto dall'owner. Timeout finiti, errori sanitizzati. La verifica indipendente è di sola lettura e controlla tabelle, colonne/tipi, indici validi e permessi effettivi richiesti, inclusi i limiti sulle risorse riservate. Nessuna conversione writer, cancellazione o riscrittura di dati.

Il blocco riguarda le pubblicazioni gestite dal repository, non un amministratore che forza manualmente una promozione. Vercel non offre una transazione unica sui quattro alias: promozione API, poi app; un errore durante questa fase interrompe il resto e segnala l'eventuale rilascio parziale, senza rollback automatico del database. Un esito incerto richiede lettura degli stati prima di riprendere.

Le prove locali non attestano configurazione dei segreti o rilascio online. Il passaggio operativo si conclude solo dopo configurazione delle credenziali da parte di Andrea e osservazione del workflow.
