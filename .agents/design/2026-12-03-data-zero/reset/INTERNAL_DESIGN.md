# Interni

Leggere lo stato canonico tramite maintenance reader; costruire un nuovo stato con allowlist esplicita di configurazione. Re-encoding canonico e ricostruzione proiezioni amministrativa. Il vecchio snapshot viene sostituito col solo nuovo stato nella stessa transazione con cambio mode non committato e tutte le tabelle bloccate; entities è ripristinato prima del commit. Nessuna riattivazione visibile del vecchio writer e nessuna modifica dei trigger.

Bloccare tutte le tabelle applicative note in ACCESS EXCLUSIVE durante apply, poi rileggere dato e impronta; lock timeout e statement timeout limitati. Leggere impronte di tabelle ordinando le righe per JSON canonico e includere immagini bytea senza loggarle. Rifiutare tabelle applicative sconosciute. Escludere dai reset users/accounts da preservare, menu images della sede, control e contatori realtime superstiti; gli altri dati sono svuotati o ricostruiti.

Checklist: target test; entities; staff; catalogo/immagini invariati; no storico nei documenti; code vuote; grant coerenti; transazione atomica; niente provider o backup.
