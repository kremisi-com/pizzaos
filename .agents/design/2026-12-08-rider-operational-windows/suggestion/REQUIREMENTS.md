# Giro suggerito con fasce promesse

- Il rider autenticato riceve l'inizio canonico e, quando presente, la fine della fascia sugli ordini già autorizzati nella sua lista.
- Per ciascun percorso, le consegne già in corso mantengono l'ordine originale in testa. Tra le consegne pronte, si riducono prima le consegne fuori fascia, poi i minuti di ritardo e infine la distanza. Si tiene conto dell'attesa prima dell'apertura di una fascia. Ad esempio, da 0 km alle 19:00, una pronta a 1 km con fascia fino alle 20:00 può seguire una pronta a 3 km con fascia fino alle 19:16.
- Un ordine con fascia assente, incompleta o invalida rimane candidabile, senza attribuirgli un ritardo. Se nessuna pronta calcolabile ha una fascia completa, il percorso conserva il criterio della distanza.
- A GPS assente, il piano usa l'origine di ciascuna sede e conserva il raggruppamento già in uso. Tappe senza coordinate e problemi continuano a seguire le consegne calcolabili.
- La vista ricalcola dall'ora corrente quando arrivano le consegne, si aggiorna la posizione o si usa «Aggiorna». Il suggerimento segue le sole assegnazioni già disponibili. Partenza, completamento e problemi richiedono le stesse azioni e permessi già previsti.
