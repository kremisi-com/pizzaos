# Implementazione proposta

Inventariare confronti nella shell e nel form: mergeStoreChanges, snapshot e rebaseSavedStore. Unificare la semantica dei confronti strutturali in un owner admin esplicito, ordinando ricorsivamente le sole chiavi oggetto. Conservare semantica JSON per valori opzionali, null e array e non cambiare il contenuto inviato. Riutilizzare la stessa semantica per baseline, rilevazione modifiche e rebase, evitando implementazioni divergenti. Non rimuovere configurationRevision e non ritentare 409.

Prima aggiungere regressioni ai test pubblici della shell: chiavi riordinate anche dopo la risposta di salvataggio, salvataggi consecutivi, conflitto autentico e aggiornamento indipendente. Eseguire i controlli admin richiesti e aggiornare README di composizione/feature se necessario.

Checklist: [ ] R1 chiavi; [ ] R2 conflitto reale; [ ] R3 revisione/rilettura; [ ] R4 array; [ ] R5 coda e focus; [ ] R6 contratto invariato.
