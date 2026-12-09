# Design interno

Il risolutore genera il contesto dalla pubblicazione corrente per il prefisso `published:` e continua a leggere le bozze per gli altri identificativi. Gli identificativi di contesto sono distinti nei record esistenti, senza migrazione.

L'editor pubblicato riusa la card, il generatore e la proiezione foto del catalogo. Legge la foto confermata dall'autosave e consegna al salvataggio solo la scelta esplicita, confrontandola con lo snapshot corrente. Il risultato della conferma segue il ciclo di salvataggio esistente. Cleanup e precedenze delle letture impediscono ad arrivi tardivi di scavalcare il prodotto corrente.

Verifiche: contesto pubblicato e invalidazione di versione, isolamento delle bozze, anteprima senza scritture, conferma con modifica della sola foto, conflitto e preservazione delle modifiche indipendenti, ordini attivi.
