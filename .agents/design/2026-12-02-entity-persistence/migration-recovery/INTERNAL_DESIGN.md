# Conversione preparatoria: algoritmo

La funzione valida/canonicalizza il JSON usando l'entry point pubblico persistence e rifiuta proprietà top-level sconosciute. Lavora su una copia JSON, senza provider o connessioni.

Il grafo convertito contiene record locali e un manifest di conversione immutabile. Il manifest conserva soltanto topologia (oggetti/array e riferimenti), versione formato e hash dei record; nessun valore economico. Non è stato operativo, non viene aggiornato da mutazioni live e non è un sostituto dello snapshot globale. La successiva integrazione importerà i record di dominio e conserverà il manifest come prova di conversione.

Per mappe root, emettere un record per entry; per array, uno per elemento, mantenendo la posizione nel layout. Sedi separano ingredients; ordini separano additions; gruppi separano participants e payments. Le estensioni promotions, delivery, analytics, operationalEmails e orderPush separano i propri contenitori secondo ownership; conservare eventuali proprietà nested non estratte nel solo record locale a cui appartengono. Calendar e coupon separano anche le collezioni per sede/data. Dimensioni sede/cliente/ordine/gruppo sono ereditate dai genitori e aggiunte quando identificate dal record. Le chiavi storage sono SHA256 del percorso logico, così chiavi private lunghe o insolite non violano i limiti200 e non finiscono in chiaro nella PK.

Un record locale contiene value e children: value non include i figli estratti, children conserva layout per ripristinarli. Riferimenti derivati dal percorso rendono la conversione deterministica; la topologia conserva ordine array ma ordina le chiavi oggetto. Nessuna normalizzazione commerciale.

Restore valida unicità e forma dei riferimenti, integrità di tutti i record rispetto al manifest, presenza di ogni riferimento, assenza di orfani e cicli e forma del layout. Ricompone solo copie e verifica nuovamente lo snapshot. Compare calcola hash strutturali completi di sorgente/restore; un errore d'integrità non diventa PASS.

Checklist:28root, assenza/empty/null/zero, nessun accessore invocato, località entità, snapshot finanziari completi, dimensioni, riferimenti bounded, determinismo, integrità, nessuna scrittura o attivazione implicita.
