# T076 · Rischio critico

## Requisiti e accettazione

La verifica giornaliera Codex legge la roadmap con il connettore Google già
autorizzato. Il registro privato include T001–T077 e i nuovi ID, anche Futuro.
Rileggere lo stesso foglio non crea né rapporti né incarichi duplicati.
Cambiare stato, priorità, titolo, criterio o dipendenze aggiorna solo i campi
del foglio. Restano responsabili e collaboratori esistenti, storico e analisi.
Per i nuovi ID proporre gli specialisti per competenza. Nessuna autorizzazione
allo sviluppo, nessun accesso di operatori o clienti, nessuna nuova credenziale.

Provare anche due import concorrenti, revoca, fonte parziale, dati non validi,
risposta persa dopo commit, analisi in corso e cambio della base dopo lettura.
Il pannello deve mostrare P0 prima di P1 e Futuro per ultimo, mantenendo
l'ordine del foglio entro la stessa priorità.

## Contratto pubblico

Checkout API, solo pilota. Lo strumento privato agents_roadmap_read restituisce
versione opaca del rapporto e incarichi. Prima di leggere il foglio acquisire
quella versione. agents_roadmap_sync riceve expected, modifiedAt UTC della fonte
e tasks completi in ordine. Nessun campo nullo. Non si eliminano ID. Le assegnazioni
in ingresso valgono solo per nuovi ID. Sul server verificare grant del publisher,
lettore superadmin corrente, versione, integrità e data della fonte nello stesso
confine transazionale della scrittura. Nessun aggiornamento parziale.

Conferma solo su rilettura coerente. In caso di timeout rileggere, confrontare
gli ID e i valori e non ritentare alla cieca. Conflitto, analisi attiva o
fonte ambigua lasciano il lavoro pendente senza cambiare precondizioni.
Il coordinatore riceve la nuova fotografia alla prossima acquisizione.
Il browser rimane in sola lettura con le protezioni di F26 per cambi account,
risposte tardive e selezione storica.

## Implementazione

Riutilizzare il lock della coda e il registro append-only. Preservare versione
Git, obiettivi e tempi di verifica degli agenti. L'orario del foglio è distinto
dalla revisione Git. Per impedire che una lettura tardiva B sostituisca
un valore tornato ad A, registrare in transazione anche l'istante di verifica
di una versione più recente con attività identiche. Conservare solo i timestamp
in una tabella append-only riservata, preservata dal reset. Le versioni
identiche non creano rapporti. Il trasferimento locale passa da stdin al publisher
installato, senza letture di celle da parte del modello di analisi. Escludere
note, evidenze, contatti e testo fuori dalle colonne necessarie.
