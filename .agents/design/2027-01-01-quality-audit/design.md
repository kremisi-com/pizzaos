# Inventario e controlli del repository

## Requisiti e criteri indipendenti

Rischio critico per la verifica architetturale condivisa. Su 47b7fad1 misurare debito, responsabilità e frequenza delle modifiche. Un nuovo agente deve trovare decisioni e prove del flusso senza ricostruire la cronologia. Conservare ID, regole ed evidenze pregresse. Nessuna modifica applicativa, di schema, di autorizzazioni, delle condizioni di rilascio o delle capacità MCP.

## Contratto

Dalla radice un contributore può produrre il rapporto in lettura. I segnali statistici richiedono conferma. La verifica architetturale deve accettare gli ingressi pubblici dei pacchetti e respingere import vietati via nome o percorso, inclusi cicli. Il test documentale segnala sorgente e destinazione per link locali e frammenti Markdown mancanti. Nessuna richiesta HTTP né scrittura esterna. Ripetere dopo la correzione.

## Progetto interno

Mantenere gli strumenti in scripts, i test di navigazione nella suite di documentazione esistente, i contratti operativi presso il servizio e gli indici nelle fonti degli agenti. Confrontare esempi positivi e negativi e controllare i risultati sul repository reale. Verificare separatamente dipendenze tra feature prima di imporre nuovi vincoli.

## Risultati locali

[Inventario e limiti](../../../docs/quality-audit.md). Controllo architetturale e sei test superati. Cinque verifiche documentali superate. Nessuna variazione di capacità MCP. La revisione indipendente e quella specialistica hanno confermato le correzioni per radici non esportate, percorsi assoluti e src, priorità file su directory e ancore negli esempi. La prima esecuzione del pilota locale ha superato il tempo di avvio dei server. Consultare la PR per gli esiti successivi e per le verifiche di integrazione.
