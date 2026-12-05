# Disegno interno: stati e verifica

Sostituire il significato cumulativo di `loaded`/errore globale con stati di risorsa provenienti dalla composizione; mantenere nel proprietario della feature errori di scrittura, recovery e conflitti commerciali. Non adottare una nuova UI prima della scelta richiesta: preparare esempi concreti degli stati mancanti per Andrea.

Eliminare fallback numerici in etichette economiche quando non c'è importo. Riutilizzare i componenti pubblici cart/checkout e mantenere il fallback logo approvato. Riservare lo spazio necessario per ridurre salti senza inventare nomi, dati o durate. Gestire l'identità pending senza attribuirle un comportamento ospite confermato.

Test con risposte differite per ogni risorsa, DOM osservato anche prima della risoluzione e dopo il fallimento. Browser per route reali, back/forward, rete lenta/interrotta, gruppo, modifica, storage negato e refresh durante pagamento. Test accessibilità degli annunci/focus e layout mobile con font ingranditi. Harness pagamenti del fixture distinto da prova Stripe online.

Eseguire lint/typecheck/test/build client e architecture:check; suite browser operative/carrello/gruppo/timing/session-demo e tema. Se mutate pagine profilo o ordini, aggiungere le suite pertinenti senza sovrascrivere il lavoro già presente. Ripetere solo i controlli necessari dopo nuovi cambiamenti.

Aggiornare i README e i flussi elencati nel design; produrre tabella requisito→test→esito e confronto campioni baseline. Nessuna dichiarazione di miglioramento percentuale senza dati; eventuale target prestazionale va concordato dopo baseline. Un futuro deploy e il suo collaudo non fanno parte di questa analisi.

Checklist: R1 stati non ambigui; R2 importo esplicito; R3 identità/copy autorizzati; R4 retry/errori separati; R5 protezione carrello/modalità/errori operativi; R6 focus, accessibilità e layout; R7 gate, confronto e documentazione.
