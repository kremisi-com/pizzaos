# Pulizia delle dipendenze e della gestione degli errori

## Requisiti

Base c8f2097d. Rischio critico per la vicinanza a checkout e recupero dopo interruzioni. Nessuna variazione al prodotto o ai contratti MCP. Limitarsi a codice e dipendenze inutilizzati verificati, import indiretti, duplicazioni locali, gestione errori e cast. Esclusa la riorganizzazione di componenti o servizi.

## Contratto e accettazione indipendente

Una richiesta rifiutata conserva il codice, lo stato HTTP e il messaggio previsto. Interruzioni, dati locali non leggibili e indisponibilità dei servizi accessori non devono né creare successi apparenti né impedire il recupero già previsto. Restano invariati identità, permessi, dati persistiti, idempotenza e politiche di ripetizione. Il pilota deve completare ritiro e consegna. Per un ordine confermato una risposta persa non deve causare una seconda operazione. Nessuna nuova scrittura o informazione diagnostica sensibile.

## Struttura

Conservare i confini attuali. La classe di errore appartiene a ordering-error nel servizio e i chiamanti interni la importano direttamente. Le trasformazioni locali restano nelle feature. Conservare ingressi dinamici e contratti pubblici. Verificare su build, test mirati, analisi statica prima e dopo, pilota e riesame indipendente.

## Riscontri

Conservati gli ingressi dei workflow, compreso StoredJobRow usato da jobs/workflows. La lettura dei cookie di gruppo e la creazione di handler senza stato condiviso hanno test dedicati. Il registro operatore include una nuova impronta di menu-http per il solo percorso di import. Nessuna variazione al catalogo degli strumenti. Riesami separati delle applicazioni e del servizio senza rilievi bloccanti. Verifiche di integrazione e rilascio da leggere sulla revisione effettiva della PR.
