# Esecuzione degli incarichi del pilota

## Requisiti e prove indipendenti

Rischio critico per permessi, concorrenza e pubblicazione. Andrea abilita singole
attività dal pannello. Un'analisi, un testo esterno, una sincronizzazione o il
publisher non possono autorizzarle. Il coordinatore sceglie ordine e specialista
in base a priorità, competenze e prerequisiti. L'assegnazione operativa è separata
dalla proposta. Le decisioni, i casi critici o incerti richiedono Andrea prima di
iniziare. Sono esclusi produzione, credenziali, pagamenti, invii reali, nuovi
costi e modifiche ai propri privilegi. Nessun aggiornamento implicito del foglio.

- Due avvii concorrenti al terzo posto della giornata devono produrre una sola
  esecuzione. La perdita della risposta non la duplica. Il giorno è quello di
  Roma, anche al cambio di ora. Gli estremi 08 e 21 sono incluso ed escluso.
- Una dipendenza ignota, ciclica, parziale o condizionale non consente di partire.
  Un cambiamento sostanziale rende inefficace il consenso precedente.
- Una pausa, una revoca o una seconda correzione fallita impediscono ulteriori
  azioni. La ripresa non annulla una revoca. Non si presume concluso un lavoro
  se il PC si arresta. L'operatore vede il motivo di un blocco.
- Una revisione non indipendente, una CI assente, una PR diversa o una nuova
  versione non possono portare al pilota. Verificare anche la coda e il rilascio
  cumulativo. Dopo integrazione servono rilascio e prova online documentati.
  Ogni effetto già iniziato richiede riconciliazione, senza ripetizioni alla cieca.

## Contratto pubblico

Checkout API è l'autorità. GET e POST /platform/agents/execution solo per
superadmin abilitato nel pilota. POST porta una precondizione esplicita sul
controllo o sulla singola attività e un identificativo operazione. Nessun
campo omesso modifica lo stato e null non è una modifica. Autorizzazione legata
al contenuto della singola task, inclusi criteri e assegnazioni. Nessun comando
o testo diagnostico libero. MCP privato agents_execution per lettura e transizioni
del publisher del solo pilota, separato dai controlli umani. Le prove sono
attestazioni del processo locale. La pipeline verifica i controlli GitHub e
rilegge il permesso per la coppia PR e SHA prima delle fasi di pubblicazione.

All'avvio readOnly è obbligatorio e immutabile. Per sola verifica servono
una revisione indipendente e prove sullo SHA esaminato. Un incarico di
sviluppo non può essere completato con inspect, nemmeno dopo una correzione.
Il controllo del rilascio risolve il dettaglio della PR dallo squash e rifiuta
file sensibili o un elenco incompleto. La classificazione del rischio residuo
rimane responsabilità del coordinatore e della revisione indipendente.

## Progetto interno

Registro degli eventi in PostgreSQL conservato al reset, appendibile dal ruolo
applicativo. Lock transazionale comune a rapporti, autorizzazioni e importazione.
Controllo dei prerequisiti, finestra, budget, assegnazione ed evento di avvio in
una transazione. Una sola attività in esecuzione, anche oltre mezzanotte.
Rifiutare precondizioni superate. Dopo risposta incerta rileggere il registro,
confrontare l'operazione e lo stato corrente. Annullare le letture tardive e
nascondere dati non più autorizzati. Mai ritentare con una nuova base implicita.
Il processo locale verifica autonomamente il rischio e le prove, applica il flusso
di sviluppo del progetto in una worktree dedicata e si ferma se manca evidenza.
