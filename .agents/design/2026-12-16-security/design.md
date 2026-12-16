# Bonifica degli avvisi GitHub

Rischio critico per dipendenze condivise, identità, flussi di checkout e confine HTTP. Nessuna disattivazione dei controlli o chiusura manuale di avvisi.

## Requisiti e prove

Confrontare le risoluzioni di ogni workspace con gli intervalli segnalati, cominciando dalle 11 occorrenze critiche. Installazione riproducibile con lockfile congelato. Verificare che CI, build e suite browser continuino a coprire i flussi attuali. Controllare l'analisi del commit integrato.
Preservare l'accesso demo per credenziali valide, rifiutare credenziali non valide e origini diverse dalla lista esatta. Identificatori di ingredienti invariati, nomi di gruppo distinti se disponibili, nessuna scrittura su proprietà ereditate nelle fixture.

## Contratti e recupero

La risoluzione delle dipendenze è atomica con i manifest e il lockfile. Nessuna modifica alle tabelle, nessuna nuova operazione MCP. L'API mantiene i permessi e l'idempotenza degli ordini. La verifica della password demo è solo in memoria, separata dalla firma dei token. In caso di errore bloccare la PR e correggere senza abbassare i controlli. Dopo il merge seguire la procedura di recupero del pilota.

## Disegno interno

Restare su Next 15 e usare Vitest 4 con Vite compatibile, rimuovendo il vecchio pool. Vincolare le dipendenze transitive dove necessario, verificare gli strumenti di sviluppo oltre al runtime. Separare le prove locali dalle evidenze GitHub e dal rilascio.

## Contratto di ammissione HTTP

Client e admin calcolano lo stesso identificativo opaco dalla rete di piattaforma per proxy, OAuth e letture di sessione server. La telemetria del menu conserva il vincolo di minimizzazione. I proxy inoltrano Retry-After e x-request-id. La chiave di firma demo usa un contesto separato dal verificatore della password.

L'API Fastify possiede quattro contatori separati per rete e istanza, validi 60 secondi dal primo consumo. Configurazione positiva intera, altrimenti avvio negato. Un incremento sincrono per richiesta, anche rifiutata, prima dei gestori. Due concorrenti sull'ultimo posto ammettono una sola richiesta. Un esito incerto consuma comunque il posto, nessun retry automatico e nessun cambio delle precondizioni applicative. Rispondere 429 con Retry-After e senza mutazioni di dominio. Nessun aggiornamento dal browser. Chiavi dai soli proxy autorizzati o dal trasporto e, su Vercel, dal relativo header di piattaforma. Nessuna fiducia negli inoltri generici. Cache limitata, scadenza o nuova istanza azzerano lo stato, nessuna garanzia di quota globale. Non sostituisce le quote persistenti e le firme dei webhook. Verificare anche la separazione fra le quattro classi e il recupero a scadenza.
