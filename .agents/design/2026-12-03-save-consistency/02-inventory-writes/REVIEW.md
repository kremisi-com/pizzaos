# Fase 02: scritture mirate

Implementati i port InventoryApi e StoreProfileApi e i relativi adattatori/admin, capability server e route HTTP. Il batch Magazzino verifica valori attesi sui soli campi scritti nella transazione di configurazione già condivisa con gli ordini. Il Profilo conserva il catalogo corrente nel commit. Il vecchio writer completo mantiene la revisione globale.

## Verifiche mirate eseguite

- TDD indipendente: endpoint/capability mancanti fallivano prima dell'implementazione; 75 test servizio/HTTP poi riusciti, compreso PostgreSQL18 con writer per entità e due pool indipendenti.
- 14 test shell/adapter riusciti, più una nuova regressione sul blur invariato che conserva la notifica di successo e non scrive.
- Browser: nuovo scenario a due sessioni riuscito (nome e scorta indipendenti; stessa scorta in conflitto con bozza conservata). Scorta, extra e disponibilità cliente riusciti. Il riordino salvava correttamente ma perdeva il toast: corretto il percorso no-op che azzerava la notifica; riesecuzione con asserzione originale del toast nel modal riuscita.
- Typecheck servizio/admin e controllo architettura riusciti. Il gate web completo è registrato separatamente al termine.

## Migrazione

Nessuna tabella, colonna o conversione giacenze nuova: schema invariato. La migrazione riguarda contratti, writer e chiamanti; produzione e pilota non ricevono dati fittizi o rinomine. Il vecchio frontend resta soggetto al controllo globale, mentre il nuovo Magazzino usa i campi attesi. Distribuire backend e admin e verificare gli alias prima di iniziare la fase 03.

## Stato delle prove online

La presenza online della fase 02 non è attestata da questi risultati locali. Verrà registrata dopo commit/push con SHA, deployment, alias e smoke autenticato a valori invariati; nessun successo locale implica una verifica remota.
