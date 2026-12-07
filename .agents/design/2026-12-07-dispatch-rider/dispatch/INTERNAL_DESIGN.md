# Disegno interno

- Il modulo consegne risolve le opzioni da ordine, rider della sede, assegnazione e ultima voce di completamento del journal con assegnazione. La lettura per entità seleziona soltanto il record storico più recente e non usa gli orari delle fasce come data di completamento.
- La transizione canonica dell'operatore chiama il modulo consegne nella propria unità di lavoro. La selezione materializza il rider scelto e conserva l'assegnazione corrente, con lock sul rider e sull'ordine. L'assegnazione immutata conserva il timestamp. Riassegnazione distinta e partenza manuale modificano solo le entità coinvolte.
- Il dettaglio mantiene la scelta entro il ciclo di vita del dialogo e dell'ordine. Un'invalidazione prima della conferma rilegge le opzioni, mantenendo una scelta valida quando non cambia l'assegnazione attesa. Durante la conferma la rilettura di recupero ha precedenza. In caso di conflitto il nuovo contesto richiede una conferma separata.
- Controlli finali: precedenza, scelta manuale esplicita, atomicità, autorizzazioni e lock, concorrenza con l'assegnazione e le note, recupero, isolamento della vista, area rider e tracking.
