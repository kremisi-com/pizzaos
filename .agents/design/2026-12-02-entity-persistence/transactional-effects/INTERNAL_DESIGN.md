# Effetti locali nella transazione canonica

Il dominio continua a operare sul draft selezionato con OrderingContext non enumerabile. I wrapper propagano selection e contesto, senza aprire transazioni autonome. Confrontano soltanto le entità caricate/nuove: assenza dal draft non significa cancellazione nel database. Le code e i riepiloghi esplicitano la copertura; un dato non coperto provoca503 anziché una deduzione ottimistica.

La composizione comune withOrderPush → entity repository applica i decorator promozioni/journal/email dei servizi al medesimo draft. Prima del commit: persistenza canonica e delta degli indici/ledger; confronto planner before/after con metadata code aggiornati; ammissione Workflow; contribuzioni/grant/revisioni Realtime; assegnazione finale di sequenze/revisioni email per sede; COMMIT. Le righe di pubblicazione comuni non sono trattenute durante l'attesa dell'ammissione esterna. Provider e invii restano fuori dai lock commerciali.

## Outbox e journal

Email: coda ordine+digest destinatario con posizione stabile privata; la sequenza di overview appartiene alla sede e viene assegnata dopo l'ammissione. La FIFO dipende dalla posizione di coda, non dai timestamp uguali o da un contatore globale. Claim/lease/retry non cambiano la generazione di appartenenza. Head completato o nuova membership cambiano fingerprint/generazione e permettono al planner di riemettere il lavoro necessario. I lease proteggono la finalizzazione dopo riavvio; un vecchio claim non finalizza il nuovo invio.

Push: indice sottoscrizione/sessione/endpoint e posizione per coda, invalidazione delle sole code pertinenti, stesso principio di generazione e nessuna scansione globale. Il payload segue il DTO autorizzato. Analytics registra la transizione terminale una sola volta e applica rettifiche monetarie senza alterare occurredAt; la lettura usa la selezione del periodo/sede corrente.

## Realtime

Ogni entità contribuisce a scope/topic tramite fonti stabili. Confronto prima/dopo locale; fonti mutate/rimosse aggiornate in batch, arbitraggio dei grant per chiave con ordine deterministico e pubblicazione monotona delle revisioni dopo l'ammissione. Rimuovere una fonte non revoca un grant giustificato da un'altra. Hash delle email esclude sequenza/posizione/lease interni assegnati tardi; nessuna notifica per cambiamenti privati che non cambiano il DTO.

Bootstrap amministrativo: prima riconciliare il precedente documento globale preservando revisioni superstiti, poi seed della rappresentazione per fonti. Da quel momento reconcile confronta solo le fonti per entità e rimuove orfani, senza confrontare il vecchio hash globale con il marker di formato nuovo. Presenze di sedi/rider conservano scope vuoti legittimi. Il normale traffico non richiama il bootstrap e non usa la fotografia amministrativa completa.

## Recupero dei run

Bootstrap normale ammette lavoro mancante/cambiato/bloccato/obsoleto. `recoverExistingRuns` richiede modalità entities+pausa: include i pending/running invariati, incrementa generazione, assegna nuovo dispatch e azzera il precedente run. Vecchi workflow non possono finalizzare una generazione nuova; cancellazione/drain dei passi provider già in esecuzione rimane una precondizione operativa. Dry-run non scrive, errore di ammissione annulla proiezioni/job e conserva la pausa.

Webhook: lookup indicizzato provider→tutti i target, includendo il collegamento ordine→gruppo per il saldo prima che esista il record finale della quota. La ricevuta evento viene salvata soltanto dopo tutte le riconciliazioni necessarie; un errore lascia replay possibile sugli stessi intenti e chiavi. Le transazioni canoniche che introducono lavoro futuro hanno ciascuna la propria barriera di ammissione.

Checklist: draft locale e copertura esplicita; journal/outbox/segnali atomici; ammissione prima del commit e prima dei lock di pubblicazione comuni; FIFO e lease dopo restart; grant con più fonti; no-op e hash DTO; lookup multi-target; recovery soltanto in pausa; nessun polling/daemon; provider esterni fuori dal lock; errori diagnostici non autorevoli; snapshot economici conservati.
